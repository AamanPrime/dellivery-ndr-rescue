import { createHmac, timingSafeEqual } from "node:crypto";
import express from "express";
import { z } from "zod";
import { day, type Delivery, type Policy } from "../shared/types.ts";
import { begin, message, record, type Thread } from "./agent.ts";
import { accepts, normalize, optOut } from "./nlu.ts";
import type { Locks, Store } from "./store.ts";
import { Failure } from "./tms.ts";

const path = "/api/whatsapp/webhook";
const statuses = z.enum(["sent", "delivered", "read", "failed"]);
const identifier = z.string().min(1).max(512);
const incoming = z.object({
  id: identifier,
  from: z.string(),
  timestamp: z.string().regex(/^\d{1,11}$/),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ text: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ title: z.string() }).optional(),
      list_reply: z.object({ title: z.string() }).optional(),
    })
    .optional(),
});
const receipt = z.object({ id: identifier, recipient_id: z.string(), status: statuses });
const change = z.object({
  field: z.literal("messages"),
  value: z.object({
    messaging_product: z.literal("whatsapp"),
    metadata: z.object({ phone_number_id: z.string() }),
    messages: z.array(z.unknown()).default([]),
    statuses: z.array(z.unknown()).default([]),
  }),
});
const envelope = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({ changes: z.array(z.unknown()) })),
});
const accepted = z.object({ messages: z.array(z.object({ id: identifier })).nonempty() });
type Event =
  | {
      contact: string;
      id: string;
      at: number;
      text: string;
      stop: boolean;
      tooLong: boolean;
      proposalIndex?: number;
    }
  | { contact: string; status: z.infer<typeof statuses>; ref: string };
type Dependencies = {
  store: Store;
  locks: Locks;
  space: string;
  now: () => number;
  reminderMs: number;
  http?: typeof fetch;
  policy: (c: Thread) => Policy;
  deliver: (c: Thread, body: { text: string; nonce: string }) => Promise<unknown>;
};

function equal(a: string, b: string) {
  const bytes = Buffer.from(a);
  const expected = Buffer.from(b);
  return bytes.length === expected.length && timingSafeEqual(bytes, expected);
}

export function whatsapp(env: NodeJS.ProcessEnv, deps: Dependencies) {
  const { store, locks, space, now, reminderMs, http = fetch } = deps;
  const phone = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const token = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const secret = env.WHATSAPP_APP_SECRET?.trim();
  const verify = env.WHATSAPP_VERIFY_TOKEN?.trim();
  const numbers = [
    ...new Set(
      (env.WHATSAPP_TEST_RECIPIENTS ?? "")
        .split(",")
        .map((n) => n.trim().replace(/^\+/, ""))
        .filter(Boolean),
    ),
  ];
  const version = env.WHATSAPP_GRAPH_VERSION?.trim() || "v25.0";
  const name = env.WHATSAPP_TEMPLATE_NAME?.trim();
  const code = env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en_US";
  if (!phone && !token && !secret && !verify && !numbers.length) return;
  if (
    !space ||
    !phone ||
    !/^\d+$/.test(phone) ||
    !token ||
    !secret ||
    !verify ||
    verify.length < 16 ||
    !numbers.length ||
    numbers.length > 5 ||
    numbers.some((n) => !/^[1-9]\d{6,14}$/.test(n)) ||
    !/^v\d{1,3}\.0$/.test(version) ||
    (name && !/^[a-z0-9_]{1,512}$/.test(name)) ||
    !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(code)
  )
    throw new Error("Invalid WhatsApp configuration. Check the private workspace and WHATSAPP_* settings.");

  // Recipients only exist in server configuration. No shipment data or HTTP input can supply a destination.
  const contactFor = (number: string) => store.sign(`wa:${phone}:${number}`);
  const recipients = new Map(numbers.map((n) => [contactFor(n), n]));
  const inbox = store.sign(`${space}:${phone}`);
  const stopped = (contact: string) => store.get<boolean>("wa-stop:" + contact) || store.suppressed(contact);
  const active = (contact: string, id: string) =>
    recipients.has(contact) && store.latest(space, contact)?.id === id;
  const metaRef = (mid: string) => "wa-ref:" + store.sign(`${phone}:${mid}`);
  const ready = (c: Thread) =>
    !!c.contact && active(c.contact, c.id) && !stopped(c.contact) && (c.replyUntil ?? 0) > now();

  function webhook(app: express.Express) {
    app.get(path, (req, res) => {
      const challenge = req.query["hub.challenge"],
        candidate = req.query["hub.verify_token"];
      if (
        req.query["hub.mode"] !== "subscribe" ||
        typeof challenge !== "string" ||
        !challenge ||
        typeof candidate !== "string" ||
        !equal(candidate, verify!)
      )
        return res.sendStatus(403);
      res.type("text/plain").send(challenge);
    });
    app.post(path, express.raw({ type: "application/json", limit: "3mb", inflate: false }), (req, res) => {
      if (!Buffer.isBuffer(req.body)) return res.sendStatus(400);
      const signature = "sha256=" + createHmac("sha256", secret!).update(req.body).digest("hex");
      if (!equal(req.get("X-Hub-Signature-256") ?? "", signature)) return res.sendStatus(403);
      const batch = envelope.parse(JSON.parse(req.body.toString("utf8")));
      for (const entry of batch.entry)
        for (const raw of entry.changes) {
          const parsed = change.safeParse(raw);
          if (!parsed.success || parsed.data.value.metadata.phone_number_id !== phone) continue;
          const { messages, statuses } = parsed.data.value;
          for (const item of messages) {
            const m = incoming.safeParse(item).data;
            if (!m) continue;
            const contact = contactFor(m.from);
            if (!recipients.has(contact)) continue;
            const text = (
              m.type === "text"
                ? m.text?.body
                : m.type === "button"
                  ? m.button?.text
                  : m.type === "interactive"
                    ? (m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title)
                    : undefined
            )?.trim();
            if (!text) continue;
            const stop = optOut(normalize(text));
            const thread = store.latest(space, contact);
            if (stop) store.set("wa-stop:" + contact, true);
            if (!thread || (!stop && stopped(contact))) continue;
            const at = Math.min(now(), Number(m.timestamp) * 1000);
            if (!stop && (at + day <= now() || at + 1000 <= thread.created)) continue;
            const event: Event = {
              id: thread.id,
              contact,
              at,
              text: text.length <= 1200 ? text : stop ? "STOP" : "[Message too long for automated review]",
              tooLong: text.length > 1200,
              stop,
              // Bind confirmation to the exact read-back already accepted by Graph at intake.
              proposalIndex:
                thread.proposal &&
                ["accepted", "sent", "delivered", "read"].includes(thread.messages.at(-1)?.delivery ?? "")
                  ? thread.messages.length - 1
                  : undefined,
            };
            store.enqueue(inbox, store.sign(`wa-in:${phone}:${m.id}`), event);
          }
          for (const item of statuses) {
            const s = receipt.safeParse(item).data;
            if (!s) continue;
            const contact = contactFor(s.recipient_id);
            if (!recipients.has(contact)) continue;
            const event: Event = { contact, status: s.status, ref: metaRef(s.id) };
            store.enqueue(inbox, store.sign(`${event.ref}:${s.status}`), event);
          }
        }
      // ACK durable intake before any calls to models, Graph or the TMS.
      res.sendStatus(200);
    });
  }

  async function create(contact: string, invite: boolean, fresh: () => Promise<Thread>) {
    if (!recipients.has(contact) || (invite && !name)) throw new Failure(400, "INVALID_INPUT");
    if (stopped(contact)) throw new Failure(409, "WA_STOPPED");
    const previous = store.latest(space, contact);
    if (
      previous &&
      (!previous.finished || previous.pending || previous.messages.some((m) => m.delivery === "queued"))
    )
      throw new Failure(409, "WA_BUSY");
    const c = await fresh();
    c.contact = contact;
    if (stopped(contact)) throw new Failure(409, "WA_STOPPED");
    if (invite && name && !c.finished) {
      c.template = { name, language: { code } };
      record(c, now(), "Operator confirmed WhatsApp test consent");
      message(c, now(), `WhatsApp template: ${name} (${code})`);
    }
    store.save(c);
    return c;
  }

  function failed(c: Thread, index: number, state: "failed" | "unknown" | "blocked", reason: string) {
    c.messages[index].delivery = state;
    record(c, now(), `WhatsApp: ${state}`, reason);
    if (!c.finished && !c.pending && c.status === "active" && index === c.messages.length - 1) {
      c.status = "waiting";
      c.proposal = undefined;
      c.outcome = "handoff";
      c.due = undefined;
      record(c, now(), "Assigned to operations", "Check WhatsApp delivery");
    }
  }
  async function consume(event: Event, key: string) {
    if ("status" in event) {
      const ref = store.get<{ id: string; index: number }>(event.ref);
      if (!ref) return;
      await locks.run(ref.id, async () => {
        const c = store.read(space, ref.id);
        if (!c || c.contact !== event.contact) return;
        const msg = c.messages[ref.index];
        const order: Delivery[] = ["accepted", "sent", "delivered", "read"];
        if (!msg?.delivery || !order.includes(msg.delivery)) return;
        if (event.status === "failed") {
          if (order.indexOf(msg.delivery) >= 2) return;
          failed(c, ref.index, "failed", `Message ${ref.index + 1}`);
        } else {
          if (order.indexOf(event.status) <= order.indexOf(msg.delivery)) return;
          msg.delivery = event.status;
          record(c, now(), `WhatsApp: ${event.status}`, `Message ${ref.index + 1}`);
        }
        store.save(c);
      });
      return;
    }
    await locks.run(event.id, async () => {
      const c = store.read(space, event.id);
      if (!c || c.contact !== event.contact || c.stopped || c.seen?.[key] !== undefined) return;
      if (
        !event.stop &&
        (!active(event.contact, c.id) || stopped(event.contact) || c.finished || event.at + day <= now())
      )
        return;
      if (!event.stop && !c.replyUntil) {
        if (!/^start[.!]?$/i.test(event.text)) return;
        c.replyUntil = event.at + day;
        (c.seen ??= {})[key] = c.messages.length;
        record(c, now(), "WhatsApp START received");
        if (c.status === "active") {
          c.due = now() + reminderMs;
          begin(c, now(), deps.policy(c));
        }
        store.save(c);
        return;
      }
      if (!event.stop && event.at + day < (c.replyUntil ?? 0)) return;
      if (
        !event.stop &&
        c.proposal &&
        accepts(normalize(event.text), c.proposal) &&
        (event.proposalIndex !== c.messages.length - 1 || event.at + 1000 <= c.messages[event.proposalIndex].at)
      ) {
        record(c, now(), "Early or stale WhatsApp confirmation ignored");
        store.save(c);
        return;
      }
      c.replyUntil = Math.max(c.replyUntil ?? 0, event.at + day);
      if (event.tooLong && !event.stop && !c.pending && c.status === "active") {
        c.status = "waiting";
        c.outcome = "handoff";
        c.proposal = undefined;
        c.due = undefined;
        record(c, now(), "Assigned to operations", "WhatsApp message exceeded 1,200 characters");
      }
      await deps.deliver(c, { text: event.text, nonce: key });
    });
  }

  async function send(c: Thread, contact: string, index: number) {
    const m = c.messages[index];
    const template = index === 0 ? c.template : undefined;
    if (
      (stopped(contact) && c.stopAck !== index) ||
      (!template && (c.replyUntil ?? 0) <= now()) ||
      (template && (c.replyUntil || template.name !== name || template.language.code !== code)) ||
      (c.finished && (index !== c.messages.length - 1 || c.outcome === "manual")) ||
      (c.status === "human" && m.from === "agent")
    ) {
      failed(c, index, "blocked", "Suppressed, superseded or outside the reply window");
      store.save(c);
      return;
    }
    // Graph offers no exactly-once send guarantee. An interrupted attempt must not be replayed.
    c.sending = index;
    m.delivery = "unknown";
    store.save(c);
    try {
      const response = await http(`https://graph.facebook.com/${version}/${phone}/messages`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipients.get(contact),
          ...(template
            ? { type: "template", template }
            : { type: "text", text: { preview_url: false, body: m.text } }),
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        failed(c, index, response.status >= 500 ? "unknown" : "failed", `Graph HTTP ${response.status}`);
      } else {
        const result = accepted.parse(await response.json());
        store.set(metaRef(result.messages[0].id), { id: c.id, index });
        m.delivery = "accepted";
        c.sent++;
        record(c, now(), "WhatsApp: accepted", `Message ${index + 1}`);
      }
    } catch {
      failed(c, index, "unknown", "Check Meta before contacting again");
    }
    c.sending = undefined;
    store.save(c);
  }
  // Recover interrupted sends once on process start, before accepting new turns.
  for (const contact of recipients.keys()) {
    const c = store.latest(space, contact);
    if (c && c.sending !== undefined) {
      failed(c, c.sending, "unknown", "Interrupted send; check Meta before contacting again");
      c.sending = undefined;
      store.save(c);
    }
  }
  async function receive() {
    for (const { key, event } of store.inbox<Event>(inbox)) {
      await consume(event, key);
      store.acknowledge(key);
    }
  }
  async function sendQueued() {
    await Promise.all(
      [...recipients.keys()].map(async (contact) => {
        const thread = store.latest(space, contact);
        if (!thread?.messages.some((m) => m.delivery === "queued")) return;
        await locks.run(thread.id, async () => {
          const c = store.read(space, thread.id)!;
          for (const [index, m] of c.messages.entries()) {
            if (m.delivery === "queued") await send(c, contact, index);
          }
        });
      }),
    );
  }
  const testers = [...recipients].map(([key, n]) => ({ key, label: `•••• ${n.slice(-4)}` }));
  return { webhook, create, ready, receive, sendQueued, settings: { testers, template: name || undefined } };
}

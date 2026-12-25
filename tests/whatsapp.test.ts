import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../server/app.ts";
import { synthetic } from "../server/demo.ts";
import { day, type Dashboard, type Detail } from "../shared/types.ts";

const sender = "555123456";
const recipient = "15551230001";
const env = {
  DATA_DIR: ":memory:",
  OPS_TOKEN: "private-test-operator",
  TMS_API_KEY: "fake-wa-tms",
  WHATSAPP_ACCESS_TOKEN: "fake-access",
  WHATSAPP_APP_SECRET: "fake-secret",
  WHATSAPP_PHONE_NUMBER_ID: sender,
  WHATSAPP_VERIFY_TOKEN: "test-verify-value-123",
  WHATSAPP_TEST_RECIPIENTS: `+${recipient},15551230002`,
  WHATSAPP_TEMPLATE_NAME: "hello_world",
};
const webhook = "/api/whatsapp/webhook";
const start = Date.parse("2026-12-21T09:00:00+05:30");
async function serve(overrides: NodeJS.ProcessEnv = {}, graph?: typeof fetch) {
  let time = start;
  const writes: string[] = [];
  const outbound: {
    url: string;
    auth: string | null;
    body: { to: string; type: string; text?: { body: string }; template?: object };
  }[] = [];
  const x = await createApp(
    { ...env, ...overrides },
    {
      empty: true,
      time: () => time,
      http: async (url, init) => {
        if (String(url).endsWith("/sandbox/ndr"))
          return Response.json(synthetic("CUSTOMER_NOT_REACHABLE", "en", "Test", "Plum", time));
        if (init?.method === "GET") {
          const n = synthetic("COD_NOT_READY", "en", "Feed", "Plum", time);
          n.customer.phone = recipient;
          return Response.json({ data: [n] });
        }
        writes.push(new URL(String(url)).pathname);
        return Response.json({});
      },
      whatsappHttp: async (url, init) => {
        outbound.push({
          url: String(url),
          auth: new Headers(init?.headers).get("Authorization"),
          body: JSON.parse(String(init?.body)),
        });
        return graph ? graph(url, init) : Response.json({ messages: [{ id: `out-${outbound.length}` }] });
      },
    },
  );
  const server = x.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}`;
  const request = (path: string, body?: object, auth = true) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(auth && { Authorization: `Bearer ${env.OPS_TOKEN}` }),
      },
      body: body && JSON.stringify(body),
    });
  const dashboard = async (auth = true): Promise<Dashboard> =>
    (await request("/api/ops/dashboard", undefined, auth)).json();
  const create = async (invite = false, idx = 0) => {
    const tester = (await dashboard()).whatsapp!.testers[idx].key;
    return request("/api/ops/whatsapp", { tester, reason: "CUSTOMER_NOT_REACHABLE", lang: "en", invite });
  };
  const thread = async (id: string): Promise<Detail> => (await request(`/api/ops/threads/${id}`)).json();
  const op = (id: string, op: string, text?: string) => request(`/api/ops/threads/${id}`, { op, text });
  const msg = (id: string, body: string, from = recipient) => ({
    id,
    from,
    timestamp: String(Math.floor(time / 1000)),
    type: "text",
    text: { body },
  });
  const post = async (messages: object[], statuses: object[] = [], phone = sender, tamper = false) => {
    const raw = JSON.stringify(
      {
        object: "whatsapp_business_account",
        entry: [
          {
            changes: [
              {
                field: "messages",
                value: {
                  messaging_product: "whatsapp",
                  metadata: { phone_number_id: phone },
                  messages,
                  statuses,
                },
              },
            ],
          },
        ],
      },
      null,
      2,
    );
    const sig = createHmac("sha256", env.WHATSAPP_APP_SECRET).update(raw).digest("hex");
    return fetch(base + webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + sig },
      body: raw + (tamper ? " " : ""),
    });
  };
  return {
    ...x,
    request,
    dashboard,
    create,
    thread,
    op,
    msg,
    post,
    outbound,
    writes,
    advance: (ms: number) => {
      time += ms;
    },
    close: () => {
      server.close();
      x.store.db.close();
    },
  };
}

test("Meta challenge, raw HMAC, private access, sender isolation and no automatic feed outreach", async (t) => {
  const a = await serve();
  t.after(a.close);
  const check = webhook + "?hub.mode=subscribe&hub.challenge=000123&hub.verify_token=";
  assert.equal((await a.request(check + "wrong")).status, 403);
  assert.equal(await (await a.request(check + env.WHATSAPP_VERIFY_TOKEN)).text(), "000123");
  assert.equal((await a.request(webhook, {})).status, 403);
  assert.equal((await a.request("/api/ops/whatsapp", {}, false)).status, 403);
  assert.equal((await a.dashboard(false)).whatsapp, undefined);
  const settings = (await a.dashboard()).whatsapp!;
  assert(!JSON.stringify(settings).includes(recipient));
  assert.equal(
    (await a.request("/api/ops/whatsapp", { tester: "a".repeat(43), reason: "COD_NOT_READY", lang: "hi" }))
      .status,
    400,
  );
  await a.pollOnce();
  a.advance(31 * 60000);
  await a.runDue();
  const c: Detail = await (await a.create()).json();
  assert(!c.link);
  assert.equal((await a.create()).status, 409);
  const startMsg = a.msg("in-1", "START");
  assert.equal((await a.post([startMsg], [], sender, true)).status, 403);
  await a.post([startMsg], [], "wrong");
  await a.post([
    a.msg("other", "START", "15551230002"),
    a.msg("unknown", "START", "15551230003"),
    a.msg("random", "yes"),
  ]);
  await a.runDue();
  assert.equal(a.outbound.length, 0);
  assert.equal((await a.post([startMsg])).status, 200);
  await a.runDue();
  assert.equal(a.outbound[0].url, `https://graph.facebook.com/v25.0/${sender}/messages`);
  assert.equal(a.outbound[0].auth, "Bearer fake-access");
  assert.equal(a.outbound[0].body.to, recipient);
  assert.match(a.outbound[0].body.text!.body, /STOP/);
});

test("approved template, signed inbound deduplication, ordered receipts and one confirmed TMS write", async (t) => {
  const a = await serve();
  t.after(a.close);
  const { id } = await (await a.create(true)).json();
  await a.runDue();
  assert.deepEqual(a.outbound[0].body.template, { name: "hello_world", language: { code: "en_US" } });
  const status = (status: string) => ({ id: "out-1", status, recipient_id: recipient });
  await a.post(
    [a.msg("start", "START")],
    [status("delivered"), status("read"), status("read"), status("sent")],
  );
  await a.runDue();
  assert.equal((await a.thread(id)).messages[0].delivery, "read");
  const turn = a.msg("question", "Tomorrow morning");
  await Promise.all([a.post([turn, a.msg("too-early", "yes")]), a.post([turn])]);
  await a.runDue();
  assert.equal((await a.thread(id)).proposal?.kind, "reattempt");
  assert.equal(a.writes.length, 0);
  const yes = { ...a.msg("confirm", ""), type: "interactive", interactive: { button_reply: { title: "Yes" } } };
  await a.post([yes, yes]);
  await a.runDue();
  await a.post([yes]);
  await a.runDue();
  assert.equal(a.writes.length, 1);
  assert.match(a.writes[0], /\/reattempt$/);
  const c = await a.thread(id);
  assert.equal(c.status, "resolved");
  assert.equal(c.received, 2);
  assert.equal(a.outbound.length, 4);
  assert.equal(c.events.filter((e) => e.title === "WhatsApp: read").length, 1);
  for (const field of [recipient, env.WHATSAPP_ACCESS_TOKEN, env.WHATSAPP_APP_SECRET, "out-1"])
    assert(!JSON.stringify(c).includes(field));
});

test("operator takeover respects the window; STOP blocks queued messages and future tests", async (t) => {
  const a = await serve();
  t.after(a.close);
  const { id } = await (await a.create()).json();
  await a.post([a.msg("start", "START")]);
  await a.runDue();
  await a.op(id, "take");
  await a.post([a.msg("hi", "Hello")]);
  await a.runDue();
  assert.equal(a.outbound.length, 1);
  await a.op(id, "send", "I'm here");
  await a.runDue();
  assert.equal(a.outbound.at(-1)?.body.text?.body, "I'm here");
  a.advance(day);
  assert.equal((await a.op(id, "send", "late")).status, 409);
  await a.post([a.msg("again", "Hello")]);
  await a.runDue();
  await a.op(id, "send", "cancel this");
  await a.post([a.msg("stop", "STOP"), a.msg("late", "yes")]);
  await a.runDue();
  await a.post([a.msg("stop", "STOP")]);
  await a.runDue();
  assert.equal(a.outbound.length, 3);
  assert(!JSON.stringify(a.outbound).includes("cancel this"));
  assert.equal(a.writes.length, 1);
  assert.match(a.writes[0], /opt-out$/);
  assert.equal((await a.thread(id)).stopped, true);
  assert.equal((await a.create(true)).status, 409);
  assert.equal((await a.create(false, 1)).status, 200);
});

test("one WhatsApp reminder followed by silent handoff, no reminder outside the window", async (t) => {
  const a = await serve();
  t.after(a.close);
  const { id } = await (await a.create()).json();
  await a.post([a.msg("start", "START")]);
  await a.runDue();
  a.advance(30 * 60000);
  await a.runDue();
  await a.runDue();
  a.advance(90 * 60000);
  await a.runDue();
  assert.equal((await a.thread(id)).outcome, "no_reply");
  assert.equal(a.outbound.length, 2);
  const b = await serve();
  t.after(b.close);
  await b.create();
  await b.post([b.msg("start", "START")]);
  await b.runDue();
  b.advance(day);
  await b.runDue();
  assert.equal(b.outbound.length, 1);
});

test("webhook survives restart, encrypted pending text is replayed once; ambiguous Graph failures go to ops", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wa-test-"));
  try {
    const a = await serve({ DATA_DIR: dir });
    const { id } = await (await a.create()).json();
    await a.post([a.msg("start", "START"), a.msg("private-id", "Tomorrow morning")]);
    a.close();
    for (const file of readdirSync(dir)) {
      const bytes = readFileSync(join(dir, file));
      for (const s of ["Tomorrow morning", "private-id", recipient, env.TMS_API_KEY])
        assert(!bytes.includes(s));
    }
    const b = await serve({ DATA_DIR: dir }, async () => {
      throw new Error("network");
    });
    try {
      await b.runDue();
      await b.post([b.msg("private-id", "Tomorrow morning")]);
      await b.runDue();
      const c = await b.thread(id);
      assert.equal(c.status, "waiting");
      assert.equal(c.messages.at(-1)?.delivery, "unknown");
      assert.equal(c.received, 1);
      assert.equal(b.outbound.length, 2);
      assert.equal(b.writes.length, 0);
    } finally {
      b.close();
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("Graph rejection and failed receipts surface in ops without retrying or exposing provider details", async (t) => {
  const a = await serve({}, async () =>
    Response.json({ error: { message: "provider-private-detail" } }, { status: 401 }),
  );
  t.after(a.close);
  const { id } = await (await a.create(true)).json();
  await a.runDue();
  await a.runDue();
  const c = await a.thread(id);
  assert.equal(a.outbound.length, 1);
  assert.equal(c.status, "waiting");
  assert.equal(c.sent, 0);
  assert.equal(c.messages[0].delivery, "failed");
  assert(!JSON.stringify(c).includes("provider-private-detail"));
  const b = await serve();
  t.after(b.close);
  const other = await (await b.create()).json();
  await b.post([b.msg("start", "START")]);
  await b.runDue();
  await b.post([], [{ id: "out-1", recipient_id: recipient, status: "failed" }]);
  await b.runDue();
  assert.equal((await b.thread(other.id)).status, "waiting");
  b.advance(31 * 60000);
  await b.runDue();
  assert.equal(b.outbound.length, 1);
});

test("webhook is absent without Meta configuration", async (t) => {
  const a = await serve({
    WHATSAPP_PHONE_NUMBER_ID: "",
    WHATSAPP_APP_SECRET: "",
    WHATSAPP_ACCESS_TOKEN: "",
    WHATSAPP_VERIFY_TOKEN: "",
    WHATSAPP_TEST_RECIPIENTS: "",
  });
  t.after(a.close);
  assert.equal((await a.request(webhook)).status, 404);
  assert.equal((await a.dashboard()).whatsapp, undefined);
});

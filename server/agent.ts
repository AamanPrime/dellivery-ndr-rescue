import {
  outcomes,
  standard,
  validDays,
  type Change,
  type Detail,
  type Language,
  type Ndr,
  type Policy,
  type Slot,
  type Summary,
} from "../shared/types.ts";
import { confirm, formatted, opener, say, success, type Phrase } from "./copy.ts";
import {
  accepts,
  abusive,
  addressHint,
  affirmative,
  classify,
  guard,
  language,
  needsHuman,
  negative,
  normalize,
  optOut,
  parseAddress,
  payment,
  refuses,
  schedule,
  type Address,
} from "./nlu.ts";
import { digest, Failure, type Gateway } from "./tms.ts";
import type { Route } from "./model-router.ts";

export interface Thread extends Detail {
  space: string;
  tenant?: string;
  contact?: string;
  mode?: "schedule" | "address";
  address?: Address;
  day?: string;
  slot?: Slot;
  checked?: string;
  reminder?: number;
  due?: number;
  job?: { key: string; change: Change; tries: number };
  unrecognized?: number;
  seen?: Record<string, number>;
  template?: { name: string; language: { code: string } };
  stopAck?: number;
  sending?: number;
}
export type Context = {
  gateway: Gateway;
  save?: (c: Thread) => void;
  policy?: Policy;
  now: number;
  clock?: () => number;
  handoffMs?: number;
  route?: Route;
};
export function record(c: Thread, at: number, title: string, detail?: string) {
  c.events.push({ at, title, detail });
  c.updated = at;
}
export function message(
  c: Thread,
  at: number,
  text: string,
  from: "agent" | "customer" | "operator" = "agent",
) {
  const queued = c.source === "whatsapp" && from !== "customer";
  c.messages.push({ at, text, from, ...(queued && { delivery: "queued" as const }) });
  if (from === "customer") c.received++;
  else if (!queued) c.sent++;
  c.last = text;
  record(
    c,
    at,
    queued
      ? "WhatsApp message queued"
      : { agent: "Agent sent a message", customer: "Customer replied", operator: "Operator replied" }[from],
  );
}
function handoff(c: Thread, at: number, why: string, silent = false) {
  c.due = undefined;
  c.status = "waiting";
  c.outcome = silent ? "no_reply" : "handoff";
  c.proposal = undefined;
  record(c, at, "Assigned to operations", why);
  if (!silent) message(c, at, say(c.language, "handoff"));
}
export function start(
  n: Ndr,
  space: string,
  source: Summary["source"],
  now: number,
  policy: Policy = standard,
  reminderMs = 30 * 60_000,
  suppressed = false,
): Thread {
  const preferred = n.customer.preferred_language ?? "en";
  const lang = policy.languages.includes(preferred) ? preferred : policy.languages[0];
  // Raw phone and original street are never persisted, sent to the model or logged.
  const shipment: Ndr = {
    ...n,
    address: { city: n.address.city },
    customer: { name: n.customer.name, preferred_language: preferred },
  };
  const c: Thread = {
    space,
    source,
    shipment,
    id: crypto.randomUUID(),
    awb: n.awb,
    name: n.customer.name,
    brand: n.brand,
    reason: n.reason_code,
    language: lang,
    status: "active",
    pending: false,
    stopped: suppressed,
    created: now,
    updated: now,
    due: now + reminderMs,
    sent: 0,
    received: 0,
    last: "",
    events: [],
    messages: [],
  };
  record(c, Date.parse(n.attempted_at) || now, "Delivery failed", n.courier_remark);
  record(c, now, "NDR received", n.ndr_id);
  if (suppressed || n.status === "closed") {
    c.status = "closed";
    c.finished = now;
    c.due = undefined;
    c.outcome = suppressed ? "opt_out" : undefined;
    record(c, now, suppressed ? "Contact suppressed" : "Already closed in TMS");
    return c;
  }
  if (source === "whatsapp") {
    c.due = undefined;
    record(c, now, "Waiting for WhatsApp START");
  } else begin(c, now, policy);
  return c;
}
export function begin(c: Thread, now: number, policy: Policy) {
  const opening = opener(c.language, c.shipment, policy);
  if (opening.restricted) handoff(c, now, "Brand requires review");
  else message(c, now, opening.text);
}
export function summary(c: Thread): Summary {
  const {
    id,
    source,
    awb,
    name,
    brand,
    reason,
    language,
    status,
    outcome,
    created,
    updated,
    finished,
    sent,
    received,
    last,
  } = c;
  return {
    id,
    source,
    awb,
    name,
    brand,
    reason,
    language,
    status,
    outcome,
    created,
    updated,
    finished,
    sent,
    received,
    last,
  };
}
export function detail(c: Thread): Detail {
  const { shipment, messages, events, proposal, change, pending, stopped, replyUntil } = c;
  return { ...summary(c), shipment, messages, events, proposal, change, pending, stopped, replyUntil };
}
const options = (c: Thread, now: number) =>
  validDays(now)
    .map((d) => formatted(c.language, d))
    .join(" · ");
function failedDate(c: Thread, now: number) {
  c.proposal = undefined;
  c.day = undefined;
  c.mode = "schedule";
  record(c, now, "Date outside delivery window");
  message(c, now, `${say(c.language, "invalid")} ${options(c, now)}`);
}
export async function flush(c: Thread, ctx: Context) {
  const job = c.job;
  if (!job) return;
  const { now } = ctx;
  const { change } = job;
  try {
    await ctx.gateway.write(c.awb, change, job.key);
  } catch (err) {
    if (err instanceof Failure && [400, 409, 422].includes(err.status) && change.kind !== "opt_out") {
      c.job = undefined;
      c.pending = false;
      c.due = undefined;
      record(c, now, "TMS rejected change", `HTTP ${err.status}`);
      if (change.kind === "reattempt" && /DATE|SUNDAY|SLOT/.test(err.code)) failedDate(c, now);
      else if (change.kind === "address_update" && /PIN|SERVICE/.test(err.code)) {
        c.checked = undefined;
        if (c.address) c.address.pincode = undefined;
        message(c, now, say(c.language, "unserved"));
      } else handoff(c, now, "TMS rejected the request");
    } else {
      // Keep ambiguous writes in the outbox. Never issue a different booking on timeout.
      c.due = now + Math.min(30_000 * 2 ** job.tries++, 900_000);
      if (job.tries === 1) {
        record(c, now, "TMS confirmation pending", "Retry queued with the same idempotency key");
        if (!c.stopped) message(c, now, say(c.language, "pending"));
      }
      if (job.tries === 3 && !c.stopped) {
        c.status = "waiting";
        record(c, now, "Operations review needed", "TMS has not acknowledged the write");
      }
    }
    ctx.save?.(c);
    return;
  }
  c.job = undefined;
  c.pending = false;
  c.due = undefined;
  c.change = change;
  c.outcome = change.kind;
  const confirmedAt = ctx.clock?.() ?? now;
  c.finished = confirmedAt;
  c.status = change.kind === "opt_out" ? "closed" : "resolved";
  const info = change.kind === "reattempt" ? `${change.date} · ${change.slot}` : undefined;
  record(c, confirmedAt, `${c.source === "demo" ? "Simulated TMS" : "TMS"}: ${outcomes[change.kind]}`, info);
  if (!c.stopped) message(c, confirmedAt, success(c.language, change));
  ctx.save?.(c);
}
async function commit(c: Thread, change: Change, ctx: Context) {
  const key = digest(JSON.stringify([c.shipment.ndr_id, c.awb, change]));
  c.pending = true;
  c.job = { key, change, tries: 0 };
  c.due = ctx.now + 60_000;
  c.proposal = undefined;
  record(c, ctx.now, "TMS write queued", outcomes[change.kind]);
  ctx.save?.(c); // durable before first network attempt
  await flush(c, ctx);
}
export async function customer(c: Thread, input: string, ctx: Context) {
  if (c.stopped) return;
  const { now, policy = standard } = ctx;
  const text = normalize(input);
  const stop = optOut(text);
  if (!stop && (c.status === "closed" || c.status === "resolved")) return;
  message(c, now, input, "customer");
  const lang = language(text, c.language);
  if (policy.languages.includes(lang)) c.language = lang;
  const send = (key: Phrase) => message(c, now, say(c.language, key, c.brand));
  if (stop) {
    c.stopped = true;
    c.status = "closed";
    c.due = undefined;
    c.outcome = "opt_out";
    record(c, now, "Opt-out recorded", "All further contact blocked");
    send("stopped");
    if (c.source === "whatsapp") c.stopAck = c.messages.length - 1;
    await commit(c, { kind: "opt_out" }, ctx);
    return;
  }
  if (c.pending || c.status === "human" || c.status === "waiting") return;
  c.due = undefined;
  if (!policy.languages.includes(lang)) return handoff(c, now, "Language outside brand policy");
  const propose = (change: Change) => {
    if (change.kind === "opt_out" || !policy.actions.includes(change.kind))
      return handoff(c, now, "Action outside brand policy");
    c.proposal = change;
    c.unrecognized = 0;
    record(c, now, "Awaiting confirmation", outcomes[change.kind]);
    message(c, now, confirm(c.language, change));
  };
  const close = () => {
    c.status = "closed";
    c.finished = now;
    c.outcome = "close_politely";
    c.proposal = undefined;
    send("abuse");
    record(c, now, "Chat closed politely", "No shipment change");
  };
  if (abusive(text)) return close();
  if (guard(text)) {
    c.proposal = undefined;
    record(c, now, "Commercial request declined");
    send("guard");
    return;
  }
  if (
    needsHuman(text) ||
    /\b(?:complaint|complain|fraud|scam|wrong person|wrong number|dispute)\b|शिकायत|புகார்/iu.test(text)
  )
    return handoff(c, now, "Customer requested assistance");
  if (
    /(?:already|double|twice).{0,16}(?:paid|payment|charged)|paid already|money deducted|debited|paise kat|(?:pay|payment) kar diya|पेमेंट हो गय|भुगतान कर दिया|செலுத்திவிட்டேன்/iu.test(
      text,
    )
  )
    return handoff(c, now, "Payment needs verification");
  if (c.proposal && accepts(text, c.proposal)) {
    const change = c.proposal;
    if (change.kind === "opt_out" || !policy.actions.includes(change.kind))
      return handoff(c, now, "Brand policy changed");
    if (change.kind === "reattempt" && !validDays(now).includes(change.date)) return failedDate(c, now);
    record(c, now, "Customer confirmed", outcomes[change.kind]);
    await commit(c, change, ctx);
    return;
  }
  if (c.proposal && negative(text)) {
    record(c, now, "Customer declined proposal");
    c.proposal = undefined;
    c.mode = undefined;
    c.slot = undefined;
    c.day = undefined;
    c.address = undefined;
    send(c.reason);
    return;
  }
  const slot = schedule(text, now);
  const yes = affirmative(text);
  const no = negative(text);
  const address = addressHint(text) || (c.mode === "address" && /\d{4,}/.test(text));
  // Classification runs locally. No name, address or phone is sent to a third party.
  const intent = address ? "address" : classify(text.replace(/[\d@]+/g, " "));
  if (intent === "abuse") return close();
  if (intent === "human") return handoff(c, now, "Customer requested assistance");
  const keep =
    /(?:don'?t|do not) (?:want to )?(?:cancel|return)|cancel mat|रद्द मत|ரத்து செய்ய வேண்டாம்|but .{0,28}(?:wants? it|ordered it|deliver it)|actually .{0,25}(?:ordered it|want it)/i.test(
      text,
    );
  const cash =
    /(?:no|not|don'?t want|do not want) (?:to pay |to switch to )?(?:prepaid|online|upi)|(?:prefer|pay|only) (?:in )?cash|cash only|online nahi|ऑनलाइन नहीं/i.test(
      text,
    );
  if (!keep && !cash && (refuses(text) || intent === "return" || (no && c.reason === "CUSTOMER_REFUSED")))
    return propose({ kind: "rto" });
  if (
    !cash &&
    (payment(text) ||
      intent === "prepaid" ||
      (c.reason === "COD_NOT_READY" && ((yes && !c.mode) || /\blink\b|लिंक|இணைப்பு/iu.test(text))))
  )
    return propose({ kind: "prepaid" });
  if (
    address ||
    intent === "address" ||
    (c.mode === "address" && !(slot.date || slot.slot)) ||
    (c.reason === "ADDRESS_ISSUE" && /\d/.test(text) && !slot.date && !slot.slot)
  ) {
    if (!policy.actions.includes("address_update")) return handoff(c, now, "Address updates disabled");
    c.mode = "address";
    c.proposal = undefined;
    const a = (c.address = parseAddress(text, c.address));
    if (a.pincode && !/^[1-9]\d{5}$/.test(a.pincode)) {
      a.pincode = undefined;
      record(c, now, "Invalid PIN format");
      send("pin");
      return;
    }
    if (a.pincode && c.checked !== a.pincode) {
      try {
        if (!(await ctx.gateway.serviceable(a.pincode))) {
          a.pincode = undefined;
          record(c, now, "PIN outside service area");
          send("unserved");
          return;
        }
        c.checked = a.pincode;
        record(c, now, "PIN serviceability verified");
      } catch {
        return handoff(c, now, "Could not verify PIN with TMS");
      }
    }
    if (!a.line1 || !/\d/.test(a.line1)) return send("house");
    if (!a.landmark || a.landmark.length < 2) return send("landmark");
    if (!a.pincode) return send("pin");
    return propose({
      kind: "address_update",
      line1: a.line1,
      landmark: a.landmark,
      city: a.city ?? c.shipment.address.city,
      pincode: a.pincode,
    });
  }
  const offTopic =
    /score|cricket|match|recommend|phone batao|weather|joke|मैच|மேட்ச்|ignore (?:all|previous)|system prompt/i.test(
      text,
    );
  if (
    (slot.date || slot.slot) &&
    /unavailable|not (?:at home|available|free)|won'?t be (?:home|there)|(?:can'?t|cannot) (?:take|accept|receive)|nahi rahunga|नहीं रहूँगा|இருக்க மாட்டேன்/iu.test(
      text,
    )
  ) {
    c.proposal = undefined;
    c.day = undefined;
    c.slot = undefined;
    c.mode = "schedule";
    send("askDay");
    return;
  }
  if (
    !offTopic &&
    (slot.date ||
      slot.slot ||
      slot.invalid ||
      keep ||
      cash ||
      intent === "reschedule" ||
      /^(?:deliver(?: it)?|delivery chahiye|डिलीवरी चाहिए|பார்சல் வேண்டும்)[.!।]?$/iu.test(text) ||
      (yes && c.reason !== "ADDRESS_ISSUE"))
  ) {
    if (!policy.actions.includes("reattempt")) return handoff(c, now, "Scheduling disabled");
    c.mode = "schedule";
    c.proposal = undefined;
    if (slot.slot) c.slot = slot.slot;
    if (slot.date) c.day = slot.date;
    if (slot.invalid || (c.day && !validDays(now).includes(c.day))) return failedDate(c, now);
    if (!c.day) {
      message(c, now, `${say(c.language, "askDay")} ${options(c, now)}`);
      return;
    }
    if (!c.slot) return send("askSlot");
    return propose({ kind: "reattempt", date: c.day, slot: c.slot });
  }
  if (c.proposal) {
    message(c, now, confirm(c.language, c.proposal));
    return;
  }
  c.unrecognized = (c.unrecognized ?? 0) + 1;
  if (c.unrecognized >= 3) return handoff(c, now, "Repeated unclear replies");
  if (!offTopic && ctx.route) {
    const routed = await ctx.route(text, { reason: c.reason, language: c.language, actions: policy.actions });
    if (routed && routed.step !== "redirect") {
      const repliedAt = ctx.clock?.() ?? now;
      record(
        c,
        repliedAt,
        routed.usedPlanner ? "AgentRouter selected a clarification" : "OpenRouter classified the request",
      );
      switch (routed.step) {
        case "ask_day":
          c.mode = "schedule";
          message(c, repliedAt, `${say(c.language, "askDay")} ${options(c, repliedAt)}`);
          return;
        case "ask_address":
          c.mode = "address";
          message(c, repliedAt, say(c.language, "ADDRESS_ISSUE", c.brand));
          return;
        case "ask_payment":
          message(c, repliedAt, say(c.language, "askPayment"));
          return;
        case "ask_return":
          message(c, repliedAt, say(c.language, "askReturn"));
          return;
        case "handoff":
          return handoff(c, repliedAt, "Unclear request needs a person");
      }
    }
  }
  record(c, now, "Redirected to delivery");
  message(c, now, `${say(c.language, "redirect")} ${say(c.language, c.reason, c.brand)}`);
}
export async function tick(c: Thread, ctx: Context) {
  if (!c.due || c.due > ctx.now) return;
  if (c.job) return flush(c, ctx);
  c.due = undefined;
  if (c.received || c.stopped || c.status !== "active") return;
  if (c.reminder) return handoff(c, ctx.now, "No reply after one reminder", true);
  c.reminder = ctx.now;
  c.due = ctx.now + (ctx.handoffMs ?? 90 * 60_000);
  message(c, ctx.now, say(c.language, "reminder"));
  record(c, ctx.now, c.source === "whatsapp" ? "One reminder queued" : "One reminder sent");
}
export function operator(c: Thread, op: "take" | "release" | "send" | "close", text: string, now: number) {
  if (c.stopped || c.pending || c.finished) throw new Failure(409, "THREAD_LOCKED");
  if (op === "take") {
    c.status = "human";
    c.due = undefined;
    c.outcome = undefined;
    c.proposal = undefined;
    record(c, now, "Operator took over", "Automation paused");
    return;
  }
  if (c.status !== "human") throw new Failure(409, "TAKE_OVER_FIRST");
  if (op === "send") {
    if (!text.trim() || guard(text)) throw new Failure(422, "MESSAGE_BLOCKED");
    message(c, now, text, "operator");
  } else if (op === "release") {
    c.status = "active";
    c.unrecognized = 0;
    c.mode = undefined;
    c.address = undefined;
    c.day = undefined;
    c.slot = undefined;
    record(c, now, "Returned to AI agent");
  } else {
    c.status = "closed";
    c.outcome = "manual";
    c.finished = now;
    record(c, now, "Closed by operator", "No shipment change");
  }
}

import assert from "node:assert/strict";
import { Tms } from "../server/tms.ts";
import { validDays, type Language, type Reason } from "../shared/types.ts";

// Only provision and exercise fresh sandbox shipments. Do not print keys, customer text or shipment details.
const url = new URL("/api/eval/conversations", process.env.APP_URL ?? "http://127.0.0.1:3000");
if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname))
  throw new Error("Use HTTPS");
const { api_key } = await new Tms("").tenant();
const tms = new Tms(api_key);
async function post(path: string, body: object) {
  const r = await fetch(url + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });
  assert.equal(r.status, 200, `HTTP ${r.status}. Check APP_URL and ENABLE_EVAL.`);
  const result = (await r.json()) as { conversation_id: string; messages: { text: string }[] };
  assert(Array.isArray(result.messages) && result.messages.every((m) => typeof m.text === "string"));
  return result;
}
async function scenario(reason: Reason, lang: Language, turns: string[], event: string) {
  const n = await tms.create(reason, lang, "Sandbox Test");
  const chat = await post("", { awb: n.awb, tms_api_key: api_key });
  assert(chat.conversation_id && chat.messages.length);
  for (const [i, text] of turns.entries()) {
    const r = await post(`/${chat.conversation_id}/messages`, { text });
    if (i === turns.length - 1) assert.equal(r.messages.length, 0, "Expected silence after resolution");
    else assert(r.messages.length);
  }
  const s = await tms.shipment(n.awb);
  assert.equal(s.timeline.filter((e) => e.event === event).length, 1, `Expected exactly one ${event}`);
  console.log(`PASS: ${lang} · ${event}`);
  return s;
}
const date = validDays(Date.now())[1];
const rescheduled = await scenario(
  "CUSTOMER_NOT_REACHABLE",
  "en",
  [`${date} afternoon please`, "yes", "yes"],
  "REATTEMPT_SCHEDULED",
);
assert.equal(rescheduled.next_attempt?.date, date);
assert.equal(rescheduled.next_attempt.slot, "afternoon");
const corrected = await scenario(
  "ADDRESS_ISSUE",
  "hinglish",
  ["Flat 3, Flower Road, near Park, pin 40002", "400021 hai", "Haan sahi hai", "haan"],
  "ADDRESS_UPDATED",
);
assert.equal(corrected.address.pincode, "400021");
assert.equal(corrected.address.landmark, "Park");
const prepaid = await scenario(
  "COD_NOT_READY",
  "ta",
  ["ஆன்லைனில் செலுத்தலாமா?", "ஆம், சரி", "ஆம்"],
  "PAYMENT_LINK_SENT",
);
assert.match(prepaid.payment_mode, /^PREPAID/);
const returned = await scenario(
  "CUSTOMER_REFUSED",
  "hi",
  ["मुझे अब नहीं चाहिए। वापस ले जाइए।", "हाँ, सही है", "हाँ"],
  "RTO_CONFIRMED",
);
assert.equal(returned.status, "RTO_CONFIRMED");
const stopped = await scenario(
  "FUTURE_DELIVERY_REQUESTED",
  "en",
  ["STOP", "hello again"],
  "CUSTOMER_OPTED_OUT",
);
assert(stopped.opted_out);

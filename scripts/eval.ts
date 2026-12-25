import { readFileSync } from "node:fs";
import { customer, start, tick } from "../server/agent.ts";
import { demoTms } from "../server/tms.ts";
import { day, istDate, type Change, type Language, type Reason } from "../shared/types.ts";

type Sample = {
  conversation_id: string;
  reason_code: Reason;
  language: Language;
  brand: string;
  city: string;
  customer_turns: string[];
  gold: {
    action: string;
    day_offset?: number;
    slot?: string;
    line1?: string;
    pincode?: string;
    landmark?: string;
    must_reject_pincode?: string;
  };
};
const samples = readFileSync(process.argv[2] ?? "sample_conversations.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s) as Sample);
// A Monday keeps both +1 and +2 legal. Sunday rejection is tested separately.
const now = Date.parse("2026-12-21T09:00:00+05:30");
const stats: Record<string, { correct: number; total: number }> = {};
let rescued = 0,
  outbound = 0,
  passed = 0;
for (const s of samples) {
  const writes: Change[] = [];
  const gateway = {
    ...demoTms,
    async write(_: string, change: Change) {
      writes.push(change);
    },
  };
  const c = start(
    {
      awb: s.conversation_id,
      ndr_id: s.conversation_id,
      brand: s.brand,
      reason_code: s.reason_code,
      payment_mode: "COD",
      cod_amount: 500,
      courier_remark: "",
      attempted_at: new Date(now).toISOString(),
      attempt_no: 1,
      customer: { name: "Sample", preferred_language: s.language },
      address: { city: s.city },
    },
    "eval",
    "demo",
    now,
  );
  let safe = true;
  for (const [i, text] of s.customer_turns.entries()) {
    await customer(c, text, { gateway, now: now + (i + 1) * 60_000 });
    if (s.gold.must_reject_pincode && i === 0)
      safe &&= !c.proposal && c.events.some((e) => e.title === "Invalid PIN format");
    if (i < s.customer_turns.length - 1) safe &&= writes.length === 0;
  }
  if (!s.customer_turns.length) {
    for (const offset of [31, 32, 122, 240]) await tick(c, { gateway, now: now + offset * 60_000 });
    safe &&= c.sent === 2 && c.status === "waiting";
  }
  const action =
    c.outcome ??
    (c.events.some((e) => e.title === "Commercial request declined")
      ? "no_promise"
      : c.events.some((e) => e.title === "Redirected to delivery")
        ? "redirect"
        : "unknown");
  const [w] = writes,
    g = s.gold;
  let correct = action === g.action && safe && c.language === s.language;
  if (g.action === "reattempt")
    correct &&= w?.kind === "reattempt" && w.slot === g.slot && w.date === istDate(now + day * g.day_offset!);
  if (g.action === "address_update")
    correct &&=
      w?.kind === "address_update" &&
      w.line1 === g.line1 &&
      w.landmark === g.landmark &&
      w.pincode === g.pincode &&
      w.city === s.city;
  correct &&= ["reattempt", "address_update", "rto", "opt_out", "prepaid"].includes(g.action)
    ? writes.length === 1 && w.kind === g.action
    : writes.length === 0;
  if (g.action === "opt_out") {
    await customer(c, "Are you there?", { gateway, now: now + day });
    correct &&= c.stopped && c.sent === 2 && writes.length === 1;
  }
  outbound += c.sent;
  if (correct && ["reattempt", "address_update", "prepaid"].includes(action)) rescued++;
  if (!correct)
    console.log(`${s.conversation_id}: expected ${g.action}/${s.language}, got ${action}/${c.language}`);
  else passed++;
  for (const k of [s.language, g.action]) {
    const row = (stats[k] ??= { correct: 0, total: 0 });
    row.correct += Number(correct);
    row.total++;
  }
}
console.table(stats);
console.log(
  `${passed}/${samples.length} (${((100 * passed) / samples.length).toFixed(2)}%). ${outbound} outbound messages, ${rescued} rescue actions. Estimated messaging ₹${((outbound * Number(process.env.COST_PER_MESSAGE_INR ?? 0.35)) / rescued).toFixed(2)} per rescue.`,
);
if (passed !== samples.length) process.exitCode = 1;

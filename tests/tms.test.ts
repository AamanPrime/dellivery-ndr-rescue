import { test } from "node:test";
import assert from "node:assert/strict";
import { Tms, Window, Failure } from "../server/tms.ts";
import { start, customer, tick } from "../server/agent.ts";
import { Store } from "../server/store.ts";
import { synthetic } from "../server/demo.ts";

test("network loss after commit replays the identical idempotency key and payload", async () => {
  const bookings = new Map<string, string>(),
    calls: string[] = [];
  const transport: typeof fetch = async (_, init) => {
    const key = new Headers(init?.headers).get("idempotency-key")!;
    assert(key);
    calls.push(key);
    if (!bookings.has(key)) {
      bookings.set(key, String(init?.body));
      throw new TypeError("Connection reset");
    }
    assert.equal(bookings.get(key), init?.body);
    return Response.json({ status: "REATTEMPT_SCHEDULED" });
  };
  const tms = new Tms("fake", transport, new Window(), 1);
  const now = Date.parse("2026-12-21T09:00:00+05:30");
  const c = start(synthetic("CUSTOMER_NOT_REACHABLE", "en", "Test", "boAt", now), "test", "eval", now);
  for (const text of ["tomorrow morning", "yes", "yes"]) await customer(c, text, { gateway: tms, now });
  assert.equal(c.outcome, "reattempt");
  assert.equal(bookings.size, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
});
test("if every acknowledgement is lost, reconcile the exact state of the shipment", async () => {
  let posts = 0;
  const tms = new Tms(
    "fake",
    async (_, init) => {
      if (init?.method === "POST") {
        posts++;
        return new Response("", { status: 500 });
      }
      return Response.json({ next_attempt: { slot: "evening", date: "2026-12-24" } });
    },
    new Window(),
    0,
  );
  await tms.write("DLV", { kind: "reattempt", slot: "evening", date: "2026-12-24" }, "same");
  assert.equal(posts, 5);
  await assert.rejects(
    tms.write("DLV", { kind: "reattempt", slot: "morning", date: "2026-12-24" }, "different"),
    Failure,
  );
});
test("respects Retry-After and 5xx; never retries permanent errors", async () => {
  let n = 0;
  const tms = new Tms(
    "fake",
    async () => {
      n++;
      if (n === 1) return new Response("", { status: 429, headers: { "Retry-After": "0.1" } });
      if (n === 2) return new Response("", { status: 502 });
      if (n === 3) return Response.json({ valid: true, serviceable: true });
      return Response.json({ error: { code: "PIN_INVALID" } }, { status: 422 });
    },
    new Window(),
    1,
  );
  const start = Date.now();
  assert(await tms.serviceable("400021"));
  assert(Date.now() - start >= 95);
  await assert.rejects(() => tms.serviceable("999999"), { status: 422 });
  assert.equal(n, 4);
});
test("sliding window throttles parallel calls", async () => {
  const w = new Window(2, 60),
    start = Date.now();
  await Promise.all([w.take(), w.take(), w.take()]);
  assert(Date.now() - start >= 55);
});
test("durable pending write survives reload without false success or a new key", async () => {
  const s = new Store(":memory:"),
    now = Date.now();
  const c = start(synthetic("COD_NOT_READY", "en", "Test", "Plum", now), "test", "eval", now);
  const keys: string[] = [];
  const ctx = {
    now,
    save: s.save.bind(s),
    gateway: {
      async serviceable() {
        return true;
      },
      async write(_: string, __: unknown, k: string) {
        keys.push(k);
        if (keys.length === 1) throw new Failure(503, "TIMEOUT");
      },
    },
  };
  await customer(c, "I want to pay online", ctx);
  await customer(c, "yes", ctx);
  assert.equal(c.outcome, undefined);
  assert(c.pending);
  const pending = s.read("test", c.id)!;
  await tick(pending, { ...ctx, now: now + 61_000 });
  assert.equal(pending.outcome, "prepaid");
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  s.db.close();
});

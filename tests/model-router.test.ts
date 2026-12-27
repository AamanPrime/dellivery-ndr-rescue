import assert from "node:assert/strict";
import test from "node:test";
import { start, customer, detail } from "../server/agent.ts";
import { synthetic } from "../server/demo.ts";
import { modelRouter } from "../server/model-router.ts";
import { demoTms } from "../server/tms.ts";
import { standard } from "../shared/types.ts";

const cfg = {
  key: "test-key",
  classifier: "classifier-test",
  planner: "openrouter/free",
};
const context = { reason: "CUSTOMER_NOT_REACHABLE", language: "en", actions: standard.actions } as const;
const result = (obj: object) => Response.json({ choices: [{ message: { content: JSON.stringify(obj) } }] });

test("OpenRouter receives only fixed cues, never customer text or identifiers", async () => {
  const requests: { url: string; body: Record<string, unknown>; authorization: string | null }[] = [];
  const route = modelRouter(cfg, async (url, init) => {
    requests.push({
      url: String(url),
      body: JSON.parse(String(init?.body)),
      authorization: new Headers(init?.headers).get("Authorization"),
    });
    return requests.length === 1 ? result({ intent: "schedule" }) : result({ step: "ask_day" });
  })!;
  const personal = "Kavya Patel +91 9888761234, 5 Tulip Lane, Block B, PIN 110016, kavya@example.com";
  const recommendation = await route(`Is there a window before my work shift? ${personal}`, context);
  assert.deepEqual(recommendation, { step: "ask_day", usedPlanner: true });
  for (const r of requests) {
    assert.equal(r.url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(r.authorization, "Bearer test-key");
    assert(Array.isArray(r.body.messages));
  }
  assert.deepEqual(
    requests.map((r) => r.body.model),
    ["classifier-test", "openrouter/free"],
  );
  const prompts = requests.map((r) => JSON.stringify(r.body)).join("\n");
  assert.match(prompts, /availability/);
  for (const needle of [
    "Kavya",
    "9888761234",
    "Tulip",
    "110016",
    "kavya@example.com",
    "work shift",
    "test-key",
  ])
    assert(!prompts.includes(needle));
  assert.equal(await route("7 Tulip Lane New Delhi", context), undefined);
  assert.equal(requests.length, 2);
});

test("one free call by default, including when both model settings match", async () => {
  for (const settings of [{ key: cfg.key }, { ...cfg, classifier: cfg.planner }]) {
    const models: string[] = [];
    const route = modelRouter(settings, async (_, init) => {
      models.push(JSON.parse(String(init?.body)).model);
      return result({ step: "ask_day" });
    })!;
    assert.deepEqual(await route("I have a work shift", context), { step: "ask_day", usedPlanner: true });
    assert.deepEqual(models, ["openrouter/free"]);
  }
});

test("auth and rate limit errors pause both tasks without a paid retry", async () => {
  for (const status of [401, 429]) {
    let calls = 0;
    const route = modelRouter(cfg, async () => {
      calls++;
      return new Response("", { status });
    })!;
    assert.equal(await route("I have a work shift", context), undefined);
    assert.equal(await route("I have a work shift", context), undefined);
    assert.equal(calls, 1);
  }
});

test("ignores malformed or disallowed plans, preserves classifier-only and offline paths", async () => {
  let requests = 0;
  const route = modelRouter(cfg, async () => {
    requests++;
    return requests === 1 ? result({ intent: "schedule" }) : result({ step: "ask_payment" });
  })!;
  assert.deepEqual(await route("I have a work shift", { ...context, actions: ["reattempt"] }), {
    step: "ask_day",
    usedPlanner: false,
  });
  assert.equal(requests, 2);
  const unavailable = modelRouter({ key: cfg.key }, async () => result({ step: "ask_day", write: true }))!;
  assert.equal(await unavailable("I have a work shift", context), undefined);
  assert.equal(modelRouter({}), undefined);
});

test("the agent can use the planner for unclear turns but only local consent can write", async () => {
  const now = Date.parse("2026-12-21T09:00:00+05:30");
  const c = start(synthetic("CUSTOMER_NOT_REACHABLE", "en", "Test", "Plum", now), "x", "demo", now);
  let calls = 0,
    writes = 0;
  const route = modelRouter({ key: cfg.key }, async () => {
    calls++;
    return result({ step: "ask_day" });
  })!;
  const ctx = {
    now,
    route,
    gateway: {
      ...demoTms,
      async write() {
        writes++;
      },
    },
  };
  await customer(c, "Is there a window before my work shift?", ctx);
  assert.equal(calls, 1);
  assert(c.events.some((e) => e.title === "OpenRouter selected a clarification"));
  assert.equal(c.proposal, undefined);
  assert.equal(writes, 0);
  await customer(c, "Tomorrow morning", ctx);
  assert.equal(detail(c).proposal?.kind, "reattempt");
  assert.equal(writes, 0);
  await customer(c, "yes", ctx);
  assert.equal(writes, 1);
  await customer(c, "STOP", ctx);
  assert.equal(writes, 2);
  assert.equal(calls, 1);
});

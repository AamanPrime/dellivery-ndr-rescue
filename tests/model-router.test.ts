import assert from "node:assert/strict";
import test from "node:test";
import { start, customer, detail } from "../server/agent.ts";
import { synthetic } from "../server/demo.ts";
import { modelRouter } from "../server/model-router.ts";
import { demoTms } from "../server/tms.ts";
import { standard } from "../shared/types.ts";

const cfg = {
  classifier: { key: "classification-key", model: "openrouter-test" },
  planner: { key: "planner-key", model: "deepseek-test" },
};
const context = { reason: "CUSTOMER_NOT_REACHABLE", language: "en", actions: standard.actions } as const;
const result = (obj: object) =>
  "step" in obj
    ? Response.json({
        id: "resp_test",
        created_at: 123,
        model: "deepseek-test",
        status: "completed",
        output: [
          {
            id: "msg_test",
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: JSON.stringify(obj), annotations: [] }],
          },
        ],
        usage: { input_tokens: 10, output_tokens: 6, total_tokens: 16 },
      })
    : Response.json({ choices: [{ message: { content: JSON.stringify(obj) } }] });

test("separates providers and sends only fixed cues, never customer text or identifiers", async () => {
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
  assert.equal(requests[1].url, "https://agentrouter.org/v1/responses");
  assert.equal(requests[1].body.store, false);
  assert(Array.isArray(requests[1].body.input));
  assert.deepEqual(
    requests.map((r) => new URL(r.url).host),
    ["openrouter.ai", "agentrouter.org"],
  );
  assert.deepEqual(
    requests.map((r) => r.authorization),
    ["Bearer classification-key", "Bearer planner-key"],
  );
  assert.deepEqual(
    requests.map((r) => r.body.model),
    ["openrouter-test", "deepseek-test"],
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
    "classification-key",
  ])
    assert(!prompts.includes(needle));
  assert.equal(await route("7 Tulip Lane New Delhi", context), undefined);
  assert.equal(requests.length, 2);
});

test("an unauthorized AgentRouter client pauses planner requests while classification continues", async () => {
  let plannerCalls = 0;
  const route = modelRouter(cfg, async (url) => {
    if (String(url).includes("openrouter")) return result({ intent: "schedule" });
    plannerCalls++;
    return Response.json({ error: { message: "Unauthorized client" } }, { status: 401 });
  })!;
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await route("I have a work shift", context), { step: "ask_day", usedPlanner: false });
  }
  assert.equal(plannerCalls, 1);
});

test("ignores malformed or disallowed plans, preserves classifier-only and offline paths", async () => {
  let requests = 0;
  const route = modelRouter(cfg, async (url) => {
    requests++;
    return String(url).includes("openrouter")
      ? result({ intent: "schedule" })
      : result({ step: "ask_payment" });
  })!;
  assert.deepEqual(await route("I have a work shift", { ...context, actions: ["reattempt"] }), {
    step: "ask_day",
    usedPlanner: false,
  });
  assert.equal(requests, 2);
  const unavailable = modelRouter(cfg, async (url) =>
    String(url).includes("openrouter")
      ? new Response("", { status: 429 })
      : result({ step: "ask_day", write: true }),
  )!;
  assert.equal(await unavailable("I have a work shift", context), undefined);
  assert.equal(modelRouter({ classifier: { model: "one" }, planner: { model: "two" } }), undefined);
});

test("the agent can use the planner for unclear turns but only local consent can write", async () => {
  const now = Date.parse("2026-12-21T09:00:00+05:30");
  const c = start(synthetic("CUSTOMER_NOT_REACHABLE", "en", "Test", "Plum", now), "x", "demo", now);
  let calls = 0,
    writes = 0;
  const route = modelRouter(cfg, async (url) => {
    calls++;
    return String(url).includes("openrouter") ? result({ intent: "schedule" }) : result({ step: "ask_day" });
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
  assert.equal(calls, 2);
  assert(c.events.some((e) => e.title === "AgentRouter selected a clarification"));
  assert.equal(c.proposal, undefined);
  assert.equal(writes, 0);
  await customer(c, "Tomorrow morning", ctx);
  assert.equal(detail(c).proposal?.kind, "reattempt");
  assert.equal(writes, 0);
  await customer(c, "yes", ctx);
  assert.equal(writes, 1);
  await customer(c, "STOP", ctx);
  assert.equal(writes, 2);
  assert.equal(calls, 2);
});

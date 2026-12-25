import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createApp } from "../server/app.ts";
import { synthetic } from "../server/demo.ts";
import { day } from "../shared/types.ts";

const start = Date.parse("2026-12-21T09:00:00+05:30");
const basePath = "/api/eval/conversations";
async function serve(env: NodeJS.ProcessEnv, transport: typeof fetch) {
  let now = start;
  const x = await createApp(
    { DATA_DIR: ":memory:", ...env },
    { empty: true, time: () => now, http: transport },
  );
  const s = x.app.listen(0, "127.0.0.1");
  await once(s, "listening");
  const address = s.address();
  if (!address || typeof address === "string") throw new Error("Missing HTTP port");
  const base = `http://127.0.0.1:${address.port}`;
  async function request(path: string, body?: object, headers: Record<string, string> = {}) {
    const r = await fetch(`${base}${path}`, {
      headers: { "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
      method: body ? "POST" : "GET",
    });
    return { status: r.status, data: await r.json(), cookie: r.headers.get("set-cookie")?.split(";")[0] };
  }
  return {
    ...x,
    request,
    advance: (ms: number) => {
      now += ms;
    },
    close: () => {
      s.close();
      x.store.db.close();
    },
  };
}
const n = synthetic("CUSTOMER_NOT_REACHABLE", "en", "Different Name", "Plum", start, 1);
const next = { ...synthetic("COD_NOT_READY", "ta", "Another Name", "Plum", start, 2) };
const payload = { awb: n.awb, tms_api_key: "fake-tenant-secret" };
test("disabled test hooks return 404", async (t) => {
  const a = await serve({}, async () => {
    throw new Error();
  });
  t.after(a.close);
  assert.equal((await a.request(basePath, payload)).status, 404);
});
test("exact hooks serialize concurrent starts and confirmations, isolate tenants and hide keys", async (t) => {
  const writes: string[] = [];
  const a = await serve({ ENABLE_EVAL: "true" }, async (url, init) => {
    const path = new URL(String(url)).pathname;
    const headers = new Headers(init?.headers);
    assert.match(headers.get("Authorization") ?? "", /^Bearer fake-/);
    if (path.endsWith("/ndr")) return Response.json({ data: [n] });
    if (init?.method === "GET") return Response.json({ opted_out: false });
    writes.push(headers.get("Idempotency-Key")!);
    return Response.json({ status: "REATTEMPT_SCHEDULED" });
  });
  t.after(a.close);
  const [one, two] = await Promise.all([a.request(basePath, payload), a.request(basePath, payload)]);
  const id = one.data.conversation_id;
  assert(id);
  assert.equal(id, two.data.conversation_id);
  assert.deepEqual(Object.keys(one.data).sort(), ["conversation_id", "messages"]);
  assert.deepEqual(Object.keys(one.data.messages[0]), ["text"]);
  const unrelated = await a.request(basePath, { ...payload, tms_api_key: "fake-second" });
  assert.notEqual(unrelated.data.conversation_id, id);
  assert.equal((await a.request("/api/ops/threads/" + id)).status, 404);
  const url = basePath + "/" + id + "/messages";
  const before = await a.request(url, { text: "Tomorrow evening" });
  assert.match(before.data.messages[0].text, /confirm/);
  assert.equal(writes.length, 0);
  const replies = await Promise.all([a.request(url, { text: "yes" }), a.request(url, { text: "yes" })]);
  assert.equal(writes.length, 1);
  assert(writes[0]);
  assert.equal(replies.flatMap((r) => r.data.messages).length, 1);
  assert(!JSON.stringify(replies).includes(payload.tms_api_key));
});
test("opt-out persists across a process restart; persisted database contains no plaintext dialog or key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rescue-test-"));
  const env = { DATA_DIR: dir, ENABLE_EVAL: "true" };
  let posted = 0;
  const fake: typeof fetch = async (url, init) => {
    if (init?.method === "POST") posted++;
    return Response.json(String(url).includes("/ndr?") ? { data: [n] } : { opted_out: posted > 0 });
  };
  try {
    const a = await serve(env, fake);
    const { data } = await a.request(basePath, payload);
    const url = `${basePath}/${data.conversation_id}/messages`;
    const r = await a.request(url, { text: "STOP" });
    assert.equal(r.data.messages.length, 1);
    a.close();
    const b = await serve(env, fake);
    b.advance(day);
    await b.runDue();
    assert.equal((await b.request(url, { text: "hello" })).data.messages.length, 0);
    assert.equal((await b.request(basePath, payload)).data.messages.length, 0);
    assert.equal(posted, 1);
    b.close();
    for (const path of readdirSync(dir)) {
      const bytes = readFileSync(join(dir, path));
      for (const s of [payload.tms_api_key, n.customer.name, n.awb, "opted out"]) assert(!bytes.includes(s));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("paginated polling follows next_page, deduplicates open NDRs and protects the feed", async (t) => {
  const key = "feed-token-for-tests";
  const pages: number[] = [];
  const a = await serve({ TMS_API_KEY: "fake-feed", OPS_TOKEN: key }, async (url) => {
    const page = Number(new URL(String(url)).searchParams.get("page"));
    pages.push(page);
    return Response.json({ data: page === 1 ? [n] : [n, next], next_page: page === 1 ? 3 : null });
  });
  t.after(a.close);
  await a.pollOnce();
  a.advance(5000);
  await a.pollOnce();
  a.advance(61000);
  await a.pollOnce();
  assert.deepEqual(pages, [1, 3, 1]);
  const privateRows = await a.request("/api/ops/dashboard", undefined, { Authorization: "Bearer " + key });
  assert.equal(privateRows.data.rows.length, 2);
  assert.equal((await a.request("/api/ops/dashboard")).data.rows.length, 0);
  assert.equal(
    (await a.request("/api/ops/dashboard", undefined, { Authorization: "Bearer wrong" })).status,
    401,
  );
});
test("customer link has only chat access; demo workspaces are isolated; one reminder survives polling", async (t) => {
  const a = await serve({}, async () => {
    throw new Error();
  });
  t.after(a.close);
  const r = await a.request("/api/ops/new", {
    reason: "COD_NOT_READY",
    lang: "en",
    brand: "Plum",
    live: false,
  });
  assert.equal(r.status, 200);
  const path = "/api/ops/threads/" + r.data.id;
  assert.equal((await a.request(path)).status, 404);
  assert.equal((await a.request("/api/chat")).status, 403);
  const headers = { "X-Chat-Token": r.data.link };
  const chat = await a.request("/api/chat", undefined, headers);
  assert.equal(chat.status, 200);
  assert(!chat.data.shipment);
  a.advance(1801000);
  await a.runDue();
  await a.runDue();
  const read = () => a.request(path, undefined, { Cookie: r.cookie! });
  assert.equal((await read()).data.sent, 2);
  a.advance(day);
  await a.runDue();
  const after = (await read()).data;
  assert.equal(after.sent, 2);
  assert.equal(after.status, "waiting");
  await a.request("/api/chat", { text: "STOP" }, headers);
  assert.equal((await a.request(path, { op: "take" }, { Cookie: r.cookie! })).status, 409);
});

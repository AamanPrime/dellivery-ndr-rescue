import express, { type NextFunction, type Request, type Response } from "express";
import compression from "compression";
import { z } from "zod";
import {
  actions,
  languages,
  reasons,
  standard,
  type Dashboard,
  type Ndr,
  type Policy,
} from "../shared/types.ts";
import { customer, detail, operator, record, start, tick, type Thread } from "./agent.ts";
import { seed, synthetic } from "./demo.ts";
import { modelRouter } from "./model-router.ts";
import { Locks, Store } from "./store.ts";
import { demoTms, digest, Failure, Tms } from "./tms.ts";
import { whatsapp } from "./whatsapp.ts";

const textSchema = z.object({ text: z.string().trim().min(1).max(1200), nonce: z.uuid().optional() });
const langSchema = z.enum(Object.keys(languages) as (keyof typeof languages)[]);
const reasonSchema = z.enum(Object.keys(reasons) as (keyof typeof reasons)[]);
const brandSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\d][\p{L}\d .&'-]*$/u)
  .refine((b) => !(b in Object.prototype));
const policySchema = z.object({
  tone: z.enum(["Concise", "Formal", "Friendly"]),
  actions: z.array(z.enum(Object.keys(actions) as (keyof typeof actions)[])).max(4),
  languages: z.array(langSchema).min(1).max(4),
});
const inputSchema = z.object({ reason: reasonSchema, lang: langSchema, brand: brandSchema, live: z.boolean() });
const configSchema = z.object({
  ENABLE_EVAL: z.string().optional(),
  TMS_API_KEY: z.string().optional(),
  OPS_TOKEN: z.string().optional(),
  DATA_DIR: z.string().default(".data"),
  DATA_KEY: z.string().optional(),
  ALLOW_SANDBOX: z.string().optional(),
  REMINDER_MINUTES: z.coerce.number().positive().default(30),
  HANDOFF_MINUTES: z.coerce.number().positive().default(90),
  COST_PER_MESSAGE_INR: z.coerce.number().nonnegative().default(0.35),
  OPENROUTER_API_KEY: z.string().trim().optional(),
  OPENROUTER_CLASSIFIER_MODEL: z.string().min(1).default("google/gemini-2.5-flash-lite"),
  AGENTROUTER_API_KEY: z.string().trim().optional(),
  AGENTROUTER_LLM_MODEL: z.string().min(1).default("deepseek-v4.1-flash"),
});
const messages = (c: Thread, from = 0) =>
  c.messages
    .slice(from)
    .filter((m) => m.from !== "customer")
    .map(({ text }) => ({ text }));
export async function createApp(
  env: NodeJS.ProcessEnv = process.env,
  options: {
    http?: typeof fetch;
    modelHttp?: typeof fetch;
    whatsappHttp?: typeof fetch;
    empty?: boolean;
    time?: () => number;
  } = {},
) {
  const config = configSchema.parse(env);
  const now = options.time ?? Date.now;
  const store = new Store(config.DATA_DIR, config.DATA_KEY);
  const locks = new Locks();
  const sandbox = config.ALLOW_SANDBOX !== "false";
  const feedKey = config.TMS_API_KEY;
  if (feedKey && (config.OPS_TOKEN?.length ?? 0) < 16)
    throw new Error("A private OPS_TOKEN (16+ characters) is required for TMS polling");
  const feed = feedKey ? "feed-" + digest(feedKey).slice(0, 20) : undefined;
  const fixture = options.empty ? undefined : await seed(now());
  const policies = (s: string) => store.get<Record<string, Policy>>("policy:" + s) ?? {};
  const policy = (s: string, b: string) => policies(s)[b] ?? standard;
  const save = (c: Thread) => store.save(c);
  const client = (key: string) => new Tms(key, options.http);
  const route = modelRouter(
    {
      classifier: { key: config.OPENROUTER_API_KEY, model: config.OPENROUTER_CLASSIFIER_MODEL },
      planner: { key: config.AGENTROUTER_API_KEY, model: config.AGENTROUTER_LLM_MODEL },
    },
    options.modelHttp,
  );
  const context = (c: Thread) => ({
    now: now(),
    clock: now,
    save,
    policy: policy(c.space, c.brand),
    gateway: c.tenant ? client(c.tenant) : demoTms,
    route,
    handoffMs: config.HANDOFF_MINUTES * 60000,
  });
  const load = (space: string, id: string) => {
    const c = store.read(space, id);
    if (c) return c;
    const row = space.startsWith("demo-") ? fixture?.data.get(id) : undefined;
    if (!row) throw new Failure(404, "CHAT_NOT_FOUND");
    return { ...structuredClone(row), space };
  };
  function open(space: string, n: Ndr, source: Thread["source"], key?: string, suppressed = false) {
    if (!Object.hasOwn(reasons, n.reason_code)) throw new Failure(422, "UNKNOWN_REASON");
    // The sandbox's fresh-NDR endpoint reuses a placeholder phone for every test.
    const contact =
      source === "feed" && n.customer.phone && key ? store.sign(key + ":" + n.customer.phone) : undefined;
    const c = start(
      n,
      space,
      source,
      now(),
      policy(space, n.brand),
      config.REMINDER_MINUTES * 60000,
      suppressed || store.suppressed(contact),
    );
    c.tenant = key;
    c.contact = contact;
    save(c);
    return c;
  }
  function checkContact(c: Thread) {
    if (!c.stopped && store.suppressed(c.contact)) {
      c.stopped = true;
      c.due = undefined;
      c.status = "closed";
      c.outcome = "opt_out";
      c.finished = now();
      record(c, now(), "Opt-out on a linked shipment");
      save(c);
    }
  }
  async function deliver(c: Thread, body: z.infer<typeof textSchema>) {
    checkContact(c);
    if (c.stopped) return [];
    const offset = c.messages.length;
    if (body.nonce) {
      const prior = c.seen?.[body.nonce];
      if (prior !== undefined) return messages(c, prior).slice(0, 1);
      (c.seen ??= {})[body.nonce] = offset;
    }
    await customer(c, body.text, context(c));
    save(c);
    return messages(c, offset);
  }
  const token = (c: Thread) => `${c.space}.${c.id}.${store.sign(`${c.space}.${c.id}`)}`;
  const view = (c: Thread) => ({ ...detail(c), link: c.source === "whatsapp" ? undefined : token(c) });
  const wa = whatsapp(env, {
    store,
    locks,
    space: feed ?? "",
    now,
    http: options.whatsappHttp,
    deliver,
    policy: (c) => policy(c.space, c.brand),
    reminderMs: config.REMINDER_MINUTES * 60000,
  });
  const app = express();
  app.disable("x-powered-by");
  app.use(compression());
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    if (req.method === "POST" && !req.is("application/json")) return next(new Failure(415, "JSON_REQUIRED"));
    next();
  });
  wa?.webhook(app);
  app.use(express.json({ limit: "12kb" }));
  app.get("/api/health", (_, res) => res.json({ ok: true }));
  if (/^(1|true)$/i.test(config.ENABLE_EVAL ?? "")) {
    app.post("/api/eval/conversations", async (req, res) => {
      const { awb, tms_api_key: key } = z
        .object({
          awb: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/),
          tms_api_key: z.string().trim().min(1).max(512).regex(/^\S+$/),
        })
        .parse(req.body);
      const space = "eval-" + digest(key);
      const c = await locks.run(space + awb, async () => {
        const tms = client(key),
          n = await tms.lookup(awb);
        const prior = store.find(space, n.ndr_id);
        if (prior) return prior;
        const shipment = await tms.shipment(awb);
        return open(space, n, "eval", key, shipment.opted_out);
      });
      res.json({ conversation_id: c.id, messages: c.stopped ? [] : messages(c).slice(0, 1) });
    });
    app.post("/api/eval/conversations/:id/messages", async (req, res) => {
      const id = z.uuid().parse(req.params.id);
      const replies = await locks.run(id, async () => {
        const c = store.eval(id);
        if (!c) throw new Failure(404, "CHAT_NOT_FOUND");
        return deliver(c, textSchema.parse(req.body));
      });
      res.json({ messages: replies });
    });
  }
  function chatAuth(req: Request) {
    const [space, id, signature] = String(req.get("X-Chat-Token") ?? "").split(".");
    if (
      !space ||
      !id ||
      space.startsWith("eval-") ||
      signature !== store.sign(`${space}.${id}`) ||
      store.read(space, id)?.source === "whatsapp"
    )
      throw new Failure(403, "INVALID_LINK");
    return { space, id };
  }
  function channel(c: Thread) {
    return {
      messages: c.messages,
      status: c.status,
      stopped: c.stopped,
      brand: c.brand,
      awb: c.awb,
      language: c.language,
      proposal: !!c.proposal,
      source: c.source,
    };
  }
  app.get("/api/chat", (req, res) => {
    const { space, id } = chatAuth(req);
    res.json(channel(load(space, id)));
  });
  app.post("/api/chat", async (req, res) => {
    const { space, id } = chatAuth(req);
    res.json(
      await locks.run(id, async () => {
        const c = load(space, id);
        await deliver(c, textSchema.parse(req.body));
        return channel(c);
      }),
    );
  });
  app.use("/api/ops", (req, res, next) => {
    const access = req.get("Authorization");
    if (access) {
      if (!feed || access !== `Bearer ${config.OPS_TOKEN}`) return next(new Failure(401, "INVALID_ACCESS"));
      res.locals.space = feed;
    } else {
      const cookie = req.get("Cookie")?.match(/(?:^|; *)rescue=([\w-]+)\.([\w-]+)/);
      const valid = cookie && store.sign(cookie[1]) === cookie[2];
      const session = valid ? cookie[1] : crypto.randomUUID();
      res.locals.space = "demo-" + session;
      if (!valid)
        res.cookie("rescue", session + "." + store.sign(session), {
          httpOnly: true,
          sameSite: "lax",
          maxAge: 30 * 86400_000,
          secure: req.secure || req.get("X-Forwarded-Proto") === "https",
        });
    }
    next();
  });
  let poll: Dashboard["poll"];
  app.get("/api/ops/dashboard", (req, res) => {
    const s = res.locals.space;
    const tag = store.tag(s);
    res.set("ETag", tag);
    if (req.get("If-None-Match") === tag) {
      res.status(304).end();
      return;
    }
    const rows = new Map(s === feed ? [] : fixture?.cards);
    for (const c of store.rows(s)) rows.set(c.id, c);
    res.json({
      rows: [...rows.values()].sort((a, b) => b.updated - a.updated),
      policies: policies(s),
      workspace: s === feed ? "private" : "demo",
      sandbox: sandbox && s !== feed,
      cost: config.COST_PER_MESSAGE_INR,
      poll: s === feed ? poll : undefined,
      whatsapp: s === feed && sandbox ? wa?.settings : undefined,
    } satisfies Dashboard);
  });
  app.post("/api/ops/rules", (req, res) => {
    const s = res.locals.space;
    const { brand, policy } = z.object({ brand: brandSchema, policy: policySchema }).parse(req.body);
    store.set("policy:" + s, { ...policies(s), [brand]: policy });
    store.touch(s);
    res.json({ ok: true });
  });
  app.get("/api/ops/threads/:id", (req, res) => res.json(view(load(res.locals.space, req.params.id))));
  app.post("/api/ops/threads/:id", async (req, res) => {
    const id = req.params.id;
    const { op, text } = z
      .object({
        op: z.enum(["take", "release", "send", "close"]),
        text: z.string().trim().max(1200).default(""),
      })
      .parse(req.body);
    res.json(
      await locks.run(id, async () => {
        const c = load(res.locals.space, id);
        checkContact(c);
        if (c.source === "whatsapp" && op === "send" && !wa?.ready(c)) throw new Failure(409, "WA_WINDOW");
        operator(c, op, text, now());
        save(c);
        return view(c);
      }),
    );
  });
  app.post("/api/ops/whatsapp", async (req, res) => {
    if (!feed || !feedKey || res.locals.space !== feed || !wa || !sandbox)
      throw new Failure(403, "WA_DISABLED");
    const { tester, reason, lang, invite } = z
      .object({
        tester: z.string().length(43),
        reason: reasonSchema,
        lang: langSchema,
        invite: z.boolean().default(false),
      })
      .strict()
      .parse(req.body);
    // Serialize registration with polling so the synthetic NDR cannot become a web thread.
    const c = await locks.run("feed-import", () =>
      wa.create(tester, invite, async () => {
        const n = await client(feedKey).create(reason, lang, "WhatsApp Tester");
        if (store.find(feed, n.ndr_id)) throw new Failure(409, "THREAD_LOCKED");
        const thread = start(n, feed, "whatsapp", now(), policy(feed, n.brand));
        thread.tenant = feedKey;
        return thread;
      }),
    );
    res.json(view(c));
  });
  app.post("/api/ops/new", async (req, res) => {
    const { reason, lang, brand, live } = inputSchema.parse(req.body);
    const s = res.locals.space;
    if (s === feed || (live && !sandbox)) throw new Failure(403, "DEMO_DISABLED");
    const name = "Test Customer";
    let key: string | undefined;
    if (live) {
      key = await locks.run("sandbox-tenant", async () => {
        const k = store.get<string>("sandbox");
        if (k) return k;
        const created = await client("").tenant();
        store.set("sandbox", created.api_key);
        return created.api_key;
      });
    }
    const n = key ? await client(key).create(reason, lang, name) : synthetic(reason, lang, name, brand, now());
    res.json(view(open(s, n, live ? "sandbox" : "demo", key)));
  });
  app.use("/api", (_req, _res, next) => next(new Failure(404, "NOT_FOUND")));
  app.use(express.static("dist", { index: "index.html" }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const invalid = err instanceof z.ZodError || err instanceof SyntaxError;
    const failure =
      err instanceof Failure ? err : new Failure(invalid ? 400 : 500, invalid ? "INVALID_INPUT" : "INTERNAL");
    // Never log exceptions, bodies, headers, request URLs or customer data.
    res.status(failure.status).json({ error: failure.code });
  });
  let processing = false;
  async function runDue() {
    if (processing) return;
    processing = true;
    try {
      await wa?.receive();
      for (const { space, id } of store.due(now())) {
        await locks.run(id, async () => {
          const c = load(space, id);
          checkContact(c);
          if (c.source === "whatsapp" && !c.job && !c.reminder && !wa?.ready(c)) {
            c.due = undefined;
            c.status = "waiting";
            c.outcome = "handoff";
            record(c, now(), "WhatsApp reminder blocked", "Channel unavailable or reply window expired");
            save(c);
            return;
          }
          await tick(c, context(c));
          save(c);
        });
      }
      await wa?.sendQueued();
    } finally {
      processing = false;
    }
  }
  let polling = false,
    nextPoll = 0;
  async function pollOnce() {
    if (!feed || !feedKey || polling || now() < nextPoll) return;
    polling = true;
    const page = store.get<number>("page:" + feed) ?? 1;
    try {
      const result = await client(feedKey).page(page);
      await locks.run("feed-import", async () => {
        for (const n of result.data) {
          if (!store.find(feed, n.ndr_id)) open(feed, n, "feed", feedKey);
        }
      });
      store.set("page:" + feed, result.next_page ?? 1);
      poll = { ok: true, at: now(), page };
      nextPoll = now() + (result.next_page ? 4000 : 60_000);
    } catch {
      poll = { ok: false, at: poll?.at, page };
      nextPoll = now() + 30_000;
    } finally {
      polling = false;
      store.touch(feed);
    }
  }
  return { app, store, runDue, pollOnce };
}

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { summary, type Thread } from "./agent.ts";
import type { Summary } from "../shared/types.ts";

export class Store {
  db: DatabaseSync;
  private secret: Buffer;
  private revision = new Map<string, string>();
  constructor(dir: string, supplied?: string) {
    const memory = dir === ":memory:";
    if (!memory) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, "vault.key");
    if (!memory && !supplied && !existsSync(path))
      writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 });
    this.secret = supplied ? Buffer.from(supplied, "base64") : memory ? randomBytes(32) : readFileSync(path);
    if (this.secret.length !== 32) throw new Error("DATA_KEY must contain 32 bytes encoded as base64");
    this.db = new DatabaseSync(memory ? dir : join(dir, "rescue.sqlite"));
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS threads (
        space TEXT, id TEXT, source TEXT, ref TEXT, due INTEGER, contact TEXT, stopped INTEGER, body BLOB, card BLOB,
        PRIMARY KEY(space,id), UNIQUE(space,ref)
      );
      CREATE INDEX IF NOT EXISTS due ON threads(due);
      CREATE INDEX IF NOT EXISTS by_id ON threads(id);
      CREATE INDEX IF NOT EXISTS suppressed ON threads(contact,stopped);
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v BLOB);
      CREATE TABLE IF NOT EXISTS wa_inbox (key TEXT PRIMARY KEY, space TEXT, payload BLOB);
      CREATE INDEX IF NOT EXISTS pending_wa ON wa_inbox(space) WHERE payload IS NOT NULL;
    `);
    if (this.get<string>("version") !== "1") this.set("version", "1");
  }
  sign(value: string) {
    return createHmac("sha256", this.secret).update(value).digest("base64url");
  }
  private seal(value: unknown) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.secret, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  }
  private open<T>(data: unknown): T {
    const buf = Buffer.from(data as Uint8Array);
    const decipher = createDecipheriv("aes-256-gcm", this.secret, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString());
  }
  get<T>(key: string): T | undefined {
    const row = this.db.prepare("SELECT v FROM kv WHERE k=?").get(key);
    return row ? this.open<T>(row.v) : undefined;
  }
  set(key: string, value: unknown) {
    this.db.prepare("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)").run(key, this.seal(value));
  }
  enqueue(space: string, key: string, payload: unknown) {
    return (
      this.db
        .prepare("INSERT OR IGNORE INTO wa_inbox(key,space,payload) VALUES(?,?,?)")
        .run(key, space, this.seal(payload)).changes > 0
    );
  }
  inbox<T>(space: string) {
    return this.db
      .prepare(
        "SELECT key,payload FROM wa_inbox WHERE space=? AND payload IS NOT NULL ORDER BY rowid LIMIT 100",
      )
      .all(space)
      .map((row) => ({ key: String(row.key), event: this.open<T>(row.payload) }));
  }
  acknowledge(key: string) {
    // Retain only the keyed event digest for replay protection.
    this.db.prepare("UPDATE wa_inbox SET payload=NULL WHERE key=?").run(key);
  }
  latest(space: string, contact: string) {
    const row = this.db
      .prepare(
        "SELECT body FROM threads WHERE contact=? AND space=? AND source='whatsapp' ORDER BY rowid DESC LIMIT 1",
      )
      .get(contact, space);
    return row && this.open<Thread>(row.body);
  }
  touch(space: string) {
    this.revision.set(space, crypto.randomUUID());
  }
  tag(space: string) {
    return `"${this.revision.get(space) ?? "initial"}"`;
  }
  save(c: Thread) {
    this.db
      .prepare(
        `INSERT INTO threads(space,id,source,ref,due,contact,stopped,body,card) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(space,id) DO UPDATE SET due=excluded.due, stopped=excluded.stopped, body=excluded.body, card=excluded.card`,
      )
      .run(
        c.space,
        c.id,
        c.source,
        this.sign(c.space + c.shipment.ndr_id),
        c.due ?? null,
        c.contact ?? null,
        +c.stopped,
        this.seal(c),
        this.seal(summary(c)),
      );
    this.touch(c.space);
  }
  find(space: string, ndrId: string): Thread | undefined {
    const row = this.db
      .prepare("SELECT body FROM threads WHERE space=? AND ref=?")
      .get(space, this.sign(space + ndrId));
    return row && this.open<Thread>(row.body);
  }
  suppressed(contact?: string) {
    return (
      !!contact && !!this.db.prepare("SELECT 1 FROM threads WHERE contact=? AND stopped=1 LIMIT 1").get(contact)
    );
  }
  read(space: string, id: string): Thread | undefined {
    const row = this.db.prepare("SELECT body FROM threads WHERE space=? AND id=?").get(space, id);
    return row && this.open<Thread>(row.body);
  }
  eval(id: string): Thread | undefined {
    const row = this.db.prepare("SELECT body FROM threads WHERE id=? AND source='eval'").get(id);
    return row && this.open<Thread>(row.body);
  }
  due(now: number) {
    return this.db.prepare("SELECT space,id FROM threads WHERE due<=? ORDER BY due LIMIT 200").all(now) as {
      space: string;
      id: string;
    }[];
  }
  rows(space: string): Summary[] {
    return this.db
      .prepare("SELECT card FROM threads WHERE space=?")
      .all(space)
      .map((r) => this.open<Summary>(r.card));
  }
}

// One writer per conversation. Every operation re-reads the thread after acquiring the lock.
export class Locks {
  private inflight = new Map<string, Promise<unknown>>();
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.inflight.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
    this.inflight.set(key, next);
    try {
      return await next;
    } finally {
      if (this.inflight.get(key) === next) this.inflight.delete(key);
    }
  }
}

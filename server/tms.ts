import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Change, Language, Ndr, Reason } from "../shared/types.ts";

export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const base = "https://d2fx6o52qv8n2b.cloudfront.net/v1";
export class Failure extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
export interface Gateway {
  serviceable(pin: string): Promise<boolean>;
  write(awb: string, change: Change, key: string): Promise<void>;
}
export type Shipment = {
  opted_out: boolean;
  status: string;
  timeline: { at: string; event: string; detail: string }[];
  next_attempt?: { date: string; slot: string };
  payment_mode: string;
  address: Ndr["address"] & { landmark?: string };
};
export const operation = (c: Change): [string, object] => {
  switch (c.kind) {
    case "reattempt":
      return ["reattempt", { date: c.date, slot: c.slot, note: "Confirmed by customer on chat" }];
    case "address_update":
      return ["address", { line1: c.line1, landmark: c.landmark, city: c.city, pincode: c.pincode }];
    case "prepaid":
      return ["payment-mode", { mode: "prepaid" }];
    case "rto":
      return ["rto", { reason: "Customer confirmed refusal on chat" }];
    case "opt_out":
      return ["opt-out", {}];
  }
};

// All clients for a key share one sliding window, including retries and polling.
export class Window {
  private starts: number[] = [];
  private blockedUntil = 0;
  constructor(
    private max = 30,
    private ms = 60_000,
  ) {}
  defer(ms: number) {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + ms);
  }
  async take() {
    for (;;) {
      const now = Date.now();
      while (this.starts.length && this.starts[0] <= now - this.ms) this.starts.shift();
      const available = Math.max(
        this.blockedUntil,
        this.starts.length < this.max ? 0 : this.starts[0] + this.ms,
      );
      if (available <= now) {
        this.starts.push(now);
        return;
      }
      await sleep(available - now + 5);
    }
  }
}
const limits = new Map<string, Window>();
function limiter(key: string) {
  const id = digest(key);
  if (!limits.has(id)) limits.set(id, new Window());
  return limits.get(id)!;
}
type Page = { data: Ndr[]; page: number; next_page: number | null; total: number };
export class Tms implements Gateway {
  constructor(
    private key: string,
    private http: typeof fetch = fetch,
    private limit = limiter(key),
    private delay = 260,
  ) {}
  private async request<T>(path: string, payload?: object, idem?: string): Promise<T> {
    for (let i = 0; i < 5; i++) {
      await this.limit.take();
      try {
        const res = await this.http(base + path, {
          method: payload ? "POST" : "GET",
          headers: {
            ...(this.key && { Authorization: `Bearer ${this.key}` }),
            ...(idem && { "Idempotency-Key": idem }),
            "Content-Type": "application/json",
          },
          body: payload && JSON.stringify(payload),
          signal: AbortSignal.timeout(8500),
          redirect: "error",
        });
        if (res.ok) return (await res.json()) as T;
        if (res.status === 429) {
          const retry = res.headers.get("Retry-After") ?? "2";
          this.limit.defer(
            Math.max(100, (Number.isFinite(+retry) ? +retry * 1000 : Date.parse(retry) - Date.now()) || 1000),
          );
        } else if (res.status < 500 && res.status !== 408) {
          const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
          throw new Failure(res.status, body.error?.code ?? "TMS_REJECTED");
        }
        await res.body?.cancel();
      } catch (e) {
        if (e instanceof Failure) throw e;
      }
      if (i < 4) await sleep(this.delay * 2 ** i * (0.75 + Math.random() * 0.5));
    }
    throw new Failure(503, "TMS_UNAVAILABLE");
  }
  tenant() {
    return this.request<{ api_key: string }>(
      "/sandbox/tenants",
      { name: "Rescue chat pilot" },
      crypto.randomUUID(),
    );
  }
  create(reason_code: Reason, language: Language, customer_name: string) {
    return this.request<Ndr>("/sandbox/ndr", { reason_code, language, customer_name }, crypto.randomUUID());
  }
  async lookup(awb: string) {
    const { data } = await this.request<Page>("/ndr?awb=" + encodeURIComponent(awb));
    const ndr = data.find((item) => item.awb === awb);
    if (!ndr) throw new Failure(404, "AWB_NOT_FOUND");
    return ndr;
  }
  page(page = 1) {
    return this.request<Page>(`/ndr?status=open&page=${page}&per_page=50`);
  }
  shipment(awb: string) {
    return this.request<Shipment>("/shipments/" + encodeURIComponent(awb));
  }
  async serviceable(pin: string) {
    if (!/^[1-9]\d{5}$/.test(pin)) return false;
    const r = await this.request<{ valid: boolean; serviceable: boolean }>("/pincodes/" + pin);
    return r.valid && r.serviceable;
  }
  async write(awb: string, change: Change, key: string) {
    const [endpoint, body] = operation(change);
    try {
      await this.request(`/shipments/${encodeURIComponent(awb)}/${endpoint}`, body, key);
    } catch (error) {
      if (!(error instanceof Failure) || error.status !== 503) throw error;
      // Some upstream failures occur *after* commit. Read back the exact state
      // before deferring an uncertain write to the durable retry queue.
      const r = await this.shipment(awb);
      const matches =
        change.kind === "reattempt"
          ? r.next_attempt?.date === change.date && r.next_attempt.slot === change.slot
          : change.kind === "address_update"
            ? r.address.line1 === change.line1 &&
              r.address.landmark === change.landmark &&
              r.address.pincode === change.pincode &&
              r.address.city === change.city
            : change.kind === "prepaid"
              ? r.payment_mode === "PREPAID_PENDING" || r.payment_mode === "PREPAID"
              : change.kind === "rto"
                ? r.status === "RTO_CONFIRMED"
                : r.opted_out;
      if (!matches) throw error;
    }
  }
}

export const demoTms: Gateway = {
  async serviceable(pin) {
    return /^(110|400|411|560|500|600|641|800|302|226)0[1-9]\d$/.test(pin);
  },
  async write() {},
};

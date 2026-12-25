export const languages = { en: "English", hi: "Hindi", hinglish: "Hinglish", ta: "Tamil" };
export type Language = keyof typeof languages;
export const reasons = {
  CUSTOMER_NOT_REACHABLE: "Customer unreachable",
  ADDRESS_ISSUE: "Address issue",
  CUSTOMER_REFUSED: "Customer refused",
  COD_NOT_READY: "COD not ready",
  FUTURE_DELIVERY_REQUESTED: "Future delivery",
};
export type Reason = keyof typeof reasons;
export const statuses = {
  active: "AI handling",
  waiting: "Needs human",
  human: "Taken over",
  resolved: "Resolved",
  closed: "Closed",
};
export type Status = keyof typeof statuses;
export const actions = {
  reattempt: "Reschedule delivery",
  address_update: "Correct address",
  prepaid: "Switch to prepaid",
  rto: "Confirm return",
};
export type Action = keyof typeof actions;
export const outcomes = {
  reattempt: "Re-attempt scheduled",
  address_update: "Address updated",
  prepaid: "Payment link requested",
  rto: "Return confirmed",
  opt_out: "Opted out",
  close_politely: "Conversation ended",
  no_reply: "No reply",
  handoff: "Human assistance",
  manual: "Closed by ops",
};
export type Outcome = keyof typeof outcomes;
export const brands = [
  "boAt",
  "Mamaearth",
  "Snitch",
  "Bewakoof",
  "Wakefit",
  "The Souled Store",
  "Plum",
  "Sugar Cosmetics",
  "Bombay Shaving Co",
  "Lenskart Lite",
];
export interface Policy {
  tone: "Friendly" | "Formal" | "Concise";
  languages: Language[];
  actions: Action[];
}
export const standard: Policy = {
  tone: "Friendly",
  languages: Object.keys(languages) as Language[],
  actions: Object.keys(actions) as Action[],
};
export type Slot = "morning" | "afternoon" | "evening";
export type Change =
  | { kind: "reattempt"; date: string; slot: Slot }
  | { kind: "address_update"; line1: string; landmark: string; pincode: string; city: string }
  | { kind: "prepaid" | "rto" | "opt_out" };
export interface Ndr {
  awb: string;
  ndr_id: string;
  brand: string;
  reason_code: Reason;
  courier_remark: string;
  attempted_at: string;
  attempt_no: number;
  payment_mode: string;
  cod_amount: number;
  customer: { name: string; phone?: string; preferred_language: Language | null };
  address: { city: string; pincode?: string; line1?: string };
  status?: string;
}
export type Delivery = "queued" | "unknown" | "accepted" | "sent" | "delivered" | "read" | "failed" | "blocked";
export type Message = {
  from: "agent" | "customer" | "operator";
  text: string;
  at: number;
  delivery?: Delivery;
};
export type Event = { at: number; title: string; detail?: string };
export interface Summary {
  id: string;
  awb: string;
  name: string;
  brand: string;
  reason: Reason;
  language: Language;
  status: Status;
  outcome?: Outcome;
  created: number;
  updated: number;
  finished?: number;
  sent: number;
  received: number;
  last: string;
  source: "demo" | "sandbox" | "feed" | "eval" | "whatsapp";
}
export interface Detail extends Summary {
  shipment: Ndr;
  messages: Message[];
  events: Event[];
  proposal?: Change;
  change?: Change;
  pending: boolean;
  stopped: boolean;
  link?: string;
  replyUntil?: number;
}
export interface Dashboard {
  rows: Summary[];
  policies: Record<string, Policy>;
  workspace: "demo" | "private";
  sandbox: boolean;
  cost: number;
  poll?: { at?: number; ok: boolean; page: number };
  whatsapp?: { testers: { key: string; label: string }[]; template?: string };
}
export const rescued = (r: Summary) =>
  r.outcome === "reattempt" || r.outcome === "address_update" || r.outcome === "prepaid";
export const day = 86_400_000;
export const istDate = (t: number) => new Date(t + 330 * 60_000).toISOString().slice(0, 10);
export const validDays = (t: number) =>
  [0, 1, 2, 3].map((d) => istDate(t + day * d)).filter((d) => new Date(d).getUTCDay() !== 0);

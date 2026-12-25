import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRightLeft,
  Banknote,
  CalendarClock,
  Check,
  CircleCheck,
  CircleSlash,
  Copy as CopyIcon,
  Headset,
  MapPin,
  PhoneMissed,
  Sparkles,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { reasons, statuses, type Reason, type Status, type Summary } from "../shared/types.ts";

const errors: Record<string, string> = {
  WA_BUSY:
    "This tester already has a conversation. Find it with the WhatsApp source filter and close it first.",
  WA_STOPPED: "This tester opted out. Choose another verified tester.",
  WA_WINDOW: "WhatsApp is unavailable or the reply window has closed.",
  WA_DISABLED: "WhatsApp testing is disabled in this workspace.",
  TMS_UNAVAILABLE: "The sandbox isn’t responding. Try again or choose the local simulator.",
  MESSAGE_BLOCKED: "Remove any offer of a discount, refund or free delivery.",
  THREAD_LOCKED: "This conversation is closed or waiting for the TMS.",
  INVALID_LINK: "This chat link is invalid.",
  INVALID_ACCESS: "Check your operations access token and try again.",
  INVALID_INPUT: "Check the fields and try again.",
  TAKE_OVER_FIRST: "Take over this conversation before replying.",
  CHAT_NOT_FOUND: "This conversation is unavailable in this workspace.",
};
export function headers() {
  const token = sessionStorage.getItem("access");
  return token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>);
}
export async function request<T>(path: string, data?: unknown, chat?: string): Promise<T> {
  const response = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(chat ? { "X-Chat-Token": chat } : headers()) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(errors[result.error] ?? "Couldn’t complete that request. Please retry.");
  return result;
}
export const fmt = (n: number) => n.toLocaleString("en-IN");
export const clock = (n: number) =>
  new Date(n)
    .toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
    .toUpperCase();
export const full = (n: number) =>
  new Date(n).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }) +
  " · " +
  clock(n) +
  " IST";
export function elapsed(n: number) {
  const mins = Math.floor((Date.now() - n) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}
export function Mark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="wordmark">
      <img src="/mark.svg" alt="" width="33" height="33" />
      Dellivery
      {!compact && (
        <>
          <i />
          <span>NDR Rescue</span>
        </>
      )}
    </div>
  );
}
const swatches = [
  ["#e9e5ff", "#6345b6"],
  ["#ffead9", "#b25c21"],
  ["#dbedff", "#2d65aa"],
  ["#fbe2ee", "#b34173"],
  ["#d9f4eb", "#197965"],
  ["#ffefc9", "#a2651b"],
  ["#e3e9fc", "#495eac"],
  ["#f2e3ff", "#884ab4"],
];
export function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(" ");
  const [background, color] =
    swatches[Array.from(name).reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 0) % swatches.length];
  return (
    <span className="avatar" style={{ background, color }}>
      {parts
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
const brandMarks: Record<string, [string, string, string?]> = {
  boAt: ["#17191c", "boAt"],
  Mamaearth: ["#eaf8fd", "mama"],
  Snitch: ["#191919", "S"],
  Bewakoof: ["#ffda32", "B!", "#191713"],
  Wakefit: ["#6829b5", "w."],
  "The Souled Store": ["#ed283c", "S"],
  Plum: ["#7d3990", "plum"],
  "Sugar Cosmetics": ["#161617", "S."],
  "Bombay Shaving Co": ["#173d69", "B"],
  "Lenskart Lite": ["#e3f7ee", "∞", "#0b3445"],
};
export function Brand({ name, short = false }: { name: string; short?: boolean }) {
  const [background, label, color = "#fff"] = brandMarks[name] ?? ["#e9ebef", name[0], "#404957"];
  return (
    <span className="brand">
      <span className="brandIcon" data-name={name} style={{ background, color }} aria-hidden="true">
        {name === "Mamaearth" ? (
          <>
            <b>mama</b>
            <em>earth</em>
          </>
        ) : name === "boAt" ? (
          <span>
            bo<em>A</em>t
          </span>
        ) : (
          label
        )}
      </span>
      {short && name === "The Souled Store" ? "Souled Store" : name}
    </span>
  );
}
export const reasonIcons: Record<Reason, LucideIcon> = {
  CUSTOMER_NOT_REACHABLE: PhoneMissed,
  ADDRESS_ISSUE: MapPin,
  COD_NOT_READY: Banknote,
  CUSTOMER_REFUSED: CircleSlash,
  FUTURE_DELIVERY_REQUESTED: CalendarClock,
};
export function ReasonLabel({ reason }: { reason: Reason }) {
  const Icon = reasonIcons[reason] ?? ArrowRightLeft;
  return (
    <span className="reason">
      <Icon size={16} />
      {reasons[reason]}
    </span>
  );
}
export function Badge({ status }: { status: Status }) {
  const Icon = {
    active: Sparkles,
    waiting: Headset,
    human: UserRound,
    resolved: CircleCheck,
    closed: CircleSlash,
  }[status];
  return (
    <span className={"badge " + status}>
      <Icon size={13} strokeWidth={2.1} />
      {statuses[status]}
    </span>
  );
}
export function Person({ row }: { row: Summary }) {
  return (
    <span className="person">
      <Avatar name={row.name} />
      <span>
        <strong>{row.name}</strong>
        <small>{row.awb}</small>
      </span>
    </span>
  );
}
export function Dialog({
  children,
  onClose,
  title,
  className = "",
}: {
  children: ReactNode;
  onClose: () => void;
  title: string;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={className}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialogInner">
        <div className="dialogTitle">
          <h2>{title}</h2>
          <button className="icon ghost" onClick={onClose} aria-label="Close dialog">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Copy({ value, label }: { value: string; label?: string }) {
  const [copied, set] = useState(false);
  return (
    <button
      className={label ? "btn small" : "icon ghost mini"}
      title="Copy"
      aria-label={label ?? "Copy shipment number"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 1500);
        } catch {
          window.prompt("Copy this value", value);
        }
      }}
    >
      {copied ? <Check /> : <CopyIcon />}
      {label && (copied ? "Copied" : label)}
    </button>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  CheckCheck,
  ChevronRight,
  CircleCheckBig,
  CircleDot,
  Clock3,
  ExternalLink,
  Headset,
  LockKeyhole,
  MessageCircle,
  Package,
  SendHorizontal,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import {
  istDate,
  languages,
  outcomes,
  type Detail,
  type Language,
  type Message,
  type Summary,
} from "../shared/types.ts";
import { Badge, Brand, clock, Copy, Dialog, fmt, full, Person, ReasonLabel, request } from "./common.tsx";
import { Queue } from "./queue.tsx";

type PublicChat = Pick<Detail, "messages" | "status" | "brand" | "awb" | "language" | "stopped" | "source"> & {
  proposal: boolean;
};
function Messages({ messages, customer = false }: { messages: Message[]; customer?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);
  return (
    <div className={"bubbles" + (customer ? " customer" : "")} ref={box} role="log">
      {messages.map((m, i) => {
        const mine = (m.from === "customer") === customer;
        const date = istDate(m.at);
        return (
          <div key={i}>
            {(!i || date !== istDate(messages[i - 1].at)) && (
              <div className="dateChip">
                {date === istDate(Date.now()) ? "Today" : full(m.at).split(" · ")[0]}
              </div>
            )}
            <div className={"bubble " + (mine ? "out" : "in")}>
              {!customer && mine && (
                <div className="by">
                  {m.from === "agent" ? (
                    <>
                      <Sparkles /> Rescue AI
                    </>
                  ) : (
                    <>
                      <Headset /> Operator
                    </>
                  )}
                </div>
              )}
              <div>{m.text}</div>
              <small>
                {clock(m.at)}
                {m.delivery ? ` · ${m.delivery}` : mine && <CheckCheck size={15} />}
              </small>
            </div>
          </div>
        );
      })}
    </div>
  );
}
function Composer({
  onSend,
  placeholder,
  children,
}: {
  onSend: (s: string) => Promise<void>;
  placeholder: string;
  children?: ReactNode;
}) {
  const [input, setInput] = useState(""),
    [busy, setBusy] = useState(false),
    [err, error] = useState("");
  async function submit() {
    if (!input.trim() || busy) return;
    error("");
    setBusy(true);
    try {
      await onSend(input.trim());
      setInput("");
    } catch (e) {
      error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="composer">
      {err && <div className="error">{err}</div>}
      {children}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          aria-label={placeholder}
          placeholder={busy ? "Sending…" : placeholder}
          readOnly={busy}
          value={input}
          maxLength={1200}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="btn icon primary" aria-label="Send" disabled={!input.trim() || busy}>
          <SendHorizontal />
        </button>
      </form>
    </div>
  );
}
const responses: Record<Language, string[]> = {
  en: ["Yes, confirm", "No", "Type a message", "This chat is closed"],
  hinglish: ["Haan sahi hai", "Nahi", "Message likhein", "Yeh chat band hai"],
  hi: ["हाँ, सही है", "नहीं", "संदेश लिखें", "यह चैट बंद है"],
  ta: ["ஆம், சரி", "இல்லை", "செய்தி எழுதுங்கள்", "உரையாடல் முடிந்தது"],
};
export function CustomerChat({ token, onChange }: { token: string; onChange?: () => void }) {
  const [chat, set] = useState<PublicChat>(),
    [err, error] = useState(""),
    [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const load = useCallback(
    async (text?: string) => {
      const seq = ++revision.current;
      try {
        const data = await request<PublicChat>(
          "chat",
          text ? { text, nonce: crypto.randomUUID() } : undefined,
          token,
        );
        if (seq === revision.current) {
          set(data);
          error("");
        }
        if (text) onChange?.();
      } catch (e) {
        error((e as Error).message);
        if (text) throw e;
      }
    },
    [token, onChange],
  );
  useEffect(() => {
    if (busy) return;
    void load();
    const timer = setInterval(() => void load(), 3500);
    return () => clearInterval(timer);
  }, [load, busy]);
  async function send(s: string) {
    setBusy(true);
    try {
      await load(s);
    } finally {
      setBusy(false);
    }
  }
  const words = responses[chat?.language ?? "en"];
  return (
    <section className="phone">
      <div className="chatHeading">
        <span>
          <img src="/mark.svg" width="27" height="27" alt="" />
        </span>
        <div>
          <strong>
            Dellivery <BadgeCheck size={17} />
          </strong>
          <small>{chat ? `${chat.brand} · ${chat.awb}` : "Connecting…"}</small>
        </div>
      </div>
      {chat && <Messages messages={chat.messages} customer />}
      {err && <div className="error">{err}</div>}
      {chat &&
        (chat.stopped || chat.status === "resolved" || chat.status === "closed" ? (
          <div className="chatClosed">
            <LockKeyhole size={15} />
            {words[3]}
            {!chat.stopped && (
              <button className="chip" disabled={busy} onClick={() => void send("STOP").catch(() => {})}>
                STOP
              </button>
            )}
          </div>
        ) : (
          <Composer onSend={send} placeholder={words[2]}>
            {chat.proposal && (
              <div className="suggestions">
                {words.slice(0, 2).map((s) => (
                  <button disabled={busy} key={s} onClick={() => void send(s).catch(() => {})}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </Composer>
        ))}
    </section>
  );
}
export function TestChat({ c, close, refresh }: { c: Detail; close: () => void; refresh: () => void }) {
  const link = location.origin + "/#chat/" + c.link;
  return (
    <Dialog className="preview" title="Customer view" onClose={close}>
      <CustomerChat token={c.link!} onChange={refresh} />
      <div className="actions">
        <Copy value={link} label="Copy chat link" />
        <a className="btn small" href={link} target="_blank" rel="noreferrer">
          Open in new tab <ExternalLink />
        </a>
      </div>
    </Dialog>
  );
}
function Timeline({ c }: { c: Detail }) {
  return (
    <div className="timeline">
      <div className="notice">
        <Clock3 />
        All times in India Standard Time
      </div>
      {c.events.map((e, i) => (
        <div className="event" key={i}>
          <span>{e.title.startsWith("TMS:") ? <CircleCheckBig /> : <CircleDot />}</span>
          <div>
            <b>{e.title}</b>
            {e.detail && <p>{e.detail}</p>}
            <small>{full(e.at)}</small>
          </div>
        </div>
      ))}
    </div>
  );
}
function Shipment({ c }: { c: Detail }) {
  const n = c.shipment,
    x = c.change ?? c.proposal;
  return (
    <div className="shipment">
      <h3>Shipment details</h3>
      <dl>
        <dt>Air waybill</dt>
        <dd>
          {n.awb} <Copy value={n.awb} />
        </dd>
        <dt>NDR ID</dt>
        <dd>{n.ndr_id}</dd>
        <dt>Brand</dt>
        <dd>
          <Brand name={c.brand} />
        </dd>
        <dt>Destination</dt>
        <dd>{n.address.city}</dd>
        <dt>Attempt</dt>
        <dd>
          #{n.attempt_no} · {full(Date.parse(n.attempted_at))}
        </dd>
        <dt>Courier note</dt>
        <dd>{n.courier_remark}</dd>
        <dt>Order</dt>
        <dd>
          ₹{fmt(n.cod_amount)} · {c.change?.kind === "prepaid" ? "Prepaid pending" : n.payment_mode}
        </dd>
        <dt>Source</dt>
        <dd>
          {c.source === "demo"
            ? "Local simulation"
            : c.source === "feed"
              ? "TMS feed"
              : c.source === "whatsapp"
                ? "WhatsApp · TMS sandbox"
                : "TMS sandbox"}
        </dd>
      </dl>
      <h3>{c.pending ? "Pending TMS acknowledgement" : c.proposal ? "Awaiting confirmation" : "Outcome"}</h3>
      <p>{x ? outcomes[x.kind] : c.outcome ? outcomes[c.outcome] : "No change yet"}</p>
      {x?.kind === "address_update" && (
        <p>
          {x.line1}, {x.landmark}, {x.city} – {x.pincode}
        </p>
      )}
      {x?.kind === "reattempt" && (
        <p>
          {x.date} · {x.slot}
        </p>
      )}
    </div>
  );
}
export function ThreadPanel({
  id,
  back,
  refresh,
  preview = false,
}: {
  id: string;
  back?: () => void;
  refresh: () => void;
  preview?: boolean;
}) {
  const [c, set] = useState<Detail>(),
    [tab, choose] = useState("Chat"),
    [view, show] = useState(preview),
    [err, error] = useState(""),
    [busy, busySet] = useState(false);
  const revision = useRef(0);
  const load = useCallback(async () => {
    const seq = ++revision.current;
    try {
      const data = await request<Detail>("ops/threads/" + id);
      if (seq === revision.current) set(data);
    } catch (e) {
      error((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    void load();
    const timer = setInterval(load, 3500);
    return () => clearInterval(timer);
  }, [load]);
  const updated = useCallback(() => {
    void load();
    refresh();
  }, [load, refresh]);
  async function op(action: string, text = "") {
    busySet(true);
    error("");
    try {
      const updated = await request<Detail>("ops/threads/" + id, { op: action, text });
      revision.current++;
      set(updated);
      refresh();
    } catch (e) {
      if (text) throw e;
      error((e as Error).message);
    } finally {
      busySet(false);
    }
  }
  if (!c)
    return (
      <div className="empty">
        {err || "Opening conversation…"}
        {back && (
          <button className="btn" onClick={back}>
            Go back
          </button>
        )}
      </div>
    );
  const locked = c.pending || c.stopped || c.status === "closed" || c.status === "resolved";
  const whatsapp = c.source === "whatsapp";
  const paused = whatsapp && (c.replyUntil ?? 0) <= Date.now();
  return (
    <section className="thread">
      <div className="threadHead">
        <div className="threadTitle">
          {back && (
            <button className="icon ghost back" onClick={back} aria-label="Back">
              <ArrowLeft />
            </button>
          )}
          <Person row={c} />
          <Badge status={c.status} />
          {back && (
            <button className="icon ghost exit" onClick={back} aria-label="Close conversation">
              <X />
            </button>
          )}
        </div>
        <div className="threadSub">
          <Brand name={c.brand} />
          <i />
          <ReasonLabel reason={c.reason} />
          <i />
          {languages[c.language]}
        </div>
        <div className="threadActions">
          {whatsapp ? (
            <span
              className="notice"
              title={c.replyUntil ? `Reply window ends ${full(c.replyUntil)}` : undefined}
            >
              <MessageCircle size={16} /> WhatsApp
            </span>
          ) : (
            <button className="btn small" onClick={() => show(true)}>
              <Smartphone />
              Customer view
            </button>
          )}
          {!locked &&
            (c.status === "human" ? (
              <>
                <button disabled={busy} className="btn small" onClick={() => void op("release")}>
                  <Sparkles />
                  Resume AI
                </button>
                <button disabled={busy} className="btn small" onClick={() => void op("close")}>
                  Close chat
                </button>
              </>
            ) : (
              <button
                disabled={busy}
                className="btn small primary"
                onClick={() => {
                  choose("Chat");
                  void op("take");
                }}
              >
                <Headset />
                Take over
              </button>
            ))}
        </div>
      </div>
      <div className="tabs">
        {[
          ["Chat", MessageCircle],
          ["Timeline", Clock3],
          ["Shipment", Package],
        ].map(([name, Icon]) => (
          <button key={String(name)} aria-pressed={tab === name} onClick={() => choose(String(name))}>
            <Icon size={16} />
            {String(name)}
          </button>
        ))}
      </div>
      {err && <div className="error">{err}</div>}
      {tab === "Chat" ? (
        <>
          <Messages messages={c.messages} />
          {c.status === "human" && !locked && !paused ? (
            <Composer onSend={(s) => op("send", s)} placeholder="Reply as an operator…" />
          ) : (
            <div className="threadFoot">
              <ShieldCheck size={17} />
              {paused && !locked
                ? c.replyUntil
                  ? "Waiting for a new WhatsApp reply"
                  : "Send START to the Meta test number"
                : c.pending
                  ? "Waiting for the TMS"
                  : c.outcome
                    ? outcomes[c.outcome]
                    : "AI is handling this conversation"}
              <button onClick={() => choose("Timeline")}>
                Timeline
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      ) : tab === "Timeline" ? (
        <Timeline c={c} />
      ) : (
        <Shipment c={c} />
      )}
      {view && !whatsapp && (
        <TestChat
          c={c}
          close={() => {
            show(false);
            updated();
          }}
          refresh={updated}
        />
      )}
    </section>
  );
}
export function InboxPage({
  rows,
  id,
  refresh,
  waiting,
}: {
  rows: Summary[];
  id?: string;
  refresh: () => void;
  waiting: boolean;
}) {
  const selected = id ?? rows.find((r) => !waiting || r.status === "waiting")?.id;
  return (
    <section className={"panel inbox" + (id ? " focus" : "")}>
      <Queue
        rows={rows}
        compact
        current={selected}
        initial={waiting ? "waiting" : "all"}
        select={(v) => {
          location.hash = `conversations/${v}`;
        }}
      />
      {selected ? (
        <ThreadPanel
          key={selected}
          id={selected}
          back={() => {
            location.hash = "conversations";
          }}
          refresh={refresh}
        />
      ) : (
        <div className="empty">Select a conversation</div>
      )}
    </section>
  );
}

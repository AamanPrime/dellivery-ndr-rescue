import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertCircle,
  Bell,
  CalendarDays,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  Globe2,
  LayoutGrid,
  LockKeyhole,
  MessagesSquare,
  Plus,
  Settings2,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import {
  actions,
  brands,
  day,
  languages,
  reasons,
  standard,
  type Dashboard,
  type Detail,
  type Policy,
} from "../shared/types.ts";
import { Brand, Dialog, headers, Mark, Person, request } from "./common.tsx";
import { Analytics, Metrics } from "./metrics.tsx";
import { Queue } from "./queue.tsx";
import { CustomerChat, InboxPage, ThreadPanel } from "./chat.tsx";

function NewConversation({
  close,
  open,
  live,
  whatsapp,
}: {
  close: () => void;
  open: (id: string) => void;
  live: boolean;
  whatsapp?: Dashboard["whatsapp"] | null;
}) {
  const [remote, toggle] = useState(live || !!whatsapp),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (whatsapp === null)
    return (
      <Dialog title="Set up WhatsApp" onClose={close}>
        <p>
          Enable sandbox creation and configure the Meta test sender, access token, app secret, verification
          token and verified testers on the server.
        </p>
        <p>
          Subscribe to <strong>messages</strong> in Meta using this callback:
        </p>
        <p style={{ overflowWrap: "anywhere" }}>{location.origin}/api/whatsapp/webhook</p>
        <a
          className="btn small"
          href="https://github.com/AamanPrime/dellivery-ndr-rescue/blob/main/docs/technical.md#whatsapp-cloud-api"
          target="_blank"
          rel="noreferrer"
        >
          Setup instructions
        </a>
      </Dialog>
    );
  return (
    <Dialog title={whatsapp ? "WhatsApp test" : "New conversation"} onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const form = new FormData(e.currentTarget);
            const c = await request<Detail>(
              whatsapp ? "ops/whatsapp" : "ops/new",
              whatsapp
                ? {
                    tester: form.get("tester"),
                    reason: form.get("reason"),
                    lang: form.get("lang"),
                    invite: form.has("invite"),
                  }
                : {
                    live: remote,
                    reason: form.get("reason"),
                    lang: form.get("lang"),
                    brand: form.get("brand") ?? brands[0],
                  },
            );
            open(c.id);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {live && (
          <div className="switcher">
            <button type="button" aria-pressed={remote} onClick={() => toggle(true)}>
              Live sandbox
            </button>
            <button type="button" aria-pressed={!remote} onClick={() => toggle(false)}>
              Local simulation
            </button>
          </div>
        )}
        <p>
          {whatsapp
            ? "Create a fresh sandbox shipment. After creation, send START from the selected phone to your Meta test number."
            : remote
              ? "Create a test shipment in the TMS sandbox, then reply as the customer. The sandbox assigns the brand."
              : "Try the agent with a simulated shipment and your brand rules. Changes stay in this workspace."}
        </p>
        {whatsapp && (
          <label className="field">
            Verified tester
            <select name="tester">
              {whatsapp.testers.map(({ key, label }, i) => (
                <option key={key} value={key}>
                  Tester {i + 1} · {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!remote && (
          <label className="field">
            Brand
            <select name="brand">
              {brands.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          NDR reason
          <select name="reason">
            {Object.entries(reasons).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Customer language
          <select name="lang">
            {Object.entries(languages).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {whatsapp?.template && (
          <p>
            <label>
              <input type="checkbox" name="invite" /> The tester agreed to receive the{" "}
              <strong>{whatsapp.template}</strong> template. Send it now.
            </label>
          </p>
        )}
        {error && <div className="error">{error}</div>}
        <div className="actions">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button disabled={busy} className="btn primary">
            {busy ? "Creating…" : whatsapp ? "Create test" : "Start conversation"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function Rules({ data, refresh }: { data: Dashboard; refresh: () => void }) {
  const [selected, select] = useState(""),
    [f, edit] = useState(standard),
    [error, setError] = useState("");
  const list = [...new Set([...brands, ...data.rows.map((c) => c.brand)])];
  return (
    <section className="panel rules">
      <div className="ruleHead">
        <h2>Delivery policies</h2>
        <p>
          Configure how the agent handles each brand’s shipments. Opt-outs and commercial safeguards always
          apply.
        </p>
      </div>
      {list.map((b) => {
        const p = data.policies[b] ?? standard;
        return (
          <button
            className="rule"
            key={b}
            onClick={() => {
              select(b);
              edit(p);
              setError("");
            }}
          >
            <Brand name={b} />
            <span>{p.tone}</span>
            <span>
              <Globe2 size={15} />
              {p.languages.map((v) => languages[v]).join(", ")}
            </span>
            <span>{p.actions.length} actions</span>
            <ChevronRight size={17} />
          </button>
        );
      })}
      {selected && (
        <Dialog title={selected + " rules"} onClose={() => select("")}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await request("ops/rules", { brand: selected, policy: f });
                refresh();
                select("");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label className="field">
              Tone
              <select value={f.tone} onChange={(e) => edit({ ...f, tone: e.target.value as Policy["tone"] })}>
                {["Friendly", "Formal", "Concise"].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {(["languages", "actions"] as const).map((key) => (
              <fieldset key={key}>
                <legend>{key === "actions" ? "Allowed actions" : "Languages"}</legend>
                {Object.entries(key === "actions" ? actions : languages).map(([k, v]) => {
                  const items: string[] = f[key],
                    selected = items.includes(k);
                  return (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() =>
                          edit({ ...f, [key]: selected ? items.filter((i) => i !== k) : [...items, k] })
                        }
                      />
                      {v}
                    </label>
                  );
                })}
              </fieldset>
            ))}
            {!f.languages.length && <p>Choose at least one language.</p>}
            {error && <p className="error">{error}</p>}
            <div className="actions">
              <button className="btn" type="button" onClick={() => edit(standard)}>
                Reset to default
              </button>
              <button className="btn primary" disabled={!f.languages.length}>
                Save changes
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
const pages = {
  overview: ["Overview", LayoutGrid],
  conversations: ["Conversations", MessagesSquare],
  analytics: ["Analytics", ChartColumn],
  rules: ["Brand rules", Settings2],
} as const;
type Page = keyof typeof pages;
function Topbar({ page, data, open }: { page: Page; data?: Dashboard; open: (id: string) => void }) {
  const [menu, show] = useState(""),
    [access, login] = useState(false),
    [error, setError] = useState("");
  const waiting = data?.rows.filter((r) => r.status === "waiting") ?? [];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) show("");
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") show("");
    }
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <header className="navbar">
      <div className="container">
        <a href="#overview" aria-label="Dellivery NDR Rescue">
          <Mark />
        </a>
        <nav>
          {(Object.keys(pages) as Page[]).map((k) => {
            const [name, Icon] = pages[k];
            return (
              <a key={k} href={"#" + k} aria-current={page === k ? "page" : undefined}>
                <Icon size={17} />
                {name}
              </a>
            );
          })}
        </nav>
        <div className="account" ref={ref}>
          <button className="workspace" onClick={() => show(menu === "account" ? "" : "account")}>
            {data?.workspace === "private" ? "TMS workspace" : "Demo workspace"}
          </button>
          <button
            className="bell icon ghost"
            title="Notifications"
            aria-label="Notifications"
            aria-expanded={menu === "alerts"}
            onClick={() => show(menu === "alerts" ? "" : "alerts")}
          >
            <Bell size={20} />
            {!!waiting.length && <i />}
          </button>
          <span className="separator" />
          <button
            className="profile"
            title="Workspace menu"
            aria-label="Workspace menu"
            aria-expanded={menu === "account"}
            onClick={() => show(menu === "account" ? "" : "account")}
          >
            <span>AS</span>
            <ChevronDown size={15} />
          </button>
          {menu === "alerts" && (
            <div className="dropdown alerts">
              <h3>
                Needs human attention <span>{waiting.length}</span>
              </h3>
              {!waiting.length && <p>All caught up.</p>}
              {waiting.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    open(c.id);
                    show("");
                  }}
                >
                  <Person row={c} />
                  <ChevronRight size={15} />
                </button>
              ))}
              <a href="#conversations/waiting" onClick={() => show("")}>
                View queue <ChevronRight size={15} />
              </a>
            </div>
          )}
          {menu === "account" && (
            <div className="dropdown accountMenu">
              <h3>{data?.workspace === "private" ? "TMS workspace" : "Demo workspace"}</h3>
              <p>
                {data?.workspace === "private"
                  ? "Private TMS feed. Only authorized operators can see these conversations."
                  : "The overview starts with simulated history. Start a conversation to test a live sandbox shipment."}
              </p>
              <button
                onClick={() => {
                  show("");
                  if (sessionStorage.getItem("access")) {
                    sessionStorage.removeItem("access");
                    location.reload();
                  } else login(true);
                }}
              >
                <LockKeyhole size={16} />
                {sessionStorage.getItem("access") ? "Return to demo" : "Open private workspace"}
              </button>
            </div>
          )}
        </div>
        {access && (
          <Dialog title="Private workspace" onClose={() => login(false)}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const token = String(new FormData(e.currentTarget).get("token"));
                const r = await fetch("/api/ops/dashboard", { headers: { Authorization: "Bearer " + token } });
                if (!r.ok) {
                  setError("Check the access token. A private TMS feed must be configured.");
                  return;
                }
                sessionStorage.setItem("access", token);
                location.reload();
              }}
            >
              <label className="field">
                Operations token
                <input type="password" name="token" required autoComplete="off" />
              </label>
              {error && <p className="error">{error}</p>}
              <div className="actions">
                <button className="btn primary">Open workspace</button>
              </div>
            </form>
          </Dialog>
        )}
      </div>
    </header>
  );
}
function Ops({ route }: { route: string }) {
  const [path, param] = route.split("/");
  const page: Page = Object.hasOwn(pages, path) ? (path as Page) : "overview";
  const [data, setData] = useState<Dashboard>(),
    [period, setPeriod] = useState(7),
    [now, setNow] = useState(Date.now);
  const [dialog, setDialog] = useState<{ id: string; preview?: boolean }>(),
    [offline, setOffline] = useState(false),
    [create, setCreate] = useState(false);
  const tag = useRef(""),
    seq = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++seq.current;
    try {
      const response = await fetch("/api/ops/dashboard", {
        headers: { ...headers(), ...(tag.current ? { "If-None-Match": tag.current } : {}) },
      });
      if (id !== seq.current) return;
      if (response.status !== 304) {
        if (!response.ok) throw new Error();
        const body = await response.json();
        if (id !== seq.current) return;
        setData(body);
        tag.current = response.headers.get("ETag") ?? "";
      }
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const poll = setInterval(refresh, 5000);
    const clock = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [refresh]);
  useEffect(() => {
    window.scrollTo(0, 0);
    setDialog(undefined);
  }, [route]);
  const rows = useMemo(
    () => data?.rows.filter((c) => c.created >= now - day * period) ?? [],
    [data, period, now],
  );
  const open = (id: string) => setDialog({ id });
  return (
    <>
      <Topbar page={page} data={data} open={open} />
      <main className="container">
        <div className="pageHead">
          <div>
            <h1>{page === "overview" ? "Rescue overview" : pages[page][0]}</h1>
            {page !== "rules" && (
              <span
                className={"live" + (offline || data?.poll?.ok === false ? " offline" : "")}
                title={data?.workspace === "demo" ? "Live updates · Demo workspace" : "TMS workspace"}
              >
                <i />
                {offline ? "Offline" : data?.poll?.ok === false ? "Retrying" : data ? "Live" : "Connecting"}
              </span>
            )}
          </div>
          <div className="headButtons">
            {(page === "overview" || page === "analytics") && (
              <label className="btn period">
                <CalendarDays />
                <select
                  aria-label="Reporting period"
                  value={period}
                  onChange={(e) => setPeriod(+e.target.value)}
                >
                  <option value="1">Last 24 hours</option>
                  <option value="7">Last 7 days</option>
                  <option value="14">Last 14 days</option>
                  <option value="30">Last 30 days</option>
                </select>
                <ChevronDown />
              </label>
            )}
            {(page === "overview" || page === "conversations") && (
              <button className="btn primary" onClick={() => setCreate(true)}>
                <Plus />
                {data?.workspace === "private" ? "WhatsApp test" : "New conversation"}
              </button>
            )}
          </div>
        </div>
        {offline && (
          <div className="error">
            <AlertCircle size={16} />
            Can’t refresh this workspace. <button onClick={() => void refresh()}>Retry</button>
          </div>
        )}
        {data ? (
          <>
            {(page === "overview" || page === "analytics") && (
              <Metrics rows={rows} all={data.rows} period={period} now={now} />
            )}
            {page === "overview" && <Queue rows={rows} select={open} />}
            {page === "analytics" && <Analytics rows={rows} cost={data.cost} />}
            {page === "conversations" && (
              <InboxPage
                key={param === "waiting" ? "waiting" : "inbox"}
                refresh={refresh}
                rows={data.rows}
                id={param === "waiting" ? undefined : param}
                waiting={param === "waiting"}
              />
            )}
            {page === "rules" && <Rules data={data} refresh={refresh} />}
            <footer>
              <span>
                {data.workspace === "demo"
                  ? "Demo workspace · Simulated history"
                  : "Private workspace · TMS feed"}
              </span>
              <span>All times in IST</span>
            </footer>
            {create && (
              <NewConversation
                live={data.sandbox}
                whatsapp={data.workspace === "private" ? (data.whatsapp ?? null) : undefined}
                close={() => setCreate(false)}
                open={(id) => {
                  setCreate(false);
                  setDialog({ id, preview: data.workspace !== "private" });
                  void refresh();
                }}
              />
            )}
            {dialog && (
              <Drawer close={() => setDialog(undefined)}>
                <ThreadPanel
                  id={dialog.id}
                  refresh={refresh}
                  preview={dialog.preview}
                  back={() => setDialog(undefined)}
                />
              </Drawer>
            )}
          </>
        ) : (
          <div className="empty">Loading conversations…</div>
        )}
      </main>
    </>
  );
}
function Drawer({ close, children }: { close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="drawer"
      aria-label="Conversation details"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}
function Root() {
  const [route, setRoute] = useState(location.hash.slice(1));
  useEffect(() => {
    const change = () => setRoute(location.hash.slice(1));
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  if (route.startsWith("chat/"))
    return (
      <main className="channel">
        <CustomerChat token={route.slice(5)} />
      </main>
    );
  return <Ops route={route} />;
}
createRoot(document.getElementById("root")!).render(<Root />);

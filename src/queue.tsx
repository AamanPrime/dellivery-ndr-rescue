import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Inbox,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { languages, reasons, statuses, type Summary } from "../shared/types.ts";
import { Badge, Brand, Dialog, elapsed, fmt, full, Person, ReasonLabel } from "./common.tsx";

const empty = { brand: "", reason: "", language: "", source: "" };
type Filters = typeof empty;
function FilterDialog({
  rows,
  value,
  close,
  apply,
}: {
  rows: Summary[];
  value: Filters;
  close: () => void;
  apply: (next: Filters) => void;
}) {
  const [f, set] = useState(value);
  const groups = {
    brand: {
      label: "Brand",
      options: Object.fromEntries([...new Set(rows.map((r) => r.brand))].sort().map((x) => [x, x])),
    },
    reason: { label: "NDR reason", options: reasons },
    language: { label: "Language", options: languages },
    source: {
      label: "Source",
      options: { demo: "Simulation", sandbox: "Live sandbox", feed: "TMS feed", whatsapp: "WhatsApp" },
    },
  };
  return (
    <Dialog onClose={close} title="Filter conversations">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply(f);
          close();
        }}
      >
        {(Object.keys(groups) as (keyof Filters)[]).map((k) => (
          <label className="field" key={k}>
            {groups[k].label}
            <select value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })}>
              <option value="">All</option>
              {Object.entries(groups[k].options).map(([key, v]) => (
                <option value={key} key={key}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        ))}
        <div className="actions">
          <button type="button" className="btn" onClick={() => set(empty)}>
            Reset
          </button>
          <button className="btn primary">Apply filters</button>
        </div>
      </form>
    </Dialog>
  );
}
function download(rows: Summary[]) {
  const data = [
    ["AWB", "Brand", "Reason", "Language", "Status", "Outcome", "Updated (UTC)"],
    ...rows.map((r) => [
      r.awb,
      r.brand,
      reasons[r.reason],
      languages[r.language],
      statuses[r.status],
      r.outcome ?? "",
      new Date(r.updated).toISOString(),
    ]),
  ];
  const csv = data
    .map((line) => line.map((v) => `"${v.replace(/^[\s=+\-@]+/, "").replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = "rescue-conversations.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const tabs = ["all", "active", "waiting", "human", "resolved", "closed"] as const;
export function Queue({
  rows,
  compact = false,
  select,
  current,
  initial = "all",
}: {
  rows: Summary[];
  compact?: boolean;
  select: (id: string) => void;
  current?: string;
  initial?: string;
}) {
  const [filters, setFilters] = useState(empty);
  const [filtering, filter] = useState(false);
  const [tab, setTab] = useState(initial);
  const [query, search] = useState("");
  const [asc, sort] = useState(false);
  const [page, setPage] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const count = Object.values(filters).filter(Boolean).length;
  const text = query.trim().toLowerCase();
  const matches = rows.filter(
    (c) =>
      (!text || [c.awb, c.name, c.brand].some((s) => s.toLowerCase().includes(text))) &&
      (Object.keys(filters) as (keyof Filters)[]).every((k) => !filters[k] || filters[k] === c[k]),
  );
  const selected = matches.filter((c) => tab === "all" || c.status === tab);
  if (asc) selected.reverse();
  const size = compact ? 30 : 12,
    max = Math.max(0, Math.ceil(selected.length / size) - 1),
    currentPage = Math.min(page, max),
    start = currentPage * size,
    shown = selected.slice(start, start + size);
  useEffect(() => {
    setPage(0);
  }, [tab, filters, text, asc]);
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  return (
    <section className={compact ? "queue compact" : "panel queue"}>
      <div className="queueHead">
        {!compact && <h2>Conversations</h2>}
        <div className="tools">
          <label className="search">
            <Search size={17} />
            <input
              value={query}
              ref={input}
              aria-label="Search conversations"
              onChange={(e) => search(e.target.value)}
              placeholder="Search by customer or AWB"
            />
            {query ? (
              <button title="Clear search" onClick={() => search("")}>
                <X size={15} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </label>
          <button
            className={"btn" + (count ? " applied" : "")}
            onClick={() => filter(true)}
            title="Filters"
            aria-label="Filters"
          >
            <SlidersHorizontal />
            {!compact && "Filters"}
            {count > 0 && <span>{count}</span>}
          </button>
          {!compact && (
            <button
              className="btn icon"
              title="Export CSV"
              aria-label="Export CSV"
              onClick={() => download(selected)}
              disabled={!selected.length}
            >
              <Download />
            </button>
          )}
        </div>
      </div>
      <div className="tabs" aria-label="Filter by status">
        {tabs.map((t) => {
          const label = t === "all" ? "All" : statuses[t];
          return (
            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {label}
              <span>{fmt(t === "all" ? matches.length : matches.filter((c) => c.status === t).length)}</span>
            </button>
          );
        })}
      </div>
      {count > 0 && (
        <div className="chipRow">
          {(Object.keys(filters) as (keyof Filters)[]).map(
            (k) =>
              filters[k] && (
                <button className="chip" key={k} onClick={() => setFilters({ ...filters, [k]: "" })}>
                  {k === "reason"
                    ? reasons[filters[k] as keyof typeof reasons]
                    : k === "language"
                      ? languages[filters[k] as keyof typeof languages]
                      : filters[k]}
                  <X size={13} />
                </button>
              ),
          )}
        </div>
      )}
      {!shown.length ? (
        <div className="empty">
          <Inbox />
          <h3>No conversations found</h3>
          <p>Try another search or change your filters.</p>
          <button
            className="btn"
            onClick={() => {
              search("");
              setFilters(empty);
              setTab("all");
            }}
          >
            Clear filters
          </button>
        </div>
      ) : compact ? (
        <div className="shortList">
          {shown.map((c) => (
            <button className={current === c.id ? "selected" : ""} key={c.id} onClick={() => select(c.id)}>
              <div>
                <Person row={c} />
                <small>{elapsed(c.updated)}</small>
              </div>
              <span>{c.last || "No conversation"}</span>
              <Badge status={c.status} />
            </button>
          ))}
        </div>
      ) : (
        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Brand</th>
                <th>NDR reason</th>
                <th>Language</th>
                <th>Status</th>
                <th aria-sort={asc ? "ascending" : "descending"}>
                  <button onClick={() => sort(!asc)}>
                    Last activity{asc ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                  </button>
                </th>
                <th aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr
                  key={c.id}
                  tabIndex={0}
                  onClick={() => select(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") select(c.id);
                  }}
                >
                  <td>
                    <Person row={c} />
                  </td>
                  <td>
                    <Brand name={c.brand} />
                  </td>
                  <td>
                    <ReasonLabel reason={c.reason} />
                  </td>
                  <td>{languages[c.language]}</td>
                  <td>
                    <Badge status={c.status} />
                  </td>
                  <td title={full(c.updated)}>{elapsed(c.updated)}</td>
                  <td>
                    <ChevronRight size={17} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!shown.length && (
        <div className="pagination">
          <span>
            {fmt(start + 1)}–{fmt(start + shown.length)} of {fmt(selected.length)}
          </span>
          <div>
            <button
              className="btn icon"
              title="Previous page"
              disabled={!currentPage}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft />
            </button>
            {!compact &&
              Array.from(
                { length: Math.min(5, max + 1) },
                (_, i) => Math.max(0, Math.min(max - 4, currentPage - 2)) + i,
              ).map((p) => (
                <button className={p === currentPage ? "here" : ""} key={p} onClick={() => setPage(p)}>
                  {p + 1}
                </button>
              ))}
            <button
              className="btn icon"
              title="Next page"
              disabled={currentPage >= max}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      )}
      {filtering && <FilterDialog rows={rows} value={filters} close={() => filter(false)} apply={setFilters} />}
    </section>
  );
}

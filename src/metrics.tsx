import { useMemo } from "react";
import { CircleCheckBig, MessageSquareText, PackageCheck, Timer, TrendingDown, TrendingUp } from "lucide-react";
import { day, outcomes, reasons, rescued, type Summary } from "../shared/types.ts";
import { fmt, ReasonLabel } from "./common.tsx";

function totals(rows: Summary[]) {
  const contacted = rows.filter((c) => c.sent > 0).length;
  const resolved = rows.filter((c) => c.status === "resolved");
  const active = resolved.filter(rescued).length;
  const times = resolved.map((c) => c.finished! - c.created).sort((a, b) => a - b);
  const mid = (times.length - 1) / 2;
  const median = times.length ? (times[Math.floor(mid)] + times[Math.ceil(mid)]) / 120_000 : 0;
  return [contacted, resolved.length, contacted ? (active / contacted) * 100 : 0, median];
}
const metrics = [
  {
    label: "Contacted",
    icon: MessageSquareText,
    color: "#7856ed",
    description: "Shipments sent at least one message",
  },
  {
    label: "Resolved",
    icon: CircleCheckBig,
    color: "#347df1",
    description: "Confirmed TMS changes, including returns",
  },
  {
    label: "Rescue rate",
    icon: PackageCheck,
    color: "#09a47a",
    description: "Re-attempts, address updates and payment links divided by contacted shipments",
  },
  {
    label: "Median resolution",
    icon: Timer,
    color: "#f28a22",
    description: "Median time from first contact to a confirmed TMS change",
  },
];
const percent = (n: number) => n.toFixed(1) + "%";
function Spark({ points, color, index }: { points: number[]; color: string; index: number }) {
  const min = Math.min(...points),
    max = Math.max(...points);
  const p = points.map((v, i) => [
    3 + (107 * i) / (points.length - 1),
    42 - (33 * (v - min)) / (max - min || 1),
  ]);
  let path = `M${p[0].join(" ")}`;
  for (let i = 1; i < p.length; i++) {
    const [x, y] = p[i - 1],
      [u, v] = p[i],
      d = (u - x) * 0.44;
    path += ` C${x + d},${y} ${u - d},${v} ${u},${v}`;
  }
  return (
    <svg className="spark" viewBox="0 0 114 56" aria-hidden="true">
      <defs>
        <linearGradient id={`color${index}`} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={color} stopOpacity=".19" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + " V56 H3 Z"} fill={`url(#color${index})`} />
      <path d={path} stroke={color} fill="none" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
type Props = { rows: Summary[]; all: Summary[]; period: number; now: number };
export function Metrics({ rows, all, period, now }: Props) {
  const { current, prev, points } = useMemo(() => {
    const ms = day * period;
    const prev = all.filter((c) => c.created >= now - 2 * ms && c.created < now - ms);
    const buckets = Array.from({ length: 14 }, () => [] as Summary[]);
    for (const c of rows)
      buckets[Math.min(13, Math.max(0, Math.floor(((c.created - now + ms) / ms) * 14)))].push(c);
    return { current: totals(rows), prev: totals(prev), points: buckets.map(totals) };
  }, [rows, all, period, now]);
  return (
    <section className="metrics" aria-label="Performance">
      {metrics.map(({ label, icon: Icon, color, description }, i) => {
        const v = current[i],
          diff = prev[i] ? ((v - prev[i]) / prev[i]) * 100 : 0;
        const Arrow = diff < 0 ? TrendingDown : TrendingUp;
        const minutes = Math.floor(v),
          seconds = Math.floor((v - minutes) * 60);
        return (
          <article className="panel metric" key={label} title={description}>
            <div className="metricLabel">
              <span style={{ background: color + "14", color }}>
                <Icon size={18} />
              </span>
              {label}
            </div>
            <div className="value">
              {i < 2
                ? fmt(v)
                : i === 2
                  ? percent(v)
                  : !current[1]
                    ? "—"
                    : minutes >= 60
                      ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
                      : `${minutes}m${seconds ? ` ${seconds}s` : ""}`}
            </div>
            <span className="comparison">
              {prev[i] ? (
                <>
                  {" "}
                  <b className={(i === 3 ? diff <= 0 : diff >= 0) ? "positive" : "negative"}>
                    <Arrow size={15} />
                    {percent(Math.abs(diff))}
                  </b>{" "}
                  vs prev. {period === 1 ? "day" : `${period} days`}
                </>
              ) : (
                "No previous data"
              )}
            </span>
            {current[0] > 0 && <Spark color={color} index={i} points={points.map((p) => p[i])} />}
          </article>
        );
      })}
    </section>
  );
}
export function Analytics({ rows, cost }: { rows: Summary[]; cost: number }) {
  const saves = rows.filter(rescued).length;
  const outbound = rows.reduce((sum, c) => sum + c.sent, 0);
  const returns = rows.filter((c) => c.outcome === "rto").length;
  const costPer = saves ? "₹" + ((outbound * cost) / saves).toFixed(2) : "—";
  const actions = (["reattempt", "address_update", "prepaid", "rto"] as const).map((key) => ({
    name: outcomes[key],
    n: rows.filter((c) => c.outcome === key).length,
  }));
  const reasonsRows = (Object.keys(reasons) as (keyof typeof reasons)[])
    .map((reason) => {
      const subset = rows.filter((r) => r.reason === reason);
      return { reason, n: subset.length, saved: subset.filter(rescued).length };
    })
    .sort((a, b) => b.n - a.n);
  return (
    <div className="analytics">
      <section className="panel breakdown">
        <h2>Confirmed outcomes</h2>
        <p>Shipment changes acknowledged by the TMS</p>
        {actions.map((a, i) => (
          <div className="bar" key={a.name}>
            <div>
              {a.name}
              <b>{fmt(a.n)}</b>
            </div>
            <div className="track">
              <i
                style={{
                  width: percent((a.n / Math.max(1, ...actions.map((a) => a.n))) * 100),
                  background: metrics[i].color,
                }}
              />
            </div>
          </div>
        ))}
      </section>
      <section className="panel economics">
        <h2>Cost per rescue</h2>
        <p>Estimated outbound messaging cost</p>
        <strong>{costPer}</strong>
        <dl>
          <dt>Outbound messages</dt>
          <dd>
            {fmt(outbound)} × ₹{cost.toFixed(2)}
          </dd>
          <dt>Estimated cost</dt>
          <dd>₹{(outbound * cost).toFixed(2)}</dd>
          <dt>Rescued shipments</dt>
          <dd>{fmt(saves)}</dd>
          <dt>Confirmed returns</dt>
          <dd>{fmt(returns)}</dd>
        </dl>
      </section>
      <section className="panel byReason">
        <h2>Performance by failure reason</h2>
        {reasonsRows.map((a) => (
          <div className="reasonRow" key={a.reason}>
            <ReasonLabel reason={a.reason} />
            <span>
              {a.saved} of {a.n} rescued
            </span>
            <b>{a.n ? percent((a.saved / a.n) * 100) : "—"}</b>
          </div>
        ))}
        <p>
          A rescue counts a confirmed re-attempt, address update or payment link. Final delivery success
          requires courier scan data. Cost excludes staff time and hosting.
        </p>
      </section>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { CountItem, Dashboard } from "../api/types";
import { useAuth } from "../auth";
import Icon, { type IconName } from "../components/Icon";
import { Alert, EmptyState, Person, Spinner } from "../components/ui";
import { splitNumber, STATUS_LABEL, titleCase } from "../lib/format";
import { useCountUp } from "../lib/hooks";

const ACTIVE = "status=open&status=in_progress&status=on_hold";

/** Counts a tile's number up from zero while keeping its format ("72.7%", "3.6 h"). */
function CountUp({ value }: { value: string | number }) {
  const parts = splitNumber(value);
  const n = useCountUp(parts?.value ?? 0);
  if (!parts) return <>{value}</>;
  return (
    <>
      <span aria-hidden="true">{parts.prefix}{n.toFixed(parts.decimals)}{parts.suffix}</span>
      <span className="sr-only">{value}</span>
    </>
  );
}

function Tile({
  label,
  value,
  sub,
  icon,
  tone,
  meter,
  to,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: IconName;
  tone?: "critical" | "warning";
  meter?: number | null;
  to?: string;
}) {
  const body = (
    <>
      <div className="tile-top">
        <span className="tile-label">{label}</span>
        <span className="tile-icon"><Icon name={icon} size={16} /></span>
      </div>
      <div className="tile-value"><CountUp value={value} /></div>
      {meter !== undefined && meter !== null && (
        <div className="meter" role="meter" aria-valuenow={meter} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
          <span style={{ width: `${Math.min(100, Math.max(0, meter))}%` }} />
        </div>
      )}
      {sub && <div className="tile-sub">{sub}</div>}
    </>
  );
  const cls = `tile ${tone ? `tile-${tone}` : ""}`;
  return to ? (
    <Link to={to} className={`${cls} tile-link`} aria-label={`${label}: ${value}. View requests`}>{body}</Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Single-series horizontal bars: one hue, values labelled directly, so no legend is needed. */
function BarList({ title, items, labelFor, linkFor }: { title: string; items: CountItem[]; labelFor?: (k: string) => string; linkFor?: (k: string) => string }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((a, b) => a + b.count, 0);
  return (
    <section className="card viz-card">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="muted small">{total} total</span>
      </div>
      <ul className="barlist">
        {items.map((i) => (
          <li key={i.key}>
            <Link className="barlist-row" to={linkFor ? linkFor(i.key) : "/requests"} title={`${labelFor ? labelFor(i.key) : i.key}: ${i.count} — view requests`}>
              <span className="barlist-label">{labelFor ? labelFor(i.key) : i.key}</span>
              <span className="barlist-track">
                <span className="barlist-bar" style={{ width: `${(i.count / max) * 100}%` }} />
              </span>
              <span className="barlist-value">{i.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Column chart for the 14-day intake trend, with a hover/focus tooltip per column. */
function Trend({ items }: { items: CountItem[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((a, b) => a + b.count, 0);
  const top = Math.max(...items.map((i) => i.count));
  return (
    <section className="card viz-card">
      <div className="card-head">
        <h3>New requests · last 14 days</h3>
        <span className="muted small">{total} total · peak {top}/day</span>
      </div>
      <div className="columns" role="img" aria-label={`New requests per day, ${total} in the last 14 days`}>
        <div className="columns-grid" aria-hidden="true"><span /><span /><span /></div>
        {items.map((i) => {
          const d = new Date(i.key + "T00:00:00");
          const label = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
          return (
            <div key={i.key} className="col" tabIndex={0}>
              <div className="col-tip" role="tooltip">
                <strong>{i.count}</strong> new · {label}
              </div>
              <div className="col-bar-wrap">
                <div className="col-bar" style={{ height: `${(i.count / max) * 100}%` }} />
              </div>
              <div className="col-label">{d.getDate()}</div>
            </div>
          );
        })}
      </div>
      <table className="sr-only">
        <caption>New requests per day</caption>
        <tbody>
          {items.map((i) => (
            <tr key={i.key}>
              <th>{i.key}</th>
              <td>{i.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const hrs = (v: number | null) => (v === null ? "—" : v < 1 ? `${Math.round(v * 60)} min` : `${v.toFixed(1)} h`);

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Dashboard>("/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load dashboard"));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner rows={6} />;

  const firstName = user?.full_name.split(" ")[0] ?? "";

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">{greeting()}, {firstName}</div>
          <h1>Dashboard</h1>
          <p className="muted">
            Showing <span className="chip">{data.scope}</span>
          </p>
        </div>
        <Link className="btn btn-primary" to="/requests/new"><Icon name="plus" size={16} /> New request</Link>
      </div>

      <div className="tiles">
        <Tile label="Open backlog" icon="activity" value={data.open_backlog} to={`/requests?${ACTIVE}`} sub={`${data.unassigned} unassigned`} />
        <Tile label="SLA breached" icon="alert" value={data.breached_open} to="/requests?breached=true" tone={data.breached_open ? "critical" : undefined} sub="open, past resolution deadline" />
        <Tile label="At risk" icon="flag" value={data.at_risk_open} tone={data.at_risk_open ? "warning" : undefined} sub="< 25% of SLA window left" />
        <Tile
          label="SLA compliance · 30d"
          icon="check"
          value={data.sla_compliance_pct === null ? "—" : `${data.sla_compliance_pct}%`}
          meter={data.sla_compliance_pct}
          sub={`${data.resolved_last_30d} resolved`}
        />
        <Tile label="Avg first response" icon="zap" value={hrs(data.avg_first_response_hours)} sub="last 30 days" />
        <Tile label="Avg resolution" icon="timer" value={hrs(data.avg_resolution_hours)} sub="last 30 days" />
      </div>

      {data.total === 0 ? (
        <div className="card">
          <EmptyState title="No requests yet">
            <Link to="/requests/new">Raise the first one →</Link>
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="grid-3">
            <BarList title="By status" items={data.by_status} labelFor={(k) => STATUS_LABEL[k as keyof typeof STATUS_LABEL]} linkFor={(k) => `/requests?status=${k}`} />
            <BarList title="By category" items={data.by_category} labelFor={titleCase} linkFor={(k) => `/requests?category=${k}`} />
            <BarList title="By priority" items={data.by_priority} labelFor={titleCase} linkFor={(k) => `/requests?priority=${k}`} />
          </div>
          <Trend items={data.created_per_day} />
        </>
      )}

      {data.agent_load.length > 0 && user?.role !== "employee" && (
        <section className="card table-card">
          <div className="card-head pad">
            <h3>Team workload</h3>
            <span className="muted small">active requests per person</span>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Team member</th>
                <th className="num">Open assigned</th>
                <th className="num">Breached</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.agent_load.map((a) => (
                <tr key={a.agent_id}>
                  <td><Person user={{ id: a.agent_id, full_name: a.agent_name, email: "", role: "agent", department: null }} /></td>
                  <td className="num">{a.open_assigned}</td>
                  <td className="num">
                    {a.breached > 0 ? <span className="sla sla-critical"><span aria-hidden="true">■</span> {a.breached}</span> : <span className="muted">0</span>}
                  </td>
                  <td className="num">
                    <Link className="link-arrow" to={`/requests?assignee_id=${a.agent_id}&status=open&status=in_progress&status=on_hold`}>
                      View queue <Icon name="chevron" size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

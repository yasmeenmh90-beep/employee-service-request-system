import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { CountItem, Dashboard } from "../api/types";
import { useAuth } from "../auth";
import { Alert, Spinner } from "../components/ui";
import { STATUS_LABEL, titleCase } from "../lib/format";

function Tile({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: "critical" | "warning" }) {
  return (
    <div className={`tile ${tone ? `tile-${tone}` : ""}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

/** Single-series horizontal bars: one hue, values labelled directly, so no legend is needed. */
function BarList({ title, items, labelFor }: { title: string; items: CountItem[]; labelFor?: (k: string) => string }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <section className="card viz-card">
      <h3>{title}</h3>
      <ul className="barlist">
        {items.map((i) => (
          <li key={i.key} className="barlist-row" title={`${labelFor ? labelFor(i.key) : i.key}: ${i.count}`}>
            <span className="barlist-label">{labelFor ? labelFor(i.key) : i.key}</span>
            <span className="barlist-track">
              <span className="barlist-bar" style={{ width: `${(i.count / max) * 100}%` }} />
            </span>
            <span className="barlist-value">{i.count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Column chart for the 14-day intake trend, with a hover tooltip per column. */
function Trend({ items }: { items: CountItem[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((a, b) => a + b.count, 0);
  return (
    <section className="card viz-card">
      <h3>
        New requests · last 14 days <span className="muted small">({total} total)</span>
      </h3>
      <div className="columns" role="img" aria-label={`New requests per day, ${total} in the last 14 days`}>
        {items.map((i) => {
          const d = new Date(i.key + "T00:00:00");
          const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
          return (
            <div key={i.key} className="col" tabIndex={0}>
              <div className="col-tip" role="tooltip">
                <strong>{i.count}</strong> on {label}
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
  if (!data) return <Spinner />;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">Scope: {data.scope}</p>
        </div>
        <Link className="btn btn-primary" to="/requests/new">+ New request</Link>
      </div>

      <div className="tiles">
        <Tile label="Open backlog" value={data.open_backlog} sub={`${data.unassigned} unassigned`} />
        <Tile label="SLA breached (open)" value={data.breached_open} tone={data.breached_open ? "critical" : undefined} sub="past resolution deadline" />
        <Tile label="At risk" value={data.at_risk_open} tone={data.at_risk_open ? "warning" : undefined} sub="< 25% of SLA window left" />
        <Tile label="SLA compliance · 30d" value={data.sla_compliance_pct === null ? "—" : `${data.sla_compliance_pct}%`} sub={`${data.resolved_last_30d} resolved`} />
        <Tile label="Avg first response · 30d" value={hrs(data.avg_first_response_hours)} />
        <Tile label="Avg resolution · 30d" value={hrs(data.avg_resolution_hours)} />
      </div>

      {data.total === 0 ? (
        <div className="card empty">
          No requests yet. <Link to="/requests/new">Raise the first one →</Link>
        </div>
      ) : (
        <>
          <div className="grid-3">
            <BarList title="By status" items={data.by_status} labelFor={(k) => STATUS_LABEL[k as keyof typeof STATUS_LABEL]} />
            <BarList title="By category" items={data.by_category} labelFor={titleCase} />
            <BarList title="By priority" items={data.by_priority} labelFor={titleCase} />
          </div>
          <Trend items={data.created_per_day} />
        </>
      )}

      {data.agent_load.length > 0 && user?.role !== "employee" && (
        <section className="card">
          <h3>Team workload</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Agent</th>
                <th className="num">Open assigned</th>
                <th className="num">Breached</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.agent_load.map((a) => (
                <tr key={a.agent_id}>
                  <td>{a.agent_name}</td>
                  <td className="num">{a.open_assigned}</td>
                  <td className="num">
                    {a.breached > 0 ? <span className="sla sla-critical"><span aria-hidden="true">■</span> {a.breached}</span> : 0}
                  </td>
                  <td className="num">
                    <Link to={`/requests?assignee_id=${a.agent_id}&status=open&status=in_progress&status=on_hold`}>View queue</Link>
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

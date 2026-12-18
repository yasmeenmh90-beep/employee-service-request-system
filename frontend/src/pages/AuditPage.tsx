import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Activity, Page } from "../api/types";
import { Alert, EmptyState, Pagination, Person, Spinner, TimeAgo } from "../components/ui";
import { formatDateTime } from "../lib/format";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

function show(v: Json): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  const t = String(v);
  return t.length > 60 ? t.slice(0, 57) + "…" : t;
}

/** Renders audit details as readable "key: value" / "key: from → to" chips instead of raw JSON. */
function Details({ details }: { details: Record<string, unknown> }) {
  const d = details as Record<string, Json>;
  const chips: { k: string; v: string }[] = [];
  if ("from" in d || "to" in d) {
    const name = typeof d.to_name === "string" ? ` (${d.to_name})` : "";
    chips.push({ k: "change", v: `${show(d.from)} → ${show(d.to)}${name}` });
  }
  for (const [k, v] of Object.entries(d)) {
    if (["from", "to", "to_name", "seed"].includes(k) || v === null || v === undefined) continue;
    if (k === "changes" && v && typeof v === "object" && !Array.isArray(v)) {
      for (const [ck, cv] of Object.entries(v as Record<string, Json>)) {
        const c = cv as { from?: Json; to?: Json } | string;
        chips.push({ k: ck, v: typeof c === "object" && c ? `${"from" in c ? show(c.from ?? null) + " → " : ""}${show(c.to ?? null)}` : show(c as Json) });
      }
      continue;
    }
    chips.push({ k, v: show(v) });
  }
  if (!chips.length) return <span className="muted small">—</span>;
  return (
    <div className="kv-chips">
      {chips.map((c, i) => (
        <span key={i} className="kv"><span className="kv-k">{c.k}</span>{c.v}</span>
      ))}
    </div>
  );
}

const ACTIONS = ["", "auth.", "auth.login_failed", "request.", "request.status_changed", "request.assigned", "comment.", "user.", "sla."];

export default function AuditPage() {
  const [data, setData] = useState<Page<Activity> | null>(null);
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Page<Activity>>("/audit-logs", { query: { action, page, page_size: 50 } })
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load audit log"));
  }, [action, page]);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Audit log</h1>
          <p className="muted">Append-only record of sign-ins, request changes, user and SLA administration.{data ? ` ${data.total} entries.` : ""}</p>
        </div>
        <select aria-label="Filter by action" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          {ACTIONS.map((a) => <option key={a} value={a}>{a === "" ? "All actions" : a.endsWith(".") ? `${a}*` : a}</option>)}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data ? <Spinner rows={8} /> : data.items.length === 0 ? (
        <div className="card"><EmptyState icon="shield" title="No audit entries for this filter" /></div>
      ) : (
        <div className="card table-card">
          <table className="table">
            <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td className="small nowrap">{formatDateTime(a.created_at)}<div className="muted"><TimeAgo iso={a.created_at} /></div></td>
                  <td>{a.actor ? <Person user={a.actor} /> : <span className="muted small">anonymous</span>}</td>
                  <td className="mono small"><span className={`action-tag action-${a.action.split(".")[0]}`}>{a.action}</span></td>
                  <td className="small">
                    {a.request_id ? <Link to={`/requests/${a.request_id}`}>SR-{String(a.request_id).padStart(6, "0")}</Link> : `${a.entity_type}${a.entity_id ? ` #${a.entity_id}` : ""}`}
                  </td>
                  <td><Details details={a.details} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={page} pageSize={50} total={data.total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

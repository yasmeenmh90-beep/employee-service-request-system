import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Activity, Page } from "../api/types";
import { Alert, Pagination, Spinner } from "../components/ui";
import { formatDateTime } from "../lib/format";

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
          <p className="muted">Append-only record of sign-ins, request changes, user and SLA administration.</p>
        </div>
        <select aria-label="Filter by action" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          {ACTIONS.map((a) => <option key={a} value={a}>{a === "" ? "All actions" : a.endsWith(".") ? `${a}*` : a}</option>)}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data ? <Spinner /> : (
        <div className="card table-card">
          <table className="table">
            <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td className="small nowrap">{formatDateTime(a.created_at)}</td>
                  <td>{a.actor?.full_name ?? <span className="muted">anonymous</span>}</td>
                  <td className="mono small">{a.action}</td>
                  <td className="small">
                    {a.request_id ? <Link to={`/requests/${a.request_id}`}>SR-{String(a.request_id).padStart(6, "0")}</Link> : `${a.entity_type}${a.entity_id ? ` #${a.entity_id}` : ""}`}
                  </td>
                  <td><code className="details">{JSON.stringify(a.details)}</code></td>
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

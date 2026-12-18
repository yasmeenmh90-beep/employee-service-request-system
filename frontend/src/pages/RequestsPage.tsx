import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, STATUSES, type Page, type ServiceRequest } from "../api/types";
import { useAuth } from "../auth";
import { Alert, Pagination, PriorityBadge, SlaBadge, Spinner, StatusBadge } from "../components/ui";
import { formatDateTime, STATUS_LABEL, titleCase } from "../lib/format";

const PAGE_SIZE = 15;

export default function RequestsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<Page<ServiceRequest> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(params.get("q") ?? "");

  const page = Number(params.get("page") ?? 1);
  const statuses = params.getAll("status");
  const key = params.toString();

  useEffect(() => {
    setError(null);
    api<Page<ServiceRequest>>("/requests", {
      query: {
        status: statuses,
        category: params.get("category"),
        priority: params.get("priority"),
        assignee_id: params.get("assignee_id"),
        q: params.get("q"),
        mine: params.get("mine") === "true",
        unassigned: params.get("unassigned") === "true",
        breached: params.get("breached") === "true",
        sort: params.get("sort") ?? "-created_at",
        page,
        page_size: PAGE_SIZE,
      },
    })
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load requests"));
  }, [key]);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  }

  const isStaff = user?.role !== "employee";

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Service requests</h1>
        <Link className="btn btn-primary" to="/requests/new">+ New request</Link>
      </div>

      <div className="card filters" role="search">
        <form onSubmit={(e) => { e.preventDefault(); update({ q: search.trim() || null }); }} className="filter-search">
          <input placeholder="Search title, description or SR-000123" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
          <button className="btn">Search</button>
        </form>
        <select aria-label="Status" value={statuses.length === 1 ? statuses[0] : ""} onChange={(e) => update({ status: e.target.value || null })}>
          <option value="">{statuses.length > 1 ? "Active (multiple)" : "All statuses"}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select aria-label="Category" value={params.get("category") ?? ""} onChange={(e) => update({ category: e.target.value || null })}>
          <option value="">All categories</option>
          {DEPARTMENTS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}
        </select>
        <select aria-label="Priority" value={params.get("priority") ?? ""} onChange={(e) => update({ priority: e.target.value || null })}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
        </select>
        <select aria-label="Sort" value={params.get("sort") ?? "-created_at"} onChange={(e) => update({ sort: e.target.value })}>
          <option value="-created_at">Newest first</option>
          <option value="created_at">Oldest first</option>
          <option value="resolution_due_at">Due soonest</option>
          <option value="-priority">Highest priority</option>
          <option value="-updated_at">Recently updated</option>
        </select>
        <div className="toggles">
          {isStaff && (
            <label><input type="checkbox" checked={params.get("mine") === "true"} onChange={(e) => update({ mine: e.target.checked ? "true" : null })} /> Raised by me</label>
          )}
          {isStaff && (
            <label><input type="checkbox" checked={params.get("unassigned") === "true"} onChange={(e) => update({ unassigned: e.target.checked ? "true" : null })} /> Unassigned</label>
          )}
          <label><input type="checkbox" checked={params.get("breached") === "true"} onChange={(e) => update({ breached: e.target.checked ? "true" : null })} /> SLA breached</label>
          {key && <button className="btn btn-ghost btn-sm" onClick={() => { setSearch(""); setParams(new URLSearchParams()); }}>Clear filters</button>}
        </div>
      </div>

      {error && <Alert>{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && (
        <div className="card table-card">
          {data.items.length === 0 ? (
            <div className="empty">No requests match these filters.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>SLA</th>
                  <th>Assignee</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="mono"><Link to={`/requests/${r.id}`}>{r.reference}</Link></td>
                    <td>
                      <Link to={`/requests/${r.id}`}>{r.title}</Link>
                      <div className="muted small">{r.requester.full_name}</div>
                    </td>
                    <td>{titleCase(r.category)}</td>
                    <td><PriorityBadge priority={r.priority} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td><SlaBadge req={r} /></td>
                    <td>{r.assignee?.full_name ?? <span className="muted">Unassigned</span>}</td>
                    <td className="small">{formatDateTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={(p) => update({ page: String(p) })} />
        </div>
      )}
    </div>
  );
}

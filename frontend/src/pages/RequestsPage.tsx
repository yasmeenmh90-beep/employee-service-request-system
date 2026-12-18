import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, STATUSES, type Page, type ServiceRequest } from "../api/types";
import { useAuth } from "../auth";
import Board from "../components/Board";
import Icon from "../components/Icon";
import { Alert, CategoryBadge, EmptyState, Pagination, Person, PriorityBadge, SlaBadge, Spinner, StatusBadge } from "../components/ui";
import { formatDateTime, STATUS_LABEL, titleCase } from "../lib/format";

const PAGE_SIZE = 15;
const BOARD_SIZE = 100;

export default function RequestsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<Page<ServiceRequest> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(params.get("q") ?? "");

  const board = params.get("view") === "board";
  const page = board ? 1 : Number(params.get("page") ?? 1);
  const statuses = board ? [] : params.getAll("status");
  const key = params.toString();
  const [reloads, setReloads] = useState(0);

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
        // The board shows everything that matches (the API caps a page at 100).
        page_size: board ? BOARD_SIZE : PAGE_SIZE,
      },
    })
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load requests"));
  }, [key, reloads]);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in changes)) next.delete("page");
    if ("view" in changes) setData(null); // a different view needs a different page size
    setParams(next);
  }

  const isStaff = user?.role !== "employee";

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Service requests</h1>
          <p className="muted">{data ? `${data.total} request${data.total === 1 ? "" : "s"} match your view` : "Loading your queue…"}</p>
        </div>
        <div className="actions">
          <div className="view-toggle" role="group" aria-label="View">
            <button type="button" className={board ? "" : "selected"} aria-pressed={!board} onClick={() => update({ view: null })}>
              <Icon name="inbox" size={15} /> Table
            </button>
            <button type="button" className={board ? "selected" : ""} aria-pressed={board} onClick={() => update({ view: "board" })}>
              <Icon name="dashboard" size={15} /> Board
            </button>
          </div>
          <Link className="btn btn-primary" to="/requests/new"><Icon name="plus" size={16} /> New request</Link>
        </div>
      </div>

      <div className="card filters" role="search">
        <form onSubmit={(e) => { e.preventDefault(); update({ q: search.trim() || null }); }} className="filter-search">
          <span className="input-icon">
            <Icon name="search" size={16} />
            <input placeholder="Search title, description or SR-000123" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
          </span>
          <button className="btn">Search</button>
        </form>
        {!board && (
          <select aria-label="Status" value={statuses.length === 1 ? statuses[0] : ""} onChange={(e) => update({ status: e.target.value || null })}>
            <option value="">{statuses.length > 1 ? "Active (multiple)" : "All statuses"}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        )}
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
          {[...params.keys()].some((k) => k !== "view") && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setSearch(""); setParams(board ? new URLSearchParams({ view: "board" }) : new URLSearchParams()); }}>Clear filters</button>
          )}
        </div>
      </div>

      {error && <Alert>{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && board && (
        <>
          {data.total > data.items.length && (
            <Alert kind="info">Showing the first {data.items.length} of {data.total} matching requests. Narrow the filters to see the rest on the board.</Alert>
          )}
          <Board items={data.items} onChanged={() => setReloads((n) => n + 1)} />
        </>
      )}
      {data && !board && (
        <div className="card table-card">
          {data.items.length === 0 ? (
            <EmptyState icon="search" title="No requests match these filters">Try clearing a filter or searching for something else.</EmptyState>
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
                  <tr key={r.id} className="row-link" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) navigate(`/requests/${r.id}`); }}>
                    <td className="mono ref"><Link to={`/requests/${r.id}`}>{r.reference}</Link></td>
                    <td className="title-cell">
                      <Link to={`/requests/${r.id}`} className="row-title">{r.title}</Link>
                      <div className="muted small">by {r.requester.full_name}</div>
                    </td>
                    <td><CategoryBadge category={r.category} /></td>
                    <td><PriorityBadge priority={r.priority} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td><SlaBadge req={r} /></td>
                    <td><Person user={r.assignee} /></td>
                    <td className="small muted nowrap">{formatDateTime(r.created_at)}</td>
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

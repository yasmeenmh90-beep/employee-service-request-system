import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, STATUSES, type Page, type ServiceRequest } from "../api/types";
import { useAuth } from "../auth";
import Board from "../components/Board";
import Icon from "../components/Icon";
import RequestDrawer from "../components/RequestDrawer";
import { useToast } from "../components/toast";
import { Alert, CategoryBadge, EmptyState, Pagination, Person, PriorityBadge, SlaBadge, Spinner, StatusBadge, TimeAgo } from "../components/ui";
import { STATUS_LABEL, titleCase, toCsv } from "../lib/format";
import { usePolling } from "../lib/hooks";
import {
  buildRequestQuery,
  csvRow,
  CSV_HEADER,
  DEFAULT_SORT,
  fetchKey,
  filterChips,
  filterQuery,
  loadViews,
  pageSignature,
  SORT_LABEL,
  storeViews,
  withoutChip,
  type SavedView,
} from "../lib/requestQuery";

const PAGE_SIZE = 15;
const BOARD_SIZE = 100;
const EXPORT_LIMIT = 2000;
const POLL_MS = 30_000;

export default function RequestsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<Page<ServiceRequest> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [stale, setStale] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [views, setViews] = useState<SavedView[]>(() => (user ? loadViews(user.id) : []));
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState("");

  const board = params.get("view") === "board";
  const page = board ? 1 : Number(params.get("page") ?? 1);
  const pageSize = board ? BOARD_SIZE : PAGE_SIZE;
  const statuses = board ? [] : params.getAll("status");
  const key = fetchKey(params);
  const previewId = Number(params.get("preview")) || null;
  const [reloads, setReloads] = useState(0);
  const signature = useRef("");

  useEffect(() => {
    setError(null);
    setStale(false);
    // The board shows everything that matches (the API caps a page at 100).
    api<Page<ServiceRequest>>("/requests", { query: buildRequestQuery(params, board, page, pageSize) })
      .then((d) => {
        signature.current = pageSignature(d.items, d.total);
        setData(d);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load requests"));
  }, [key, reloads]);

  // Quietly re-check the same page every 30s; offer a refresh instead of moving rows under the cursor.
  usePolling(
    () => {
      if (!data || stale) return;
      api<Page<ServiceRequest>>("/requests", { query: buildRequestQuery(params, board, page, pageSize) })
        .then((d) => {
          if (pageSignature(d.items, d.total) !== signature.current) setStale(true);
        })
        .catch(() => {});
    },
    POLL_MS,
    !!data && !stale,
  );

  useEffect(() => setSearch(params.get("q") ?? ""), [params.get("q")]);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in changes) && !("preview" in changes)) next.delete("page");
    if ("view" in changes) setData(null); // a different view needs a different page size
    setParams(next, "preview" in changes ? { replace: true } : undefined);
  }

  function applyQuery(query: string) {
    const next = new URLSearchParams(query);
    if (board) next.set("view", "board");
    setParams(next);
  }

  const reload = () => setReloads((n) => n + 1);
  const chips = filterChips(params, board);
  const currentQuery = filterQuery(params);
  const activeView = views.find((v) => v.query === currentQuery);

  function saveView(e: FormEvent) {
    e.preventDefault();
    const name = viewName.trim();
    if (!name || !user) return;
    const next = [...views.filter((v) => v.name.toLowerCase() !== name.toLowerCase()), { name, query: currentQuery }];
    setViews(next);
    storeViews(user.id, next);
    setNaming(false);
    setViewName("");
    toast(`Saved view “${name}”`);
  }

  function deleteView(view: SavedView) {
    if (!user) return;
    const next = views.filter((v) => v !== view);
    setViews(next);
    storeViews(user.id, next);
    toast(`Deleted view “${view.name}”`, "info");
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const rows: ServiceRequest[] = [];
      for (let p = 1; rows.length < EXPORT_LIMIT; p++) {
        const d = await api<Page<ServiceRequest>>("/requests", { query: buildRequestQuery(params, false, p, 100) });
        rows.push(...d.items);
        if (d.items.length === 0 || rows.length >= d.total) break;
      }
      const csv = toCsv([CSV_HEADER, ...rows.slice(0, EXPORT_LIMIT).map(csvRow)]);
      const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `service-requests-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Exported ${rows.length} request${rows.length === 1 ? "" : "s"} to CSV`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Export failed", "error");
    } finally {
      setExporting(false);
    }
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
          <button type="button" className="btn" onClick={exportCsv} disabled={exporting || !data || data.total === 0}>
            <Icon name="download" size={16} /> {exporting ? "Exporting…" : "Export CSV"}
          </button>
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
        <select aria-label="Sort" value={params.get("sort") ?? DEFAULT_SORT} onChange={(e) => update({ sort: e.target.value === DEFAULT_SORT ? null : e.target.value })}>
          {Object.entries(SORT_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <div className="toggles">
          {isStaff && (
            <label><input type="checkbox" checked={params.get("mine") === "true"} onChange={(e) => update({ mine: e.target.checked ? "true" : null })} /> Raised by me</label>
          )}
          {isStaff && (
            <label><input type="checkbox" checked={params.get("unassigned") === "true"} onChange={(e) => update({ unassigned: e.target.checked ? "true" : null })} /> Unassigned</label>
          )}
          <label><input type="checkbox" checked={params.get("breached") === "true"} onChange={(e) => update({ breached: e.target.checked ? "true" : null })} /> SLA breached</label>
          {chips.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setSearch(""); setParams(board ? new URLSearchParams({ view: "board" }) : new URLSearchParams()); }}>Clear filters</button>
          )}
        </div>
      </div>

      <div className="chip-row">
        {views.length > 0 && (
          <div className="views" role="group" aria-label="Saved views">
            <Icon name="bookmark" size={15} />
            {views.map((v) => (
              <span key={v.name} className={`view-pill${v === activeView ? " active" : ""}`}>
                <button type="button" onClick={() => applyQuery(v.query)} aria-pressed={v === activeView}>{v.name}</button>
                <button type="button" className="view-del" aria-label={`Delete saved view ${v.name}`} onClick={() => deleteView(v)}><Icon name="x" size={12} /></button>
              </span>
            ))}
          </div>
        )}
        {chips.length > 0 && (
          <ul className="chips" aria-label="Active filters">
            {chips.map((c) => (
              <li key={`${c.key}=${c.value}`} className="chip">
                {c.label}
                <button type="button" aria-label={`Remove filter ${c.label}`} onClick={() => { if (c.key === "q") setSearch(""); setParams(withoutChip(params, c)); }}>
                  <Icon name="x" size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {chips.length > 0 && !activeView && (naming ? (
          <form className="save-view" onSubmit={saveView}>
            <input autoFocus aria-label="View name" placeholder="Name this view" maxLength={40} value={viewName} onChange={(e) => setViewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setNaming(false); }} />
            <button className="btn btn-sm btn-primary" disabled={!viewName.trim()}>Save</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setNaming(false)}>Cancel</button>
          </form>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setNaming(true)}><Icon name="bookmark" size={14} /> Save view</button>
        ))}
      </div>

      {stale && (
        <div className="refresh-banner" role="status">
          <Icon name="activity" size={16} />
          <span>New activity on these requests.</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={reload}><Icon name="refresh" size={14} /> Refresh</button>
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && board && (
        <>
          {data.total > data.items.length && (
            <Alert kind="info">Showing the first {data.items.length} of {data.total} matching requests. Narrow the filters to see the rest on the board.</Alert>
          )}
          <Board items={data.items} onChanged={reload} onOpen={(id) => update({ preview: String(id) })} />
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
                  <tr key={r.id} className={`row-link${r.id === previewId ? " row-active" : ""}`} onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) update({ preview: String(r.id) }); }}>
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
                    <td className="small muted nowrap"><TimeAgo iso={r.created_at} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={(p) => update({ page: String(p) })} />
        </div>
      )}
      {previewId && <RequestDrawer key={previewId} id={previewId} onClose={() => update({ preview: null })} onChanged={reload} />}
    </div>
  );
}

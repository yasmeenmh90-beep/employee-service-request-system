import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, type Activity, type Department, type Priority, type ServiceRequestDetail, type Status, type UserSummary } from "../api/types";
import { useAuth } from "../auth";
import Icon from "../components/Icon";
import { ProgressStepper, SlaRing } from "../components/requestViz";
import { useToast } from "../components/toast";
import { Alert, Avatar, CategoryBadge, Person, PriorityBadge, SlaBadge, Spinner, StatusBadge, TimeAgo } from "../components/ui";
import { formatDateTime, STATUS_LABEL, TRANSITION_LABEL, titleCase } from "../lib/format";
import { usePolling } from "../lib/hooks";

const NOTE_REQUIRED: Status[] = ["on_hold", "cancelled"];

function describe(a: Activity): string {
  const d = a.details as Record<string, any>;
  switch (a.action) {
    case "request.created":
      return `created the request (${titleCase(String(d.priority ?? ""))} priority)`;
    case "request.status_changed":
      return `changed status ${STATUS_LABEL[d.from as Status]} → ${STATUS_LABEL[d.to as Status]}`;
    case "request.assigned":
      return d.to ? `assigned to ${d.to_name}` : "removed the assignee";
    case "request.updated":
      return `updated ${Object.keys(d.changes ?? {}).filter((k) => k !== "resolution_due_at").join(", ")}`;
    case "comment.added":
      return d.internal ? "added an internal note" : "commented";
    default:
      return a.action;
  }
}

export default function RequestDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const [req, setReq] = useState<ServiceRequestDetail | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [staff, setStaff] = useState<UserSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const [pending, setPending] = useState<Status | null>(null);
  const [note, setNote] = useState("");
  const [comment, setComment] = useState("");
  const [internal, setInternal] = useState(false);
  const [stale, setStale] = useState(false);

  const load = useCallback(async () => {
    try {
      const [r, a] = await Promise.all([
        api<ServiceRequestDetail>(`/requests/${id}`),
        api<Activity[]>(`/requests/${id}/activity`),
      ]);
      setReq(r);
      setActivity(a);
      setError(null);
      setStale(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load request");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Someone else may be working the same request: check every 30s and offer a refresh
  // rather than replacing the page while a note or comment is being typed.
  usePolling(
    () => {
      if (!req) return;
      api<ServiceRequestDetail>(`/requests/${id}`)
        .then((r) => {
          if (r.version !== req.version || r.comments.length !== req.comments.length) setStale(true);
        })
        .catch(() => {});
    },
    30_000,
    !!req && !stale,
  );

  // A message handed over by the previous page (e.g. "SR-000027 created").
  const handoff = (location.state as { flash?: string } | null)?.flash;
  useEffect(() => {
    if (handoff) toast(handoff);
  }, [handoff, toast]);

  const canWork = !!req && req.allowed_transitions.some((s) => s === "on_hold" || s === "resolved") && user?.role !== "employee";
  const canManageAssign = canWork && (user?.role === "manager" || user?.role === "admin");

  useEffect(() => {
    if (req && canManageAssign) {
      api<UserSummary[]>("/users/assignable", { query: { category: req.category } }).then(setStaff).catch(() => setStaff([]));
    }
  }, [req?.category, canManageAssign]);

  /** Runs a mutation; on a version conflict (409) reloads the latest state and explains why. */
  async function mutate(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      toast(success);
      await load();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "conflict") {
        await load();
        setError(`${e.message} The latest version has been loaded.`);
      } else setError(e instanceof ApiError ? e.message : "Action failed");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (error && !req) return <Alert>{error}</Alert>;
  if (!req) return <Spinner />;

  function transition(s: Status) {
    if (NOTE_REQUIRED.includes(s) || s === "resolved") {
      setPending(s);
      setNote("");
      return;
    }
    mutate(() => api(`/requests/${req!.id}/status`, { method: "POST", body: { version: req!.version, status: s } }), `Status changed to ${STATUS_LABEL[s]}`);
  }

  async function confirmTransition(e: FormEvent) {
    e.preventDefault();
    if (!pending) return;
    const ok = await mutate(
      () => api(`/requests/${req!.id}/status`, { method: "POST", body: { version: req!.version, status: pending, note: note.trim() || undefined } }),
      `Status changed to ${STATUS_LABEL[pending]}`,
    );
    if (ok) setPending(null);
  }

  async function postComment(e: FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    const ok = await mutate(() => api(`/requests/${req!.id}/comments`, { method: "POST", body: { body: comment, is_internal: internal } }), internal ? "Internal note added" : "Comment posted");
    if (ok) {
      setComment("");
      setInternal(false);
    }
  }

  const assign = (assignee_id: number | null) =>
    mutate(() => api(`/requests/${req.id}/assign`, { method: "POST", body: { version: req.version, assignee_id } }), assignee_id ? "Assignee updated" : "Assignee removed");

  const patch = (body: { priority?: Priority; category?: Department }) =>
    mutate(() => api(`/requests/${req.id}`, { method: "PATCH", body: { version: req.version, ...body } }), "Request updated");

  const terminal = req.status === "closed" || req.status === "cancelled";
  const isAgent = user?.role === "agent";

  return (
    <div className="stack">
      <div className="crumbs">
        <Link to="/requests"><Icon name="back" size={15} /> All requests</Link>
        <span className="muted">/</span>
        <span className="muted">{req.reference}</span>
      </div>
      {stale && (
        <div className="refresh-banner" role="status">
          <Icon name="activity" size={16} />
          <span>This request was updated by someone else.</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={load}><Icon name="refresh" size={14} /> Refresh</button>
        </div>
      )}
      <div className="card detail-head">
        <div className="detail-title">
          <div className="mono muted small">{req.reference}</div>
          <h1>{req.title}</h1>
          <div className="row gap">
            <StatusBadge status={req.status} />
            <PriorityBadge priority={req.priority} />
            <CategoryBadge category={req.category} />
            <SlaBadge req={req} />
          </div>
          <div className="muted small">
            Raised by <strong className="ink">{req.requester.full_name}</strong> · {formatDateTime(req.created_at)}
          </div>
        </div>
        <div className="actions">
          {req.allowed_transitions.map((s) => (
            <button key={s} className={`btn ${s === "cancelled" ? "btn-danger" : s === "resolved" || s === "closed" ? "btn-primary" : ""}`} disabled={busy} onClick={() => transition(s)}>
              {req.status === "resolved" && s === "in_progress" ? "Reopen" : TRANSITION_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="detail-progress">
          <ProgressStepper req={req} activity={activity} />
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      {pending && (
        <form className="card note-form" onSubmit={confirmTransition}>
          <strong>{TRANSITION_LABEL[pending]}</strong>
          <textarea
            rows={3}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={pending === "resolved" ? "Resolution summary for the requester (optional)" : "Reason (required) — visible to the requester"}
          />
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>Back</button>
            <button className="btn btn-primary" disabled={busy || (NOTE_REQUIRED.includes(pending) && !note.trim())}>Confirm</button>
          </div>
        </form>
      )}

      <div className="detail-grid">
        <div className="stack">
          <section className="card">
            <h3>Description</h3>
            <p className="pre prose">{req.description}</p>
          </section>

          <section className="card">
            <div className="card-head">
              <h3>Conversation</h3>
              <span className="muted small">{req.comments.length} message{req.comments.length === 1 ? "" : "s"}</span>
            </div>
            {req.comments.length === 0 && <p className="muted">No comments yet.</p>}
            <ul className="comments">
              {req.comments.map((c) => (
                <li key={c.id} className={`comment ${c.is_internal ? "internal" : ""}`}>
                  <Avatar user={c.author} />
                  <div className="comment-body">
                    <div className="comment-head">
                      <strong>{c.author.full_name}</strong>
                      <span className="muted small">{titleCase(c.author.role)} · <TimeAgo iso={c.created_at} /></span>
                      {c.is_internal && <span className="badge badge-internal"><Icon name="lock" size={12} /> Internal note</span>}
                    </div>
                    <div className="pre">{c.body}</div>
                  </div>
                </li>
              ))}
            </ul>
            {!terminal ? (
              <form onSubmit={postComment} className="comment-form">
                <textarea rows={3} value={comment} maxLength={5000} onChange={(e) => setComment(e.target.value)} placeholder="Write a reply…" aria-label="Comment" />
                <div className="form-actions">
                  {canWork && (
                    <label className="small"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (staff only)</label>
                  )}
                  <button className="btn btn-primary" disabled={busy || !comment.trim()}>{internal ? "Add note" : "Post reply"}</button>
                </div>
              </form>
            ) : (
              <p className="muted small">This request is {STATUS_LABEL[req.status].toLowerCase()}; the conversation is closed.</p>
            )}
          </section>
        </div>

        <aside className="stack">
          <section className="card">
            <h3>Details</h3>
            <dl className="dl">
              <dt>Requester</dt><dd><Person user={req.requester} /></dd>
              <dt>Assignee</dt>
              <dd>
                {canManageAssign && !terminal ? (
                  <select aria-label="Assignee" value={req.assignee?.id ?? ""} disabled={busy} onChange={(e) => assign(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Unassigned</option>
                    {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                  </select>
                ) : (
                  <>
                    <Person user={req.assignee} />
                    {isAgent && canWork && !terminal && req.assignee?.id !== user?.id && (
                      <button className="btn btn-sm btn-link" disabled={busy} onClick={() => assign(user!.id)}>Assign to me</button>
                    )}
                    {isAgent && !terminal && req.assignee?.id === user?.id && (
                      <button className="btn btn-sm btn-link" disabled={busy} onClick={() => assign(null)}>Release</button>
                    )}
                  </>
                )}
              </dd>
              <dt>Priority</dt>
              <dd>
                {canWork && !terminal ? (
                  <select aria-label="Priority" value={req.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value as Priority })}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
                  </select>
                ) : titleCase(req.priority)}
              </dd>
              <dt>Category</dt>
              <dd>
                {canWork && !terminal ? (
                  <select aria-label="Category" value={req.category} disabled={busy} onChange={(e) => patch({ category: e.target.value as Department })}>
                    {DEPARTMENTS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}
                  </select>
                ) : titleCase(req.category)}
              </dd>
              <dt>Created</dt><dd>{formatDateTime(req.created_at)}</dd>
              <dt>Updated</dt><dd>{formatDateTime(req.updated_at)}</dd>
            </dl>
          </section>

          <section className="card">
            <h3>SLA</h3>
            <div className="sla-ring-wrap">
              <SlaRing req={req} />
              <div className="sla-ring-text">
                <span className="muted small">Resolution target</span>
                <strong>{formatDateTime(req.sla.resolution_due_at)}</strong>
                <SlaBadge req={req} />
              </div>
            </div>
            <dl className="dl">
              <dt>Response due</dt>
              <dd>
                {formatDateTime(req.sla.response_due_at)}
                <div className="small">
                  {req.first_response_at
                    ? <span className={req.sla.response_breached ? "sla sla-critical" : "sla sla-good"}><span aria-hidden="true">{req.sla.response_breached ? "■" : "●"}</span> {req.sla.response_breached ? "Late" : "Met"} · {formatDateTime(req.first_response_at)}</span>
                    : req.sla.response_breached ? <span className="sla sla-critical"><span aria-hidden="true">■</span> No response yet</span> : <span className="muted">Awaiting first response</span>}
                </div>
              </dd>
              <dt>Resolution due</dt>
              <dd>
                {formatDateTime(req.sla.resolution_due_at)}
                <div className="small"><SlaBadge req={req} /></div>
              </dd>
              {req.resolved_at && (<><dt>Resolved</dt><dd>{formatDateTime(req.resolved_at)}</dd></>)}
              {req.closed_at && (<><dt>Closed</dt><dd>{formatDateTime(req.closed_at)}</dd></>)}
            </dl>
          </section>

          <section className="card">
            <h3>Activity</h3>
            <ol className="timeline">
              {activity.map((a) => (
                <li key={a.id} className={`tl-${a.action.split(".")[0]}`}>
                  <div><strong>{a.actor?.full_name ?? "System"}</strong> {describe(a)}</div>
                  {typeof (a.details as { note?: string }).note === "string" && <div className="small muted">“{(a.details as { note: string }).note}”</div>}
                  <div className="small muted"><TimeAgo iso={a.created_at} /></div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}

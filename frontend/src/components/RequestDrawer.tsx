import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Activity, ServiceRequestDetail, Status } from "../api/types";
import { STATUS_LABEL, TRANSITION_LABEL, titleCase } from "../lib/format";
import { useFocusTrap } from "../lib/hooks";
import Icon from "./Icon";
import { ProgressStepper, SlaRing } from "./requestViz";
import { useToast } from "./toast";
import { Avatar, CategoryBadge, Person, PriorityBadge, SlaBadge, StatusBadge, TimeAgo } from "./ui";

const NOTE_REQUIRED: Status[] = ["on_hold", "cancelled"];

/**
 * Slide-over preview of one request, opened from the list or the board. Shows
 * the essentials and the status actions the API allows; everything else is one
 * click away on the full page.
 */
export default function RequestDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const panel = useRef<HTMLElement>(null);
  const [req, setReq] = useState<ServiceRequestDetail | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Status | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useFocusTrap(panel);

  const load = useCallback(async () => {
    try {
      const [r, a] = await Promise.all([api<ServiceRequestDetail>(`/requests/${id}`), api<Activity[]>(`/requests/${id}/activity`)]);
      setReq(r);
      setActivity(a);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load request");
    }
  }, [id]);

  useEffect(() => {
    setReq(null);
    setPending(null);
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".palette")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function send(to: Status, text?: string) {
    if (!req) return;
    setBusy(true);
    try {
      await api(`/requests/${req.id}/status`, { method: "POST", body: { version: req.version, status: to, note: text } });
      toast(`${req.reference}: status changed to ${STATUS_LABEL[to]}`);
      setPending(null);
      await load();
      onChanged();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Action failed", "error");
      if (e instanceof ApiError && e.code === "conflict") await load();
    } finally {
      setBusy(false);
    }
  }

  function act(to: Status) {
    if (NOTE_REQUIRED.includes(to) || to === "resolved") {
      setPending(to);
      setNote("");
    } else send(to);
  }

  function confirm(e: FormEvent) {
    e.preventDefault();
    if (pending) send(pending, note.trim() || undefined);
  }

  const lastComments = req?.comments.slice(-3) ?? [];

  return (
    createPortal(
      <div className="overlay drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <aside className="drawer glass" ref={panel} role="dialog" aria-modal="true" aria-label={req ? `${req.reference} preview` : "Request preview"} tabIndex={-1}>
          <header className="drawer-head">
            <span className="mono muted small">{req?.reference ?? "Loading…"}</span>
            <div className="drawer-tools">
              {req && (
                <Link className="btn btn-sm" to={`/requests/${req.id}`}>
                  Open full page <Icon name="chevron" size={14} />
                </Link>
              )}
              <button type="button" className="btn btn-icon btn-ghost" aria-label="Close preview" onClick={onClose}>
                <Icon name="x" size={17} />
              </button>
            </div>
          </header>
  
          {error && <div className="alert alert-error"><Icon name="alert" size={18} /><div>{error}</div></div>}
          {!req && !error && (
            <div className="skeleton-wrap" role="status">
              {[90, 70, 80, 60].map((w) => <div key={w} className="skeleton" style={{ width: `${w}%` }} />)}
              <span className="sr-only">Loading</span>
            </div>
          )}
  
          {req && (
            <div className="drawer-body">
              <div className="drawer-title">
                <h2>{req.title}</h2>
                <div className="row gap">
                  <StatusBadge status={req.status} />
                  <PriorityBadge priority={req.priority} />
                  <CategoryBadge category={req.category} />
                </div>
              </div>
  
              <ProgressStepper req={req} activity={activity} />
  
              <div className="drawer-sla">
                <SlaRing req={req} size={96} />
                <dl className="dl">
                  <dt>Requester</dt><dd><Person user={req.requester} /></dd>
                  <dt>Assignee</dt><dd><Person user={req.assignee} /></dd>
                  <dt>SLA</dt><dd><SlaBadge req={req} /></dd>
                  <dt>Updated</dt><dd><TimeAgo iso={req.updated_at} /></dd>
                </dl>
              </div>
  
              <section>
                <h3>Description</h3>
                <p className="pre drawer-desc">{req.description}</p>
              </section>
  
              <section>
                <h3>Latest messages <span className="muted small">({req.comments.length})</span></h3>
                {lastComments.length === 0 && <p className="muted small">No comments yet.</p>}
                <ul className="comments">
                  {lastComments.map((c) => (
                    <li key={c.id} className={`comment ${c.is_internal ? "internal" : ""}`}>
                      <Avatar user={c.author} size="sm" />
                      <div className="comment-body">
                        <div className="comment-head">
                          <strong>{c.author.full_name}</strong>
                          <span className="muted small">{titleCase(c.author.role)} · <TimeAgo iso={c.created_at} /></span>
                        </div>
                        <div className="pre">{c.body}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
  
          {req && req.allowed_transitions.length > 0 && (
            <footer className="drawer-foot">
              {pending ? (
                <form onSubmit={confirm} className="drawer-note">
                  <strong>{TRANSITION_LABEL[pending]}</strong>
                  <textarea
                    rows={3}
                    autoFocus
                    aria-label="Note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={NOTE_REQUIRED.includes(pending) ? "Reason (required) — visible to the requester" : "Resolution summary for the requester (optional)"}
                  />
                  <div className="form-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>Back</button>
                    <button className="btn btn-primary" disabled={busy || (NOTE_REQUIRED.includes(pending) && !note.trim())}>Confirm</button>
                  </div>
                </form>
              ) : (
                <div className="actions">
                  {req.allowed_transitions.map((s) => (
                    <button
                      key={s}
                      className={`btn btn-sm ${s === "cancelled" ? "btn-danger" : s === "resolved" || s === "closed" ? "btn-primary" : ""}`}
                      disabled={busy}
                      onClick={() => act(s)}
                    >
                      {req.status === "resolved" && s === "in_progress" ? "Reopen" : TRANSITION_LABEL[s]}
                    </button>
                  ))}
                </div>
              )}
            </footer>
          )}
        </aside>
      </div>,
      document.body,
    )
  );
}

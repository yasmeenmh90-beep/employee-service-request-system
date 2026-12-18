import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ServiceRequest, Status } from "../api/types";
import { STATUS_LABEL, TRANSITION_LABEL } from "../lib/format";
import { useFocusTrap } from "../lib/hooks";
import Icon from "./Icon";
import { useToast } from "./toast";
import { Avatar, CategoryBadge, PriorityBadge, SlaBadge } from "./ui";

const COLUMNS: Status[] = ["open", "in_progress", "on_hold", "resolved", "closed"];
const NOTE_REQUIRED: Status[] = ["on_hold", "cancelled"];

/**
 * Kanban view of the current request list. Cards can be dragged to another
 * column or moved with the per-card "Move to" menu (keyboard friendly). Only
 * moves the API allows for that request (`allowed_transitions`) are offered,
 * and the same workflow rules apply as on the detail page.
 */
export default function Board({ items, onChanged, onOpen }: { items: ServiceRequest[]; onChanged: () => void; onOpen: (id: number) => void }) {
  const toast = useToast();
  const [cards, setCards] = useState(items);
  const [dragging, setDragging] = useState<ServiceRequest | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const [pending, setPending] = useState<{ req: ServiceRequest; to: Status } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setCards(items), [items]);

  async function send(req: ServiceRequest, to: Status, note?: string) {
    setBusy(true);
    // Optimistic: move the card now, reload the server truth afterwards.
    setCards((all) => all.map((c) => (c.id === req.id ? { ...c, status: to, allowed_transitions: [] } : c)));
    try {
      await api(`/requests/${req.id}/status`, { method: "POST", body: { version: req.version, status: to, note } });
      toast(`${req.reference} moved to ${STATUS_LABEL[to]}`);
    } catch (e) {
      toast(e instanceof ApiError ? `${req.reference}: ${e.message}` : "Move failed", "error");
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  function move(req: ServiceRequest, to: Status) {
    if (req.status === to) return;
    if (!req.allowed_transitions.includes(to)) {
      toast(`${req.reference} can't move from ${STATUS_LABEL[req.status]} to ${STATUS_LABEL[to]}`, "error");
      return;
    }
    if (NOTE_REQUIRED.includes(to) || to === "resolved") setPending({ req, to });
    else send(req, to);
  }

  function onDrop(e: DragEvent, to: Status) {
    e.preventDefault();
    setOver(null);
    if (dragging) move(dragging, to);
    setDragging(null);
  }

  const hidden = cards.filter((c) => !COLUMNS.includes(c.status)).length;

  return (
    <>
      <div className={`board ${dragging ? "is-dragging" : ""}`}>
        {COLUMNS.map((col) => {
          const colCards = cards.filter((c) => c.status === col);
          const canDrop = !!dragging && dragging.status !== col && dragging.allowed_transitions.includes(col);
          return (
            <section
              key={col}
              className={`board-col col-${col} ${canDrop ? "can-drop" : ""} ${dragging && !canDrop && dragging.status !== col ? "no-drop" : ""} ${over === col && canDrop ? "drop-over" : ""}`}
              aria-label={`${STATUS_LABEL[col]} column, ${colCards.length} requests`}
              onDragOver={(e) => {
                if (canDrop) {
                  e.preventDefault();
                  setOver(col);
                }
              }}
              onDragLeave={() => setOver((o) => (o === col ? null : o))}
              onDrop={(e) => onDrop(e, col)}
            >
              <header className="board-col-head">
                <span className={`badge status status-${col}`}><span className="dot" />{STATUS_LABEL[col]}</span>
                <span className="board-count">{colCards.length}</span>
              </header>
              <div className="board-cards">
                {colCards.map((r) => (
                  <BoardCard key={r.id} req={r} busy={busy} onMove={move} onOpen={onOpen} onDragStart={() => setDragging(r)} onDragEnd={() => { setDragging(null); setOver(null); }} />
                ))}
                {colCards.length === 0 && <div className="board-empty">{canDrop ? "Drop here" : "Nothing here"}</div>}
              </div>
            </section>
          );
        })}
      </div>
      {hidden > 0 && <p className="muted small board-note">{hidden} cancelled request{hidden === 1 ? " is" : "s are"} not shown on the board. Switch to Table to see them.</p>}
      {pending && <MoveDialog pending={pending} busy={busy} onCancel={() => setPending(null)} onConfirm={(note) => { send(pending.req, pending.to, note); setPending(null); }} />}
    </>
  );
}

function BoardCard({
  req,
  busy,
  onMove,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  req: ServiceRequest;
  busy: boolean;
  onMove: (r: ServiceRequest, to: Status) => void;
  onOpen: (id: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const movable = req.allowed_transitions.filter((s) => COLUMNS.includes(s));
  return (
    <article
      className={`board-card ${movable.length ? "is-movable" : ""}`}
      draggable={movable.length > 0 && !busy}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", req.reference);
        // Re-render after the browser has started the drag: changing the DOM inside
        // dragstart makes Chrome cancel the drag.
        window.setTimeout(onDragStart, 0);
      }}
      onDragEnd={onDragEnd}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a, select, button")) onOpen(req.id);
      }}
    >
      <div className="board-card-top">
        <span className="mono muted small">{req.reference}</span>
        <PriorityBadge priority={req.priority} />
      </div>
      <Link to={`/requests/${req.id}`} className="board-card-title">{req.title}</Link>
      <div className="board-card-meta">
        <CategoryBadge category={req.category} />
        <SlaBadge req={req} />
      </div>
      <div className="board-card-foot">
        <span className="board-assignee" title={req.assignee ? `Assigned to ${req.assignee.full_name}` : "Unassigned"}>
          <Avatar user={req.assignee} size="sm" />
          <span className="small muted">{req.assignee ? req.assignee.full_name.split(" ")[0] : "Unassigned"}</span>
        </span>
        {movable.length > 0 && (
          <label className="move-to">
            <Icon name="chevron" size={13} />
            <select aria-label={`Move ${req.reference} to`} value="" disabled={busy} onChange={(e) => e.target.value && onMove(req, e.target.value as Status)}>
              <option value="">Move to…</option>
              {movable.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
        )}
      </div>
    </article>
  );
}

function MoveDialog({
  pending,
  busy,
  onCancel,
  onConfirm,
}: {
  pending: { req: ServiceRequest; to: Status };
  busy: boolean;
  onCancel: () => void;
  onConfirm: (note: string | undefined) => void;
}) {
  const [note, setNote] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useFocusTrap(form);
  const required = NOTE_REQUIRED.includes(pending.to);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  function submit(e: FormEvent) {
    e.preventDefault();
    onConfirm(note.trim() || undefined);
  }
  return (
    createPortal(
      <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
        <form ref={form} className="dialog glass" role="dialog" aria-modal="true" aria-labelledby="move-title" onSubmit={submit}>
          <div>
            <h3 id="move-title">{TRANSITION_LABEL[pending.to]}</h3>
            <p className="muted small">{pending.req.reference} · {pending.req.title}</p>
          </div>
          <textarea
            rows={3}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={required ? "Reason (required) — visible to the requester" : "Resolution summary for the requester (optional)"}
            aria-label="Note"
          />
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>Back</button>
            <button className="btn btn-primary" disabled={busy || (required && !note.trim())}>Confirm</button>
          </div>
        </form>
      </div>,
      document.body,
    )
  );
}

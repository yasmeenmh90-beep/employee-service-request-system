import type { ReactNode } from "react";
import type { Priority, ServiceRequest, Status } from "../api/types";
import { STATUS_LABEL, slaSummary } from "../lib/format";

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge status-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge priority-${priority}`}>{priority}</span>;
}

const SLA_ICON = { good: "●", warning: "▲", critical: "■", neutral: "–" } as const;

/** SLA state: reserved status color + icon + text label (never color alone). */
export function SlaBadge({ req }: { req: Pick<ServiceRequest, "sla" | "status"> }) {
  const { level, label } = slaSummary(req.sla, req.status);
  return (
    <span className={`sla sla-${level}`} title={`Resolution due ${new Date(req.sla.resolution_due_at).toLocaleString()}`}>
      <span aria-hidden="true">{SLA_ICON[level]}</span> {label}
    </span>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "info" | "success"; children: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="spinner" role="status">
      {label}
    </div>
  );
}

export function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className={`field ${error ? "has-error" : ""}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <button className="btn btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ← Prev
      </button>
      <span>
        Page {page} of {pages} · {total} total
      </span>
      <button className="btn btn-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next →
      </button>
    </div>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import type { Department, Priority, ServiceRequest, Status, UserSummary } from "../api/types";
import { formatDateTime, formatRelative, STATUS_LABEL, slaSummary } from "../lib/format";
import { useNow } from "../lib/hooks";
import { currentTheme, setTheme, THEME_EVENT, type Theme } from "../lib/theme";
import Icon, { type IconName } from "./Icon";

export { Icon };

export const DEPT_ICON: Record<Department, IconName> = { IT: "monitor", HR: "briefcase", FACILITIES: "building" };

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`badge status status-${status}`}>
      <span className="dot" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const level = { low: 1, medium: 2, high: 3, critical: 4 }[priority];
  return (
    <span className={`badge priority priority-${priority}`}>
      <span className="prio-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} className={i <= level ? "on" : ""} />
        ))}
      </span>
      {priority}
    </span>
  );
}

export function CategoryBadge({ category }: { category: Department }) {
  return (
    <span className="badge category">
      <Icon name={DEPT_ICON[category]} size={13} />
      {category === "FACILITIES" ? "Facilities" : category}
    </span>
  );
}

const SLA_ICON = { good: "●", warning: "▲", critical: "■", neutral: "–" } as const;

/** SLA state: reserved status colour + icon + text label (never colour alone). */
export function SlaBadge({ req }: { req: Pick<ServiceRequest, "sla" | "status"> }) {
  const { level, label } = slaSummary(req.sla, req.status);
  return (
    <span className={`sla sla-${level}`} title={`Resolution due ${new Date(req.sla.resolution_due_at).toLocaleString()}`}>
      <span aria-hidden="true">{SLA_ICON[level]}</span> {label}
    </span>
  );
}

function initials(name: string): string {
  const parts = name.replace(/-/g, " ").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Initials avatar; the tint is derived from the user id so each person keeps one colour everywhere. */
export function Avatar({ user, size = "md" }: { user: Pick<UserSummary, "id" | "full_name"> | null; size?: "sm" | "md" | "lg" }) {
  if (!user) {
    return <span className={`avatar avatar-${size} avatar-empty`} aria-hidden="true" />;
  }
  return (
    <span className={`avatar avatar-${size}`} style={{ ["--h" as string]: String((user.id * 67) % 360) }} aria-hidden="true">
      {initials(user.full_name)}
    </span>
  );
}

export function Person({ user, sub, size = "sm" }: { user: UserSummary | null; sub?: ReactNode; size?: "sm" | "md" }) {
  return (
    <span className="person">
      <Avatar user={user} size={size} />
      <span className="person-text">
        <span className={user ? "" : "muted"}>{user?.full_name ?? "Unassigned"}</span>
        {sub && <span className="muted small">{sub}</span>}
      </span>
    </span>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "info" | "success"; children: ReactNode }) {
  const icon: IconName = kind === "error" ? "alert" : kind === "success" ? "check" : "message";
  return (
    <div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <Icon name={icon} size={18} />
      <div>{children}</div>
    </div>
  );
}

/** Skeleton placeholder shown while data loads. */
export function Spinner({ label = "Loading…", rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div className="skeleton-wrap" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton" style={{ width: `${92 - ((i * 17) % 35)}%` }} />
      ))}
    </div>
  );
}

export function EmptyState({ icon = "inbox", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={22} /></span>
      <strong>{title}</strong>
      {children && <div className="muted">{children}</div>}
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
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pagination">
      <span className="muted small">
        Showing <strong>{from}–{to}</strong> of <strong>{total}</strong>
      </span>
      <div className="pager">
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <Icon name="back" size={15} /> Prev
        </button>
        <span className="small muted">{page} / {pages}</span>
        <button className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          Next <Icon name="chevron" size={15} />
        </button>
      </div>
    </div>
  );
}

export function ThemeToggle() {
  const [theme, setT] = useState<Theme>(() => currentTheme());
  useEffect(() => {
    // Stay in sync when the theme is changed elsewhere (e.g. the command palette).
    const sync = () => setT(currentTheme());
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="btn btn-icon"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => setTheme(next)}
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
    </button>
  );
}

/** Relative time ("5 min ago") that keeps itself current; the exact time is in the tooltip. */
export function TimeAgo({ iso, className }: { iso: string | null | undefined; className?: string }) {
  const now = useNow();
  if (!iso) return <span className={className}>—</span>;
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className={className}>
      {formatRelative(iso, now)}
    </time>
  );
}

import type { ServiceRequest, SlaState, Status } from "../api/types";

export const STATUS_LABEL: Record<Status, string> = {
  open: "Open",
  in_progress: "In progress",
  on_hold: "On hold",
  resolved: "Resolved",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** Action-oriented button text for moving a request into a status. */
export const TRANSITION_LABEL: Record<Status, string> = {
  open: "Reopen",
  in_progress: "Start work",
  on_hold: "Put on hold",
  resolved: "Mark resolved",
  closed: "Confirm & close",
  cancelled: "Cancel request",
};

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatDuration(minutes: number): string {
  const abs = Math.abs(minutes);
  const d = Math.floor(abs / 1440);
  const h = Math.floor((abs % 1440) / 60);
  const m = abs % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export type SlaLevel = "good" | "warning" | "critical" | "neutral";

/** Collapses an SLA state into one label + status level for badges. */
export function slaSummary(sla: SlaState, status: Status): { level: SlaLevel; label: string } {
  if (status === "cancelled") return { level: "neutral", label: "n/a" };
  if (status === "resolved" || status === "closed") {
    return sla.resolution_breached ? { level: "critical", label: "Resolved late" } : { level: "good", label: "Met" };
  }
  if (sla.resolution_breached && sla.remaining_minutes !== null) {
    return { level: "critical", label: `Overdue ${formatDuration(sla.remaining_minutes)}` };
  }
  const left = sla.remaining_minutes !== null ? `${formatDuration(sla.remaining_minutes)} left` : "";
  if (sla.at_risk || sla.response_breached) return { level: "warning", label: sla.at_risk ? `At risk · ${left}` : `No reply yet · ${left}` };
  return { level: "good", label: left || "On track" };
}

export function isStaffOn(req: ServiceRequest): boolean {
  return req.allowed_transitions.some((s) => s === "in_progress" || s === "on_hold");
}

export function titleCase(s: string): string {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** "just now", "5 min ago", "3 h ago", "2 d ago"; older than a week falls back to the date. */
export function formatRelative(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  const sec = Math.round((now - t) / 1000);
  const future = sec < 0;
  const abs = Math.abs(sec);
  const wrap = (s: string) => (future ? `in ${s}` : `${s} ago`);
  if (abs < 45) return future ? "in a moment" : "just now";
  if (abs < 3600) return wrap(`${Math.max(1, Math.round(abs / 60))} min`);
  if (abs < 86400) return wrap(`${Math.round(abs / 3600)} h`);
  if (abs < 7 * 86400) return wrap(`${Math.round(abs / 86400)} d`);
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/**
 * One CSV field. Quotes when needed, and neutralises values that a spreadsheet
 * would run as a formula (CSV injection) by prefixing an apostrophe.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/** Splits a display value such as "72.7%" or "3.6 h" into an animatable number and its affixes. */
export function splitNumber(display: string | number): { prefix: string; value: number; decimals: number; suffix: string } | null {
  const m = /^(\D*?)(-?\d+(?:\.(\d+))?)(.*)$/.exec(String(display));
  if (!m) return null;
  return { prefix: m[1], value: Number(m[2]), decimals: m[3]?.length ?? 0, suffix: m[4] };
}

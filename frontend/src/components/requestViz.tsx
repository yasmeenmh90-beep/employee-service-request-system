import type { Activity, ServiceRequest, Status } from "../api/types";
import { formatDateTime, formatDuration, slaSummary } from "../lib/format";
import Icon from "./Icon";

/** When the request first entered `status`, from its activity trail. */
function enteredAt(activity: Activity[], status: Status): string | null {
  const hit = activity.find((a) => a.action === "request.status_changed" && (a.details as { to?: string }).to === status);
  return hit?.created_at ?? null;
}

type StepState = "done" | "current" | "paused" | "upcoming" | "stopped";
interface Step {
  key: string;
  label: string;
  time: string | null;
  state: StepState;
}

const STAGE: Record<Status, number> = { open: 0, in_progress: 1, on_hold: 1, resolved: 2, closed: 3, cancelled: -1 };

export function buildSteps(req: ServiceRequest, activity: Activity[]): Step[] {
  if (req.status === "cancelled") {
    return [
      { key: "open", label: "Submitted", time: req.created_at, state: "done" },
      { key: "cancelled", label: "Cancelled", time: enteredAt(activity, "cancelled"), state: "stopped" },
    ];
  }
  const stage = STAGE[req.status];
  const base: Omit<Step, "state">[] = [
    { key: "open", label: "Submitted", time: req.created_at },
    { key: "in_progress", label: req.status === "on_hold" ? "On hold" : "In progress", time: enteredAt(activity, req.status === "on_hold" ? "on_hold" : "in_progress") },
    { key: "resolved", label: "Resolved", time: req.resolved_at },
    { key: "closed", label: "Closed", time: req.closed_at },
  ];
  return base.map((s, i) => {
    let state: StepState = i < stage ? "done" : i === stage ? "current" : "upcoming";
    if (i === stage && req.status === "on_hold") state = "paused";
    if (i === stage && req.status === "closed") state = "done";
    return { ...s, time: state === "upcoming" ? null : s.time, state };
  });
}

/** Horizontal workflow stepper: where the request is in open → in progress → resolved → closed. */
export function ProgressStepper({ req, activity }: { req: ServiceRequest; activity: Activity[] }) {
  const steps = buildSteps(req, activity);
  return (
    <ol className="stepper" aria-label="Request progress">
      {steps.map((s, i) => (
        <li key={s.key} className={`step step-${s.state}`} aria-current={s.state === "current" || s.state === "paused" ? "step" : undefined}>
          <span className="step-dot" aria-hidden="true">
            {s.state === "done" ? <Icon name="check" size={14} /> : s.state === "paused" ? <span className="pause-bars" /> : s.state === "stopped" ? <Icon name="x" size={14} /> : i + 1}
          </span>
          <span className="step-text">
            <strong>{s.label}</strong>
            <span>{s.time ? formatDateTime(s.time) : s.state === "upcoming" ? "Pending" : s.state === "done" ? "Done" : "Current stage"}</span>
          </span>
          {i < steps.length - 1 && <span className="step-line" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

/**
 * Circular SLA gauge for the resolution target. The arc shows how much of the
 * window has been used; colour follows the reserved status colours and the
 * centre always carries a text label, so colour is never the only signal.
 */
export function SlaRing({ req, size = 132 }: { req: ServiceRequest; size?: number }) {
  const { level } = slaSummary(req.sla, req.status);
  const created = new Date(req.created_at).getTime();
  const due = new Date(req.sla.resolution_due_at).getTime();
  const windowMin = Math.max(1, (due - created) / 60000);
  const remaining = req.sla.remaining_minutes;

  let used = 1;
  let big = "—";
  let small = "";
  if (req.status === "cancelled") {
    big = "n/a";
    small = "cancelled";
    used = 0;
  } else if (req.status === "resolved" || req.status === "closed") {
    big = req.sla.resolution_breached ? "Late" : "Met";
    small = "resolution target";
  } else if (remaining !== null) {
    used = req.sla.resolution_breached ? 1 : Math.min(1, Math.max(0, 1 - remaining / windowMin));
    big = formatDuration(remaining);
    small = req.sla.resolution_breached ? "overdue" : "left";
  }

  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className={`sla-ring ring-${level}`} style={{ width: size, height: size }} role="img" aria-label={`Resolution SLA: ${big} ${small}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className="ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - used)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-center">
        <strong>{big}</strong>
        <span>{small}</span>
      </div>
    </div>
  );
}

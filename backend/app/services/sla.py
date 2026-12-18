"""SLA policy lookup and SLA state calculation.

Clock model (documented limitation): wall-clock hours from creation; the clock does not pause
while a request is on hold and does not account for business hours or holidays.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Department, Priority, ServiceRequest, SlaPolicy, Status

# Fallback targets (hours) used when no policy row exists, and as seed data.
DEFAULT_TARGETS: dict[Priority, tuple[int, int]] = {
    Priority.CRITICAL: (1, 4),
    Priority.HIGH: (4, 24),
    Priority.MEDIUM: (8, 72),
    Priority.LOW: (24, 120),
}

ACTIVE_STATUSES = (Status.OPEN, Status.IN_PROGRESS, Status.ON_HOLD)
AT_RISK_FRACTION = 0.25


def as_utc(dt: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes; treat them as UTC so comparisons are consistent."""
    if dt is None:
        return None
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def get_targets(db: Session, category: Department, priority: Priority) -> tuple[int, int]:
    policy = db.scalar(select(SlaPolicy).where(SlaPolicy.category == category, SlaPolicy.priority == priority))
    if policy:
        return policy.response_hours, policy.resolution_hours
    return DEFAULT_TARGETS[priority]


def apply_due_dates(db: Session, req: ServiceRequest) -> None:
    """(Re)compute due dates from the creation time and the current category/priority policy."""
    response_h, resolution_h = get_targets(db, req.category, req.priority)
    created = as_utc(req.created_at)
    req.response_due_at = created + timedelta(hours=response_h)
    req.resolution_due_at = created + timedelta(hours=resolution_h)


def sla_state(req: ServiceRequest, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    created = as_utc(req.created_at)
    response_due = as_utc(req.response_due_at)
    resolution_due = as_utc(req.resolution_due_at)
    first_response = as_utc(req.first_response_at)
    resolved = as_utc(req.resolved_at)

    if req.status == Status.CANCELLED:
        return {
            "response_due_at": response_due,
            "resolution_due_at": resolution_due,
            "response_breached": False,
            "resolution_breached": False,
            "at_risk": False,
            "remaining_minutes": None,
        }

    response_breached = (first_response or now) > response_due
    resolution_ref = resolved if req.status in (Status.RESOLVED, Status.CLOSED) and resolved else now
    resolution_breached = resolution_ref > resolution_due

    remaining = None
    at_risk = False
    if req.status in ACTIVE_STATUSES:
        remaining = int((resolution_due - now).total_seconds() // 60)
        window = (resolution_due - created).total_seconds()
        if not resolution_breached and window > 0:
            at_risk = (resolution_due - now).total_seconds() / window < AT_RISK_FRACTION

    return {
        "response_due_at": response_due,
        "resolution_due_at": resolution_due,
        "response_breached": response_breached,
        "resolution_breached": resolution_breached,
        "at_risk": at_risk,
        "remaining_minutes": remaining,
    }

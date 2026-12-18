"""Reporting metrics. Counts are aggregated in SQL; durations are averaged over a bounded 30-day window."""

from collections import Counter
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Department, Priority, Role, ServiceRequest, Status, User
from app.services.access import queue_scope
from app.services.requests import now_utc
from app.services.sla import ACTIVE_STATUSES, AT_RISK_FRACTION, as_utc

WINDOW_DAYS = 30
TREND_DAYS = 14


def _hours(delta) -> float:
    return delta.total_seconds() / 3600


def build_dashboard(db: Session, user: User) -> dict:
    now = now_utc()
    base = queue_scope(select(ServiceRequest), user)
    sub = base.subquery()
    sr = sub.c

    def count(*conds) -> int:
        return db.scalar(select(func.count()).select_from(sub).where(*conds)) or 0

    def grouped(col, keys) -> list[dict]:
        rows = dict(db.execute(select(col, func.count()).select_from(sub).group_by(col)).all())
        # Normalise enum/str keys and include zero buckets so charts are stable.
        rows = {getattr(k, "value", k): v for k, v in rows.items()}
        return [{"key": k.value, "count": rows.get(k.value, 0)} for k in keys]

    active = sr.status.in_([s.value for s in ACTIVE_STATUSES])

    # At-risk: active, not breached, and < 25% of the resolution window remaining.
    active_rows = db.execute(
        select(sr.created_at, sr.resolution_due_at).select_from(sub).where(active, sr.resolution_due_at >= now)
    ).all()
    at_risk = 0
    for created, due in active_rows:
        created, due = as_utc(created), as_utc(due)
        window = (due - created).total_seconds()
        if window > 0 and (due - now).total_seconds() / window < AT_RISK_FRACTION:
            at_risk += 1

    since = now - timedelta(days=WINDOW_DAYS)
    resolved_rows = db.execute(
        select(sr.created_at, sr.resolved_at, sr.resolution_due_at)
        .select_from(sub)
        .where(
            sr.resolved_at.is_not(None),
            sr.resolved_at >= since,
            sr.status.in_([Status.RESOLVED.value, Status.CLOSED.value]),
        )
    ).all()
    met = sum(1 for _, res, due in resolved_rows if as_utc(res) <= as_utc(due))
    compliance = round(100 * met / len(resolved_rows), 1) if resolved_rows else None
    avg_resolution = (
        round(sum(_hours(as_utc(res) - as_utc(c)) for c, res, _ in resolved_rows) / len(resolved_rows), 2)
        if resolved_rows
        else None
    )

    responded = db.execute(
        select(sr.created_at, sr.first_response_at)
        .select_from(sub)
        .where(sr.first_response_at.is_not(None), sr.created_at >= since)
    ).all()
    avg_first_response = (
        round(sum(_hours(as_utc(f) - as_utc(c)) for c, f in responded) / len(responded), 2) if responded else None
    )

    trend_start = (now - timedelta(days=TREND_DAYS - 1)).date()
    created_dates = db.scalars(
        select(sr.created_at).select_from(sub).where(sr.created_at >= now - timedelta(days=TREND_DAYS))
    ).all()
    per_day = Counter(as_utc(d).date() for d in created_dates)
    created_per_day = [
        {"key": (trend_start + timedelta(days=i)).isoformat(), "count": per_day.get(trend_start + timedelta(days=i), 0)}
        for i in range(TREND_DAYS)
    ]

    agent_load = []
    if user.role in (Role.MANAGER, Role.ADMIN, Role.AGENT):
        staff_stmt = select(User).where(User.role.in_([Role.AGENT, Role.MANAGER]), User.is_active.is_(True))
        if user.role != Role.ADMIN:
            staff_stmt = staff_stmt.where(User.department == user.department)
        for agent in db.scalars(staff_stmt.order_by(User.full_name)).all():
            agent_load.append(
                {
                    "agent_id": agent.id,
                    "agent_name": agent.full_name,
                    "open_assigned": count(active, sr.assignee_id == agent.id),
                    "breached": count(active, sr.assignee_id == agent.id, sr.resolution_due_at < now),
                }
            )

    scope = {
        Role.ADMIN: "all departments",
        Role.MANAGER: f"{user.department.value if user.department else '-'} department",
        Role.AGENT: f"{user.department.value if user.department else '-'} department",
        Role.EMPLOYEE: "my requests",
    }[user.role]

    return {
        "scope": scope,
        "total": count(),
        "open_backlog": count(active),
        "unassigned": count(active, sr.assignee_id.is_(None)),
        "breached_open": count(active, sr.resolution_due_at < now),
        "at_risk_open": at_risk,
        "resolved_last_30d": len(resolved_rows),
        "sla_compliance_pct": compliance,
        "avg_first_response_hours": avg_first_response,
        "avg_resolution_hours": avg_resolution,
        "by_status": grouped(sr.status, list(Status)),
        "by_category": grouped(sr.category, list(Department)),
        "by_priority": grouped(sr.priority, list(Priority)),
        "agent_load": agent_load,
        "created_per_day": created_per_day,
    }

"""Slows down password guessing.

Failures are counted from the audit log rather than in memory, so the limit is shared by every API worker and
survives a restart. Unknown addresses are throttled the same way, so a 429 does not reveal whether an account exists.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import RateLimitedError
from app.models import ActivityLog, User
from app.services.sla import as_utc


def check(db: Session, email: str, user: User | None, ip: str | None) -> None:
    """Raise RateLimitedError if this account or address has too many recent failed sign-ins."""
    s = get_settings()
    now = datetime.now(UTC)
    window = timedelta(minutes=s.login_window_minutes)
    failures = (
        select(ActivityLog.created_at)
        .where(ActivityLog.action == "auth.login_failed", ActivityLog.created_at > now - window)
        .order_by(ActivityLog.created_at.desc())
    )

    by_email = failures.where(ActivityLog.details["email"].as_string() == email)
    if user is not None:
        # A successful sign-in clears the account's earlier failures.
        last_success = db.scalar(
            select(func.max(ActivityLog.id)).where(ActivityLog.action == "auth.login", ActivityLog.actor_id == user.id)
        )
        by_email = by_email.where(ActivityLog.id > (last_success or 0))
    limits = [(by_email, s.login_max_failures_per_email)]
    if ip:
        limits.append((failures.where(ActivityLog.ip_address == ip), s.login_max_failures_per_ip))

    for stmt, limit in limits:
        recent = db.scalars(stmt.limit(limit)).all()
        if len(recent) >= limit:
            wait = as_utc(recent[-1]) + window - now
            raise RateLimitedError(
                "Too many failed sign-in attempts. Please wait and try again.",
                retry_after=max(1, int(wait.total_seconds()) + 1),
            )

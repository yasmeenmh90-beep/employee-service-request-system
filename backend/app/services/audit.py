"""Append-only activity logging. Callers commit as part of their own transaction."""

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import ActivityLog, User


def client_ip(request: Request | None) -> str | None:
    if request is None:
        return None
    # Never read X-Forwarded-For here: any caller can set it. In Docker, nginx overwrites the header with the
    # real address and uvicorn (--proxy-headers) puts it in request.client.
    return request.client.host if request.client else None


def record(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: int | None = None,
    actor: User | None = None,
    request_id: int | None = None,
    details: dict | None = None,
    http_request: Request | None = None,
) -> ActivityLog:
    entry = ActivityLog(
        actor_id=actor.id if actor else None,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        request_id=request_id,
        details=details or {},
        ip_address=client_ip(http_request),
    )
    db.add(entry)
    return entry

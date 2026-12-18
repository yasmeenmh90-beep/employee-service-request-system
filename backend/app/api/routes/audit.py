from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import ActivityLog, Role, User
from app.schemas import ActivityOut, Page

router = APIRouter(prefix="/audit-logs", tags=["audit"])


@router.get("", response_model=Page[ActivityOut])
def list_audit_logs(
    action: str | None = Query(default=None, max_length=50),
    actor_id: int | None = None,
    request_id: int | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(Role.ADMIN)),
):
    stmt = select(ActivityLog)
    if action:
        stmt = stmt.where(ActivityLog.action.startswith(action))
    if actor_id is not None:
        stmt = stmt.where(ActivityLog.actor_id == actor_id)
    if request_id is not None:
        stmt = stmt.where(ActivityLog.request_id == request_id)
    if since:
        stmt = stmt.where(ActivityLog.created_at >= since)
    if until:
        stmt = stmt.where(ActivityLog.created_at <= until)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    items = db.scalars(
        stmt.order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return Page(items=items, total=total, page=page, page_size=page_size)

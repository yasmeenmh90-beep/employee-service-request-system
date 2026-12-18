from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import ActivityLog, Department, Priority, Status, User
from app.schemas import (
    ActivityOut,
    AssignRequest,
    CommentCreate,
    CommentOut,
    Page,
    RequestCreate,
    RequestDetail,
    RequestOut,
    RequestUpdate,
    StatusChange,
)
from app.services import requests as svc

router = APIRouter(prefix="/requests", tags=["service requests"])

SortParam = Query("-created_at", pattern="^-?(created_at|updated_at|resolution_due_at|priority)$")


@router.get("", response_model=Page[RequestOut])
def list_requests(
    status: list[Status] | None = Query(default=None),
    category: Department | None = None,
    priority: Priority | None = None,
    assignee_id: int | None = None,
    mine: bool = False,
    unassigned: bool = False,
    breached: bool = False,
    q: str | None = Query(default=None, max_length=100),
    sort: str = SortParam,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    items, total = svc.list_requests(
        db,
        user,
        status=status,
        category=category,
        priority=priority,
        assignee_id=assignee_id,
        mine=mine,
        unassigned=unassigned,
        breached=breached,
        q=q,
        sort=sort,
        page=page,
        page_size=page_size,
    )
    return Page(items=[svc.to_out(r, user) for r in items], total=total, page=page, page_size=page_size)


@router.post("", response_model=RequestDetail, status_code=201)
def create_request(
    body: RequestCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    req = svc.create_request(db, user, body, request)
    return svc.to_out(svc.reload(db, req.id), user, with_comments=True)


@router.get("/{request_id}", response_model=RequestDetail)
def get_request(request_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.to_out(svc.get_visible(db, user, request_id, load_comments=True), user, with_comments=True)


@router.patch("/{request_id}", response_model=RequestDetail)
def update_request(
    request_id: int,
    body: RequestUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    req = svc.get_visible(db, user, request_id)
    svc.update_request(db, user, req, body, request)
    return svc.to_out(svc.reload(db, request_id), user, with_comments=True)


@router.post("/{request_id}/status", response_model=RequestDetail)
def change_status(
    request_id: int,
    body: StatusChange,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    req = svc.get_visible(db, user, request_id)
    svc.change_status(db, user, req, body, request)
    return svc.to_out(svc.reload(db, request_id), user, with_comments=True)


@router.post("/{request_id}/assign", response_model=RequestDetail)
def assign(
    request_id: int,
    body: AssignRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    req = svc.get_visible(db, user, request_id)
    svc.assign(db, user, req, body, request)
    return svc.to_out(svc.reload(db, request_id), user, with_comments=True)


@router.post("/{request_id}/comments", response_model=CommentOut, status_code=201)
def add_comment(
    request_id: int,
    body: CommentCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    req = svc.get_visible(db, user, request_id)
    return svc.add_comment(db, user, req, body, request)


@router.get("/{request_id}/activity", response_model=list[ActivityOut])
def activity(request_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    req = svc.get_visible(db, user, request_id)
    entries = db.scalars(
        select(ActivityLog).where(ActivityLog.request_id == req.id).order_by(ActivityLog.created_at, ActivityLog.id)
    ).all()
    return svc.visible_activity(user, req, entries)

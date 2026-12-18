"""Business operations on service requests. Routes stay thin; all rules live here."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError, ConflictError, InvalidTransitionError, NotFoundError, PermissionDeniedError
from app.models import Comment, Priority, Role, ServiceRequest, Status, User
from app.schemas import AssignRequest, CommentCreate, RequestCreate, RequestUpdate, StatusChange
from app.services import audit
from app.services.access import can_view, can_work, scope_query
from app.services.sla import ACTIVE_STATUSES, apply_due_dates, sla_state
from app.services.workflow import NOTE_REQUIRED, TERMINAL, allowed_transitions, counts_as_response

PRIORITY_ORDER = case(
    {Priority.CRITICAL: 4, Priority.HIGH: 3, Priority.MEDIUM: 2, Priority.LOW: 1},
    value=ServiceRequest.priority,
)
SORTS = {
    "created_at": ServiceRequest.created_at.asc(),
    "-created_at": ServiceRequest.created_at.desc(),
    "updated_at": ServiceRequest.updated_at.asc(),
    "-updated_at": ServiceRequest.updated_at.desc(),
    "resolution_due_at": ServiceRequest.resolution_due_at.asc(),
    "-resolution_due_at": ServiceRequest.resolution_due_at.desc(),
    "priority": PRIORITY_ORDER.asc(),
    "-priority": PRIORITY_ORDER.desc(),
}


def now_utc() -> datetime:
    return datetime.now(UTC)


# ---------- serialisation ----------
def to_out(req: ServiceRequest, user: User, *, with_comments: bool = False) -> dict:
    data = {
        "id": req.id,
        "reference": req.reference,
        "title": req.title,
        "description": req.description,
        "category": req.category,
        "priority": req.priority,
        "status": req.status,
        "requester": req.requester,
        "assignee": req.assignee,
        "created_at": req.created_at,
        "updated_at": req.updated_at,
        "first_response_at": req.first_response_at,
        "resolved_at": req.resolved_at,
        "closed_at": req.closed_at,
        "version": req.version,
        "sla": sla_state(req),
        "allowed_transitions": allowed_transitions(user, req),
    }
    if with_comments:
        show_internal = can_work(user, req)
        data["comments"] = [c for c in req.comments if show_internal or not c.is_internal]
    return data


# ---------- queries ----------
def get_visible(db: Session, user: User, request_id: int, *, load_comments: bool = False) -> ServiceRequest:
    stmt = select(ServiceRequest).where(ServiceRequest.id == request_id)
    if load_comments:
        stmt = stmt.options(selectinload(ServiceRequest.comments))
    req = db.scalar(stmt)
    # Return 404 (not 403) for invisible requests so IDs cannot be probed.
    if req is None or not can_view(user, req):
        raise NotFoundError(f"Service request {request_id} not found")
    return req


def reload(db: Session, request_id: int) -> ServiceRequest:
    """Fresh copy after a mutation. No visibility gate: the actor may just have moved it out of their queue."""
    stmt = select(ServiceRequest).where(ServiceRequest.id == request_id).options(selectinload(ServiceRequest.comments))
    req = db.scalar(stmt.execution_options(populate_existing=True))
    if req is None:
        raise NotFoundError(f"Service request {request_id} not found")
    return req


def parse_reference(q: str) -> int | None:
    q = q.strip().upper()
    if q.startswith("SR-"):
        q = q[3:]
    return int(q) if q.isdigit() else None


def list_requests(
    db: Session,
    user: User,
    *,
    status: list[Status] | None,
    category,
    priority,
    assignee_id: int | None,
    mine: bool,
    unassigned: bool,
    breached: bool,
    q: str | None,
    sort: str,
    page: int,
    page_size: int,
):
    stmt = scope_query(select(ServiceRequest), user)
    if status:
        stmt = stmt.where(ServiceRequest.status.in_(status))
    if category:
        stmt = stmt.where(ServiceRequest.category == category)
    if priority:
        stmt = stmt.where(ServiceRequest.priority == priority)
    if assignee_id is not None:
        stmt = stmt.where(ServiceRequest.assignee_id == assignee_id)
    if mine:
        stmt = stmt.where(ServiceRequest.requester_id == user.id)
    if unassigned:
        stmt = stmt.where(ServiceRequest.assignee_id.is_(None))
    if breached:
        stmt = stmt.where(ServiceRequest.status.in_(ACTIVE_STATUSES), ServiceRequest.resolution_due_at < now_utc())
    if q:
        like = f"%{q.strip()}%"
        conds = [ServiceRequest.title.ilike(like), ServiceRequest.description.ilike(like)]
        ref = parse_reference(q)
        if ref is not None:
            conds.append(ServiceRequest.id == ref)
        stmt = stmt.where(or_(*conds))

    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    stmt = stmt.order_by(SORTS[sort], ServiceRequest.id.desc()).offset((page - 1) * page_size).limit(page_size)
    items = db.scalars(stmt).unique().all()
    return items, total


# ---------- commands ----------
def _check_version(req: ServiceRequest, version: int) -> None:
    if req.version != version:
        raise ConflictError(
            "This request was modified by someone else. Reload and try again.",
            {"current_version": req.version, "your_version": version},
        )


def _ensure_not_terminal(req: ServiceRequest) -> None:
    if req.status in TERMINAL:
        raise ConflictError(f"Request is {req.status.value} and can no longer be changed")


def _mark_first_response(req: ServiceRequest, user: User) -> None:
    if req.first_response_at is None and counts_as_response(user, req):
        req.first_response_at = now_utc()


def create_request(db: Session, user: User, data: RequestCreate, http: Request | None) -> ServiceRequest:
    req = ServiceRequest(
        title=data.title,
        description=data.description,
        category=data.category,
        priority=data.priority,
        status=Status.OPEN,
        requester_id=user.id,
        created_at=now_utc(),
    )
    apply_due_dates(db, req)
    db.add(req)
    db.flush()
    audit.record(
        db,
        action="request.created",
        entity_type="service_request",
        entity_id=req.id,
        request_id=req.id,
        actor=user,
        http_request=http,
        details={"category": req.category.value, "priority": req.priority.value, "title": req.title},
    )
    db.commit()
    db.refresh(req)
    return req


def update_request(db: Session, user: User, req: ServiceRequest, data: RequestUpdate, http: Request | None):
    _check_version(req, data.version)
    _ensure_not_terminal(req)
    worker = can_work(user, req)
    is_requester = req.requester_id == user.id
    changes = data.model_dump(exclude_unset=True, exclude={"version"})
    if not changes:
        raise AppError("No changes supplied")

    if not worker:
        if not is_requester:
            raise PermissionDeniedError("You cannot edit this request")
        if req.status != Status.OPEN or req.assignee_id is not None:
            raise PermissionDeniedError("Requesters can only edit open, unassigned requests")

    diff = {}
    for field, value in changes.items():
        old = getattr(req, field)
        if old != value:
            diff[field] = {"from": getattr(old, "value", old), "to": getattr(value, "value", value)}
            setattr(req, field, value)
    if not diff:
        return req

    if "category" in diff and req.assignee is not None and req.assignee.department != req.category:
        # Moving queues: the current assignee no longer belongs to the owning department.
        diff["assignee_id"] = {"from": req.assignee_id, "to": None}
        req.assignee_id = None
    if "priority" in diff or "category" in diff:
        apply_due_dates(db, req)
        diff["resolution_due_at"] = {"to": req.resolution_due_at.isoformat()}

    audit.record(
        db,
        action="request.updated",
        entity_type="service_request",
        entity_id=req.id,
        request_id=req.id,
        actor=user,
        http_request=http,
        details={"changes": diff},
    )
    db.commit()
    db.refresh(req)
    return req


def change_status(db: Session, user: User, req: ServiceRequest, data: StatusChange, http: Request | None):
    _check_version(req, data.version)
    old = req.status
    new = data.status
    if new == old:
        raise InvalidTransitionError(f"Request is already {old.value}")
    if new not in allowed_transitions(user, req):
        raise InvalidTransitionError(
            f"Cannot move request from {old.value} to {new.value}",
            {"allowed": [s.value for s in allowed_transitions(user, req)]},
        )
    if new in NOTE_REQUIRED and not data.note:
        raise AppError(f"A note is required when moving a request to {new.value}", {"field": "note"})

    now = now_utc()
    _mark_first_response(req, user)
    # Staff picking up unassigned work become the assignee automatically.
    if (
        new in (Status.IN_PROGRESS, Status.RESOLVED)
        and req.assignee_id is None
        and can_work(user, req)
        and user.role in (Role.AGENT, Role.MANAGER)
        and user.department == req.category
    ):
        req.assignee_id = user.id
    if new == Status.RESOLVED:
        req.resolved_at = now
    elif old == Status.RESOLVED and new == Status.IN_PROGRESS:
        req.resolved_at = None  # reopened
    if new in TERMINAL:
        req.closed_at = now
    req.status = new

    if data.note:
        db.add(Comment(request_id=req.id, author_id=user.id, body=data.note, is_internal=False, created_at=now))
    audit.record(
        db,
        action="request.status_changed",
        entity_type="service_request",
        entity_id=req.id,
        request_id=req.id,
        actor=user,
        http_request=http,
        details={"from": old.value, "to": new.value, "note": data.note},
    )
    db.commit()
    db.refresh(req)
    return req


def assign(db: Session, user: User, req: ServiceRequest, data: AssignRequest, http: Request | None):
    _check_version(req, data.version)
    _ensure_not_terminal(req)
    if not can_work(user, req):
        raise PermissionDeniedError("You cannot assign this request")

    target: User | None = None
    if data.assignee_id is not None:
        target = db.get(User, data.assignee_id)
        if target is None or not target.is_active:
            raise AppError("Assignee not found or inactive", {"field": "assignee_id"})
        if target.role not in (Role.AGENT, Role.MANAGER) or target.department != req.category:
            raise AppError(
                f"Assignee must be an agent or manager in the {req.category.value} department", {"field": "assignee_id"}
            )

    if user.role == Role.AGENT:
        # Agents may only take a request themselves or release their own assignment.
        taking = target is not None and target.id == user.id
        releasing = target is None and req.assignee_id == user.id
        if not (taking or releasing):
            raise PermissionDeniedError("Agents can only assign requests to themselves")

    old = req.assignee_id
    new = target.id if target else None
    if old == new:
        return req
    req.assignee_id = new
    # Assignment is internal routing; it is not visible to the requester, so it is not a "first response".
    audit.record(
        db,
        action="request.assigned",
        entity_type="service_request",
        entity_id=req.id,
        request_id=req.id,
        actor=user,
        http_request=http,
        details={"from": old, "to": new, "to_name": target.full_name if target else None},
    )
    db.commit()
    db.refresh(req)
    return req


def add_comment(db: Session, user: User, req: ServiceRequest, data: CommentCreate, http: Request | None) -> Comment:
    _ensure_not_terminal(req)
    if data.is_internal and not can_work(user, req):
        raise PermissionDeniedError("Only service staff can add internal notes")
    comment = Comment(
        request_id=req.id, author_id=user.id, body=data.body, is_internal=data.is_internal, created_at=now_utc()
    )
    db.add(comment)
    if not data.is_internal:
        _mark_first_response(req, user)
    # Touch the request so its version/updated_at reflect the new activity.
    req.updated_at = now_utc()
    db.flush()
    audit.record(
        db,
        action="comment.added",
        entity_type="comment",
        entity_id=comment.id,
        request_id=req.id,
        actor=user,
        http_request=http,
        details={"internal": data.is_internal},
    )
    db.commit()
    db.refresh(comment)
    return comment


def visible_activity(user: User, req: ServiceRequest, entries):
    if can_work(user, req):
        return entries
    return [e for e in entries if not (e.details or {}).get("internal")]

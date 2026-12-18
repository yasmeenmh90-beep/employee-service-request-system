from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.errors import AppError, ConflictError, NotFoundError, PermissionDeniedError
from app.core.security import hash_password
from app.db.session import get_db
from app.models import Department, Role, User
from app.schemas import Page, UserCreate, UserOut, UserSummary, UserUpdate
from app.services import audit

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=Page[UserOut])
def list_users(
    role: Role | None = None,
    department: Department | None = None,
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(Role.ADMIN)),
):
    stmt = select(User)
    if role:
        stmt = stmt.where(User.role == role)
    if department:
        stmt = stmt.where(User.department == department)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(User.full_name.ilike(like) | User.email.ilike(like))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    items = db.scalars(stmt.order_by(User.full_name).offset((page - 1) * page_size).limit(page_size)).all()
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/assignable", response_model=list[UserSummary])
def assignable(
    category: Department,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(Role.AGENT, Role.MANAGER, Role.ADMIN)),
):
    """Active agents/managers of a department who can be assigned requests of that category."""
    if user.role != Role.ADMIN and user.department != category:
        raise PermissionDeniedError("You can only view staff of your own department")
    stmt = select(User).where(
        User.department == category, User.role.in_([Role.AGENT, Role.MANAGER]), User.is_active.is_(True)
    )
    return db.scalars(stmt.order_by(User.full_name)).all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(
    body: UserCreate, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.ADMIN))
):
    if db.scalar(select(User).where(func.lower(User.email) == body.email.lower())):
        raise ConflictError("A user with this email already exists", {"field": "email"})
    user = User(
        email=body.email.lower(),
        full_name=body.full_name,
        password_hash=hash_password(body.password),
        role=body.role,
        department=body.department,
    )
    db.add(user)
    db.flush()
    audit.record(
        db,
        action="user.created",
        entity_type="user",
        entity_id=user.id,
        actor=admin,
        http_request=request,
        details={
            "email": user.email,
            "role": user.role.value,
            "department": user.department.value if user.department else None,
        },
    )
    db.commit()
    db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    body: UserUpdate,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles(Role.ADMIN)),
):
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("User not found")
    changes = body.model_dump(exclude_unset=True)
    if user.id == admin.id and (changes.get("is_active") is False or changes.get("role", Role.ADMIN) != Role.ADMIN):
        raise AppError("You cannot deactivate or demote your own account")

    diff = {}
    for field, value in changes.items():
        if field == "password":
            user.password_hash = hash_password(value)
            diff["password"] = "changed"  # never log the value
            continue
        old = getattr(user, field)
        if old != value:
            setattr(user, field, value)
            diff[field] = {"from": getattr(old, "value", old), "to": getattr(value, "value", value)}
    if user.role in (Role.AGENT, Role.MANAGER) and user.department is None:
        raise AppError("Agents and managers must be assigned a department", {"field": "department"})
    if diff:
        audit.record(
            db,
            action="user.updated",
            entity_type="user",
            entity_id=user.id,
            actor=admin,
            http_request=request,
            details={"changes": diff},
        )
    db.commit()
    db.refresh(user)
    return user

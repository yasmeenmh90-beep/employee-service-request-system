from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.errors import NotFoundError
from app.db.session import get_db
from app.models import Role, SlaPolicy, User
from app.schemas import SlaPolicyOut, SlaPolicyUpdate
from app.services import audit

router = APIRouter(prefix="/sla-policies", tags=["sla"])


@router.get("", response_model=list[SlaPolicyOut])
def list_policies(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.scalars(select(SlaPolicy).order_by(SlaPolicy.category, SlaPolicy.response_hours)).all()


@router.put("/{policy_id}", response_model=SlaPolicyOut)
def update_policy(
    policy_id: int,
    body: SlaPolicyUpdate,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles(Role.ADMIN)),
):
    """Applies to requests created (or re-prioritised) after the change; existing due dates are kept."""
    policy = db.get(SlaPolicy, policy_id)
    if policy is None:
        raise NotFoundError("SLA policy not found")
    before = {"response_hours": policy.response_hours, "resolution_hours": policy.resolution_hours}
    policy.response_hours = body.response_hours
    policy.resolution_hours = body.resolution_hours
    audit.record(
        db,
        action="sla.updated",
        entity_type="sla_policy",
        entity_id=policy.id,
        actor=admin,
        http_request=request,
        details={
            "category": policy.category.value,
            "priority": policy.priority.value,
            "from": before,
            "to": body.model_dump(),
        },
    )
    db.commit()
    db.refresh(policy)
    return policy

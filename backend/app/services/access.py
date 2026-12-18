"""Role-based access rules for service requests (single source of truth for visibility)."""

from sqlalchemy import or_
from sqlalchemy.sql import Select

from app.models import Role, ServiceRequest, User

STAFF_ROLES = (Role.AGENT, Role.MANAGER, Role.ADMIN)


def is_staff(user: User) -> bool:
    return user.role in STAFF_ROLES


def can_view(user: User, req: ServiceRequest) -> bool:
    if user.role == Role.ADMIN or req.requester_id == user.id:
        return True
    if user.role == Role.AGENT:
        return req.category == user.department or req.assignee_id == user.id
    if user.role == Role.MANAGER:
        return req.category == user.department
    return False


def can_work(user: User, req: ServiceRequest) -> bool:
    """Staff who may process the request (change status, priority, add internal notes)."""
    if user.role == Role.ADMIN:
        return True
    if user.role == Role.AGENT:
        return req.category == user.department or req.assignee_id == user.id
    if user.role == Role.MANAGER:
        return req.category == user.department
    return False


def scope_query(stmt: Select, user: User) -> Select:
    """Restrict a SELECT over ServiceRequest to what the user may see."""
    if user.role == Role.ADMIN:
        return stmt
    own = ServiceRequest.requester_id == user.id
    if user.role == Role.AGENT:
        return stmt.where(or_(own, ServiceRequest.category == user.department, ServiceRequest.assignee_id == user.id))
    if user.role == Role.MANAGER:
        return stmt.where(or_(own, ServiceRequest.category == user.department))
    return stmt.where(own)


def queue_scope(stmt: Select, user: User) -> Select:
    """Scope for dashboards: department queue for staff, own requests for employees, all for admin."""
    if user.role == Role.ADMIN:
        return stmt
    if user.role in (Role.AGENT, Role.MANAGER):
        return stmt.where(ServiceRequest.category == user.department)
    return stmt.where(ServiceRequest.requester_id == user.id)

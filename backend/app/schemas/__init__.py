"""Pydantic request/response schemas. Input models forbid unknown fields and trim whitespace."""

from datetime import datetime
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator

from app.models import Department, Priority, Role, Status

T = TypeVar("T")

Str = Annotated[str, StringConstraints(strip_whitespace=True)]


class InputModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class OrmModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


def _not_null(v):
    """For PATCH bodies: a field may be left out, but not set to null when its column is required.
    (Pydantic does not validate defaults, so this only runs when the client sent the field.)"""
    if v is None:
        raise ValueError("must not be null")
    return v


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


# ---------- Auth ----------
class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: "UserOut"


class LoginRequest(InputModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


# ---------- Users ----------
class UserSummary(OrmModel):
    id: int
    full_name: str
    email: str
    role: Role
    department: Department | None


class UserOut(UserSummary):
    is_active: bool
    created_at: datetime


def _check_password(v: str) -> str:
    if len(v) < 8 or not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
        raise ValueError("Password must be at least 8 characters and contain letters and digits")
    return v


class UserCreate(InputModel):
    email: EmailStr
    full_name: Str = Field(min_length=2, max_length=120)
    password: str = Field(max_length=128)
    role: Role = Role.EMPLOYEE
    department: Department | None = None

    _pw = field_validator("password")(_check_password)

    @model_validator(mode="after")
    def _staff_need_department(self):
        if self.role in (Role.AGENT, Role.MANAGER) and self.department is None:
            raise ValueError("Agents and managers must be assigned a department")
        return self


class UserUpdate(InputModel):
    full_name: Str | None = Field(default=None, min_length=2, max_length=120)
    role: Role | None = None
    department: Department | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, max_length=128)

    _required = field_validator("full_name", "role", "is_active", "password")(_not_null)
    _pw = field_validator("password")(_check_password)


# ---------- SLA ----------
class SlaPolicyOut(OrmModel):
    id: int
    category: Department
    priority: Priority
    response_hours: int
    resolution_hours: int


class SlaPolicyUpdate(InputModel):
    response_hours: int = Field(gt=0, le=24 * 90)
    resolution_hours: int = Field(gt=0, le=24 * 365)

    @model_validator(mode="after")
    def _order(self):
        if self.resolution_hours < self.response_hours:
            raise ValueError("resolution_hours must be greater than or equal to response_hours")
        return self


# ---------- Requests ----------
class RequestCreate(InputModel):
    title: Str = Field(min_length=5, max_length=150)
    description: Str = Field(min_length=10, max_length=5000)
    category: Department
    priority: Priority = Priority.MEDIUM


class RequestUpdate(InputModel):
    """Partial update. `version` must match the stored value (optimistic locking)."""

    version: int = Field(ge=1)
    title: Str | None = Field(default=None, min_length=5, max_length=150)
    description: Str | None = Field(default=None, min_length=10, max_length=5000)
    priority: Priority | None = None
    category: Department | None = None

    _required = field_validator("title", "description", "priority", "category")(_not_null)


class StatusChange(InputModel):
    version: int = Field(ge=1)
    status: Status
    note: Str | None = Field(default=None, max_length=2000)


class AssignRequest(InputModel):
    version: int = Field(ge=1)
    assignee_id: int | None = Field(default=None, description="null to unassign")


class CommentCreate(InputModel):
    body: Str = Field(min_length=1, max_length=5000)
    is_internal: bool = False


class CommentOut(OrmModel):
    id: int
    body: str
    is_internal: bool
    created_at: datetime
    author: UserSummary


class SlaState(BaseModel):
    response_due_at: datetime
    resolution_due_at: datetime
    response_breached: bool
    resolution_breached: bool
    at_risk: bool  # less than 25% of the resolution window left and not yet resolved
    remaining_minutes: int | None  # to resolution deadline; None once resolved/closed


class RequestOut(OrmModel):
    id: int
    reference: str
    title: str
    description: str
    category: Department
    priority: Priority
    status: Status
    requester: UserSummary
    assignee: UserSummary | None
    created_at: datetime
    updated_at: datetime
    first_response_at: datetime | None
    resolved_at: datetime | None
    closed_at: datetime | None
    version: int
    sla: SlaState
    allowed_transitions: list[Status] = []


class RequestDetail(RequestOut):
    comments: list[CommentOut]


# ---------- Audit ----------
class ActivityOut(OrmModel):
    id: int
    action: str
    entity_type: str
    entity_id: int | None
    request_id: int | None
    details: dict
    created_at: datetime
    actor: UserSummary | None


# ---------- Dashboard ----------
class CountItem(BaseModel):
    key: str
    count: int


class AgentLoad(BaseModel):
    agent_id: int
    agent_name: str
    open_assigned: int
    breached: int


class DashboardOut(BaseModel):
    scope: str
    total: int
    open_backlog: int
    unassigned: int
    breached_open: int
    at_risk_open: int
    resolved_last_30d: int
    sla_compliance_pct: float | None
    avg_first_response_hours: float | None
    avg_resolution_hours: float | None
    by_status: list[CountItem]
    by_category: list[CountItem]
    by_priority: list[CountItem]
    agent_load: list[AgentLoad]
    created_per_day: list[CountItem]


TokenResponse.model_rebuild()

"""Request lifecycle state machine.

open ──► in_progress ◄──► on_hold
  │          │               │
  └──────────┴──► resolved ◄─┘ ──► closed (terminal)
                    │
                    └──► in_progress (reopen)
open / in_progress / on_hold ──► cancelled (terminal)
"""

from app.models import ServiceRequest, Status, User
from app.services.access import can_work

TRANSITIONS: dict[Status, set[Status]] = {
    Status.OPEN: {Status.IN_PROGRESS, Status.ON_HOLD, Status.RESOLVED, Status.CANCELLED},
    Status.IN_PROGRESS: {Status.ON_HOLD, Status.RESOLVED, Status.CANCELLED},
    Status.ON_HOLD: {Status.IN_PROGRESS, Status.RESOLVED, Status.CANCELLED},
    Status.RESOLVED: {Status.CLOSED, Status.IN_PROGRESS},
    Status.CLOSED: set(),
    Status.CANCELLED: set(),
}

# What a requester (non-staff on this request) may do themselves.
REQUESTER_TRANSITIONS: dict[Status, set[Status]] = {
    Status.OPEN: {Status.CANCELLED},
    Status.ON_HOLD: {Status.CANCELLED},
    Status.RESOLVED: {Status.CLOSED, Status.IN_PROGRESS},  # confirm or reopen
}

# Transitions that must carry an explanatory note.
NOTE_REQUIRED = {Status.ON_HOLD, Status.CANCELLED}

TERMINAL = {Status.CLOSED, Status.CANCELLED}


def allowed_transitions(user: User, req: ServiceRequest) -> list[Status]:
    allowed: set[Status] = set()
    if can_work(user, req):
        allowed |= TRANSITIONS[req.status]
    if req.requester_id == user.id:
        allowed |= REQUESTER_TRANSITIONS.get(req.status, set()) & TRANSITIONS[req.status]
    order = list(Status)
    return sorted(allowed, key=order.index)


def counts_as_response(user: User, req: ServiceRequest) -> bool:
    """A staff action on someone else's request counts as the SLA 'first response'."""
    return can_work(user, req) and req.requester_id != user.id

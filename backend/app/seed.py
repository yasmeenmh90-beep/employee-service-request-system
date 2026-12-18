"""Idempotent demo-data seeding: `python -m app.seed`.

Creates one user per role/department and a set of realistic requests with back-dated timestamps so the
dashboard and SLA indicators show meaningful values. All data is fictional.
"""

import random
from datetime import timedelta

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import ActivityLog, Comment, Department, Priority, Role, ServiceRequest, Status, User
from app.services.requests import now_utc
from app.services.sla import apply_due_dates

DEMO_PASSWORD = "Password123"

USERS = [
    ("admin@example.com", "Avery Admin", Role.ADMIN, None),
    ("it.manager@example.com", "Morgan IT-Manager", Role.MANAGER, Department.IT),
    ("it.agent@example.com", "Riley IT-Agent", Role.AGENT, Department.IT),
    ("it.agent2@example.com", "Jordan IT-Agent", Role.AGENT, Department.IT),
    ("hr.manager@example.com", "Casey HR-Manager", Role.MANAGER, Department.HR),
    ("hr.agent@example.com", "Taylor HR-Agent", Role.AGENT, Department.HR),
    ("fac.agent@example.com", "Quinn Facilities-Agent", Role.AGENT, Department.FACILITIES),
    ("employee@example.com", "Sam Employee", Role.EMPLOYEE, None),
    ("employee2@example.com", "Alex Employee", Role.EMPLOYEE, None),
]

SAMPLES = [
    (
        Department.IT,
        "Laptop will not boot after update",
        "My laptop shows a black screen after last night's OS update.",
    ),
    (Department.IT, "VPN disconnects every 10 minutes", "Remote VPN drops constantly when working from home."),
    (
        Department.IT,
        "Request access to finance shared drive",
        "I need read access to the Finance/Reports share for Q4 work.",
    ),
    (Department.IT, "New monitor for workstation", "Requesting a second 27-inch monitor for my desk."),
    (Department.IT, "Email not syncing on phone", "Corporate mail stopped syncing on my mobile since Monday."),
    (Department.HR, "Payslip shows incorrect overtime", "Overtime hours for November are missing from my payslip."),
    (Department.HR, "Update emergency contact details", "Please update my emergency contact to a new phone number."),
    (Department.HR, "Question about parental leave policy", "I would like details on parental leave eligibility."),
    (
        Department.HR,
        "Employment verification letter",
        "I need a letter confirming employment for a rental application.",
    ),
    (
        Department.FACILITIES,
        "Air conditioning not working in room 3B",
        "Meeting room 3B is very warm, the AC unit is off.",
    ),
    (Department.FACILITIES, "Broken chair at desk 42", "The chair at desk 42 has a broken gas lift."),
    (
        Department.FACILITIES,
        "Water leak near the pantry",
        "There is water pooling under the sink in the 2nd floor pantry.",
    ),
    (Department.FACILITIES, "Access card not opening level 4", "My access card no longer opens the level 4 doors."),
]


def run() -> None:
    db = SessionLocal()
    try:
        if db.scalar(select(User).limit(1)):
            print("Seed skipped: users already exist.")
            return
        rng = random.Random(42)
        users = {}
        for email, name, role, dept in USERS:
            u = User(
                email=email, full_name=name, role=role, department=dept, password_hash=hash_password(DEMO_PASSWORD)
            )
            db.add(u)
            users[email] = u
        db.flush()
        employees = [users["employee@example.com"], users["employee2@example.com"]]
        staff = {
            Department.IT: [users["it.agent@example.com"], users["it.agent2@example.com"]],
            Department.HR: [users["hr.agent@example.com"]],
            Department.FACILITIES: [users["fac.agent@example.com"]],
        }
        now = now_utc()
        for i, (cat, title, desc) in enumerate(SAMPLES * 2):
            created = now - timedelta(hours=rng.randint(1, 24 * 13))
            prio = rng.choice(list(Priority))
            req = ServiceRequest(
                title=title,
                description=desc,
                category=cat,
                priority=prio,
                status=Status.OPEN,
                requester_id=employees[i % 2].id,
                created_at=created,
                updated_at=created,
            )
            apply_due_dates(db, req)
            outcome = rng.choices(["open", "progress", "hold", "resolved", "closed"], [3, 3, 1, 2, 3])[0]
            agent = rng.choice(staff[cat])
            if outcome != "open":
                req.assignee_id = agent.id
                req.first_response_at = created + timedelta(minutes=rng.randint(10, 600))
                req.status = Status.IN_PROGRESS
            if outcome == "hold":
                req.status = Status.ON_HOLD
            if outcome in ("resolved", "closed"):
                elapsed = (now - created).total_seconds() / 3600
                req.resolved_at = min(
                    req.first_response_at + timedelta(hours=rng.uniform(0.5, max(1.0, min(elapsed, 100)))), now
                )
                req.status = Status.RESOLVED
                if outcome == "closed":
                    req.status = Status.CLOSED
                    req.closed_at = min(req.resolved_at + timedelta(hours=1), now)
            db.add(req)
            db.flush()
            db.add(
                ActivityLog(
                    actor_id=req.requester_id,
                    action="request.created",
                    entity_type="service_request",
                    entity_id=req.id,
                    request_id=req.id,
                    created_at=created,
                    details={"category": cat.value, "priority": prio.value, "title": title, "seed": True},
                )
            )
            if req.first_response_at:
                db.add(
                    Comment(
                        request_id=req.id,
                        author_id=agent.id,
                        created_at=req.first_response_at,
                        body="Thanks, we are looking into this.",
                    )
                )
        db.commit()
        print(f"Seeded {len(USERS)} users and {len(SAMPLES) * 2} requests. Demo password: {DEMO_PASSWORD}")
    finally:
        db.close()


if __name__ == "__main__":
    run()

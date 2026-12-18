"""Test fixtures.

Runs against in-memory SQLite by default (zero setup). Set TEST_DATABASE_URL to a PostgreSQL URL to run the
same suite against Postgres via the real Alembic migrations (this is how CI / the Docker stack is verified).
"""

import os

TEST_DB = os.environ.get("TEST_DATABASE_URL", "sqlite://")
os.environ["DATABASE_URL"] = TEST_DB
os.environ["ENVIRONMENT"] = "test"
os.environ["LOG_LEVEL"] = "WARNING"

from datetime import UTC, datetime  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.security import create_access_token, hash_password  # noqa: E402
from app.db.session import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Department, Priority, Role, SlaPolicy, User  # noqa: E402
from app.services.sla import DEFAULT_TARGETS  # noqa: E402

IS_PG = TEST_DB.startswith("postgres")
PASSWORD = "Password123"
PASSWORD_HASH = hash_password(PASSWORD)  # hash once: bcrypt is deliberately slow


def _seed_sla(session):
    for cat in Department:
        for prio, (resp, res) in DEFAULT_TARGETS.items():
            session.add(
                SlaPolicy(
                    category=cat, priority=prio, response_hours=resp, resolution_hours=res, updated_at=datetime.now(UTC)
                )
            )
    session.commit()


@pytest.fixture(scope="session")
def engine():
    if IS_PG:
        from alembic import command
        from alembic.config import Config

        get_settings.cache_clear()
        cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
        cfg.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "alembic"))
        eng = create_engine(get_settings().database_url)
        with eng.begin() as conn:
            conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
        command.upgrade(cfg, "head")  # the real migrations, including SLA seed + audit trigger
    else:
        eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(eng)
        with sessionmaker(bind=eng)() as s:
            _seed_sla(s)
    yield eng
    eng.dispose()


@pytest.fixture()
def db(engine):
    Session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    session = Session()
    yield session
    session.close()
    with engine.begin() as conn:
        if IS_PG:
            # TRUNCATE does not fire row-level triggers, so the append-only guard does not block cleanup.
            conn.execute(text("TRUNCATE comments, activity_logs, service_requests, users RESTART IDENTITY CASCADE"))
            conn.execute(text("TRUNCATE sla_policies RESTART IDENTITY"))
        else:
            for table in ("comments", "activity_logs", "service_requests", "users", "sla_policies"):
                conn.execute(text(f"DELETE FROM {table}"))
    with Session() as s:
        _seed_sla(s)


@pytest.fixture()
def client(db):
    def _get_db():
        yield db

    app.dependency_overrides[get_db] = _get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture()
def make_user(db):
    counter = {"n": 0}

    def _make(role: Role = Role.EMPLOYEE, department: Department | None = None, **kw) -> User:
        counter["n"] += 1
        u = User(
            email=kw.pop("email", f"user{counter['n']}@example.com"),
            full_name=kw.pop("full_name", f"User {counter['n']}"),
            password_hash=PASSWORD_HASH,
            role=role,
            department=department,
            **kw,
        )
        db.add(u)
        db.commit()
        db.refresh(u)
        return u

    return _make


def auth(user: User) -> dict:
    token, _ = create_access_token(str(user.id), user.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def actors(make_user):
    """A standard cast: two employees, IT agent x2, IT manager, HR agent, HR manager, admin."""
    return {
        "emp": make_user(Role.EMPLOYEE),
        "emp2": make_user(Role.EMPLOYEE),
        "it_agent": make_user(Role.AGENT, Department.IT),
        "it_agent2": make_user(Role.AGENT, Department.IT),
        "it_mgr": make_user(Role.MANAGER, Department.IT),
        "hr_agent": make_user(Role.AGENT, Department.HR),
        "hr_mgr": make_user(Role.MANAGER, Department.HR),
        "admin": make_user(Role.ADMIN),
    }


@pytest.fixture()
def new_request(client):
    def _create(user: User, category="IT", priority="medium", title="Laptop is not starting", **kw):
        body = {
            "title": title,
            "description": kw.pop("description", "The laptop does not power on at all."),
            "category": category,
            "priority": priority,
        }
        r = client.post("/api/v1/requests", json=body, headers=auth(user))
        assert r.status_code == 201, r.text
        return r.json()

    return _create


__all__ = ["auth", "PASSWORD", "Priority"]

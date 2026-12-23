from datetime import UTC, datetime, timedelta

import pytest

from app.core.config import get_settings
from app.models import ActivityLog, Department, Role
from tests.conftest import PASSWORD, auth


def test_login_success_returns_token_and_records_audit(client, db, make_user):
    u = make_user(Role.EMPLOYEE, email="Sam@Example.com")
    r = client.post("/api/v1/auth/login", json={"email": "sam@example.com", "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer" and body["user"]["id"] == u.id
    assert "password_hash" not in body["user"]
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.json()["email"] == "Sam@Example.com"
    assert db.query(ActivityLog).filter_by(action="auth.login", actor_id=u.id).count() == 1


def test_login_wrong_password_is_401_and_audited(client, db, make_user):
    make_user(email="a@example.com")
    r = client.post("/api/v1/auth/login", json={"email": "a@example.com", "password": "wrong-pass1"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"
    entry = db.query(ActivityLog).filter_by(action="auth.login_failed").one()
    assert entry.details == {"email": "a@example.com"}  # never the password


def test_unknown_email_gets_same_error_as_wrong_password(client):
    r = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "whatever1"})
    assert r.status_code == 401 and r.json()["error"]["message"] == "Invalid email or password"


def test_inactive_user_cannot_login_or_use_token(client, make_user):
    u = make_user(email="gone@example.com", is_active=False)
    assert (
        client.post("/api/v1/auth/login", json={"email": "gone@example.com", "password": PASSWORD}).status_code == 401
    )
    assert client.get("/api/v1/auth/me", headers=auth(u)).status_code == 401


def test_missing_and_invalid_tokens_rejected(client):
    assert client.get("/api/v1/requests").status_code == 401
    r = client.get("/api/v1/requests", headers={"Authorization": "Bearer not-a-jwt"})
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"


def test_oauth2_token_endpoint_for_swagger(client, make_user):
    make_user(email="sw@example.com")
    r = client.post("/api/v1/auth/token", data={"username": "sw@example.com", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["access_token"]


# ---------- user administration ----------
def test_admin_creates_user_and_duplicate_is_conflict(client, actors):
    body = {
        "email": "new.agent@example.com",
        "full_name": "New Agent",
        "password": "Secret123",
        "role": "agent",
        "department": "HR",
    }
    r = client.post("/api/v1/users", json=body, headers=auth(actors["admin"]))
    assert r.status_code == 201 and r.json()["department"] == "HR"
    body["email"] = "NEW.AGENT@example.com"
    r = client.post("/api/v1/users", json=body, headers=auth(actors["admin"]))
    assert r.status_code == 409


def test_user_validation_rules(client, actors):
    h = auth(actors["admin"])
    weak = {"email": "x@example.com", "full_name": "X Y", "password": "short", "role": "employee"}
    r = client.post("/api/v1/users", json=weak, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"
    no_dept = {"email": "x@example.com", "full_name": "X Y", "password": "Secret123", "role": "agent"}
    assert client.post("/api/v1/users", json=no_dept, headers=h).status_code == 422
    bad_email = {"email": "not-an-email", "full_name": "X Y", "password": "Secret123"}
    assert client.post("/api/v1/users", json=bad_email, headers=h).status_code == 422


def test_non_admin_cannot_manage_users(client, actors):
    for who in ("emp", "it_agent", "it_mgr"):
        assert client.get("/api/v1/users", headers=auth(actors[who])).status_code == 403


def test_admin_cannot_lock_themselves_out(client, actors):
    a = actors["admin"]
    r = client.patch(f"/api/v1/users/{a.id}", json={"is_active": False}, headers=auth(a))
    assert r.status_code == 400
    r = client.patch(f"/api/v1/users/{a.id}", json={"role": "employee"}, headers=auth(a))
    assert r.status_code == 400


def test_password_change_is_audited_without_value(client, db, actors):
    target = actors["emp"]
    r = client.patch(f"/api/v1/users/{target.id}", json={"password": "NewPass999"}, headers=auth(actors["admin"]))
    assert r.status_code == 200
    entry = db.query(ActivityLog).filter_by(action="user.updated").one()
    assert entry.details["changes"]["password"] == "changed"
    assert "NewPass999" not in str(entry.details)


def test_assignable_staff_is_department_scoped(client, actors):
    r = client.get("/api/v1/users/assignable", params={"category": "IT"}, headers=auth(actors["it_agent"]))
    ids = {u["id"] for u in r.json()}
    assert ids == {actors["it_agent"].id, actors["it_agent2"].id, actors["it_mgr"].id}
    assert (
        client.get("/api/v1/users/assignable", params={"category": "HR"}, headers=auth(actors["it_agent"])).status_code
        == 403
    )
    assert (
        client.get("/api/v1/users/assignable", params={"category": "IT"}, headers=auth(actors["emp"])).status_code
        == 403
    )


# ---------- sign-in throttling ----------
def _try_login(client, email, password="wrong-pass1", **kw):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password}, **kw)


def test_repeated_failed_logins_are_throttled_per_account(client, make_user):
    make_user(email="target@example.com")
    make_user(email="other@example.com")
    for _ in range(5):
        assert _try_login(client, "target@example.com").status_code == 401
    r = _try_login(client, "Target@example.com", PASSWORD)  # even the right password waits
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    assert 0 < int(r.headers["retry-after"]) <= 15 * 60 + 1
    assert _try_login(client, "other@example.com", PASSWORD).status_code == 200


def test_throttling_does_not_reveal_unknown_accounts(client):
    codes = [_try_login(client, "nobody@example.com").status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]


def test_successful_login_resets_the_failure_count(client, make_user):
    make_user(email="typo@example.com")
    for _ in range(2):
        assert [_try_login(client, "typo@example.com").status_code for _ in range(4)] == [401] * 4
        assert _try_login(client, "typo@example.com", PASSWORD).status_code == 200


def test_failures_expire_after_the_window(client, db, make_user):
    u = make_user(email="later@example.com")
    old = datetime.now(UTC) - timedelta(minutes=16)
    for _ in range(5):
        db.add(
            ActivityLog(
                action="auth.login_failed",
                entity_type="user",
                entity_id=u.id,
                created_at=old,
                details={"email": u.email},
            )
        )
    db.commit()
    assert _try_login(client, "later@example.com", PASSWORD).status_code == 200


def test_spoofed_forwarded_header_is_not_trusted(client, db):
    limit = get_settings().login_max_failures_per_ip
    for i in range(limit):
        r = _try_login(client, f"guess{i}@example.com", headers={"X-Forwarded-For": f"10.0.0.{i}"})
        assert r.status_code == 401
    assert _try_login(client, "one.more@example.com", headers={"X-Forwarded-For": "10.1.1.1"}).status_code == 429
    assert {e.ip_address for e in db.query(ActivityLog)} == {"testclient"}


# ---------- explicit nulls ----------
@pytest.mark.parametrize("field", ["full_name", "role", "is_active", "password"])
def test_null_for_a_required_user_field_is_rejected(client, actors, field):
    r = client.patch(f"/api/v1/users/{actors['emp'].id}", json={field: None}, headers=auth(actors["admin"]))
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == field


@pytest.mark.parametrize("field", ["title", "description", "priority", "category"])
def test_null_for_a_required_request_field_is_rejected(client, actors, new_request, field):
    req = new_request(actors["emp"])
    r = client.patch(
        f"/api/v1/requests/{req['id']}", json={"version": req["version"], field: None}, headers=auth(actors["emp"])
    )
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == field


def test_department_can_still_be_cleared(client, actors, make_user):
    u = make_user(Role.EMPLOYEE, Department.HR)
    r = client.patch(f"/api/v1/users/{u.id}", json={"department": None}, headers=auth(actors["admin"]))
    assert r.status_code == 200 and r.json()["department"] is None

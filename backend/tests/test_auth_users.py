from app.models import ActivityLog, Role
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

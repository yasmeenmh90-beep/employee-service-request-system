import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.conftest import IS_PG, auth


def test_health_and_ready(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/ready").json() == {"status": "ready"}


def test_request_id_header_round_trip(client):
    r = client.get("/health", headers={"X-Request-ID": "abc123"})
    assert r.headers["x-request-id"] == "abc123"
    assert client.get("/health").headers["x-request-id"]


def test_unknown_route_uses_error_envelope(client):
    r = client.get("/api/v1/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"


def test_production_refuses_default_secret():
    from app.core.config import Settings

    with pytest.raises(RuntimeError):
        Settings(environment="production").validate_for_production()
    with pytest.raises(RuntimeError):  # the placeholder older copies of .env.example shipped with
        Settings(
            environment="production", jwt_secret="replace-with-a-random-string-of-at-least-32-characters"
        ).validate_for_production()
    Settings(environment="production", jwt_secret="x" * 40).validate_for_production()


def test_database_url_normalisation():
    from app.core.config import Settings

    assert Settings(database_url="postgres://u:p@h/db").database_url == "postgresql+psycopg://u:p@h/db"


@pytest.mark.skipif(not IS_PG, reason="append-only trigger is PostgreSQL-specific")
def test_audit_table_is_append_only_in_postgres(client, db, actors, new_request):
    new_request(actors["emp"])
    with pytest.raises(DBAPIError, match="append-only"):
        db.execute(text("UPDATE activity_logs SET action = 'tampered'"))
    db.rollback()
    with pytest.raises(DBAPIError, match="append-only"):
        db.execute(text("DELETE FROM activity_logs"))
    db.rollback()


def test_unhandled_errors_return_500_envelope(client, actors, monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services import dashboard

    def boom(*a, **k):
        raise RuntimeError("kaboom")

    monkeypatch.setattr("app.api.routes.dashboard.build_dashboard", boom)
    with TestClient(app, raise_server_exceptions=False) as c:
        r = c.get("/api/v1/dashboard", headers=auth(actors["emp"]))
    assert r.status_code == 500
    assert r.json()["error"] == {
        "code": "internal_error",
        "message": "An unexpected error occurred",
        "details": None,
        "request_id": r.headers["x-request-id"],
    }
    assert dashboard  # imported module stays intact


def test_concurrent_update_raises_stale_data(engine, actors, new_request):
    """Two sessions load the same version; the second UPDATE must fail instead of silently overwriting."""
    from sqlalchemy.orm import Session
    from sqlalchemy.orm.exc import StaleDataError

    from app.models import Priority, ServiceRequest

    req = new_request(actors["emp"])
    s1, s2 = Session(engine), Session(engine)
    a, b = s1.get(ServiceRequest, req["id"]), s2.get(ServiceRequest, req["id"])
    a.priority = Priority.HIGH
    s1.commit()
    b.priority = Priority.LOW
    with pytest.raises(StaleDataError):
        s2.commit()
    s1.close()
    s2.close()

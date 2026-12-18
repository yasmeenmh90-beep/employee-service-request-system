from app.models import ActivityLog
from tests.conftest import auth


def test_internal_notes_hidden_from_requester(client, actors, new_request):
    req = new_request(actors["emp"])
    client.post(
        f"/api/v1/requests/{req['id']}/comments", json={"body": "Public reply"}, headers=auth(actors["it_agent"])
    )
    client.post(
        f"/api/v1/requests/{req['id']}/comments",
        json={"body": "Secret note", "is_internal": True},
        headers=auth(actors["it_agent"]),
    )
    emp_view = client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["emp"])).json()
    agent_view = client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["it_agent"])).json()
    assert [c["body"] for c in emp_view["comments"]] == ["Public reply"]
    assert [c["body"] for c in agent_view["comments"]] == ["Public reply", "Secret note"]
    emp_activity = client.get(f"/api/v1/requests/{req['id']}/activity", headers=auth(actors["emp"])).json()
    assert all(not a["details"].get("internal") for a in emp_activity)
    agent_activity = client.get(f"/api/v1/requests/{req['id']}/activity", headers=auth(actors["it_agent"])).json()
    assert len(agent_activity) == len(emp_activity) + 1


def test_employee_cannot_post_internal_note(client, actors, new_request):
    req = new_request(actors["emp"])
    r = client.post(
        f"/api/v1/requests/{req['id']}/comments", json={"body": "x", "is_internal": True}, headers=auth(actors["emp"])
    )
    assert r.status_code == 403


def test_empty_comment_rejected(client, actors, new_request):
    req = new_request(actors["emp"])
    r = client.post(f"/api/v1/requests/{req['id']}/comments", json={"body": "   "}, headers=auth(actors["emp"]))
    assert r.status_code == 422


def test_full_lifecycle_is_audited_in_order(client, db, actors, new_request):
    req = new_request(actors["emp"])
    rid = req["id"]

    def cur():
        return client.get(f"/api/v1/requests/{rid}", headers=auth(actors["it_mgr"])).json()["version"]

    client.post(
        f"/api/v1/requests/{rid}/assign",
        json={"version": cur(), "assignee_id": actors["it_agent"].id},
        headers=auth(actors["it_mgr"]),
    )
    client.patch(f"/api/v1/requests/{rid}", json={"version": cur(), "priority": "high"}, headers=auth(actors["it_mgr"]))
    client.post(
        f"/api/v1/requests/{rid}/status",
        json={"version": cur(), "status": "resolved"},
        headers=auth(actors["it_agent"]),
    )
    client.post(f"/api/v1/requests/{rid}/comments", json={"body": "Thanks!"}, headers=auth(actors["emp"]))

    entries = db.query(ActivityLog).filter_by(request_id=rid).order_by(ActivityLog.id).all()
    assert [e.action for e in entries] == [
        "request.created",
        "request.assigned",
        "request.updated",
        "request.status_changed",
        "comment.added",
    ]
    assert [e.actor_id for e in entries] == [
        actors["emp"].id,
        actors["it_mgr"].id,
        actors["it_mgr"].id,
        actors["it_agent"].id,
        actors["emp"].id,
    ]
    assert entries[2].details["changes"]["priority"] == {"from": "medium", "to": "high"}
    assert entries[3].details["from"] == "open" and entries[3].details["to"] == "resolved"
    assert all(e.ip_address for e in entries)


def test_audit_log_endpoint_admin_only_with_filters(client, actors, new_request):
    req = new_request(actors["emp"])
    assert client.get("/api/v1/audit-logs", headers=auth(actors["it_mgr"])).status_code == 403
    r = client.get(
        "/api/v1/audit-logs", params={"action": "request.", "request_id": req["id"]}, headers=auth(actors["admin"])
    )
    assert r.status_code == 200 and r.json()["total"] == 1
    assert r.json()["items"][0]["actor"]["id"] == actors["emp"].id


def test_no_endpoint_mutates_audit_records(client):
    """The API surface must not expose update/delete for the audit trail."""
    paths = client.get("/api/openapi.json").json()["paths"]
    for path, ops in paths.items():
        if "audit" in path:
            assert set(ops) <= {"get"}

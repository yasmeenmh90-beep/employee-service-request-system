from datetime import timedelta

from app.models import ServiceRequest
from app.services.sla import as_utc
from tests.conftest import auth


def test_create_request_computes_sla_due_dates(client, db, actors, new_request):
    body = new_request(actors["emp"], category="IT", priority="high")
    assert body["status"] == "open" and body["reference"] == f"SR-{body['id']:06d}"
    req = db.get(ServiceRequest, body["id"])
    assert as_utc(req.response_due_at) - as_utc(req.created_at) == timedelta(hours=4)
    assert as_utc(req.resolution_due_at) - as_utc(req.created_at) == timedelta(hours=24)
    assert body["sla"]["response_breached"] is False


def test_create_validation_errors_use_error_envelope(client, actors):
    h = auth(actors["emp"])
    r = client.post("/api/v1/requests", json={"title": "Hi", "description": "short", "category": "LEGAL"}, headers=h)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error" and err["request_id"]
    assert {d["field"] for d in err["details"]} == {"title", "description", "category"}


def test_unknown_fields_are_rejected(client, actors):
    body = {"title": "Valid title", "description": "Valid description text", "category": "IT", "status": "closed"}
    r = client.post("/api/v1/requests", json=body, headers=auth(actors["emp"]))
    assert r.status_code == 422  # cannot smuggle a status in at creation


def test_whitespace_only_title_is_rejected(client, actors):
    body = {"title": "      ", "description": "Valid description text", "category": "IT"}
    assert client.post("/api/v1/requests", json=body, headers=auth(actors["emp"])).status_code == 422


def test_visibility_rules(client, actors, new_request):
    it_req = new_request(actors["emp"], category="IT")
    hr_req = new_request(actors["emp"], category="HR")
    other = new_request(actors["emp2"], category="IT")

    def ids(user):
        return {r["id"] for r in client.get("/api/v1/requests", headers=auth(user)).json()["items"]}

    assert ids(actors["emp"]) == {it_req["id"], hr_req["id"]}
    assert ids(actors["emp2"]) == {other["id"]}
    assert ids(actors["it_agent"]) == {it_req["id"], other["id"]}
    assert ids(actors["hr_mgr"]) == {hr_req["id"]}
    assert ids(actors["admin"]) == {it_req["id"], hr_req["id"], other["id"]}
    # Invisible requests look like they do not exist (no ID probing).
    assert client.get(f"/api/v1/requests/{other['id']}", headers=auth(actors["emp"])).status_code == 404
    assert client.get(f"/api/v1/requests/{it_req['id']}", headers=auth(actors["hr_agent"])).status_code == 404


def test_filters_search_sort_and_pagination(client, actors, new_request):
    a = new_request(actors["emp"], category="IT", priority="low", title="Printer jam on floor two")
    b = new_request(actors["emp"], category="IT", priority="critical", title="Server room overheating")
    new_request(actors["emp"], category="HR", priority="medium", title="Payroll question here")
    h = auth(actors["admin"])

    r = client.get("/api/v1/requests", params={"category": "IT", "sort": "-priority"}, headers=h).json()
    assert [i["id"] for i in r["items"]] == [b["id"], a["id"]]
    r = client.get("/api/v1/requests", params={"q": "printer"}, headers=h).json()
    assert [i["id"] for i in r["items"]] == [a["id"]]
    r = client.get("/api/v1/requests", params={"q": a["reference"]}, headers=h).json()
    assert [i["id"] for i in r["items"]] == [a["id"]]
    r = client.get("/api/v1/requests", params={"page_size": 2, "page": 2}, headers=h).json()
    assert r["total"] == 3 and len(r["items"]) == 1
    r = client.get("/api/v1/requests", params={"status": ["open", "closed"], "unassigned": True}, headers=h).json()
    assert r["total"] == 3
    assert client.get("/api/v1/requests", params={"sort": "drop table"}, headers=h).status_code == 422
    assert client.get("/api/v1/requests", params={"page_size": 1000}, headers=h).status_code == 422


def test_requester_edits_only_while_open_and_unassigned(client, actors, new_request):
    req = new_request(actors["emp"])
    h = auth(actors["emp"])
    r = client.patch(
        f"/api/v1/requests/{req['id']}",
        json={"version": req["version"], "title": "Laptop dead after update"},
        headers=h,
    )
    assert r.status_code == 200 and r.json()["title"] == "Laptop dead after update"
    v = r.json()["version"]
    client.post(
        f"/api/v1/requests/{req['id']}/assign",
        json={"version": v, "assignee_id": actors["it_agent"].id},
        headers=auth(actors["it_agent"]),
    )
    cur = client.get(f"/api/v1/requests/{req['id']}", headers=h).json()
    r = client.patch(
        f"/api/v1/requests/{req['id']}", json={"version": cur["version"], "title": "Another new title"}, headers=h
    )
    assert r.status_code == 403


def test_priority_change_recomputes_due_dates(client, db, actors, new_request):
    req = new_request(actors["emp"], priority="low")
    r = client.patch(
        f"/api/v1/requests/{req['id']}",
        json={"version": req["version"], "priority": "critical"},
        headers=auth(actors["it_agent"]),
    )
    assert r.status_code == 200
    row = db.get(ServiceRequest, req["id"])
    db.refresh(row)
    assert as_utc(row.resolution_due_at) - as_utc(row.created_at) == timedelta(hours=4)


def test_category_change_moves_queue_and_unassigns(client, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    r = client.post(
        f"/api/v1/requests/{req['id']}/assign",
        json={"version": req["version"], "assignee_id": actors["it_agent"].id},
        headers=auth(actors["it_mgr"]),
    )
    r = client.patch(
        f"/api/v1/requests/{req['id']}",
        json={"version": r.json()["version"], "category": "HR"},
        headers=auth(actors["it_mgr"]),
    )
    assert r.status_code == 200 and r.json()["assignee"] is None
    assert client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["hr_agent"])).status_code == 200
    assert client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["it_agent"])).status_code == 404


def test_stale_version_is_rejected(client, actors, new_request):
    req = new_request(actors["emp"])
    first = client.patch(
        f"/api/v1/requests/{req['id']}",
        json={"version": req["version"], "priority": "high"},
        headers=auth(actors["it_agent"]),
    )
    assert first.status_code == 200
    stale = client.patch(
        f"/api/v1/requests/{req['id']}",
        json={"version": req["version"], "priority": "low"},
        headers=auth(actors["it_agent2"]),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["details"]["current_version"] == first.json()["version"]


def test_nonexistent_request_404(client, actors):
    r = client.get("/api/v1/requests/999999", headers=auth(actors["admin"]))
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"

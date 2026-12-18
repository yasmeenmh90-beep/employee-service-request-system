import pytest

from tests.conftest import auth


def status(client, user, req_id, new, note=None):
    cur = client.get(f"/api/v1/requests/{req_id}", headers=auth(user)).json()
    body = {"version": cur["version"], "status": new}
    if note:
        body["note"] = note
    return client.post(f"/api/v1/requests/{req_id}/status", json=body, headers=auth(user))


def test_happy_path_open_to_closed(client, actors, new_request):
    req = new_request(actors["emp"])
    r = status(client, actors["it_agent"], req["id"], "in_progress")
    assert r.status_code == 200
    body = r.json()
    assert body["assignee"]["id"] == actors["it_agent"].id  # auto-assigned on pickup
    assert body["first_response_at"] is not None
    r = status(client, actors["it_agent"], req["id"], "resolved", note="Reinstalled the driver.")
    assert r.json()["resolved_at"] is not None
    assert any(c["body"] == "Reinstalled the driver." for c in r.json()["comments"])
    r = status(client, actors["emp"], req["id"], "closed")  # requester confirms the fix
    assert r.status_code == 200 and r.json()["closed_at"] is not None
    assert r.json()["allowed_transitions"] == []


@pytest.mark.parametrize("target", ["in_progress", "resolved", "on_hold", "open"])
def test_closed_is_terminal(client, actors, new_request, target):
    req = new_request(actors["emp"])
    status(client, actors["it_agent"], req["id"], "resolved")
    status(client, actors["it_agent"], req["id"], "closed")
    r = status(client, actors["it_agent"], req["id"], target, note="x")
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_transition"


def test_employee_cannot_work_the_request(client, actors, new_request):
    req = new_request(actors["emp"])
    r = status(client, actors["emp"], req["id"], "in_progress")
    assert r.status_code == 409
    assert r.json()["error"]["details"]["allowed"] == ["cancelled"]


def test_requester_can_cancel_with_note_only(client, actors, new_request):
    req = new_request(actors["emp"])
    assert status(client, actors["emp"], req["id"], "cancelled").status_code == 400
    r = status(client, actors["emp"], req["id"], "cancelled", note="No longer needed")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    # Terminal: no more comments or edits.
    r = client.post(f"/api/v1/requests/{req['id']}/comments", json={"body": "hello"}, headers=auth(actors["emp"]))
    assert r.status_code == 409


def test_on_hold_requires_note(client, actors, new_request):
    req = new_request(actors["emp"])
    assert status(client, actors["it_agent"], req["id"], "on_hold").status_code == 400
    assert status(client, actors["it_agent"], req["id"], "on_hold", note="Waiting for parts").status_code == 200


def test_reopen_clears_resolution(client, actors, new_request):
    req = new_request(actors["emp"])
    status(client, actors["it_agent"], req["id"], "resolved")
    r = status(client, actors["emp"], req["id"], "in_progress")
    assert r.status_code == 200 and r.json()["resolved_at"] is None and r.json()["status"] == "in_progress"


def test_same_status_is_rejected(client, actors, new_request):
    req = new_request(actors["emp"])
    assert status(client, actors["it_agent"], req["id"], "open").status_code == 409


def test_other_department_staff_cannot_change_status(client, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    r = client.post(
        f"/api/v1/requests/{req['id']}/status",
        json={"version": req["version"], "status": "in_progress"},
        headers=auth(actors["hr_agent"]),
    )
    assert r.status_code == 404


def test_requester_own_comment_does_not_count_as_first_response(client, actors, new_request):
    req = new_request(actors["emp"])
    client.post(f"/api/v1/requests/{req['id']}/comments", json={"body": "Any update?"}, headers=auth(actors["emp"]))
    assert client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["emp"])).json()["first_response_at"] is None
    client.post(
        f"/api/v1/requests/{req['id']}/comments",
        json={"body": "Internal: checking", "is_internal": True},
        headers=auth(actors["it_agent"]),
    )
    assert client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["emp"])).json()["first_response_at"] is None
    client.post(f"/api/v1/requests/{req['id']}/comments", json={"body": "On it"}, headers=auth(actors["it_agent"]))
    assert client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["emp"])).json()["first_response_at"]


# ---------- assignment ----------
def assign(client, user, req_id, assignee_id):
    cur = client.get(f"/api/v1/requests/{req_id}", headers=auth(user)).json()
    return client.post(
        f"/api/v1/requests/{req_id}/assign",
        json={"version": cur["version"], "assignee_id": assignee_id},
        headers=auth(user),
    )


def test_manager_assigns_within_department(client, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    r = assign(client, actors["it_mgr"], req["id"], actors["it_agent2"].id)
    assert r.status_code == 200 and r.json()["assignee"]["id"] == actors["it_agent2"].id
    r = assign(client, actors["it_mgr"], req["id"], actors["hr_agent"].id)
    assert r.status_code == 400  # cross-department assignee
    r = assign(client, actors["it_mgr"], req["id"], actors["emp2"].id)
    assert r.status_code == 400  # employees cannot be assignees


def test_agent_can_only_take_or_release_own(client, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    assert assign(client, actors["it_agent"], req["id"], actors["it_agent2"].id).status_code == 403
    assert assign(client, actors["it_agent"], req["id"], actors["it_agent"].id).status_code == 200
    assert assign(client, actors["it_agent2"], req["id"], None).status_code == 403  # not theirs to release
    assert assign(client, actors["it_agent"], req["id"], None).status_code == 200


def test_employee_cannot_assign(client, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    assert assign(client, actors["emp"], req["id"], actors["it_agent"].id).status_code == 403


def test_inactive_staff_cannot_be_assigned(client, db, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    actors["it_agent2"].is_active = False
    db.commit()
    assert assign(client, actors["it_mgr"], req["id"], actors["it_agent2"].id).status_code == 400


def test_assignment_alone_is_not_a_first_response(client, actors, new_request):
    req = new_request(actors["emp"], category="IT")
    assert assign(client, actors["it_mgr"], req["id"], actors["it_agent"].id).status_code == 200
    assert client.get(f"/api/v1/requests/{req['id']}", headers=auth(actors["emp"])).json()["first_response_at"] is None

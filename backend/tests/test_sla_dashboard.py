from datetime import UTC, datetime, timedelta

from app.models import Department, Priority, ServiceRequest, Status
from app.services.sla import sla_state
from tests.conftest import auth

NOW = datetime(2026, 1, 10, 12, 0, tzinfo=UTC)


def make(status=Status.OPEN, created_h_ago=1, resp_h=4, res_h=24, first_response_h=None, resolved_h=None):
    created = NOW - timedelta(hours=created_h_ago)
    return ServiceRequest(
        status=status,
        created_at=created,
        response_due_at=created + timedelta(hours=resp_h),
        resolution_due_at=created + timedelta(hours=res_h),
        first_response_at=created + timedelta(hours=first_response_h) if first_response_h is not None else None,
        resolved_at=created + timedelta(hours=resolved_h) if resolved_h is not None else None,
    )


def test_sla_fresh_request_ok():
    s = sla_state(make(), NOW)
    assert not s["response_breached"] and not s["resolution_breached"] and not s["at_risk"]
    assert s["remaining_minutes"] == 23 * 60


def test_sla_response_breach_when_no_reply_in_time():
    assert sla_state(make(created_h_ago=5), NOW)["response_breached"]
    assert not sla_state(make(created_h_ago=5, first_response_h=2), NOW)["response_breached"]


def test_sla_at_risk_inside_last_quarter():
    s = sla_state(make(created_h_ago=20), NOW)  # 4h of 24h left (<25%)
    assert s["at_risk"] and not s["resolution_breached"]


def test_sla_resolution_breach_active_and_resolved_late():
    assert sla_state(make(created_h_ago=30), NOW)["resolution_breached"]
    late = make(status=Status.RESOLVED, created_h_ago=40, first_response_h=1, resolved_h=30)
    assert sla_state(late, NOW)["resolution_breached"]
    on_time = make(status=Status.CLOSED, created_h_ago=40, first_response_h=1, resolved_h=10)
    s = sla_state(on_time, NOW)
    assert not s["resolution_breached"] and s["remaining_minutes"] is None


def test_sla_cancelled_never_breaches():
    s = sla_state(make(status=Status.CANCELLED, created_h_ago=100), NOW)
    assert not s["response_breached"] and not s["resolution_breached"]


def test_sla_policy_update_admin_only_and_validated(client, actors, new_request):
    policies = client.get("/api/v1/sla-policies", headers=auth(actors["emp"])).json()
    assert len(policies) == 12
    p = next(x for x in policies if x["category"] == "HR" and x["priority"] == "low")
    url = f"/api/v1/sla-policies/{p['id']}"
    assert (
        client.put(url, json={"response_hours": 2, "resolution_hours": 10}, headers=auth(actors["hr_mgr"])).status_code
        == 403
    )
    assert (
        client.put(url, json={"response_hours": 10, "resolution_hours": 2}, headers=auth(actors["admin"])).status_code
        == 422
    )
    assert (
        client.put(url, json={"response_hours": 0, "resolution_hours": 2}, headers=auth(actors["admin"])).status_code
        == 422
    )
    r = client.put(url, json={"response_hours": 2, "resolution_hours": 10}, headers=auth(actors["admin"]))
    assert r.status_code == 200
    created = new_request(actors["emp"], category="HR", priority="low")
    assert created["sla"]["remaining_minutes"] in (599, 600)


def test_breached_filter(client, db, actors, new_request):
    req = new_request(actors["emp"])
    row = db.get(ServiceRequest, req["id"])
    row.resolution_due_at = datetime.now(UTC) - timedelta(hours=1)
    db.commit()
    new_request(actors["emp"])
    r = client.get("/api/v1/requests", params={"breached": True}, headers=auth(actors["it_agent"])).json()
    assert [i["id"] for i in r["items"]] == [req["id"]]
    assert r["items"][0]["sla"]["resolution_breached"]


def _insert(db, requester, category, priority, status, created_h_ago, res_h=24, resolved_after_h=None, assignee=None):
    now = datetime.now(UTC)
    created = now - timedelta(hours=created_h_ago)
    r = ServiceRequest(
        title="Seeded request",
        description="Seeded description",
        category=category,
        priority=priority,
        status=status,
        requester_id=requester.id,
        assignee_id=assignee.id if assignee else None,
        created_at=created,
        response_due_at=created + timedelta(hours=4),
        resolution_due_at=created + timedelta(hours=res_h),
        first_response_at=created + timedelta(hours=1),
        resolved_at=created + timedelta(hours=resolved_after_h) if resolved_after_h else None,
    )
    db.add(r)
    db.commit()
    return r


def test_dashboard_metrics_and_scoping(client, db, actors):
    emp, agent = actors["emp"], actors["it_agent"]
    _insert(db, emp, Department.IT, Priority.HIGH, Status.OPEN, created_h_ago=2)  # healthy
    _insert(db, emp, Department.IT, Priority.HIGH, Status.IN_PROGRESS, 30, assignee=agent)  # breached
    _insert(db, emp, Department.IT, Priority.HIGH, Status.IN_PROGRESS, 20, assignee=agent)  # at risk
    _insert(db, emp, Department.IT, Priority.HIGH, Status.CLOSED, 48, resolved_after_h=10, assignee=agent)  # met
    _insert(db, emp, Department.IT, Priority.HIGH, Status.RESOLVED, 48, resolved_after_h=30, assignee=agent)  # missed
    _insert(db, actors["emp2"], Department.HR, Priority.LOW, Status.OPEN, 1)

    d = client.get("/api/v1/dashboard", headers=auth(actors["it_mgr"])).json()
    assert d["scope"] == "IT department"
    assert d["total"] == 5 and d["open_backlog"] == 3 and d["unassigned"] == 1
    assert d["breached_open"] == 1 and d["at_risk_open"] == 1
    assert d["resolved_last_30d"] == 2 and d["sla_compliance_pct"] == 50.0
    assert d["avg_resolution_hours"] == 20.0 and d["avg_first_response_hours"] == 1.0
    assert {i["key"]: i["count"] for i in d["by_status"]}["in_progress"] == 2
    load = {a["agent_id"]: a for a in d["agent_load"]}
    assert load[agent.id]["open_assigned"] == 2 and load[agent.id]["breached"] == 1
    assert len(d["created_per_day"]) == 14

    admin = client.get("/api/v1/dashboard", headers=auth(actors["admin"])).json()
    assert admin["total"] == 6
    emp2 = client.get("/api/v1/dashboard", headers=auth(actors["emp2"])).json()
    assert emp2["scope"] == "my requests" and emp2["total"] == 1 and emp2["agent_load"] == []


def test_dashboard_empty_state(client, actors):
    d = client.get("/api/v1/dashboard", headers=auth(actors["emp"])).json()
    assert d["total"] == 0 and d["sla_compliance_pct"] is None and d["avg_resolution_hours"] is None

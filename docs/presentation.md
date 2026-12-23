# Presentation & Viva Guide

## 1. Slide outline (13 slides, about 10 minutes)

1. **Title.** Employee Service Request System.
2. **Problem.** Requests get lost in email and chat; nobody owns them.
3. **Users and success.** Four roles; the primary stakeholder is the department manager. Targets: no data leaks between roles, p95 under 300 ms at 20,000 requests, at least 85 % coverage.
4. **Architecture.** React → nginx → FastAPI → PostgreSQL; one access module; database-protected audit log.
5. **Workflow.** Open → In progress → Resolved → Closed, with on hold, reopen and cancel.
6. **Employee view.** New request form with the service target.
7. **Agent view.** Department queue with time left or overdue.
8. **Manager view.** Backlog, on-time rate and team workload.
9. **Key decision.** Version check so that nobody overwrites a colleague's change.
10. **Evidence.** 77 tests on PostgreSQL, 91 % coverage, 19 browser checks, requirement map.
11. **Performance.** All measured pages under 300 ms (p95) at 20,026 requests.
12. **Defects found and fixed.** Especially the first-response definition (testing §4, #4).
13. **Limits and next steps.** Known limits, roadmap and the 10× plan.

## 2. Demo script (about 6 minutes)

Start with a freshly seeded stack (`docker compose up --build`). Use two browser windows: a normal one and a private one.

| Step | Who | Action | What to point out |
|---|---|---|---|
| 1 | Employee | Sign in, open **New request**, submit empty | Inline validation; SLA target shown for the chosen priority |
| 2 | Employee | Create "Docking station not detecting monitors", IT, High | Reference `SR-…`, due dates, "on track" badge, activity entry |
| 3 | IT agent (2nd window) | Dashboard → Requests → *Unassigned* → open it → **Start work** | Auto-assigned; first response recorded; only valid actions shown |
| 4 | IT agent | Add an **internal note**, then **Mark resolved** with a summary | Internal note highlighted; resolution note becomes a public reply |
| 5 | Employee | Refresh the request | Internal note is **not visible**; **Confirm & close** or **Reopen** |
| 6 | IT manager | Dashboard | Breached and at-risk tiles, 30-day compliance, team workload → *View queue* |
| 7 | IT manager | Open a request in two tabs, change priority in both | Second tab gets a clear conflict message and reloads: no silent overwrite |
| 8 | Admin | SLA policies → change one; Audit log → filter `request.` | Every action has actor, time and diff; append-only |
| 9 | (optional) | `http://localhost:8000/api/docs` (local) | Self-documenting REST API; Authorize with a demo user |

## 3. Viva / interview answers (handbook §16)

**What problem does it solve, and how did you define success?**
Requests were scattered and untracked. Success means every request has an owner, a deadline and a complete history. I measured that with 6/6 required features mapped to tests, a 100 % pass rate on PostgreSQL, 91 % coverage, zero cross-role data leaks in tests, and p95 latency under 300 ms at 20k requests. In real use, the KPIs would be SLA compliance and time to first response, which the dashboard reports.

**Which decision had the biggest impact?**
Putting every business rule in a service layer, with one access-control module used by both single-object checks and list queries. The UI, the API and the tests all depend on the same rules, which is why the "allowed transitions" returned to the UI always match what the API accepts. A close second is optimistic locking: it prevents two agents silently overwriting each other, without locking rows.

**How did you validate quality?**
At four levels: 77 API-level tests run against real PostgreSQL through the real migrations (including a database-trigger test and a two-session race test), frontend unit tests and a strict TypeScript build, a 19-check browser test across four roles, and a latency benchmark at 20k rows. I also reviewed the dashboard output for plausibility, which caught a real metric bug that every test had passed.

**What edge cases, limitations and risks did you find?**
Edge cases include ID probing (returns 404), unknown fields, whitespace-only input, illegal transitions, concurrent edits, cross-department assignment, admin self-lock-out, and terminal requests (all listed in `requirements.md` §8). Limitations: wall-clock SLA with no pause on hold, no notifications, no SSO, and a JWT in `localStorage`. All are documented with fixes.

**What would change for 10× users or data?**
Stateless API replicas behind a load balancer, plus PgBouncer; trigram or full-text indexes for search (currently the slowest list query at 67 ms); cached or pre-aggregated dashboard metrics; monthly partitions for the audit table; a read replica for reporting. See `limitations-and-roadmap.md` §3.

**How would you explain it to a non-technical stakeholder?**
"It's a single front door for asking IT, HR or Facilities for help. You get a reference number and can see exactly who is working on it and when it's due. Managers see at a glance what is late and who is overloaded, and there is a permanent record of every action for accountability."

**Which part needed the most independent problem-solving?**
Diagnosing the dashboard anomaly where average first response was *longer* than average resolution. All tests passed, so the bug was in the definition, not the code: assignment was counted as a "response" although the requester never sees it. I traced it through the database, redefined first response as the first visible staff action, added a regression test and reseeded. A close second: the 500 errors were losing their request ID because of the order in which Starlette's middleware runs.

## 4. Portfolio material

**Resume bullet:**
Built a full-stack employee service-request portal (React/TypeScript, FastAPI, PostgreSQL, Docker) with 4-role access control, an SLA engine and an append-only audit trail. Delivered 77 automated tests on PostgreSQL at 91 % coverage and p95 < 210 ms at 20k requests.

**LinkedIn post (short):**
> For my Arrowstack full-stack internship I built an internal service desk. Employees raise IT, HR and Facilities requests, which are routed to the right team and tracked against SLA deadlines. Highlights: role-based access, optimistic locking against concurrent edits, an audit log the database itself won't let anyone modify, and role-scoped dashboards. My favourite lesson: every test was green, but a dashboard metric looked wrong, and the fix was in the *definition* of "first response", not the code. #FullStack #FastAPI #React #PostgreSQL

**Interview story (STAR):**
*Situation:* untracked internal requests. *Task:* build a reviewable, deployment-ready portal in four weeks. *Action:* designed the data model and state machine, put the rules in a tested service layer, added SLA tracking, an audit trail and dashboards, and validated with tests, a browser walkthrough and a benchmark. *Result:* every handbook requirement mapped to evidence, eight defects found and fixed during validation, and a project a mentor can run with one command.

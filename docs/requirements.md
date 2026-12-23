# Requirements & Scope

## 1. Problem statement

Employees raise IT, HR and facilities issues through email, chat and walk-ups. Requests get lost, nobody can see who owns them, and there is no evidence of response times. Managers cannot see backlog or SLA performance, and there is no reliable record of who changed what.

**Goal:** a single internal portal where an employee raises a request once. The request is routed to the right department, tracked against an agreed SLA, and fully auditable from creation to closure.

## 2. Stakeholders

| Stakeholder | Needs | Decision the system enables |
|---|---|---|
| **Employee (requester)** | Raise a request quickly, see status and replies, confirm or reopen a fix | "Is my issue being handled, and when?" |
| **Agent** (IT / HR / Facilities) | A department queue, ownership, internal notes, clear SLA deadlines | "What should I work on next?" (sort by due date, breached filter) |
| **Department manager** | Assign work, rebalance load, monitor breaches and compliance | "Who is overloaded? Are we meeting SLA?" |
| **Admin** | Manage users and roles, tune SLA targets, investigate the audit trail | "Who did what, when?" and "Are the targets right?" |

The **primary stakeholder** is the department manager, because the dashboard and SLA data directly support staffing and prioritisation decisions. The measurable benefit is a lower SLA-breach rate and a shorter time to first response.

## 3. Scope

**In scope (implemented)**
- Authentication (email + password → JWT) with four roles
- Request lifecycle: create, edit, assign, status workflow, comments and internal notes, cancel, reopen, close
- Department routing by category (IT, HR, FACILITIES) and per-department visibility
- SLA policies per category × priority, with due dates, breach and at-risk state, and admin editing
- Role-scoped dashboards with KPIs, breakdowns, 14-day trend and team workload
- Append-only audit log covering authentication, request, comment, user and SLA events
- REST API with OpenAPI docs, PostgreSQL with Alembic migrations, Docker Compose deployment, CI

**Out of scope (documented as future work)**
- Email/Slack notifications, file attachments, SSO/LDAP, business-hours SLA calendars, SLA pause while on hold, multi-tenant support, a native mobile app. See [limitations & roadmap](limitations-and-roadmap.md).

## 4. Inputs, outputs, constraints

| | |
|---|---|
| **Inputs** | Request title (5–150 characters), description (10–5000), category, priority; comments (1–5000); status changes with a note (required for *on hold* and *cancelled*); assignments; SLA hours; user records |
| **Outputs** | Request records with SLA state and allowed next actions; dashboards; activity timelines; audit-log queries |
| **Constraints** | Fictional or simulated data only. Passwords are bcrypt-hashed and never logged. No audit record can be edited or deleted through the application. Must run with one command (`docker compose up`). |

## 5. Business rules

1. **Visibility.** An employee sees only their own requests. An agent sees their department's queue plus anything assigned to them. A manager sees their department. An admin sees everything. Everyone sees requests they raised themselves.
2. **Workflow:** `open → in_progress ⇄ on_hold → resolved → closed`. Active requests can be `cancelled`. `resolved` can be reopened to `in_progress`. `closed` and `cancelled` are terminal: no further edits or comments.
3. **Requesters** can cancel while *open* or *on hold*, and can confirm (close) or reopen a *resolved* request. They can edit title, description, priority and category only while the request is open and unassigned.
4. **Assignment.** The assignee must be an active agent or manager in the request's department. Agents can only take a request themselves or release their own. Managers and admins can assign anyone eligible. Starting or resolving unassigned work auto-assigns it to the staff member doing it.
5. **SLA.** Due dates are computed from creation time plus the policy for (category, priority), and recomputed when priority or category changes. *First response* is the first public comment or status change by staff on someone else's request. Assignment and internal notes do not count, because the requester cannot see them. A request is *at risk* when less than 25 % of its resolution window remains.
6. **Concurrency.** Every mutation carries the `version` the client last saw. A stale version is rejected with **409**, so two agents cannot silently overwrite each other.
7. **Audit.** Every state change writes an activity record in the same database transaction as the change itself.

## 6. Success metrics

| Metric | Target | How it is measured |
|---|---|---|
| Core requirements implemented | 6 / 6 handbook features | Mapping in [testing & validation](testing-and-validation.md) §1 |
| Automated test pass rate | 100 % on PostgreSQL | `docs/evidence/backend-tests-postgres.txt` |
| Backend line coverage | ≥ 85 % | `docs/evidence/backend-tests-sqlite.txt` (achieved: 91 %) |
| Role isolation | 0 cross-department or cross-user leaks | Visibility and internal-note tests, browser smoke test |
| Audit completeness | 100 % of state-changing actions recorded | `test_full_lifecycle_is_audited_in_order` |
| List / dashboard latency at 20k requests | p95 < 300 ms | `docs/evidence/performance-benchmark.txt` (achieved: ≤ 206 ms) |
| Reproducibility | A mentor can run it from the README alone | Docker Compose plus a documented local path |
| Operational KPIs (once in real use) | SLA compliance ↑, first-response time ↓, breached backlog ↓ | Dashboard tiles, compared before and after adoption |

## 7. Acceptance criteria (handbook §13)

| Criterion | How it is satisfied |
|---|---|
| All core requirements completed and mapped to evidence | Feature table in the README; evidence matrix in `testing-and-validation.md` |
| Reproducible by a mentor | `docker compose up` or the local steps in the README; demo accounts; seed script |
| Quality checks documented, known issues disclosed | `testing-and-validation.md`, `limitations-and-roadmap.md` |
| Professionally organised and demo-ready | Consistent structure, screenshots, demo script in `presentation.md` |
| Intern can explain decisions, trade-offs, limitations | Architecture decision log in `architecture.md`; viva answers in `presentation.md` |

### Delivery checklist (handbook §11)

| Deliverable | Where |
|---|---|
| Source files | `backend/`, `frontend/` |
| Requirements and implementation documents | This file, `architecture.md`, `api.md` |
| Test and validation evidence | `testing-and-validation.md`, `evidence/`, `screenshots/` |
| README | `README.md` |
| Presentation or demo | `presentation.md` (outline, demo script, viva answers) |
| Version-controlled repository | Git history on GitHub |

## 8. Edge cases considered

| Edge case | Handling |
|---|---|
| Whitespace-only title or comment | Trimmed, then rejected (422) |
| Unknown JSON fields (e.g. smuggling `status` into create) | Rejected (422, `extra="forbid"`) |
| Request ID belonging to another user or department | 404, so the request's existence is not revealed |
| Two staff editing the same request at once | 409 conflict; the UI reloads the latest state and explains why |
| Illegal transition (e.g. closed → in progress) | 409 `invalid_transition` with the list of allowed transitions |
| Assigning to someone outside the department, an employee or an inactive user | 400 with a field-level message |
| Admin deactivating or demoting their own account | Rejected (prevents lock-out) |
| Category change moves the request to another queue | Assignee cleared if they belong to another department; SLA recomputed; the actor still receives the result |
| Commenting on closed or cancelled requests | 409 |
| Login with an unknown email | Same message and similar timing as a wrong password (no user enumeration) |
| Expired, forged or missing token; deactivated user | 401 |
| Unexpected server error | 500 envelope with a `request_id` for log correlation; no stack trace leaked |
| SLA policy with resolution < response, or 0 hours | 422 (schema) and a database CHECK constraint |
| Empty dashboard (new user) | Null metrics shown as "—", plus an empty-state prompt |

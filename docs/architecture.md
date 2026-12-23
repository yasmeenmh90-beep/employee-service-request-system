# Architecture

## 1. Overview

```mermaid
flowchart LR
  B[Browser<br/>React + TypeScript SPA] -- "HTTPS /api/v1 (JWT bearer)" --> N[nginx<br/>static files + reverse proxy]
  N --> A[FastAPI app<br/>uvicorn workers]
  A --> P[(PostgreSQL 16)]
  A -. JSON logs with request_id .-> L[stdout / log collector]
```

| Layer | Technology | Responsibility |
|---|---|---|
| Presentation | React 18, TypeScript, Vite, React Router | Role-aware screens, client-side validation, conflict handling |
| API | FastAPI, Pydantic v2 | HTTP contract, input validation, authentication dependency, error envelope |
| Domain services | Plain Python modules in `app/services` | Access rules, workflow state machine, SLA maths, audit, reporting |
| Persistence | SQLAlchemy 2.0, Alembic, psycopg 3 | ORM models, migrations, optimistic locking |
| Database | PostgreSQL 16 | Integrity (FKs, CHECKs, unique), indexes, append-only audit trigger |
| Delivery | Docker multi-stage builds, Compose, nginx, GitHub Actions | One-command start-up, health checks, CI |

The backend separates **input → processing → output → reporting**, as the handbook's implementation plan asks:
- **Input:** `schemas/` (Pydantic) validate and normalise every payload.
- **Processing:** `services/requests.py` applies all business rules. Routes contain no rules.
- **Output:** `services/requests.to_out()` builds the response, including the computed SLA state and the actions *this user* may take.
- **Reporting:** `services/dashboard.py` and the audit-log endpoint.

## 2. Data model

```mermaid
erDiagram
  users ||--o{ service_requests : "raises (requester_id)"
  users ||--o{ service_requests : "works (assignee_id)"
  service_requests ||--o{ comments : has
  users ||--o{ comments : writes
  service_requests ||--o{ activity_logs : "audited by"
  users ||--o{ activity_logs : "actor"
  sla_policies }o--|| service_requests : "category+priority → due dates"

  users { int id PK; string email UK; string role; string department; bool is_active }
  service_requests { int id PK; string title; string category; string priority; string status; datetime response_due_at; datetime resolution_due_at; datetime first_response_at; datetime resolved_at; int version }
  comments { int id PK; int request_id FK; int author_id FK; text body; bool is_internal }
  activity_logs { int id PK; int actor_id FK; string action; string entity_type; int request_id FK; json details; string ip_address; datetime created_at }
  sla_policies { int id PK; string category; string priority; int response_hours; int resolution_hours }
```

Notes:
- Enumerations are stored as `VARCHAR` with a `CHECK` constraint rather than native PostgreSQL enums, so adding a value is a simple migration.
- Indexes cover the hot filters: `status`, `category`, `assignee_id`, `requester_id`, `created_at`, `resolution_due_at`, and the audit `action`, `actor_id`, `request_id`, `created_at`.
- Audit foreign keys use `ON DELETE RESTRICT`, so deleting a user or request can never cascade into the audit trail. Users are deactivated, never deleted.
- Migration `0002` installs `trg_activity_logs_append_only`, which raises an exception on any `UPDATE` or `DELETE` of `activity_logs`. This protects the trail even from a bug or direct SQL access through the application's database role.

## 3. Request lifecycle

```mermaid
stateDiagram-v2
  [*] --> open
  open --> in_progress
  open --> on_hold: note required
  open --> resolved
  open --> cancelled: note required
  in_progress --> on_hold: note required
  in_progress --> resolved
  in_progress --> cancelled: note required
  on_hold --> in_progress
  on_hold --> resolved
  on_hold --> cancelled: note required
  resolved --> closed: requester confirms (or staff)
  resolved --> in_progress: reopen
  closed --> [*]
  cancelled --> [*]
```

The allowed transitions are computed per user (`workflow.allowed_transitions`) and returned with every request, so the UI renders only buttons that will succeed. The API still re-checks them.

## 4. Security design

| Concern | Control |
|---|---|
| Authentication | bcrypt password hashes. HS256 JWT (60 min default) with `sub` and `role`. The user is re-loaded on every request, so deactivation takes effect immediately. |
| Authorisation | `require_roles()` for admin endpoints. Per-object `can_view` / `can_work` checks. `scope_query()` applies the same rules to every list query, so the logic exists once. |
| Enumeration | Invisible objects return 404. Login gives an identical message for unknown email and wrong password, and compares against a dummy hash to equalise timing. |
| Input handling | Pydantic with `extra="forbid"`, length limits, enum validation. The ORM uses bound parameters (no string-built SQL). The sort field is allow-listed by regex. |
| Data exposure | Response models whitelist fields (no `password_hash`). Internal notes and their audit entries are filtered out for non-staff. Password changes are audited as `"changed"`, never their value. |
| Secrets | Read from the environment. In `ENVIRONMENT=production` the app refuses to start with the default or a short `JWT_SECRET`. `.env` is git-ignored. |
| Transport & headers | nginx adds `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`. Same-origin API means CORS is only needed in development. TLS is terminated by the hosting platform or a load balancer (see roadmap). |
| Container | The API runs as a non-root user in a slim image. Only the web port is published; PostgreSQL is reachable only on the Compose network. |

## 5. Design decisions & trade-offs

| # | Decision | Alternatives considered | Why |
|---|---|---|---|
| D1 | **FastAPI** for the REST API | Django REST Framework, Express | Typed request models give validation and OpenAPI docs for free; small and explicit for a one-month scope. |
| D2 | **Business rules in a service layer**, not in routes | Logic in route handlers | One place to test and reason about; routes stay thin; the same rules serve UI and API clients. |
| D3 | **Return 404 for forbidden objects** | 403 | Avoids revealing that a request ID exists in another department. |
| D4 | **Optimistic locking** (`version` + SQLAlchemy `version_id_col`) | Pessimistic `SELECT … FOR UPDATE`; last-write-wins | Agents often have a request open for minutes; locks would block. An explicit version check gives a friendly 409, and the ORM's `WHERE version = …` closes the race window atomically (tested in `test_concurrent_update_raises_stale_data`). |
| D5 | **Audit in the same transaction** as the change | Async event bus, DB-level CDC | Guarantees no change without its audit record, with no extra infrastructure. Plus a DB trigger for immutability. |
| D6 | **SLA state computed on read** from stored due dates | A background job flipping a `breached` flag | Always correct with no scheduler to run; due dates are indexed, so "breached" is a cheap range query. |
| D7 | **Wall-clock SLA hours** | Business-hours calendar, pause on hold | Simple and explainable for the MVP; documented as a limitation with a roadmap item. |
| D8 | **First response = visible staff action** | Any staff action, including assignment | Assignment is invisible to the requester. Found and fixed during validation (see testing §4). |
| D9 | **VARCHAR + CHECK enums** | Native PostgreSQL ENUM | Easier migrations; also lets the test suite run on SQLite. |
| D10 | **Tests run on SQLite by default, PostgreSQL in CI** | PostgreSQL only | Zero-setup local runs for a mentor; CI and the evidence run use real PostgreSQL through the real migrations. |
| D11 | **No UI component or chart library** | MUI, Chart.js | A small bundle (≈ 84 kB gzipped JS), full control over accessible markup, and fewer dependencies to audit. The only UI dependencies are two self-hosted variable fonts (Plus Jakarta Sans, JetBrains Mono), bundled so the app works offline. |
| D12 | **JWT stored in `localStorage`** | httpOnly cookie + CSRF token | Simpler for an internal SPA. The XSS exposure is acknowledged in the roadmap (move to httpOnly cookies). |

## 6. Observability & operations

- **Logs:** one JSON line per request with `request_id`, method, path, status and duration. Unhandled errors are logged with stack traces server-side only; the client receives the `request_id`.
- **Probes:** `/health` (process alive) and `/ready` (database reachable), used by the Docker `HEALTHCHECK` and Compose `depends_on`.
- **Start-up:** `docker-entrypoint.sh` runs `alembic upgrade head`, optionally seeds demo data, then starts uvicorn with 2 workers and proxy headers, so client IPs in the audit log are correct behind nginx.

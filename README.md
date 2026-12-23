# Employee Service Request System

An internal portal where employees raise **IT, HR and Facilities** requests. Requests are routed to the right department queue, and the system tracks them against **SLA targets**, keeps a **tamper-resistant audit trail**, and gives employees, agents, managers and admins dashboards scoped to their role.

> Arrowstack Full Stack Development Internship, Project 2 (Intermediate).
> Stack: **React + TypeScript · FastAPI (REST) · PostgreSQL + Alembic · JWT role-based access · Docker Compose**

| Dashboard (IT manager) | Request detail (IT agent) |
|---|---|
| ![Manager dashboard](docs/screenshots/08-manager-dashboard.png) | ![Request detail](docs/screenshots/06-request-detail-agent.png) |

---

## Features

| Handbook requirement | What is implemented |
|---|---|
| **Role-based access** | 4 roles: `employee`, `agent`, `manager`, `admin`. Visibility rules live in one module (`backend/app/services/access.py`). Requests a user may not see return **404**, not 403, so request IDs can't be probed. The UI hides navigation and actions per role, but the API is the authority. |
| **REST API integration** | Versioned `/api/v1` with 19 endpoints, OpenAPI/Swagger at `/api/docs`, pagination, filtering, search and sorting. The React app uses a typed client (`frontend/src/api`). |
| **Relational database with migrations** | PostgreSQL 16 with 5 tables, foreign keys, CHECK constraints and indexes. Two Alembic migrations: the schema, then SLA seed data plus an append-only trigger. Upgrade, downgrade and drift checks are verified. |
| **Validation & error handling** | Pydantic schemas reject unknown fields, trim whitespace and enforce lengths. Business rules cover the workflow state machine, required notes and assignee eligibility. Every error uses one envelope: `{"error": {code, message, details, request_id}}`. Optimistic locking returns **409** on concurrent edits. |
| **Audit-friendly activity records** | Every sign-in (including failed ones), request change, comment, user change and SLA change is written to `activity_logs` with actor, time, IP and a before/after diff. The table is **append-only**: no API endpoint changes it, and a PostgreSQL trigger blocks `UPDATE`/`DELETE`. |
| **Deployment-ready configuration** | 12-factor environment configuration, multi-stage Dockerfiles (non-root API user), Docker Compose with health checks, migrations on start-up, nginx reverse proxy, JSON logs with request IDs, `/health` and `/ready` probes, a production guard that rejects a weak `JWT_SECRET`, and GitHub Actions CI. |
| **Web UI** | React + TypeScript, light and dark themes, responsive down to phone width. A **command palette** (`Ctrl/⌘ K`, or `/`) finds requests and pages. Requests have a **table** and a **Kanban board**; cards move by drag-and-drop or a keyboard-friendly "Move to" menu, under the same workflow rules as the API. The request page shows a **progress stepper** and an **SLA ring**. Changes are confirmed with **toast notifications**. Rows and cards open a **preview drawer** with the status actions. Active filters show as removable **chips** and can be kept as **saved views**; the filtered list exports to **CSV**. Lists and request pages check for **other people's changes** every 30 s and offer a refresh. Dashboard tiles and charts link to the matching list, times read as "5 min ago" (full date on hover), and **keyboard shortcuts** (`?` for help, `N`, `G` then a letter) cover navigation. Dialogs keep keyboard focus inside them. |
| **SLA tracking & dashboards** | Response and resolution targets per category × priority (admin-editable). Each request shows on-track, at-risk, breached or met. Dashboards show backlog, breaches, at-risk count, 30-day compliance %, average response and resolution times, intake trend and team workload. |

---

## Quick start

### Option A: Docker Compose (full stack)

```bash
cp .env.example .env
```

Edit `.env` and set `POSTGRES_PASSWORD` and `JWT_SECRET` (it is empty on purpose, and the stack will not start without it). To generate a secret:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

```bash
docker compose up --build
```

Open **http://localhost:8080**. On start-up the backend applies the migrations and, while `SEED_DEMO_DATA=true`, loads fictional demo data.

### Option B: local development (no Docker)

Prerequisites: Python 3.12+, Node 20+, and a running PostgreSQL 14+.

```bash
createdb esr
```

```bash
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
```

```bash
export DATABASE_URL=postgresql://<user>:<password>@localhost:5432/esr
```

```bash
alembic upgrade head && python -m app.seed
```

```bash
uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```bash
cd frontend && npm install && npm run dev
```

Open **http://localhost:5173**. Vite proxies `/api` to port 8000. API docs: **http://localhost:8000/api/docs**.

### Demo accounts (password `Password123`, fictional data)

| Email | Role | Department |
|---|---|---|
| `employee@example.com`, `employee2@example.com` | employee | — |
| `it.agent@example.com`, `it.agent2@example.com` | agent | IT |
| `hr.agent@example.com` / `fac.agent@example.com` | agent | HR / Facilities |
| `it.manager@example.com` / `hr.manager@example.com` | manager | IT / HR |
| `admin@example.com` | admin | — |

---

## Running the checks

Backend tests on SQLite (zero setup):

```bash
cd backend && pytest --cov=app
```

The same suite against PostgreSQL, through the real migrations. Use a throwaway database, because the suite drops and recreates its schema:

```bash
cd backend && TEST_DATABASE_URL=postgresql://<user>:<password>@localhost:5432/esr_test pytest
```

Lint and formatting:

```bash
cd backend && ruff check . && ruff format --check .
```

Frontend unit tests, type-check and production build:

```bash
cd frontend && npm test && npm run build
```

Browser smoke test across all roles. It needs a running, freshly seeded stack and the `playwright` package:

```bash
cd frontend && BASE_URL=http://localhost:5173 node e2e/smoke.cjs
```

Latency benchmark against a running API:

```bash
API_BASE=http://localhost:8000/api/v1 python scripts/benchmark.py
```

Results from the last run are in [`docs/evidence/`](docs/evidence) and summarised in [Testing & validation](docs/testing-and-validation.md).

| Check | Result |
|---|---|
| Backend tests on PostgreSQL 16 | **77 passed** |
| Backend tests on SQLite | 76 passed, 1 skipped (PostgreSQL-only trigger test) |
| Backend line coverage | **91 %** (`app/seed.py` is not unit-tested) |
| Frontend unit tests / type-check / build | 18 passed / clean / clean |
| Browser smoke test (19 checks across 4 roles) | all passed, no console errors |
| Migrations: upgrade → downgrade → upgrade, drift check | clean, no drift |

---

## Project structure

```
backend/
  app/
    api/routes/       thin HTTP layer: auth, users, requests, sla, audit, dashboard
    services/         business rules: access.py (RBAC), workflow.py (state machine),
                      sla.py, requests.py, dashboard.py, audit.py
    models/           SQLAlchemy ORM models
    schemas/          Pydantic input/output models (validation)
    core/             config, security (bcrypt/JWT), error envelope, JSON logging
    seed.py           demo data
  alembic/versions/   0001 schema · 0002 SLA seed + append-only audit trigger
  tests/              77 API/service tests
frontend/
  src/api/            typed REST client + types
  src/pages/          Dashboard, Requests, New request, Request detail, SLA, Users, Audit
  e2e/smoke.cjs       Playwright walkthrough
docs/                 requirements, architecture, API, testing, roadmap, presentation
docker-compose.yml    db + backend + frontend (nginx)
```

## Documentation

- [Requirements & scope](docs/requirements.md): stakeholders, scope, success metrics, acceptance criteria
- [Architecture](docs/architecture.md): components, data model, workflow, security and design decisions
- [API reference](docs/api.md): endpoints, permissions and the error format
- [Testing & validation](docs/testing-and-validation.md): evidence mapped to the acceptance criteria
- [Limitations & roadmap](docs/limitations-and-roadmap.md): known gaps, scaling plan, next steps
- [Slides (PDF)](docs/presentation.pdf): project presentation
- [Presentation & viva guide](docs/presentation.md): demo script, slide outline, interview answers
- [Work log](docs/work-log.md): dated progress

## License

Internship portfolio project. All demo data is fictional.

## Author

Built by **Yasmeen Azmat Ali** as Project 2 of the Arrowstack Full Stack Development Internship · [GitHub](https://github.com/yasmeenmh90-beep)

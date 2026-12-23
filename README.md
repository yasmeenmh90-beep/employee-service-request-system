<div align="center">

# Employee Service Request System

**One internal portal for IT, HR and facilities requests: every request has an owner, a deadline and a history.**

[![CI](https://github.com/yasmeenmh90-beep/employee-service-request-system/actions/workflows/ci.yml/badge.svg)](https://github.com/yasmeenmh90-beep/employee-service-request-system/actions/workflows/ci.yml)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React_18-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker_Compose-2496ED?logo=docker&logoColor=white)

<sub>Arrowstack Full Stack Development Internship · Project 2 · All people and requests are fictional</sub>

[Run it](#run-it) · [Screenshots](#screenshots) · [Slides (PDF)](docs/presentation.pdf) · [Demo script](docs/presentation.md) · [Documentation](#documentation)

<img src="docs/screenshots/readme/dashboard.jpg" alt="IT manager dashboard with backlog, SLA breaches, compliance and average response time" width="900">

</div>

## What it does

Employees often ask for help by email, chat or at someone's desk. Requests get lost, nobody owns them, and managers can't show how fast the team responds. In this portal an employee raises a request once. It goes to the right department with a response and resolution target (SLA), and everyone involved can follow it until it is closed.

| Who | What they can do |
|---|---|
| **Employee** | Raise a request, see its deadline, reply, confirm the fix or reopen it |
| **Agent** (IT, HR or facilities) | Work through their department's queue, add internal notes, put on hold, resolve |
| **Manager** | Assign work, see the backlog, missed deadlines and team workload |
| **Admin** | Manage users and SLA targets, read the full audit log |

## Highlights

- **Private by role.** One access module decides who sees what, for single requests and for every list. A request you may not see returns 404, so its existence isn't revealed.
- **No silent overwrites.** Every request has a version number. If two people edit the same one, the second save gets a clear conflict message and the latest version.
- **SLA tracking.** Response and resolution targets for each department and priority, with on-track, at-risk, breached and met states.
- **Protected audit log.** Every change is recorded in the same transaction with the person, time and before/after values. A database trigger blocks edits and deletions.
- **Limited password guessing.** Five failed sign-ins pause an account for 15 minutes. The limit is shared by all API workers.
- **Measured performance.** With 20,026 requests in the database, 95% of responses stayed under 210 ms on every measured endpoint. → [results](docs/testing-and-validation.md#6-performance)
- **Tested.** 77 backend tests on real PostgreSQL (91% line coverage), 18 frontend tests and a 19-check browser walkthrough.

The interface also has a Kanban board, saved views, CSV export, a command palette (`Ctrl/⌘ K`), keyboard shortcuts (`?`), dark mode and a phone layout.

## Screenshots

| New request with its service target | Agent queue with time left or overdue |
|---|---|
| ![New request](docs/screenshots/readme/new-request.jpg) | ![Agent queue](docs/screenshots/readme/queue.jpg) |
| **Kanban board** | **Request with progress, SLA and conversation** |
| ![Kanban board](docs/screenshots/readme/board.jpg) | ![Request detail](docs/screenshots/readme/request.jpg) |
| **Preview drawer** | **Audit log** |
| ![Preview drawer](docs/screenshots/readme/preview-drawer.jpg) | ![Audit log](docs/screenshots/readme/audit-log.jpg) |

All screenshots are in [`docs/screenshots/`](docs/screenshots).

## How it works

```mermaid
flowchart LR
    B[Browser<br/>React + TypeScript] -->|/api/v1, JWT| N[nginx]
    N --> A[FastAPI<br/>routes → services]
    A --> P[(PostgreSQL 16<br/>Alembic migrations)]
```

```mermaid
stateDiagram-v2
    [*] --> open: employee raises a request
    open --> in_progress: agent starts work
    in_progress --> on_hold: note required
    on_hold --> in_progress
    in_progress --> resolved
    resolved --> closed: employee confirms
    resolved --> in_progress: reopened
    closed --> [*]
```

The diagram shows the usual path. Active requests can also be cancelled with a note. The full rules are in [architecture](docs/architecture.md#3-request-lifecycle).

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Python 3 (only to generate the secrets).

```bash
git clone https://github.com/yasmeenmh90-beep/employee-service-request-system.git
cd employee-service-request-system
```

Create `.env` from the example with a random database password and signing key. Do this once: a new password won't match an existing database.

```bash
python3 -c "import secrets, pathlib as p; t = p.Path('.env.example').read_text(); t = t.replace('change-me-db-password', secrets.token_hex(16)).replace('JWT_SECRET=\n', 'JWT_SECRET=' + secrets.token_urlsafe(48) + '\n'); p.Path('.env').write_text(t)"
```

```bash
docker compose up -d --build
```

| Open | For |
|---|---|
| http://localhost:8080 | The app |
| http://localhost:8080/api/docs | Interactive API docs |

Migrations and demo data load on the first start. Stop with `docker compose down`, or delete all data with `docker compose down -v`.

### Demo accounts

Password for all: `Password123`. The sign-in page also has buttons for four of them.

| Role | Email | Department |
|---|---|---|
| Employee | `employee@example.com`, `employee2@example.com` | |
| Agent | `it.agent@example.com`, `it.agent2@example.com` | IT |
| Agent | `hr.agent@example.com` | HR |
| Agent | `fac.agent@example.com` | Facilities |
| Manager | `it.manager@example.com` | IT |
| Manager | `hr.manager@example.com` | HR |
| Admin | `admin@example.com` | |

### Configuration

Set these in `.env`:

| Variable | Default | Effect |
|---|---|---|
| `POSTGRES_PASSWORD` | placeholder, change it | Database password |
| `JWT_SECRET` | none (required) | Signs sign-in tokens. Placeholders and values under 32 characters are refused. |
| `WEB_PORT` | `8080` | Port of the app. Change it, together with `CORS_ORIGINS`, if 8080 is in use. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `60` | How long a sign-in lasts |
| `SEED_DEMO_DATA` | `true` | Loads the demo users and requests. Set to `false` for real use. |

### Try this

1. Sign in as **Employee** and raise a high-priority IT request. The target times appear before you submit.
2. Sign in as the **IT agent**, start work on it, add an internal note and resolve it.
3. Go back to the **Employee**: the internal note isn't visible. Confirm the fix or reopen the request.
4. Sign in as the **IT manager** and open the same request in two tabs. Change the priority in both: the second change is refused.
5. Sign in as **Admin** and find every step in the audit log.

<details>
<summary><b>Run without Docker (local development)</b></summary>

Needs Python 3.12+, Node 20+ and PostgreSQL 14+.

```bash
# Database
createdb esr

# Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
export DATABASE_URL=postgresql://<user>:<password>@localhost:5432/esr
alembic upgrade head && python -m app.seed
uvicorn app.main:app --reload --port 8000    # http://localhost:8000/api/docs

# Frontend (second terminal)
cd frontend
npm install && npm run dev                   # http://localhost:5173
```
</details>

## Handbook requirements

| Requirement | Where it is |
|---|---|
| Role-based access | Four roles, checked by the API; rules in `backend/app/services/access.py` |
| REST API integration | 19 endpoints under `/api/v1`, used by every screen → [API reference](docs/api.md) |
| Relational database with migrations | PostgreSQL with 5 tables; 2 Alembic migrations, tested up and down |
| Validation and error handling | Unknown fields and `null` for required fields are refused; one error format with a request ID |
| Audit-friendly activity records | `activity_logs`, protected by a database trigger |
| Deployment-ready configuration | Docker Compose, health checks, non-root API user, JSON logs, CI |

The [evidence matrix](docs/testing-and-validation.md#1-requirement--evidence-matrix) links each one to its tests.

## Testing

```bash
cd backend && pytest --cov=app                  # SQLite, no setup needed
cd frontend && npm test && npm run build        # unit tests, type check, build
```

To run the backend suite on PostgreSQL, use a throwaway database, because the suite drops and recreates its schema:

```bash
cd backend && TEST_DATABASE_URL=postgresql://<user>:<password>@localhost:5432/esr_test pytest
```

| Check | Result |
|---|---|
| Backend tests on PostgreSQL 16 | 77 passed |
| Backend tests on SQLite | 76 passed, 1 skipped (PostgreSQL-only trigger test) |
| Backend line coverage | 91% |
| Frontend unit tests, type check, build | 18 passed, clean, clean |
| Browser walkthrough across 4 roles | 19 of 19 checks passed |
| Migrations up, down, up and drift check | Clean |

<details>
<summary><b>Other checks</b></summary>

```bash
# Lint and formatting
cd backend && ruff check . && ruff format --check .

# Browser walkthrough: needs a running, freshly seeded stack and the playwright package
cd frontend && BASE_URL=http://localhost:5173 node e2e/smoke.cjs

# Latency benchmark against a running API
API_BASE=http://localhost:8000/api/v1 python scripts/benchmark.py
```
</details>

[CI](.github/workflows/ci.yml) runs the backend checks, the frontend checks and a full Docker start-up on every push. Raw results are in [`docs/evidence/`](docs/evidence).

## Tech stack

| Layer | Choices |
|---|---|
| Backend | Python, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, PyJWT, bcrypt |
| Frontend | React 18, TypeScript (strict), Vite, React Router; no component or chart library |
| Data | PostgreSQL 16 (CHECK constraints, append-only trigger) |
| Infra | Docker Compose (PostgreSQL, API, nginx), GitHub Actions |
| Testing | pytest, Vitest, Playwright, Ruff |

<details>
<summary><b>Project structure</b></summary>

```
backend/
  app/
    api/routes/       thin HTTP layer: auth, users, requests, sla, audit, dashboard
    services/         business rules: access, workflow, sla, requests, dashboard,
                      audit, login_throttle
    models/           SQLAlchemy models
    schemas/          Pydantic input and output models
    core/             config, security, error format, JSON logging
    seed.py           demo data
  alembic/versions/   0001 schema, 0002 SLA seed and audit trigger
  tests/              77 tests
frontend/
  src/api/            typed REST client and types
  src/pages/          one file per screen
  src/components/     board, preview drawer, command palette and more
  e2e/smoke.cjs       Playwright walkthrough
scripts/              benchmark.py
docs/                 requirements, architecture, API, testing, roadmap, presentation
```
</details>

## Documentation

| Document | Contents |
|---|---|
| [Requirements](docs/requirements.md) | Stakeholders, scope, business rules, success metrics, edge cases |
| [Architecture](docs/architecture.md) | Components, data model, workflow, security, design decisions |
| [API reference](docs/api.md) | Endpoints, permissions, error format |
| [Testing and validation](docs/testing-and-validation.md) | Evidence for each requirement, defects found, performance |
| [Limitations and roadmap](docs/limitations-and-roadmap.md) | Known gaps, next steps, plan for 10× the load |
| [Work log](docs/work-log.md) | Dated progress |
| [Slides (PDF)](docs/presentation.pdf) | Project presentation |
| [Presentation guide](docs/presentation.md) | Demo script and viva answers |

## Limitations

- **SLA clock:** it runs through nights and weekends and doesn't pause while a request is on hold.
- **Notifications:** there are no emails or chat messages yet, so people check the portal for updates.
- **Attachments:** files can't be added to a request.
- **Sign-in:** local accounts only, with no single sign-on. The token is kept in `localStorage`, so this isn't ready for the public internet.

## Author

Built by **Yasmeen Azmat Ali** as Project 2 of the Arrowstack Full Stack Development Internship · [GitHub](https://github.com/yasmeenmh90-beep)

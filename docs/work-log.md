# Work Log

Dated record of progress. The table below maps the handbook's four-week plan to the artifacts in this repository. Log dates match the Git history.

| Week | Handbook focus | Repository artifacts to review / extend |
|---|---|---|
| 1 | Research, requirements, scope, setup, design | `docs/requirements.md`, `docs/architecture.md` (data model, workflow), `alembic/versions/0001` |
| 2 | Core implementation | `backend/app/services`, `backend/app/api/routes`, `frontend/src/pages` |
| 3 | Advanced work, testing, refinement, validation | `backend/tests`, `frontend/e2e`, `docs/testing-and-validation.md`, benchmark |
| 4 | Final QA, documentation, presentation, submission | `README.md`, `docs/presentation.md`, `docs/limitations-and-roadmap.md` |

## Log

| Date | Work done | Decisions / problems | Evidence |
|---|---|---|---|
| 2026-12-18 | First complete version: requirements, data model, API, frontend, tests, Docker and documentation | Optimistic locking for parallel edits; first response redefined after a dashboard figure looked wrong | Commit "Employee Service Request System: full-stack internship project"; `docs/testing-and-validation.md` §4 |
| 2026-12-18 | Interface redesign, command palette, Kanban board, progress stepper and SLA ring | No component library, to keep the bundle small | Screenshots 01 to 14 |
| 2026-12-18 | Preview drawer, filter chips, saved views, CSV export and keyboard shortcuts | Browser test extended to 19 checks | `docs/evidence/e2e-smoke.txt`, screenshots 15 and 16 |
| 2026-12-23 | Pre-submission fixes: sign-in limit, safer configuration, `null` values rejected, dependencies updated | Failed sign-ins are counted from the audit log, so the limit is shared by all API workers | `test_auth_users.py`; 77 tests on PostgreSQL |
| 2026-12-23 | Built and ran the full stack with Docker; prepared the presentation and corrected the documentation | | `docs/presentation.md` |

## Mentor review notes

| Date | Reviewer feedback | Action taken |
|---|---|---|
| | | |

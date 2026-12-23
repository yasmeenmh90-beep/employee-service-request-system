# Testing & Validation

Raw outputs of every run quoted here are in [`docs/evidence/`](evidence). Environment for the recorded runs: Python 3.13, PostgreSQL 16, Node 22, Chromium (Playwright), on a single Linux host.

## 1. Requirement → evidence matrix

| Handbook requirement | Automated evidence | Manual / browser evidence |
|---|---|---|
| Role-based access | `test_visibility_rules`, `test_non_admin_cannot_manage_users`, `test_agent_can_only_take_or_release_own`, `test_employee_cannot_assign`, `test_other_department_staff_cannot_change_status`, `test_assignable_staff_is_department_scoped`, `test_audit_log_endpoint_admin_only_with_filters`, `test_internal_notes_hidden_from_requester` | Smoke test: internal note hidden from employee; employee redirected from `/admin/users`, Users link hidden; screenshots 02, 04, 08, 09 |
| REST API integration | All 77 tests go through HTTP (FastAPI `TestClient`); `test_filters_search_sort_and_pagination`; `test_oauth2_token_endpoint_for_swagger` | Every UI screen uses the API; smoke test covers create, comment, status, assign, edit, admin |
| Relational DB with migrations | PostgreSQL suite runs on the **real Alembic migrations**; `test_audit_table_is_append_only_in_postgres`; `test_concurrent_update_raises_stale_data` | `lint-and-migrations.txt`: upgrade → downgrade → upgrade, then `alembic check` reports no drift |
| Validation & error handling | `test_create_validation_errors_use_error_envelope`, `test_unknown_fields_are_rejected`, `test_whitespace_only_title_is_rejected`, `test_user_validation_rules`, `test_sla_policy_update_admin_only_and_validated`, `test_stale_version_is_rejected`, `test_unknown_route_uses_error_envelope`, `test_unhandled_errors_return_500_envelope`, `test_closed_is_terminal` (×4) | Smoke test: client-side validation, wrong-password message, admin form errors, conflict message after a concurrent edit (screenshots 01, 03, 10) |
| Audit-friendly activity records | `test_full_lifecycle_is_audited_in_order` (action, actor, diff, IP), `test_login_wrong_password_is_401_and_audited`, `test_password_change_is_audited_without_value`, `test_no_endpoint_mutates_audit_records`, PostgreSQL trigger test | Audit-log screen (screenshot 12), per-request activity timeline (screenshot 06) |
| Deployment-ready configuration | `test_health_and_ready`, `test_request_id_header_round_trip`, `test_production_refuses_default_secret`, `test_database_url_normalisation` | `docker compose config` validates; the container entrypoint was executed against an empty PostgreSQL database (§5) |
| SLA tracking & dashboards | 5 pure SLA unit tests, `test_create_request_computes_sla_due_dates`, `test_priority_change_recomputes_due_dates`, `test_breached_filter`, `test_dashboard_metrics_and_scoping` (exact expected values), `test_dashboard_empty_state` | Dashboard screenshots 02, 04, 08, 09; SLA panel on the detail page |

## 2. Automated test results

| Suite | Command | Result |
|---|---|---|
| Backend on **PostgreSQL 16** | `TEST_DATABASE_URL=… pytest` | **77 passed** ([log](evidence/backend-tests-postgres.txt)) |
| Backend on SQLite | `pytest --cov=app` | 76 passed, 1 skipped (PostgreSQL-only trigger test) ([log](evidence/backend-tests-sqlite.txt)) |
| Backend coverage | | **91 %** of 1,129 statements. The main uncovered module is `app/seed.py` (demo data), which is exercised by the smoke test instead. |
| Lint / format | `ruff check`, `ruff format --check` | clean ([log](evidence/lint-and-migrations.txt)) |
| Frontend unit tests | `npm test` (Vitest) | 18 passed: SLA badge logic, duration and relative-time formatting, CSV escaping, list filter chips / saved-view keys / change detection, workflow progress stepper ([log](evidence/frontend-tests-build.txt)) |
| Frontend type-check and build | `npm run build` (`tsc` strict + Vite) | clean; 203 kB JS (64 kB gzipped) |

Tests per area (PostgreSQL run): workflow and assignment 17 · auth and users 26 · requests CRUD, visibility and filters 11 · SLA and dashboard 9 · operations and integrity 8 · comments and audit 6.

How isolation works: every test gets a clean database (SQLite: rows deleted; PostgreSQL: `TRUNCATE … RESTART IDENTITY`, which does not fire the row-level audit trigger), with the 12 default SLA policies reseeded.

## 3. Browser smoke test (end to end)

`frontend/e2e/smoke.cjs` drives Chromium against the real stack (Vite + FastAPI + seeded PostgreSQL) as four different users. Run three times in a row on a freshly seeded database: **19/19 checks passed each time, with no page errors or unexpected console errors** ([log](evidence/e2e-smoke.txt)).

1. A wrong password shows an error
2. The new-request form blocks invalid input on the client side
3. An employee creates a high-priority request and comments; no "internal note" option is offered
4. An IT agent starts work (auto-assigned, first response recorded), adds an internal note, and resolves with a summary
5. The employee cannot see the internal note
6. The employee confirms and closes the request
7. The IT manager assigns an unassigned request from a dropdown
8. Two tabs edit the same request: the second edit gets a 409, and the UI reloads and explains the conflict
9. The admin's user form shows field errors
10. The audit log is populated
11. The command palette (Ctrl+K) finds the Users page and navigates to it
12. On the Kanban board, the admin moves an open request to In progress with the "Move to" menu; a toast confirms it and the card changes column (screenshot 14)
13. The "Open backlog" dashboard tile opens the request list filtered to active statuses, shown as removable chips
14. The admin saves those filters as a view, removes one chip, and re-applies the saved view with one click
15. "Export CSV" downloads every matching request (all pages); the header and row count are checked against the list total
16. Clicking a row opens the preview drawer (screenshot 15); the admin puts the request on hold with a note from the drawer, a toast confirms it, and Esc closes the drawer
17. `?` opens the keyboard-shortcut help (screenshot 16), Esc closes it, and `G` then `D` goes to the dashboard
18. An employee is redirected away from admin pages, and the admin links are hidden
19. Mobile (iPhone 13 viewport) renders the request detail (screenshot 13)

Checked separately with a one-off Playwright script (not part of `smoke.cjs`, because it needs the 30-second poll to fire): after another session changes a request, the list and the request page show a "New activity · Refresh" banner, and Refresh loads the change; Tab stays inside the open command palette; the drawer opens from a board card and renders on a phone above the top bar.

## 4. Defects found during validation and fixed

Validation found real issues. Each fix is now covered by a regression test.

| # | Found by | Defect | Fix | Regression test |
|---|---|---|---|---|
| 1 | API test | A manager who moved a request to another department got **404 on their own successful update**: the response re-read the request through the visibility check, and the request had just left their queue. | Mutation endpoints reload without the visibility gate (`services.requests.reload`). | `test_category_change_moves_queue_and_unassigns` |
| 2 | API test | Unknown routes returned FastAPI's default `{"detail": …}`, not the error envelope (Starlette raises its own `HTTPException` base class). | Handler registered on `starlette.exceptions.HTTPException`. | `test_unknown_route_uses_error_envelope` |
| 3 | API test | Unhandled 500s lost the `X-Request-ID` header, because Starlette's outermost error middleware runs outside the request-ID middleware. | The request-context middleware catches unhandled errors and returns the envelope with the ID. | `test_unhandled_errors_return_500_envelope` |
| 4 | **Dashboard review** | Average first response (17.1 h) was *higher* than average resolution (14.3 h). Investigation showed that **assignment counted as the SLA first response**, even though the requester cannot see it. Old tickets assigned days later inflated the metric, while tickets picked up silently looked responsive. | Only public comments and status changes by staff count. After reseeding, the metrics are consistent (2.8 h vs 18.8 h). | `test_assignment_alone_is_not_a_first_response` |
| 5 | Data review | The seed script could produce a resolution before the first response, or a `closed_at` in the future. | Seed timestamps ordered and capped at "now". | n/a (seed data) |
| 6 | Screenshot review | On mobile, the header wrapped into three tall rows. | Responsive header: brand and user on one row, a scrollable nav below. | Screenshot 13 |
| 7 | Pre-submission review | Password guessing was unlimited, and the audit log trusted a client-supplied `X-Forwarded-For`. | Failed sign-ins are limited per account and per address, counted from the audit log; nginx overwrites the header. | `test_repeated_failed_logins_are_throttled_per_account`, `test_spoofed_forwarded_header_is_not_trusted` |
| 8 | Pre-submission review | `null` for a required field in a PATCH gave a 409 or 500. | Rejected with a 422. | `test_null_for_a_required_user_field_is_rejected`, `test_null_for_a_required_request_field_is_rejected` |

## 5. Deployment validation

| Check | Result |
|---|---|
| `docker compose config` with a generated `JWT_SECRET` | valid; refused while `JWT_SECRET` is empty |
| `docker-entrypoint.sh` syntax (`sh -n`) | valid |
| Container start-up sequence run locally against an **empty** PostgreSQL database: `alembic upgrade head` → seed → uvicorn, with `ENVIRONMENT=production`, a random secret and a `postgres://` URL | Both migrations applied; 9 users and 26 requests seeded; `/ready` → `{"status":"ready"}`; admin login returned a token |
| Production start with the default `JWT_SECRET` | Refused: `RuntimeError: JWT_SECRET must be set …` |
| `docker compose build` / `up` | **Not executed in the development environment (no Docker daemon available).** The CI workflow's `docker` job builds both images, boots the stack and smoke-tests login through nginx; run `docker compose up --build` locally to confirm. |

## 6. Performance

A sequential client measured the API against PostgreSQL holding **20,026 requests** (2 uvicorn workers, same host, 30 measured calls per case after 3 warm-ups). Script: `scripts/benchmark.py` ([log](evidence/performance-benchmark.txt)).

| Endpoint | p50 | p95 |
|---|---|---|
| `GET /requests` (admin, page 1) | 7.4 ms | 9.6 ms |
| `GET /requests?breached=true` (IT agent) | 12.4 ms | 14.5 ms |
| `GET /requests?sort=-priority` | 27.3 ms | 29.1 ms |
| `GET /requests?q=…` (free-text search) | 66.8 ms | 71.5 ms |
| `GET /dashboard` (IT manager, one department) | 64.4 ms | 140.1 ms |
| `GET /dashboard` (admin, all 20k) | 144.3 ms | 205.3 ms |

All cases met the p95 < 300 ms target. The slowest paths are free-text search (an unindexed `ILIKE` scan) and the all-department dashboard, which aggregates in a single request. The [roadmap](limitations-and-roadmap.md) lists the fixes: a `pg_trgm` index, and pre-aggregated or cached metrics. This is a single-client latency test, not a concurrency or load test.

## 7. Usability and accessibility checks (manual)

- Each SLA state uses a reserved status colour **plus an icon and a text label** (e.g. "■ Overdue 2h 0m"), so it never relies on colour alone.
- Dashboard bar charts are single-series with values labelled directly; the 14-day chart has hover and focus tooltips and a screen-reader table.
- Forms use visible labels, inline field errors and character counters. Destructive and blocking actions (cancel, on hold) require a reason.
- Only valid next actions are shown, so users are not offered buttons that would fail.
- Supports light and dark mode (`prefers-color-scheme`).
- Not done: a formal WCAG audit with assistive technology or user testing with real employees (see roadmap).

## 8. Known issues at submission

See [limitations & roadmap](limitations-and-roadmap.md) §1. None of them block the stated core requirements.

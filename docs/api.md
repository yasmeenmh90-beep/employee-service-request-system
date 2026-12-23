# API Reference

Base path: `/api/v1`. Interactive documentation (Swagger UI): **`/api/docs`**. Raw schema: `/api/openapi.json`.
In Swagger, click **Authorize** and sign in with a demo email and password; it uses the OAuth2 password flow at `/auth/token`.

All endpoints except login require `Authorization: Bearer <token>`.

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | JSON `{email, password}` → `{access_token, expires_in, user}` |
| POST | `/auth/token` | public | Same, as an OAuth2 form (for Swagger) |
| GET | `/auth/me` | any | Current user |
| GET | `/requests` | any (scoped) | List with filters: `status` (repeatable), `category`, `priority`, `assignee_id`, `mine`, `unassigned`, `breached`, `q` (title, description or `SR-000123`), `sort` (`[-]created_at`, `[-]updated_at`, `[-]resolution_due_at`, `[-]priority`), `page`, `page_size` (≤ 100) |
| POST | `/requests` | any | Create `{title, description, category, priority}` |
| GET | `/requests/{id}` | viewer | Detail with comments (internal notes only for staff) |
| PATCH | `/requests/{id}` | requester (open and unassigned) or staff | `{version, title?, description?, priority?, category?}` |
| POST | `/requests/{id}/status` | per workflow | `{version, status, note?}` (note required for `on_hold` and `cancelled`) |
| POST | `/requests/{id}/assign` | staff (agents: self only) | `{version, assignee_id \| null}` |
| POST | `/requests/{id}/comments` | viewer | `{body, is_internal}` (`is_internal` staff only) |
| GET | `/requests/{id}/activity` | viewer | Audit timeline for the request (internal entries hidden from non-staff) |
| GET | `/users` | admin | Paginated user list (`role`, `department`, `q`) |
| POST | `/users` | admin | Create user (password ≥ 8 characters with letters and digits; agents and managers need a department) |
| PATCH | `/users/{id}` | admin | Change name, role, department, active flag or password |
| GET | `/users/assignable?category=IT` | staff of that department, admin | Eligible assignees |
| GET | `/sla-policies` | any | All 12 policies |
| PUT | `/sla-policies/{id}` | admin | `{response_hours, resolution_hours}` |
| GET | `/audit-logs` | admin | Filter by `action` prefix, `actor_id`, `request_id`, `since`, `until`; paginated |
| GET | `/dashboard` | any (scoped) | KPIs and breakdowns for the caller's scope |
| GET | `/health`, `/ready` | public | Liveness and readiness (outside `/api/v1`) |

Every request response includes a computed `sla` object (`response_due_at`, `resolution_due_at`, `response_breached`, `resolution_breached`, `at_risk`, `remaining_minutes`) and `allowed_transitions`: the statuses *this caller* may move the request to.

## Error format

Every error, including 404 for unknown routes and 500s, has the same shape:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Request validation failed",
    "details": [{"field": "title", "message": "String should have at least 5 characters", "type": "string_too_short"}],
    "request_id": "5f0c9c…"
  }
}
```

| Status | `code` | Typical cause |
|---|---|---|
| 400 | `bad_request` | Business rule violated (e.g. missing note, ineligible assignee) |
| 401 | `unauthorized` | Missing, invalid or expired token; inactive user; bad credentials |
| 403 | `forbidden` | Authenticated but the role may not perform the action |
| 404 | `not_found` | Object does not exist **or is not visible to you** |
| 409 | `conflict` | Stale `version` (someone else changed the request), duplicate email, terminal request |
| 409 | `invalid_transition` | Status change not allowed (`details.allowed` lists the valid ones) |
| 422 | `validation_error` | Schema validation failed (`details` is per field) |
| 429 | `rate_limited` | Too many failed sign-ins; wait for the `Retry-After` seconds |
| 500 | `internal_error` | Unexpected; quote `request_id` when reporting |

## Example session

```bash
TOKEN=$(curl -s -X POST localhost:8000/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"employee@example.com","password":"Password123"}' | python -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')
```

```bash
curl -s -X POST localhost:8000/api/v1/requests -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"VPN keeps disconnecting","description":"Drops every ten minutes since Monday.","category":"IT","priority":"high"}'
```

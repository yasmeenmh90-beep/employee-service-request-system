# Limitations & Roadmap

## 1. Known limitations (honest disclosure)

| Area | Limitation | Impact | Mitigation today |
|---|---|---|---|
| SLA model | Wall-clock hours. The clock **does not pause while on hold** and ignores business hours and holidays. | Requests waiting on the requester can show as breached. | The on-hold reason is recorded and visible; the policy can be tuned per category × priority. |
| SLA policy changes | Apply to new or re-prioritised requests only; existing due dates are kept. | Retroactive target changes need a re-prioritisation. | Documented in the UI and API. |
| Notifications | No email, Slack or Teams messages on assignment, reply or breach. | Users must open the portal to see updates. | The dashboard's breached and at-risk tiles and the "SLA breached" filter. |
| Attachments | No file uploads (screenshots, documents). | Users describe issues in text. | n/a |
| Auth | Local accounts only (no SSO/LDAP). No refresh tokens (re-login after 60 min). No login rate limiting or lock-out. The JWT is kept in `localStorage` (XSS exposure). | Not ready for an internet-facing deployment as-is. | bcrypt, a short-lived token, a production secret guard, failed logins audited, no user enumeration. |
| Search | `ILIKE` substring scan. | ~67 ms at 20k requests; grows linearly. | Indexed filters cover most queue views. |
| Dashboard | Computed on every request; at-risk and averages are calculated in Python over the 30-day window. | ~144 ms (p50) for admin at 20k requests. | Department scoping keeps manager views cheaper. |
| Audit immutability | Enforced by trigger, but a database superuser could still drop the trigger. | Not tamper-proof against a malicious DBA. | Least-privilege DB role recommended (see roadmap). |
| Docker | The Compose stack was validated by config check and by running the entrypoint sequence, but the images were not built in the development environment (no Docker daemon). | Small risk of an image-build issue. | CI `docker` job builds and smoke-tests the stack. |
| Frontend tests | Unit tests cover formatting and SLA logic only; component behaviour is verified by the Playwright smoke script, which is not yet in CI. | UI regressions are caught later. | Smoke script in the repo; runs in about 15 s. |
| Accessibility | Built with accessible patterns, but no formal WCAG audit or screen-reader test. | Possible gaps for assistive-technology users. | Labels, focus states, text plus icon status, screen-reader table for the chart. |

## 2. Next improvements (prioritised)

1. **Notifications.** Email or Teams on assignment, public reply, resolution and at-risk, via an outbox table written in the same transaction as the change (no lost messages), drained by a worker.
2. **SLA pause on hold and business-hours calendars.** Store `paused_seconds` and compute due dates against a calendar per department.
3. **Auth hardening.** SSO (OIDC), httpOnly secure cookie sessions with CSRF protection, refresh tokens, login rate limiting (e.g. 5 attempts per minute per IP and account).
4. **Attachments.** Upload to object storage (S3-compatible) with size and type validation and virus scanning; store only metadata in PostgreSQL.
5. **Satisfaction survey on close (CSAT)**, plus request templates per category with dynamic fields (e.g. "asset tag" for IT hardware).
6. **Playwright tests in CI** against the Compose stack; component tests for the request detail page.

## 3. Scaling to 10× users and data (viva question)

| Pressure | Change |
|---|---|
| API throughput | The API is stateless (JWT), so add replicas behind the load balancer; size the uvicorn workers per CPU; add PgBouncer for connection pooling. |
| Search | `CREATE EXTENSION pg_trgm` plus a GIN trigram index on title and description, or PostgreSQL full-text search with a `tsvector` column. |
| Dashboard | Push the at-risk and average calculations into SQL; cache per scope for 30–60 s (Redis); for very large volumes, a materialised daily summary table refreshed on a schedule. |
| Audit table growth | Monthly range partitions on `created_at`; archive old partitions to cold storage; keep the append-only trigger on each partition. |
| Reads vs writes | Route dashboards and audit queries to a read replica. |
| Hot queues | Composite indexes such as `(category, status, resolution_due_at)` for the "my department's active work by due date" query. |
| Observability | Ship JSON logs to a central store; add Prometheus metrics (request latency, SLA breaches) and alerting. |

## 4. Production-readiness checklist

- [ ] TLS at the load balancer and HSTS; restrictive Content Security Policy in nginx
- [ ] Separate least-privilege database roles: the app role cannot `ALTER` or `DROP` and has no `TRUNCATE` on `activity_logs`
- [ ] Secrets from a secret manager (not `.env`); rotate `JWT_SECRET`
- [ ] Automated backups with tested restores; point-in-time recovery
- [ ] Data retention policy for audit and closed requests; privacy review of stored personal data
- [ ] Rate limiting and an account lock-out policy
- [ ] Dependency and image vulnerability scanning in CI (e.g. `pip-audit`, `npm audit`, Trivy)
- [ ] Monitoring and alerting on `/ready`, error rate and SLA-breach spikes

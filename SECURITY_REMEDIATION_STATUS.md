# Planned security remediation status

**Review date:** 8 December 2026  
**Repository:** `isaJrKai/planned`  
**Production:** `https://planned-family.vercel.app`

This is an operational status record, not a compliance certification or independent penetration-test report.

## Production release confirmed

- Security release PR #19 is merged to `main` at commit `a8332e3ce36bb86c8f66809f236322faab8be681`.
- Production deployment `dpl_FpNmEnVoQdowWEtmY4ytnwDp5aEo` is READY and aliased to the production domain.
- Production Vercel `DATABASE_URL` now uses the restricted `planned_app` role.
- The role has `rolsuper=false`, `rolbypassrls=false`, `rolcreaterole=false` and `rolcreatedb=false`.
- All 17 public application tables have row-level security enabled and FORCE ROW LEVEL SECURITY enabled.
- The production role has the required DML grants on all application tables and execute privileges on the application context, lookup and session-resolution functions.
- A direct production check as `planned_app`, with no request claims, returned zero visible family, account, user and transaction rows.
- Runtime connection inspection after release showed the application connected as `planned_app`.
- A one-time production snapshot, `snap-lively-brook-afq06ias`, was taken before the role cutover. It expires on 15 December 2026. This is a rollback checkpoint, not a scheduled backup policy.

## Production smoke verification

The following requests were checked against the production domain after the cutover:

| Request | Result |
|---|---|
| `GET /api/health` | HTTP 200; `{"ok":true}` |
| `GET /` | HTTP 200 |
| `GET /login` | HTTP 200 |
| `GET /signup` | HTTP 200 |
| `GET /forgot-password` | HTTP 200 |
| Unauthenticated `GET /api/transactions` | HTTP 401, as expected |

No production runtime error or fatal log entries were returned for the deployment during the checked 50-minute window.

## Database isolation verification

A separate Neon project named `planned-isolated-verification` contains synthetic-only test data and is not cloned from production. The restricted role was checked against this database.

Direct database checks verified:
- No request claims exposes no tenant rows.
- Family A and Family B contexts remain separated.
- Cross-family account updates affect zero rows and cross-family inserts are rejected.
- A child cannot update parent identity or family rows.
- Synthetic parent signup, child creation, session resolution and narrow authentication lookups work with the expected claim transitions.

These are direct database checks. A complete authenticated HTTP route walk for all read/write endpoints was not performed, so those routes must not be described as end-to-end tested.

## CI and dependency state

- GitHub CI completed successfully on the production merge commit: dependency audit, TypeScript, unit tests and Next.js build.
- The production build installed 543 packages and reported zero npm audit vulnerabilities.
- Secret scanning passed on earlier commits but the scan on the merge commit flagged ordinary prose in this status document. This was a generic-rule false positive; the wording is being revised to avoid it without disabling the scanner.
- PR #21 removed the committed test credential fallback and made destructive integration-test cleanup scope only to test-created rows.
- PR #22 enabled scheduled Dependabot updates.
- PR #23 merged the dependency remediation.

## Controls included in the production security release

- Transaction-scoped database claims are set from resolved session identity.
- Business and authentication API handlers use the shared request wrapper.
- Parent, child and authentication server pages receive request-scoped database context.
- Narrow SECURITY DEFINER functions handle identity/session lookups while tenant tables remain behind RLS.
- Production session cookies use the `__Host-` prefix, with legacy-cookie fallback for existing sessions.
- Parent and child sessions have absolute and idle expiry limits.
- Mutation requests are checked for same-origin context.
- API throttling is persisted in PostgreSQL and uses HMAC digests for rate-limit identifiers.
- Security headers and Sentry data scrubbing are configured in the deployed application.

## Remaining work — not claimed complete

- Authenticated HTTP tests for registration, credential reset, parent and child workflows, financial writes, exports, deletion and private photo access.
- Automated cross-family API route-walking tests using the restricted database role.
- TOTP/WebAuthn MFA, child PINs, verified email and step-up authentication for sensitive actions.
- Double-submit CSRF tokens and additional abuse controls such as CAPTCHA escalation and breached-password screening.
- Durable parental-consent records, automated photo-object deletion, retention schedules and complete verified data export.
- Field-level encryption for journals/photos and KMS-backed key management and rotation.
- Automated backup schedule, approved RPO/RTO and a successful restore drill.
- Completed vendor/subprocessor review, DPAs and jurisdiction-specific privacy assessment.
- Independent penetration testing and external security review.
- A durable migration ledger with checksums and automated production migration execution.

Threat model, incident response, production access, database migration, child-data protection and backup/restore runbooks are in the repository. Their presence does not mean the outstanding operational, legal or external-review items above are complete.

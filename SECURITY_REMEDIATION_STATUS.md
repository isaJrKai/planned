# Planned security remediation status

**Review date:** 8 December 2026  
**Repository:** `isaJrKai/planned`  
**Production:** `https://planned-family.vercel.app`

This document records implementation state, not a certification. A database migration being present does not mean the application is already running under the new security boundary.

## Production-confirmed controls

- The publicly committed Neon owner password was rotated and Vercel production's `DATABASE_URL` was updated. The old credential is still present in historical Git objects and needs a coordinated history rewrite.
- Gitleaks runs in GitHub Actions. The merged secret-scanning, rate-limit and dependency-automation changes passed their required checks.
- The second committed database credential and unsafe integration-test cleanup were removed in merged PR #21. Integration tests now require an explicit test database and destructive-test opt-in, and delete only rows created by that test run.
- API abuse throttling is backed by PostgreSQL rather than process-local memory. Rate-limit identifiers are HMAC digests; Vercel's edge-provided client IP is used. Login failures no longer lock an account, avoiding attacker-induced lockout.
- Mutation requests receive same-origin checks.
- A dedicated private Vercel Blob store is used for family photographs.
- Weekly Dependabot updates for npm and GitHub Actions are configured in merged PR #22.

## Database control verified; application rollout pending

PostgreSQL RLS with FORCE RLS is enabled on all 17 public application tables. The restricted `planned_app` role was verified directly against the production database:

- `rolsuper = false`, `rolbypassrls = false`, `rolcreaterole = false`, and `rolcreatedb = false`.
- All 17 public tables report both RLS enabled and FORCE RLS enabled.
- With no request/family context, the role sees zero family rows.
- Earlier direct restricted-role tests covered valid and unrelated family contexts, synthetic signup, parent-created child records, denied child operations against parent/family records, and narrow authentication lookups. Synthetic data was removed after testing.

**Important:** the live application still connects using the owner role, which bypasses RLS. Production `DATABASE_URL` has not been changed. Do not switch it to `planned_app` until isolated Preview runtime tests and the full route matrix pass.

## Branch-only work

PR #19 contains request-scoped identity claims, route/page context wrappers, policy-safe signup and child creation, restricted-role login resolution, session idle expiry, `__Host-` cookie handling, security headers, Sentry PII scrubbing and related database changes. Its latest Preview build is READY and GitHub CI, lockfile-sync and Gitleaks checks passed.

The branch-scoped Preview database variable uses `planned_app`, but it points to the **production Neon branch**. It is not a safe interactive test environment: do not use it for signup, login, writes, export, deletion or other actions that may change production data. HTTP route tests could not be completed from the current runner. A separate test database containing synthetic records only is required before runtime verification.

## Dependency remediation

The currently deployed `main` dependency set reported **26 npm audit findings: 13 moderate, 10 high and 3 critical** during the latest production build. PR #23 isolates the package and lockfile upgrades validated on the RLS branch; that branch's install reported zero vulnerabilities. PR #23 is open and its CI is still running; the dependency remediation is not yet live.

## Remaining release blockers

- Complete PR #23 CI and merge the dependency remediation after checks pass.
- Provision a genuinely isolated test database with synthetic data only, then point the RLS Preview at that database.
- Exercise login, signup, password recovery, parent/child page loads, money writes, export/delete, photo access and health checks against that isolated database.
- Add route-walking tests that verify cross-family reads and writes are blocked for every API route.
- Review and test the rollback plan before any production role cutover.

## Not yet implemented or verified

- TOTP 2FA, WebAuthn, child PINs, verified email and step-up authentication before financial and rule changes.
- Double-submit CSRF tokens, CAPTCHA escalation, breached-password screening and device-based abuse signals.
- Explicit parental consent records, deletion of photo blobs during account deletion, journal/photo retention automation and complete verified data export.
- KMS-backed encryption-key management and rotation; field-level encryption for journals and photos.
- Verified Sentry PII scrubbing on deployed requests and live security-header checks.
- Automated backup schedule, defined RPO/RTO and a completed restore drill.
- Complete subprocessor/DPA inventory and jurisdiction-specific compliance review.
- Independent penetration testing and external security review.

Threat model, incident response, production access, database migration, child-data protection and backup/restore runbooks are present in this branch; operational ownership, provider terms and external approvals still require confirmation.

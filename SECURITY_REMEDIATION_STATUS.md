# Planned security remediation status

**Review date:** 8 December 2026  
**Repository:** `isaJrKai/planned`  
**Production:** `https://planned-family.vercel.app`

This document records implementation state, not a certification. A database migration being present does not mean the application is already running under the new security boundary.

## Production-confirmed controls

- The publicly committed Neon owner password was rotated. Vercel production's `DATABASE_URL` was updated. The old credential is still present in historical Git objects and needs a coordinated history rewrite.
- Gitleaks is part of GitHub Actions and passed on the merged secret-scanning and rate-limit changes.
- API abuse throttling is backed by PostgreSQL rather than process-local memory. Rate-limit identifiers are HMAC digests; Vercel's edge-provided client IP is used. Login failures no longer lock an account, avoiding attacker-induced lockout.
- Mutation requests receive same-origin checks.
- A dedicated private Vercel Blob store is used for family photographs.
- PostgreSQL RLS policies with FORCE RLS have been applied to the tenant tables. The least-privilege `planned_app` role has no superuser or BYPASSRLS privileges.

## Database control verified; application rollout pending

The `planned_app` role was tested directly against the production database:

- With no family context it sees zero families.
- With one valid family context it sees only that family's data.
- With a different family context it sees zero rows.
- A synthetic parent/family/child creation and cleanup smoke test passed inside a transaction.

**Important:** the currently live application deployment still connects using the owner role, which bypasses RLS. The transaction-context implementation is under review in PR #19. Do not change production `DATABASE_URL` to `planned_app` until the latest application build and the full route test matrix pass.

## Branch-only work

The RLS branch currently includes transaction-scoped identity claims, route/page context wrappers, policy-safe sign-up and child creation, a restricted-role login resolver, session idle-expiry work, Sentry PII scrubbing, security response headers and package upgrades. These changes are not live until merged and deployed.

## Remaining release blockers

- Finish the npm audit remediation and commit the regenerated npm lockfile. The earlier audit reported 30 advisories (10 high, 3 critical); patched package versions have been selected, but the latest audit result is not yet verified.
- Obtain a READY Vercel Preview deployment. Preview builds are currently held by the Vercel Hobby build-rate limit.
- Exercise sign-in, sign-up, password recovery, parent and child page loads, transactions, goals, approvals, account export/delete and private photo routes using the restricted role.
- Only then switch production runtime `DATABASE_URL` to `planned_app`.

## Not yet implemented or verified

- TOTP 2FA, WebAuthn, child PINs, verified email, step-up authentication before financial and rule changes.
- Double-submit CSRF tokens, CAPTCHA escalation, breached-password screening and device-based abuse signals.
- Explicit parental consent records, deletion of photo blobs during account deletion, journal/photo retention policy and complete verified data export.
- KMS-backed encryption-key management and rotation; field-level encryption for journals and photos.
- Sentry PII scrub tests and deployed-header verification.
- Automated backup schedule, defined RPO/RTO and a completed restore drill.
- Complete subprocessor/DPA inventory and jurisdiction-specific compliance review.
- One-page threat model, incident runbook and access policy are maintained in this repository; operational ownership and external approvals remain to be confirmed.

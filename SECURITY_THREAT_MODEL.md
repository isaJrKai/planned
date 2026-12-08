# Planned threat model

**Version:** 1.0 draft · **Date:** 8 December 2026  
**Scope:** Planned web application, family/child accounts, family financial records, journal entries, profile photos, email delivery, monitoring and optional family-configured AI.

This is an engineering threat model, not an independent penetration-test report.

## Assets and security objectives

| Asset | Security objective |
|---|---|
| Family identity, parent and child profiles | Confidentiality, integrity, deletion rights |
| Accounts, balances, transaction ledger and approvals | Tenant isolation, integrity, idempotency, auditability |
| Children's journal entries, lesson history and photos | High privacy by default; parent/guardian controls; minimum retention |
| Session tokens, password hashes, reset tokens and future 2FA credentials | Confidentiality, rotation, revocation |
| Family-configured AI credentials | Secret storage, scoped use, rotation |
| Audit and security events | Integrity, restricted access, useful investigation trail |
| Database, Blob and deployment credentials | Least privilege and rapid revocation |

## System and trust boundaries

1. **Browser boundary:** parent/child browser, cookies, form data and uploaded images are untrusted.
2. **Application boundary:** Next.js routes and server components authenticate the session, resolve the active family and enforce role checks.
3. **Database boundary:** Neon PostgreSQL stores account and family data. RLS is intended as a second enforcement layer beneath route authorization.
4. **Object-storage boundary:** family images are in a private Vercel Blob store; read access must pass through an authenticated application route.
5. **Email boundary:** Resend delivers verification and password-reset links. Email delivery is a third-party disclosure.
6. **Monitoring boundary:** Sentry receives diagnostic events. It must not receive session tokens, request bodies, child journals, names, emails or other unnecessary personal data.
7. **AI boundary:** the parent can configure an external AI endpoint and credential. This is an additional processor boundary, not an internal component.

## Threat scenarios

| Threat | Principal attack path | Required control |
|---|---|---|
| Cross-family data disclosure | Missing `family_id` predicate, guessed identifiers, reused pooled DB session | Transaction-local verified claims, FORCE RLS, restricted non-BYPASSRLS role, route-walking isolation tests |
| Cross-family write | Client supplies another family's member/account/goal ID | Resolve all targets against authenticated family; RLS INSERT/UPDATE/DELETE checks |
| Session theft/replay | XSS, stolen cookie, logs or browser compromise | Host-only Secure HttpOnly cookie, short expiry, idle expiry, session revocation, CSP, no token logging |
| CSRF | Cross-origin mutation with an ambient cookie | SameSite policy, same-origin checks, Fetch Metadata and double-submit token |
| Credential stuffing | Repeated login attempts across accounts and IPs | Distributed IP limits, generic errors, breached-password screening, MFA and escalation |
| Account denial of service | Attacker deliberately triggers account lockout | Do not lock the account based on attacker-supplied failures; throttle at IP/device boundaries |
| Child-data exposure | Overbroad parent/child API, analytics, monitoring or AI | Purpose limitation, high-privacy defaults, redaction, field-level controls and consent records |
| Malicious image upload | Crafted files, oversized body, private object path guessing | MIME/signature/size checks, random object keys, private storage, authorization before streaming |
| Secret compromise | Public source, CI output, logs or overprivileged role | Secret scanning, short-lived or rotated credentials, encrypted environment, least privilege |
| Supply-chain compromise | Vulnerable or compromised npm package/action | Pinned actions, dependency automation, lockfile, audit gate, patch cadence |
| Data destruction/ransomware | Malicious or erroneous privileged DB operation | Restricted runtime role, independent backups, restore testing, immutable audit trail |
| AI data leakage | Child name, journal or financial context sent to configured third-party endpoint | Minimize context, block identifiable child data unless lawful basis and processor terms are approved |

## Existing controls

- Financial writes use integer amounts and idempotency keys.
- The API uses family/member authorization helpers and server-side role checks.
- Private photo reads are served through authenticated application routes.
- Gitleaks and PostgreSQL-backed rate limiting are live.
- RLS is applied to the production database and has passed direct restricted-role isolation tests.
- The new request-scoped RLS integration is still a branch. Production currently connects as the owner role and therefore bypasses RLS.

## Residual risks / assumptions

- The RLS policies rely on transaction-local custom PostgreSQL settings populated by trusted server code. This protects against accidental missing tenant predicates; it is not a substitute for preventing arbitrary SQL execution by the application role.
- No independent penetration test has been completed.
- The old rotated database credential remains in Git history until that history is rewritten.
- 2FA, step-up authentication, verified email, child PINs, WebAuthn and double-submit CSRF are not yet verified as implemented.
- Sentry redaction and response headers are branch-only pending tests and deployment verification.
- Field-level encryption of journals/photos, external KMS integration and a tested backup/restore process remain open.
- Vendor contract status, data residency, subprocessor terms and international transfer mechanisms have not yet been independently confirmed.

## Security acceptance criteria

A security reviewer should not close the tenant-isolation risk until:

1. The runtime DB user has `rolsuper = false` and `rolbypassrls = false`.
2. Every authenticated route executes within a transaction carrying server-resolved family/user/member/session claims.
3. Direct SQL tests show no visibility without a family context and no visibility across two distinct family contexts.
4. Route-walking tests verify reads and writes across members, accounts, transactions, goals, journals, photos, approvals, exports and deletes.
5. Parent-only and child-only actions are tested with positive and negative cases.
6. Production smoke tests pass after changing the runtime role, with rollback ready.

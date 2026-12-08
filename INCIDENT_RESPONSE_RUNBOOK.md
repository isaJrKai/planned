# Planned incident response runbook

**Status:** operational draft; owner and backup responders must be assigned before claiming full readiness.

## 1. Incident classes

- **SEV-1:** suspected cross-family disclosure, child-data exposure, compromised production database credential, unauthorized ledger mutation, or widespread account/session compromise.
- **SEV-2:** credential stuffing, repeated abuse, unauthorized account access without confirmed cross-tenant exposure, or material degradation of authentication/financial functions.
- **SEV-3:** isolated service failure, non-sensitive data issue or contained operational defect.

## 2. First response

1. Record UTC time, reporter, affected environment, observed behavior and evidence location.
2. Assign one incident lead. Do not allow multiple people to make conflicting production changes.
3. Preserve relevant Vercel deployment/build logs, Neon audit/connection events, GitHub Actions runs, Sentry events and application audit rows.
4. Do not copy child journal text, photos, passwords, cookies or full database records into chat, issue trackers or incident notes.
5. Determine whether the incident is ongoing, the affected families/records, the earliest known time, and whether an external processor received data.

## 3. Containment playbooks

### Suspected database credential exposure
- Treat the credential as compromised immediately.
- Rotate the affected Neon role password.
- Update the matching Vercel encrypted environment variable.
- Create and verify a fresh production deployment before assuming the application uses the new credential.
- Review Git history, workflow logs, deployment logs and access activity. A source deletion alone does not remove historic Git objects.
- Revoke the compromised role or credential only after a tested replacement is ready.

### Suspected cross-family access
- Stop the affected API operation or deployment; do not rely on a UI-only hide.
- Preserve the exact route, user/session identifiers (stored securely), family IDs and timestamps in restricted evidence.
- Reproduce using a disposable test family and the restricted application role.
- Revoke affected sessions and check related audit rows.
- Do not switch the production runtime role or alter policies during an active incident without a tested rollback plan.

### Session or account compromise
- Revoke all sessions for affected user accounts.
- Rotate credentials, reset password-reset tokens and require a fresh login.
- Review recent financial writes and use the ledger's supported reversal process; never edit posted ledger rows to conceal activity.
- Assess whether parent 2FA and step-up controls were enabled at the incident time.

### Child-data or photo disclosure
- Restrict the affected object/route and revoke the relevant session.
- Preserve metadata and access logs, not unnecessary copies of the content.
- Determine whether an unauthorized party merely attempted access or actually received data.
- Escalate to the privacy lead and legal counsel for jurisdiction-specific notification decisions.

## 4. Recovery

- Fix forward in a reviewed branch and SQL migration.
- Run typecheck, unit tests, integration/isolation tests, secret scan and dependency audit.
- Verify the deployment and security headers.
- Reconcile account balances with the ledger if any financial write path was affected.
- Record incident closure evidence and any follow-up owners.

## 5. Notification and records

The privacy lead must determine applicable notice obligations and timelines using the affected individuals' locations, the controller/processor role, data types, risk and contracts. Do not assume a single deadline applies to all families or jurisdictions. Obtain legal advice before deciding whether a regulator, parent/guardian, individual or business customer must be notified.

Maintain a restricted incident record containing:
- timeline and decision log;
- affected systems/data categories and approximate subject count;
- containment and recovery actions;
- third parties contacted;
- legal assessment and notification decisions;
- root cause, corrective actions, owners and due dates.

## 6. Contacts and ownership to assign

| Function | Required owner |
|---|---|
| Incident lead / production authority | Founder or formally delegated production owner |
| Security engineering | Named technical lead |
| Privacy / regulator liaison | Named privacy lead or retained counsel |
| Vendor escalation | Named Vercel, Neon, Resend and Sentry contacts |
| Backup responder | Named alternate with tested access |

Do not publish personal phone numbers or secrets in this repository. Store contacts in the approved private operations system.

## 7. Exercises

Run a tabletop for credential compromise and a separate cross-family exposure scenario at least twice a year. Record the date, participants, recovery timing, findings and follow-up work.

# Planned production access policy

**Status:** policy draft; enforceable platform settings and named owners still need verification.

## Principles

- Least privilege, individual identities, multi-factor authentication and auditable access.
- No shared human credentials.
- Production access is separate from ordinary development access.
- A normal runtime process must not connect as a database owner or a role with `BYPASSRLS`.
- Production data is never copied into local developer databases or disposable integration tests.

## Database roles

| Role | Intended use | Policy |
|---|---|---|
| `planned_app` | Planned runtime | Read/write only as required; no superuser, BYPASSRLS, role creation or database creation; RLS enforced |
| `neondb_owner` | Migration and emergency administration | Not used by application runtime; credentials restricted to designated operator; access logged and rotated |

The restricted role exists and passed direct RLS tests. Production `DATABASE_URL` has not yet been switched from the owner role because the RLS-aware application build has not completed Preview validation.

## Human access

- Require MFA for GitHub, Vercel, Neon, Resend and Sentry accounts that can access production or child data.
- Grant access only to named people who need it.
- Remove access promptly when a person leaves or changes responsibilities.
- Review access quarterly and after an incident.
- Do not share database URLs, API tokens, session cookies or signing secrets through email, chat or source control.
- Use Vercel encrypted environment variables; never print their values in CI logs.
- Rotate exposed credentials immediately and keep a rotation record.

## Code and deployment access

- All production changes go through a reviewed pull request.
- Protect `main`; require the security checks that are enabled for the repository to pass.
- Pin third-party GitHub Actions to reviewed commit SHAs.
- No direct `drizzle-kit push` or ad-hoc schema changes in production.
- Destructive migrations require a backup/restore plan and explicit review.
- A failed or queued deployment does not justify switching production to an unverified branch.
- Emergency rollback must identify the exact prior READY deployment.

## Emergency access

Emergency use of the owner database role must be time-limited, justified in the incident record and followed by credential rotation if exposure is suspected. Where possible, use a reviewed migration or transaction rather than interactive manual edits.

## Outstanding platform enforcement

- Verify MFA is enabled on each provider account.
- Configure GitHub branch protection/rulesets with required checks and at least one independent approval where staffing permits.
- Verify Vercel production deployment restrictions and production environment-variable permissions.
- Establish a quarterly access review log.

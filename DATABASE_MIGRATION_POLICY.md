# Planned database migration policy

## Principles

- Production schema changes are versioned, reviewed SQL migrations.
- Do not use `drizzle-kit push`, implicit schema sync or manual one-off DDL in production.
- Prefer additive changes and backfill separately from enforcing constraints.
- Every destructive change requires a tested backup and recovery plan.
- Runtime credentials must not own tables or bypass RLS.

## Migration set

The repository's current security branch contains these reviewed SQL migrations:

| Migration | Purpose | Database status |
|---|---|---|
| `0001_family_photos.sql` | Family and user private photo paths | Columns verified in production |
| `0002_api_rate_limits.sql` | Shared PostgreSQL rate-limit counters | Table verified and upsert smoke-tested |
| `0003_tenant_rls.sql` | FORCE RLS, transaction-context helper functions and tenant policies | Applied; RLS verified on all tenant tables |
| `0004_rls_username_lookup.sql` | Narrow SECURITY DEFINER username-existence lookup | Applied and tested through restricted role |
| `0005_session_idle_expiry.sql` | Parent/child idle-expiry rule in session resolver | Applied to production function |

## Current process

1. Author SQL in `migrations/`.
2. Review SQL, role grants, policy behavior and rollback implications.
3. Apply in a transaction through an operator-controlled migration session.
4. Verify objects and permissions using both owner and restricted application roles.
5. Record the commit, migration name, execution timestamp and result in the release record.
6. Deploy application code only after the required schema is present.
7. Keep rollback instructions; prefer forward-fix for changes that affect live financial data.

## Remaining process gaps

- A durable schema-migration ledger/table and automatic checksum verification are not yet in place.
- Migration application currently depends on a controlled operator workflow rather than a complete automated production migrator.
- The full restricted-role application preview must pass before the production `DATABASE_URL` changes from owner to `planned_app`.
- A restore drill has not been completed.

## Release record template

- Migration:
- Repository commit:
- Database branch:
- Operator:
- Start/end UTC:
- Backup/snapshot reference:
- Verification queries:
- Application role verification:
- Rollback/forward-fix plan:
- Result:

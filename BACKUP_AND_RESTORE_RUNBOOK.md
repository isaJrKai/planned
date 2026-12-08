# Planned backup and restore runbook

**Status:** operational gap. No scheduled Neon snapshot policy or manual snapshot was visible during the infrastructure check on 8 December 2026. No restore drill or measured RPO/RTO is recorded.

## Current state

- Neon production branch: `production`.
- Scheduled snapshot policy: none configured.
- Manual snapshots returned by Neon: none.
- Production branch is not protected in Neon.
- Restore capability and point-in-time recovery entitlement have not been independently tested.

Do not describe Planned as having tested backups until the schedule, retention, restore procedure and drill evidence exist.

## Targets for approval

Proposed service targets (not yet configured or measured):

- **RPO:** 24 hours maximum data loss.
- **RTO:** 4 hours to restore core family and financial service.

The owner must approve these targets against Neon plan capabilities, costs, transaction volume and business needs.

## Scheduled backup policy

1. Confirm the Neon plan includes the required snapshot/PITR capability and understand storage/restore charges.
2. Approve a daily snapshot retention schedule and periodic longer retention (for example, weekly copies) with the data controller.
3. Configure the schedule only after the owner approves any additional charge.
4. Alert on a missing or failed snapshot.
5. Review retention and restore access quarterly.

## Restore drill (isolated branch only)

1. Create an isolated restore branch from a selected snapshot/time; never restore over production during a drill.
2. Use a restricted operator account and record snapshot ID/time, branch ID, operator and UTC timestamps.
3. Apply the reviewed migration set in order.
4. Verify schema objects, RLS enabled/forced flags, policy counts and the non-BYPASSRLS application role.
5. Verify row counts and integrity checks for families, memberships, accounts, transactions, journals and audit entries. Do not expose child content in the drill report.
6. Run ledger reconciliation and confirm balances against posted/reversed entries.
7. Run sign-in, read, write, export and deletion smoke tests using synthetic data.
8. Record elapsed restore time, latest recoverable commit/time, failed steps and follow-up actions.
9. Delete the isolated restore branch only after the report and evidence are stored.

## Recovery decision

For an actual incident, preserve the source branch, snapshot metadata and logs before recovery. Restore into a new branch first, validate, then use a separately reviewed cutover plan. Never delete the damaged branch until evidence and rollback options have been secured.

## Evidence required

- Approved RPO/RTO.
- Configured snapshot schedule and retention.
- Successful restore-drill report with measured times.
- Ledger reconciliation result.
- Named owner and backup responder.

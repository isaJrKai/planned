# Planned subprocessors and data flows

**Status:** working inventory; vendor contract terms, data-processing agreements and international transfer mechanisms must be verified by the controller.

## Known service providers

| Provider | Product/function | Data that may be processed | Current known configuration | Contract / residency status |
|---|---|---|---|---|
| Vercel | Hosting, serverless application, private Blob photos | Request metadata, application data in transit, family image objects | App deployment in Vercel; Blob store configured private in London region | DPA, support access, subprocessor list and transfer terms not verified here |
| Neon | PostgreSQL database | Account, family, child, financial, journal, session and audit records | Production database endpoint in AWS us-west-2 | DPA, retention/PITR and transfer terms not verified here |
| Resend | Transactional email | Parent email, message content, verification/reset links | Used by application email helper | DPA, delivery region and message retention not verified here |
| Sentry | Error monitoring/performance | Diagnostic metadata and stack traces | Client, server and edge SDKs enabled when DSNs are configured | Data region, DPA and retention not verified here |
| Parent-configured AI provider | Optional family AI explanations | Prompt and server-derived family context; potentially sensitive if not filtered | Provider endpoint/key may be configured by a parent per family | Provider identity and terms vary by family; no blanket DPA may be assumed |

## Main data flows

1. Parent/child browser sends HTTPS request to Vercel.
2. Next.js resolves a session token and active family.
3. Application reads/writes Neon using the restricted runtime role and transaction-local RLS context once PR #19 is validated and released.
4. Private family photos are uploaded to and streamed from Vercel Blob only after application authorisation.
5. Password resets and transactional messages are sent through Resend.
6. Error/performance telemetry is sent to Sentry after application-side PII scrubbing is deployed and tested.
7. Optional AI calls go to the family-configured provider. Child-specific prompt minimisation and processor-term validation are required before identifiable child data is sent.

## Required vendor due diligence

For every provider and each parent-configured AI endpoint, record:
- legal entity, purpose and controller/processor role;
- DPA or equivalent contractual terms;
- current subprocessor list and advance-change notice;
- primary and backup data locations;
- cross-border transfer mechanism and transfer-risk assessment where required;
- retention, deletion, backup and support-access windows;
- security certifications/assurances and incident-notification commitments;
- whether child data is used for provider model training or product improvement.

No DPA or transfer mechanism is asserted by this inventory. The controller must obtain and review provider documentation before processing identifiable children's data through a new processor or AI endpoint.

# Planned child-data protection and retention

**Status:** engineering/privacy gap assessment, not a legal compliance certification. Legal counsel must confirm applicability and lawful bases for the countries in which Planned is offered.

## Data categories currently evident in the application

| Category | Current storage/use | Security concern |
|---|---|---|
| Parent email, password hash, display name | Neon users table | Account takeover, email disclosure |
| Child username, display name, birth year | Neon users/family_members | Identifiable child profile |
| Family relationships and rules | Neon family tables | Family structure and household inference |
| Balances, transactions, approvals and goals | Neon ledger tables | Sensitive financial/behavioral information |
| Journal entries, lesson completions, achievements | Neon child activity tables | Sensitive child expression and behavior |
| Parent/child profile photographs | Private Vercel Blob; path in Neon | Identifiable images; storage object cleanup |
| AI provider key and model settings | Encrypted family settings in Neon | App-level secret depends on `APP_SECRET`; no external KMS integration verified |
| Diagnostic events | Sentry | Must not contain payloads, identifiers or credentials |

## Legal scope to assess

### United States — COPPA

COPPA applies to covered operators of websites/services directed to children under 13, and operators with actual knowledge they collect personal information from a child under 13. The FTC's amended Rule was published on 22 April 2025; the amended provisions include separate parental opt-in for certain third-party disclosures/targeted advertising, data minimization/retention limits and expanded personal-information definitions. The one-year general compliance period after publication has passed by this review date. Planned should not assume a parent-created child account alone satisfies every verifiable-parental-consent requirement. See the [FTC amended Rule](https://www.ftc.gov/legal-library/browse/federal-register-notices/16-cfr-part-312-coppa-final-rule-amendments) and [FTC COPPA FAQs](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions).

### European Union — GDPR Article 8

Article 8 sets a default age of 16 for consent-based processing in relation to information-society services offered directly to a child. Member States may lower the age, but not below 13. The provision applies when consent under Article 6(1)(a) is the lawful basis; it is not a universal age threshold for every processing activity. Reasonable efforts to verify parental authorisation are required where applicable. See [GDPR Article 8](https://eur-lex.europa.eu/eli/reg/2016/679/).

### United Kingdom — Children's Code

The ICO Children's Code applies to information-society services likely to be accessed by children. Relevant standards include the child's best interests, a DPIA, risk-based age assurance, age-appropriate transparency, high-privacy defaults, data minimisation and controls on sharing/profiling. See the [ICO overview](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/introduction-to-the-childrens-code/) and [Code standards](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/code-standards/).

### Uganda

The Data Protection and Privacy Regulations, 2021, Regulation 11 requires systems to ascertain age and, where relevant, how parental or legal-guardian consent is obtained for children's data. Regulation 12 requires a DPIA before high-risk processing. PDPO guidance states that data collectors, processors and controllers are required to register unless an exemption applies. See the [Uganda Regulations](https://pdpo.go.ug/media/2022/03/Data_Protection_and_Privacy_Regulations-2021.pdf) and [PDPO registration guidance](https://pdpo.go.ug/media/2022/01/20102021105143-Registration_Classification_and_Guidance_Notes.pdf).

## Required product controls

1. Record a parental/guardian consent event before collecting child data where the applicable law requires it. Store who consented, their relationship/authority, the child/family, purpose, notice version, method, timestamp, withdrawal and evidence reference.
2. Do not treat a checkbox alone as proof of verifiable parental consent where the law requires a stronger method.
3. Offer an age-appropriate privacy notice and a parent/guardian control surface.
4. Default child profiles, journals, photographs and activity to private. Do not expose public profile URLs or permit indexing.
5. Do not use children's journals, names, photos or identifiable financial context in AI prompts unless purpose, lawful basis, parental authorisation where required and processor terms have been reviewed.
6. Collect only data needed for the product. Do not collect exact birth dates when a year or age band is sufficient.
7. Define retention per data category and delete or anonymise records when the purpose ends, subject to lawful financial/audit retention.
8. Provide a usable access, correction, export, withdrawal and deletion workflow for parents/guardians, while considering the child's own rights and any retention/legal hold.
9. Review all vendors receiving child data and record their role, location, purpose, contract/DPA, subprocessor list, retention and deletion process.

## Current implementation gaps

- No durable parental-consent event ledger has been verified.
- No verified parental-consent workflow has been completed.
- No automatic retention schedule exists for journals or photos.
- Family hard-delete does not yet demonstrate deletion of private Blob photo objects.
- Journal text is stored as normal database text; field-level encryption is not implemented.
- Photos are in private Blob storage, but there is no separate per-object application-level encryption layer.
- Family AI API keys are encrypted using the application secret; KMS-backed key management and rotation are not implemented.
- AI provider contracts and child-data filtering are not verified.
- Data export route exists, but completeness and downstream deletion have not been tested end-to-end.
- PDPO registration status and international transfer documentation must be confirmed by the controller.

## Retention schedule to approve

The table below is intentionally a proposal for owner/legal approval, not a claim that automated deletion is active.

| Data | Proposed rule | Status |
|---|---|---|
| Sessions/reset tokens | Expire quickly; revoke on password reset/account deletion | Session timeout work is branch-only; reset tokens have 30-minute expiry |
| Child profile photos | Keep while account active; delete object on replacement/removal/account deletion | Private objects; family-delete Blob cleanup outstanding |
| Journals | Keep only while needed for the family service; provide delete/export | No automatic retention period |
| Activity/lesson events | Retain only while needed for progress features | No automatic retention period |
| Ledger and transaction evidence | Retain only for documented legal/accounting need; restrict access and pseudonymise where possible | Legal retention period not yet approved |
| Audit/security events | Retain under a documented security and legal schedule; exclude child content | No append-only retention control verified |

Do not publish a compliance claim until the DPIA, consent workflow, vendor review, retention schedule, rights workflow and operational evidence are complete.

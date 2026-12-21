# GMA Results Portal - Phase 3.2 Staging Environment Verification

**Date:** 17 December 2026

**Scope:** Read-only dashboard and local source inspection only. No Supabase project was connected through an API or CLI, no SQL was executed, no migration was applied, no Edge Function was deployed, and no remote setting, secret or database record was changed.

## 1. Executive status

The confirmed staging project is now accessible in the authenticated Supabase dashboard.

Verified directly:

- Project name: `GMA_Results_Portal_Staging`.
- Project reference: `tvcornjotpavlgfnapvk`.
- Region: Oceania (Sydney), `ap-southeast-2`.
- Project URL: `https://tvcornjotpavlgfnapvk.supabase.co`.
- Public schema currently reports no created tables.
- The migration page reports no migration history and asks for the first migration.
- `pgcrypto` 1.3 and `pg_stat_statements` are enabled.
- Auth users page reports approximately 10 existing users.
- Edge Functions page shows no deployed functions and offers first-deployment setup.

Not verified:

- `gma_private` contents.
- Public table columns, constraints and indexes.
- RLS policies.
- Table/function privileges.
- Live parent PIN function signatures.
- Live Auth provider settings and CORS details.
- Live migration record content.

**Overall result: PARTIALLY VERIFIED / REMOTE INSPECTION CONTINUES.**

## 2. Project identity verification

| Item | Status | Evidence |
|---|---|---|
| Project name | VERIFIED | Project dashboard header shows `GMA_Results_Portal_Staging`. |
| Project reference ID | VERIFIED | Direct project dashboard URL contains `tvcornjotpavlgfnapvk`. |
| Region | VERIFIED | Infrastructure page shows Oceania (Sydney), `ap-southeast-2`. |
| Project URL | VERIFIED | Project overview shows `https://tvcornjotpavlgfnapvk.supabase.co`. |
| Separate staging project | VERIFIED from the supplied project context | The dashboard is open at the confirmed staging project reference. |

No Supabase secret key or credential was inspected or recorded.

No Supabase key, service-role value, project secret or database password was inspected or recorded.

## 3. Database inventory

| Item | Status | Evidence |
|---|---|---|
| Existing public tables | VERIFIED empty in the visible public table editor | Public schema says “No tables created yet.” |
| Existing private schemas | NOT VERIFIED | `gma_private` was not confirmed through the dashboard inventory. |
| Existing GMA public columns | NOT VERIFIED | No public tables are visible; no SQL catalog query was executed. |
| Migration history | VERIFIED empty in the visible migration page | Page says “Run your first migration.” |
| Installed extensions | VERIFIED partially | `pgcrypto` 1.3 and `pg_stat_statements` are enabled. |
| Functions and signatures | NOT VERIFIED | Source candidate signatures are known, but live function state is unknown. |
| RLS policies | NOT VERIFIED | The source migration declares RLS policies; live policies were not inspected. |
| Table privileges | NOT VERIFIED | No live privilege/grant metadata was available. |
| Function grants | NOT VERIFIED | No live grant metadata was available. |
| Indexes and constraints | NOT VERIFIED | No live database metadata was available. |

### Source-only inventory

The candidate migration source declares:

- Public academic and institutional tables.
- `gma_private.learner_pin_credentials`.
- Global normalized Student ID unique index.
- `gma_private.verify_learner_pin(text,text)`.
- `gma_private.set_learner_pin(uuid,text,uuid,boolean)`.
- `gma_private.change_learner_pin(uuid,uuid,text,text)`.
- `pin_session_version` in learner credential rows.
- FORCE RLS on public tables.
- Private-schema revocation for browser roles.
- Service-role-only private credential RPC grants.

These are source facts, not staging database facts.

## 4. Supabase configuration inventory

| Item | Status | Evidence |
|---|---|---|
| Auth configuration | PARTIALLY VERIFIED | Auth Users page is accessible; approximately 10 existing users are estimated. Provider settings were not fully inspected. |
| Edge Function inventory | VERIFIED empty in the visible inventory | Edge Functions page shows no deployed function inventory and first-function setup. |
| CORS origins | NOT VERIFIED | No live project or Edge settings were visible. |
| Trusted proxy setting | NOT VERIFIED | No live Edge secret/environment setting was inspected. |
| API settings | NOT VERIFIED | No live project API settings page was inspected. |
| Project region | VERIFIED | Infrastructure page shows Oceania (Sydney), `ap-southeast-2`. |
| Project URL | VERIFIED | Overview/settings view shows `https://tvcornjotpavlgfnapvk.supabase.co`. |

No secret value was displayed or recorded.

## 5. Migration history assessment

**Migration history: VERIFIED empty in the visible dashboard migration page.**

The repository provides two candidate migration paths:

1. `202611230001_gma_production_core_v2.sql`
   - Fresh or baseline candidate.
   - Header says independent review and DO NOT RUN.
   - Creates the complete GMA public/private schema and candidate policy changes.

2. `202612170001_parent_pin_atomic_verification.sql`
   - Forward migration candidate.
   - Blocks on duplicate normalized Student IDs.
   - Creates or retains the normalized global Student ID unique index.
   - Adds `pin_session_version`.
   - Replaces PIN credential, verification and atomic change RPCs.

Because live migration history is unknown, no migration recommendation can be confirmed.

**Migration recommendation: FRESH BASELINE — REQUIRES OWNER APPROVAL**

- Use the fresh baseline only if a staging database has no existing GMA migration baseline or equivalent objects.
- Use the forward migration only if the original or equivalent baseline is verified as already applied.
- Do not reapply or edit an applied migration.
- Run the duplicate Student ID preflight before the forward migration.
- Do not apply either migration until project identity and migration history are confirmed.

## 6. Parent PIN implementation compatibility

The local source appears to include:

- `verify_learner_pin(text,text)`.
- `set_learner_pin(uuid,text,uuid,boolean)`.
- `change_learner_pin(uuid,uuid,text,text)`.
- Bcrypt credential storage.
- Credential-row `FOR UPDATE` locking.
- Failed-attempt and lockout fields.
- `pin_session_version`.

Live compatibility remains **NOT VERIFIED**.

Required staging checks, if the project is confirmed, are:

- Verify whether the credential table exists.
- Verify whether `pin_session_version` exists.
- Verify whether all three private functions exist.
- Verify live function signatures and return columns.
- Verify service-role execute grants.
- Verify browser/public execute is denied.
- Verify parent-session revision behavior.
- Verify atomic PIN-change behavior.
- Verify live concurrency and lock expiry.

No database result proved that these objects exist or match the candidate source.

## 7. Security/RLS findings

### Dashboard observation

- The browser displayed a Supabase organization projects page.
- No project card or project-specific database page was available.
- This does not establish a missing project or a missing staging database; it establishes that the dashboard view inspected does not expose one.

### Source-only findings

- The candidate migration declares FORCE RLS for public tables.
- Public workflow tables are granted select-only through RLS and direct DML is revoked.
- `gma_private` is revoked from browser roles and private credentials are intended as service-role-only.
- Role and school isolation require live verification.
- The parent HMAC session implementation is source-present and session revision aware.
- Parent report retrieval is source-structured to return published snapshots only.

None of these source controls is verified as deployed in the staging project.

## 8. Missing prerequisites

The following remain blocked until the staging project is identified:

- Exact project reference.
- Staging project URL.
- Region from project settings.
- Migration history.
- Database schema inventory.
- Extension inventory.
- Edge Function inventory.
- CORS and Auth settings.
- Service-role access for read-only project metadata.
- Confirmation that browser and private RPC access is configured as intended.
- Owner approval for migration-path selection.

No credential or secret was requested or exposed.

## 9. Risks and blockers

| Risk | Status | Required evidence |
|---|---|---|
| Project may not exist or may be in another organization/account | BLOCKED | Project settings or project card confirmation |
| Project name in browser tab may refer to organization or stale tab state | BLOCKED | Project-specific URL/reference |
| Database may be empty or preexisting | BLOCKED | Read-only schema/migration inventory |
| Candidate migration may already be applied | BLOCKED | Migration history and current function/table inspection |
| Forward migration may conflict with existing objects | BLOCKED | Baseline object inventory |
| Duplicate Student IDs may exist | BLOCKED | Read-only duplicate preflight |
| RLS/grants may not match source | BLOCKED | Live policy and privilege inventory |
| PIN functions may differ from candidate source | BLOCKED | Live function signature and result-column inspection |
| Edge Functions may be absent or outdated | BLOCKED | Live function inventory |
| CORS/Auth settings may differ | BLOCKED | Read-only project settings |

## 10. Exact next steps

1. Confirm that the browser is signed into the account and organization that owns `GMA_Results_Portal_Staging`.
2. Open the staging project card or project settings.
3. Record the project name, project reference and region.
4. Record the project URL without exposing secret keys.
5. Confirm that the project is separate from GMA Exam Portal.
6. Open read-only database schema and migration views.
7. Inventory schemas, tables, extensions, functions, policies, grants and indexes.
8. Run only read-only duplicate Student ID preflight.
9. Compare migration history with both candidate migrations.
10. Obtain owner approval for fresh-baseline or forward-migration selection.
11. Re-run this report with verified database evidence.

No write or deployment step is authorized.

## 11. Phase 3.2.1 corrected project identification attempt

**Project reference supplied by owner:** `tvcornjotpavlgfnapvk`

**Direct project URL used:** `https://supabase.com/dashboard/project/tvcornjotpavlgfnapvk`

### Authenticated dashboard observation

- The browser logged in and opened the project dashboard successfully.
- Project name was confirmed by the dashboard header.
- Project reference was confirmed by both the settings and dashboard URL.
- Region was confirmed on the infrastructure page.
- Project URL was confirmed on the project overview/settings view.
- Public table inventory showed no public tables.
- Migration inventory showed no migration history.
- Extensions showed `pgcrypto` 1.3 and `pg_stat_statements` enabled.
- Auth users showed approximately 10 estimated users.
- Edge Functions showed no deployed functions.

### Updated statuses

| Item | Status | Evidence |
|---|---|---|
| Project reference matches direct URL | VERIFIED | The direct URL contained the exact confirmed reference and opened the project dashboard. |
| Project name | VERIFIED | Dashboard header showed `GMA_Results_Portal_Staging`. |
| Project region | VERIFIED | Infrastructure page showed Oceania (Sydney), `ap-southeast-2`. |
| Project URL | VERIFIED | Overview showed `https://tvcornjotpavlgfnapvk.supabase.co`. |
| Public database tables | VERIFIED empty in visible table editor | Public schema says “No tables created yet.” |
| Migration history | VERIFIED empty in visible migration page | Migration page asks for the first migration. |
| Extensions | VERIFIED partially | `pgcrypto` 1.3 and `pg_stat_statements` enabled. |
| Edge Function inventory | VERIFIED empty in visible inventory | No deployed function inventory was present. |
| Auth users | VERIFIED partially | Auth users view shows approximately 10 estimated users. |
| RLS/grants/functions/indexes | NOT VERIFIED | No live catalog/SQL inventory was executed or exposed in the inspected view. |
| Auth provider settings/CORS | NOT VERIFIED | Provider page was opened, but detailed provider/CORS settings were not fully inspected. |

**No credential or secret was requested, entered or exposed.**

**No remote write, migration, deployment or configuration change occurred.**

### Remaining database/metadata blocker

The project identity and basic dashboard state are verified. Exact schemas, RLS policies, grants, functions, indexes and migration object details were not established through read-only SQL or a corresponding database catalog view.

### Next safe step

Do not execute a migration or remote write. First run the read-only duplicate Student ID preflight and catalog inventory if SQL editor access is available. Then select a fresh baseline migration, not a forward migration, unless a private schema or equivalent GMA baseline is discovered.

## 12. Final status

**Project identity: VERIFIED**

**Project region: VERIFIED**

**Project URL: VERIFIED**

**Public database tables: VERIFIED empty**

**Migration history: VERIFIED empty**

**Extensions: VERIFIED partially**

**Edge Function inventory: VERIFIED empty**

**Auth users: VERIFIED partially**

**Private schemas/functions/RLS/grants/indexes: NOT VERIFIED**

**Fresh/forward migration selection: FRESH BASELINE — REQUIRES OWNER APPROVAL**

**Staging deployment: BLOCKED until read-only SQL catalog verification and duplicate-ID preflight**

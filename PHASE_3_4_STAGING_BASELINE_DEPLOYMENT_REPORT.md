# GMA Results Portal - Phase 3.4 Staging Baseline Deployment Report

**Date:** 18 December 2026  
**Status:** BLOCKED — migration not executed

## 1. Target confirmation

| Item | Confirmed value |
|---|---|
| Project | `GMA_Results_Portal_Staging` |
| Project reference | `tvcornjotpavlgfnapvk` |
| Region | `ap-southeast-2` |
| Selected branch | `main Production` |
| Branch context | Owner-confirmed as the intended branch of the separate staging project |

The authenticated Supabase dashboard showed the project name, reference, and selected branch. No production project was accessed.

## 2. Migration and execution result

- Authorized candidate: `supabase/migrations/202611230001_gma_production_core_v2.sql`
- Migration execution: **NOT PERFORMED**
- Execution timestamp: **Not applicable**
- Supabase migration-history entry: **Not created**
- Forward PIN migration `202612170001_parent_pin_atomic_verification.sql`: **Not applied**
- No SQL write, deployment, or project configuration change was made.

## 3. Source and effect review

The complete baseline file was read. It opens a transaction and contains no top-level `DROP` or `TRUNCATE`. Its migration-time effects are primarily object creation and permission changes:

- Creates schemas `extensions` (if absent) and `gma_private`.
- Requests `pgcrypto` in `extensions` with `IF NOT EXISTS`; the staging catalog already showed `pgcrypto` 1.3 in that schema.
- Creates 24 academic/workflow tables in `public` and four credential/bootstrap/rate-limit tables in `gma_private`.
- Creates indexes, constraints, functions, triggers, and scoped RLS policies.
- Enables and forces RLS on public tables using a `DO` block.
- Revokes privileges on all public tables, sequences, and functions, then adds explicit grants. It also restricts access to `gma_private`.

The Phase 3.3 catalog showed no `public` tables or functions and no `gma_private` schema. The preflight did **not** check for standalone sequences in `public`; therefore the impact of the sequence-wide `REVOKE` was not fully established.

The file contains DML inside function bodies. These statements are not invoked merely by creating the functions. In particular:

- `gma_private.consume_rate_limit()` deletes stale rows from the new GMA rate-limit table when called.
- `gma_private.revoke_auth_user_sessions(uuid)` deletes matching rows from `auth.sessions` when explicitly called; it is granted to `service_role`.
- Workflow/PIN functions contain INSERT/UPDATE statements for future calls.

The migration itself does not drop or alter Auth, Storage, or Vault objects. It references `auth.users` and defines the session-revocation function over `auth.sessions`. No such function was called during this phase. Existing Auth users and any Storage/Vault data must be preserved.

## 4. Preflight results

| Preflight check | Result |
|---|---|
| Project reference and branch | VERIFIED against the authenticated dashboard and owner confirmation |
| Complete baseline source read | VERIFIED |
| Destructive statement review | No top-level DROP/TRUNCATE found. Function-body deletes and permission changes are described above. |
| Existing GMA schema state | Phase 3.3 catalog showed no `public` tables, no `gma_private`, and no `supabase_migrations` schema/table |
| Existing Auth/Storage/Vault preservation | No destructive migration statements target these schemas; row contents were not inspected and must be preserved |
| Recovery point | **FAILED** — Backups page states that the Free plan does not include project backups. No restorable recovery point was established. |
| Migration history recording | **BLOCKED** — the baseline file does not create or populate `supabase_migrations.schema_migrations`. Running the SQL directly in the dashboard would not, by itself, record migration history. An approved single-migration execution and history-recording procedure is unresolved. |
| Standalone public sequences | **NOT VERIFIED** — not checked before the recovery-point blocker was identified |

The migration header still labels the file “PHASE 1 REMEDIATION CANDIDATE — FOR INDEPENDENT REVIEW ONLY (DO NOT RUN).” This status needs to be resolved as part of the migration release procedure.

## 5. Stop decision

The required recovery-point preflight failed, and migration-history recording is unresolved. In accordance with the deployment instructions, execution stopped. No attempt was made to create a backup, alter the plan/settings, record migration history manually, or improvise an execution path.

## 6. Post-deployment verification

Not performed because the migration was not run. No claims are made about the deployed schema or application workflow readiness.

## 7. Required next actions

1. Establish an owner-approved, restorable recovery point that includes existing Auth and any Storage/Vault data.
2. Resolve the candidate file’s “DO NOT RUN” status through the required independent review/release process.
3. Approve an execution method that applies **only** this baseline and records its migration history accurately; do not apply the forward PIN migration or unrelated pending migrations.
4. Re-run the remaining read-only preflight, including the public sequence inventory and migration-history check, immediately before execution.
5. Obtain renewed explicit authorization if the execution method requires any action beyond applying this baseline.

No migration has been applied. Stop here pending those gates.

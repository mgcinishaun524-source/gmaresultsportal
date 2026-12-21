# GMA Results Portal — Phase 3.4.2 Recovery and Migration Workflow Validation

**Prepared:** 18 December 2026  
**Decision:** **BLOCKED — staging baseline is not ready to deploy**  
**Scope:** Local source/documentation review and read-only staging catalog checks only. No migration, CLI remote command, or deployment was run.

## 1. Executive summary

The authenticated dashboard currently identifies `GMA_Results_Portal_Staging`, project reference `tvcornjotpavlgfnapvk`, on branch `main Production`. The region `ap-southeast-2` was verified in the prior staging catalog report. The baseline has not been deployed.

There is **no demonstrated complete recovery path** for the current Free-plan project. A standard Supabase logical dump omits managed schemas by default and is not a full project backup; Auth recovery, Storage files, Vault key recovery, and project settings require separate procedures. None has been rehearsed as a consistent restore.

The repository also has no Supabase CLI configuration, CLI dependency/script, or installed local Supabase CLI. Docker and PostgreSQL client/server tools are unavailable. Therefore the proposed isolated migration package could not be exercised. The CLI has no documented per-version selector for `db push`; an isolated directory containing only the approved forward migration is a possible control, but **exact-one selection remains unproven**. The baseline continues to say **DO NOT RUN**.

**No remote writes occurred.** Only SELECT catalog queries were used on staging. No Auth user rows, Vault secret values, Storage file contents, or credentials were accessed.

## 2. Recovery capability matrix

Supabase documentation reviewed: [CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), [Auth user management](https://supabase.com/docs/guides/auth/managing-user-data), [Vault](https://supabase.com/docs/guides/database/vault), and [Storage object migration](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore#migrating-storage-objects).

| Category | Export method and coverage | Restore and verification | Permissions / limitations | Status |
|---|---|---|---|---|
| PostgreSQL schema and data | Supabase documents CLI dumps for roles, schema, and data. Its `db dump` command requires Docker and, by default, excludes `auth`, `storage`, and extension-created schemas; default output has no data or custom roles. Use separate role-only and data-only dumps when required. | Supabase documents restoring logical dumps with `psql` in a transaction. Verify restored schema/object counts, constraints, grants, and data counts without printing personal data. No dump or restore was performed here. | Requires CLI, Docker, database connection access, and secure handling of the connection password. CLI and Docker are absent locally. A default dump does not cover the complete project. | **PARTIALLY VERIFIED** |
| Auth users and records | Supabase documents exporting Auth user information from the Auth schema using the SQL Editor and CSV export. The default CLI dump excludes `auth`. The current project has approximately 10 Auth users from prior dashboard observation; no user rows were read. | No supported end-to-end restore of users, identities, password credentials, and relevant Auth state was validated. A CSV export is not proof of faithful restoration. Sessions should not be assumed transferable. Validate user IDs, identities, sign-in behavior, and session invalidation in an isolated project without exposing hashes or personal data. | Requires elevated project/database access and secure handling of highly sensitive user records. Do not use a broad `SELECT *` export unless the owner has approved the sensitive-field handling. | **NOT VERIFIED** |
| Storage metadata and files | Supabase documents moving objects through Storage APIs with a separate script that lists, downloads, and uploads objects. Project migration docs distinguish Storage metadata from actual files. The ordinary CLI SQL dump is not a file backup. No bucket/object contents were inspected. | Recreate or verify bucket settings and policies separately; transfer object bytes and compare per-bucket object counts and hashes. The method was not run or rehearsed. | Cross-project transfer examples use high-privilege project credentials; keep those only in a secure runtime, never in source, logs, or this report. Exact metadata fidelity and current Storage contents are unknown. | **PARTIALLY VERIFIED** |
| Vault secrets | Vault stores encrypted data in Postgres, but the CLI dump's default exclusion of extension-created schemas means it cannot be assumed to include Vault. Supabase documents that the project encryption root key is outside the database and absent from dumps. No secret values were read. | For a new project, Supabase documents copying the root key through a Management API operation, or using supported project clone/branch flows that copy the key. A key-copy operation changes the target's sensitive configuration and was not performed. Verify only in a secure, owner-controlled test without displaying secret values. | Root-key retrieval/transfer is highly sensitive, needs Management API authorization, and may be unavailable after a source project is paused/deleted. Plan availability for clone/branch recovery was not checked. | **NOT VERIFIED** |
| Project settings and runtime environment | Database dumps do not carry Auth settings/API keys, Realtime settings, database settings/extensions, integrations, project settings, or Edge Functions. These need a separately maintained settings inventory and controlled recreation. The repository has no Supabase `config.*` file. `.env.example` contains placeholders and names only: browser `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`; `APP_URL`; server/function `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GMA_BOOTSTRAP_SECRET`, `GMA_PARENT_SESSION_SECRET`, `GMA_ALLOWED_ORIGINS`, `GMA_INTERNAL_AUTH_DOMAIN`, `GMA_DEFAULT_SCHOOL_NAME`, and `GMA_TRUSTED_PROXY_IP_HEADER`. No actual values were read. | Reapply settings in the intended project using an owner-approved checklist/IaC; verify non-secret settings in the dashboard and functions separately. New project API keys and URLs are project-specific. No settings export or restore was tested. | Requires project-owner/admin access. Secret values must remain in a secrets manager or secure deployment environment, not this report. | **NOT VERIFIED** |

### Recovery conclusion

**A complete, restorable project backup has not been established under the current plan.** The safest option is to leave the staging project unchanged until the owner can approve and rehearse a recovery package covering the database, Auth records, Storage settings and file bytes, Vault ciphertext and key, and project configuration. Do not treat a logical database dump, user CSV, or copied Storage files as a complete project backup. Do not upgrade the plan or alter the project as part of this phase.

## 3. Backup and restoration limitations

- **Free-plan limitation:** The previous Backups dashboard inspection reported no project backup available on the current Free plan. No plan change was made.
- **Database dump boundary:** Supabase's [CLI dump reference](https://supabase.com/docs/reference/cli/supabase-db-dump) describes managed-schema exclusions and notes that the default dump has neither data nor custom roles. The documented CLI backup process also requires Docker. This machine has neither the Supabase CLI nor Docker nor `psql`/PostgreSQL server tools.
- **Auth boundary:** User CSV/data export does not demonstrate preservation of credentials, identities, provider links, or current sessions through a restore. The existing Auth user count is only a dashboard observation; this phase did not inspect any Auth row.
- **Storage boundary:** Object bytes are outside a SQL dump. A separate API transfer must account for bucket definitions, metadata, access policies, and every file; it must be rehearsed and verified.
- **Vault boundary:** Encrypted values without their project root key are not demonstrably decryptable. Supabase's documented key-copy API is a sensitive project-level operation, not a local backup step, and was not used.
- **Configuration boundary:** Supabase documents that manual database restore does not carry project/Auth settings, API keys, Edge Functions, Realtime configuration, or other project settings. `.env.example` is a template, not an export of deployed settings or secrets.
- **Consistency boundary:** Capturing the components separately does not guarantee a single consistent point in time. Any future package needs a write freeze or another owner-approved consistency control and a restore rehearsal to an isolated project.

## 4. Supabase CLI workflow findings

### Repository and local tool inventory

- `package.json` has no Supabase CLI dependency or database migration scripts.
- No `supabase/config.toml`, `supabase/config.json`, or `supabase/config.jsonc` exists.
- The runbook's prerequisite says Supabase CLI `>= 1.200`; the repository does not pin an exact CLI release.
- Four SQL files are present in `supabase/migrations`: baseline up/down and PIN up/down.
- Local environment probe: `supabase`, `docker`, `psql`, `postgres`, `pg_ctl`, and `initdb` were not found. Bun 1.4.5 is installed but does not provide a local Supabase/PostgreSQL server.

### File discovery and migration history

Supabase documents migration files as `<timestamp>_<name>.sql`. It documents `supabase db push` as applying local migrations that are not in `supabase_migrations.schema_migrations`, in order, and creating that history table on first push. `supabase migration list --remote` is the documented CLI view of local/remote migration status; a read-only query of `supabase_migrations.schema_migrations` can independently verify a successful version record.

The documented `db push` and `migration up` commands do **not** offer a per-version selector. `--include-all` includes all migrations not recorded in history; with no remote history, it is not safe for a baseline-only authorization. The runbook's `supabase db push --include-all` could include the later PIN forward migration.

The `.down.sql` companions are located in the same migration directory and share timestamp prefixes with their up migrations. Supabase's documented naming convention does not specify these companions as a special excluded file type. CLI discovery and duplicate-version behavior therefore require an isolated test; they must not be assumed safe.

### SQL Editor and migration history

The runbook's SQL Editor alternative would execute SQL without automatically registering a CLI migration version. Supabase warns that direct remote changes bypass the migration history and can make later pushes fail with sync errors. `migration repair --status applied` can create a record without applying the migration; that would be an inaccurate history entry and is prohibited. Do not use SQL Editor as a workaround or manually insert/repair history.

### Target confirmation

The dashboard currently shows project `GMA_Results_Portal_Staging` and branch label `main Production`; the page URL contains the exact project ref. Before any separately approved future CLI operation, require the CLI's resolved `Target:` output and the dry-run listing to match the owner-approved project/branch and exact migration. No CLI command connected to a remote project in this phase.

## 5. Isolated validation results

| Validation | Result | Evidence |
|---|---|---|
| Create a temporary Supabase CLI work directory | **BLOCKED** | Supabase CLI is not installed. |
| Start a local Supabase instance or isolated PostgreSQL server | **BLOCKED** | Docker, `psql`, `postgres`, `pg_ctl`, and `initdb` are not installed. |
| Confirm package contains one forward migration | **NOT RUN** | No temporary package was created because the CLI/server prerequisite is unavailable. |
| Ask CLI to discover migrations / preview selection | **NOT RUN** | No CLI binary or local database is available. |
| Verify local migration-history recording and repeatability | **NOT RUN** | No local database was started and no migration was applied. |
| Remote staging dry-run | **NOT RUN** | Not part of local validation; no CLI remote command was run. |

No packages were installed and no temporary files or migration copies were created. The local isolation criterion therefore remains unmet; this report does not present a planned test as a completed test.

### Reproducible local validation steps

When Docker and a pinned Supabase CLI are available, perform this test in a new temporary directory outside the repository. Do not link it to any hosted project and do not copy credentials or project linkage files:

1. Run `supabase init` in the empty temporary directory.
2. Put **only** `202611230001_gma_production_core_v2.sql` in its `supabase\migrations` directory. Do not copy either `.down.sql` file or the PIN forward migration.
3. Use PowerShell `Get-ChildItem .\supabase\migrations -Filter *.sql` and `Get-FileHash` to prove the package contains one file with the same hash as the repository baseline.
4. Run `supabase start` and confirm the local project is healthy.
5. Run `supabase db push --dry-run` without a remote link. Confirm its target is local and its complete migration list contains only version `202611230001`.
6. Only in this disposable local database, run `supabase db push`. Verify the local migration list and `supabase_migrations.schema_migrations` contain exactly that version. Repeat from a fresh temporary directory to check determinism.
7. Record CLI version, exact output, checksum, and any migration failure. Stop the local stack and remove only the named temporary test directory after capturing evidence.

A successful local result would validate local discovery and history behavior only; it would **not** prove remote compatibility, staging recovery, or deployment approval.

## 6. Exact-one-migration proof

**Status: BLOCKED / NOT VERIFIED.** The supported CLI offers no version argument for choosing a single migration. An isolated work directory with only the authorized forward file is a plausible way to constrain the local migration set, but the CLI's actual handling of this repository's `.down.sql` naming and a one-file package has not been tested. The absent CLI/Docker/PostgreSQL prerequisites prevent the requested proof.

Do not run `db push --include-all` from the repository root. Do not apply the baseline through SQL Editor and then fabricate a version record. Until the isolated test above passes and the baseline is independently approved, there is no verified one-migration command for staging.

## 7. Independent baseline release review

The baseline source was reviewed without modification. It still begins with **“PHASE 1 REMEDIATION CANDIDATE — FOR INDEPENDENT REVIEW ONLY (DO NOT RUN)”**. This source review is not an owner release approval, and the warning must not be removed without explicit authorization.

| Concern | Review result |
|---|---|
| Schemas and extensions | Creates `extensions` if absent, requests `pgcrypto` there, and creates `gma_private`. The staging catalog currently reports `pgcrypto` installed and prior inventory places it in `extensions`; no extension was changed. |
| Tables and relational constraints | Defines 24 `public` academic/workflow tables and four `gma_private` credential/bootstrap/rate-limit tables, plus indexes and constraints. The schema was not deployed. |
| Functions and triggers | Defines workflow, PIN, rate-limit, audit, and immutability routines/triggers. Security-definer routines set explicit search paths. The source has no explicit owner changes; created-object ownership depends on the migration execution role, which is not yet fixed. |
| RLS | A source `DO` block enables and forces RLS on public tables and defines scoped policies. This is source evidence only, not a deployed policy check. |
| Grants and revokes | Revokes public table, sequence, and function privileges before applying explicit grants; restricts `gma_private` to `service_role`. The remote preflight has found no public tables, sequences, or routines, so those broad revokes have no current public object of those types to affect. Recheck immediately before a future write. |
| Supabase-managed schema references | Foreign keys reference `auth.users`; `gma_private.revoke_auth_user_sessions(uuid)` references and deletes from `auth.sessions` only when explicitly invoked. The migration itself does not call it or create/drop/alter managed Auth, Storage, or Vault objects. |
| Function-body DML | INSERT/UPDATE/DELETE statements are inside function bodies and are not executed merely by defining them. The session-revocation function is granted to `service_role`; its runtime effect is not a migration-time delete. |
| Existing managed data | No Auth rows, Storage file contents, or Vault secret values were read. No baseline statement was found that migrates or deletes those existing rows during DDL application. |
| Rollback | `202611230001_gma_production_core_v2.down.sql` drops all GMA public/private tables and functions and drops `gma_private`; it is destructive after data entry and is not a recovery path. |

No independent release sign-off was obtained. The baseline's **DO NOT RUN** status remains in force.

## 8. Updated staging preflight

**Remote evidence and local evidence are separated below.** Dashboard identity and the SELECT results are observations of the confirmed staging project, not local simulation results.

| Check | Result | Evidence / qualification |
|---|---|---|
| Project identity | **VERIFIED** | Current dashboard title is `GMA_Results_Portal_Staging`; page URL ref is `tvcornjotpavlgfnapvk`. |
| Branch | **VERIFIED** | Current dashboard header shows `main Production` within that project. |
| Region | **VERIFIED (PREVIOUSLY)** | `ap-southeast-2` was recorded in the Phase 3.3/3.4 catalog/deployment reports; not re-read from settings in this phase. |
| Migration history | **VERIFIED ABSENT** | Fresh SELECT returned `migration_history_exists = false`; no migration was run. |
| `gma_private` | **VERIFIED ABSENT** | Fresh SELECT returned `gma_private_exists = false`. |
| Public tables | **VERIFIED ABSENT** | Fresh catalog SELECT returned `public_table_count = 0`; Phase 3.3 also found no public tables. |
| Public sequences | **VERIFIED ABSENT** | Fresh SELECT returned `public_sequence_count = 0`. |
| Public routines | **VERIFIED ABSENT** | A separate SELECT-only catalog query returned 0 public routines. |
| `auth.users` / `auth.sessions` relations | **VERIFIED PRESENT** | Fresh catalog lookup returned `auth.users` and `auth.sessions`; no row data was queried. |
| `pgcrypto` | **VERIFIED PRESENT** | Fresh count returned 1; prior catalog inventory recorded version 1.3 in `extensions`. |
| `supabase_vault` and managed schemas | **VERIFIED (PREVIOUSLY)** | Phase 3.3 inventory recorded the Vault extension/schema and 41 managed tables across Auth, Realtime, Storage, and Vault. No data rows or secret values were inspected. |
| Full combined catalog preflight | **PARTIALLY VERIFIED** | Attempts to combine additional catalog checks initially failed because the unsaved SQL Editor buffer retained prior text. No write occurred. Individual successful SELECT results and the Phase 3.3 inventory are listed above; no failed query is treated as evidence. |
| CLI-local validation | **BLOCKED** | Supabase CLI, Docker, and PostgreSQL tools are absent locally. |

## 9. Remaining blockers

1. **BLOCKED — complete recovery:** no verified, restorable backup covers database, Auth, Storage files/metadata, Vault key, and project settings.
2. **BLOCKED — isolated CLI proof:** no local CLI/database runtime is available to prove migration discovery, one-file preview, or history behavior.
3. **NOT VERIFIED — down-file discovery:** companion `.down.sql` handling and same-version behavior have not been tested by the CLI.
4. **REQUIRES OWNER APPROVAL — migration release:** the baseline remains explicitly marked DO NOT RUN; no signed independent approval exists.
5. **BLOCKED — rollback readiness:** the baseline down file is destructive and cannot replace a recovery backup.
6. **NOT VERIFIED — complete export/restoration of Auth, Storage, Vault, and hosted settings:** documentation describes separate capabilities, but no complete export/restore rehearsal exists.

## 10. Recommended next action

Do not change the staging project. First arrange a local machine or isolated runner with Docker and a pinned Supabase CLI; execute the documented local-only package test in Section 5 without linking to a hosted project. In parallel, have the owner define and rehearse a secure recovery package that includes Auth, Storage files, Vault key handling, and hosted settings. Obtain independent release approval for the exact baseline revision only after both workstreams pass.

If the isolated CLI test cannot prove a single migration and correct tracking, stop and resolve the migration packaging/workflow rather than using SQL Editor or manual history repair.

## 11. Deployment readiness decision

**NOT READY — do not deploy.**

No complete recovery path exists, exact-one migration selection has not been validated, local isolated validation could not run, and the baseline still carries its DO NOT RUN status. No staging or production migration was applied; no remote settings, secrets, Auth users, Storage files, Vault data, or project records were changed.

## Activity record

- **Local reviewed:** package scripts, `.env.example` placeholders, Supabase config presence, migration directory, staging runbook, complete baseline, and destructive baseline down migration.
- **Local validation:** attempted prerequisite discovery only; Supabase CLI, Docker, and PostgreSQL tools are unavailable. No package was installed and no temporary test environment was created.
- **Staging read-only:** confirmed dashboard identity/branch; ran SELECT-only catalog queries for migration-history presence, `gma_private`, public table/sequence/routine counts, Auth relation existence, and `pgcrypto`. No application data or secrets were queried.
- **Tests/build:** none; no application code changed.
- **Remote writes, migrations, deployment, settings changes, secret changes, production access:** none.

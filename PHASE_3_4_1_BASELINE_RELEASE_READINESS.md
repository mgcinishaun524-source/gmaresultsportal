# GMA Results Portal — Phase 3.4.1 Baseline Release Readiness

**Prepared:** 18 December 2026  
**Decision:** **BLOCKED — baseline not approved for deployment**  
**Scope:** Recovery options, repository migration workflow, and focused review of the baseline migration. No migration or deployment was performed.

## Executive summary

The staging project was reconfirmed in the authenticated dashboard as `GMA_Results_Portal_Staging`, reference `tvcornjotpavlgfnapvk`, on branch `main Production`. The region was previously verified as `ap-southeast-2`. Read-only catalog queries found **zero public sequences** and **zero routines in `public`**. No catalog rows containing Auth, Storage, or Vault application data were queried.

The baseline remains a review candidate with a **DO NOT RUN** header. A complete, tested project recovery point has not been established. The runbook's `supabase db push --include-all` command is not safe for this one-migration authorization: the repository contains both the baseline and a later PIN forward migration, while the remote migration history is absent. SQL Editor execution would not automatically record the migration. In addition, the migration directory contains companion `.down.sql` files sharing version prefixes with their forward files; their handling by the CLI has not been verified.

No source migration was changed. The only file created in this phase is this report.

## 1. Recovery strategy

### Findings

| Area | Evidence and limitation | Assessment |
|---|---|---|
| Supabase-managed backups | The Phase 3.4 dashboard inspection found no project backup available on the current Free plan. Supabase documents PITR and project restoration separately; no restorable recovery point was created or tested here. | **BLOCKED** |
| Logical database export | The Supabase CLI [`db dump` documentation](https://supabase.com/docs/reference/cli/supabase-db-dump) says the default dump excludes managed schemas including `auth` and `storage`, as well as schemas created by extensions; it also contains no data or custom roles by default. Separate schema/data/role handling is needed for a useful database restore. | **NOT A COMPLETE PROJECT BACKUP** |
| Auth users and settings | The prior catalog/dashboard inspection found approximately 10 Auth users, but no Auth rows were read. The default CLI dump excludes `auth`; project Auth configuration is also not a database-only backup. Users and identities need a separately documented, securely handled preservation/restore procedure. | **NOT VERIFIED / MUST PRESERVE** |
| Storage | The default CLI dump excludes `storage`. A database dump does not contain the actual stored-file bytes. Existing bucket metadata, object metadata, policies, and stored files were not inspected for contents or exportability. | **NOT VERIFIED / MUST PRESERVE** |
| Vault | The catalog showed the `vault` schema and an extension-managed table, but its data was not queried. Supabase's [backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) states that backups do not contain the per-project encryption root key. A database export alone therefore cannot establish decryptable Vault recovery. No key was accessed or exposed. | **NOT VERIFIED / MUST PRESERVE** |
| Consistency and restoration | Independently exporting database, Auth, Storage files/metadata, and Vault does not by itself prove a consistent point-in-time recovery. No quiesced export or restore rehearsal to an isolated project has been performed. | **BLOCKED** |

### Safe recovery conclusion

A logical SQL export is **not** a complete, verified project backup. Before any schema write, the owner must select a recovery approach that explicitly covers database schema and data, Auth users/identities and settings, Storage metadata and actual files, Vault ciphertext and its root-key recovery, and relevant project configuration. Freeze application writes while capturing the separate components, retain exports securely outside the project, and rehearse restoration in a separate disposable project. Do not copy secrets into this repository, report, or chat. Do not upgrade the plan as part of this phase.

If a complete and tested recovery path cannot be established without changing the plan, this blocker remains outstanding; do not proceed on the assumption that a database dump is enough.

## 2. Migration history and one-migration procedure

### Repository state

- No `supabase/config.toml`, `supabase/config.json`, or `supabase/config.jsonc` was found.
- `package.json` has no Supabase CLI dependency or migration script.
- `supabase/migrations` contains four SQL files:
  - `202611230001_gma_production_core_v2.sql`
  - `202611230001_gma_production_core_v2.down.sql`
  - `202612170001_parent_pin_atomic_verification.sql`
  - `202612170001_parent_pin_atomic_verification.down.sql`
- The staging catalog and Phase 3.3 report show no `supabase_migrations.schema_migrations` history table or records.

### How the supported CLI workflow records history

Supabase's [`db push` documentation](https://supabase.com/docs/reference/cli/supabase-db-push) states that it pushes local migrations, creates `supabase_migrations.schema_migrations` on first use, and records a migration version after that migration succeeds. Supabase's [migration guide](https://supabase.com/docs/guides/deployment/database-migrations) says `db push` compares the local migration folder with that table and applies migrations not yet recorded, in order.

The documented `db push` and `migration up` commands do **not** expose a per-version selector. `--include-all` includes all local migrations absent from history; it is not a one-file selector. Because this project has no remote history and two forward migrations in its local migration folder, the runbook instruction to run `supabase db push --include-all` cannot be used for the baseline-only authorization. It risks applying the later PIN migration as well.

`supabase migration repair --status applied` can insert a history record without executing a migration. That would fabricate history if used to bypass execution and is explicitly not an approved solution here. Do not use it to mark this baseline applied.

### SQL Editor compatibility

The runbook proposes pasting the baseline into SQL Editor “if deploying without CLI migration history.” That executes the SQL but does not automatically create the CLI migration record. Supabase warns that direct remote schema changes through SQL Editor bypass migration history and can make later `db push` operations fail with sync errors. Therefore this route is **not compatible with the repository's normal CLI-tracked migration workflow** unless a separate, owner-approved migration-management plan is adopted. No history row should be inserted manually.

### Migration packaging concern

The companion `.down.sql` files are in the same migration directory as their forward migrations and share the same timestamp prefixes. Supabase documents forward migration filenames as `<timestamp>_<name>.sql`. The current CLI's exact handling of these companion files—and any duplicate-version validation—was not tested because the CLI is not configured in this repository. Do not assume the `.down.sql` files will be ignored by migration discovery.

### Proposed, unexecuted path

1. Keep the existing repository files untouched.
2. In a separate temporary/disposable CLI work directory, prepare a valid Supabase configuration and include **only** the approved baseline forward migration as a deployable migration. Do not include the later PIN migration or either `.down.sql` companion.
3. Validate that package with a local disposable database and the CLI's remote `db push --dry-run` behavior, confirming that the resolved target is exactly the staging project and the plan contains only the baseline.
4. If the CLI refuses or cannot prove that exact selection, stop and resolve the workflow before deployment; do not fall back to SQL Editor plus a fabricated history row.
5. After a successful, newly authorized CLI application, verify the automatically recorded version with `supabase migration list --remote` and a read-only query of `supabase_migrations.schema_migrations`.

This is a **candidate procedure, not a validated or authorized deployment command**. It needs CLI validation and renewed owner approval before any remote write.

## 3. Focused baseline review

### Migration-time effects

The complete baseline source was reviewed. Its header still says **“PHASE 1 REMEDIATION CANDIDATE — FOR INDEPENDENT REVIEW ONLY (DO NOT RUN)”**. It wraps its work in `BEGIN`/`COMMIT` and creates the `extensions` and `gma_private` schemas (the former with `IF NOT EXISTS`), requests `pgcrypto` in `extensions`, and defines 24 `public` tables and four `gma_private` tables, along with indexes, constraints, functions, triggers, RLS policies, and grants.

No top-level `DROP`, `TRUNCATE`, or `DELETE` statement was found. INSERT/UPDATE/DELETE statements occur inside function bodies and are not invoked merely by creating those functions. The source does contain:

- `gma_private.consume_rate_limit()`, which deletes stale rows from its GMA rate-limit table when called.
- `gma_private.revoke_auth_user_sessions(uuid)`, which deletes matching rows from `auth.sessions` when explicitly called. It is granted to `service_role`; the migration itself does not call it.
- Academic workflow and PIN functions that perform DML when invoked later.

The baseline references `auth.users` with foreign keys and defines the session-revocation function against `auth.sessions`; it does not create, drop, or alter the Supabase-managed Auth, Storage, or Vault schemas or tables. Those platform data sets remain out of scope and must be preserved.

### RLS, grants, ownership, extensions, and sequence preflight

- The source enables and forces RLS on the public tables and defines scoped policies. This is a source review only; it is not evidence of a deployed or operational policy set.
- `SECURITY DEFINER` routines set explicit `search_path` values in the source. Public schema grants are revoked before explicit `authenticated`/`service_role` grants; `gma_private` is restricted to `service_role`.
- No explicit object-owner changes were found. Ownership will depend on the role used to execute the migration; because the execution path is unresolved, the resulting owner has not been established.
- The Phase 3.3 catalog recorded `pgcrypto` 1.3 in `extensions`. The baseline's `CREATE EXTENSION IF NOT EXISTS` is consistent with that observed extension location.
- The baseline revokes privileges on all public tables, sequences, and functions. In the confirmed staging project, the read-only catalog query on 18 December 2026 returned **0 public sequences** and a second query returned **0 public routines**. Phase 3.3 had already verified no public tables. Thus those broad revokes had no existing public table/sequence/routine objects to affect in the observed catalog. This does not substitute for the immediate pre-deployment check.
- No migration-time operation is shown to copy or delete existing Auth, Storage, or Vault rows. Database objects and runtime function bodies still require normal post-deployment checks if the owner later authorizes deployment.

### Rollback limitation

[`202611230001_gma_production_core_v2.down.sql`](./supabase/migrations/202611230001_gma_production_core_v2.down.sql) drops the GMA functions, all 24 public tables, all four private tables, and `gma_private`. It is destructive and does not preserve academic data created after deployment. It is suitable only for a disposable database where data loss is intended; it is not a recovery procedure. Recovery from a populated staging deployment must use a rehearsed restore strategy, not this down migration.

## 4. Blockers and release decisions

| Blocker | Evidence | Risk | Proposed resolution | Required owner decision | Status |
|---|---|---|---|---|---|
| No complete restorable recovery point | Free-plan Backups page previously showed no project backup; CLI dump excludes managed schemas by default; Storage file bytes and Vault root key are not in a normal database dump; no restore drill exists. | Existing Auth users, files, Vault data, or cross-service consistency may not be recoverable after a failed change. | Document and rehearse a secure, consistent recovery method covering database, Auth, Storage, Vault, and configuration, or keep the project unchanged. | Approve the recovery boundary and accept the demonstrated restore result before any write. | **BLOCKED** |
| No proven one-migration CLI package | No CLI config/dependency; no migration history; two forward migrations are present; `db push --include-all` includes unapplied migrations. | An unauthorized later migration could be applied, or the database may be left out of sync. | Validate a separate CLI work directory containing only the baseline forward migration with a local test and a target-checked dry run. | Approve the exact package and execution procedure only after the dry-run proves one migration and the intended staging target. | **BLOCKED** |
| SQL Editor bypasses migration history | Runbook's SQL Editor alternative does not itself populate `supabase_migrations.schema_migrations`; Supabase warns direct remote schema changes bypass CLI history. | Future migration pushes can fail or the recorded history can misrepresent actual database state. | Use the supported CLI migration workflow, which records a version after successful execution; do not manually fabricate history. | Choose and approve the tracked workflow; no manual history insert is authorized. | **BLOCKED** |
| Companion down files may interfere with migration discovery | Two `.down.sql` companions reside alongside forward migrations and share their timestamp prefixes. CLI parsing/discovery has not been validated. | CLI may reject duplicate versions or include unintended SQL in migration planning. | Test CLI discovery in an isolated work directory and package only the approved forward migration. Do not rename or remove repository files in this phase. | Approve a packaging convention after the isolated test. | **NOT VERIFIED** |
| Baseline still marked DO NOT RUN | The migration header remains a candidate for independent review only. | Executing before release approval would contradict the migration's own status and bypass its review gate. | Complete and record the independent release review; change the label only through a separately approved source change. | Explicitly approve or reject the exact baseline revision. | **REQUIRES OWNER APPROVAL** |
| Baseline down migration is destructive | Down file drops all GMA tables/functions and `gma_private`. | Running it after data entry permanently deletes academic records and credentials. | Treat it as disposable-environment teardown only; use a restore drill for recovery. | Confirm acceptance that rollback means restoring a tested backup, not applying this down file. | **VERIFIED — LIMITATION; APPROVAL REQUIRED** |

## 5. Release recommendation

**Do not deploy the baseline yet.** The source review found no top-level destructive DML/DDL against Supabase-managed Auth, Storage, or Vault objects, and the staging catalog contains no public tables, sequences, or routines at the time checked. Those observations do not resolve recovery, CLI selection/history, companion-file discovery, or the explicit DO NOT RUN release status.

### Exact next actions

1. Have the project owner approve a recovery plan that covers database, Auth, Storage files and metadata, Vault key handling, and a successful restore rehearsal to an isolated project. Do not change the Free plan as part of this phase.
2. Validate CLI migration discovery and a one-migration package in a disposable local/project context. Keep all existing repository migration files unchanged; exclude the PIN forward migration and all down scripts from the temporary deployable set.
3. Confirm a dry-run names project `tvcornjotpavlgfnapvk`, branch `main Production`, and only `202611230001_gma_production_core_v2.sql`. If any detail differs, stop.
4. Obtain an independent review disposition for the baseline's DO NOT RUN header and explicit owner approval of the exact source revision and deployment method.
5. Immediately before a separately authorized deployment, rerun read-only project identity, migration-history, schema, function, grant, and public-sequence preflight checks. Apply nothing until every gate passes.
6. After a separately authorized CLI application, verify the migration history record and catalog state. Do not claim application workflows are operational based only on schema existence.

## 6. Activity and validation record

- **Read-only dashboard/catalog activity:** project reference and branch reconfirmed; SELECT-only public sequence query returned 0 rows; SELECT-only public routine/ACL query returned 0 rows.
- **Local source reviewed:** staging runbook, `package.json`, migration directory/config presence, complete baseline migration, and baseline down migration.
- **External documentation reviewed:** Supabase CLI `db dump`, `db push`, migration workflow, backup, and restore documentation (links above).
- **Tests/build:** none run; this phase changed no application code.
- **Remote writes, migrations, deployments, configuration/secrets changes, and production access:** none.
- **Credentials/secrets:** none requested, read, or recorded.

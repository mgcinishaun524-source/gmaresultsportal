# GMA Results Portal - Phase 3.1 Staging Deployment Package

**Date:** 17 December 2026

**Scope:** Local staging preparation only. No Supabase project was contacted, no migration was executed, no Edge Function was deployed, no remote setting or secret was changed, and no database or remote data was modified.

## 1. Workspace backup and checkpoint procedure

### Git status

The workspace root does not contain `.git` metadata. The parent `C:\Users\thula\Downloads` directory also does not contain `.git`.

This is not evidence of a clean or dirty repository. Git status and diff cannot be evaluated. Do not initialize Git just to create this package; initializing would alter the workspace setup and require a separate decision.

### Local checkpoint

A source-only checkpoint was created outside the workspace at:

`C:\Users\thula\.copilot\session-state\29d139f5-af45-4134-8510-fb4173b11211\files\GMA_MVP_Checkpoint_20261217`

Excluded generated directories:

- `node_modules`
- `dist`
- `.git`

The checkpoint preserves source, migrations, tests, reports and configuration templates but not generated dependencies/build output.

Before staging work, keep:

1. A second copy of the candidate migrations.
2. A copy of `bun.lock`.
3. A copy of this package and the exact migration approval.
4. A staging database backup or snapshot created only after staging access is authorized.

Do not restore or overwrite existing workspace files as part of staging preparation.

## 2. Forward rollback review

The forward rollback at `supabase/migrations/202612170001_parent_pin_atomic_verification.down.sql` previously restored only `verify_learner_pin`.

It has been corrected locally to restore:

- `verify_learner_pin`.
- `set_learner_pin`.
- `change_learner_pin`.
- Service-role-only execute grants for all three functions.
- Credential session revision behavior through the same session-versioned RPC signatures.

The rollback intentionally does not drop:

- Learner rows.
- Credential rows.
- PIN hashes.
- Academic records.
- Audit records.
- `pin_session_version`.

The `pin_session_version` column is preserved because it is operational credential state. Dropping it could invalidate session continuity and would be destructive.

Irreversible or uncertain behavior:

- The rollback does not recreate an earlier vulnerable or pre-Phase-2 function implementation.
- It cannot prove the prior function definition, migration history or current production schema.
- It must be reviewed against the exact baseline before use.
- It does not restore a deleted function owner or restore grants to a prior state.
- It cannot recover corrupted hashes, deleted records or an unbacked database.

The rollback remains candidate source and was not executed.

## 3. Forward migration review

### Required objects

The forward migration requires:

- `public.learners`.
- `gma_private.learner_pin_credentials`.
- `gma_private` and `extensions` schemas.
- `pgcrypto` exposed as `extensions.crypt` and `extensions.gen_salt`.
- Existing `set_learner_pin` and `verify_learner_pin` function signatures or equivalent objects.

### Dependency order

1. Verify migration history and the exact baseline schema.
2. Run normalized duplicate Student ID preflight.
3. Refuse duplicates without merge/delete.
4. Create or retain the normalized global Student ID unique index.
5. Add `pin_session_version` as nullable, initialize it, then apply default/not-null constraints.
6. Replace `set_learner_pin`.
7. Replace `change_learner_pin`.
8. Replace `verify_learner_pin`.
9. Revoke browser and public execute permissions.
10. Grant private PIN RPC execute only to `service_role`.

### Function signatures

- `gma_private.set_learner_pin(uuid,text,uuid,boolean)`
- `gma_private.change_learner_pin(uuid,uuid,text,text)`
- `gma_private.verify_learner_pin(text,text)`

### Security-definer behavior

All three credential functions use `SECURITY DEFINER` and explicit search paths. The migration source must be executed only with a reviewed, non-browser role.

Required live checks:

- Function owner is the intended migration owner.
- Execute permission is absent from `PUBLIC`, `anon` and `authenticated`.
- Execute permission exists for `service_role`.
- Search path prevents object hijacking.
- Credential RPC calls remain private.

### RLS compatibility

The credential table is private, and the migration is candidate source. Live checks must confirm:

- `gma_private` is not exposed by PostgREST.
- Browser roles cannot read or mutate credentials.
- Service-role RPC calls work.
- Public `learners` RLS remains enforced for browser roles.

### Duplicate Student IDs

The forward migration contains a duplicate guard and `CREATE UNIQUE INDEX IF NOT EXISTS`.

It does not resolve duplicate rows. Duplicate IDs require an authorized data-owner decision. No merge or delete is permitted by this package.

### Session revision consistency

`set_learner_pin` and `change_learner_pin` increment `pin_session_version`.

`verify_learner_pin` returns the current revision.

Any future PIN-reset or PIN-change function must increment the revision and must not accidentally reset it.

## 4. Staging deployment checklist

### Phase A: Workspace approval

- [ ] Source checkpoint copied outside the workspace.
- [ ] `bun.lock` copied.
- [ ] Candidate/forward migrations identified.
- [ ] No `.env` file contains real credentials.
- [ ] No production URL or key is present in browser configuration.
- [ ] Explicit migration owner approves the exact migration path.

### Phase B: Staging project verification

- [ ] Confirm project name `GMA_Results_Portal_Staging`.
- [ ] Confirm the exact staging project reference by project settings.
- [ ] Confirm the project region is intentionally `ap-southeast-2`.
- [ ] Confirm it is separate from GMA Exam Portal.
- [ ] Confirm no production data or Auth users are copied.
- [ ] Create a staging backup/snapshot point.

### Phase C: Preflight

- [ ] Confirm staging PostgreSQL and extension availability.
- [ ] Confirm migration history.
- [ ] Confirm whether the original migration is already applied.
- [ ] Run `supabase/verification/preflight_duplicate_student_ids.sql`.
- [ ] Require zero duplicate normalized Student IDs.
- [ ] Confirm `gma_private` is excluded from browser/PostgREST access.
- [ ] Confirm no conflicting GMA objects exist.
- [ ] Confirm forward rollback is approved.

### Phase D: Migration selection

Use the fresh-install migration when:

- The project is confirmed empty or has no applied GMA migration baseline.
- No conflicting GMA objects exist.
- Independent SQL review is complete.
- The original candidate migration is approved.

Use the forward migration when:

- The original migration or equivalent objects/functions are already applied.
- Migration history is known.
- Duplicate Student ID preflight passes.
- A new forward migration is the only approved change.

Do not reapply or edit an already applied migration file.

### Phase E: Migration application

Only after explicit approval:

1. Take a staging snapshot/backup.
2. Select the fresh or forward path.
3. Apply through an audited migration process.
4. Verify migration completion.
5. Verify migration history.
6. Verify schemas, tables, functions, triggers, indexes and grants.
7. Verify `pin_session_version`.
8. Verify duplicate Student ID index.
9. Verify private PIN RPC grants.
10. Keep the destructive down migration unused.

### Phase F: Edge Function deployment

Deploy only after database verification:

- `bootstrap-first-admin`
- `admin-manage-staff`
- `staff-login`
- `staff-change-password`
- `parent-pin-auth`

Before deployment:

- Configure staging-only secrets.
- Configure exact staging CORS origins.
- Leave `GMA_TRUSTED_PROXY_IP_HEADER` unset until ingress overwrite is proven.
- Verify no service-role key is browser-visible.
- Record deployed function versions.

### Phase G: Synthetic test accounts

Create synthetic-only test identities:

- Active administrator.
- Headteacher.
- Teacher.
- Second teacher.
- Two synthetic classes.
- Multiple synthetic subjects.
- Multiple synthetic learners.
- Parent PIN cases for active, locked, reset and changed PIN states.
- One cross-school isolation learner.
- One tied-mark class set.
- One incomplete-mark set.
- One correction case.
- One unpublished term.
- One published term.

Do not use real learner names, PINs, phone numbers or school records.

### Phase H: Post-migration verification

- [ ] `gma_private.learner_pin_credentials` exists.
- [ ] `pin_session_version` exists and is not null.
- [ ] `verify_learner_pin`, `set_learner_pin` and `change_learner_pin` exist.
- [ ] Browser roles cannot execute private credential RPCs.
- [ ] Service role can execute required private RPCs.
- [ ] Global normalized Student ID unique index exists.
- [ ] RLS and FORCE RLS remain active.
- [ ] Anon and cross-school reads return zero rows.
- [ ] Workflow tables reject direct DML.
- [ ] Parent PIN verification is active.
- [ ] Atomic PIN change increments the session revision.
- [ ] Old parent tokens are rejected after PIN change/reset.
- [ ] Inactive and transferred learner access is denied.
- [ ] Published-only report retrieval works.
- [ ] Complete/incomplete publication behavior is correct.

## 5. Staging environment variables

### Browser-safe variables

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- Optional `VITE_SUPABASE_PUBLISHABLE_KEY`

### Edge secrets

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GMA_BOOTSTRAP_SECRET`
- `GMA_PARENT_SESSION_SECRET`
- `GMA_ALLOWED_ORIGINS`
- `GMA_INTERNAL_AUTH_DOMAIN`
- `GMA_DEFAULT_SCHOOL_NAME`
- `GMA_TRUSTED_PROXY_IP_HEADER`

### Live test variables

- `STAGING_SUPABASE_URL`
- `STAGING_SUPABASE_ANON_KEY`
- `STAGING_ADMIN_USERNAME`
- `STAGING_ADMIN_PASSWORD`
- `STAGING_BOOTSTRAP_SECRET`
- `STAGING_TEST_ORIGIN`
- `STAGING_RUN_DESTRUCTIVE`

Keep `STAGING_RUN_DESTRUCTIVE=false` or unset until staging owner explicitly approves synthetic destructive tests.

## 6. Rollback and recovery procedure

Preferred:

1. Stop further migrations/deployments.
2. Preserve the staging database snapshot.
3. Remove or pause traffic from the failed release.
4. Review migration and Edge Function versions.
5. Use the approved forward rollback or snapshot restore.
6. Verify credential rows and academic snapshots remain intact.
7. Verify `pin_session_version` remains consistent.
8. Verify all PIN RPC signatures and grants.
9. Re-run read-only schema/security checks.
10. Obtain explicit approval before retrying the migration.

Do not use `202611230001_gma_production_core_v2.down.sql` as ordinary rollback. It drops GMA tables and schemas.

The forward rollback must be independently reviewed before use.

## 7. Explicit approval gates

Remote work may proceed only after each gate passes:

| Gate | Required approver/evidence |
|---|---|
| Workspace checkpoint | Technical owner confirms backup is retained |
| Staging isolation | Technical owner confirms separate project and no production linkage |
| Migration baseline | DBA/technical owner confirms actual migration history |
| Duplicate-ID preflight | Data owner resolves or confirms zero duplicates |
| Migration SQL | Independent technical reviewer approves candidate/forward SQL |
| Forward rollback | Reviewer approves data-preserving rollback procedure |
| Edge secrets | Staging owner approves generated staging-only secrets |
| Trusted ingress | Infrastructure owner proves header overwrite/trusting |
| Synthetic data | Technical owner confirms synthetic and isolated records |
| Post-migration verification | Technical/security owner signs role/RLS/Edge workflow results |

No gate should be considered passed solely by source or local test evidence.

## 8. Local validation completed

| Check | Command | Exit | Result |
|---|---|---|---|
| TypeScript | `bun run lint` | 0 | Passed |
| Production build | `bun run build` | 0 | Passed |
| Security | `bun test tests\phase1_security_integrity.test.ts` | 0 | 22 passed, 0 failed, 233 assertions |
| PIN concurrency | `bun test tests\phase24_parent_pin_concurrency.test.ts` | 0 | 7 passed, 0 failed, 34 assertions |
| Calculation | `bun test tests\phase15_remediation.test.ts` | 0 | 6 passed, 0 failed, 42 assertions |
| Mocked integration | `bun test tests\phase2_remote_integration.test.ts` | 0 | 4 passed, 0 failed, 150 assertions |

Build warnings:

- Vite native config loader warns about `__dirname`.
- Main bundle remains above Vite's advisory size threshold.

These local results do not prove live migration or deployment.

## 9. What changed locally

The completed local change for this phase:

- Completed the forward data-preserving rollback with `verify_learner_pin`, `set_learner_pin` and `change_learner_pin`.
- Preserved credential and academic data in the rollback package.
- Added structural rollback assertions to `tests/phase1_security_integrity.test.ts`.
- Created this staging deployment package.

No migration or remote deployment was performed.

## 10. Remaining blockers

- No Git repository metadata.
- No staging migration history.
- No live migration execution.
- No live RLS/RPC/Edge verification.
- No live proxy-ingress proof.
- No live parent-session revision proof.
- No live aggregate rate-limit control.
- No live synthetic workflow evidence.
- Forward migration rollback must still be tested in disposable staging.

## 11. Final status

**Phase 3.1 local package: COMPLETE.**

**Staging deployment: NOT READY.**

The repository has a source-level deployment package and local test evidence, but it is blocked by migration history, live database verification, Edge deployment, synthetic data and independent approval gates.

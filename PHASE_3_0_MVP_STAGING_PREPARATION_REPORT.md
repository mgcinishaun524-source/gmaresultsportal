# GMA Results Portal - Phase 3.0 MVP Staging Preparation Report

**Date:** 17 December 2026

**Scope:** Local source and runtime preparation only. No Supabase project was contacted, no migration was executed, no Edge Function was deployed, no remote setting or secret was changed, and no database or staging data was modified.

## 1. Git status and changed-file summary

The workspace is not a Git repository, so `git status` and `git diff` could not be executed. The repository metadata may be absent or the workspace may not have been initialized. A Git status cannot therefore be claimed.

The recently modified Phase 2A.6 and supporting files are:

- `supabase/functions/parent-pin-auth/index.ts`
- `supabase/functions/_shared/supabaseAdmin.ts`
- `supabase/migrations/202611230001_gma_production_core_v2.sql`
- `supabase/migrations/202611230001_gma_production_core_v2.down.sql`
- `supabase/migrations/202612170001_parent_pin_atomic_verification.sql`
- `supabase/migrations/202612170001_parent_pin_atomic_verification.down.sql`
- `tests/phase1_security_integrity.test.ts`
- `tests/phase2_remote_integration.test.ts`
- `tests/phase24_parent_pin_concurrency.test.ts`
- `PHASE_2A_5_INDEPENDENT_PIN_VERIFICATION_REPORT.md`
- `PHASE_2A_6_PARENT_PIN_EDGE_FUNCTION_SECURITY_REVIEW.md`

Older Phase 2A reports and source remediation files also remain in the workspace.

No accidental production configuration change was found. `.env.example` contains placeholders, and no actual service-role credential or production database reference was found in source.

An unfinished implementation remains: remote academic modules are still disabled by default, and live Supabase migration, RPC and Edge behavior is not verified.

## 2. Actual test results

| Check | Command | Exit code | Actual result |
|---|---|---|---|
| TypeScript validation | `bun run lint` | 0 | Passed |
| Production build | `bun run build` | 0 | Passed; 1,761 modules transformed |
| Security integrity | `bun test tests\phase1_security_integrity.test.ts` | 0 | 22 passed, 0 failed, 229 assertions |
| PIN concurrency | `bun test tests\phase24_parent_pin_concurrency.test.ts` | 0 | 7 passed, 0 failed, 34 assertions |
| Calculation policy | `bun test tests\phase15_remediation.test.ts` | 0 | 6 passed, 0 failed, 42 assertions |
| Mocked integration | `bun test tests\phase2_remote_integration.test.ts` | 0 | 4 passed, 0 failed, 150 assertions |

Build warnings:

- Vite reports `vite.config.ts:11:27` uses `__dirname`, while native config loading plans to require `import.meta.dirname`.
- Main JavaScript bundle is about 1,013.11 kB / 235.32 kB gzip, above Vite's 500 kB advisory threshold.

The phase1 suite logs expected database-error and malformed-result messages during fail-closed tests; these are expected test output, not test failures.

No live staging suite was run.

## 3. MVP functionality matrix

| Workflow | Source classification | Readiness assessment |
|---|---|---|
| Administrator authentication | Implemented in source; staff login Edge Function, Supabase Auth and mandatory password rotation | Requires live staging verification |
| Teacher authentication | Implemented in source; staff login Edge Function, Supabase Auth and role session | Requires live staging verification |
| Headteacher authentication | Implemented in source; staff login role and role guard | Requires live staging verification |
| Class and subject management | Implemented in source in local and remote repository methods/UI | Requires live staging verification |
| Learner management | Implemented in source, including local/remote add and PIN reset routes | Requires live staging verification |
| Academic year and term management | Implemented in source in UI and repository methods | Requires live staging verification |
| Teacher CA/exam mark entry | Implemented in source; SpreadsheetGrid, calculation guard and save RPC | Requires live staging verification |
| Draft saving and submission | Implemented in source; local draft mutations and submission RPC | Requires live staging verification |
| Headteacher approval and return | Implemented in source in UI and `gma_review_submission` RPC | Requires live staging verification |
| Administrator publication | Implemented in source; administrator-only RPC and publication UI | Requires live staging verification |
| Parent Student ID/PIN authentication | Implemented in source with Edge, bcrypt and HMAC token | Requires live staging verification |
| Published report retrieval | Implemented in source; published snapshot-only Edge query | Requires live staging verification |
| Report-card calculations/ranking | Implemented in source; 30/70, grade tiers and mean/competition ranking helpers | Requires live staging verification |
| Historical results access | Implemented in source through snapshot/version UI and SQL snapshot fields | Requires live staging verification |

### MVP source strengths

- Role-specific routes and `RoleGuard` deny unauthenticated and role-mismatched routes.
- Staff temporary-password rotation is enforced at the route guard.
- Local browser persistence exists for offline/MVP demonstration.
- Mark entry validates 100/100 policy and missing marks.
- Submission and publication have completeness and approval logic.
- SQL publication snapshots preserve policy and ranking fields.
- Parent login uses no plaintext browser PIN and no browser-side parent token persistence.
- Remote module flags all default to false.

### MVP source gaps

- The complete global default remains `workflowsSwitchedToRemote: false`.
- The live SQL migration and Edge functions have not been deployed or executed.
- Remote staff, learner, marks and publication behavior is not live-verification evidence.
- The forward migration has only partial rollback coverage for `set_learner_pin`, `change_learner_pin` and session revision.
- Historical snapshot and cross-term behavior remains live-unverified.
- The live staging test suite is opt-in and will skip unless staging environment variables are supplied.

## 4. Environment configuration requirements

### Browser-safe staging variables

| Variable | Purpose | Handling |
|---|---|---|
| `VITE_SUPABASE_URL` | Staging Supabase project URL | Browser-safe placeholder required |
| `VITE_SUPABASE_ANON_KEY` | Staging publishable/anon key | Browser-safe |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Optional publishable-key alias | Browser-safe fallback |

The browser client rejects placeholder URLs and keys and falls back to local mode.

### Edge Function staging secrets

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Staging Supabase project URL |
| `SUPABASE_ANON_KEY` | Staging anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged Edge/SQL client key |
| `GMA_BOOTSTRAP_SECRET` | One-time initial administrator setup |
| `GMA_PARENT_SESSION_SECRET` | HMAC parent session signing |
| `GMA_ALLOWED_ORIGINS` | Exact staging frontend origins |
| `GMA_INTERNAL_AUTH_DOMAIN` | Optional internal staff auth email domain |
| `GMA_DEFAULT_SCHOOL_NAME` | Optional bootstrap school name |
| `GMA_TRUSTED_PROXY_IP_HEADER` | Set only after ingress trust verification |

### Optional live staging test variables

- `STAGING_SUPABASE_URL`
- `STAGING_SUPABASE_ANON_KEY`
- `STAGING_ADMIN_USERNAME`
- `STAGING_ADMIN_PASSWORD`
- `STAGING_BOOTSTRAP_SECRET`
- `STAGING_TEST_ORIGIN`
- `STAGING_RUN_DESTRUCTIVE`

### Configuration verification

- `.env.example` contains placeholder Supabase values only.
- No production Supabase URL was found hardcoded in application source.
- No service-role key was found in `src/`.
- Service-role key references are in Edge Function server configuration and documentation only.
- Staging and production secrets should remain separate.
- The live staging suite is designed to skip when staging variables are absent.

## 5. Migration readiness

### Migration paths

#### Fresh-install path

- `supabase/migrations/202611230001_gma_production_core_v2.sql`
- It creates all public/private structures, pgcrypto, RLS, grants, functions and triggers.
- The original header marks it as independent-review candidate and DO NOT RUN.
- It is not evidence of successful SQL execution.

#### Existing-database forward path

- `supabase/migrations/202612170001_parent_pin_atomic_verification.sql`
- It refuses duplicate normalized Student IDs.
- It creates or retains the normalized global Student ID unique index.
- It adds `pin_session_version`.
- It recreates credential, verification and atomic change PIN functions.

The forward path is appropriate only after migration history and current objects/functions are verified.

### Preflight

Before selection or execution:

1. Confirm the staging project and migration history.
2. Confirm whether the original migration or an equivalent schema is already applied.
3. Run `supabase/verification/preflight_duplicate_student_ids.sql`.
4. Require zero duplicate normalized IDs.
5. Confirm `pgcrypto`, Supabase Auth and required schemas exist.
6. Confirm `gma_private` is excluded from browser/PostgREST schema exposure.
7. Review function grants and ownership.

### Rollback

- `202611230001_gma_production_core_v2.down.sql` destroys all GMA public/private tables and schema. It is not an ordinary rollback.
- `202612170001_parent_pin_atomic_verification.down.sql` is data-preserving but currently restores `verify_learner_pin` only.
- The forward rollback should also preserve/redefine `set_learner_pin` and `change_learner_pin` before it is considered complete.
- No forward migration has been tested or executed.

## 6. Confirmed staging blockers

1. No staging migration history or database baseline has been inspected.
2. No live PostgreSQL migration execution or syntax verification exists.
3. No live RLS/grants/role-isolation verification exists.
4. No live Edge Function deployment or secret verification exists.
5. Parent PIN concurrency and atomic change behavior have local source fixes but no live PostgreSQL proof.
6. Parent session revision behavior has no live Supabase verification.
7. Trusted proxy ingress trust is not verified.
8. Aggregate rate-limit storage controls are not implemented or verified.
9. Remote academic module flags remain false.
10. Duplicate Student IDs are unknown until staging preflight executes.
11. The forward migration rollback does not fully restore all new PIN functions.

## 7. Non-blocking improvements

- Split the large 1,013 kB Vite bundle through route or feature code splitting.
- Replace Vite `__dirname` usage with `import.meta.dirname` if supported by the chosen toolchain.
- Add a dedicated live concurrency test file rather than relying on structural/mock tests.
- Add browser-level report-card print/PDF visual validation.
- Add staged backup/PITR and restore drills.
- Consolidate outdated report claims that describe earlier 40/60 or total-mark implementation.
- Complete frontend and SQL policy parity tests with live approved configuration.

These improvements do not block source compilation or MVP staging preparation, but they should not replace live security and workflow gates.

## 8. Exact next actions to begin staging

Before any remote connection:

1. Obtain explicit staging deployment approval.
2. Use the separately created staging project only; never use or link GMA Exam Portal.
3. Confirm the exact staging project reference locally without exposing secrets.
4. Confirm migration history and choose either the fresh or forward path.
5. Run read-only duplicate Student ID preflight.
6. Obtain review approval for the forward or fresh migration.
7. Create staging-only browser variables and Edge secrets.
8. Configure exact staging CORS origins.
9. Complete forward migration rollback coverage for all PIN functions.
10. Apply the approved migration only after the migration history decision.
11. Deploy Edge Functions only after migration verification.
12. Create synthetic accounts and academic data.
13. Run live RLS, role, authentication, workflow, PIN and report tests.

No remote connection or deployment should occur before these actions are independently approved.

## 9. Final staging assessment

**Working source state:** The application is locally buildable and passes local TypeScript, build and mocked test suites.

**MVP staging readiness:** **NOT READY.**

The repository has enough source structure for a staging deployment candidate, but it lacks live migration, RLS, Edge, parent-session, PIN-concurrency, workflow and publication evidence.

The next action is a controlled staging deployment package review and explicit migration-path selection, not an immediate Supabase connection or remote deployment.

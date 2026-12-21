# GMA Phase 2A — Staging Readiness & Policy Compliance Audit

**Date:** 17 December 2026

**Scope:** Source audit and local source remediation only. No migration was executed; no database, production system or staging system was accessed; remote academic modules were not enabled.

**Status definitions:**

- **Verified:** Confirmed directly from source or executed local validation.
- **Assumption:** Inferred behavior that requires live or operator evidence.
- **Blocker:** A defect or missing verification that prevents controlled cutover.

## Executive assessment

The repository has useful local, SQL and UI structures, and mocked workflow tests demonstrate expected role separation and incomplete-mark gates. However, it is **not ready for Phase 2B live staging verification** until the academic policy mismatches, rate-limit availability concerns, parent identity ambiguity and migration approval concerns are resolved.

The most important gaps are:

1. SQL and bootstrap defaults are 40/60, not the approved 30/70 split.
2. The SQL migration and Bootstrap Edge Function do not enforce 30/70 or universal 100/100 configuration.
3. SQL and local class ranking use total subject marks, not mean final percentage.
4. SQL subject-ranking fields and class-average fields are not populated by publication snapshots.
5. Automated tests do not directly cover the complete approved grading table or mean-percentage ranking.
6. The only forward migration explicitly says “DO NOT RUN” and is not represented in migration history evidence.
7. Live RLS, hosted Edge Functions, Auth, grants and staging behavior remain unverified.
8. The trusted-proxy fix is conditional: configuration selects a header but does not prove that the edge proxy overwrites it. Inactive rate-limit rows now have age-based cleanup in the candidate migration, but pruning is opportunistic and not a hard aggregate-traffic limit.
9. The candidate migration now requires globally unique student IDs, preserving the existing Student ID + PIN login contract; existing data must be checked before applying it.

# Task 1 — Academic policy compliance audit

## Policy matrix

| Policy | Frontend | Backend/service | SQL | Report card | Test evidence | Assessment |
|---|---|---|---|---|---|---|
| 30% CA | Default is 30%. `AssessmentConfigPage` can alter it, but save does not lock to 30%. | `portalDefaults.ts` and service calculations default/use the supplied value. | Migration table default 40; fallback config 40; bootstrap config 40. | Header displays supplied CA weight. | Mocked tests mainly use 30/30 or 30/70; no exact database/bootstrap compliance test. | **Blocker — SQL and bootstrap contradict approved policy.** |
| 70% Examination | Default is 70%; UI permits arbitrary values whose sum is 100. | Service uses supplied weights. | Migration table default 60; fallback 60; bootstrap 60. | Header displays supplied examination weight. | Mocked tests use 30/70 in one RPC helper. | **Blocker — SQL and bootstrap contradict approved policy.** |
| CA maximum 100 | UI and default save both use 100. | Helper rejects above configured maximum; default is 100. | SQL permits 1–1000 and defaults to 100. | Raw CA shown and uses configured weight. | One custom 50-max test exists; no universal 100 live test. | **Partial — correct default but backend remains configurable above 100.** |
| Exam maximum 100 | UI and default save both use 100. | Helper rejects above configured maximum; default is 100. | SQL permits 1–1000 and defaults to 100. | Raw exam shown and uses configured weight. | One custom 75-max test exists; no universal 100 live test. | **Partial — correct default but backend remains configurable above 100.** |
| Missing marks = NULL/Unassessed | Grid marks missing values incomplete and disables submission. | Helper returns `null` for missing CA or exam. Submission and publication functions block. | `gma_save_subject_marks` stores `NULL`; submission/publication count missing marks. | Missing values render `—`; no false grade for missing final mark. | Local incomplete submission tests and mocked remote incomplete submission test exist. | **Compliant in source; live database verification missing.** |
| Grades A* 85–100, A 75–84, B 65–74, C 50–64, D 40–49, U 0–39 | Default scale matches exactly. Page can edit scale with no coverage/overlap validation. | Helper resolves inclusive integer tiers; no tier returns `- / Ungraded`. | Fixed fallback scale matches boundaries; configured scale is database-resolved. | Report card uses grades and scale descriptors. | Existing tests do not explicitly verify all approved boundaries. Mock remote scale uses an alternate scale (A* 75–100, A 65–74, B 55–64, C 45–54, U 0–44). | **Partial/blocker — UI/SQL fallback boundaries exist, but authoritative scale validation and tests are incomplete.** |
| Competition ranking 1,1,3 | Local subject and class ranking helpers use competition ranking. | Published-only filtering exists in report-card local logic. | Publication SQL uses PostgreSQL `rank()` for class totals, so it is competition ranking. | Subject rank column exists but published snapshots generally leave subject rank/class average null. | Generic rank test verifies `[1,1,3,null]`. No end-to-end subject rank/tied report test. | **Partial — tie semantics exist locally/SQL, but subject snapshot fields and mean ranking are incomplete.** |
| Mean percentage across complete published subject marks | Local report card currently totals subject marks and ranks by total; average is calculated for display. | Local report-card aggregate uses a sum and count; no mandatory identical subject-completeness check for ranking. | Publication SQL ranks by `sum(final_mark)`, not mean percentage. | Snapshot stores `average_percentage`, class position and total marks, but SQL snapshot rank is based on total. | Mocked workflow calculates average as total divided by subject count but snapshot class position is hardcoded/tested, not mean-ranking tested. | **Blocker — does not implement approved mean-percentage ranking.** |
| Incomplete assessments block submission/publication | Submission button disabled; service checks missing marks and publication checks missing marks. | Remote/local operations block missing or unapproved work. | Submission RPC and publication RPC count missing marks and block. | Parent report requires published snapshot; report UI does not publish incomplete data. | Incomplete submission and publication gates are represented in mocked/in-process tests. | **Compliant by source; live RPC behavior unverified.** |

## Frontend implementation findings

### Strengths

- `src/services/api/portalDefaults.ts` stores 30/70, 100/100 and the approved pass mark 50.
- `src/utils/academicCalculations.ts` normalizes component values, rejects out-of-range marks and represents missing components as `NULL`.
- `src/components/marks/SpreadsheetGrid.tsx` identifies incomplete rows and prevents submission.
- `src/services/api/portalService.ts` blocks local submission and publication for incomplete marks.
- `src/components/reportCard/OfficialReportCard.tsx` shows `—` for missing marks and uses the active assessment config.
- `src/components/common/RoleGuard.tsx` rejects unauthenticated and role-mismatched routes.

### Compliance gaps

- The assessment configuration page accepts arbitrary weights, subject to only a sum-of-100 rule.
- It hard-codes maximum CA/exam to 100 but does not expose or validate universal policy configuration.
- The grading-scale editor has no no-gap, no-overlap or 0–100 coverage validation.
- The local report-card ranking uses `totalMarks`, not mean percentage.
- The browser `calculateCompetitionRanks()` implementation is present, but live report-card behavior depends on the local/remote data snapshot.

## Backend implementation findings

### Strengths

- Mark saving recalculates only draft results and rejects non-draft edits.
- Submission and publication include incomplete-mark gates.
- Approved/published-only filtering is used for parent report-card logic.
- Corrections return the submission to resubmission state and require reapproval.

### Compliance gaps

- Backend default assessment values do not match approved policy.
- Assessment configuration is configurable without an application-level policy lock; SQL permits other weights and maxima.
- Parent and report snapshots rely on remote module cutover and snapshot implementation that is not yet live-tested.

## SQL implementation findings

### Strengths

- `gma_save_subject_marks` normalizes CA/exam by configured maxima.
- Missing marks remain `NULL` and submission/publication RPCs reject them.
- `gma_compute_grade` clamps to 0–100 and has approved integer fallback boundaries.
- `rank()` provides competition ranking for the SQL class result.
- `gma_publish_term_results` blocks incomplete, unapproved and pending-correction records.

### Compliance gaps

- Assessment config defaults are 40/60.
- Fallback assessment config is 40/60.
- Bootstrap initializes 40/60.
- SQL permits maxima up to 1000.
- SQL class ranking is by `SUM(final_mark)`, not mean percentage.
- SQL snapshot subject rank and class-average fields are not populated in the publication object.
- Configurable grading scales may produce gaps or overlaps; no SQL constraint validates complete no-gap coverage.

# Task 2 — Database migration audit

## Migration inventory

| File | Status | Migration role |
|---|---|---|
| `202611230001_gma_production_core_v2.sql` | Forward migration; header says independent review required and DO NOT RUN | Creates the complete V2.1 public/private schema, functions, triggers, RLS and grants |
| `202611230001_gma_production_core_v2.down.sql` | Destructive companion rollback | Drops all GMA tables/functions/triggers/private schema |

Only these two migration files exist. No earlier migration or migration-history evidence is present in the repository.

## Tables and relationships

The forward migration creates:

- Core organization: `schools`, `school_settings`, `school_sections`, `school_grades`, `academic_years`, `academic_terms`.
- People/structure: `staff_profiles`, `school_classes`, `subjects`, `learners`, `learner_enrollments`.
- Curriculum: `staff_class_assignments`, `staff_subject_assignments`, `class_subjects`, `learner_subject_enrollments`.
- Academic policy/results: `assessment_configs`, `grading_scales`, `subject_results`, `class_result_submissions`, `correction_requests`.
- Reporting: `terminal_comments`, `attendance_records`, `report_card_snapshots`, `audit_logs`.
- Private auth: `gma_private.system_bootstrap_state`, `staff_auth_identities`, `learner_pin_credentials`, `auth_rate_limits`.

Key relationship controls include composite school identifiers and composite foreign keys intended to prevent cross-school reference poisoning. The candidate migration now also enforces global uniqueness for `student_id` because the parent login API accepts no school discriminator. Before applying it to any existing data, check for duplicates across all schools.

## Functions

Important functions include:

- Identity/role helpers: `gma_actor_*`, `gma_is_active_admin`, `gma_is_active_headteacher`, class/subject assignment helpers.
- Calculation/configuration: `gma_resolve_assessment_config`, `gma_compute_grade`.
- Mark/workflow: `gma_save_subject_marks`, `gma_submit_class_results`, `gma_review_submission`, `gma_request_correction`, `gma_authorize_correction`.
- Academic reporting: comments, attendance and `gma_publish_term_results`.
- Private auth: PIN set/verify, rate-limit consume and auth-session revoke.
- Audit: audit-log writer and snapshot/workflow guard functions.

## Triggers

Verified trigger categories:

- Immutable audit logs.
- Staff governance and last-admin safeguards.
- Published-result workflow guards.
- Academic-term publication guards.
- Immutable report-card snapshots.
- Class-teacher assignment synchronization.

## RLS and grants

The migration enables RLS/force-RLS on public tables and defines role/school-scoped policies.

The migration:

- Revokes public/anon/authenticated table, sequence and function access.
- Grants explicit public-schema select/insert/update/delete sets to authenticated users.
- Grants workflow RPC execute only to authenticated users.
- Revokes private-schema access from public/anon/authenticated.
- Grants private and public service-role access.

These are source facts only; live behavior remains unverified.

## Migration dependencies

- `pgcrypto` must be available in the `extensions` schema.
- Public tables rely on ordered school/year/term/class/subject/learner creation.
- Composite foreign keys require composite uniqueness in parent tables.
- Workflow RPCs rely on staff identity, private auth tables and helper functions.
- Publication relies on class/subject enrolment and submission data.
- Down migration assumes no externally dependent objects and drops all GMA structures.

## Destructive or irreversible operations

- The down migration drops every GMA table and private table.
- It removes the private auth schema and all workflow functions.
- It may cascade/drop school data and cannot be treated as a normal rollback.
- The forward migration uses `BEGIN/COMMIT` but is marked not for running.
- It creates direct public DDL objects and may conflict with a partially applied or preexisting deployment.

## Potential migration conflicts

- No migration history or baseline table evidence.
- Reapplying could conflict with existing objects or incompatible deployed schemas.
- Assessment config and grading tables allow policy values that contradict approved policy unless application/configuration constraints are added.
- Grading scale and rank behavior are not policy-compliant.
- The new global learner-ID constraint will fail if existing data contains duplicate IDs across schools; perform a non-production duplicate preflight before applying.
- Supabase schema exposure must keep `gma_private` outside PostgREST.
- The migration is PostgreSQL 16+ but staging PostgreSQL and extension availability are not verified.

# Task 3 — Security audit

## Security strengths

| Area | Verified implementation |
|---|---|
| PIN storage | Learner PINs are bcrypt-hashed in `gma_private.learner_pin_credentials`; no plain-text storage was found in source. |
| Staff auth | Staff uses Supabase Auth and an internal identity mapping. |
| Parent sessions | HMAC-SHA256 signed parent token; memory-only in the portal; 30-minute default. |
| Published result isolation | Parent retrieval requires a published/current snapshot and signed learner/school identity. |
| Role separation | SQL RPCs resolve `auth.uid()` and enforce active staff role/assignment boundaries. |
| Publication | Only active administrators publish; SQL blocks missing/unapproved/pending-correction work. |
| Snapshot immutability | Snapshot and audit immutability triggers are defined. |
| RLS/grants | RLS/force-RLS and conservative revokes/grants are defined. |
| Service-role exposure | No frontend reference to `SUPABASE_SERVICE_ROLE_KEY` was found. |

## Security findings summary

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | supabase/functions/_shared/supabaseAdmin.ts | 178-224 | When `GMA_TRUSTED_PROXY_IP_HEADER` is set, the selected request header is trusted without verifying the sender is a trusted proxy or that the edge overwrites it. If the header reaches the function caller-controlled, changing it can evade the IP component of rate limits. Account/student buckets remain. | 8/10 |
| 2 | 🟡 MEDIUM | supabase/migrations/202611230001_gma_production_core_v2.sql | 640-650, 2204-2206 | Caller-derived identity buckets can still accumulate under high-cardinality traffic. The candidate migration now prunes inactive rows older than 24 hours when the rate-limit RPC runs, but it does not schedule an independent purge or bound current-day row creation. | 7/10 |
| 3 | 🟡 MEDIUM | supabase/migrations/202611230001_gma_production_core_v2.sql | 233-253, 2312-2315 | The original per-school-only uniqueness made parent PIN lookup ambiguous across schools. The candidate migration now adds global `UNIQUE (student_id)`; this fix is not active in any database until an approved migration is applied, and duplicate existing IDs must be preflighted. | 7/10 |

No critical or high-severity issue was confirmed in the scoped source review. The SQL remediations below are pending migration approval/application; they do not prove deployed behavior.

### Local remediation after the source audit

- Files modified in this follow-up: `supabase/migrations/202611230001_gma_production_core_v2.sql`, `tests/phase1_security_integrity.test.ts`, and this report.
- Added global `UNIQUE (student_id)` to the candidate learner table definition. This resolves lookup ambiguity for newly created databases while retaining Student ID + PIN sign-in; inspect any existing staging data for duplicates before applying the migration.
- Added an index on rate-limit `updated_at` and have the atomic consume RPC prune rows older than 24 hours only when they are not currently locked. The cleanup runs when the RPC is invoked, not on a timer. It reduces stale-row persistence but does not cap rows created during sustained high-cardinality traffic.
- Added structural tests for both SQL changes. These tests read migration text; they do not execute PostgreSQL or validate constraint/cleanup behavior against a database.
- The trusted-proxy concern remains open pending evidence that the staging ingress overwrites the selected header. No staging access or header-trust configuration was performed.
- Current local validation: targeted security suite **15 passed, 0 failed, 179 assertions**; `bun run lint` (`tsc --noEmit`) **exit 0**. No production build or live database test was run for these SQL-only changes.

### Trusted-proxy and unknown-IP audit

| Question | Verified source behavior | Security assessment |
|---|---|---|
| What does `GMA_TRUSTED_PROXY_IP_HEADER` control? | `extractClientIp()` reads this value from `Deno.env`, lowercases it, accepts only `cf-connecting-ip`, `x-real-ip`, and `x-forwarded-for`, and iterates configured names. For `x-forwarded-for`, it reads the rightmost non-empty hop. Other accepted headers must be a single syntactically valid IP value. | This is an environment setting, not a request parameter or browser setting. It selects a header; it does not authenticate the proxy or validate which network peer supplied the header. |
| What happens when configuration is absent or unusable? | An empty/unset value, or a value with no supported header name, resolves to the literal `unknown`. Missing or syntactically invalid configured header values also fall back to `unknown`. | Fail-closed for IP attribution, but not a fail-closed authentication response. Authentication remains governed by identity-scoped counters and credential checks. |
| Can caller-supplied headers affect IP resolution? | With no configured header, no: supplied `cf-connecting-ip`, `x-real-ip`, and `x-forwarded-for` values are ignored. With a supported header configured, the request value is read directly. | **Conditionally yes.** It is safe only if the deployed Supabase ingress/proxy strips or overwrites that header before the Edge Function receives it. Source does not establish this property. |
| What does `unknown` do to limits? | Staff login hashes `staff_login:${username}:${ip}` plus a separate username bucket. Parent PIN verification hashes `parent_pin:${studentId}:${ip}` plus a separate student bucket. Password/PIN change buckets include staff or learner ID. Bootstrap hashes only `bootstrap:${ip}`. | For staff, parent PIN and password/PIN changes, unknown is shared only within the same username/student/staff/learner identity; it does not create one cross-account authentication lock bucket. This is more restrictive per identity, not a way to evade the separate identity bucket. |
| Can unknown cause shared-bucket denial of service? | It does not create one global auth lock across all accounts. However, bootstrap is a single shared first-admin operation: five failures under `unknown` can lock bootstrap for 30 minutes. | Bootstrap-only denial is possible until the lock expires. Account-level lockout from repeated attempts against one named username/student is expected behavior and is not a cross-user outage. |
| Does unknown/IP rate limiting prevent high-cardinality attempts? | No global per-IP bucket is present in staff login: the nominal IP bucket key includes the username. The parent IP bucket includes the student ID. The candidate SQL RPC prunes inactive rows older than 24 hours when it is called, but does not schedule cleanup. | A caller can still create many distinct buckets during the 24-hour retention window. Opportunistic cleanup reduces stale-row persistence but does not provide an aggregate traffic bound. An edge-level/global abuse control remains necessary. |
| Who can set the configuration? | Application code reads it only from `Deno.env`; there is no user-facing setter. `.env.example` contains only a commented example. | Normal portal users cannot set it through the app. It is expected to be controlled by Supabase project/deployment administrators with Edge Function secret/configuration privileges. Actual project RBAC and secret access were not inspected, so administrative exclusivity is not independently verified. |

**Prior source fix evidence:** The resolver was changed to ignore IP headers when the setting is absent, whitelist supported names, validate candidate IP syntax and fall back to `unknown`. `tests/phase1_security_integrity.test.ts` checks configured-header selection and no-config fallback. After that change, the recorded local checks were TypeScript exit 0, security suite 14 passed/0 failed/176 assertions, and mocked integration suite 4 passed/0 failed/146 assertions. These checks do **not** prove edge-proxy header sanitization, actual project secret permissions, live rate limiting, or row-retention behavior.

### Required live staging verification for trusted proxy

1. Confirm with the deployed Supabase Edge ingress documentation and an isolated staging function which header is overwritten by the platform and whether client-supplied duplicates are stripped.
2. Leave `GMA_TRUSTED_PROXY_IP_HEADER` unset until that exact header is verified. Do not assume the commented `.env.example` value is safe.
3. Configure one supported header through staging project secrets/configuration only; verify app users cannot change it.
4. Send requests with spoofed candidate headers and compare with trusted edge-observed source IPs, including duplicate header and multi-hop `x-forwarded-for` cases.
5. Confirm bucket keys and limits for multiple usernames/student IDs from the same IP, the same identity from multiple IPs, and absent/invalid header values.
6. Confirm the `unknown` case shares counters only at the documented identity scope; separately test that bootstrap lockout affects only bootstrap.
7. Test repeated unique invalid usernames and student IDs, inspect rate-limit row growth, and verify an approved retention/cleanup mechanism before exposing the function to sustained traffic.
8. Test normal, threshold, lock expiry, concurrent failures, database read/RPC failure and timeout behavior on staging.

## Security blockers

1. The exact proxy trust/Edge runtime IP behavior has not been verified; configuring a header without proof of proxy overwrite leaves spoofing risk.
2. The migration and Edge secrets have not been deployed or validated against real Supabase.
3. RLS behavior for every staff role and parent identity is not live-tested.
4. `gma_private` PostgREST exposure and grant behavior are not live-verified.
5. Parent HMAC secret strength and Edge secret configuration are not evidenced.
6. Staff session expiry, refresh, revocation and password-reset behavior require staging verification.
7. Rate-limit read, RPC, timeout, concurrency and spoofing paths require live timing tests.
8. Rate-limit cleanup is opportunistic (on consume-RPC calls) and does not cap current-day high-cardinality growth; live behavior is unverified.
9. The live staging test suite does not currently add explicit role/parent tests for every policy mismatch.
10. Global learner-ID uniqueness is now in the candidate migration but is not active until approved and applied; duplicate existing IDs require resolution.

## RLS and role isolation

The migration expresses these intended boundaries:

| Actor | Source-defined access intent | Important verification gap |
|---|---|---|
| Anonymous | No direct public-table access; authentication/bootstrap is routed through Edge Functions. | Verify anonymous grants, function execution grants and public RPC exposure on the actual project. |
| Administrator | School-scoped administration through explicit policies/RPCs; only an active administrator may publish results. | Verify every administrative operation is server-authorized and cross-school identifiers are rejected. |
| Headteacher | Review submitted results, approve or return with a reason, and perform authorized correction review; no publication authority. | Test direct DML as well as RPC calls; prove a headteacher cannot publish or administer outside assigned school. |
| Teacher | Read assigned academic scope, save drafts and submit only assigned class/subject work; no approval or publication authority. | Test assigned and unassigned class/subject combinations, including forged IDs and direct-table writes. |
| Parent/learner | No direct authenticated Supabase role is evident for the custom parent token. Parent Edge handlers use a privileged client and must validate signed learner/school claims and published snapshot state. | Because service-role access bypasses RLS, handler checks are a security boundary. Test altered, expired, cross-learner and cross-school tokens against live Edge Functions. |

RLS/forced-RLS declarations, school/role predicates, private-schema revokes and explicit grants are present in migration source. This does not establish hosted behavior: the migration has not run, no live grants or policies were queried, and mocked tests do not exercise PostgreSQL RLS. Keep `gma_private` out of PostgREST-exposed schemas and verify the service-role key exists only in Edge secrets. Treat service-role handlers as trusted code paths requiring explicit authorization checks.

## Authentication and session security

- Staff authentication delegates password verification/session issuance to Supabase Auth and maps the authenticated user to an internal active staff identity. Browser Supabase auth is configured to persist and refresh staff sessions.
- Learner PINs are bcrypt-hashed in the private schema. `verify_learner_pin` returns a generic invalid-ID-or-PIN response and locks a learner after five incorrect PIN attempts for 15 minutes. Edge rate limits add identity/IP-keyed counters; read/RPC failures return unavailable responses rather than proceeding.
- Parent sessions are HMAC-SHA256 signed and expire after a 30-minute default. The parent token is held in portal-service memory, not local/session storage. The parent report path checks token validity and scopes retrieval to its signed learner and school and published snapshot.
- The signed parent token is a bearer session, not a one-time credential: replay during its validity window is expected for requests. Source does not show server-side revocation for an already issued parent token; clearing the browser-held token on logout does not revoke a copied token.
- The candidate migration adds global student-ID uniqueness because the PIN-verification lookup uses student ID alone and `LIMIT 1`. This avoids ambiguity after deployment, but does not protect a database until the migration is applied; duplicate existing IDs require remediation first.
- The bootstrap secret, parent-session secret, service-role key, CORS allowlist and internal-auth domain are server-side configuration. No production values were read or used.
- Source review cannot verify Supabase Auth password policy, MFA, email confirmation, refresh-token rotation/reuse behavior, session revocation, project secret RBAC, TLS, or deployed CORS. These are staging checks, not confirmed configuration.
- The rate limiter is not a complete aggregate abuse-control mechanism: the IP-labelled login buckets include the username/student ID. The candidate migration prunes expired inactive rows opportunistically after 24 hours, but has no scheduled purge and does not bound current-day high-cardinality traffic.

# Task 4 — Staging preparation

## Required isolated environment

Create a separate Supabase project or database branch that is never used for production data. Use synthetic test records only.

Required staging configuration:

- PostgreSQL 16+.
- `pgcrypto` extension in `extensions`.
- Exact browser allowed origins.
- Deployment of all repo-defined Edge Functions used by bootstrap, staff authentication/management, parent PIN authentication and parent published-result retrieval.
- Supabase Auth allowed redirect URLs, staff sign-up/provisioning policy, password requirements and session/refresh settings, explicitly reviewed for staging.
- `gma_private` explicitly not exposed through PostgREST.
- Staging-only secrets and keys.
- Migration history recorded from an approved baseline.
- PITR/backups enabled for staging and a reversible restore drill.

## Environment variables

### Browser-safe staging variables

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY`
- `DISABLE_HMR=false`

### Edge Function staging secrets

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GMA_BOOTSTRAP_SECRET`
- `GMA_PARENT_SESSION_SECRET`
- `GMA_ALLOWED_ORIGINS`
- `GMA_INTERNAL_AUTH_DOMAIN`
- `GMA_DEFAULT_SCHOOL_NAME`
- `GMA_TRUSTED_PROXY_IP_HEADER` (optional; leave unset until the selected header is verified as proxy-overwritten in this staging deployment)

### Staging test variables

- `STAGING_SUPABASE_URL`
- `STAGING_SUPABASE_ANON_KEY`
- `STAGING_BOOTSTRAP_SECRET`
- `STAGING_ADMIN_USERNAME`
- `STAGING_ADMIN_PASSWORD`
- `STAGING_TEST_ORIGIN`
- `STAGING_RUN_DESTRUCTIVE=false` unless explicitly authorized for disposable synthetic staging.

No secret values are to be committed or copied from production.

## Migration prerequisites

1. Approve a migration baseline and establish migration history.
2. Review policy mismatches before creating staging data.
3. Verify PostgreSQL version and extension availability.
4. Prohibit the down migration from the normal staging/rollback path.
5. Capture schema diff, migration log and applied migration version.
6. Verify private schema and PostgREST exposure.
7. Verify every RLS policy and RPC grant against live identities.
8. Configure rate-limit row retention/global abuse controls and verify they do not weaken per-account protection.

## RLS verification procedure

Use separate sessions for:

- Anonymous user.
- Active administrator.
- Active headteacher.
- Assigned subject teacher.
- Unassigned subject teacher.
- Class teacher.
- Parent/learner token.

For each session, test direct select/insert/update/delete and RPC calls across:

- Same-school/same-class records.
- Same-school/different-class records.
- Cross-school records.
- Draft, submitted, approved, published and correction-pending results.
- Published report snapshots and historical terms.

## Required test accounts

- One active administrator.
- One active headteacher.
- Two assigned subject teachers for different classes/subjects.
- One unassigned teacher.
- One class teacher.
- Two active learners in one class.
- One learner in another class.
- Parent/learner sessions for learners A and B, plus a cross-school learner if staging uses more than one synthetic school.
- Verify that duplicate student IDs across schools are rejected by the applied global constraint; preflight and resolve any duplicates before migration.

All accounts must use staging-only credentials.

# Task 5 — Test plan

| Area | Test type | Required result |
|---|---|---|
| CA/exam 30/70 | Positive | 80 CA/60 exam produces 66/100; frontend, Edge/service and SQL agree and SQL defaults are 30/70 |
| CA/exam maxima | Positive/negative | Raw CA/exam 100 accepted, values above 100 rejected, both universals enforced |
| Missing CA | Positive/negative | Mark remains draft/unassessed; submission and publication blocked |
| Missing exam | Positive/negative | Mark remains draft/unassessed; submission and publication blocked |
| Missing both | Positive/negative | No final mark/grade; no submission/publication |
| Zero marks | Positive | Valid 0 marks produce a grade and do not become missing/null |
| Grade boundaries | Boundary matrix | 84→A, 85→A*, 74→B, 75→A, 64→C, 65→B, 49→D, 50→C, 39→U, 40→D |
| Grade scale coverage | Negative | Reject gaps, overlaps or a scale not covering 0–100 |
| Competition subject rank | Positive/ties | 90/90/80 ranks 1/1/3; missing rank null |
| Dense vs competition | Negative | Dense 1/1/2 is not accepted |
| Mean class rank | Positive/ties | Rank using mean final percentage for complete published subject sets, not sum; e.g. two subjects averaging 90 outrank three averaging 80 despite a lower sum |
| Incomplete subjects | Negative | Learner with missing/unpublished subjects is excluded from class rank or handled exactly as approved completeness rule |
| Equal means/ties | Positive | Equal mean values share position; later position skips rank |
| Teacher draft | Positive | Assigned teacher saves draft marks |
| Teacher unauthorized save | Negative | Unassigned teacher/class/subject is denied |
| Teacher submit complete | Positive | Complete assigned batch enters submitted state |
| Teacher submit incomplete | Negative | Missing marks block submission |
| Teacher approve | Negative | Teacher cannot approve or publish |
| Headteacher approve | Positive | Complete submitted batch becomes approved |
| Headteacher return | Positive | Returned submission requires reason and becomes draft/correctable |
| Headteacher unauthorized publish | Negative | Headteacher cannot publish |
| Admin publish | Positive | Only approved complete term/submissions publish |
| Admin publish incomplete | Negative | Missing, unapproved or correction-pending work blocks publication |
| Correction request | Positive | Assigned teacher requests correction with reason |
| Unauthorized correction | Negative | Unassigned teacher or wrong role denied |
| Correction authorization | Positive | Headteacher approves correction and reopens mandatory reapproval |
| Correction correction | Negative | Admin cannot bypass pending correction/reapproval |
| Parent published access | Positive | Parent sees only published snapshot |
| Parent unpublished access | Negative | Draft/submitted/approved-only results inaccessible |
| Cross-learner parent access | Negative | Parent A cannot retrieve learner B |
| Parent token validity | Negative | Expired or tampered tokens are rejected |
| Parent token replay/logout | Session boundary | A valid bearer token works only for its signed learner until expiry; determine and document revocation behavior after logout |
| Duplicate student IDs across schools | Negative/isolation | Applied global uniqueness rejects duplicates; parent login cannot ambiguously resolve the wrong learner |
| PIN lockout | Positive/negative | Five wrong attempts lock 15 minutes; valid PIN restores access |
| Staff wrong password | Negative | Uniform failure and failed-attempt counter |
| Staff role isolation | Negative | Teacher cannot headteacher/admin operations |
| Rate-limit read error | Negative | Authentication fails closed with no internal details |
| Rate-limit RPC error | Negative | Reservation failure denies authentication |
| Rate-limit timeout | Negative | Timeout aborts/fails closed |
| Proxy IP resolution | Positive/negative | With config absent, caller headers are ignored and IP is `unknown`; with config present, only the verified ingress-overwritten header determines IP |
| Unknown-IP bucket scope | Positive/negative | Staff/parent counters are identity-scoped; attempts for one identity do not lock unrelated accounts; bootstrap lockout is limited to bootstrap |
| High-cardinality identifiers | Negative/availability | Inactive buckets older than 24 hours are pruned on consume without deleting active locks; separately verify an edge/global control bounds sustained current-day identifier churn |
| Spoofed/duplicate proxy header | Negative | Caller-provided and duplicate candidate headers cannot bypass a staging-verified proxy IP limit |
| Configuration ownership | Negative | Portal users cannot set `GMA_TRUSTED_PROXY_IP_HEADER`; only authorized staging deployment administrators can change it |
| Rate-limit concurrency | Negative | Concurrent attempts cannot materially exceed the intended threshold before lockout |
| Rate-limit database failure | Negative | Read failure, RPC failure and timeout deny auth without leaking internal errors |
| Direct DML | Negative | Workflow and immutable tables reject direct browser mutations |
| Cross-school access | Negative | Identifiers from another school cannot be read/written |
| Snapshot amendment | Positive | Correction creates new version and supersedes prior snapshot |
| Snapshot immutability | Negative | Existing snapshot cannot be silently edited |
| Offline draft sync | Positive/negative | Draft stores locally, sync is conflict-safe and no newer server mark is overwritten |
| Report-card PDF/print | Positive | Approved policy values, missing marks and rank/average display correctly |

# Confirmed strengths

- Local TypeScript and production build pass.
- Frozen dependency install passes and lockfile remains unchanged.
- Phase 1 security, Phase 1.5 calculation and mocked Phase 2 suites pass.
- Missing-mark submission/publication gates exist in frontend and SQL source.
- Competition ranking helper exists locally.
- Workflow separation, published snapshot immutability, RLS and private credential schema are structurally present.
- The live staging suite is opt-in and defaults to skipping without staging credentials.
- No live service-role key usage was found in frontend source.

# Outstanding defects

1. SQL and bootstrap default to 40/60 instead of approved 30/70.
2. SQL permits weight and maximum configurations that are not locked to approved universals.
3. SQL and local class ranking use total marks instead of mean final percentage.
4. SQL/ snapshot subject rank and class-average fields are incomplete.
5. The grading editor lacks gap/overlap/coverage validation.
6. Approved grade boundaries are not directly covered across a complete test matrix.
7. The live migration has no migration-history or staging application evidence.
8. The down migration is destructive and unsuitable as normal rollback.
9. Live RLS, grants, Edge Functions and proxy trust are unverified.
10. Configured proxy headers are trusted without source-level peer verification; live ingress overwriting is unverified.
11. Rate-limit IP buckets include the username/student ID, so they are not aggregate per-IP buckets; sustained high-cardinality attempts can create many rows inside the 24-hour cleanup window.
12. Global student-ID uniqueness is present only in the candidate migration; it is not effective until deployment and preflight.

# Policy compliance gaps

The source is currently compliant for missing-mark blocking and local 30/70/100/100 defaults. It is not compliant for:

- SQL 30/70 defaults.
- Universal enforcement of 100/100 maxima.
- Exact approved grade-scale configuration across deployed data.
- Mean-percentage class ranking.
- SQL subject rank and class-average snapshot population.

# Security blockers

| Blocker | Required action |
|---|---|
| Policy-unlocked SQL configuration | Lock or validate the approved defaults and reject unauthorized configuration changes |
| Proxy IP trust | Verify deployed Edge trust chain and configure only a header proven to be overwritten by trusted ingress |
| Rate-limit aggregate abuse/storage | Bound aggregate attempts and provide retention/cleanup for persistent rate-limit buckets |
| Migration unexecuted | Establish migration approval/baseline before live staging |
| RLS/grant evidence absent | Execute live role/isolation matrix |
| Edge/secret configuration absent | Supply staging-only secrets and verify Edge deployment |
| Live rate-limit/timeout evidence absent | Run live normal/error/timeout tests |

# Staging prerequisites

Before Phase 2B:

1. Resolve the 40/60 and 30/70 mismatch.
2. Resolve SQL/UI mean-ranking implementation.
3. Decide/implement subject snapshot rank/class-average population.
4. Validate exact grading scale coverage and 100/100 maxima.
5. Approve migration and establish staging migration history.
6. Create a dedicated isolated Supabase project or branch.
7. Configure staging Edge secrets and exact CORS origins; leave trusted-proxy config unset until ingress behavior is proven.
8. Configure Supabase Auth, private-schema exposure, RLS/grants and rate-limit retention/global controls.
9. Enforce global student-ID uniqueness or provide a school-qualified parent-login identifier before multi-school use.
10. Create test accounts for every role and at least two learners/classes.
11. Verify backup/PITR and restore procedure.
12. Keep every remote academic module disabled until staging cutover gates pass.

# Phase 2B readiness decision

**Phase 2A source audit:** Complete.

**Phase 2B live staging verification:** **NOT READY**.

The project should remain in controlled remediation and staging preparation. The next safe work is to correct policy/computation mismatches and add focused tests, not to enable remote modules or connect to staging/production.

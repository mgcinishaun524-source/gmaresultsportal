# GMA Results Portal - Phase 2A.3 Staging Preparation and Independent Migration Review

**Date:** 17 December 2026

**Scope:** Local repository and candidate-migration review only. No Supabase project was contacted, no staging or production project was linked, no SQL was executed, no migration was applied, no Edge Function was deployed, no remote setting or secret was changed, and remote academic modules remain disabled.

**Environment reported by the operator:** staging project `GMA_Results_Portal_Staging`, Supabase region `ap-southeast-2`, separate organisation/account. The exact project reference was not stored in the repository and was not requested or used.

## 1. Executive summary

The repository has a substantial candidate Supabase migration and a functioning local/mocked application. The candidate SQL is self-contained in one forward migration, has a companion destructive rollback, enables FORCE RLS, uses service-role-only private functions, and includes academic completeness and publication gates.

The current source is more policy-compliant than several earlier reports indicate:

- Assessment configuration defaults and constraints are 30/70 and 100/100.
- Bootstrap creates 30/70, 100/100 policy.
- The grading table implements the exact approved six tiers.
- Class publication currently ranks by `avg_pct`, and the snapshot query includes subject competition rank, tie, and class-average fields.
- Missing marks remain nullable and publication checks complete marks.

However, the project is not ready for a staging deployment review or migration execution because:

- A concurrent PIN-verification bypass risk exists in the parent PIN RPC/Edge design.
- The candidate migration has not been executed against PostgreSQL or checked against an existing migration history.
- The `gma_private` schema is source-restricted, but live PostgREST exposure and effective grants are not proven.
- Trusted proxy ingress overwrite is not proven.
- Aggregate rate limiting and scheduled cleanup are not implemented or verified.
- Optional/elective, absence, deferment and exemption policies are not formally defined.
- The migration may already be applied in some environment; no remote migration history was inspected.

**Final decision: NOT READY FOR STAGING DEPLOYMENT REVIEW.**

## 2. Current repository architecture

### Proven from repository source

| Area | Evidence |
|---|---|
| Frontend | React 19, TypeScript and Vite SPA |
| Backend | Supabase Edge Functions for staff auth, parent PIN auth, bootstrap and staff governance |
| Database | Single large candidate migration plus destructive companion rollback |
| Private auth | `gma_private` staff identities, learner PIN credentials and rate-limit buckets |
| Authoritative academic model | Schools, learners, enrolments, class subjects, curriculum expectations, marks, submissions, corrections, snapshots and audit logs |
| Security model | FORCE RLS, scoped role policies, private schema revocation and workflow RPC-only mutations |
| Remote cutover | Remote academic module flags remain disabled by default |
| Deployment evidence | No deployment manifest, project link, migration history or hosted ingress configuration is stored |

### Contradictions in earlier reports

1. `PHASE_2A_FINAL_REMEDIATION_REPORT.md` states that SQL/ bootstrap use 40/60 and that publication ranks by total marks. The current candidate SQL and bootstrap source use 30/70 and rank by `avg_pct`.
2. The final remediation report also states that subject rank/class-average snapshot fields are absent. The current publication query includes `subjectRank`, `subjectRankTied`, `totalInClass` and `classAverage`.
3. `PHASE_2A_STAGING_READINESS_REPORT.md` contains the older 40/60 and total-mark conclusions. It is no longer consistent with the current migration source.
4. `DEVELOPMENT_AUDIT.md` is older and contains source observations that conflict with later remediation work. The later candidate migration and closure report must be the baseline for this review.
5. `GMA_ACADEMIC_POLICY_CONFIRMATION.md` is the authoritative approved policy document, subject to formal approver fields still remaining blank.

The earlier reports do not invalidate later source changes, but they must not be used as migration verification evidence.

## 3. Independent migration review

### 3.1 Migration inventory

| File | Role | Status |
|---|---|---|
| `supabase/migrations/202611230001_gma_production_core_v2.sql` | Candidate forward migration | NOT APPLIED; independent review only |
| `supabase/migrations/202611230001_gma_production_core_v2.down.sql` | Companion teardown | Destructive; staging/recovery drill only |
| `supabase/verification/preflight_duplicate_student_ids.sql` | Duplicate normalized Student ID query | Read-only; not executed |

No earlier migration files or migration history evidence exist in the repository.

### 3.2 Database integrity matrix

| Item | Finding | Severity | Evidence | Required action |
|---|---|---|---|---|
| Transaction boundary | The forward migration begins `BEGIN` and ends `COMMIT`; all objects are in one transaction | LOW | SQL lines 33-36 and 2789 | Independent migration approval and staging execution after SQL parser/syntax verification |
| Extensions | Creates `extensions` and `pgcrypto` with `WITH SCHEMA extensions` | MEDIUM | SQL lines 35-36 | Confirm extension privileges and existing extension state in staging |
| Private schema | Creates `gma_private`, revokes public/anon/authenticated access and grants service role usage | MEDIUM | SQL lines 41-43 | Verify Supabase API schemas exclude it; Edge `.schema('gma_private')` must remain callable by the service role |
| Table dependencies | Schools, years, terms, classes, staff, learners, enrolments and subjects are created in dependency order | MEDIUM | SQL lines 40-648 | Verify a fresh staging database executes the complete order without object conflicts |
| Composite relationships | Composite school identity and composite foreign keys reduce cross-school reference poisoning | LOW | SQL `school_id`/composite FKs throughout | Live cross-school insert tests required |
| Student ID uniqueness | Adds normalized global unique index `uq_learners_student_id_global` | HIGH | SQL lines 233-253 | Run duplicate preflight before applying; data-owner resolution only |
| Existing Student ID values | No live data was inspected | BLOCKED | Preflight file only | Zero duplicate normalized IDs required before index creation |
| Missing-mark storage | Subject marks have nullable CA/exam/final fields | LOW | SQL subject-results table and save RPC | Live verify NULL is not converted to zero |
| Assessment constraints | Fixed 30/70, 100/100, pass 50 constraints | MEDIUM | SQL lines 326-338 | Live verify constraints reject policy changes |
| Grading constraints | Every grade row is constrained to one approved tier | MEDIUM | SQL lines 350-365 | Live verify 0-100 coverage and no missing/duplicate tier |
| Submission completeness | Submission RPC rejects missing learner/mark records | MEDIUM | SQL lines 1271-1382 | Live execute with all missing and enrolled combinations |
| Publication completeness | Publication verifies expected class-subject submissions and complete learner-subject marks | HIGH | SQL lines 1869-1997 | Live execute positive and negative publication cases |
| Report snapshots | Snapshot immutability trigger blocks payload mutation and requires new publication versions | MEDIUM | SQL lines 1020-1044 | Live verify amendment/version behavior |
| Audit protection | Audit table has immutable trigger | MEDIUM | SQL lines 905-912 | Live verify direct update/delete is denied |
| RLS and FORCE RLS | Migration enables and forces RLS on all public tables | HIGH | SQL lines 2448-2460 | Live test every role and anon identity |
| Grants | Revokes general access and grants a limited public table/function matrix | HIGH | SQL lines 2700-2787 | Live test direct DML and RPC execution matrix |
| Rollback | Companion down migration drops private/public schemas and data | CRITICAL | Down migration | Never use as ordinary rollback; staging drill only |

### 3.3 Fresh-staging suitability

**Assessment: PARTIALLY SUITABLE, NOT VERIFIED.**

The migration is structurally suitable as a source candidate for a fresh staging database, provided:

- A clean staging project is confirmed to have no conflicting objects or partial migration history.
- Supabase Auth tables and `pgcrypto` permissions are available.
- The private schema is not exposed through PostgREST while service-role Edge access remains possible.
- Duplicate Student ID preflight is expected to return no duplicates.
- The migration is parsed and executed by an authorized staging process.

The repository does not prove PostgreSQL syntax or successful execution. The migration filename alone does not prove migration history.

### 3.4 Separate forward migration requirement

If the migration or an equivalent earlier version is already applied:

1. Do not re-run or edit the candidate migration.
2. Inspect migration history and current schema.
3. Create a separately reviewed forward migration.
4. Add normalized global Student ID uniqueness only after duplicate resolution.
5. Add only unapplied 30/70, 100/100, grading, ranking and snapshot deltas.
6. Preserve existing academic data and audit history.
7. Add a separate data-preserving rollback/recovery plan.
8. Do not use the destructive companion down migration.

## 4. SQL security and integrity findings

### 4.1 Independent security findings

| Severity | File | Lines | Finding | Confidence | Status |
|---|---|---|---|---|---|
| 🔴 CRITICAL | No critical finding confirmed | - | No critical, directly exploitable issue was confirmed in the local source review | - | NOT VERIFIED |
| 🟠 HIGH | `supabase/functions/parent-pin-auth/index.ts` and `supabase/migrations/202611230001_gma_production_core_v2.sql` | PIN Edge 67-108; SQL 2382-2420 | Previously, concurrent PIN verification requests could pass separate lock reads before failed-attempt reservation updates. Phase 2A.4 now adds credential-row `FOR UPDATE` and a timeout-protected Edge verifier. Live PostgreSQL concurrency is still required. | 8/10 | PARTIALLY RESOLVED |
| 🟡 MEDIUM | `supabase/functions/_shared/supabaseAdmin.ts` | 183-207 | The resolved proxy header is trusted only at application level. Caller spoofing remains possible if ingress does not strip or overwrite the selected header. | 8/10 | BLOCKED on ingress evidence |
| 🟡 MEDIUM | `supabase/migrations/202611230001_gma_production_core_v2.sql` | 648-658, 2265-2277 | Opportunistic cleanup is not a hard storage cap for high-cardinality identities. | 8/10 | OPEN |
| 🟡 MEDIUM | `supabase/migrations/202611230001_gma_production_core_v2.sql` | 233-253 | Global normalized Student ID uniqueness is candidate-only until approved and applied. Existing duplicate IDs are unknown. | 7/10 | BLOCKED on staging data |

The exact format for final security findings is repeated in the final summary table below.

### 4.2 Parent PIN concurrency assessment

The Phase 2A.4 remediation flow now:

1. Checks two Edge rate-limit buckets.
2. Calls the timeout-protected `verify_learner_pin` RPC.
3. The SQL RPC locks the learner credential row with `FOR UPDATE`.
4. The RPC serializes active-lock checks, bcrypt verification, failed-attempt increments and lock expiry.
5. The Edge reserves external IP/Student-ID buckets after a database invalid-credential result.

The database credential decision is now authoritative. Live PostgreSQL concurrency is still required to prove transaction isolation and serial-lock behavior.

Required staging remediation evidence:

- A live concurrency test at or above the PIN threshold.
- A decision whether to atomically reserve a PIN attempt before bcrypt verification.
- A database row lock or advisory lock on the learner credential record.
- A live test proving no successful guesses occur after the account is locked.
- No weakening of the uniform credential failure response.

### 4.3 RLS and role isolation

Source controls include:

- FORCE RLS on all public tables.
- School-scoped policies.
- Admin/headteacher/teacher/helper role checks.
- Workflow table SELECT-only policies and RPC-only mutation grants.
- Private schema revocation and service-role-only private functions.

These controls remain source facts until staging verifies:

- Anon cannot read or mutate public data.
- One school cannot reference or read another school's rows.
- Teachers cannot edit unassigned classes or subjects.
- Headteachers cannot publish or modify administrator-only configuration.
- Parents cannot access unpublished or cross-learner snapshots.
- Direct DML is denied on workflow and immutable tables.
- The private schema is excluded from browser/PostgREST access.

### 4.4 Audit and publication protection

The migration defines immutable audit logs and report snapshots, but live trigger behavior is not proven. Publication is restricted to active admins and checks:

- At least one active expected class-subject.
- Every expected submission is approved/published.
- No pending correction.
- Every expected learner-subject has complete approved/published marks.

The live RPC must be tested for partial, stale, duplicate and returned corrections.

## 5. Academic policy compliance matrix

| Approved policy | Frontend/source | Backend/service | SQL candidate | Snapshot/report | Test evidence | Status |
|---|---|---|---|---|---|---|
| CA 30% | Fixed/read-only policy view and calculation guard | Calculation and write paths reject alternatives | `30` default and `CHECK (ca_weight = 30)` | Frozen `caWeight` snapshot | Direct test and structural migration test | PARTIALLY RESOLVED |
| Examination 70% | Fixed/read-only policy view and calculation guard | Calculation and write paths reject alternatives | `70` default and `CHECK (exam_weight = 70)` | Frozen `examWeight` snapshot | Direct test and structural migration test | PARTIALLY RESOLVED |
| CA maximum 100 | Local entry validates 0-100 | Central helper rejects >100 and policy overrides | Fixed `CHECK (max_ca_mark = 100)` | Frozen `maxCaMark` | Calculation tests | PARTIALLY RESOLVED |
| Examination maximum 100 | Local entry validates 0-100 | Central helper rejects >100 and policy overrides | Fixed `CHECK (max_exam_mark = 100)` | Frozen `maxExamMark` | Calculation tests | PARTIALLY RESOLVED |
| Missing marks NULL/Unassessed | Blank remains null and blocks submission | Both components are required; null remains unassessed | Nullable mark columns and completeness gates | Missing mark renders unassessed | Local and mocked tests | PARTIALLY RESOLVED |
| A* 85-100, A 75-84, B 65-74, C 50-64, D 40-49, U 0-39 | Approved tiers and policy guard | Integer grade lookup with inclusive bounds | Exact grade row constraints and fallback tiers | Frozen grade scale | All boundary tests | PARTIALLY RESOLVED |
| Competition ranking 1,1,3 | Competition helper | Local complete-published ranking helper | PostgreSQL `rank()` for subject and class | Subject rank/tie and class position fields | Direct tie tests and structural SQL checks | PARTIALLY RESOLVED |
| Mean class rank across complete published subjects | Complete expected subject set required | Mean percentage helper | `rank()` on `avg_pct` across complete expected subjects | Mean percentage and position frozen | Direct mean/tie tests | PARTIALLY RESOLVED |
| Incomplete cannot submit/approve/publish | Grid blocks missing marks | Submission, approval and publication gates | SQL completeness gates | No incomplete parent snapshot | Mocked/local workflow tests | PARTIALLY RESOLVED |
| Historical policy consistency | Report card uses snapshot values | Snapshot mapping preserves policy | Snapshot table and immutability trigger | Assessment and grade snapshots frozen | Mocked snapshot test | NOT VERIFIED |

### Academic implementation gaps

- Absence status, deferment and exemption are represented as subject enrolment statuses (`enrolled`, `exempt`, `dropped`) but no approved formal absence/deferment/exemption policy is defined.
- Optional/elective subject completeness is not independently defined by approved school policy.
- The SQL publication query includes learner subject enrolment status and compulsory subject logic. Its behavior for `exempt` and `dropped` learners requires Headteacher approval and live tests.
- Grading scale table constraints ensure exact tiers only when each row is present, but do not prove a complete six-row scale is installed. Publication freezes approved fallback values in addition to configured values.
- Local and SQL behavior remains not live-verified for historical snapshot changes.

## 6. Rate-limit architecture assessment

### 6.1 Current bucket identities

| Consumer | Bucket form |
|---|---|
| Staff login | Staff username; staff username plus resolved IP |
| Staff password change | Staff ID plus resolved IP |
| Parent PIN verification | Student ID; Student ID plus resolved IP |
| Parent PIN change | Learner ID plus resolved IP |
| Bootstrap | Bootstrap IP; unknown IP is rejected before bucket reservation |

Account-only buckets preserve account protection, while account-plus-IP buckets preserve source-specific protection.

### 6.2 Atomic behavior

- `consume_rate_limit` is an atomic PostgreSQL insert/update RPC.
- Cleanup and the attempt reservation are in the same RPC transaction.
- `checkRateLimit` is a separate read and fails closed on database, malformed-response and timeout errors.
- The parent PIN SQL credential update is separate from the Edge bucket reservation.
- No live concurrency or real PostgreSQL isolation was verified.

### 6.3 Storage and unknown-IP behavior

The SQL cleanup:

- Removes stale rows older than 24 hours.
- Excludes rows with active/future locks.
- Deletes at most 500 rows per RPC call.
- Uses `FOR UPDATE SKIP LOCKED`.

This is not a storage cap. High-cardinality traffic can create many rows during the 24-hour window. Unknown IP staff/parent identities do not become one shared account bucket, but the bootstrap action rejects unknown IP before account reservation.

### 6.4 Staging architecture proposal

| Control | Required staging treatment |
|---|---|
| Hosting aggregate limit | Add only after the actual ingress/provider is identified; key it on ingress-observed source, not caller-supplied headers |
| Trusted proxy | Leave `GMA_TRUSTED_PROXY_IP_HEADER` unset until deployed header stripping/overwrite is proven |
| Scheduled stale-row cleanup | Configure an approved independent scheduler; fixed batch size; retry and alert policy |
| Storage monitoring | Alert on row count, stale count, active-lock count, cleanup backlog and RPC failures |
| Capacity exhaustion | Fail closed or service-unavailable in a documented, monitored way; never evict active or victim locks |
| Unknown IP | Preserve no shared fallback bucket; keep bootstrap unavailable; retain account/student protections |
| High-cardinality identities | Validate staff username/PIN Student ID formats before bucket creation; retain account-only protections |

Technical-owner decisions required:

- Actual public hosting/CDN/WAF/Supabase ingress path.
- Chosen trusted proxy header.
- Supported scheduler or cron mechanism.
- Aggregate threshold and endpoint scope.
- Row-count capacity and alert thresholds.
- Capacity-exhaustion behavior.
- Emergency operations and access to project secrets.

## 7. Staging environment configuration requirements

### 7.1 Project isolation

- Staging project name/reference must be documented separately.
- Use region `ap-southeast-2` only if operationally approved.
- Create separate database, Auth users, URL, anon/publishable key and service-role key.
- Do not copy production credentials or learner data.
- Keep the existing GMA Exam Portal project untouched.

### 7.2 Browser-safe frontend variables

| Variable | Purpose | Handling |
|---|---|---|
| `VITE_SUPABASE_URL` | Staging Supabase URL | Browser-safe |
| `VITE_SUPABASE_ANON_KEY` | Staging publishable/anon key | Browser-safe |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Optional publishable-key alias | Browser-safe fallback |
| `DISABLE_HMR` | Local HMR control | Optional |

Never place service-role or private secrets in `VITE_*` variables.

### 7.3 Server-only Edge secrets

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Supabase project URL for Edge clients |
| `SUPABASE_ANON_KEY` | Public Auth API key |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged service-role Edge client; staging-only secret |
| `GMA_BOOTSTRAP_SECRET` | One-time initial administrator bootstrap authorization |
| `GMA_PARENT_SESSION_SECRET` | HMAC parent session signing secret |
| `GMA_ALLOWED_ORIGINS` | Exact browser CORS allowlist |
| `GMA_INTERNAL_AUTH_DOMAIN` | Optional internal staff email domain |
| `GMA_DEFAULT_SCHOOL_NAME` | Optional bootstrap default |
| `GMA_TRUSTED_PROXY_IP_HEADER` | Set only after ingress overwrite proof |

No real values or secrets should be committed.

### 7.4 Database preparation

Before migration execution:

1. Confirm the PostgreSQL version and Supabase Auth availability.
2. Confirm `pgcrypto`/extensions privilege.
3. Confirm no partial GMA objects or conflicting migration history.
4. Run the duplicate Student ID preflight.
5. Confirm API schema exposure excludes `gma_private`.
6. Back up the empty/seeded staging database.
7. Confirm a forward migration or fresh baseline is the selected deployment method.
8. Apply only after independent review approval.

## 8. Edge Function deployment requirements

No deployment should occur until:

- Supabase staging project linking is authorized.
- Edge secrets are generated in staging and limited to authorized administrators.
- CORS origins match the staging frontend only.
- Public ingress and trusted proxy behavior are identified.
- Rate-limit storage, concurrency and fail-closed behavior are reviewed.
- Parent session and staff session revocation behavior is documented.
- Edge deployment versions are recorded for rollback.

Required Edge functions:

- `bootstrap-first-admin`
- `admin-manage-staff`
- `staff-login`
- `staff-change-password`
- `parent-pin-auth`

## 9. Migration execution plan

This plan is documentation only and requires explicit approval at every stage.

1. Confirm project reference and environment by human-verified staging project settings.
2. Confirm the project is disposable and separate from GMA Exam Portal.
3. Take a pre-migration backup/snapshot.
4. Confirm migration history and compare it with repository files.
5. Run the duplicate-ID preflight and obtain data-owner resolution.
6. Run an independent fresh-staging SQL review.
7. Obtain migration approval.
8. Execute only the approved baseline or forward migration.
9. Verify schema, functions, triggers, indexes, constraints and grants.
10. Verify `gma_private` API exposure.
11. Deploy and verify Edge Functions.
12. Configure Auth and staging-only secrets.
13. Seed synthetic users and academic data.
14. Run RLS and role-isolation tests.
15. Run the complete academic workflow.
16. Run backup/restore and recovery verification.

No step should be run silently or as a Supabase CLI automatic process.

## 10. Academic policy questions requiring Headteacher approval

The Headteacher approved the core weight, mark, grade and ranking baseline. The implementation still requires policy decisions for exception handling:

| Topic | Question requiring approval |
|---|---|
| Absence | What status proves a learner was absent, and who may authorize it? |
| Deferment | What evidence and term carry-over rules apply? |
| Exemption | Who may exempt a learner, and is the subject omitted from expected subject completeness? |
| Optional subjects | Which subjects count toward mean class rank and completeness? |
| Elective subjects | Are all enrolled elective subjects required, or is a minimum subject set used? |
| Learner enrolment | Are status values `enrolled`, `exempt`, `dropped` the complete approved vocabulary? |
| Completeness | Does compulsory status alone define ranking completeness, or is explicit learner-subject status authoritative? |
| Exempt ranking | Does an exempt learner receive no position, or use a mean over a formally approved subject set? |
| Missing CA/exam | No exception status may silently become zero or estimated mark |
| Publication | Is publication blocked when an approved exception exists unless that exception is formally represented? |

No implementation assumption should replace these decisions.

## 11. Local test results

### Environment

Bun was invoked directly at `%USERPROFILE%\.bun\bin\bun.exe`. No Bun was modified or dependency version upgraded.

### Exact commands and results

| Check | Command | Exit | Result |
|---|---|---|---|
| TypeScript validation | `bun run lint` | 0 | Passed; `tsc --noEmit` |
| Production build | `bun run build` | 0 | Passed; 1,761 modules transformed |
| Security/SQL structural | `bun test tests\phase1_security_integrity.test.ts` | 0 | 19 passed, 0 failed, 206 assertions |
| Calculation policy | `bun test tests\phase15_remediation.test.ts` | 0 | 6 passed, 0 failed, 42 assertions |
| Mocked workflow | `bun test tests\phase2_remote_integration.test.ts` | 0 | 4 passed, 0 failed, 150 assertions |

### Build warnings

- `vite.config.ts:11:27`: native Vite config loader warning about `__dirname`.
- Main bundle: `1,013.11 kB` minified, `235.32 kB` gzip; Vite chunk warning.

### Validation limitations

These tests prove source, TypeScript, build and mocked behavior only. They do not prove:

- PostgreSQL migration syntax or execution.
- Existing migration history.
- Live RLS or grants.
- Live Edge Function deployment.
- Supabase Auth behavior.
- Real parent PIN concurrency.
- Trusted proxy ingress behavior.
- Aggregate ingress limiting.
- Backup/PITR and restore.
- Browser PDF output.

## 12. Outstanding risks

| Risk | Status | Blocking staging action |
|---|---|---|
| Concurrent PIN verification | PARTIALLY RESOLVED | Live PostgreSQL concurrency test and staging Edge verification |
| Trusted proxy identity | BLOCKED | Deployed ingress overwrite and log evidence |
| Aggregate and storage capacity | OPEN | Hosting-layer limit, scheduler, monitoring and capacity policy |
| Migration history | BLOCKED | Inspect staging migration history without connecting remotely |
| Duplicate Student IDs | BLOCKED | Run read-only preflight in staging; data-owner resolution |
| Fresh migration execution | NOT VERIFIED | Independent SQL review and approved staging execution |
| RLS/grants/private schema | NOT VERIFIED | Live role and API exposure tests |
| Academic exception status | BLOCKED | Headteacher policy decisions |
| Optional/elective completeness | BLOCKED | Headteacher policy decisions |
| Historical snapshot behavior | NOT VERIFIED | Live amendment/version/report tests |

## 13. Explicit staging deployment prerequisites

Staging deployment work may begin only after:

1. A separate, intentionally isolated staging project is confirmed.
2. The operator's exact project reference and environment are documented locally.
3. The GMA Exam Portal project remains untouched.
4. Migration history is reviewed.
5. The candidate migration is independently approved or replaced by a forward migration.
6. Duplicate normalized Student IDs return zero duplicates or are formally resolved.
7. The parent PIN concurrency risk has an approved source remediation and test plan.
8. Aggregate rate limiting and scheduled cleanup architecture are approved.
9. Trusted ingress header stripping/overwrite is verified.
10. Staging-only secrets and synthetic accounts are planned.
11. RLS, grant and private-schema test cases are approved.
12. Academic exception and optional-subject policy questions are answered.
13. Backup/restore and rollback/recovery plans are approved.
14. Explicit approval is recorded before any remote command or configuration change.

## 14. Recommended next phase

The next safe phase is **staging deployment review preparation**, not remote execution.

Before any CLI connection:

1. Approve a fresh baseline migration or a separate forward migration.
2. Resolve the concurrent PIN verification risk.
3. Add or confirm live concurrency tests for the PIN and learner credential locks.
4. Add an independent migration history and schema baseline checklist.
5. Obtain the Headteacher's decisions on exceptions and optional/elective subjects.
6. Obtain technical-owner decisions for ingress and rate-limit architecture.
7. Prepare staging test identities and synthetic data.
8. Perform the read-only duplicate Student ID preflight only after staging access is explicitly authorized.

No remote connection or deployment should occur before the explicit approval gates in this report are satisfied.

## 15. Final decision

**NOT READY FOR STAGING DEPLOYMENT REVIEW**

Local validation passes, and current candidate SQL has substantially improved policy alignment. The project is still not ready for controlled staging deployment review approval because candidate migration execution, database history, RLS, private schema exposure, parent PIN concurrency, proxy trust and aggregate rate limiting remain unverified or unresolved.

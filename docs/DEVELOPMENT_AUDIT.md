# Growing Minds Academy Results Portal — Development Audit

**Audit date:** 17 December 2026  
**Phase:** 1 — Repository and architecture assessment  
**Scope:** Current workspace source, SQL migration, Edge Functions, tests, configuration, and project documentation.  
**Status:** Source inspection complete. No application source or build manifest was changed.

## Executive summary

The project is a React 19 / TypeScript single-page application built with Vite, with Supabase PostgreSQL and Edge Functions intended to provide authoritative authentication and academic workflows. Its planned database model is comparatively mature: it includes school-scoped records, RLS policies, workflow RPCs, PIN credential storage, audit logs, correction workflows, and immutable publication snapshots. The UI also contains substantial admin, teacher, headteacher, parent, attendance, report-card, and offline-sync functionality.

This is **not yet a verified production results system**. The eight remote academic modules default to disabled, so academic data operations remain in browser persistence. Source-level and mocked integration tests exist, but no test suite, type check, or production build could be run in this environment. No live Supabase migration, Edge Function, RLS, or staging behavior was verified.

The most urgent source finding is that the shared rate-limit pre-check ignores database read errors, contrary to the documented fail-closed behavior. There are also important parity gaps between local and server-side calculations, and the current submission/approval logic should not be treated as operational until it is exercised against a real staging database.

## Architecture and repository map

| Area | Current implementation |
|---|---|
| Frontend | React + TypeScript SPA; Vite; React Router; Tailwind CSS. Workspaces are grouped under `src/pages/{admin,teacher,headteacher,parent}` with shared layouts and components. |
| State and persistence | `PortalContext` and `PortalService` coordinate UI state. Browser `localStorage` stores portal/session data; IndexedDB stores offline marks, sync queue items, and published report snapshots. |
| Data boundary | `PortalDataBoundary` defines local/remote operations and per-module flags. `SupabasePortalRepository` implements Supabase reads and writes; the default boundary remains local. |
| Backend | Supabase Edge Functions cover first-admin bootstrap, staff login/password changes/account management, and parent PIN authentication. There is no separate application server in the repository. |
| Database | One large V2.1 PostgreSQL migration and a destructive companion down migration. The core SQL defines 24 public tables, four private tables, workflow RPCs, RLS policies, and grants. |
| Tests | Bun tests include static SQL/security checks and a mocked remote lifecycle suite. A separate live Supabase suite is opt-in. No dedicated calculation-engine test file was found. |
| Documentation | Six operational/design reports cover migration mapping, phase work, launch readiness, production transition, and staging/cutover procedures. The root README remains the default AI Studio starter guide and does not describe the actual portal architecture. |

## Feature inventory

### Implemented in source

- Role-specific route groups and UI workspaces for administrators, teachers, headteachers, and parents/learners.
- Staff sign-in through an Edge Function and Supabase Auth; first-admin bootstrap, staff provisioning/governance, password rotation, and account deactivation flows.
- Parent/learner sign-in by Student ID and four-digit PIN; the migration stores PIN credentials in a private schema, and the Edge Function issues a short-lived HMAC token held in memory.
- School, class, subject, learner, staff, academic year/term, assessment configuration, and grading-scale models and pages.
- Teacher mark entry, drafts, submission, headteacher review/return, correction requests/authorization, comments, attendance, and administrator publication workflows.
- Report-card rendering and browser print/“Save as PDF” action. The latter invokes the browser print dialog; there is no server-side PDF generator.
- Result snapshots, publication versions, amendment/retraction fields, and historical snapshot access in the schema/service contracts.
- Offline mark/comment/attendance queues, queue coalescing, retries/conflict states, online/offline detection, and a published-snapshot cache.
- Admin CSV exports and a JSON download labelled as a full backup.

### Partially implemented or intentionally gated

- **Authoritative academic persistence:** Remote repository/RPC wiring exists, but all eight remote module flags default to `false` and the readiness contract reports local mode. Staff authentication being remote does not make marks, approvals, or publication remote by default.
- **Database security:** RLS, grants, RPCs, triggers, and tenant keys are defined in source, but this audit could not verify the migration was applied or that deployed policies behave as intended. The repository documentation itself records staging deployment as pending.
- **Offline-first operation:** Offline buffers and conflict handling exist, but no service worker/background sync is present; synchronization relies on the app runtime and online events. Staff writes made with modules in local mode are not a central server record until a separate, verified cutover path exists.
- **Parent access:** Parent access is tied to one learner identity rather than a separate parent account/relationship model. Parent tokens are memory-only by design, so a page reload requires reauthentication or cached published snapshots.
- **Report cards and rankings:** Printable report-card UI and class ranking calculations exist. The documented V2.1 publication snapshot leaves per-subject rank/class-average fields null, so those report-card details are not fully populated by remote publication.
- **Assessment rules:** CA/exam weights and global grading tiers are configurable, but the UI fixes maximum CA/exam marks at 100. Subject-specific assessment rules are not exposed.
- **Administration/data transfer:** Exports are present, but no import workflow is implemented. The JSON snapshot reads current browser-service state; it is not a verified backup of the complete hosted database.
- **Operational readiness:** Staging/production deployment, backups/PITR, monitoring, production domain/CORS, and first-admin custody require operator configuration and evidence.

### Missing or not evidenced

- A verified hosted Supabase deployment and migration history.
- Automated database migration/deployment configuration and CI quality gates in the inspected repository.
- A separately modelled parent/guardian relationship supporting authorized access to multiple learners.
- Automated calculation tests covering assessment weights, max marks, grade boundaries, missing marks, rounding, rankings, and ties.
- Live integration evidence for real PostgreSQL/RLS, Edge Functions, browser workflows, PDF printing, or offline synchronization.
- A true server-side/institutional backup and restore workflow from the admin UI.
- Background synchronization that continues after the browser app is closed.
- A complete multi-school onboarding/tenant administration workflow; the schema is school-scoped, but first-admin bootstrap uses a global singleton lock and hard-coded school code.

## Findings

| ID | Priority | Finding and evidence | Impact / recommended action |
|---|---|---|---|
| GMA-01 | **High — security** | `checkRateLimit()` in `supabase/functions/_shared/supabaseAdmin.ts` does not inspect the Supabase query's `error`; missing `data` is treated as “not blocked.” Staff login, parent PIN auth, password change, and bootstrap use this helper before authentication. The separate `consumeRateLimit()` helper is fail-closed, but that does not make the pre-check fail-closed. | Rate-limit store/read failures can allow authentication attempts to continue without enforcing an existing lock. Make the check return an explicit error and fail closed at every caller; add regression tests for read errors as well as RPC errors. This conflicts with the fail-closed claim in the launch report. |
| GMA-02 | **High — release/cutover** | `DEFAULT_REMOTE_MODULE_FLAGS` are all `false`, and `getPortalBackendReadiness()` always returns `activeMode: 'local'` and `workflowsSwitchedToRemote: false`. | Local persistence and UI role checks are not a substitute for server authorization or durable academic records. Do not use this build for authoritative school results. Enable remote operations only in a controlled cutover after real staging tests; do not treat route guards as a security boundary. |
| GMA-03 | **High — academic integrity** | The local calculation helper computes weighted marks directly from raw CA/exam values and has no maximum-mark parameters. The SQL RPC scales each component to 100 before weighting. `AssessmentConfig` and the database support maxima other than 100, but the admin page currently hard-codes both maxima to 100. | Local and remote results diverge if non-100 maxima are configured or supplied. Establish one shared calculation contract, explicitly normalize raw marks, and test local/server parity before enabling non-100 or subject-specific assessment rules. |
| GMA-04 | **Medium — data integrity/UX** | `saveSubjectMarks()` silently skips out-of-range entries with `continue`; callers receive only a saved count rather than per-learner validation errors. The grade-scale editor has no client-side validation for coverage, overlaps, gaps, or invalid/empty numeric values. | Some entries can fail without a clear correction path, and bad grading tiers may produce blank or surprising grades. Return explicit validation results and validate tier configuration consistently on the client and server. |
| GMA-05 | **Medium — audit/transaction safety** | `admin-manage-staff` replaces staff assignments through multiple REST delete/update/insert calls, not one database transaction. Several Edge Function audit-log inserts are not checked for failure. | Partial assignment changes and missing audit entries are possible during errors. Move multi-step governance changes into a transactional RPC and define which audit writes must be transactionally guaranteed. |
| GMA-06 | **Medium — data handling** | CSV export quotes and escapes quotes but does not neutralize spreadsheet formula prefixes. The “Full Backup Snapshot” exports only arrays currently available to the browser service. | Treat exported files as sensitive personal data; formula-leading values may be interpreted by spreadsheet software, and the download must not be presented as a verified hosted backup. Neutralize formula cells and label/export only the data actually included. |
| GMA-07 | **Medium — deployment** | The migration header says “candidate — for independent review only (do not run),” while later operational documents describe applying it. The down migration drops the full schema and data. Deployment status could not be queried from a hosted project. | Resolve the migration’s approval status and establish migration history before any execution. The down migration is suitable only for disposable environments, never live school data. |
| GMA-08 | **Low — maintainability** | The README still describes the generic AI Studio starter project. Dependency assessment found 19 dependency updates available; this is not a vulnerability scan. `express` and `@google/genai` are declared but no imports were found in application source. | Update setup/run instructions after deployment design is confirmed; review updates individually and remove unused packages only in a separate dependency-maintenance task. Do not infer CVE status from the update report. |

## Security and integrity posture

Positive design evidence includes server-side PIN hashing, a short-lived HMAC parent token, uniform credential-failure messages, exact-origin CORS checks, server-side role checks in Edge Functions, scoped SQL helpers, school identifiers/composite foreign keys, RLS enabled/forced in the migration, workflow-table DML revocation, and immutable snapshot/audit mechanisms.

These are **source-level design observations, not an independent security certification**. In particular:

- The rate-limit pre-check is not fail-closed as currently implemented (GMA-01).
- The migration and Edge Functions were not exercised against hosted Supabase.
- Local browser storage, user-editable session state, and feature-flagged local operations must not be treated as authorization controls.
- The `.env.example` contains placeholders rather than live secrets; no live credentials were supplied or tested.
- The dependency check reported available updates only. No CVE/advisory scan was completed.

## Validation performed

| Check | Result |
|---|---|
| Repository file inventory and source/document review | Completed; no application files modified. |
| JavaScript dependency assessment (`npm-check-updates`) | Completed; 19 package updates available. This did not edit `package.json` or `bun.lock`. |
| `npm run lint` | **Not run successfully:** failed because `tsc` is not installed/available (`node_modules` is absent). |
| `npm run build` | **Not run successfully:** failed because `vite` is not installed/available (`node_modules` is absent). |
| Bun test suites | **Not run:** Bun is not installed/available in this environment. |
| Live staging integration | **Not run:** no staging URL/credentials were supplied; the suite is opt-in. |
| Live migration/RLS/Edge Function checks | **Not run:** no live Supabase project was accessed. |

The existing November reports describe prior claimed checks; they are not current execution evidence for this audit.

## Recommended implementation sequence

1. **Close Phase 1 and resolve the high-priority findings:** fix GMA-01; define the canonical mark scale/rounding/missing-mark contract for GMA-03; add focused tests for local/server calculation parity and rate-limit store failures.
2. **Phase 2 — database verification:** clarify migration approval, provision isolated staging, apply the reviewed migration through a tracked deployment process, and verify RLS/grants/RPCs against real PostgreSQL. Do not run the destructive down migration on any data-bearing environment.
3. **Phase 3 — authentication and permissions:** verify Edge Function deployment, rate limiting, session revocation, parent isolation, and role enforcement in staging; treat local role/session state as UX only.
4. **Phase 4 — administrative data:** test school, staff, learner, class, subject, enrolment, and assignment mutations; make multi-step assignment changes transactional.
5. **Phase 5 — calculation engine:** unify client and SQL calculations; validate invalid/missing marks and grading-tier configuration; test boundaries, rounding, tied positions, and approved-only ranking behavior.
6. **Phase 6 — review workflow:** verify draft → submission → return/approval → correction/reapproval with durable audit evidence against the database.
7. **Phase 7 — publication and parent access:** verify only published snapshots are available to parents, including fresh-device and historical-term cases; ensure local fallbacks cannot be mistaken for authoritative results.
8. **Phase 8 — reports and history:** validate print-to-PDF output on supported browsers and close the remote subject-ranking gaps if those fields are required for school reports.
9. **Phase 9 — offline operation:** document the browser-open limitation or add an explicit background-sync architecture; test conflicts and interrupted sync without overwriting newer server data.
10. **Phase 10 — readiness:** install/restore dependencies in a controlled environment, run all unit/build checks, execute live staging tests, perform a security review, verify backups/restore and monitoring, then obtain operator approval before production cutover.

**Phase 1 conclusion:** repository and architecture assessed; no substantial code changes made. The project is feature-rich at source level, but deployment and verification gates remain open. The next safe step is to resolve GMA-01 and calculation-contract decisions, then proceed to controlled database verification—not to enable remote flags or launch.

## Phase 1.5 — Critical findings remediation

**Remediation date:** 17 December 2026  
**Status:** Source remediation and test authoring completed; runtime validation remains blocked by unavailable dependencies/tooling.

### Findings addressed

| Finding | Remediation |
|---|---|
| GMA-01 — rate-limit read failures | Added explicit lock-read handling with a 5-second timeout. Missing locks allow normal authentication; database errors, malformed responses, expired/invalid timestamps, and timeouts return `unavailable` and fail closed. All authentication callers return generic 503 responses for store unavailability and do not expose database details. Lock checks are now separate from atomic failure counters. |
| GMA-03 — calculation mismatch | Established the existing SQL behavior as the baseline: normalize raw CA/exam marks by their configured maxima, weight each normalized component, round the final result to one decimal, then apply the configured grading scale. Missing either component now yields `null`/unassessed instead of substituting or normalizing one component. |
| GMA-04 — silent mark rejection/ranking gaps | Local marks now accept maxima and reject out-of-range values through the centralized helper rather than silently relying on raw 0–100 behavior. Competition ranking is used consistently for tied scores; missing marks receive no rank. |

### Calculation specification

1. CA and exam raw marks must be finite numbers between 0 and the configured `maxCaMark` / `maxExamMark`.
2. The two assessment weights must both be finite, non-negative, and sum to exactly 100.
3. Missing CA or exam mark produces an unassessed final mark (`null`); submission still requires both components.
4. Final mark = `(ca / maxCaMark * 100 * caWeight / 100) + (exam / maxExamMark * 100 * examWeight / 100)`.
5. Round final marks to one decimal with half-away-from-zero rounding.
6. Clamp final marks only to the documented grade-input range 0–100, then round to an integer with half-away-from-zero rounding for configured tier lookup.
7. Grade tiers are inclusive on `minMark` and `maxMark`; if tiers do not cover or overlap a score, the result is explicitly `- / Ungraded` and configuration must be corrected.
8. Rank approved/published results only. Class ranking uses total/average scores according to the report workflow and competition ranking (rank 1, 1, 3). Subject ranking uses the same competition method.

### Administrative confirmation required

GMA's existing default scale and 30/70 weighting are implementation defaults, not independently verified school policy. Before production use, the administrator/headteacher must confirm:

- The authoritative CA/exam weights and subject-specific maxima.
- Whether missing marks may receive an estimate or remain unassessed.
- The authoritative grading boundaries and handling of gaps/overlaps.
- Whether report-card class ranking uses overall average or sum of subject marks.
- Whether competition ranking (`1, 1, 3`) is approved; it is now the documented implementation for both SQL and local ranking.

### Files modified

- `supabase/functions/_shared/supabaseAdmin.ts` — fail-closed lock reads, timeout handling, result validation, safe reset behavior.
- `supabase/functions/bootstrap-first-admin/index.ts` — separate lock read from failure reservation.
- `supabase/functions/staff-login/index.ts` — read-then-fail-closed checks and failure reservation.
- `supabase/functions/staff-change-password/index.ts` — unavailable-store 503 behavior.
- `supabase/functions/parent-pin-auth/index.ts` — unavailable-store 503 behavior for PIN verification/change.
- `src/utils/academicCalculations.ts` — normalization, range validation, missing-mark contract, rounding and competition ranking.
- `src/components/marks/SpreadsheetGrid.tsx` — pass configured maxima to the shared calculation helper.
- `src/services/api/portalService.ts` — centralized local/recalculation/correction behavior and local competition ranking.
- `supabase/migrations/202611230001_gma_production_core_v2.sql` — missing CA/exam marks now remain `NULL` instead of normalizing only an available component.
- `tests/phase15_remediation.test.ts` — focused calculation/range/ranking tests.

### Security improvements

- Database read errors no longer permit authentication attempts to proceed.
- Read/RPC/timeout failures have a generic unavailable response; internal messages are logged only server-side.
- Lock timestamp and RPC response fields are validated.
- Failure counters remain atomic at the PostgreSQL RPC.
- Rate-limit configuration limits and lock durations are validated before RPC use.

### Calculation consistency results

Source review and implementation alignment are complete for the shared browser helper and the migration's save/correction/grade functions. The browser now normalizes component maxima and preserves missing marks. SQL partial-mark behavior was changed to `NULL` in the migration source. SQL class ranking remains `rank()` competition ranking; local class and subject ranking now use the same tied-position semantics. The following are not yet live-verified:

- PostgreSQL numeric rounding versus JavaScript rounding.
- Grading-scale gaps/overlaps in a real deployed scale.
- Real RPC writes and published-only ranking.
- Browser and SQL outputs against a staged assessment configuration.

### Tests actually executed

| Check | Actual result |
|---|---|
| Repository review and source edits | Completed. |
| Package runtime/lockfile check | Completed: Node `v24.19.0`, npm `11.17.0`, `bun.lock` only; Bun unavailable; no `node_modules`; no npm-compatible lockfile. |
| `npm run lint` | **Not executed successfully:** dependencies are absent and Bun is unavailable. |
| `npm run build` | **Not executed successfully:** dependencies are absent and `vite`/Bun are unavailable. |
| Bun tests, including `tests/phase15_remediation.test.ts` | **Not executed:** Bun executable is unavailable. |
| Live or mocked Supabase validation | **Not executed:** no working dependency runtime and no staging environment. |
| Dependency-free Node calculation probe | **Not executed successfully:** Node TypeScript stripping stopped at an existing extensionless directory import (`src/types`) before calculation code executed. |

No test pass has been claimed. Focused tests were authored but must be run after the existing Bun toolchain is restored.

### Remaining blockers

- Bun is not installed and only `bun.lock` exists. npm should not be used to invent a substitute package lock or silently change dependency resolution.
- `node_modules` is absent.
- No staging Supabase URL, credentials, or environment variables were supplied.
- No migration history or live RLS/RPC behavior could be inspected.
- GMA academic rules require explicit administrator confirmation before those defaults can be declared authoritative.

### Phase 2 staging verification checklist

Do not connect to production or execute migrations until all items below are approved.

#### Supabase project configuration
- [ ] Create a dedicated staging project in a separate organization/environment.
- [ ] Record project ref, region, PostgreSQL version, API URL, and database branch strategy.
- [ ] Configure exact allowed origins and staging Edge Function URLs.
- [ ] Configure only staging secrets: service role key, anon key, bootstrap secret, parent HMAC secret, and internal auth domain.
- [ ] Verify no production keys or credentials are copied into source or browser environment variables.

#### Database schema and migration history
- [ ] Snapshot staging and verify migration history/`supabase/migrations` history matches source.
- [ ] Recreate staging from a reviewed migration baseline rather than applying unknown prior state.
- [ ] Verify public/private schemas, table columns, constraints, composite keys, indexes, triggers, extensions, and `search_path`.
- [ ] Keep `gma_private` outside broad PostgREST exposure and confirm only required grants.
- [ ] Review the destructive down migration; it is prohibited in staging when data is present and prohibited in production.

#### RLS and grants
- [ ] Verify RLS and forced RLS on all tenant tables.
- [ ] Test deny-by-default with unauthenticated, staff, headteacher, administrator, and parent identities.
- [ ] Test cross-school and cross-learner isolation for reads and writes.
- [ ] Verify workflow tables reject direct DML and only authorized RPCs mutate them.
- [ ] Inspect service-role use and ensure no browser-facing service-role key exists.

#### Authentication
- [ ] Verify staff Auth identities, password policy, session expiry, refresh, and session revocation.
- [ ] Verify parent PIN hashing and four-digit-format policy.
- [ ] Run normal, exceeded-limit, read-error, RPC-error, and timeout tests.
- [ ] Verify uniform credential failures prevent learner/staff enumeration.
- [ ] Verify first-admin bootstrap, replay blocking, lockout, and custody.

#### Database functions
- [ ] Verify assessment config resolution and grading scale resolution.
- [ ] Verify mark save, submit, review/return, correction, approval, publication, and ranking RPCs.
- [ ] Verify RPC authorization, role checks, advisory locking, transaction rollback, and audit writes.
- [ ] Verify missing marks, out-of-range marks, maxima, weight sums, rounding, ties, and integer grade boundaries.
- [ ] Confirm only published results feed parent queries and ranking.

#### Academic modules and flags
- [ ] Keep every remote module flag disabled during Phase 2 verification.
- [ ] Verify a staged cutover plan per module without enabling it in this phase.
- [ ] Test local fallback behavior only as an offline/local implementation, never as authoritative server authorization.

#### Offline synchronization
- [ ] Verify IndexedDB drafts, queue items, retries, idempotency keys, and online/offline detection.
- [ ] Test stale-client conflict detection and preserve the newer server result.
- [ ] Verify no background synchronization is claimed as service-worker behavior.
- [ ] Test interrupted sync and queue recovery only in staging.

#### Environment variables and deployment
- [ ] Inventory Vite browser variables and Edge Function secrets separately.
- [ ] Verify no secrets are included in `dist`, logs, source, or audit details.
- [ ] Verify allowed origins/CORS and no wildcard origin with credentials.
- [ ] Record Edge Function deployment versions and configuration.

#### Backup and rollback
- [ ] Configure staging backup/PITR and verify retention.
- [ ] Perform a reversible snapshot/restore drill on disposable staging data.
- [ ] Document migration rollback for forward migrations and isolate rollback from the destructive down migration.
- [ ] Confirm restore cannot recreate production tenant data in staging.
- [ ] Establish operator sign-off before production cutover.

### Phase 2 readiness assessment

**Phase 1.5 readiness:** Not ready to execute Phase 2 remote database work until Bun/dependencies are restored and the test suites are runnable. The source remediation is internally complete, but runtime, migration, RLS, RPC, and staging evidence remain absent.

## Approved academic policy baseline

The Headteacher has approved all eight policies in [GMA_ACADEMIC_POLICY_CONFIRMATION.md](/c:/Users/thula/Downloads/growing-minds-academy-—-results-portal/GMA_ACADEMIC_POLICY_CONFIRMATION.md). Formal approver name, signature and approval date remain blank for later recording.

The approved baseline is:

- Continuous Assessment: 30%.
- Examination: 70%.
- Universal maximum marks: 100 for both CA and Examination.
- Missing marks: `NULL`/Unassessed; no estimated or zero substitution; submission and publication blocked.
- Grading scale: A* 85–100, A 75–84, B 65–74, C 50–64, D 40–49, U 0–39; pass mark 50%.
- Subject and class ranking: competition ranking (`1, 1, 3`), tied labels, published/completed marks only, missing marks without rank.
- Overall class ranking: mean final percentage across the learner's complete published subject set.
- Incomplete assessments: drafts may exist; submission, approval and publication are blocked.

## Application and database compliance inventory

The approved policies must be reflected consistently in the following components before academic cutover:

- [ ] `src/services/api/portalDefaults.ts`: default 30/70 weights, 100/100 maxima and 50 pass mark; default grading tiers.
- [ ] `src/pages/admin/AssessmentConfigPage.tsx`: 30/70 defaults and universal 100/100 maxima; prevent values outside the approved policy without an authorized future policy change.
- [ ] `src/pages/admin/GradingScalesPage.tsx`: approved tier boundaries and coverage/overlap validation.
- [ ] `src/utils/academicCalculations.ts`: 30/70 and 100/100 normalization; missing marks as `NULL`; one-decimal final rounding; approved inclusive integer grade tiers.
- [ ] `src/components/marks/SpreadsheetGrid.tsx`: incomplete-mark presentation and submission blocking; 30/70 and 100/100 display/calculation.
- [ ] `src/services/api/portalService.ts`: local mark mutation, recalculation, submission blocking, correction handling, published-only ranking and mean-percentage class ranking.
- [ ] `src/services/api/supabaseRepository.ts`: assessment and grading-scale hydration; snapshot preservation; remote RPC payload compliance.
- [ ] `src/components/reportCard/OfficialReportCard.tsx`: approved weights, grades, missing-mark presentation and class position.
- [ ] `supabase/migrations/202611230001_gma_production_core_v2.sql`: default 30/70 weights and 100/100 maxima, mark range checks, `NULL` missing marks, grading tiers, submission gates and publication gates.
- [ ] SQL `gma_resolve_assessment_config`, `gma_save_subject_marks`, `gma_authorize_correction`, `gma_compute_grade`, `gma_submit_class_results`, `gma_publish_term_results`: calculation, validation and publication compliance.
- [ ] SQL publication ranking: replace or verify the current total-mark `rank()` calculation so class ranking is by mean final percentage and ties use competition ranking.
- [ ] SQL/report snapshot fields: populate and preserve subject ranks, class average and class position consistently for approved published results.
- [ ] Tests: calculation, maxima, missing marks, grading boundaries, overlap/gap validation, competition ranking, mean class ranking and publication-only ranking.
- [ ] Offline synchronization: preserve the approved mark/missing/ranking semantics and detect conflicts without silent overwrite.

**Recommended next step:** Restore the Bun toolchain and dependencies from `bun.lock`, run the focused tests plus lint/build, and use the approved policy baseline as the implementation contract. Then prepare—but do not execute—an isolated staging migration.

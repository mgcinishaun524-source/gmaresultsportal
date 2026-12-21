# GMA Results Portal — Phase 2A.1 Security & Academic Policy Closure

**Scope:** Local source remediation and verification only. No database was contacted, no migration was executed, no staging or production service was accessed, and all remote academic modules remain disabled.

**Status definitions:** `RESOLVED` means proven by the available evidence; `PARTIALLY RESOLVED` means local work is complete but additional evidence is required; `OPEN` means it is not safely resolved; `NOT APPLICABLE` means demonstrably irrelevant.

## 1. Executive summary

Local changes now enforce the approved 30/70 assessment weighting, 100/100 maxima, pass mark and grade boundaries in calculation/service paths; block incomplete or inconsistent local submission, approval and publication; rank only complete published subject sets by mean percentage; and preserve report-card policy snapshots rather than silently using current configuration for historical reports. A bootstrap request without a resolvable trusted client IP now fails closed without consuming a shared `unknown` rate-limit bucket.

The database migration remains candidate source and was not executed. Tests are source-level, local, or mocked; they do not prove PostgreSQL behavior, deployed RLS, Supabase Edge behavior, or ingress trust. The trusted-proxy finding therefore remains **PARTIALLY RESOLVED**, and unbounded high-cardinality rate-limit storage remains **OPEN**.

**Phase 2B readiness: NOT READY.** Do not enable remote academic modules. Staging requires an isolated Supabase project, migration review/application through an approved process, trusted-ingress evidence, aggregate rate-limit controls, and live role/RLS/workflow validation.

## 2. Original findings and root causes

| Finding | Root cause | Current status |
|---|---|---|
| Trusted proxy header can be spoofed when ingress does not overwrite it | A request object contains header values but cannot establish which network hop supplied them. An allowed, deployment-configured header is only trustworthy if hosting strips/overwrites caller input. | **PARTIALLY RESOLVED** |
| High-cardinality rate-limit identities can grow storage | Opportunistic cleanup removes only stale unlocked rows in bounded batches; there is no hard cap or independent aggregate admission control. | **OPEN** |
| SQL and UI policy differed from the approved rules | Prior SQL defaults were 40/60, maxima could exceed 100, grading tiers could be edited, class rank used total marks, and publication snapshots omitted subject ranks/ties. | **PARTIALLY RESOLVED** |
| Local submission/approval expected-learner rules differed | Approval checked every active learner, while submission/publication used curriculum and learner-subject enrollment. Incomplete or stale result calculations could pass an earlier gate. | **PARTIALLY RESOLVED** |
| Historical report cards could use current policy | The report-card component read current assessment/grading configuration instead of frozen snapshot values. | **PARTIALLY RESOLVED** |
| Parent PIN lookup could be ambiguous across schools | The parent login contract uses Student ID without a school discriminator. The candidate migration contains normalized global uniqueness and a read-only duplicate preflight, but no database was queried. | **PARTIALLY RESOLVED** |

## 3. Changes implemented

### Trusted proxy and bootstrap

- `extractClientIp()` still accepts only one explicitly configured supported header and returns `unknown` when the setting is missing, invalid, or unsupported. Arbitrary alternate caller headers do not override the configured choice.
- `bootstrap-first-admin` now returns HTTP 503 when the resolved IP is `unknown`. A caller cannot exhaust the bootstrap lock by sending forged headers while trusted proxy configuration is absent.
- This does **not** prove that a configured header is ingress-controlled. If hosting forwards a caller-supplied value unchanged, the caller can still influence the IP component of rate limiting.

### Rate-limit storage

- Kept the existing indexed, opportunistic cleanup: at most 500 rows older than 24 hours, excluding still-active locks, using `FOR UPDATE SKIP LOCKED`.
- Added/retained mock tests for stale-row cleanup, active-lock retention, same-bucket attempts and fail-closed store errors.
- **No hard storage cap was added.** The safe bounded design cannot be established from application source alone without deciding how capacity exhaustion, aggregate admission and trusted source identity interact. The design comparison is in section 7.

### Academic rules and workflows

- Central calculations now accept only CA 30%, examination 70%, maxima 100/100 and pass mark 50; invalid marks/configuration are rejected.
- The grading helper validates the approved six-grade table and inclusive bounds. The admin assessment view is read-only for policy values; grading boundaries are displayed read-only, with invalid stored configuration surfaced.
- Mark-entry displays invalid policy/mark errors and blocks editing/submission rather than silently using fallback calculations.
- Local submission, headteacher approval and publication now use the same active curriculum/learner-subject enrollment expectations. They require both marks, a calculated final mark and a grade consistent with the approved rules. Publication additionally requires approved submissions, no pending corrections, and complete configured class-subject assessments.
- Local class positions use the mean percentage across each learner's complete published expected subject set. Incomplete, duplicate, invalid, approved-but-unpublished, and missing results receive no rank. Competition ties retain `1, 1, 3`.
- SQL candidate source sets fixed assessment constraints and mark maxima, enforces each permitted grading boundary, ranks publication snapshots by mean percentage, and includes subject competition rank/tie/class-average fields.
- Report-card snapshots carry assessment/grading snapshots and subject tie fields. Historical rendering uses those snapshots; missing or invalid policy snapshots are identified as unavailable instead of substituting current settings.

### Candidate migration handling

The edited SQL is still the repository's migration candidate, marked **“FOR INDEPENDENT REVIEW ONLY (DO NOT RUN)”**. It has not been applied or tested against PostgreSQL. If this migration has already been applied in any environment, do not edit/re-run it there; prepare a separately reviewed forward migration. No existing records were merged, deleted or modified.

## 4. Files modified

- `src/utils/academicCalculations.ts`
- `src/types/index.ts`
- `src/services/api/portalService.ts`
- `src/services/api/supabaseRepository.ts`
- `src/components/marks/SpreadsheetGrid.tsx`
- `src/components/reportCard/OfficialReportCard.tsx`
- `src/pages/admin/AssessmentConfigPage.tsx`
- `src/pages/admin/GradingScalesPage.tsx`
- `src/pages/admin/AdminDashboard.tsx`
- `supabase/functions/bootstrap-first-admin/index.ts`
- `supabase/migrations/202611230001_gma_production_core_v2.sql` (candidate source only)
- `tests/phase1_security_integrity.test.ts`
- `tests/phase15_remediation.test.ts`
- `tests/phase2_remote_integration.test.ts`
- `PHASE_2A_1_SECURITY_POLICY_CLOSURE_REPORT.md`

No package manifest or lockfile was changed. No migration or remote configuration was changed outside repository source.

## 5. Tests executed and actual results

Bun was invoked directly as `C:\Users\thula\.bun\bin\bun.exe` because `bun` was not on the current shell `PATH`. The executable reported **Bun 1.4.5**.

| Check | Command | Result |
|---|---|---|
| TypeScript validation | `bun run lint` (`tsc --noEmit`) | **Exit 0** |
| Production build | `bun run build` | **Exit 0**; 1,761 modules transformed |
| Security/source regression suite | `bun test tests\phase1_security_integrity.test.ts` | **19 passed, 0 failed, 206 assertions** |
| Calculation suite | `bun test tests\phase15_remediation.test.ts` | **6 passed, 0 failed, 42 assertions** |
| Mocked remote workflow suite | `bun test tests\phase2_remote_integration.test.ts` | **4 passed, 0 failed, 150 assertions** |

Build warnings remain:

- `vite.config.ts:11:27`: Vite native config loader warns about `__dirname`.
- Main minified JavaScript chunk is **1,013.11 kB** (235.32 kB gzip), above Vite's 500 kB advisory threshold.

There is no ESLint dependency, configuration or ESLint script. The repository's `lint` command is TypeScript validation only.

An earlier mocked integration run failed on stale test setup: it supplied `x-real-ip` without configuring that header as trusted, and its grading fixture/assertion used an obsolete policy (including a 40/60-derived expected average). The test harness was corrected to model configured test ingress and the approved six-tier scale; the complete mocked suite then passed. This is a test-fixture correction, not evidence of live ingress or database behavior.

The final integration rerun also exposed a flaky plaintext-PIN assertion that searched serialized local storage for a four-digit substring; unrelated data could coincidentally contain it. The assertion now checks for the exact PIN value, including nested JSON values. The final rerun passed, and the test still fails if the PIN is stored as a value.

**Evidence limits:** The rate-limit cleanup/concurrency tests use mocks and structural SQL assertions. The workflow tests use mocked Supabase/Edge behavior. No PostgreSQL function, SQL constraint, migration, live RLS policy, staging Edge Function, rate-limit table, or network ingress test was run.

## 6. Academic policy compliance matrix

| Approved policy | Frontend | Backend/service | SQL candidate | Report cards/snapshots | Tests | Status |
|---|---|---|---|---|---|---|
| CA weighting 30% | Fixed/read-only policy view; grid validates stored configuration. | Shared calculation and write paths reject other weights. | Default and equality constraint set to 30. | Weight captured in frozen config snapshot. | Direct calculation and mocked snapshot coverage. | **PARTIALLY RESOLVED** — database source not applied or executed. |
| Examination weighting 70% | Fixed/read-only policy view; grid validates stored configuration. | Shared calculation and write paths reject other weights. | Default and equality constraint set to 70. | Weight captured in frozen config snapshot. | Direct calculation and mocked snapshot coverage. | **PARTIALLY RESOLVED** — database source not applied or executed. |
| CA maximum 100; examination maximum 100 | Inputs are limited to 0–100; invalid stored config blocks mark work. | Central calculation and service write paths reject out-of-range values. | Mark, correction and assessment-config constraints cap values at 100. | Raw CA/exam marks preserved in each snapshot. | Tests reject invalid marks and non-approved maxima. | **PARTIALLY RESOLVED** — SQL constraints unverified against PostgreSQL. |
| Missing marks remain NULL/Unassessed | Blank marks stay blank; incomplete rows block submission. | Save preserves null components; submission/approval/publication require complete, consistent results. | Nullable mark columns and existing workflow RPC gates; candidate maxima constraints. | Null marks render as unassessed; parent access remains published-snapshot-only. | Local incomplete workflow, missing-mark calculation and mocked publication coverage. | **PARTIALLY RESOLVED** — live RPC behavior not tested. |
| Grades A* 85–100, A 75–84, B 65–74, C 50–64, D 40–49, U 0–39 | Boundaries read-only; invalid persisted scale is surfaced. | Grade helper enforces exact approved tiers and rejects invalid marks/scales. | Candidate per-tier checks and complete policy scale in publication snapshot; static SQL fallback remains. | Frozen grade scale is used for historical views; unavailable snapshots are identified. | All inclusive endpoints and integer rounding edge tested. | **PARTIALLY RESOLVED** — SQL constraints/functions not executed. |
| Subject ranking uses competition ranking `1, 1, 3` | Report card displays tie label. | Local subject rank includes published expected marks and tie state. | Snapshot JSON now includes `rank()`, tie flag and class average for expected published marks. | Subject rank/tie/class average fields are mapped from snapshot. | Competition tie and structural SQL assertions; mocked snapshot workflow. | **PARTIALLY RESOLVED** — no database-generated snapshot was verified. |
| Class rank is mean percentage across complete published subject marks | Local ranking excludes learners missing any expected published subject. | Central rank helper calculates mean and competition position; incomplete learner gets no rank. | Candidate snapshot rank orders by `avg_pct`, not total marks. | Position/mean stored in immutable publication snapshot. | Direct complete/incomplete/tie ranking tests. | **PARTIALLY RESOLVED** — candidate SQL and live data not executed. |
| Incomplete assessments cannot be submitted or published | Grid disables submit on missing marks or invalid policy. | Local submit, approval and publication require configured expected learners and consistent calculated marks. | Existing submission/publication RPC gates are source-reviewed; candidate mark constraints added. | Parent results require published snapshots; missing marks do not become zero. | Local positive/negative workflow, correction/reapproval, mock publication. | **PARTIALLY RESOLVED** — live SQL/RLS/workflow unverified. |
| Historical results retain policy/version consistency | Historical rendering uses captured policy fields, not mutable current configuration. | Snapshot mapping preserves frozen values and marks unavailable policy snapshots. | Candidate publication freezes all six grade tiers and assessment settings; existing snapshot immutability remains. | Historical marks/grades remain stored values; they are not silently recalculated using current policy. | Mocked frozen-snapshot conversion assertion. | **PARTIALLY RESOLVED** — live snapshot immutability/history not tested. |

## 7. Remaining security findings and rate-limit storage limits

### Security findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | `supabase/functions/_shared/supabaseAdmin.ts` | 183-207 | A configured proxy header is trusted as the client identity. If the deployed ingress does not strip/overwrite caller input, callers can influence the IP component of rate limits. Source code cannot prove the network trust boundary. | 8/10 |
| 2 | 🟡 MEDIUM | `supabase/migrations/202611230001_gma_production_core_v2.sql` | 648-658, 2265-2277 | Rate-limit rows can grow under high-cardinality identities during the 24-hour retention window; opportunistic cleanup is not a hard cap or aggregate admission limit. | 8/10 |
| 3 | 🟡 MEDIUM | `supabase/migrations/202611230001_gma_production_core_v2.sql` | 233-253 | Normalized global Student ID uniqueness and matching lookup exist only in the candidate migration. Existing duplicate data has not been checked, and no database constraint is active until an approved migration is applied. | 7/10 |

### Rate-limit design comparison

| Option | Benefit | Risk/decision |
|---|---|---|
| Hard global row cap; reject new identities at capacity | Strict storage ceiling; no eviction bypass. | Once full, legitimate users may be denied globally. Requires admission, alerting and recovery design; not safely implementable as an isolated source change. |
| Evict least-recently-used or oldest identities | Frees capacity automatically. | Attackers can churn identities to evict a victim's protective bucket or active state; weakens per-account protection. Not recommended. |
| Coarsen identities or map unknown IPs into one shared bucket | Fewer rows. | Enables shared lockout/denial of service and changes protection semantics. Rejected. |
| Keep account/student buckets; add trusted ingress aggregate limits and controlled storage lifecycle | Preserves current identity protections while limiting request volume at an independently observed source. | Requires verified ingress, hosting/Supabase rate controls, capacity limits, monitoring and a scheduled cleanup mechanism with reviewed permissions. Recommended staging architecture, not yet implemented or verified. |

The source retains per-account/student plus IP-derived controls where applicable. Bootstrap now rejects `unknown` rather than consuming a shared bucket. Cleanup preserves active locks and is bounded to 500 stale records per RPC call; this bounds cleanup work only, **not table cardinality**. A mock “concurrent” test exercises the in-memory handler and is not proof of actual PostgreSQL transaction isolation.

## 8. Trusted-proxy staging verification

Before setting `GMA_TRUSTED_PROXY_IP_HEADER` in staging:

1. Select the actual supported header from the deployed Supabase ingress path; do not infer it from local tests.
2. Verify the ingress strips or overwrites that header on every public request before the Edge Function receives it.
3. Configure the secret only in the isolated staging project's Edge Function environment. Confirm it is not a `VITE_` browser variable and is controlled only by authorized deployment administrators; verify project RBAC in the console.
4. Send requests with forged configured-header values, conflicting alternate headers, duplicate/multi-hop `x-forwarded-for` values, missing headers and malformed values.
5. Compare the function's resolved identity/rate-limit key to a trusted ingress/network log. Verify legitimate distinct clients do not collapse into one bucket.
6. Confirm absent/invalid configuration yields `unknown`; confirm bootstrap returns 503 and does not create/consume an `unknown` rate-limit row.

No such live test was performed. Until it passes, keep the proxy setting unset and treat the finding as **PARTIALLY RESOLVED**.

## 9. Staging prerequisites and live validation

- Provision an isolated disposable Supabase project with separate URL, anon key, service-role key and Edge Function secrets. Do not copy production data or request production credentials.
- Verify database version, extension/schema availability, Supabase API schema exposure and migration history. The `gma_private` schema must not be exposed through PostgREST.
- Independently review the candidate migration and destructive `.down.sql`. If the forward migration is already recorded as applied anywhere, prepare a forward migration; never re-run edited migration source against an existing project.
- Back up the empty/seeded staging environment and test restore before data-bearing migration work. Do not treat the down migration as a production rollback; it drops schema/data.
- Run the read-only duplicate Student ID preflight in staging and have the data owner resolve any rows. No auto-merge/delete is permitted.
- Verify RLS/force-RLS, grants and cross-school access with anon, authenticated teacher, headteacher, administrator and parent identities. Test unpublished snapshot denial and cross-learner denial.
- Create isolated test accounts for each role; create at least two learners with distinct parent credentials, multiple expected subjects, an explicitly exempt/non-enrolled learner, tied marks, an incomplete result and a correction case.
- Verify the full teacher → headteacher → administrator → parent workflow, audit events, correction/reapproval, publication version history, historical snapshot immutability, mean ranks and subject tie labels.
- Add and verify trusted-ingress aggregate rate limiting, storage monitoring/alerts and an authorized bounded cleanup schedule before enabling authentication traffic on staging.
- Keep all remote module flags disabled until these checks and local release gates pass.

## 10. Workflow regression matrix

| Flow | Positive case | Negative/edge case | Evidence now | Required staging test |
|---|---|---|---|---|
| Teacher marks | Valid marks on assigned class/subject save as draft and submit. | Missing CA/exam, out-of-range marks, unassigned class, absent curriculum mapping. | Local workflow test plus mocked Supabase lifecycle; calculation suite checks null and invalid values. | Execute against deployed RPC and verify rows/status/audit in isolated DB. |
| Headteacher review | Complete submission can be approved; return requires explanation and resubmission. | Teacher/admin attempts approval; incomplete or inconsistent final/grade. | Local workflow and mocked role tests. | Verify actual role helper/RLS/RPC behavior. |
| Administrator publication | All expected submissions approved and corrections resolved; immutable snapshots created. | Unapproved/missing assessment, invalid config, pending correction, non-admin publication. | Local publication gate and mocked snapshot workflow. | Verify SQL atomicity, constraints, full snapshot fields and no partial publication. |
| Parent/learner | Own published report card and prior published term are accessible. | Unpublished results, another learner, expired token, invalid PIN/rate-limit store unavailable. | Mocked parent isolation and snapshot tests; security tests cover fail-closed behavior. | Verify Edge Function, RLS, session expiry and no unpublished data in real staging. |
| Rankings | Complete published subject marks produce mean class position; equal scores yield `1, 1, 3`; subject tie label appears. | Any expected mark missing, duplicate result, approved-but-unpublished mark. | Direct calculation tests and SQL structural assertions. | Verify actual PostgreSQL snapshot values using a tied and incomplete cohort. |
| Historical correction | Authorized correction creates a new publication version; old snapshot remains unchanged. | Silent update/retraction without authorization; current policy used to rewrite an older grade. | Mocked lifecycle and immutable snapshot source structure. | Verify database trigger/RPC audit, old/new versions and report rendering. |

## 11. Outstanding vulnerabilities and explicit statuses

- **Trusted proxy identity — PARTIALLY RESOLVED:** source selects one configured header; bootstrap fails closed on unknown; ingress overwrite and deployment-admin-only control are not proven.
- **Rate-limit storage — OPEN:** no strict bounded-capacity solution is implemented. Existing cleanup is opportunistic; aggregate abuse controls and a safe capacity-exhaustion plan are required.
- **Approved academic policy — PARTIALLY RESOLVED:** local paths, UI and candidate SQL were aligned, but SQL has not been applied/executed and existing stored configuration/data has not been inspected.
- **Workflow regression coverage — PARTIALLY RESOLVED:** local and mocked coverage passes; no actual Supabase/PostgreSQL evidence exists.
- **Global Student ID uniqueness — PARTIALLY RESOLVED:** candidate index/preflight source exists; database state and duplicate preflight result remain unknown.
- **RLS, grants, Auth, PIN handling and published-result isolation — PARTIALLY VERIFIED:** source and mocks cover expected behavior, but deployed configuration and live access behavior remain unverified.

## 12. Final decision

### Fixed locally

- Policy values and grade boundaries are guarded in application calculation/write paths and no longer editable in the admin policy UI.
- Incomplete, invalid, or calculation-inconsistent expected results are blocked before local submission, approval or publication.
- Local class ranking uses complete published expected subjects and mean percentage with competition ties.
- Report-card policy snapshots are mapped and used for historical rendering; missing/invalid snapshot policy is surfaced instead of silently replaced.
- Bootstrap no longer reserves a shared unknown-IP lockout bucket.
- Security, calculation, workflow and mocked integration checks pass as listed above.

### Still requires staging evidence or architecture work

- Prove proxy header overwrite and deployment-only secret control at ingress.
- Design and implement high-cardinality storage bounds plus trusted aggregate rate limiting and monitoring.
- Review the migration candidate; run duplicate-ID preflight; apply only through an approved isolated staging process.
- Verify all SQL constraints/functions, RLS/grants, Edge Functions, authentication, rate limiting, publication snapshots and role isolation against real PostgreSQL/Supabase.
- Test browser report-card rendering/printing and historical report consistency against actual snapshots.

**Phase 2B readiness: NOT READY.** Local test success is not a substitute for live staging evidence, and the rate-limit storage finding remains open.

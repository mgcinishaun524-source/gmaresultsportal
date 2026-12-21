# GMA Results Portal — Phase 2A Final Remediation Report

**Scope:** Local source review and changes only. No database was connected to, no migration was executed, no production or staging system was accessed, and remote academic modules remain disabled.

## Executive decision

The three findings have been addressed as far as local source changes can safely go:

- Proxy resolution accepts only one explicitly configured supported header and returns `unknown` when trust is absent or invalid. **It is not resolved for deployment** until staging ingress overwrite behavior is verified.
- Rate-limit cleanup preserves active locks and is bounded to 500 stale rows per consume-RPC call. This reduces retained stale data but does not stop high-cardinality traffic from creating many rows during the 24-hour window.
- A normalized, global learner Student ID index and matching PIN lookup were added to the candidate migration. A read-only duplicate preflight query is provided. Neither change is active in a database until the migration is approved and applied.

The approved academic policies were audited across the UI, service layer, SQL, report-card rendering, publication snapshots and tests. Significant implementation gaps remain. **Phase 2B is NOT READY.**

## 1. Trusted-proxy resolution

### Current source behavior

`extractClientIp()` in `supabase/functions/_shared/supabaseAdmin.ts`:

- Reads `GMA_TRUSTED_PROXY_IP_HEADER` only from the Edge Function's `Deno.env`.
- Accepts exactly one of `cf-connecting-ip`, `x-real-ip`, or `x-forwarded-for`; an unset, unsupported, or comma-separated setting returns `unknown`.
- Reads only the configured header. Other caller-supplied IP headers cannot take precedence over it.
- For `x-forwarded-for`, uses the rightmost non-empty hop and validates its syntax. This is trustworthy only if the hosting ingress guarantees that hop is its canonical client IP and strips/overwrites caller-provided values.
- Returns `unknown` when the selected header is missing or invalid.

With the setting absent, caller-supplied proxy headers are ignored. With it present, the function cannot distinguish a header written by trusted ingress from the same header supplied by a caller. The application cannot establish the network trust chain from a `Request` object alone. **No claim of proxy security is made without staging ingress evidence.**

### Required hosting configuration

1. In the isolated Supabase project's Edge Function secrets/configuration, set `GMA_TRUSTED_PROXY_IP_HEADER` to **one** supported header only after verifying that the deployed ingress overwrites/removes any caller-supplied copy before invoking the function.
2. Do not set this as a `VITE_` browser variable or rely on `.env.example`. The example intentionally has no suggested header value.
3. If using `x-forwarded-for`, verify how the ingress constructs the list and that the rightmost value selected by the function is ingress-controlled. If this cannot be proven, leave the setting unset.
4. Limit Supabase project/Edge secret administration to authorized deployment administrators and verify the actual project RBAC; repository source cannot prove who has that access.
5. After staging is authorized, test direct requests with forged, duplicate and multi-hop headers against the IP observed by the hosting layer.

Example command template only; **not executed**:

```powershell
supabase secrets set GMA_TRUSTED_PROXY_IP_HEADER="<verified-header>" --project-ref <STAGING_PROJECT_REF>
```

## 2. Rate-limit storage and abuse controls

### Cleanup review

The candidate `consume_rate_limit` function now:

- Uses the indexed `updated_at` field to find rows older than 24 hours.
- Excludes any row whose `locked_until` is still in the future; active locks therefore cannot be deleted by cleanup.
- Deletes at most 500 stale rows per call, ordered oldest first, using `FOR UPDATE SKIP LOCKED` to avoid waiting on records another cleanup call has locked.
- Runs cleanup opportunistically when the RPC is called. It is not a scheduled job; an idle database can retain stale rows until another consume call.

The focused test seeds more than 500 stale rows and an active lock, then verifies that only a bounded batch is pruned and the active lock remains. This is a mock/structural test, **not PostgreSQL execution**.

### Aggregate-abuse assessment and recommendation

The staff “IP” bucket includes the username; the parent “IP” bucket includes the Student ID. These are identity-plus-IP buckets, not aggregate per-IP buckets. With IP unknown, staff/parent attempts remain scoped by username/student, so unrelated accounts do not share one lockout bucket. The exception is first-admin bootstrap: five failures under `unknown` can lock that single bootstrap action for 30 minutes.

High-cardinality identifiers can still create many distinct database rows during the 24-hour window. The 500-row cleanup batch limits per-call cleanup work, not the number of rows attackers can create.

**Safe bounded strategy:** retain per-account/student limits; add a hosting-layer request limit keyed on the ingress-observed source IP (not a caller header), with a separate endpoint-wide capacity control that does not convert an untrusted `unknown` IP into a shared account lockout. Add a scheduled, bounded stale-row purge only after confirming a supported Supabase scheduler and its permissions. Monitor row counts and cleanup backlog. Do not rely on the database identity buckets as the aggregate abuse control.

## 3. Global Student ID uniqueness

The candidate migration adds a unique index on `upper(btrim(student_id))`. `verify_learner_pin` now compares using the same normalized expression before its `LIMIT 1` lookup. This aligns database uniqueness with parent-login matching and prevents cross-school duplicate IDs from making that lookup ambiguous **after the migration is applied**.

Before any authorized staging application, run the read-only preflight query below. Any returned ID requires an authorized data-owner decision. **Do not automatically merge or delete learners.** The query is also saved at `supabase/verification/preflight_duplicate_student_ids.sql`.

```sql
SELECT
  upper(btrim(student_id)) AS normalized_student_id,
  count(*) AS learner_count,
  array_agg(DISTINCT school_id ORDER BY school_id) AS school_ids
FROM public.learners
GROUP BY upper(btrim(student_id))
HAVING count(*) > 1
ORDER BY normalized_student_id;
```

Expected result before applying the unique index: **zero rows**. No database was queried, so the existing-data result is unknown.

## 4. Approved academic policy compliance audit

| Approved rule | Frontend | Backend/service | SQL and publication snapshot | Report card | Tests and status |
|---|---|---|---|---|---|
| CA weighting: 30% | Defaults to 30%; `AssessmentConfigPage` permits other CA/exam splits as long as they sum to 100. | Local calculation uses the active config; default config is 30/70. | Table defaults, resolver fallback and first-admin bootstrap use 40/60. Mark and correction functions use whichever config they resolve; publication freezes that config in the snapshot. | Displays the service's current assessment config, not necessarily the frozen snapshot config. | Tests do not verify deployed/default SQL alignment. **Gap: SQL/bootstrap mismatch and editable policy.** |
| Examination weighting: 70% | Defaults to 70%; can be changed through the same editable split. | Uses the active configuration. | SQL defaults/fallback/bootstrap use 60%; snapshot freezes the active values. | Displays the service's current config. | Same gap as CA weighting. |
| CA maximum: 100 | Grid clamps entered values to 0–100; save sends maximum 100. | Shared helper rejects values above the supplied maximum; default is 100. | SQL permits configured maxima up to 1000, though default is 100; mark-entry and correction functions validate against configured maximum. | Shows raw marks and current config. | Tests include custom maxima, not a proof of universal SQL enforcement. **Partial.** |
| Examination maximum: 100 | Grid clamps to 0–100; save sends maximum 100. | Shared helper validates against supplied maximum; default is 100. | SQL permits configured maxima up to 1000, though default is 100. | Shows raw marks and current config. | Same gap as CA maximum. |
| Missing marks are `NULL`/Unassessed | Grid represents blanks as `null`; incomplete rows block submission. | `calculateFinalMark()` returns `null` unless both components exist; local submit/publication gates check completeness. | Subject mark columns are nullable; save leaves incomplete final mark null. Submission and publication procedures reject missing/unapproved expected results. | Missing marks display as em dashes. Parent reads only published snapshots. | Local and mocked gates are covered. **Source-compliant; live SQL unverified.** |
| Grades A* 85–100, A 75–84, B 65–74, C 50–64, D 40–49, U 0–39; pass mark 50% | Default scale and pass mark match; grading editor permits boundary edits without validating complete coverage, and Assessment Configuration permits changing the pass mark. | Local grade helper rounds to an integer, then resolves the active scale. | `gma_compute_grade` uses configured term/default rows when available and approved fixed fallback boundaries otherwise; table constraints permit incomplete/overlapping scales. Pass mark defaults to 50 but is configurable. Snapshot freezes the selected scale and assessment config. | Shows the stored grade, but reads current service grading config for the overall-average descriptor. | Focused tests cover a few points, not all approved boundaries. Mocked remote fixture uses a different scale. **Partial; policy values are editable and not fully validated.** |
| Competition ranking: 1, 1, 3 | Shared helper uses competition ranking for ties. Local report-card calculation ranks subjects, but its subject-rank mapping discards the tie flag. | Parent fallback filters subject marks to published results; non-parent fallback can include any non-null result status. | SQL `rank()` uses competition tie positions. However class rank orders by total marks, not the approved mean percentage. SQL publication JSON does not populate subject rank/class average fields. | Local report card can display a subject rank but not its tie label; remote snapshots map missing rank/average to null and render em dashes. | Generic local test verifies 1,1,3; no end-to-end SQL subject-rank tie test. **Partial.** |
| Overall class rank: mean percentage across complete published subject marks | Local class ranking sorts by total final marks; it calculates an average for display but does not rank by it. | Parent fallback filters to published marks; non-parent fallback may include any non-null result status. Neither ranks by mean. | Snapshot query calculates `avg_pct` for display, but `class_pos` ranks `total_marks`. Publication blocks incomplete expected work before snapshot generation. | Displays saved snapshot class position and average. | No test distinguishes mean-rank from sum-rank. **Blocker: ranking score is wrong in local and SQL publication; local non-parent fallback can include unpublished marks.** |
| Incomplete assessments block submission/publication | Submission controls disable for incomplete rows; local service also checks completeness. | Local workflow gates require complete marks and approval. | Submission and publication routines check expected learners/subjects for missing marks, status and correction state. | Parent results require a published snapshot; missing values render unassessed. | Local/mocked gate tests exist; PostgreSQL behavior is unverified. Absence/deferment/exemption workflows are not implemented as approved separate statuses. **Source-compliant for missing marks; live SQL unverified.** |

### Calculation and snapshot consistency notes

- Local and SQL weighted formulas normalize each component by its configured maximum and round the final mark to one decimal. The approved policy specifies one-decimal final marks followed by integer rounding for inclusive grade lookup. Local half-away-from-zero and SQL numeric rounding align for the non-negative mark domain; mocked `Math.round` also aligns for non-negative values.
- The mocked remote test uses an alternate grading fixture and does not prove that the remote implementation matches every approved boundary or all rounding edge cases.
- Publication snapshots freeze assessment configuration and grading scale, calculate/store the mean percentage, and use competition ranking—but currently rank by total marks. Subject-level rank and class-average keys are absent from SQL snapshot JSON, so remote report cards receive null for those fields.
- The academic policy gaps above have not been changed in this task. No assumptions or substitute grading rules were introduced.

## 5. Final validation

Bun was invoked from `%USERPROFILE%\.bun\bin\bun.exe` (version **1.4.5**).

| Check | Command | Result |
|---|---|---|
| TypeScript validation | `bun run lint` (`tsc --noEmit`) | **Exit 0** |
| Production build | `bun run build` | **Exit 0**. Warnings: Vite config uses `__dirname` under native config loading; minified JS chunk is 1,009.89 kB, above 500 kB threshold (234.06 kB gzip). |
| Security tests | `bun test tests/phase1_security_integrity.test.ts` | **16 passed, 0 failed, 190 assertions** |
| Calculation tests | `bun test tests/phase15_remediation.test.ts` | **4 passed, 0 failed, 8 assertions** |
| Mocked integration tests | `bun test tests/phase2_remote_integration.test.ts` | **4 passed, 0 failed, 146 assertions**. The expected fail-closed store-error test logs a rate-limit reservation failure. |

These are local TypeScript, build, unit/structural and mocked integration checks. No live Supabase, PostgreSQL, Edge ingress, RLS or migration behavior was tested.
An intermediate attempt to disable proxy resolution caused the bootstrap mock to receive HTTP 429 because all attempts shared the `unknown` bucket; that experiment was reverted. This confirms that disabling proxy resolution without a safe bootstrap rate-limit design is not an acceptable local fix.

## Files changed

- `supabase/functions/_shared/supabaseAdmin.ts` — exactly one configured proxy header; invalid/unset config falls back to `unknown`.
- `.env.example` — removed the implied default proxy header and documented the trust prerequisite.
- `supabase/migrations/202611230001_gma_production_core_v2.sql` — normalized global Student ID unique index; matching parent lookup; indexed, age-based, 500-row rate-limit cleanup excluding active locks.
- `supabase/verification/preflight_duplicate_student_ids.sql` — read-only duplicate-ID check.
- `tests/phase1_security_integrity.test.ts` — proxy selection/fallback, cleanup bound/active-lock, uniqueness and preflight checks.
- `PHASE_2A_FINAL_REMEDIATION_REPORT.md` — this report.

## Readiness summary

### Fixed locally

- Unconfigured, unsupported or multi-header proxy settings no longer select caller-provided alternatives; unknown-IP fallback is preserved.
- Stale rate-limit cleanup is indexed, excludes active locks and processes at most 500 rows per call; tests cover the cleanup contract.
- Candidate schema enforces globally unique normalized Student IDs; parent PIN lookup uses the same normalization.
- Read-only duplicate preflight query is available; no record is modified automatically.
- All requested local checks completed with the outcomes above.

### Still requires staging verification or remediation

- Verify the exact Supabase ingress header and prove it is overwritten; until then leave `GMA_TRUSTED_PROXY_IP_HEADER` unset. Verify project secret permissions and live spoofed-header behavior.
- Establish a hosting-layer aggregate request limit and a scheduled cleanup process; the database buckets alone do not control high-cardinality traffic.
- Run the duplicate-ID preflight on an authorized isolated staging database; resolve any results through the data owner before applying the candidate migration.
- Review and authorize the candidate migration, then verify the global index and cleanup behavior on disposable staging. This task did not execute it.
- Correct approved academic policy gaps: SQL/bootstrap 40/60 defaults, configurable maxima/weighting, editable grading-scale validation, mean-percentage class ranking, and publication snapshot subject ranks/class averages.
- Run live RLS, authentication, rate-limit, publication and parent-isolation tests. Keep remote modules disabled until those gates pass.

**Phase 2B readiness: NOT READY.** Local proxy parsing is strict, but hosting trust is unproven; SQL changes are unapplied, rate-limit aggregate protection needs hosting controls, and academic policy mismatches remain.

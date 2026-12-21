# Growing Minds Academy Results Portal
## Critical Security & Academic Integrity Remediation Report — Phase 1

**Date:** 23 November 2026  
**Scope:** Source-Code Remediation of Pre-Deployment Security & Database Audit Findings (Core Results Portal MVP)  
**Deployment Status:** Remediation Verified at Source/Unit Level — **SQL NOT Executed, Edge Functions NOT Deployed, `workflowsSwitchedToRemote: false`**  
**Intended First Admin Username:** `gma.century` (provisioned interactively via `bootstrap-first-admin` at deployment; zero credentials hardcoded)

---

## 1. Executive Summary of Remediation

All CRITICAL and HIGH findings identified in the Pre-Deployment Security & Database Audit have been remediated across the SQL migration (`V2.1`), companion rollback migration, Edge Functions, shared Edge security utilities, TypeScript contracts, `PortalService` boundary, and UI password/PIN rotation gates.

- **Database Workflow Lockdown:** Browser roles (`anon`, `authenticated`) have zero `INSERT`, `UPDATE`, or `DELETE` grants on `subject_results`, `class_result_submissions`, `correction_requests`, `terminal_comments`, `attendance_records`, `report_card_snapshots`, and `audit_logs`. All mutations route strictly through non-forgeable `SECURITY DEFINER` RPCs (`gma_*`).
- **Curriculum & Snapshot Integrity:** Added `public.class_subjects`, `public.learner_subject_enrollments`, and immutable `public.report_card_snapshots` (`trg_report_card_snapshots_immutable`) so publication validates 100% mark completeness across all expected curriculum subjects, computes class ranks accurately, and freezes official parent report cards.
- **Edge Function & Parent Session Security:** Implemented SHA-256 constant-time secret comparison, atomic SQL rate limiting (`gma_private.consume_rate_limit`), dedicated HMAC-SHA256 signed `parentToken` (stored strictly in browser memory), self-service `staff-change-password`, persistent `staff_class_assignments` / `staff_subject_assignments` management, and session revocation on deactivation or password reset.
- **No Premature Deployment Claims:** No SQL has been executed against Supabase, no Edge Functions have been deployed, `workflowsSwitchedToRemote` remains `false`, and no live administrator account has been provisioned.

---

## 2. Audit Finding -> Remediation -> Verification Mapping

### A. Database Security, RLS & Schema Hardening (`202611230001_gma_production_core_v2.sql`)

| Audit Finding | Severity | Source Fix Implemented | Verification & Protection Provided |
|---|---|---|---|
| `pgcrypto` schema assumption (`crypt`/`gen_salt` search_path break) | HIGH | Added `CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;`, updated `set_learner_pin` / `verify_learner_pin` to `SET search_path = pg_catalog, public, gma_private, extensions` and `extensions.crypt(...)`. | Verified via static SQL migration test (`14 pass`) and rollback `.down.sql`. Prevents runtime `function gen_salt does not exist` failures on Supabase. |
| Direct DML on workflow tables allowed bypassing RPCs & term publication bypass | CRITICAL | Revoked all table privileges from `PUBLIC, anon, authenticated`; re-granted `INSERT/UPDATE/DELETE` ONLY on structural admin config tables (`school_settings`, `school_sections`, `school_grades`, `academic_years`, `academic_terms`, `school_classes`, `subjects`, etc.); added `trg_academic_terms_publish_guard` & `trg_subject_results_workflow_guard`. | Verified via static grant-block assertions confirming zero workflow tables receive browser DML grants. Teachers cannot approve/publish; Headteachers cannot publish; `academic_terms.results_published` cannot be flipped directly. |
| Cross-school ID references across foreign keys | HIGH | Added `UNIQUE (school_id, id)` on root entity tables (`academic_years`, `academic_terms`, `staff_profiles`, `school_classes`, `subjects`, `learners`, `subject_results`, `class_result_submissions`) and composite `FOREIGN KEY (school_id, ...)` constraints across child tables. | Prevents cross-tenant record linking even if UUIDs from another school are supplied. |
| Broad `staff_profiles` and `learners` PII visibility to Teachers | HIGH | Scoped `p_staff_profiles_select` to self (`id = gma_actor_staff_id()`) or active `admin`/`headteacher`; scoped `p_learners_select`, `p_enrollments_select`, and `p_learner_subject_enrollments_select` for Teachers to `gma_is_assigned_to_class(...)`. | Least-privilege PII isolation enforced at PostgreSQL RLS layer. |
| Concurrent last-admin deactivation/demotion race | HIGH | Added transaction-scoped `pg_advisory_xact_lock(hashtext('staff_admin_guard:' \|\| ...))` inside `gma_guard_staff_profile_mutations()`. | Guarantees serializable invariant: at least one active `admin` always remains in a school. |
| Missing FK/query indexes & missing rollback script | MEDIUM/HIGH | Added missing indexes on `class_subjects`, `learner_subject_enrollments`, `subject_results`, `report_card_snapshots`, `correction_requests`; created companion `202611230001_gma_production_core_v2.down.sql`. | Verified `.down.sql` reverse-order drops in automated suite. |

---

### B. Academic Workflow Integrity & Official Report Card Snapshots

| Audit Finding | Severity | Source Fix Implemented | Verification & Protection Provided |
|---|---|---|---|
| Missing expected-subject enrollment & incomplete submission/publication gates | CRITICAL | Added `public.class_subjects` and `public.learner_subject_enrollments`. `gma_submit_class_results` verifies curriculum expectations and blocks submission if any expected learner lacks CA or Exam marks; `gma_publish_term_results` verifies expected subjects exist, zero unapproved submissions, zero pending corrections, and 100% completeness. | Verified via `PortalService` workflow tests & SQL RPC contract checks. Prevents partial/empty subjects from inflating averages or publishing unfinished terms. |
| Authorized corrections did not reset batch status for reapproval | CRITICAL | `gma_authorize_correction` (and `PortalService.authorizeCorrection`) recomputes weighted `final_mark` & `grade` server-side AND resets both `subject_results.status` and `class_result_submissions.status` to `'submitted'` (clearing `approved_at`/`approved_by`). | Tested in `phase1_security_integrity.test.ts` (Group 6): admin publication is blocked after correction authorization until Headteacher explicitly reapproves. |
| Live-computed report cards mutate retroactively when grades/weights/promotions change | CRITICAL | Added `public.report_card_snapshots` with `trg_report_card_snapshots_immutable` (`BEFORE UPDATE OR DELETE`). `gma_publish_term_results` snapshots frozen learner identity, class, year/term, assessment weights, grading scale, ranked subject results, attendance, teacher/headteacher comments, and publication version. | Verified snapshot schema, immutability trigger, and versioned amendment (`superseded` + `amendment_reason`) support. |
| Anyone in school could forge Headteacher comments or mark remarks out of bounds | HIGH | Split into `gma_save_class_teacher_comment` (admin or `gma_is_class_teacher`) and `gma_save_headteacher_comment` (active `headteacher` ONLY); added server-side max CA/Exam mark validation in `gma_save_subject_marks` and `PortalService.saveSubjectMarks`. | Prevents role impersonation in terminal comments and invalid mark percentages. |
| Hardcoded audit roles in `PortalService` | HIGH | Replaced hardcoded `'headteacher'`, `'admin'`, `'teacher'` literals in `PortalService` audit calls with `actor.role`, and added local role checks on `approveSubmission`, `rejectSubmission`, `publishTermResults`, `authorizeCorrection`, `rejectCorrection`. | Verified in automated `PortalService` tests that `auditLogs` record true actor role. |

---

### C. Edge Functions, Auth Security & Parent Portal Isolation

| Audit Finding | Severity | Source Fix Implemented | Verification & Protection Provided |
|---|---|---|---|
| Unauthenticated `parent-pin-auth` `change_pin` endpoint (IDOR) | CRITICAL | Added dedicated HMAC-SHA256 `parentToken` signed with `GMA_PARENT_SESSION_SECRET` (`signParentSessionToken` / `verifyParentSessionToken`). `change_pin` and `get_published_report` require valid `x-gma-parent-token` matching `learnerId`; `PortalService` stores `parentToken` strictly in RAM (never `localStorage`). | Tested in Group 2 & Group 5: unauthenticated `change_pin` returns `401`, cross-learner token returns `403`, tampered token returns `401`, valid rotation clears `mustChangePin`. |
| Parent portal lacked server-side published report read endpoint | CRITICAL | Added `action: 'get_published_report'` in `parent-pin-auth` reading exclusively `public.report_card_snapshots` (`is_current = true AND status = 'published'`) + `fetchPublishedReportSnapshotRemote` in `PortalService`. | Tested in Group 5: returns only current published snapshots for authenticated learner; superseded/other-learner rows excluded. |
| `verify_learner_pin` reason leakage & TOCTOU rate-limit race | HIGH | Normalized all `verify_pin` & `staff-login` auth failure errors (`'Invalid Student ID or PIN.'` / `'Invalid username or password.'`), added dual IP+ID and global ID rate buckets, and replaced read-then-upsert with atomic SQL `gma_private.consume_rate_limit`. | Tested in Group 3, 4, & 5: inactive/unknown/wrong credential responses return identical `401` bodies and lock atomically on 5th failure (`429`). |
| Timing length oracle & spoofable `x-forwarded-for` IP extraction | HIGH | Updated `timingSafeEqualStrings` to SHA-256 hash both inputs prior to constant-time XOR; updated `extractClientIp` to prefer `cf-connecting-ip` / `x-real-ip` and rightmost `x-forwarded-for` hop. | Tested in Group 2 with mismatched secret lengths and multi-hop proxy headers. |
| `admin-manage-staff` discarded `assignedClasses`, lacked null school guard, missed session revocation on password reset | CRITICAL | Added school null check (`if (schoolErr \|\| !school)`), `syncStaffAllocations` persisting into `staff_class_assignments` + `staff_subject_assignments` with school-ownership checks, `staffCode` updates, `409` last-admin error handling, `revoke_auth_user_sessions` on `reset_password`, and hydrated `assignedClasses` in `staff-login`. | Tested end-to-end in Group 4: cross-school class rejected (`400`), real assignments persisted & returned on `staff-login`, password reset revokes active sessions. |
| No staff self-service forced password rotation path (`mustChangePassword`) | HIGH | Created `supabase/functions/staff-change-password/index.ts`, added `PortalService.changeStaffPasswordRemote`, and wired mandatory forced-change UI gates in `RoleGuard.tsx`, `LandingPage.tsx`, and `ChangePinPage.tsx`. | Tested in Group 4 (`401` on wrong current password, `200` clears `must_change_password`, revokes older sessions, returns fresh session). |
| `bootstrap-first-admin` GET relied on single table & skipped school upsert error checks | HIGH | GET now verifies BOTH `system_bootstrap_state` and `staff_profiles` (`role = 'admin'`); `schools` `23505` concurrency handled safely; `school_settings` / `assessment_configs` upserts checked; rollback logs failures clearly. | Tested in Group 3 (`GET` check, `403`/`429` lockout, single `201` provision for `gma.century`, `409` replay, `23505` lock race rollback). |

---

## 3. Executed Test & Build Verification Evidence

| Check Command | Scope | Result |
|---|---|---|
| `bun test tests/phase1_security_integrity.test.ts` | Static V2.1 SQL/rollback checks, CORS/crypto/HMAC utils, all 5 Edge Function `handleRequest` paths, `PortalService` workflow & boundary gates | **PASS:** `14 pass, 0 fail, 175 expect() calls` |
| `npx tsc --ignoreConfig --noEmit --strict ... supabase/functions/**/*.ts` (with temporary `/tmp/deno_shim.d.ts`, deleted after check) | Strict TypeScript verification of `_shared/cors.ts`, `_shared/supabaseAdmin.ts`, `bootstrap-first-admin`, `staff-login`, `staff-change-password`, `admin-manage-staff`, `parent-pin-auth` | **PASS:** `0 errors` |
| `npm run lint` (`tsc --noEmit`) | Frontend React/TypeScript compilation (`tsconfig.json`) | **PASS** (after fixing `RoleGuard` prop & excluding `tests/`) |
| `npm run build` (`vite build`) | Production browser bundle verification | **PASS** (`workflowsSwitchedToRemote === false`) |
| `bun audit` | Dependency vulnerability scan (270 packages) | **PASS:** `0 vulnerabilities` |

---

## 4. Explicit List of Unresolved Issues & Remaining Production Blockers

The following items remain **intentionally incomplete / pending Phase 2 & Staging Deployment** and **block production launch** until executed:

1. **Live SQL Migration Execution:** `supabase/migrations/202611230001_gma_production_core_v2.sql` has **NOT** been executed against a live Supabase PostgreSQL instance yet; trigger behavior, `pgcrypto` execution, `pg_advisory_xact_lock`, and PostgreSQL `RLS` enforcement under real JWT claims require staging PostgreSQL integration testing.
2. **Live Edge Function Deployment & Secrets Configuration:** The 5 Edge Functions and server secrets (`GMA_BOOTSTRAP_SECRET`, `GMA_PARENT_SESSION_SECRET`, `GMA_ALLOWED_ORIGINS`, `SUPABASE_SERVICE_ROLE_KEY`) have **NOT** been deployed to Supabase.
3. **Phase 2 Remote Workflow Wiring (`workflowsSwitchedToRemote: false`):** Academic workflows (`saveSubjectMarks`, `submitClassResults`, `approveSubmission`, `authorizeCorrection`, `upsertAttendanceRecord`, `publishTermResults`, `generateReportCard`) remain on the `local` browser adapter (`workflowsSwitchedToRemote: false`). Phase 2 must wire these methods to call the V2.1 `gma_*` PostgreSQL RPCs and fetch `report_card_snapshots` when remote mode is enabled, and update `StaffManagementPage` offline UX rules if local-only fallback edits are disallowed when remote sync is required.
4. **Live `gma.century` Administrator Provisioning & E2E Staging Verification:** The First System Administrator (`gma.century`) has **NOT** been provisioned, and live end-to-end staging penetration/workflow tests (across real browser + Supabase Auth + PostgreSQL) remain to be run.
5. **Production Monitoring & Operational Backups:** Automated Daily Backups, PITR, and Edge Function log alerting must be verified in the live Supabase dashboard prior to go-live.

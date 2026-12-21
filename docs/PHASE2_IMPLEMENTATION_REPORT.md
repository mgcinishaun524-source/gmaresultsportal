# Growing Minds Academy Results Portal — Phase 2 Supabase Remote Workflow Integration Report

**Date:** 23 November 2026  
**Phase:** Phase 2 — Supabase Remote Workflow Integration  
**Migration Baseline:** `supabase/migrations/202611230001_gma_production_core_v2.sql` (V2.1)  
**Readiness State:** `workflowsSwitchedToRemote === false`, `DEFAULT_REMOTE_MODULE_FLAGS` all `false` (deployment NOT authorised)

---

## 1. Executive Summary
Phase 2 transitions the Growing Minds Academy Results Portal from browser-only workflow persistence toward full V2.1 Supabase integration at the source-code level while preserving all existing UI styling, routes, academic calculations, `"Not recorded"` attendance fallback, and offline capabilities.

Because database migrations and Edge Function deployments are explicitly prohibited during this phase, default runtime flags (`workflowsSwitchedToRemote` and every flag in `DEFAULT_REMOTE_MODULE_FLAGS`) remain `false`. Controlled per-module activation (`setRemoteModuleFlags`) enables selective verification and end-to-end automated testing against V2.1 RPCs, RLS rules, Edge Functions, and IndexedDB offline synchronization.

---

## 2. Implemented Deliverables & Architecture Changes

### 2.1 Type System & Data Boundary (`src/types/index.ts`, `src/services/api/portalDataBoundary.ts`)
- Added V2.1 domain models: `SchoolSectionEntity`, `SchoolGrade`, `LearnerEnrollmentHistory`, `ClassSubjectMapping`, `LearnerSubjectEnrollment`, `ReportCardSnapshot`, `PublicationPreview`, `RemoteModuleFlags`, `PortalErrorCode`, and `PortalOperationResult<T>`.
- Extended `OfflineSyncItem` with `idempotencyKey`, `baseTimestamp`, `conflictDetails`, and `retries`.
- Updated `ReportCardSubjectItem` (`subjectRank`, `totalInClass`, `classAverage`) to allow `null` safely for V2.1 snapshots.
- Expanded `PortalDataBoundary` with async workflow contracts (`*Async`), curriculum/snapshot methods, and `normalizeSupabaseError()` mapping Supabase PostgreSQL, RLS, conflict, rate-limit, auth, and `SESSION_EXPIRED` errors cleanly.

### 2.2 Supabase Repository Layer (`src/services/api/supabaseRepository.ts`)
- Implemented `SupabasePortalRepository` with:
  - `hydrateSchoolWorkspace(actorRole)` fetching 23 school-scoped tables cleanly (gracefully restricting `audit_logs` to `admin`/`headteacher`).
  - Institutional structure & academic setup operations (`updateSchoolSettings`, `ensureSchoolSection`, `ensureSchoolGrade`, `addAcademicYear`, `setCurrentAcademicYear`, `addAcademicTerm`, `updateAcademicTerm`, `addClass`, `updateClass`, `assignClassTeacher`, `addSubject`, `setClassSubjects`, `updateAssessmentConfig`, `updateGradingScale`).
  - Learner registry & enrolment lifecycle (`addLearner`, `updateLearner`, `promoteLearner`, `setLearnerSubjectEnrollments`).
  - All 10 V2.1 `SECURITY DEFINER` RPC wrappers:
    - `gma_actor_school_id`
    - `gma_write_audit_log`
    - `gma_save_subject_marks`
    - `gma_submit_class_results`
    - `gma_review_submission`
    - `gma_request_correction`
    - `gma_authorize_correction`
    - `gma_save_class_teacher_comment`
    - `gma_save_headteacher_comment`
    - `gma_upsert_attendance`
    - `gma_publish_term_results`
  - Server timestamp probes (`fetchLatestMarkUpdatedAt`, `fetchAttendanceUpdatedAt`, `fetchTerminalCommentUpdatedAt`) for conflict reconciliation.
  - Typed snapshot mapper (`mapSnapshotRowToReportCardSnapshot` and `snapshotToLearnerReportCard`).

### 2.3 Hybrid Online/Offline `PortalService` (`src/services/api/portalService.ts`)
- Wired `hydrateFromRemote()` after staff login and remote mutations when remote modules are active, keeping session `assignedClassIds`, `assignedSubjectIds`, and `mustChangePassword` synchronized with PostgreSQL.
- Implemented async remote-capable operations across Admin Config, Learners/Promotions, Curriculum Matrices, Marks/Submissions, Headteacher Approvals/Corrections, Class Teacher & Headteacher Comments, Attendance Upserts, and Term Publication/Snapshots.
- Preserved synchronous local fallbacks when remote module flags are `false`.
- Enforced `getPublicationPreview(termId)` completeness gating (requiring configured active `class_subjects`, zero unapproved batches, and zero pending corrections).
- Implemented `getPublishedReportCardAsync(learnerId, termId)` supporting:
  1. Authenticated remote snapshot retrieval via `parent-pin-auth` (`get_published_report`) with immediate IndexedDB caching (`source: 'remote_snapshot'`).
  2. Strict propagation of `SESSION_EXPIRED` when HMAC `parentToken` expires or fails verification.
  3. Offline cached fallback from IndexedDB `published_snapshots` (`source: 'offline_cache'`).

### 2.4 Offline Storage & Conflict Reconciliation (`src/services/db/indexedDB.ts` v2 & UI)
- Upgraded IndexedDB to `DB_VERSION = 2` with `published_snapshots` object store (caching **only** `status === 'published' && isCurrent` snapshots).
- Added sync-queue coalescing on logical keys (`mark_save`, `attendance_save`, `comment_save`, `submission`), retry cap (`retries >= 5`), and server-timestamp conflict detection (`remoteUpdatedAt > baseTimestamp`).
- Implemented `resolveSyncConflict(itemId, 'keep_local' | 'discard_local')` across `MarksEntryPage.tsx`, `TermAttendancePage.tsx`, and `ClassTeacherCommentsPage.tsx`.

### 2.5 Role Workspaces & Parent UI Integration
- **Admin:** Async persistence, loading/disabled guards, and remote error feedback in `AcademicConfigPage.tsx`, `ClassesSubjectsPage.tsx` (including Class-Subject Curriculum Matrix management), `LearnersPage.tsx` (promotion/transfer & per-learner subject enrolments), `StaffManagementPage.tsx`, and `PublicationManagerPage.tsx` (readiness checklist, amendment reason modal, and `superseded` snapshot tracking).
- **Teacher:** `MarksEntryPage.tsx`, `TermAttendancePage.tsx`, and `ClassTeacherCommentsPage.tsx` support online RPC execution, offline queuing, coalesced saves, and interactive `Keep Local` / `Discard Local` conflict resolution.
- **Headteacher:** `ApprovalQueuePage.tsx`, `CorrectionAuthorisationsPage.tsx`, and `HeadteacherCommentsPage.tsx` invoke async V2.1 review/correction/endorsement RPCs with reapproval state reflection and in-flight button disabling.
- **Parent & Report Card (`OfficialReportCard.tsx`, `ReportCardView.tsx`, `ParentDashboard.tsx`, `SubjectPerformance.tsx`, `ResultsHistory.tsx`):** Transitioned cleanly to async `getPublishedReportCardAsync`, added explicit loading spinners, `SESSION_EXPIRED` re-auth prompts, offline snapshot badges, and null-safe rendering (`'—'` instead of `'null%'`) alongside the preserved `"Not recorded"` attendance fallback.

---

## 3. Observed V2.1 Schema / RPC Characteristics & Safe Accommodations

1. **`academic_terms` omits `scheduled_publish_at` in V2.1:**
   - **Accommodation:** `PublicationManagerPage.tsx` performs immediate V2.1 release and retraction cleanly while noting timed future scheduling as a deferred V2.2 enhancement.
2. **`gma_request_correction` leaves `subject_results.status` unchanged until authorisation:**
   - **Accommodation:** Pending rows in `correction_requests` explicitly block `getPublicationPreview` and `gma_publish_term_results`. Once authorised by a Headteacher via `gma_authorize_correction`, weighted marks/grades recompute server-side and both `subject_results.status` and `class_result_submissions.status` reset to `'submitted'` for mandatory reapproval before re-publication.
3. **`gma_publish_term_results` snapshot leaves per-subject `subjectRank`, `totalInClass`, and `classAverage` `null`:**
   - **Accommodation:** `ReportCardSubjectItem` types these fields as `number | null`, and all report card & parent analytics views (`OfficialReportCard.tsx`, `ParentDashboard.tsx`, `SubjectPerformance.tsx`) render `'—'` cleanly rather than `'null%'` or `'null/...'`.

---

## 4. Verification Summary

### 4.1 Automated Test Suites (`bun test`)
Executed `bun test tests/phase1_security_integrity.test.ts tests/phase2_remote_integration.test.ts`:
- **`tests/phase1_security_integrity.test.ts` (14 / 14 passing):** Verifies V2.1 SQL schema, RLS/FORCE RLS, DML revocations, Edge Function security utilities, bootstrap concurrency/rollback, staff governance & session revocation, parent HMAC token isolation, and local gates.
- **`tests/phase2_remote_integration.test.ts` (3 / 3 suites passing, 306 total expect() assertions across both files):**
  1. Verifies `workflowsSwitchedToRemote === false` and all `DEFAULT_REMOTE_MODULE_FLAGS` remain `false`.
  2. Executes full End-to-End School Lifecycle against an in-memory V2.1 PostgreSQL/RLS/Edge simulator:
     - First Admin bootstrap (`gma.century`), school config, academic year/term, classes, subjects, curriculum matrix (`MATH-01` compulsory, `ICT-02` optional), assessment weights, grading scale, staff provisioning, learner registration, optional enrolment/exemption, promotion/transfer history, and parent PIN issuance.
     - Teacher login, mandatory password change, online marks entry, offline marks save & coalescing, timestamp conflict detection & `keep_local` resolution, submission validation, class teacher comments, and attendance creation + correction audit.
     - Headteacher submission approvals, executive comments, and audit inspection.
     - Admin publication readiness check, v1 snapshot generation, post-publication correction request blocking re-publish until Headteacher authorisation & mandatory reapproval, v2 snapshot supersession (`amendmentReason`), retraction, and re-publication.
     - Parent login, mandatory PIN rotation, online `remote_snapshot` fetch (verifying null-safe `classAverage`), and offline `offline_cache` revisit without storing PINs or HMAC tokens.
  3. Enforces negative security boundaries:
     - Unassigned teacher marks/attendance rejection (`FORBIDDEN`).
     - Browser direct `INSERT` into workflow tables (`permission denied`).
     - Headteacher blocked from calling `gma_publish_term_results` (`FORBIDDEN`) or toggling `academic_terms.results_published` directly (`trg_academic_terms_publish_guard`).
     - Parent cross-learner access rejection (`FORBIDDEN`) and rotated/expired parent token detection (`SESSION_EXPIRED`).

### 4.2 Build & Lint Verification
- Verified with `compile_applet` (Vite/TypeScript production bundle) and `lint_applet` (`tsc` / lint checks).

---

## 5. Security Invariants & Pre-Deployment Blockers

- **Security Invariants Confirmed:**
  - Zero plaintext parent PINs, HMAC `parentToken` values, staff passwords, or `service_role` secrets exist in browser `localStorage`, IndexedDB, or `VITE_*` variables.
  - `workflowsSwitchedToRemote` remains strictly `false` in source control.
  - No AI features or demo fixtures were introduced.
- **Explicit Pre-Deployment Blockers:**
  1. Provision staging and production Supabase projects and set all Edge Function secrets (`GMA_BOOTSTRAP_SECRET`, `GMA_PARENT_SESSION_SECRET`, `GMA_ALLOWED_ORIGINS`, `SUPABASE_SERVICE_ROLE_KEY`).
  2. Execute `supabase/migrations/202611230001_gma_production_core_v2.sql` in staging and verify RLS/RPC tests on live PostgreSQL.
  3. Deploy all 5 Edge Functions (`bootstrap-first-admin`, `staff-login`, `staff-change-password`, `admin-manage-staff`, `parent-pin-auth`).
  4. Bootstrap `gma.century` and complete live staging smoke tests before authorizing production cutover of `workflowsSwitchedToRemote`.

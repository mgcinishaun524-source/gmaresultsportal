# Growing Minds Academy Results Portal — Production Transition Architecture

**Status:** Phase 2 Supabase Remote Workflow Integration Complete at Source-Code Level (SQL Migration **NOT** Executed; Edge Functions **NOT** Deployed; `workflowsSwitchedToRemote: false` and `DEFAULT_REMOTE_MODULE_FLAGS` all `false`)  
**Scope:** Core Results Portal + Term Attendance Module + First Administrator & Supabase Auth Transition + V2.1 Workflow Integrity Hardening + Phase 2 Online/Offline Remote Adapter  
**AI Intelligence Layer:** Explicitly excluded and disabled until independent governance sign-off.

---

## 1. Final Demo Data Elimination Summary
- **Frontend Auth & Dev Preview Cleanup:**
  - Removed `openDevWorkspacePreview` and `DEV ONLY` instant-login bypass buttons from `src/pages/public/LandingPage.tsx`.
  - Removed `isLocalDevPreview` from `UserSession` (`src/types/index.ts`) and from `RoleGuard.tsx`, `AdminLayout.tsx`, `TeacherLayout.tsx`, `HeadteacherLayout.tsx`, and `ParentLayout.tsx`.
  - Switched Staff Sign-In to institutional **username** authentication backed by Supabase Edge Function `staff-login`.
- **Versioned Browser Storage & IndexedDB Cleanup:**
  - Upgraded `STORAGE_CLEANUP_VERSION` in `src/services/db/storageCleanup.ts` to `'2026-11-23-prod-clean-v2'`.
  - Added `gma_attendance_records` filtering against demo/test learner and term identifiers while preserving genuine user-created records.
  - Strengthened `cleanDemoSession()` to purge any legacy `local-dev-*` or `isLocalDevPreview` session keys.
  - Upgraded `IDB_CLEANUP_VERSION` in `src/services/db/indexedDB.ts` to `'2026-11-23-prod-clean-v2'` (DB v2 with `published_snapshots` store) and extended offline record pruning to inspect `payload.learnerId`.
- **Preserved Artifacts:** Configuration defaults (`EMPTY_SCHOOL_SETTINGS`, `DEFAULT_ASSESSMENT_CONFIG`, `DEFAULT_GRADING_SCALE`), academic calculation utilities (`src/utils/academicCalculations.ts`), IndexedDB schema stores, and all existing workflows/GMA styling remain intact.

---

## 2. First System Administrator Provisioning Architecture
1. **Server-Side Gate:** `bootstrap-first-admin` (`GET` + `POST`) checks BOTH `gma_private.system_bootstrap_state` (`singleton_key = true`) AND `public.staff_profiles` (`role = 'admin'`).
2. **UI Visibility:** `LandingPage.tsx` displays the **One-Time System Administrator Setup** panel ONLY when `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are configured AND `GET bootstrap-first-admin` confirms `bootstrapped === false`. Any network/verification failure fails closed (`bootstrapped: true`).
3. **Authorization Secret:** `POST` requires HTTP header `x-gma-bootstrap-token` matching server secret `GMA_BOOTSTRAP_SECRET` via constant-time fixed-length SHA-256 comparison (`timingSafeEqualStrings`), protected by atomic IP rate limiting (`gma_private.consume_rate_limit`: `5` failed attempts -> `30m` lockout).
4. **Atomic Creation & Rollback:**
   - Ensures root `schools` (`GMA`, safely handling `23505` concurrency) + `school_settings` + `assessment_configs` (checking all upsert errors).
   - Generates an unexposed internal auth identifier (`staff.gma.<uuid>@<GMA_INTERNAL_AUTH_DOMAIN>`) for Supabase Auth `auth.users`.
   - Creates `public.staff_profiles` (`role = 'admin'`, `status = 'active'`) and `gma_private.staff_auth_identities` (`username <-> auth_user_id <-> internal_auth_email`).
   - Atomically inserts the singleton lock row into `gma_private.system_bootstrap_state` (`is_locked = true CHECK (is_locked = true)`).
   - If any step fails or races, previously created Auth/profile/identity rows are rolled back cleanly with logged errors if rollback fails.
   - Logs `FIRST_ADMIN_BOOTSTRAPPED` in `public.audit_logs`.
5. **No Public Registration:** Public signup UI and public `auth.signUp` calls do not exist anywhere in the codebase.

---

## 3. Staff Account Management & Password Rotation Plan
- **Client UI (`src/pages/admin/StaffManagementPage.tsx`) & Route Gate (`RoleGuard.tsx`):**
  - Requires valid `username` (`^[a-z0-9._-]{3,32}$`) for every staff account.
  - Captures temporary password (>=10 chars) on new account creation when Supabase is connected and clears password inputs immediately after submission.
  - Supports role assignment (`admin`, `headteacher`, `teacher`), activation/deactivation toggles, class/subject allocations, and **Reset Password** modal.
  - Enforces `mustChangePassword` in `RoleGuard.tsx`, blocking protected workspaces until the staff member completes rotation via `staff-change-password`.
- **Server Enforcement (`admin-manage-staff` & `staff-change-password`):**
  - Validates caller bearer JWT via `supabaseAnon.auth.getUser(token)` and verifies `staff_profiles.status = 'active'` (and `role = 'admin'` for governance).
  - Validates `school` context non-null before accessing school metadata.
  - Persists `assignedClasses` atomically into `public.staff_class_assignments` and `public.staff_subject_assignments` after verifying all class/subject IDs belong to `actor.school_id`.
  - Rejects demotion or deactivation of the last active System Administrator using an advisory lock (`pg_advisory_xact_lock`) inside `gma_guard_staff_profile_mutations()` and returns `409 Conflict`.
  - Deactivating an account, changing its role, or resetting its password invokes `gma_private.revoke_auth_user_sessions(auth_user_id)` and applies Auth ban when inactive.
  - `staff-change-password` re-verifies the user's current password via `signInWithPassword`, updates Auth password, clears `must_change_password = false`, revokes prior sessions, and returns refreshed tokens.

---

## 4. Authentication & Authorization Architecture
- **Staff Auth (`staff-login`):**
  - Browser sends `{ username, password }` over HTTPS to `staff-login`.
  - Server enforces dual atomic rate limits (`staff_login:${username}:${ip}` and `staff_login_user:${username}` via `gma_private.consume_rate_limit`), resolves `internal_auth_email`, checks `staff_profiles.status = 'active'`, signs in via Supabase Auth, hydrates `assignedClasses` from PostgreSQL, logs audit events, and returns uniform `401 Invalid username or password.` on all failure modes.
- **Database Identity & Workflow Enforcement (V2.1 Non-Forgeable):**
  - All RLS policies use `SECURITY DEFINER SET search_path = pg_catalog, public` helpers (`gma_actor_staff_id()`, `gma_actor_school_id()`, `gma_actor_role()`, `gma_is_active_admin()`, `gma_is_active_headteacher()`, `gma_is_class_teacher()`, `gma_is_assigned_subject_teacher()`, `gma_is_assigned_to_class()`).
  - Direct `INSERT`, `UPDATE`, `DELETE` on `subject_results`, `class_result_submissions`, `correction_requests`, `terminal_comments`, `attendance_records`, `report_card_snapshots`, and `audit_logs` are revoked from `authenticated` and `anon`.
  - All workflow mutations (`gma_save_subject_marks`, `gma_submit_class_results`, `gma_review_submission`, `gma_request_correction`, `gma_authorize_correction`, `gma_save_class_teacher_comment`, `gma_save_headteacher_comment`, `gma_upsert_attendance`, `gma_publish_term_results`) enforce caller role, class/subject assignment, completeness checks, and server-side grade calculation.
- **Parent Auth & Snapshot Isolation (`parent-pin-auth`):**
  - `verify_pin` uses dual atomic rate limiting + salted bcrypt (`extensions.crypt` with explicit `extensions` schema) inside `gma_private.verify_learner_pin`, returning uniform `401` errors and issuing a short-lived HMAC-SHA256 `parentToken` signed with server secret `GMA_PARENT_SESSION_SECRET` (held strictly in browser memory, never `localStorage`).
  - `change_pin` requires valid `x-gma-parent-token` matching the target learner, rejects identical PINs, rotates the salted PIN hash, and clears `mustChangePin`.
  - `get_published_report` requires valid `x-gma-parent-token` and reads exclusively from immutable `public.report_card_snapshots` (`is_current = true AND status = 'published'`).
  - `admin_reset_pin` validates active `admin` JWT, logs denied attempts (`403`), and issues CSPRNG 4-digit PINs (`must_change_pin = true`).

---

## 5. Phase 2 Remote Repository, Offline Sync & Snapshot Architecture
- **`SupabasePortalRepository` (`src/services/api/supabaseRepository.ts`):**
  - Implements school-scoped workspace hydration (`hydrateSchoolWorkspace`), institutional config & curriculum matrix mutations (`school_settings`, `school_sections`, `school_grades`, `academic_years`, `academic_terms`, `school_classes`, `subjects`, `class_subjects`), learner registry & enrolment lifecycle (`learners`, `learner_enrollments`, `learner_subject_enrollments`), and all 10 `gma_*` PostgreSQL workflow RPC wrappers.
  - Maps `public.report_card_snapshots` to typed `ReportCardSnapshot` and `LearnerReportCard` structures cleanly, safely preserving `null` values for per-subject `subjectRank`/`totalInClass`/`classAverage` until V2.2 aggregation.
- **Per-Module Feature Gating (`src/services/api/portalDataBoundary.ts`):**
  - `getPortalBackendReadiness().workflowsSwitchedToRemote` remains strictly `false`.
  - `DEFAULT_REMOTE_MODULE_FLAGS` keeps all 8 module switches (`schoolConfig`, `learners`, `staffHydration`, `marksAndSubmissions`, `approvalsAndCorrections`, `comments`, `attendance`, `publicationAndSnapshots`) disabled by default while allowing per-module verification in tests and staged cutover.
- **Offline Queue v2 & Conflict Resolution (`src/services/db/indexedDB.ts` & `PortalService`):**
  - Upgraded IndexedDB schema to `DB_VERSION = 2`, adding `published_snapshots` (caching **only** `status === 'published' && isCurrent` snapshots, never drafts, PINs, or tokens).
  - Queue items track `idempotencyKey`, `clientUpdatedAt`, `baseTimestamp`, `retries`, and `status` (`pending | syncing | synced | failed | conflict`).
  - Coalesces repeated offline saves for `mark_save`, `attendance_save`, `comment_save`, and `submission` by logical key.
  - Detects server timestamp divergence (`remoteUpdatedAt > baseTimestamp`) and resolves via `resolveSyncConflict(itemId, 'keep_local' | 'discard_local')` across `MarksEntryPage`, `TermAttendancePage`, and `ClassTeacherCommentsPage`.
- **Parent & Official Report Card Integration:**
  - `ReportCardView.tsx`, `ParentDashboard.tsx`, `SubjectPerformance.tsx`, and `ResultsHistory.tsx` use async `portalService.getPublishedReportCardAsync(learnerId, termId)`, displaying explicit loading, `SESSION_EXPIRED` re-authentication prompts, and offline snapshot cache banners.
  - `OfficialReportCard.tsx` preserves `"Not recorded"` attendance fallback and renders `'—'` for nullable per-subject ranks and class averages.

---

## 6. Core Database Schema & Attendance Integration (`202611230001_gma_production_core_v2.sql` V2.1)
- **Schemas:** `extensions` (`pgcrypto`), `public` (all 24 tables with `school_id`, composite `(school_id, id)` foreign keys, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`), and `gma_private` (revoked from `PUBLIC, anon, authenticated`).
- **Curriculum & Snapshot Tables Added in V2.1:** `class_subjects`, `learner_subject_enrollments`, and immutable `report_card_snapshots` (`trg_report_card_snapshots_immutable`).
- **Companion Rollback:** `supabase/migrations/202611230001_gma_production_core_v2.down.sql`.
- **Attendance Module Table (`public.attendance_records`):**
  - Enforces `UNIQUE (learner_id, term_id)`, `days_present >= 0`, `days_absent >= 0`, and stored generated `term_total_days = days_present + days_absent`.
  - Managed exclusively via `public.gma_upsert_attendance(...)` verifying learner's `current_class_id`, enforcing `correction_reason` on updates, and writing `ATTENDANCE_RECORDED` / `ATTENDANCE_CORRECTED` audit rows.
  - Preserves existing `"Not recorded"` report-card fallback when no row exists.

---

## 7. Environment Configuration & Secret Management
- **Browser (`VITE_*`):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Public anon/publishable key only.
- **Supabase Edge Function Secrets (`supabase secrets set`):**
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `GMA_BOOTSTRAP_SECRET` (>= 24 random characters)
  - `GMA_PARENT_SESSION_SECRET` (>= 24 random characters; never reused from `SUPABASE_SERVICE_ROLE_KEY`)
  - `GMA_ALLOWED_ORIGINS` (comma-separated exact HTTPS origins)
  - `GMA_INTERNAL_AUTH_DOMAIN` (e.g. `auth.gma.internal`)
  - `GMA_DEFAULT_SCHOOL_NAME` (`Growing Minds Academy`)
- **Environment Separation:** Maintain separate Supabase projects and secrets for `staging` vs `production`.

---

## 8. Automated & Staging Verification Status
- **Source-Code Automated Test Suites (Verified Passing):**
  - `tests/phase1_security_integrity.test.ts` (14 tests): SQL structure, RLS/FORCE RLS, Edge CORS/timing-safe/IP/HMAC checks, bootstrap lock & rollback, staff governance/session revocation, parent PIN lockout & snapshot isolation, local readiness & workflow gates.
  - `tests/phase2_remote_integration.test.ts` (3 suites, 180+ assertions): verifies `workflowsSwitchedToRemote === false`, executes full School E2E flow (`bootstrap -> admin setup -> teacher online/offline/conflict -> headteacher review/correction reapproval -> snapshot publish v1/v2/retraction -> parent login/PIN rotation/remote & offline snapshot`), and enforces negative security boundaries (cross-class rejection, direct DML failure, headteacher publish block, trigger bypass block, cross-learner block, expired parent HMAC token `SESSION_EXPIRED`).
- **Pre-Go-Live Staging Execution Required:** Execute the same verification matrix against live staging PostgreSQL + deployed Edge Functions before toggling `workflowsSwitchedToRemote` in production.

---

## 9. Remaining Production Blockers (Before Claiming Production Live)
1. Provision production & staging Supabase projects and configure Edge Function secrets (`GMA_BOOTSTRAP_SECRET`, `GMA_PARENT_SESSION_SECRET`, `GMA_ALLOWED_ORIGINS`, `SUPABASE_SERVICE_ROLE_KEY`).
2. Review and execute `supabase/migrations/202611230001_gma_production_core_v2.sql` in staging first, then production.
3. Deploy all 5 Edge Functions (`bootstrap-first-admin`, `staff-login`, `staff-change-password`, `admin-manage-staff`, `parent-pin-auth`).
4. Complete live staging E2E & security sign-off with remote module flags enabled in a staging build, before authorising production cutover of `workflowsSwitchedToRemote`.
5. Provision the First System Administrator (`gma.century`) via the live `bootstrap-first-admin` flow and verify live audit, snapshot, and parent portal smoke tests.

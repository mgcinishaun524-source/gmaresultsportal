# Growing Minds Academy Results Portal — 48-Hour Launch Readiness Audit Report

**Audit Date:** 24 November 2026  
**Target Window:** 48-Hour Controlled Launch Readiness  
**Scope:** Independent source-code verification, launch-blocker triage & minimal remediation, staging verification harness, cutover/rollback runbook, and Go/No-Go determination.

---

## 1. Executive Summary & Go/No-Go Verdicts

The GMA Results Portal codebase (V2.1 SQL schema, 5 Supabase Edge Functions, TypeScript repository/service layer, offline IndexedDB engine, and React UI) is **architecturally sound, clean of demo/mock data, and secure against browser-side secret leakage or direct workflow DML bypass**.

During this independent audit, **two verified source-code launch blockers** were discovered and fixed minimally without altering the approved design or breaking the Phase 2 remote-flag freeze (`workflowsSwitchedToRemote === false`):
1. **Fresh-device Parent Portal blank-state blocker** (`src/services/api/portalService.ts` + `src/pages/parent/{ParentDashboard,ReportCardView,SubjectPerformance,ResultsHistory}.tsx`): On a clean parent browser with empty `localStorage['gma_terms']`, all four parent display pages previously short-circuited before invoking `parent-pin-auth` (`get_published_report`) and `fetchPublishedReportSnapshotRemote()` discarded `publishedTerms` metadata. Fixed via `mergePublishedSnapshotMetadata()` + `hydrateParentPublishedArchive()`, verified by new automated tests.
2. **Fail-open rate-limit store error bug** (`supabase/functions/_shared/supabaseAdmin.ts:154`): `consumeRateLimit` returned `{ blocked: false }` on `gma_private.consume_rate_limit` RPC error despite its fail-closed comment. Fixed to return `{ blocked: true, attempts: maxAttempts, retryAfterMinutes: lockMinutes }`, verified by automated test.

### Explicit Go / No-Go Matrix

| Release Tier | Verdict | Rationale & Exact Conditions |
| :--- | :--- | :--- |
| **1. Internal Technical Demonstration** | **GO (Ready after Staging Deploy)** | Application compiles (`tsc --noEmit` + `vite build`), zero private secrets appear in `dist/`, and all 18 local + mocked-remote Phase 1/2 suites pass (320+ assertions). Can be demonstrated immediately in local/offline mode or against a provisioned Staging Supabase project following `docs/STAGING_DEPLOYMENT_RUNBOOK.md`. |
| **2. Controlled School Pilot** | **NO-GO TODAY** *(48-Hour Achievable)* | Blocked until: **(a)** Staging SQL migration + **`gma_private` PostgREST schema exposure** + 5 Edge Functions deploy cleanly; **(b)** `tests/staging_live_integration.test.ts` executes and passes `100%` against real Staging PostgreSQL/Auth/Edge runtime; and **(c)** a dedicated cutover build enables the 8 `RemoteModuleFlags` (currently intentionally frozen at `false` in `DEFAULT_REMOTE_MODULE_FLAGS`, so staff academic writes remain browser-local). |
| **3. Full Production Launch** | **NO-GO TODAY** | Blocked until Controlled School Pilot succeeds **and** unverified hosted operational controls are confirmed with evidence: production HTTPS domain + DNS routing, exact `GMA_ALLOWED_ORIGINS` lock, automated daily PostgreSQL backups + PITR tier verification, Auth/Postgres/Edge log monitoring & alerting, non-test `gma.century` provisioning & password custody, and production bundle secret scan. |

---

## 2. Independent Source-Code Audit Findings

### 2.1 Database Schema, RLS, Grants & RPC Parity (`supabase/migrations/202611230001_gma_production_core_v2.sql`)

| Layer | Audited Implementation | Verification Outcome |
| :--- | :--- | :--- |
| **Extensions & Private Schema** | `extensions.pgcrypto`, `gma_private` (`system_bootstrap_state`, `staff_auth_identities`, `learner_pin_credentials`, `auth_rate_limits`) | **PASS.** `REVOKE ALL ON SCHEMA gma_private FROM PUBLIC, anon, authenticated`; PIN RPCs include `extensions` on `search_path`. Companion `.down.sql` verified (83 lines, destructive Staging-only teardown). |
| **Public Tables (24/24)** | `schools`, `school_settings`, `school_sections`, `school_grades`, `academic_years`, `staff_profiles`, `academic_terms`, `school_classes`, `subjects`, `staff_class_assignments`, `staff_subject_assignments`, `learners`, `learner_enrollments`, `class_subjects`, `learner_subject_enrollments`, `assessment_configs`, `grading_scales`, `subject_results`, `class_result_submissions`, `correction_requests`, `terminal_comments`, `attendance_records`, `report_card_snapshots`, `audit_logs` | **PASS.** Every single `public` table has both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, zero `anon`/`PUBLIC` grants, and explicit `school_id`-scoped policies. |
| **Workflow Table DML Locks** | `subject_results`, `class_result_submissions`, `correction_requests`, `terminal_comments`, `attendance_records`, `report_card_snapshots`, `audit_logs` | **PASS.** Direct `INSERT`/`UPDATE`/`DELETE` revoked from `authenticated`; `audit_logs` and `report_card_snapshots` protected by immutability triggers (`gma_enforce_audit_immutability`, `gma_guard_snapshot_immutability`). `academic_terms` publish columns protected by `gma_guard_academic_term_publish`. |
| **Public Workflow RPCs (10)** | `gma_save_subject_marks`, `gma_submit_class_results`, `gma_review_submission`, `gma_request_correction`, `gma_authorize_correction`, `gma_save_class_teacher_comment`, `gma_save_headteacher_comment`, `gma_upsert_attendance`, `gma_publish_term_results`, `gma_actor_school_id` | **PASS (100% Parity).** Every RPC name, `p_*` parameter signature, and return contract matches `src/services/api/supabaseRepository.ts` verbatim. Advisory locks serialize concurrent submissions and term publications. |
| **Private RPCs (4)** | `gma_private.consume_rate_limit`, `gma_private.set_learner_pin`, `gma_private.verify_learner_pin`, `gma_private.revoke_auth_user_sessions` | **PASS.** Granted exclusively to `service_role`; signatures match `_shared/supabaseAdmin.ts`, `admin-manage-staff`, and `parent-pin-auth`. |

### 2.2 Edge Functions & Shared Security Utilities (`supabase/functions/*`)

- **CORS (`_shared/cors.ts`):** Exact allowlist matching against comma-separated `GMA_ALLOWED_ORIGINS`; omits `Access-Control-Allow-Origin` for unknown origins and includes `Vary: Origin`.
- **Timing-Safe Comparison (`_shared/supabaseAdmin.ts`):** Fixed-length SHA-256 digest comparison (`timingSafeEqualString`) prevents secret length timing leaks.
- **Bootstrap & Staff Provisioning (`bootstrap-first-admin`, `admin-manage-staff`, `staff-login`, `staff-change-password`):**
  - `bootstrap-first-admin`: verifies singleton lock + active admin rows, enforces `>= 12`-char admin password, rolls back auth/profile rows on `23505` race, permanently locks once provisioned.
  - `staff-login`: exchanges username -> internal auth email via `gma_private.staff_auth_identities`, authenticates password via GoTrue `anonClient.auth.signInWithPassword`, enforces active profile check, rejects disabled/suspended accounts, enforces rate limits.
  - `staff-change-password`: verifies active user JWT, re-verifies `currentPassword` before calling `auth.admin.updateUserById`, enforces role password lengths (`>= 12` admin, `>= 10` teacher/headteacher), clears `must_change_password`.
  - `admin-manage-staff`: enforces active admin caller, prevents privilege escalation / last-admin deactivation (backed by SQL trigger `gma_guard_staff_profile_mutations`), revokes Auth sessions on deactivation/password reset.
- **Parent Auth & Snapshot Isolation (`parent-pin-auth`):**
  - Verifies salted `crypt()` PIN hash via `gma_private.verify_learner_pin`, issues RAM-only HMAC-SHA256 `parentToken` (30-min `exp`, `x-gma-parent-token`), requires authenticated token + old PIN for `change_pin`, uses CSPRNG (`crypto.getRandomValues`) for admin PIN resets, and restricts `get_published_report` strictly to `status = 'published'` and `is_current = true` for `verifiedToken.claims.learnerId`.

### 2.3 Frontend Service, Routing & UI Audit

- **Authentication & Guards (`src/App.tsx`, `RoleGuard.tsx`, `LandingPage.tsx`, `src/layouts/*.tsx`):** Zero demo logins, zero hardcoded credentials, zero role-switcher widgets. `RoleGuard` enforces both role isolation and mandatory first-login password/PIN rotation (`/admin`, `/teacher`, `/headteacher` vs `/parent`).
- **Already-Active Supabase Integrations (Even While Academic Flags = `false`):**
  - `bootstrapFirstAdmin` & `getBootstrapStatus` (`bootstrap-first-admin`)
  - `loginStaff`, `changeStaffPasswordRemote`, `provisionStaffAccountRemote`, `resetStaffPasswordRemote`, `updateStaffAccountGovernanceRemote` (`staff-login`, `staff-change-password`, `admin-manage-staff`)
  - `loginParent`, `changePin`, `resetLearnerPinRemote`, `fetchPublishedReportSnapshotRemote`, `hydrateParentPublishedArchive` (`parent-pin-auth`)
- **Frozen Phase 2 Academic Modules (`DEFAULT_REMOTE_MODULE_FLAGS = false`, `workflowsSwitchedToRemote: false`):**
  - `schoolConfig`, `learners`, `staffHydration`, `marksAndSubmissions`, `approvalsAndCorrections`, `comments`, `attendance`, `publicationAndSnapshots` remain safely frozen at `false` pending Staging E2E verification and Staging/Pilot cutover approval.

---

## 3. Severity-Ranked Findings Register

| ID | Severity | Component | Finding Description | Status / Action |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-01** | **BLOCKER** *(Code)* | `portalService.ts` + `src/pages/parent/*.tsx` | On a clean parent browser (`localStorage['gma_terms'] === []`), all 4 parent pages exited early on empty `terms` before fetching remote published snapshots, and `fetchPublishedReportSnapshotRemote` discarded `publishedTerms`. | **FIXED & VERIFIED** in this audit (`mergePublishedSnapshotMetadata`, `hydrateParentPublishedArchive`, parent page mount hydration). |
| **AUD-02** | **BLOCKER** *(Security / Code)* | `supabase/functions/_shared/supabaseAdmin.ts:154` | `consumeRateLimit` returned `{ blocked: false }` on store RPC error instead of failing closed. | **FIXED & VERIFIED** (`blocked: true, attempts: maxAttempts, retryAfterMinutes: lockMinutes` + regression test). |
| **AUD-03** | **BLOCKER** *(Deployment Config)* | Hosted Supabase PostgREST | All 5 Edge Functions call `.schema('gma_private')`. Hosted Supabase PostgREST rejects unexposed schemas with `PGRST106` unless `gma_private` is added to API Exposed Schemas (safe because `gma_private` revokes `PUBLIC, anon, authenticated`). | **OPEN — Pre-Staging Deploy Gate.** Documented in `docs/STAGING_DEPLOYMENT_RUNBOOK.md` Section 2.1 & probed by `staging_live_integration.test.ts`. |
| **AUD-04** | **BLOCKER** *(Cutover Control)* | `src/services/api/portalDataBoundary.ts:50-77` | `DEFAULT_REMOTE_MODULE_FLAGS` and `workflowsSwitchedToRemote` are frozen at `false`. Staff academic saves/submissions/approvals/publications run locally until cutover flags are activated. | **OPEN (INTENTIONAL FREEZE).** Phased 8-stage cutover schedule defined in `docs/STAGING_DEPLOYMENT_RUNBOOK.md` Section 7. |
| **AUD-05** | **HIGH** *(Unverified Ops)* | Hosting / Supabase Infrastructure | Production HTTPS/TLS, custom DNS, exact Prod `GMA_ALLOWED_ORIGINS`, automated daily DB backups + PITR retention, Edge/Postgres log alerts, and `gma.century` bootstrap custody cannot be verified from source alone. | **UNVERIFIED — Hard Production Gate.** Listed as mandatory checklist items in Runbook Section 8. |
| **AUD-06** | **MEDIUM** | `202611230001_gma_production_core_v2.sql` (`gma_publish_term_results`) | Server-generated `subject_results_snapshot` leaves `subjectRank`, `totalInClass`, and `classAverage` omitted (`null`), and filters `sr.status = 'published'` without excluding later-dropped `learner_subject_enrollments`. UI renders `'—'` gracefully without errors. | Accepted for V2.1 launch; monitor or enhance in V2.2 SQL patch if subject rank/class average on PDF becomes mandatory. |
| **AUD-07** | **MEDIUM** | `src/services/api/portalService.ts` (`updateGradingScaleAsync`) | `SupabasePortalRepository.updateGradingScale` writes default school grading scale rows (`academic_term_id IS NULL`) rather than term-specific scales. | Acceptable if grading scale applies school-wide; avoid mid-year scale mutation after term publication (snapshots remain immutable regardless). |
| **AUD-08** | **MEDIUM** | Parent Session UX | RAM-only HMAC `parentToken` clears on full page reload (by security design). Parent sees `"Parent Verification Session Expired"` banner to re-enter Student ID + PIN, or offline cache serves previously viewed published cards. `loginParent` response omits `expiresAt` though JWT/HMAC `exp` is 30 min. | Documented UX expectation; no token persisted to browser storage. |
| **AUD-09** | **LOW** | `StaffManagementPage.tsx` vs `RoleGuard.tsx` | Admin UI allows issuing temporary staff passwords `>= 10` chars while `admin` self-rotation enforces `>= 12` chars; initial login forces immediate password rotation (`mustChangePassword: true`), mitigating impact. `gma_request_correction` also accepts `draft` rows harmlessly. | Non-blocking; optionally raise admin initial temp password input minimum to 12 in future cleanup. |
| **AUD-10** | **LOW** | `package.json` / Vite Bundle | `package.json` contains unused `@google/genai` and `express` packages (not imported in `src/`), and single Vite JS bundle is ~1.4 MB (`~315 kB` gzip). | Non-blocking; safe post-launch cleanup & route code-splitting. |

---

## 4. Production Safety Verification Evidence (Local Repository)

- **Zero Demo Data / Hardcoded Credentials:** Grep across `src/` and `supabase/` confirms zero `local-dev` preview shortcuts, zero hardcoded passwords/PINs, and zero `service_role` usage in `src/` (`SUPABASE_SERVICE_ROLE_KEY` exists solely inside `supabase/functions/_shared/supabaseAdmin.ts`).
- **Environment Variable Hygiene:** `.env.example` contains only placeholder strings; client exposes only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- **Production Build & Bundle Scan:** `npm run build` (`vite build`) and post-build grep across `dist/` verified zero occurrences of `service_role`, `SUPABASE_SERVICE_ROLE`, `GMA_BOOTSTRAP_SECRET`, or `GMA_PARENT_SESSION_SECRET`.
- **Typecheck & Automated Suite:**
  - `bun test` (`phase1_security_integrity.test.ts`, `phase2_remote_integration.test.ts`, plus opt-in `staging_live_integration.test.ts` clean skip when staging env unset).
  - `npm run build` + `npm run lint` (`tsc --noEmit`).

---

## 5. Two-Day (48-Hour) Launch Execution Schedule

| Window | Owner | Concrete Actions | Exit Criteria |
| :--- | :--- | :--- | :--- |
| **Day 1 — Morning (T-48h to T-42h)** | Infra / Lead Eng | Create dedicated **Staging** Supabase project; add **`gma_private`** to PostgREST Exposed Schemas; configure Auth (signups OFF, email confirm OFF); run `202611230001_gma_production_core_v2.sql` + Section 3.2 SQL verification queries. | 24/24 tables `relforcerowsecurity = true`; 0 `anon` grants; SQL verification archived. |
| **Day 1 — Midday (T-42h to T-36h)** | Lead Eng | Generate fresh Staging CSPRNG secrets; set `GMA_ALLOWED_ORIGINS`; deploy all 5 Edge Functions (`--no-verify-jwt`); verify `GET /bootstrap-first-admin -> { bootstrapped: false }`. | All 5 Edge Functions healthy; CORS preflight passes for staging origin & rejects untrusted origin. |
| **Day 1 — Afternoon (T-36h to T-28h)** | Lead Eng / QA | Run `tests/staging_live_integration.test.ts` (`STAGING_RUN_DESTRUCTIVE=true`) against Staging; verify `gma.century` bootstrap lock (`409` replay), Teacher marks + offline sync, Headteacher moderation, Admin publish snapshots, and fresh-device Parent login + PIN change. | **100% pass** across Phase 1, Phase 2, and live Staging integration tests. |
| **Day 2 — Morning (T-24h to T-16h)** | Lead Eng / School Admin | Execute phased cutover Stages 1–8 (`RemoteModuleFlags` enabled in staging/pilot branch build); run controlled 5-user pilot dry run (1 Admin, 1 Headteacher, 2 Teachers, 1 Parent on fresh mobile browser + offline toggle check). | Complete end-to-end school workflow verified in browser with real accounts; offline sync resolves zero conflicts. |
| **Day 2 — Afternoon (T-12h to T-4h)** | Ops / Security | Provision isolated **Production** Supabase project + custom HTTPS domain/DNS; enable daily backups + verify PITR; enable log monitoring/alerts; apply migration, expose `gma_private`, set Prod secrets (unique keys, strict Prod `GMA_ALLOWED_ORIGINS`), deploy 5 Edge Functions, bootstrap **`gma.century`** once, verify `{ bootstrapped: true }`. | Production Checklist (Runbook Section 8) 100% signed off; Prod frontend bundle grep clean. |
| **Day 2 — Launch Gate (T-4h to T-0h)** | Release Lead & Principal | Final Go/No-Go sign-off; launch Controlled School Pilot or Full Production with Rollback & Recovery owner on standby (`unpublishTermResultsAsync` / PITR / Edge rollback ready). | Production portal live under HTTPS with active monitoring. |

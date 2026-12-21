# Growing Minds Academy Results Portal — Staging Deployment Runbook, Cutover & Rollback Plan

**Document Status:** Launch Readiness Deliverable (Source-Verified)  
**Target Release:** Controlled School Launch  
**Important Rule:** Do **NOT** execute these steps against a live production project until Staging Verification (`tests/staging_live_integration.test.ts`) passes cleanly and all pre-launch operational gates are signed off.

---

## 1. Prerequisites & Tooling

- Supabase CLI (`supabase >= 1.200`) authenticated to a **dedicated Staging project** (`<STAGING_REF>`), completely isolated from any future Production project (`<PROD_REF>`).
- Node.js `>= 20` and Bun `>= 1.1` (or `npm`).
- High-entropy secret generator (`openssl rand -hex 32` or `crypto.randomBytes`).

---

## 2. Supabase Project Configuration (Staging & Production)

### 2.1 PostgREST Exposed Schemas (`gma_private` Requirement — CRITICAL BLOCKER)
All 5 Edge Functions invoke `.schema('gma_private').from(...)` or `.schema('gma_private').rpc(...)` using `service_role` via the Supabase PostgREST client (`@supabase/supabase-js`).

On hosted Supabase, PostgREST rejects `.schema('gma_private')` with **`PGRST106`** unless `gma_private` is explicitly added to PostgREST's exposed schema list:

1. Open **Supabase Dashboard → Project Settings → API → Data API Settings → Exposed schemas** (or set `schemas = ["public", "graphql_public", "gma_private"]` in `supabase/config.toml` if managing config via CLI).
2. Add **`gma_private`** alongside `public`.
3. **Security justification:** `supabase/migrations/202611230001_gma_production_core_v2.sql` executes:
   - `REVOKE ALL ON SCHEMA gma_private FROM PUBLIC, anon, authenticated;`
   - `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA gma_private FROM PUBLIC, anon, authenticated;`
   - `GRANT EXECUTE` and `GRANT ALL ON ALL TABLES IN SCHEMA gma_private` exclusively to `service_role`.
   Therefore browser keys (`anon` and `authenticated`) remain completely blocked from accessing `gma_private` over HTTP, while Edge Functions (`service_role`) can invoke `gma_private.consume_rate_limit`, `gma_private.set_learner_pin`, `gma_private.verify_learner_pin`, and `gma_private.revoke_auth_user_sessions`.

### 2.2 Supabase Auth Settings
1. Navigate to **Authentication → Providers → Email**:
   - **Enable Email Signup:** **OFF** (all staff accounts are created server-side via `bootstrap-first-admin` and `admin-manage-staff` using `auth.admin.createUser({ email_confirm: true })`).
   - **Confirm Email:** **OFF** (staff identities use synthetic internal addresses `@auth.gma.internal`).
   - **Minimum Password Length (Auth engine):** Set to **`10`** (application enforces `>= 12` for System Administrators and `>= 10` for Teachers/Headteachers).
2. Navigate to **Authentication → Rate Limits & Sessions**:
   - Keep default JWT expiration (e.g., `3600` seconds) and enable refresh token rotation.

---

## 3. Database Migration Execution & Verification

### 3.1 Execute Migration
Apply the single authoritative V2.1 migration:
```bash
supabase link --project-ref <STAGING_REF>
supabase db push --include-all
```
*(Or execute `supabase/migrations/202611230001_gma_production_core_v2.sql` cleanly in SQL Editor as `postgres` if deploying without CLI migration history.)*

Ensure:
- Extension `pgcrypto` exists in schema `extensions` (`CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;`).
- All 24 `public.*` tables and 4 `gma_private.*` tables exist cleanly.

### 3.2 Mandatory Post-Migration Security Verification SQL
Run this query immediately after migration and confirm every check matches expected values:

```sql
-- 1. Verify all 24 public tables have BOTH relrowsecurity AND relforcerowsecurity = true
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS force_rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;
-- Expect 24 rows, ALL (true, true). Zero false allowed.

-- 2. Verify zero privileges granted to anon on any public or gma_private table
SELECT table_schema, table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE grantee IN ('anon', 'PUBLIC')
  AND table_schema IN ('public', 'gma_private');
-- Expect 0 rows.

-- 3. Verify direct INSERT/UPDATE/DELETE is NOT granted to authenticated on workflow/audit/snapshot tables
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'authenticated'
  AND table_schema = 'public'
  AND table_name IN (
    'subject_results',
    'class_result_submissions',
    'correction_requests',
    'terminal_comments',
    'attendance_records',
    'report_card_snapshots',
    'audit_logs'
  )
ORDER BY table_name, privilege_type;
-- Expect ONLY 'SELECT' on these 7 tables.

-- 4. Verify column-restricted UPDATE on academic_terms (Wait: verify NO update on results_published)
-- Note: Trigger gma_guard_academic_term_publish also blocks non-RPC changes to publish fields.
```

---

## 4. Edge Functions Secrets & Deployment Order

### 4.1 Generate & Set Secrets
Generate independent CSPRNG secrets (`>= 32` characters each):
```bash
export BOOTSTRAP_SECRET="$(openssl rand -hex 32)"
export PARENT_HMAC_SECRET="$(openssl rand -hex 32)"

supabase secrets set \
  SUPABASE_URL="https://<STAGING_REF>.supabase.co" \
  SUPABASE_ANON_KEY="<STAGING_ANON_KEY>" \
  SUPABASE_SERVICE_ROLE_KEY="<STAGING_SERVICE_ROLE_KEY>" \
  GMA_BOOTSTRAP_SECRET="$BOOTSTRAP_SECRET" \
  GMA_PARENT_SESSION_SECRET="$PARENT_HMAC_SECRET" \
  GMA_ALLOWED_ORIGINS="https://<STAGING_PORTAL_DOMAIN>,http://localhost:3000" \
  GMA_INTERNAL_AUTH_DOMAIN="auth.gma.internal" \
  GMA_DEFAULT_SCHOOL_NAME="Growing Minds Academy"
```
**Rules:**
- Never reuse `GMA_BOOTSTRAP_SECRET` or `GMA_PARENT_SESSION_SECRET` between Staging and Production.
- `GMA_ALLOWED_ORIGINS` must contain exact comma-separated `https://` origins (no trailing slashes, no wildcard `*`).

### 4.2 Deploy All 5 Edge Functions
All 5 Edge Functions share `supabase/functions/_shared/cors.ts` and `supabase/functions/_shared/supabaseAdmin.ts` and validate authentication inside their handlers (`x-gma-bootstrap-token`, username/password exchange, Bearer `anonClient.auth.getUser`, or HMAC `x-gma-parent-token`). Deploy with `--no-verify-jwt` so browser CORS `OPTIONS` preflights and custom credential exchanges execute cleanly:

```bash
supabase functions deploy bootstrap-first-admin --no-verify-jwt
supabase functions deploy staff-login --no-verify-jwt
supabase functions deploy staff-change-password --no-verify-jwt
supabase functions deploy admin-manage-staff --no-verify-jwt
supabase functions deploy parent-pin-auth --no-verify-jwt
```

Verify deployment:
```bash
curl -sS -i "https://<STAGING_REF>.supabase.co/functions/v1/bootstrap-first-admin" \
  -H "apikey: <STAGING_ANON_KEY>" \
  -H "Origin: http://localhost:3000"
# Expected HTTP 200 with {"bootstrapped":false} (on fresh DB) and exact Access-Control-Allow-Origin.
```

---

## 5. First System Administrator (`gma.century`) Bootstrap Procedure

1. Confirm `GET /functions/v1/bootstrap-first-admin` returns `{ "bootstrapped": false }`.
2. Build or start the frontend pointed at Staging (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`).
3. Navigate to `/login` (which renders the **Initial System Administrator Setup** gate automatically when `bootstrapped === false`), or invoke `POST /functions/v1/bootstrap-first-admin` once with header `x-gma-bootstrap-token: <BOOTSTRAP_SECRET>`:
   - **Username:** `gma.century`
   - **Password:** strong institutional passphrase **`>= 12` characters** (stored in an institutional password manager, never in code/git).
   - **Full Name:** designated Academy System Administrator name.
4. Immediately verify permanent bootstrap lock:
   ```bash
   curl -sS "https://<STAGING_REF>.supabase.co/functions/v1/bootstrap-first-admin" \
     -H "apikey: <STAGING_ANON_KEY>"
   # Expected: {"bootstrapped":true}
   ```
   A replay `POST /functions/v1/bootstrap-first-admin` with the same secret MUST return **HTTP 409 Conflict** (`Initial System Administrator has already been provisioned and bootstrap is permanently locked.`).
5. Rotate or delete the temporary shell `BOOTSTRAP_SECRET` variable and test logging in as `gma.century` on `/login`.

---

## 6. Execute Staging Live Verification Gate

Before enabling any remote cutover flags or touching production:
```bash
STAGING_SUPABASE_URL="https://<STAGING_REF>.supabase.co" \
STAGING_SUPABASE_ANON_KEY="<STAGING_ANON_KEY>" \
STAGING_ADMIN_USERNAME="gma.century" \
STAGING_ADMIN_PASSWORD="<STAGING_ADMIN_PASSWORD>" \
STAGING_RUN_DESTRUCTIVE="true" \
STAGING_TEST_ORIGIN="http://localhost:3000" \
bun test tests/phase1_security_integrity.test.ts tests/phase2_remote_integration.test.ts tests/staging_live_integration.test.ts
```
All 3 test files must pass `100%` with zero errors before approving Pilot or Production cutover.

---

## 7. Module-by-Module Remote Activation Plan (Cutover Phase)

Currently in source code, `DEFAULT_REMOTE_MODULE_FLAGS` (`src/services/api/portalDataBoundary.ts:50-59`) and `workflowsSwitchedToRemote` (`portalDataBoundary.ts:75`) are **frozen at `false`** so local workflows remain safe prior to deployment sign-off. Note that staff authentication (`staff-login`, `staff-change-password`), `bootstrap-first-admin`, `admin-manage-staff`, and parent PIN/published snapshot retrieval (`parent-pin-auth`) already run against Supabase whenever `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are configured.

When Staging E2E passes and you are ready to transition from local-only storage to authoritative Supabase persistence during cutover, activate modules in **strict dependency order** in a dedicated cutover commit/environment build (never skip upstream prerequisites):

| Stage | Flag(s) Enabled | Prerequisite | Staging Smoke Verification |
| :--- | :--- | :--- | :--- |
| **Stage 0 (Current Freeze)** | All 8 flags `false` | Auth/Admin-Staff/Parent-PIN Edge Functions deployed | `gma.century` logs in, provisions staff accounts, resets parent PIN; local tests pass |
| **Stage 1** | `schoolConfig: true` | Stage 0 + SQL migration verified | Admin configures School Settings, Sections/Grades, Academic Year, Term, Assessment Config (30/70 or 40/60), Grading Scale; reload confirms PostgreSQL hydration |
| **Stage 2** | `staffHydration: true` | Stage 1 | Admin assigns classes/subjects to teachers; teachers log in on clean browser and see assigned classes hydrated from `staff_class_assignments` / `staff_subject_assignments` |
| **Stage 3** | `learners: true` | Stage 2 | Admin enrolls learners & maps `class_subjects` + `learner_subject_enrollments`; reset temporary parent PIN & confirm DB hash |
| **Stage 4** | `marksAndSubmissions: true` | Stage 3 | Teacher enters marks (`gma_save_subject_marks`), tests offline save + IndexedDB queue flush on reconnect, submits batch (`gma_submit_class_results`) |
| **Stage 5** | `approvalsAndCorrections: true` | Stage 4 | Headteacher approves/rejects batch (`gma_review_submission`); Teacher requests correction (`gma_request_correction`); Headteacher authorizes (`gma_authorize_correction`) & re-approves |
| **Stage 6** | `comments: true`, `attendance: true` | Stage 3 | Class teacher records `attendance` (`gma_upsert_attendance`) & terminal comment (`gma_save_class_teacher_comment`); Headteacher saves endorsement (`gma_save_headteacher_comment`) |
| **Stage 7** | `publicationAndSnapshots: true` | Stages 1–6 | Admin publishes term (`gma_publish_term_results`); immutable `report_card_snapshots` created; Parent logs in on fresh device & verifies published report card + offline cache revisit |
| **Stage 8 (Cutover Sign-off)** | Update `getPortalBackendReadiness()` to report `workflowsSwitchedToRemote: true` & `activeMode: 'supabase'` | All 7 stages verified in Staging | Final production build & deploy |

---

## 8. Production Deployment Checklist

Mark **every item** verified with operator evidence before granting **Full Production Launch** Go status:

| Category | Check Item | Current Audit Status | Pre-Launch Action Required |
| :--- | :--- | :--- | :--- |
| **Bundle & Env** | Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in frontend env; zero `service_role` or HMAC secrets in `dist/` | **VERIFIED** (`npm run build` clean; bundle grep zero secret matches) | Re-run bundle grep on production CI build artifact |
| **HTTPS & DNS** | Custom production domain provisioned with valid TLS/HTTPS certificate (no plain HTTP) | **UNVERIFIED (Ops Pending)** | Provision DNS A/CNAME + TLS certificate; confirm HTTP->HTTPS redirect |
| **CORS Alignment** | `GMA_ALLOWED_ORIGINS` matches exact production HTTPS domain(s) | **UNVERIFIED (Ops Pending)** | Configure exact production domain in `supabase secrets set` (remove `localhost:3000` for Prod if desired) |
| **Database Schema** | V2.1 migration applied cleanly; `gma_private` exposed in PostgREST API schemas; Section 3.2 verification SQL returns 0 violations | **PENDING DEPLOYMENT** | Execute Section 3 on Prod project & archive query output |
| **Edge Functions** | All 5 Edge Functions deployed with `--no-verify-jwt` and fresh Prod CSPRNG secrets (`>= 32` chars) | **PENDING DEPLOYMENT** | Deploy & run read-only Section 1 boundary check against Prod |
| **First Admin** | `gma.century` bootstrapped once on Prod with `>= 12`-char secret; `/bootstrap-first-admin` returns `{ bootstrapped: true }` | **PENDING DEPLOYMENT** | Perform single-operator bootstrap; verify lock; store credentials securely |
| **Backups & PITR** | Automated daily PostgreSQL backups enabled AND Point-in-Time Recovery (PITR) active on Supabase plan | **UNVERIFIED (Ops Pending)** | Verify Supabase project billing/backup tier & confirm latest backup timestamp |
| **Monitoring & Logs** | Alerts/monitoring configured for Edge Function 5xx, Auth lockouts, Postgres errors, and audit log growth | **UNVERIFIED (Ops Pending)** | Enable Supabase Log Drains / alerting webhook & verify test log entry |

---

## 9. Rollback & Recovery Procedure

### 9.1 Application / Frontend Rollback (Zero Data Loss)
If a UI regression appears after cutover:
1. Re-deploy the previous verified static `dist/` artifact on the hosting provider (`< 2 minutes`).
2. To revert remote academic workflow routing for emergency isolation without touching DB data, redeploy with the affected `RemoteModuleFlags` flag(s) set back to `false` (remembering active staff writes revert to local browser storage while paused).

### 9.2 Edge Function Rollback
Re-deploy the previous tagged git commit of the affected function:
```bash
git checkout <LAST_KNOWN_GOOD_COMMIT> -- supabase/functions/<function-name> supabase/functions/_shared
supabase functions deploy <function-name> --no-verify-jwt --project-ref <PROJECT_REF>
```
If parent HMAC signing key `GMA_PARENT_SESSION_SECRET` was rotated in error or compromised, updating `GMA_PARENT_SESSION_SECRET` invalidates all active parent RAM tokens within seconds (parents simply re-enter Student ID + PIN).

### 9.3 Database Rollback & Recovery Rules (CRITICAL)
- **Live Pilot / Production (Data Must Be Preserved):**
  **NEVER run `supabase/migrations/202611230001_gma_production_core_v2.down.sql` on a database containing live school data** — `.down.sql` drops all 24 `public` tables, all 4 `gma_private` tables, and `gma_private`/`public` functions destructively (`DROP TABLE ... CASCADE`).
  Instead, restore to a pre-change timestamp using **Supabase Point-in-Time Recovery (PITR)** or **Daily Backup Restore**, and pause frontend/Edge Function traffic while restoring.
- **Unpublished/Bad Term Publication Recovery (No Infra Rollback Needed):**
  If results were published prematurely for a term, an authenticated System Administrator calls `unpublishTermResultsAsync(termId, reason)` (`gma_publish_term_results(p_term_id, false, reason)`), which marks `academic_terms.results_published = false`, supersedes active `report_card_snapshots` (`status = 'superseded'`, `is_current = false`), writes an immutable audit log, and immediately blocks parent access to that term.
- **Staging Clean Tear-Down Only:**
  `supabase/migrations/202611230001_gma_production_core_v2.down.sql` may be used strictly on an empty or disposable **Staging** instance to verify clean up/down migration parity.

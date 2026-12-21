# GMA Results Portal - Phase 2A.6 Parent PIN Edge Function Security Review

**Date:** 17 December 2026

**Scope:** Local source-level security review and remediation only. No Supabase project was contacted, no migration was executed, no Edge Function was deployed, no remote setting or secret was changed, and no database or staging data was modified.

## 1. Executive summary

Phase 2A.6 reviewed the complete parent PIN path: login, PIN change, administrator reset, report retrieval, session tokens, rate limits and audit records.

Confirmed and remediated in source:

- PIN change verification and replacement are now a single database RPC.
- The atomic RPC is bound to both learner ID and school ID and locks the credential row.
- Successful PIN changes and administrator resets increment a credential session revision.
- Parent HMAC tokens include the session revision.
- Protected parent actions verify learner status, school, Student ID and session revision.
- Old parent tokens are rejected after PIN change or reset.
- Administrator reset PINs use uniform unbiased CSPRNG rejection sampling.
- Admin reset attempts now use a per-administrator/per-learner/IP rate-limit bucket.
- Audit insert errors are inspected for login, PIN rotation, reset and denied reset operations.
- The change-PIN, reset and verification RPC paths remain database-controlled and fail closed.

The result is **locally remediated**, but **PARTIALLY RESOLVED** overall because live Supabase, PostgreSQL, Edge and session invalidation behavior remain unverified.

## 2. PIN identity binding

The login RPC resolves Student ID to learner and school, locks the learner credential row and returns the learner ID, school ID, must-change flag and credential session version.

The change-PIN RPC accepts:

- Learner ID.
- School ID.
- Old PIN.
- New PIN.

It rechecks that the learner exists in the supplied school and locks the matching credential row before old-PIN verification or replacement.

The Edge change-PIN flow additionally verifies that the parent token learner ID matches the requested learner ID and validates the token against the current learner, school, Student ID, active status and credential revision.

## 3. Concurrent PIN changes

The previous verify-then-set two-RPC flow was a race. It has been replaced by `gma_private.change_learner_pin`.

The atomic RPC:

1. Validates learner, school and PIN formats.
2. Locks the learner credential row.
3. Checks active lockout.
4. Resets expired lockout state.
5. Verifies the old PIN with bcrypt.
6. Updates the bcrypt hash, must-change flag and session revision.
7. Clears failures and lockout in the same row transaction.

Concurrent PIN changes for the same credential are serialized. An administrator reset using `set_learner_pin` also increments the same session revision.

Live PostgreSQL execution is still required to prove wait, timeout and race behavior.

## 4. Parent sessions

### Token claims

Parent HMAC tokens now contain:

- Learner ID.
- School ID.
- Student ID.
- PIN session revision.
- Issued-at time.
- Expiry.

The token remains 30 minutes by default.

### Server-side invalidation

Protected change-PIN and report actions:

- Verify the HMAC signature and expiry.
- Query the learner in the claimed school.
- Require active learner status.
- Require the claim Student ID to match the learner.
- Query the private credential revision.
- Reject the token if it is stale.

This source-level mechanism invalidates old tokens after:

- Parent PIN change.
- Administrator PIN reset.
- Learner transfer to another school, through school mismatch.
- Learner removal or inactive status.

No live session-revision query or deleted/closed learner test was performed.

## 5. Rate-limit reliability

### Reads

`checkRateLimit` is fail closed on:

- Database errors.
- Timeout.
- Malformed responses.
- Invalid lock timestamps.

### Attempt consumption

`consumeRateLimit` is fail closed on database, malformed-response and timeout errors.

The atomic credential lockout remains authoritative even if an external Edge bucket reservation fails.

### Clearing

`clearRateLimit` now returns a success/failure result instead of silently presenting only `void`. Current callers log failures; clearing is not used as an authentication decision.

This is deliberate: failure to clear stale attempt counters must not allow authentication, and the database credential lockout remains authoritative.

### Unknown IP

The existing `extractClientIp` behavior remains source-controlled and can distinguish only a deployment-configured supported header. Bootstrap and unknown-IP behavior are unchanged.

## 6. Administrator PIN resets

The reset flow:

- Requires a valid staff bearer session.
- Resolves an active staff profile.
- Requires `role = 'admin'`.
- Restricts the learner to the administrator's school.
- Generates a cryptographically random temporary PIN.
- Uses rejection sampling rather than `Uint32 % 9000` for uniform 1000-9999 selection.
- Calls `set_learner_pin` with `must_change_pin = true`.
- Increments the credential session revision.
- Invalidates existing parent tokens.
- Applies a separate reset rate-limit bucket.

Repeated reset requests are limited per administrator, learner and resolved IP.

## 7. Audit logging

The parent PIN Edge Function now inspects audit insert errors for:

- Parent login.
- Parent PIN rotation.
- Administrator PIN reset.
- Unauthorized administrator reset attempts.

Security-sensitive operations return a retryable 503 when the required audit insert fails:

- Parent login.
- Parent PIN rotation.
- Administrator PIN reset.

The denied reset action remains an authorization 403, while an audit failure is logged server-side rather than silently ignored.

Audit failure does not appear in a user-facing credential response.

Live database audit constraints and transaction behavior are not verified.

## 8. Migration changes

### Candidate fresh migration

The candidate migration now includes:

- `pin_session_version` on learner credentials.
- Session revision increments in `set_learner_pin`.
- `change_learner_pin` as an atomic learner/school-bound RPC.
- `verify_learner_pin` session revision in successful and lockout results.

### Forward migration

The forward migration now:

- Refuses duplicate normalized Student IDs.
- Creates the normalized unique index only if absent.
- Adds `pin_session_version` if missing.
- Replaces `set_learner_pin` and `verify_learner_pin`.
- Creates `change_learner_pin`.
- Grants private RPC execute only to `service_role`.

### Rollback

A separate data-preserving forward rollback remains available. The original destructive companion rollback is not suitable for ordinary recovery.

No migration was executed.

## 9. Security findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | `supabase/functions/parent-pin-auth/index.ts`, `supabase/migrations/202611230001_gma_production_core_v2.sql` | 188-288, 2366-2454 | Previously, PIN change verification and replacement were separate RPC calls. Remediated with one learner/school-bound atomic database RPC. | 9/10 |
| 2 | 🟠 HIGH | `supabase/functions/_shared/supabaseAdmin.ts`, `supabase/functions/parent-pin-auth/index.ts` | 454-516, 188-328 | Previously, valid HMAC parent tokens remained valid after PIN change/reset. Remediated with credential session revision and server-side validation. | 9/10 |
| 3 | 🟡 MEDIUM | `supabase/functions/parent-pin-auth/index.ts` | 414-434 | Temporary PIN generation previously used modulo conversion and could introduce slight bias. Remediated with cryptographic rejection sampling. | 8/10 |
| 4 | 🟡 MEDIUM | `supabase/functions/parent-pin-auth/index.ts` | 151-159, 285-293, 383-391, 430-438 | Security audit insert errors were not inspected. Remediated by checking returned audit errors and failing sensitive operations on required audit failures. | 8/10 |
| 5 | 🟡 MEDIUM | `supabase/functions/parent-pin-auth/index.ts` | 400-434 | Administrator PIN reset previously had no explicit repeated-reset bucket. Remediated with an administrator/learner/IP reset bucket. | 8/10 |

No critical finding remains confirmed in this local source review.

## 10. Test coverage

Local validation:

| Check | Command | Exit | Result |
|---|---|---|---|
| TypeScript | `bun run lint` | 0 | Passed |
| Production build | `bun run build` | 0 | Passed |
| Security suite | `bun test tests\phase1_security_integrity.test.ts` | 0 | 22 passed, 0 failed, 229 assertions |
| PIN concurrency suite | `bun test tests\phase24_parent_pin_concurrency.test.ts` | 0 | 7 passed, 0 failed, 34 assertions |
| Calculation suite | `bun test tests\phase15_remediation.test.ts` | 0 | 6 passed, 0 failed, 42 assertions |
| Mocked integration suite | `bun test tests\phase2_remote_integration.test.ts` | 0 | 4 passed, 0 failed, 150 assertions |

Build warnings remain:

- Vite native-config-loader warning about `__dirname`.
- Main JavaScript bundle size warning.

The tests cover source structure and mocks. They do not prove live PostgreSQL row locking, HMAC revision reads, Edge deployment behavior or Supabase audit constraints.

## 11. Remaining risks

- Live PostgreSQL `FOR UPDATE`, atomic PIN change and concurrent reset behavior are unverified.
- Live parent session revision lookup and inactive/transferred learner invalidation are unverified.
- Live Supabase service-role access to `gma_private.learner_pin_credentials` is unverified.
- Live audit insert failure behavior is unverified.
- Live Edge timeout and abort behavior remains unverified.
- Live trusted proxy ingress remains unverified.
- Live aggregate rate-limit storage is unverified.
- Forward migration duplicate-ID and grant behavior is unverified.
- Temporary PIN delivery and reset notification channels require explicit staging design; the function currently returns the temporary PIN to the authorized administrator over its API response.

## 12. Exact staging verification requirements

1. Apply the reviewed fresh or forward migration to isolated staging only.
2. Verify `pin_session_version`, `change_learner_pin`, `set_learner_pin` and `verify_learner_pin` grants.
3. Run concurrent wrong-PIN requests against one synthetic learner.
4. Race an old-PIN change against administrator reset and correct-PIN change.
5. Verify exactly one PIN change or reset wins atomically.
6. Verify old parent tokens are rejected after change/reset.
7. Verify inactive, transferred and removed learner sessions are rejected.
8. Verify the temporary PIN is uniformly 1000-9999 and mandatory change remains true.
9. Verify repeated reset attempts are bucketed and fail closed.
10. Verify audit success and audit-store failure behavior.
11. Verify database timeout/connection loss still prevents an authenticated session.
12. Verify no plaintext PIN, hash or temporary PIN appears in logs or error messages.

## 13. Final status

**Confirmed high-severity source races: REMEDIATED LOCALLY.**

**Live PostgreSQL/Supabase closure: PARTIALLY RESOLVED.**

**Phase 2B: NOT READY.**

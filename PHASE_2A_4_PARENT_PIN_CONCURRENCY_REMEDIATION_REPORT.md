# GMA Results Portal - Phase 2A.4 Parent PIN Concurrency Remediation

**Date:** 17 December 2026

**Scope:** Local source-level remediation only. No database was contacted, no migration was executed, no Edge Function was deployed, no remote setting or secret was changed, and remote academic modules remain disabled.

## 1. Executive summary

The parent PIN flow has been changed so database credential lockout is authoritative and serialized at the learner credential row.

The remediation:

- Adds `FOR UPDATE` locking to the learner PIN credential row inside `gma_private.verify_learner_pin`.
- Checks active lock state while holding the row lock.
- Resets expired lock state and failed-attempt count after expiry.
- Verifies the bcrypt PIN while the credential row remains locked.
- Resets failures on correct verification.
- Adds one failed attempt and a 15-minute lock at the fifth incorrect attempt.
- Replaces direct Edge RPC verification with a 5-second fail-closed verifier helper.
- Returns 503 for verifier database errors or timeout instead of treating them as invalid PINs.
- Preserves the uniform invalid Student ID/PIN response for invalid credentials.

The finding is **PARTIALLY RESOLVED**: source-level database ordering is fixed, but PostgreSQL transaction isolation and production-like concurrency have not been executed.

## 2. Original vulnerability and root cause

The original SQL RPC read the credential row without `FOR UPDATE`, checked `locked_until`, verified the bcrypt value, and incremented `failed_attempts` in a later update.

The Edge Function also performed a separate check of IP and Student-ID rate-limit buckets before calling the SQL RPC.

The original sequence allowed concurrent calls to observe the same pre-increment credential state:

1. Request A reads an unlocked credential row.
2. Request B reads the same unlocked credential row.
3. Both compare the supplied PIN.
4. Each request updates `failed_attempts` independently.
5. Requests can continue to verify before the fifth incorrect update establishes `locked_until`.
6. The external Edge buckets are separate and are also reserved only after the RPC result.

The result was a race between independent credential checks and updates rather than a single database-authoritative attempt reservation.

## 3. Actual concurrent execution sequence

The source review independently confirmed the vulnerable ordering:

```text
Request A: read credential state
Request B: read credential state
Both: check locked_until while it is still null or expired
Both: run bcrypt verification
Both: update failed_attempts
Fifth update: create locked_until
Other in-flight requests may already have passed the old read
```

PostgreSQL row locking was not used on the credential record. The Edge and SQL rate-limit state were separate transactions.

## 4. Chosen remediation and why it is safe

### Database control

The remediated RPC now serializes at the credential record:

```sql
SELECT * INTO v_cred
FROM gma_private.learner_pin_credentials
WHERE learner_id = v_lrn.id
FOR UPDATE;
```

The lock is held for the complete credential decision:

1. Resolve the normalized Student ID.
2. Lock the matching credential row.
3. Return a uniform invalid result if no credential exists.
4. Reject active lockout.
5. Reset expired lockout state.
6. Verify bcrypt.
7. Reset failures on success or increment failures on failure.
8. Establish a 15-minute lock on the fifth failure.

PostgreSQL serializes transactions that lock the same credential row. A later request reads the row state established by earlier transactions, so a correct PIN racing with the threshold can succeed only before the lock is established. A request arriving after the fifth failure sees the active lock and cannot authenticate.

### Edge control

The Edge Function retains:

- IP-plus-Student-ID protection.
- Student-ID-only protection.
- Existing account/IP pre-check behavior.
- Fail-closed 503 behavior for database/store errors.
- Uniform invalid credential responses.
- HMAC parent session generation after successful verification.

The Edge now uses `verifyLearnerPinWithTimeout()` with a 5-second timeout. It does not interpret a database error or timeout as an incorrect PIN.

### Trade-offs

- Legitimate correct verification waits briefly behind concurrent bcrypt/lock operations for the same learner.
- The account lock remains five failed attempts within the credential RPC.
- IP and Student-ID buckets provide additional abuse protection.
- Unknown Student IDs do not target a real learner credential row and do not create a permanent real-account lock.
- A malicious source can still trigger external Student-ID/IP bucket records, so aggregate abuse controls remain necessary.
- A database outage fails closed rather than permitting authentication.

## 5. Files changed

| File | Change |
|---|---|
| `supabase/functions/_shared/supabaseAdmin.ts` | Added timeout-protected learner PIN verification helper and normalized verifier result |
| `supabase/functions/parent-pin-auth/index.ts` | Uses the atomic verifier for login and PIN change; database/timeouts fail closed |
| `supabase/migrations/202611230001_gma_production_core_v2.sql` | Adds credential-row `FOR UPDATE`, expired-lock reset and atomic failure/lock updates |
| `supabase/migrations/202612170001_parent_pin_atomic_verification.sql` | Separate forward-migration candidate for already-applied database installations |
| `tests/phase1_security_integrity.test.ts` | Adds SQL structural row-lock assertion and updated PIN lockout mocks |
| `tests/phase2_remote_integration.test.ts` | Updates mocked verifier for active lock, expiry and failure counting |
| `tests/phase24_parent_pin_concurrency.test.ts` | Adds local concurrent/race, lock expiry, isolation and source-migration tests |

No plaintext PIN storage or PIN hash response was added.

## 6. Database migration changes

### Fresh candidate migration

`202611230001_gma_production_core_v2.sql` now contains the remediated `verify_learner_pin` function.

The forward migration has not been executed.

### Existing database installation

`202612170001_parent_pin_atomic_verification.sql` contains the separate `CREATE OR REPLACE FUNCTION` candidate.

It must be used instead of re-running the original migration if the original migration or an equivalent function is already applied.

The forward migration:

- Does not alter learner tables or PIN hashes.
- Does not delete records.
- Does not merge or delete learner identities.
- Preserves bcrypt PIN hashing.
- Requires independent review and explicit staging approval.

No migration or SQL was executed against Supabase.

## 7. Test cases and exact results

| Check | Command | Exit | Result |
|---|---|---|---|
| TypeScript | `bun run lint` | 0 | Passed |
| Production build | `bun run build` | 0 | Passed; existing Vite `__dirname` and bundle-size warnings remain |
| Security structural suite | `bun test tests\phase1_security_integrity.test.ts` | 0 | 20 passed, 0 failed, 210 assertions |
| Calculation suite | `bun test tests\phase15_remediation.test.ts` | 0 | 6 passed, 0 failed, 42 assertions |
| Mocked integration suite | `bun test tests\phase2_remote_integration.test.ts` | 0 | 4 passed, 0 failed, 150 assertions |
| PIN concurrency target suite | `bun test tests\phase24_parent_pin_concurrency.test.ts` | 0 | 7 passed, 0 failed, 31 assertions |

The targeted suite covers:

1. One incorrect PIN.
2. Repeated incorrect attempts.
3. Lockout threshold reached.
4. Verification while locked.
5. Verification after lock expiry.
6. Multiple simultaneous incorrect attempts for one learner.
7. Lockout isolation across different learners.
8. A correct PIN racing with incorrect attempts.
9. Database-error fail-closed design.
10. Verification timeout design.
11. No PIN value in normalized verifier output.

Test limitations:

- Concurrent tests use in-memory mock ordering; they do not execute PostgreSQL `FOR UPDATE`.
- The mock timeout/database-error case does not exercise a real Supabase RPC.
- The mocked Edge suite does not prove actual network or Postgres behavior.

## 8. Real PostgreSQL verification

**Not performed.**

No local PostgreSQL instance was confirmed in the repository environment.

Therefore:

- Row-lock blocking behavior is not live-tested.
- Lock timeout and deadlock behavior are not live-tested.
- The 15-minute lock and expiry reset are not live-tested.
- The correct-PIN/incorrect-PIN race is not live-tested.
- Function grants and `SECURITY DEFINER` behavior are not live-tested.

## 9. Remaining risks

1. Live PostgreSQL concurrency must confirm that `FOR UPDATE` serializes credential checks as designed.
2. PostgreSQL transaction timeout/deadlock behavior must be checked.
3. Live IP/Student-ID rate-limit buckets must be tested with the database credential lock.
4. The Edge verifier timeout must be verified against Supabase RPC latency.
5. Trusted proxy ingress remains unverified.
6. Aggregate rate-limit storage and scheduling remain unresolved.
7. Parent PIN lockout and external IP bucket behavior must not leak inconsistent lockout results.
8. A successful PIN verification may reset database failures, but external IP/Student buckets also need defined interaction under concurrent success/failure.

## 10. Staging verification requirements

Before closing the finding:

1. Apply the reviewed forward migration only to an isolated staging project.
2. Seed synthetic learner credential records.
3. Send at least 20 concurrent wrong-PIN requests for one learner.
4. Verify exactly five database-authorized failures establish the first active lock.
5. Verify a later correct PIN is rejected while the lock is active.
6. Advance or wait beyond 15 minutes and verify lock expiry permits a fresh attempt.
7. Race one correct PIN with one or more incorrect attempts.
8. Repeat with two different learners.
9. Inject database/RPC errors and verify 503 responses.
10. Inject timeout/abort behavior and verify no authentication is issued.
11. Confirm no PIN hash or credential state is present in responses/logs.
12. Confirm IP and Student-ID rate-limit buckets behave consistently.

All live tests require explicit staging approval and synthetic credentials.

## 11. Final status

**PARTIALLY RESOLVED**

The source-level vulnerability is mitigated by locking the learner credential row and making the database RPC authoritative for failed attempts and lockout.

The Edge verifier also fails closed on database errors and timeout.

The finding cannot be marked **RESOLVED** until real PostgreSQL concurrency and staging Edge behavior prove the transaction design.

## 12. Overall staging impact

The project is closer to staging readiness because:

- Credential lockout ordering is now explicit and serializable in source.
- Database, Edge, timeout and uniform-response behavior are better defined.
- A separate forward migration exists for already-applied databases.
- Concurrent and lock-expiry test coverage was added.

Phase 2B remains not ready. Live migration, PostgreSQL concurrency, trusted-ingress, RLS and aggregate rate-limit verification are still required.

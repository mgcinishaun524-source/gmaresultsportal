# GMA Results Portal - Phase 2A.5 Independent PIN Verification Report

**Date:** 17 December 2026

**Scope:** Independent source, migration and test review only. No Supabase project was contacted, no migration was executed, no Edge Function was deployed, no remote setting or secret was changed, and no database or test data was modified.

## 1. Executive verdict

The Phase 2A.4 remediation is structurally sound at source level:

- Both `verify_learner_pin` implementations lock the authoritative credential row with `FOR UPDATE`.
- Active lockout is checked before bcrypt verification.
- Expired lockout is reset while the credential row remains locked.
- Correct verification resets failed attempts.
- Incorrect verification increments failed attempts exactly once.
- The fifth failure establishes a 15-minute lock.
- Login and PIN-change session generation occur only after successful database verification.
- The Edge verifier returns 503 for database, malformed-response and timeout conditions.
- The original and forward function bodies implement equivalent behavior, except that the forward migration also rejects NULL or malformed PIN input explicitly.

The parent PIN finding **remains PARTIALLY RESOLVED**. This conclusion is not a live PostgreSQL resolution: no database executed the concurrent transactions, and no real timeout or network abort behavior was tested.

The migration package has one significant independent finding: the companion rollback is a destructive full-schema teardown and cannot be used as a forward-migration rollback. The forward migration also depends on a migration baseline that has already resolved global Student ID ambiguity.

Follow-up fixes added during this review:

- The forward migration now refuses duplicate normalized Student IDs and creates the global unique index if none exists.
- A separate data-preserving rollback candidate recreates the known-safe verifier without dropping credential or academic data.
- The security suite now invokes the real PIN timeout helper for database errors, malformed responses and timeout behavior.

## 2. SQL locking analysis

### Credential table

The authoritative credential state is in `gma_private.learner_pin_credentials`:

- `learner_id` is the primary key.
- `school_id` is stored separately.
- `pin_hash` uses bcrypt through `pgcrypto`.
- `failed_attempts` cannot be negative.
- `locked_until` stores the lock expiry.

Evidence: `supabase/migrations/202611230001_gma_production_core_v2.sql:637-646`.

### Student identity lookup

The candidate migration includes a normalized global Student ID unique index:

- `upper(btrim(student_id))` is unique through `uq_learners_student_id_global`.
- `verify_learner_pin` uses the same normalized lookup expression.

Evidence: `supabase/migrations/202611230001_gma_production_core_v2.sql:233-253,2382-2390`.

This lookup is unambiguous in the fresh migration only after the global index is applied and existing duplicate IDs are resolved. The forward migration replaces only the function; it does not create or verify global uniqueness.

### Credential row lock

Both function versions execute:

```sql
SELECT * INTO v_cred
FROM gma_private.learner_pin_credentials
WHERE learner_id = v_lrn.id
FOR UPDATE;
```

Evidence:

- Candidate: `supabase/migrations/202611230001_gma_production_core_v2.sql:2392-2395`
- Forward: `supabase/migrations/202612170001_parent_pin_atomic_verification.sql:38-41`

This source construction is consistent with PostgreSQL row locking:

- Concurrent transactions attempting the same learner credential row are serialized.
- The first transaction holds the lock through lock checks, bcrypt verification and failure/success updates.
- A waiting transaction reads the lock state established by prior committed or in-progress state at its turn.
- Different learner rows do not require the same lock.

Live PostgreSQL execution is still required to prove wait/deadlock/error behavior.

### Expired lock reset

Both versions detect `locked_until <= now()`, reset `failed_attempts` and clear `locked_until`, then continue verification.

The reset and subsequent failure/success update occur in the same row-locked transaction. This is transactionally safe in source because no other transaction can update the credential row concurrently.

The original remediated function lacks an explicit NULL or four-digit PIN guard. It is only reachable through the Edge and service-role-only grant; the forward migration improves direct argument validation.

### Failed-attempt updates

Both versions:

- Reset failures to zero after a correct PIN.
- Increment `failed_attempts` by exactly one for an incorrect PIN.
- Set `locked_until = now() + interval '15 minutes'` when `failed_attempts + 1 >= 5`.
- Avoid creating a lock on the fourth or earlier failure.

Evidence:

- Candidate: `supabase/migrations/202611230001_gma_production_core_v2.sql:2401-2430`
- Forward: `supabase/migrations/202612170001_parent_pin_atomic_verification.sql:44-83`

No operation outside the row-locking RPC was found that updates learner credential failed-attempt fields or lock expiry.

## 3. Edge timeout analysis

### Login

The login flow:

1. Validates the Student ID format and four-digit PIN.
2. Checks IP-plus-Student-ID and Student-ID-only buckets.
3. Calls `verifyLearnerPinWithTimeout`.
4. Returns 503 for an unavailable verifier.
5. Returns 401 for invalid or locked credentials.
6. Clears external buckets after success.
7. Fetches the learner and issues the HMAC parent token.

Evidence: `supabase/functions/parent-pin-auth/index.ts:60-165`.

No parent session is generated from an invalid or unavailable verification result.

### PIN change

The PIN-change flow verifies the authenticated parent token and learner/school claims before calling the database verifier.

The old PIN call uses the same timeout helper, and PIN replacement occurs only after `verdict.ok`.

Evidence: `supabase/functions/parent-pin-auth/index.ts:188-274`.

### Timeout helper

The helper:

- Uses a default 5-second timeout.
- Attaches the Supabase request abort signal when the client exposes `abortSignal`.
- Races the RPC request against the timeout promise.
- Treats RPC errors, malformed results and timeout exceptions as unavailable.
- Returns HTTP 503 through the caller.

Evidence: `supabase/functions/_shared/supabaseAdmin.ts:68-145`.

### Abort limitation

The timeout implementation guarantees that the Edge returns unavailable after its local timeout only if the timeout promise wins. It does not prove that aborting a Supabase client cancels the database function or transaction.

If the database transaction continues after the Edge times out:

- It may complete a valid or incorrect PIN decision.
- It may increment failures or establish a lock.
- The Edge will still not issue a session.
- The caller receives 503 rather than a credential result.

This is fail-closed for authentication, but it is not proof of server-side cancellation.

### Credential information

The Edge does not log PIN values or bcrypt hashes. It logs only database/error text for malformed or unavailable RPC responses.

Uniform invalid login responses remain used for unknown learner, wrong PIN and database lock reason. The active-lock SQL reason is not returned to the login caller.

PIN-change operations return a separate “Current PIN is incorrect” response; this does not expose PIN hashes or credential state.

## 4. Concurrency edge-case matrix

| Edge case | Source conclusion | Verification evidence |
|---|---|---|
| Many incorrect attempts for one learner | Credential row serializes updates; fifth failure establishes the lock | Source only; mock test only |
| Correct and incorrect attempts simultaneous | Correct request can succeed before the lock is established; once the lock is committed, later correct attempts wait or reject | Source only; mock race test |
| Two independent learners | Separate credential row locks should not block each other | Source only; mock isolation test |
| Correct attempt racing with fifth wrong | Outcome depends on which transaction obtains and holds the row lock first; no request after a committed fifth failure should authenticate | Source/assumption; live race required |
| Lock expiry while requests wait | A later transaction should observe/reset expired state and proceed as a fresh attempt | Source only; mock expiry test |
| Connection loss while waiting | RPC transaction behavior depends on PostgreSQL/Supabase connection handling; Edge must remain fail closed | Not verified |
| Transaction timeout | PostgreSQL statement/transaction timeout and blocked-lock behavior are unverified | Not verified |
| Deadlock | Independent same-row lock operations should not deadlock; PIN-change reset/update operations need live verification | Not verified |
| In-flight request after Edge timeout | Database execution may continue; no Edge session is issued | Timeout helper source; live abort test required |

## 5. Test-quality assessment

| Test | Actual coverage | Classification |
|---|---|---|
| `locks the same learner after five concurrent and sequential incorrect attempts` | Mutates an in-memory JavaScript map in one process | Mock concurrency, not PostgreSQL |
| `does not authenticate a correct PIN after the database establishes an active lock` | Sequential in-memory state check | Mock behavior |
| `serializes a correct PIN racing with incorrect attempts` | JavaScript `Promise.all` over synchronous map mutations | Mock ordering, not PostgreSQL race |
| `isolates lockout state for different learners` | Separate in-memory map records | Mock isolation |
| `recovers after lock expiry` | Mutates a mock expiry timestamp | Mock behavior |
| `fails closed on PIN database errors, malformed results and verification timeout` | Calls the actual `verifyLearnerPinWithTimeout` helper with error, malformed and never-resolving RPC mocks | Implemented helper test; real network abort remains unverified |
| Candidate SQL and forward migration structural checks | Reads SQL and checks text patterns | Static source assertion |

The `phase24` test suite improves behavioral documentation and static migration review. It does not prove:

- PostgreSQL `FOR UPDATE` behavior.
- PostgreSQL row-lock wait/timeout semantics.
- Database transaction commit visibility.
- Supabase RPC `abortSignal` behavior.
- Real bcrypt and lockout timing.
- Concurrent Edge Function execution.

No new test should be described as live database verification.

## 6. Migration safety

### Fresh candidate migration

The original candidate migration includes:

- Global normalized Student ID unique index.
- Learner credential table.
- Remediated `verify_learner_pin` function.
- Service-role-only private function grants.
- Destructive companion rollback.

The original remediated function is suitable only as fresh candidate source after independent SQL review.

### Separate forward migration

The forward migration is appropriate for a baseline that already has:

- The learner table and credential table.
- The original `verify_learner_pin` function or equivalent.
- The `gma_private` and `extensions` schemas.

The forward migration now checks all normalized Student IDs and refuses to continue if duplicates exist. It then creates the global normalized unique index if absent. Therefore, duplicate learner records are not merged or deleted. Migration history and the current schema must still be checked before selection.

### Migration equivalence

Both function bodies implement the same locking, expiry, bcrypt, failure and lockout behavior.

Differences:

- The forward migration validates NULL or non-four-digit PIN input explicitly.
- The forward migration reissues narrower function grants after replacement.
- The original migration also appears to rely on the original grant matrix and service-role-only private schema.

Function ownership and granted execution require live verification. No source evidence indicates a browser role currently has execute permission.

### Rollback

The original destructive companion rollback remains unsuitable for ordinary or forward-migration rollback. It drops private credential, rate-limit and staff identity tables, public GMA tables and `gma_private`.

A separate data-preserving forward rollback now exists at `supabase/migrations/202612170001_parent_pin_atomic_verification.down.sql`. It:

- Does not drop any academic or credential table.
- Recreates the known-safe atomic verifier function.
- Reissues service-role-only grants.
- Does not restore the vulnerable pre-remediation function.

It is a candidate only and has not been executed or live-validated.

## 7. Findings with severity and evidence

| # | Severity | File | Lines | Vulnerability | Confidence | Status |
|---|----------|------|-------|---------------|------------|--------|
| 1 | 🟠 HIGH | `supabase/migrations/202611230001_gma_production_core_v2.down.sql` | 18-62 | The destructive companion rollback is unsuitable for forward-migration rollback or recovery. | 10/10 | LOCALLY MITIGATED |
| 2 | 🟡 MEDIUM | `supabase/migrations/202612170001_parent_pin_atomic_verification.sql` | 11-112 | A duplicate Student ID baseline could remain ambiguous unless migration guards resolve it; the forward migration now refuses duplicates and creates the global index. | 8/10 | LOCALLY FIXED |
| 3 | 🟡 MEDIUM | `tests/phase24_parent_pin_concurrency.test.ts` | 29-126,160-190 | Mock/static tests must not be interpreted as live PostgreSQL concurrency evidence. The standalone placeholder timeout test was replaced. | 9/10 | PARTIALLY FIXED |
| 4 | 🟡 MEDIUM | `supabase/functions/_shared/supabaseAdmin.ts` | 68-145 | Timeout abort semantics are fail-closed at the Edge but do not prove database execution cancellation. | 8/10 | PARTIALLY RESOLVED |

## 8. Remaining risks

- Live PostgreSQL row-lock behavior has not been demonstrated.
- Live transaction visibility, lock wait, deadlock and statement timeout behavior is unknown.
- The Edge timeout helper's `abortSignal` behavior has not been tested against Supabase.
- A timed-out database transaction may continue after HTTP 503; no session is issued, but lock/failure state behavior must be verified.
- Forward migration selection depends on an unknown migration history and baseline.
- The Student ID preflight and global uniqueness index have not been executed in the staging database.
- The candidate and forward migrations both need exact applied-schema ownership verification.
- The original destructive companion rollback remains unsuitable for ordinary forward recovery.
- The new data-preserving rollback is source-only and unexecuted.
- External IP/Student-ID buckets and database credential lockout may need race consistency tests.

## 9. Exact staging verification requirements

Live verification must remain in the isolated staging project:

1. Confirm migration history and current `verify_learner_pin` definition.
2. Run the duplicate normalized Student ID preflight.
3. Apply only the approved fresh migration or forward migration.
4. Confirm service-role execute grants and function owner.
5. Seed synthetic learner credentials only.
6. Send 20-100 concurrent wrong-PIN requests for one synthetic learner.
7. Verify the fifth failure establishes the 15-minute database lock.
8. Verify a correct PIN submitted after the fifth failure is rejected.
9. Race a correct and multiple incorrect PINs over the same credential row.
10. Verify independent learners are not blocked by one another.
11. Expire or wait past the lock and verify fresh verification succeeds only after reset.
12. Force a database connection loss or RPC timeout and verify no Edge session is issued.
13. Verify whether a timed-out server transaction continues and how failed attempts/locks settle.
14. Verify IP/Student-ID bucket lock consistency.
15. Verify no PIN, PIN hash or credential state appears in Edge logs or responses.
16. Define and test a data-preserving rollback/replacement for the function.

## 10. Validation performed

| Check | Command | Exit code | Result |
|---|---|---|---|
| TypeScript validation | `bun run lint` | 0 | Passed |
| Production build | `bun run build` | 0 | Passed |
| Security source suite | `bun test tests\phase1_security_integrity.test.ts` | 0 | 22 passed, 0 failed, 222 assertions |
| Calculation suite | `bun test tests\phase15_remediation.test.ts` | 0 | 6 passed, 0 failed, 42 assertions |
| Mocked integration suite | `bun test tests\phase2_remote_integration.test.ts` | 0 | 4 passed, 0 failed, 150 assertions |
| PIN concurrency target suite | `bun test tests\phase24_parent_pin_concurrency.test.ts` | 0 | 7 passed, 0 failed, 30 assertions |

Build warnings remain:

- Vite config `__dirname` native-loader warning.
- Main JavaScript bundle is approximately 1,013.11 kB / 235.32 kB gzip.

## 11. Final finding status

**Parent PIN concurrency finding: PARTIALLY RESOLVED.**

Source-level locking and Edge fail-closed behavior are implemented and structurally tested. The vulnerability should not be considered resolved until live PostgreSQL transaction, timeout and migration evidence is available.

**Live PostgreSQL verification: NOT PERFORMED.**

**Phase 2B: NOT READY.**

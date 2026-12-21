# GMA Phase 1.6 Runtime Validation Report

**Date:** 17 December 2026

**Scope:** Restored Windows runtime, local lint/type checking, production build, mocked/in-process automated tests and staging readiness.

**Restrictions respected:** No database migration was executed. No production or staging Supabase service was contacted. No remote academic module flag was changed. No academic policy was changed.

## 1. Environment verification

| Check | Result |
|---|---|
| Bun | `1.4.5` |
| Bunx | `1.4.5` |
| Node.js | `v24.19.0` |
| npm | `11.17.0` |
| `node_modules` | Present |
| Bun dependency report | 203 installed packages |
| Frozen install | Exit `0`; checked 197 installs across 302 packages; no changes |
| `bun.lock` SHA-256 before validation | `2612138FEF945E424DE77679549FC095747689448511A8BDAB8A212F1C474831` |
| `bun.lock` SHA-256 after validation | `2612138FEF945E424DE77679549FC095747689448511A8BDAB8A212F1C474831` |

The existing `bun.lock` remained byte-for-byte unchanged by validation.

## 2. Available scripts

`package.json` provides:

- `dev`: `vite --port=3000 --host=0.0.0.0`
- `build`: `vite build`
- `preview`: `vite preview`
- `clean`: `rm -rf dist server.js`
- `lint`: `tsc --noEmit`

There is no `test` package script.

## 3. ESLint

**Status:** Not available in the repository.

No ESLint package, ESLint configuration, or ESLint script was found. An ESLint command was not fabricated or substituted.

The package does not include ESLint as a direct or development dependency. The only repository lint/check script is `lint: tsc --noEmit`.

## 4. TypeScript validation

Command:

```powershell
bun run lint
```

**Exit code:** `0`

Output:

```text
$ tsc --noEmit
```

**Affected files:** None reported.

**Assessment:** Passed. No TypeScript diagnostic was emitted.

## 5. Production build

Command:

```powershell
bun run build
```

**Exit code:** `0`

Output summary:

- 1761 modules transformed.
- `dist/index.html` built.
- CSS bundle built.
- JavaScript bundle built.
- Build completed in `376ms`.

**Warnings:**

1. `vite.config.ts:11:27`
   - Vite warns that `__dirname` is unsupported by the planned native config loader.
   - Recommended future correction: use `import.meta.dirname`.
   - This is a Vite compatibility warning, not a build failure.

2. JavaScript bundle size
   - Main bundle: `1009.89 kB`.
   - Gzip: `234.06 kB`.
   - Vite reports the bundle as larger than 500 kB.
   - This is a performance warning and may be addressed later through code splitting.

**Affected files:**

- `vite.config.ts`
- Generated `dist/index.html`
- Generated `dist/assets/*`

**Assessment:** Production build passed. Existing warnings require follow-up but do not prevent the build.

## 6. Automated tests

### 6.1 Phase 1 security integrity

Command:

```powershell
bun test tests/phase1_security_integrity.test.ts
```

**Exit code:** `0`

Result:

- 14 passed.
- 0 failed.
- 175 assertions.

Coverage includes migration structure, RLS/DML SQL guards, CORS, timing-safe operations, parent HMAC tokens, bootstrap behavior, staff flows and local workflow gates.

**Affected files:** No source changes were required.

### 6.2 Phase 2 mocked remote integration

Initial command:

```powershell
bun test tests/phase2_remote_integration.test.ts
```

**Initial exit code:** `1`

Failure:

- 3 passed.
- 1 failed.
- Stale assertion in `tests/phase2_remote_integration.test.ts:2109`.
- The implementation's expected fail-closed result includes `unavailable: true`; the test expected only `blocked`, `attempts` and `retryAfterMinutes`.

Smallest safe correction:

```text
Add unavailable: true to the existing exact-object assertion.
```

Modified file:

- `tests/phase2_remote_integration.test.ts`

This correction did not change application logic or weaken fail-closed behavior.

Rerun command:

```powershell
bun test tests/phase2_remote_integration.test.ts
```

**Rerun exit code:** `0`

Final result:

- 4 passed.
- 0 failed.
- 146 assertions.

The suite exercised the mocked complete school workflow, negative role/security boundaries and the fail-closed rate-limit branch. It did not contact Supabase.

### 6.3 Phase 1.5 remediation calculations

Command:

```powershell
bun test tests/phase15_remediation.test.ts
```

**Exit code:** `0`

Result:

- 4 passed.
- 0 failed.
- 8 assertions.

Coverage includes maxima normalization, missing marks, out-of-range marks, rounding and competition ranking.

### 6.4 Live staging integration

The existing `tests/staging_live_integration.test.ts` was **not executed**.

Reason:

- It is an opt-in live/Supabase integration suite.
- No staging URL or credentials were supplied.
- This phase prohibited production and database connections.
- The suite contains an explicit destructive opt-in environment variable.

No claim is made about real PostgreSQL, RLS, migrations or hosted Edge Functions.

## 7. Source changes made

Only the following test assertion was corrected:

- `tests/phase2_remote_integration.test.ts`
  - Added `unavailable: true` to the exact fail-closed rate-limit result.

No application source, migration, lockfile, academic policy or remote module flag was changed.

## 8. Existing issues versus newly discovered issues

### Existing issues

- No ESLint script/configuration.
- Vite native-config-loader warning for `__dirname`.
- Main JavaScript bundle exceeds Vite's 500 kB warning threshold.
- Live staging and PostgreSQL verification remain incomplete.
- No real PDF/browser visual validation was executed.
- No academic policy configuration implementation cutover was performed.

### Issue discovered during validation

- `phase2_remote_integration.test.ts` had an outdated exact-object assertion for fail-closed rate-limit behavior.
- It was corrected and the suite passed on rerun.

## 9. Phase 2 staging readiness assessment

**Development environment readiness:** Ready for Phase 2 preparation.

**Live Phase 2 staging verification:** Not yet ready.

The following local evidence is now available:

- Bun 1.4.5 restored dependencies from the existing lockfile.
- Frozen install is reproducible and the lockfile is unchanged.
- TypeScript check passed.
- Production build passed.
- Phase 1 security tests passed.
- Mocked remote integration tests passed.
- Phase 1.5 calculation tests passed.

Still required before live staging verification:

- Isolated staging Supabase project and credentials.
- Migration history approval and staging-only migration execution.
- RLS and grant verification with real PostgreSQL identities.
- Hosted Edge Function verification.
- Live rate-limit, timeout, parent isolation and workflow tests.
- Staging backup/PITR and rollback verification.
- Academic policy configuration confirmation and implementation cutover.
- Live report-card/PDF and browser validation.

**Conclusion:** The repository has passed local static and mocked runtime checks available in this environment. It is not yet ready for a live academic production cutover or untested Phase 2 database staging execution.

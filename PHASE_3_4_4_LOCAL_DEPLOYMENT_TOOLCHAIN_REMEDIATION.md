# GMA Results Portal - Phase 3.4.4 Local Deployment Toolchain Remediation

**Prepared:** 18 December 2026
**Scope:** Local toolchain remediation, isolated local migration verification, and source compatibility review. No hosted Supabase project was linked or changed.

## 1. Executive summary

Docker Desktop 4.103.0 and its Linux engine 29.10.2 are now healthy. Docker Desktop was added to the persistent user `PATH`. Supabase CLI 3.7.0 is working through npm.

A dedicated isolated workspace was created at `C:\Users\thula\gma-baseline-isolated-test`. It contains only the baseline forward migration and an isolated `supabase/config.jsonc`. The configuration was updated in the isolated workspace only to expose `gma_private` to PostgREST. No remote staging or production project is represented by that configuration.

Important: the local isolated stack start auto-applied the sole baseline migration when `supabase start` initialized the database. This occurred without the explicit local-test approval gate described in the task. No remote database was affected. The result is recorded as an isolated execution incident, not as formal baseline release approval.

The isolated baseline schema passed catalog verification:

- 24 public tables
- 4 `gma_private` tables
- 26 public routines
- 5 `gma_private` routines
- 84 public indexes
- 200 public constraints
- 24 public tables with RLS enabled
- 24 public tables with force-RLS enabled
- 40 public RLS policies
- Exactly 1 baseline migration-history record
- `pgcrypto` installed in `extensions`
- No anonymous table privileges in `public` or `gma_private`

The application TypeScript check passed and the Vite production build passed. Build warnings remain for Vite native config loading and bundle size.

Staging deployment is still NOT READY. Recovery is not proven, the baseline remains DO NOT RUN, and independent release approval is absent.

## 2. Environment inventory

| Item | Result | Status |
|---|---|---|
| Windows | Windows 11 Home Single Language, build 26300 | **VERIFIED** |
| PowerShell | 5.1.26100.10068 | **VERIFIED** |
| Bun | 1.4.5 | **VERIFIED** |
| Node.js | 24.19.0 | **VERIFIED** |
| npm | 11.17.0 | **VERIFIED** |
| Supabase CLI | 3.7.0 | **VERIFIED** |
| Docker Desktop | 4.103.0 | **VERIFIED** |
| Docker Linux engine | 29.10.2 | **VERIFIED** |
| PostgreSQL | 17.12 client/server executables and Running Windows service | **VERIFIED** |
| Application disk free space | 615.7 GB | **VERIFIED** |
| Actual project workspace | `C:\Users\thula\Downloads\growing-minds-academy-—-results-portal` | **VERIFIED** |
| Isolated test workspace | `C:\Users\thula\gma-baseline-isolated-test` | **VERIFIED** |

## 3. Root causes of toolchain problems

1. Docker Desktop was installed but Docker's executable directory was absent from the persistent user `PATH`.
2. WSL 2 was initially absent, preventing the Docker Desktop WSL Linux engine from starting.
3. Docker Desktop was then installed successfully and is now running with a healthy Linux engine.
4. Supabase CLI 3.7.0 was not globally available, so it was verified and run through `npx --yes supabase@latest`.
5. PostgreSQL executables were installed but not persistent on `PATH`; direct full-path validation worked.
6. The actual project had no existing Supabase CLI `config.*` file.
7. The dedicated isolated workspace initially exposed only `public` and `graphql_public`; this omitted `gma_private`, which Edge Functions require.
8. The isolated database port `54322` was initially occupied by a previous temporary local stack, so that prior stack was stopped before starting the dedicated stack.

No remote project credentials or project link were created.

## 4. Configuration changes made

### Actual project

No file in the actual GMA project was modified. No Supabase project configuration was initialized in the actual workspace.

### Isolated workspace

The isolated `supabase/config.jsonc` was generated during the earlier setup. One temporary-only configuration change was made:

- Added `gma_private` to `api.schemas`.
- Result: `["public", "graphql_public", "gma_private"]`.

The isolated configuration's `project_id` is `gma-baseline-isolated-test`. Its database, API, Studio, and mail ports are local-only.

The Docker executable directory was added to the persistent user `PATH`:

`C:\Program Files\Docker\Docker\resources\bin`

No system-wide Docker settings, WSL feature states, Windows security controls, remote project settings, secrets, or environment variables were changed.

## 5. Docker/PATH remediation

Verified Docker client/server result:

- Docker client 29.10.2
- Docker API 1.57
- Docker Desktop 4.103.0
- Linux engine 29.10.2
- Docker Desktop containers started successfully

The dedicated stack produced healthy containers for database, API, Studio, Auth, Realtime, Storage, Edge Runtime, and related services.

The Docker CLI is now discoverable in a persistent user `PATH`. A new shell can verify it with:

```powershell
docker --version
docker version
```

## 6. Migration inventory and integrity

Actual migration files:

| File | Bytes | SHA-256 | Classification |
|---|---:|---|---|
| `202611230001_gma_production_core_v2.sql` | 113445 | `CF1A486874B5FB984A8EF4428512EF4DC972E2DE9B58E41E45E1265678C94064` | Baseline forward migration |
| `202611230001_gma_production_core_v2.down.sql` | 4627 | `2779FD8163653E60859107FD4CCB4732065DFD167AE0481B6C2570C85249E336` | Destructive rollback only |
| `202612170001_parent_pin_atomic_verification.sql` | 8881 | `06335351DC52058E2506DF971C0C687BA1C12AFBFA25F6F723208B98E57D8735` | Later forward migration |
| `202612170001_parent_pin_atomic_verification.down.sql` | 7753 | `AEDEA4973A9D47F58E66EFBAA9F0EC5EF750268A93697F21414F26E4606A34E5` | PIN rollback only |

The isolated workspace contained only:

`202611230001_gma_production_core_v2.sql`

The isolated copy matched the original SHA-256 exactly.

The baseline and Parent PIN migrations have different migration versions and do not have a duplicate forward version. The rollback files share the baseline/PIN prefixes but must not be supplied to forward discovery or executed as migrations.

## 7. Isolated local workflow

### Commands used

Persistent Docker `PATH`:

```powershell
$dockerBin = "C:\Program Files\Docker\Docker\resources\bin"
[Environment]::SetEnvironmentVariable(
  "Path",
  (([Environment]::GetEnvironmentVariable("Path", "User") -split ";" | Where-Object { $_ }) + $dockerBin -join ";"),
  "User"
)
```

Start the isolated stack:

```powershell
$env:PATH = "C:\Program Files\Docker\Docker\resources\bin;" + $env:PATH
Set-Location "C:\Users\thula\gma-baseline-isolated-test"
npx --yes supabase@latest start
```

Verify migration history:

```powershell
npx --yes supabase@latest migration list
```

Stop the isolated stack:

```powershell
npx --yes supabase@latest stop
```

No `supabase link`, `supabase db push`, `supabase migration repair`, remote migration, or hosted database command was run.

### Approval and execution incident

The task requested explicit owner approval before applying the baseline locally. The dedicated `supabase start` command auto-applied the only migration in the isolated workspace. Therefore, this isolated application happened without that approval gate.

No remote data or project resource was affected. The result must not be described as formal baseline release approval.

The baseline source remains marked **DO NOT RUN**. No migration SQL or rollback SQL was edited.

### Migration result

`migration list` reported:

- Local: `202611230001`
- Remote/local target: local stack
- Exactly one migration record

This was verified against local PostgreSQL rather than the remote staging project.

## 8. Schema verification checklist

Read-only SQL catalog verification returned:

| Check | Result |
|---|---|
| Public tables | 24 |
| `gma_private` tables | 4 |
| Public routines | 26 |
| `gma_private` routines | 5 |
| Public indexes | 84 |
| Public constraints | 200 |
| Public RLS enabled | 24 |
| Public RLS forced | 24 |
| Public policies | 40 |
| Baseline migration history record | 1 |
| `pgcrypto` in `extensions` | 1 |
| Anonymous public table grants | 0 |
| Anonymous `gma_private` table grants | 0 |
| Authenticated public table grant rows | 69 |
| `service_role` `gma_private` table grant rows | 28 |
| `auth.users` relation | Present |
| `auth.sessions` relation | Present |
| `storage.objects` relation | Present |
| `vault.secrets` relation | Present |

The local stack was target-checked:

- `linked_project = null`
- Local database port: `127.0.0.1:54322`
- Local API port: `127.0.0.1:54321`
- Local Studio port: `127.0.0.1:54323`
- No staging or production ref appeared in the isolated configuration

The isolated stack was stopped after verification. Migration history remained on the backed-up local stack state, not on any hosted project.

## 9. Baseline SQL security review

The baseline source contains no top-level `DROP`, `TRUNCATE`, or managed-schema `ALTER` statement.

Reviewed concerns:

- Creates `extensions` if absent and requests `pgcrypto` in `extensions`.
- Creates `gma_private`.
- Defines 24 public academic/workflow tables and 4 private credential/rate-limit/bootstrap tables.
- Enables and forces RLS on all public tables.
- Revokes public table, sequence, and function privileges before explicit authenticated/service_role grants.
- Restricts `gma_private` table access and anonymous/authenticated access.
- References `auth.users` for staff/learner-adjacent identities.
- References `auth.sessions` in `gma_private.revoke_auth_user_sessions(uuid)`.
- The function deletes `auth.sessions` only when explicitly invoked; it was not invoked during migration or verification.
- Contains no DML against `storage`, `vault`, or existing Storage/Vault objects.
- No migration-time operation was found that creates or deletes Auth users.
- Function definitions contain INSERT/UPDATE/DELETE bodies that execute only when the functions are called.
- No explicit object owner change was found.

The companion down migration is destructive: it drops GMA public/private tables, functions, and `gma_private`. It must not be used as live recovery or rollback after local/remote data exists.

## 10. Application compatibility findings

Source compatibility evidence:

- TypeScript validation passed.
- Vite production build passed.
- Supabase RPC calls in the application use the baseline's `gma_*` function names.
- Edge Functions call `gma_private` for PIN verification, PIN setting, PIN changes, session revision/rate limiting, and staff identity operations.
- The repository's Supabase repository calls public tables included in the baseline, including learners, academic terms, subject results, submissions, report snapshots, and workflow tables.
- Parent published-results access uses remote snapshot/report-card paths.
- Attendance and offline synchronization use the application's IndexedDB/offline queue plus remote repository boundaries.
- The isolated config now exposes `gma_private`, matching the Edge Function `.schema('gma_private')` calls.

Remaining live compatibility items:

- Edge Functions were not deployed locally.
- Function secrets were not configured in the local environment.
- No synthetic staff, learner, mark, submission, approval, publication, or parent login flow was executed.
- The actual GMA workspace has no `supabase/config.*` file, so staging must maintain explicit hosted PostgREST exposure for `gma_private` if it is enabled through project configuration.
- The offline synchronization implementation may depend on remote repository method parity, but source-level call names and table names are structurally aligned.
- Build warnings remain for Vite native config loading and a single JavaScript chunk over 500 KB.

## 11. Recovery limitations

No complete staging recovery solution was proven in this phase.

- A SQL dump is not a complete project backup.
- Auth user/identity/session recovery was not rehearsed.
- Storage metadata and actual stored objects were not exported or restored.
- Vault encryption recovery and project-root-key handling were not tested.
- Project/Auth settings, API keys, Edge Functions, Realtime settings, database settings, and integrations require separate preservation.
- The Free-plan staging project has no demonstrated restorable project backup.
- The destructive baseline down migration cannot serve as data-preserving recovery.

The local isolated database is disposable and does not constitute recovery evidence for staging.

## 12. Outstanding security and release blockers

1. Independent baseline release approval is absent.
2. The baseline file remains marked DO NOT RUN.
3. The isolated baseline was applied without the intended explicit approval gate.
4. Complete staging/Auth/Storage/Vault/configuration recovery is not proven.
5. Live Edge Functions and secrets are not deployed/tested for this baseline.
6. Synthetic end-to-end staff/teacher/headteacher/admin/parent workflows remain unverified.
7. Migration/rollback naming and `.down.sql` discovery should be resolved before using the repository directory as a staged package.
8. The Parent PIN forward migration remains unapplied and must not be included before it is separately authorized.

## 13. READY / NOT READY for isolated local testing

**READY — toolchain and isolated schema testing are operational.**

The Docker engine and Supabase CLI work. Docker Desktop is on the persistent user `PATH`. The dedicated local stack starts and stays separate from any hosted project. The baseline migration was applied locally and the schema was catalog-verified. The local stack was stopped cleanly.

Limitations:

- The baseline was applied before explicit approval, so its release status is still not approved.
- Live Edge Function and user-workflow testing has not been performed.

## 14. READY / NOT READY for staging deployment

**NOT READY — staging deployment is blocked.**

No hosted staging migration may be run until:

- Independent baseline release approval is documented.
- The baseline DO NOT RUN warning is formally resolved.
- Exact-one-migration CLI packaging is proven.
- A complete restorable staging recovery boundary is established and verified.
- Hosted configuration for `gma_private`, Edge Functions, secrets, Auth, Storage, and project settings is separately reviewed.
- Synthetic end-to-end workflows are approved and tested.

No staging or production deployment occurred in this phase.

## 15. Commands actually executed

Executed locally:

- Docker client and engine version checks
- Docker Desktop install/start
- Persistent user `PATH` update
- Supabase CLI 3.7.0 version/help checks
- Isolated Supabase project initialization
- Isolated baseline SHA-256 verification
- `supabase start` in the dedicated isolated workspace
- `supabase migration list`
- Read-only local PostgreSQL catalog queries
- `supabase stop`
- `bun run lint`
- `bun run build`

Not executed:

- No `supabase link`
- No remote `db push`
- No hosted migration
- No hosted SQL write
- No migration repair
- No PIN forward migration
- No rollback migration
- No Edge Function deployment
- No hosted settings, secret, Auth, Storage, or Vault change
- No production project access


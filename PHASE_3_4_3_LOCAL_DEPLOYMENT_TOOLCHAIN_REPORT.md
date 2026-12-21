# GMA Results Portal - Phase 3.4.3 Local Deployment Toolchain Report

**Prepared:** 18 December 2026
**Decision:** **BLOCKED - local Supabase runtime is not ready**
**Scope:** Local environment inspection and safe toolchain preparation only. No remote Supabase command, migration, SQL write, Edge Function deployment, secret change, or project configuration change was performed.

## 1. Executive summary

The local machine has sufficient disk capacity and modern Bun/Node.js runtimes. PostgreSQL 17.12 client/server executables and a PostgreSQL 17 service are present.

Docker Desktop 4.103.0 and Docker CLI 29.10.2 were installed successfully through the official Microsoft WinGet package. Docker Desktop is not yet functional: its installed WSL 2 backend cannot start because WSL is not installed, and elevated Windows feature approval is required.

Supabase CLI 3.7.0 was successfully downloaded and executed through the official npm package runner. It displayed help successfully and initialized an isolated temporary local project under the session workspace. No remote Supabase project was linked or contacted.

The required isolated local Supabase stack could not start because Docker is not on the usable CLI `PATH` and the Docker Linux engine is unavailable. PostgreSQL migration discovery could not be validated against a running local Supabase database.

## 2. Operating system and environment

| Item | Observed result | Status |
|---|---|---|
| Operating system | Microsoft Windows 11 Home Single Language 10.0.26300 | **VERIFIED** |
| PowerShell | 5.1.26100.10068 | **VERIFIED** |
| Architecture | X64 | **VERIFIED** |
| Bun | 1.4.5 | **VERIFIED** |
| Node.js | 24.19.0 | **VERIFIED** |
| npm | 11.17.0 | **VERIFIED** |
| Available C: drive space | 615.7 GB free | **VERIFIED** |
| Hardware virtualization visible | `HyperVisorPresent=True` | **VERIFIED** |
| WSL status | WSL is not installed | **BLOCKED** |

## 3. Installed tools and versions

| Tool | Result | Evidence |
|---|---|---|
| Supabase CLI | 3.7.0 | Executed with `npx --yes supabase@latest --version` |
| Docker Desktop | 4.103.0 | Winget package installed; executable FileVersion 4.103.0.249122 |
| Docker CLI | 29.10.2 | Direct Docker executable reports Engine Community 29.10.2 |
| PostgreSQL client | 17.12 | `C:\Program Files\PostgreSQL\17\bin\psql.exe --version` |
| PostgreSQL server executable | 17.12 | `C:\Program Files\PostgreSQL\17\bin\postgres.exe --version` |
| PostgreSQL Windows service | Running | `postgresql-x64-17` reported Running / Automatic |
| `pg_ctl` | 17.12 | Executable present at `C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe` |
| Scoop | Not installed | Scoop is optional; official npm CLI and Winget Docker paths were used |

Docker Desktop was installed at:

`C:\Program Files\Docker\Docker\Docker Desktop.exe`

The Docker CLI is present at:

`C:\Program Files\Docker\Docker\resources\bin\docker.exe`

PostgreSQL executables are present but are not in the persistent machine `PATH`. They can be invoked by full path or added to the process `PATH` for a command session.

## 4. Missing tools and installation outcomes

| Requirement | Outcome | Status |
|---|---|---|
| Supabase CLI | Installed and runnable through `npx supabase` with CLI 3.7.0 | **VERIFIED** |
| Docker Desktop | Successfully installed through official Microsoft WinGet package | **VERIFIED - INSTALLATION ONLY** |
| Docker Engine | Installed but unusable; Linux/WSL engine has not started | **BLOCKED** |
| WSL 2 | Not installed; Docker log reports `The Windows Subsystem for Linux is not installed` | **BLOCKED - ADMIN APPROVAL REQUIRED** |
| Virtual Machine Platform / Windows virtualization features | State could not be modified or verified because elevation was not granted | **NOT VERIFIED - ADMIN APPROVAL REQUIRED** |
| PostgreSQL client/server | Installed and available by direct path; standalone service is running | **PARTIALLY VERIFIED** |
| Persistent Docker PATH entry | Docker CLI is not on the persistent user `PATH` | **NOT VERIFIED** |

Docker Desktop installation used the official WSL 2 backend. No system feature was enabled, no Windows security control was disabled, and no Docker settings for remote credentials or registry access were changed.

## 5. Docker Engine verification

The Docker CLI executable reports Docker 29.10.2, but engine startup failed:

- Docker Desktop process starts.
- `com.docker.backend` processes start.
- `com.docker.service` is Stopped / Manual.
- Docker Desktop log explicitly reports WSL is not installed.
- Docker Desktop log records an engine type of `wsl2`.
- Direct `docker version` reports a valid client but fails to connect to `npipe:////./pipe/dockerDesktopLinuxEngine`.
- Local Supabase status reports `docker: command not found` unless the Docker executable directory is supplied in the command `PATH`.

This means Docker Desktop installation is complete, but the engine is not operational.

Administrator approval may be required to enable WSL 2, Virtual Machine Platform, and/or virtualization features and to start the Docker service. A system restart may be necessary. No elevated feature change was attempted.

## 6. PostgreSQL connectivity verification

Verified:

- PostgreSQL 17.12 client and server executables are installed.
- PostgreSQL Windows service `postgresql-x64-17` is Running / Automatic.
- `psql.exe --version` returns PostgreSQL 17.12.
- `psql` can be found using a process-only `PATH` update.

Not verified:

- SQL login connectivity on port 5432. A read-only `SELECT 1` connection attempt returned `no password supplied`.
- No database password was requested or stored.
- Standalone PostgreSQL `pg_ctl status` using the installed default data path was not applicable to the Windows service-managed cluster.

No SQL write was executed. Local Supabase's own PostgreSQL port `127.0.0.1:54322` refused connections because Docker/Supabase had not started.

## 7. Supabase CLI verification

The CLI was executed through the official npm package runner:

- `npx --yes supabase@latest --version` returned 3.7.0.
- `npx supabase --help` completed and listed local and remote commands.
- No `supabase login`, `supabase link`, `supabase whoami`, or remote `db` command was run.
- An isolated temporary project was initialized with `npx supabase init`.
- The temporary project contains `supabase/config.jsonc`.
- The temporary project is outside the application repository and outside the staging/production project.

CLI status in the temporary project reported Docker missing because Docker was not on `PATH`.

Migration discovery:

- `supabase migration list` resolved a local target at `127.0.0.1:54322`.
- It could not connect to the local PostgreSQL database because the local stack was not running.
- It did not apply or inspect a remote project.

## 8. Local Supabase startup results

The isolated temporary project is at:

`C:\Users\thula\.copilot\session-state\29d139f5-af45-4134-8510-fb4173b11211\files\gma-phase343-local`

Startup was not completed:

- `supabase status` could not inspect container health because Docker was missing from `PATH`.
- After Docker Desktop startup, direct Docker reported a missing Linux engine pipe.
- `supabase start` was not run because Docker's usable engine was unavailable.
- Local PostgreSQL port 54322 is not listening.

No baseline or PIN migration was executed.

## 9. Migration file inventory

| File | Size bytes | SHA-256 | Status |
|---|---:|---|---|
| `202611230001_gma_production_core_v2.sql` | 113445 | `CF1A486874B5FB984A8EF4428512EF4DC972E2DE9B58E41E45E1265678C94064` | Baseline exists; header remains DO NOT RUN |
| `202611230001_gma_production_core_v2.down.sql` | 4627 | `2779FD8163653E60859107FD4CCB4732065DFD167AE0481B6C2570C85249E336` | Companion down file present |
| `202612170001_parent_pin_atomic_verification.sql` | 8881 | `06335351DC52058E2506DF971C0C687BA1C12AFBFA25F6F723208B98E57D8735` | PIN forward migration exists; not included |
| `202612170001_parent_pin_atomic_verification.down.sql` | 7753 | `AEDEA4973A9D47F58E66EFBAA9F0EC5EF750268A93697F21414F26E4606A34E5` | Companion down file present |

The baseline header was read and still says:

`PHASE 1 REMEDIATION CANDIDATE - FOR INDEPENDENT REVIEW ONLY (DO NOT RUN)`

The PIN migration header requires the baseline or equivalent migration to already be applied and explicitly says not to execute without authorization.

No migration file was edited or copied into the application repository.

## 10. Errors and unresolved dependencies

1. WSL 2 is not installed.
2. Docker Desktop cannot start the Linux engine without WSL or an approved Docker VMM/virtualization configuration.
3. Docker Desktop's service is stopped.
4. Docker Desktop and Docker CLI paths are not persistently in `PATH`.
5. Elevated approval is required to inspect/enable Windows virtualization features and may be required for WSL installation and a restart.
6. Standalone PostgreSQL service authentication requires credentials that are not available in this toolchain phase.
7. No local Supabase stack is running.

## 11. Environment readiness

| Acceptance criterion | Result |
|---|---|
| Required local tools are installed and functional | **PARTIALLY VERIFIED** |
| Docker Engine works | **BLOCKED** |
| Local PostgreSQL connectivity is verified | **PARTIALLY VERIFIED** |
| Local Supabase can start independently | **BLOCKED** |
| Migration files inventoried | **VERIFIED** |
| No remote project modified | **VERIFIED** |
| Phase 3.4.4 can begin | **NOT YET** |

## 12. Recommended next phase

Before Phase 3.4.4:

1. Obtain owner approval for WSL 2/Virtual Machine Platform or Docker VMM setup if elevated Windows changes are needed.
2. If required, run `wsl --install` or the approved Docker Desktop setup path, then restart Windows.
3. Start Docker Desktop and verify `docker version` returns both client and server information.
4. Add the Docker executable directory to the persistent user `PATH` if the CLI should discover Docker consistently.
5. Run `npx supabase start` only in the isolated temporary project and verify local service health and PostgreSQL port `54322`.
6. Do not initialize or modify the application repository's Supabase configuration for this phase.
7. Do not run any migration until exact-one-migration package validation is separately authorized.

**Deployment toolchain readiness decision: BLOCKED.** Docker Desktop is installed, and Supabase CLI/PostgreSQL tooling are available, but the local Docker/Supabase runtime is not operational and the baseline migration remains unauthorized.


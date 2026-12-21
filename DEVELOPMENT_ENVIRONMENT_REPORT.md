# GMA Development Environment Report

**Date:** 17 December 2026

**Scope:** Runtime requirements, dependency restoration, environment variables, Windows setup, validation commands and known blockers.

**Restriction status:** No database schema or migration changes were made. No production/staging connection was made. No remote academic module flag was changed.

## 1. Current environment

| Item | Observed state |
|---|---|
| Operating system | Windows |
| Node.js | `v24.19.0` installed |
| npm | `11.17.0` installed |
| Bun | **Not installed or not available on `PATH`** |
| Existing lockfile | `bun.lock` only |
| Other package-manager locks | None found (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`) |
| Installed dependencies | `node_modules` absent |
| Runtime pin file | No `.bun-version`, `.nvmrc`, `.tool-versions`, `volta.json`, or package `engines` field |

## 2. Bun and Node requirements

### Bun

The project does not record an exact Bun version. `bun.lock` declares:

- `lockfileVersion: 2`
- `configVersion: 1`

This is a text-format Bun lockfile. It must be used by a Bun release that supports `bun.lock` format version 2.

**Recommended environment-preparation choice — not a project upgrade:** install a current stable Bun release with text `bun.lock` support. Do not install a Bun release that can only read `bun.lockb`, and do not regenerate the lockfile merely to make a different Bun version run.

Because the repository does not pin an exact version, the administrator/developer should record the installed Bun version after setup and add a `.bun-version` pin only as a separate, reviewed environment change.

### Node.js

Node.js is not the lockfile authority, but Vite and npm tooling require a supported Node runtime.

- Observed Node `24.19.0` is a modern Node release and should be suitable for the current package versions.
- Node `20.19+` or `22.12+` is the conventional compatibility floor for current Vite releases.
- The exact minimum is not encoded in `package.json`; it should be confirmed from the installed Vite package's `engines` metadata after dependencies are restored.

## 3. Dependency restoration result

Dependency restoration was **not attempted** because Bun was unavailable.

The correct Bun command is:

```powershell
bun install --frozen-lockfile
```

Do not use `npm install`, `npm ci`, or `bun update` for the initial restoration. There is no npm lockfile, and npm cannot restore this project deterministically from `bun.lock`.

Do not use `bun install --force`, update packages, or regenerate `bun.lock` as part of restoration.

## 4. Windows installation guide

### Option A: official Bun installer

From PowerShell:

```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

Close and reopen the terminal after installation, then verify:

```powershell
bun --version
bunx --version
```

If `bun` is still unavailable, add its installation directory to `PATH`. Bun commonly installs to the user's `.bun\bin` directory.

### Option B: package-manager installation

If organisation policy requires a package manager, use Scoop or Winget if available:

```powershell
winget install Oven-sh.Bun
```

or:

```powershell
scoop install bun
```

Package-manager availability and the resulting Bun version vary by host configuration. Verify the installed version and text-lock support before restoring dependencies.

### Node fallback

Node/npm are available for Vite and TypeScript work only after dependencies are restored. They must not replace Bun as the lockfile installation authority unless the team deliberately adopts and commits an npm lockfile.

```powershell
node --version
npm --version
```

## 5. Restore and verify dependencies

From the repository root:

```powershell
bun install --frozen-lockfile
bun pm ls
```

Review the restored dependency tree for:

- Unexpected package additions.
- Missing native packages.
- Lockfile modification.
- Vite/esbuild platform-package installation failures.
- React 19 and TypeScript 7 compatibility.

The frozen install must not change `package.json` or `bun.lock`.

## 6. Required environment variables

No real values should be placed in this report or committed to source control.

### Browser variables

| Variable | Purpose | Required |
|---|---|---|
| `VITE_SUPABASE_URL` | Browser Supabase project URL | Required for remote mode |
| `VITE_SUPABASE_ANON_KEY` | Browser publishable/anon key | Required for remote mode |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Optional alias for the browser publishable key | Optional fallback |
| `DISABLE_HMR` | Disables Vite HMR/watch mode when `true` | Optional; local development |

Browser variables are bundled into frontend output. They must never contain a service-role key or private secret.

### Supabase Edge Function secrets

| Variable | Purpose | Required |
|---|---|---|
| `SUPABASE_URL` | Supabase project URL | Required by Edge Functions |
| `SUPABASE_ANON_KEY` | Supabase public/anon key | Required by Edge Functions |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only privileged key | Required by the admin Edge Function client; secret |
| `GMA_BOOTSTRAP_SECRET` | One-time first-administrator bootstrap credential | Required for bootstrap |
| `GMA_PARENT_SESSION_SECRET` | HMAC key for short-lived parent session tokens | Required; secret |
| `GMA_ALLOWED_ORIGINS` | Exact comma-separated CORS origins | Required for browser Edge Function calls |
| `GMA_INTERNAL_AUTH_DOMAIN` | Internal staff Supabase Auth email domain | Optional default exists |
| `GMA_DEFAULT_SCHOOL_NAME` | Default school name used during bootstrap | Optional default exists |
| `GMA_TRUSTED_PROXY_IP_HEADER` | Explicit trusted proxy header name for client-IP rate-limit buckets | Deployment must set this only after confirming the platform overwrites/controls the selected header |

Configure Edge Function secrets through the Supabase CLI or hosted project secret configuration. Do not place service-role or private values in `.env`, `.env.local`, or `VITE_*` variables.

### Optional staging test variables

These are read by `tests/staging_live_integration.test.ts`:

| Variable | Purpose | Required |
|---|---|---|
| `STAGING_SUPABASE_URL` | Staging-only project URL | Live staging test |
| `STAGING_SUPABASE_ANON_KEY` | Staging-only anon/publishable key | Live staging test |
| `STAGING_BOOTSTRAP_SECRET` | Staging bootstrap credential | Optional depending on test flow |
| `STAGING_ADMIN_USERNAME` | Staging test administrator username | Optional default exists |
| `STAGING_ADMIN_PASSWORD` | Staging test administrator password | Required for workflow tests |
| `STAGING_TEST_ORIGIN` | Origin expected by staging CORS | Optional default |
| `STAGING_RUN_DESTRUCTIVE` | Opt-in for destructive live workflow test | Keep unset/`false` |

The live staging suite must not be run with `STAGING_RUN_DESTRUCTIVE=true` until separately approved in an isolated staging environment.

### Unconfirmed README reference

The README mentions `GEMINI_API_KEY`, but no application source reference was found for that variable. It is not a confirmed requirement for this repository and should not be invented or configured until the feature that consumes it is identified.

## 7. Local environment file

Use `.env.local` only for browser-safe local values:

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
DISABLE_HMR=false
```

Do not commit populated `.env.local` files or real credentials.

For a dependency-only local build and static UI validation, VITE Supabase variables may be absent if the application supports local fallback, but remote mode and live tests require valid staging values.

## 8. Validation commands

After dependency restoration:

### Development server

```powershell
bun run dev
```

### Lint / TypeScript validation

The package defines `lint` as `tsc --noEmit`.

```powershell
bun run lint
```

Equivalent direct validation:

```powershell
bunx tsc --noEmit
```

### Production build

```powershell
bun run build
```

Equivalent:

```powershell
bunx vite build
```

### Automated tests

There is no package `test` script. Run the existing Bun test suites directly:

```powershell
bun test tests/phase1_security_integrity.test.ts
bun test tests/phase2_remote_integration.test.ts
bun test tests/phase15_remediation.test.ts
bun test tests/staging_live_integration.test.ts
```

The staging live suite is opt-in and must use staging-only variables. Do not set `STAGING_RUN_DESTRUCTIVE=true`.

The dependencies in the existing test files include Bun's test runner and `@supabase/supabase-js`; those dependencies must be restored before test execution.

## 9. Missing dependencies and compatibility issues

### Missing now

- Bun executable.
- `node_modules`.
- Restored Vite, TypeScript, React, Supabase, Tailwind and test dependencies.
- No executed lint/build/test evidence.

### Compatibility concerns to verify after installation

- `typescript`: `^7.0.2` is unusually/newer than the Node `@types` major line and must be confirmed by a real TypeScript validation run.
- `vite`: `^8.3.0` must be validated against Node `24.19.0` and the installed Vite engine requirements.
- `react`: `^19.0.1` and `react-dom`: `^19.0.1` should be restored as exact locked resolutions from `bun.lock`.
- `@supabase/supabase-js`: `^2.119.2` should be verified through the Bun test shim and Edge Function compatibility.
- `@tailwindcss/vite`: `^4.3.3` should be validated with the Vite build.
- TypeScript tests are excluded from `tsconfig.json`; their behavior must be checked directly with Bun test.
- The project has no test script or CI command in `package.json`.
- `express` and `@google/genai` are declared, but source usage should be reviewed separately; they must not trigger package changes during this runtime-preparation task.

## 10. Test evidence status

The following have **not been executed**:

- Dependency restoration.
- `bun run lint`.
- `bunx tsc --noEmit`.
- `bun run build`.
- Bun unit/integration suites.
- Live staging integration.

No success claim is made.

## 11. Recommended preparation sequence

1. Install Bun and confirm the installed version on Windows.
2. Add a reviewed Bun version pin after compatibility is confirmed, if the team adopts Bun.
3. Restore dependencies with `bun install --frozen-lockfile`.
4. Confirm `package.json` and `bun.lock` remain unchanged.
5. Run `bun run lint`.
6. Run `bun run build`.
7. Run local mocked Bun tests.
8. Do not run live or destructive staging tests until a staging environment and approved test credentials are supplied.
9. Do not enable remote academic modules or connect to production.

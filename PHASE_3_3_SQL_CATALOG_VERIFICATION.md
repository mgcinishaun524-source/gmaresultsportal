# GMA Results Portal - Phase 3.3 SQL Catalog Verification

**Date:** 18 December 2026

**Project:** `GMA_Results_Portal_Staging`

**Project reference:** `tvcornjotpavlgfnapvk`

**Region:** `ap-southeast-2`

**Scope:** Read-only SQL catalog verification only. No migration or database write was executed.

## 1. Executive result

Phase 3.3 catalog verification was completed through the authenticated SQL Editor for the owner-confirmed staging project. The project name and reference matched `GMA_Results_Portal_Staging` and `tvcornjotpavlgfnapvk`.

Only SELECT statements against PostgreSQL catalogs and information schema were executed. No application rows were queried, and no migration, deployment, or remote configuration change was made.

**Status: VERIFIED for catalog inventory; NOT VERIFIED for contents of existing Auth, Storage, or Vault data.**

The catalog shows no GMA application schema or objects: `gma_private` and `supabase_migrations` are absent; `public` contains no tables; and no application functions, policies, grants, indexes, or constraints were found in `public` or `gma_private`. Supabase-managed schemas and tables do exist. Previously observed Auth users must be preserved.

## 2. Verified dashboard facts

| Check | Status | Evidence |
|---|---|---|
| Project identity | VERIFIED | Dashboard name and reference match |
| Region | VERIFIED | `ap-southeast-2` / Oceania Sydney |
| Public tables | VERIFIED empty in table editor | Public schema says no tables created |
| Migration history | VERIFIED empty in migration page | Page requests the first migration |
| `pgcrypto` | VERIFIED enabled | Extensions page shows `pgcrypto` 1.3 |
| Auth users | VERIFIED partially | Auth Users view reports approximately 10 users |
| Edge Functions | VERIFIED empty | Functions page shows no deployed function inventory |

The SQL Editor displayed the selected branch as `main Production` within the owner-confirmed staging project. This label does not change the project reference, but the owner should confirm the branch context again before authorizing any write.

## 3. Required catalog queries

The following query set was prepared for read-only execution. Relevant catalog checks were executed on 18 December 2026; actual results are recorded in Section 3.15. The Student ID duplicate query was not run because `public.learners` does not exist.

### 3.1 Non-system schemas

```sql
SELECT n.nspname AS schema_name
FROM pg_catalog.pg_namespace n
WHERE n.nspname NOT LIKE 'pg_%'
  AND n.nspname <> 'information_schema'
ORDER BY n.nspname;
```

### 3.2 Application tables and columns

```sql
SELECT table_schema, table_name, column_name, ordinal_position,
       data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY table_schema, table_name, ordinal_position;
```

### 3.3 Private GMA schema

```sql
SELECT EXISTS (
  SELECT 1
  FROM pg_catalog.pg_namespace
  WHERE nspname = 'gma_private'
) AS gma_private_exists;
```

### 3.4 Migration tracking

```sql
SELECT schemaname, tablename
FROM pg_catalog.pg_tables
WHERE schemaname IN ('supabase_migrations', 'storage', 'auth')
ORDER BY schemaname, tablename;
```

### 3.5 Migration records

```sql
SELECT *
FROM supabase_migrations.schema_migrations
ORDER BY version;
```

If `supabase_migrations.schema_migrations` is unavailable, that table's absence or an access error must be reported instead.

### 3.6 Functions

```sql
SELECT n.nspname AS schema_name,
       p.proname AS function_name,
       pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_catalog.pg_get_function_result(p.oid) AS result_type,
       p.prosecdef AS security_definer
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT LIKE 'pg_%'
  AND n.nspname NOT IN ('information_schema')
ORDER BY n.nspname, p.proname, arguments;
```

### 3.7 RLS enablement

```sql
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r'
  AND n.nspname NOT LIKE 'pg_%'
ORDER BY n.nspname, c.relname;
```

### 3.8 RLS policies

```sql
SELECT schemaname, tablename, policyname,
       permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies
ORDER BY schemaname, tablename, policyname;
```

### 3.9 Table privileges

```sql
SELECT table_schema, table_name, grantee, privilege_type,
       is_grantable
FROM information_schema.table_privileges
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY table_schema, table_name, grantee, privilege_type;
```

### 3.10 Function privileges

```sql
SELECT routine_schema, routine_name, grantee, privilege_type,
       is_grantable
FROM information_schema.routine_privileges
WHERE routine_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY routine_schema, routine_name, grantee, privilege_type;
```

### 3.11 Indexes

```sql
SELECT schemaname, tablename, indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname NOT LIKE 'pg_%'
ORDER BY schemaname, tablename, indexname;
```

### 3.12 Constraints

```sql
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       con.conname AS constraint_name,
       con.contype AS constraint_type,
       pg_catalog.pg_get_constraintdef(con.oid, true) AS constraint_definition
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
ORDER BY n.nspname, c.relname, con.conname;
```

### 3.13 Extensions

```sql
SELECT e.extname AS extension_name,
       n.nspname AS extension_schema,
       e.extversion AS extension_version
FROM pg_catalog.pg_extension e
JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname;
```

### 3.14 Duplicate Student IDs

```sql
SELECT upper(btrim(student_id)) AS normalized_student_id,
       count(*) AS learner_count
FROM public.learners
GROUP BY upper(btrim(student_id))
HAVING count(*) > 1
ORDER BY normalized_student_id;
```

This query was not executed because the catalog confirmed that `public.learners` does not exist.

### 3.15 Actual SQL execution results (18 December 2026)

| Check | Actual result | Status |
|---|---|---|
| Non-system schemas | `auth`, `extensions`, `graphql`, `graphql_public`, `public`, `realtime`, `storage`, `vault` | VERIFIED |
| GMA private schema | `gma_private` absent from the complete non-system schema listing | VERIFIED |
| Application tables | No tables in `public`, `gma_private`, or `supabase_migrations`; the targeted `pg_tables` query returned 0 rows | VERIFIED |
| Supabase-managed table inventory | 41 tables total: `auth` 27, `realtime` 3, `storage` 10, `vault` 1; no base tables in `public`, `extensions`, `graphql`, or `graphql_public` | VERIFIED |
| Application columns | `information_schema.columns` returned 0 rows for `public` and `gma_private` | VERIFIED |
| Migration tracking | `to_regnamespace('supabase_migrations') = NULL`, `to_regclass('supabase_migrations.schema_migrations') = NULL`, migration table count `0` | VERIFIED |
| Application functions/signatures | No functions in `public` or `gma_private`; this includes no `verify_learner_pin`, `set_learner_pin`, or `change_learner_pin` | VERIFIED |
| RLS enablement | `auth`: 27 tables / 16 RLS-enabled / 0 forced; `realtime`: 3 / 1 / 0; `storage`: 10 / 10 / 0; `vault`: 1 / 0 / 0. No `public` or `gma_private` tables | VERIFIED |
| RLS policies | The non-system `pg_policies` query returned 0 rows | VERIFIED |
| Application table and function grants | Counts for `public`/`gma_private`: 0 table-grant rows and 0 function-grant rows | VERIFIED |
| Application indexes and constraints | Counts for `public`/`gma_private`: 0 indexes and 0 constraints | VERIFIED |
| Installed extensions | `pg_stat_statements` 1.11 (`extensions`), `pgcrypto` 1.3 (`extensions`), `plpgsql` 1.0 (`pg_catalog`), `supabase_vault` 0.3.2 (`vault`), `uuid-ossp` 1.1 (`extensions`) | VERIFIED |
| Duplicate Student IDs | Not checked; no `public.learners` table exists | NOT APPLICABLE |
| Existing Auth/Storage/Vault row data | No Auth/Storage/Vault row contents were queried. Dashboard previously showed approximately 10 Auth users; preserve them and any Storage/Vault data | NOT VERIFIED |

The function-signature and grant inventory above is scoped to the GMA application schemas (`public` and `gma_private`). Supabase-managed functions were not exhaustively enumerated because they are platform objects, not GMA migration objects.

## 4. Access and execution history

### 4.1 Previous attempt

The SQL editor was opened in VS Code's embedded Simple Browser.

The UI reported:

- "The editor is not accessible at this time."
- `Snippets no longer save automatically`.
- The editor value was reported as `E`.
- Query entry could not be verified as inserted.
- Run could not be confirmed as executed.

The attempted schema query was:

```sql
SELECT n.nspname AS schema_name
FROM pg_catalog.pg_namespace n
WHERE n.nspname NOT LIKE 'pg_%'
  AND n.nspname <> 'information_schema'
ORDER BY n.nspname;
```

No result rows were captured.

No read-only query was confirmed to have executed.

### 4.2 Successful access on 18 December 2026

After the owner shared the authenticated page, the SQL Editor showed:

- Project title: `GMA_Results_Portal_Staging`
- Project reference in the page URL: `tvcornjotpavlgfnapvk`
- SQL Editor selected database source: `Database`
- Selected project branch label: `main Production`

The SELECT-only checks in Section 3.15 were executed successfully and their result rows were observed in the SQL Editor. No credentials were requested or entered.

## 5. Inventory result

| Required check | Status | Evidence |
|---|---|---|
| Non-system schemas | VERIFIED | Exact schema list in Section 3.15 |
| Application tables/columns | VERIFIED empty | No `public` or `gma_private` tables or columns |
| `gma_private` existence | VERIFIED absent | Absent from non-system schema inventory |
| Migration tracking | VERIFIED absent | Migration namespace, relation, and table count are null/null/0 |
| GMA functions/signatures | VERIFIED absent | No routines in `public` or `gma_private` |
| RLS enablement/policies | VERIFIED | Platform-table counts recorded; no policies cataloged; no GMA tables |
| GMA table privileges | VERIFIED absent | Zero application table-grant rows |
| GMA function execution grants | VERIFIED absent | Zero application function-grant rows |
| GMA indexes/constraints | VERIFIED absent | Zero application indexes and constraints |
| Extensions | VERIFIED | Five extensions and versions recorded in Section 3.15 |
| Existing platform data | NOT VERIFIED | Auth/Storage/Vault rows were not queried; preserve all existing data |

## 6. Migration and fresh-baseline recommendation

The SQL catalog evidence confirms there are no GMA application objects or migration tracking schema in this project. The baseline source defines both `public` academic tables and the `gma_private` credential/rate-limit objects; the forward PIN migration alters and depends on `gma_private.learner_pin_credentials`, `public.learners`, and the baseline's PIN functions.

**Recommendation: the fresh baseline is the only migration path consistent with the currently observed application schema. It is not approved to run.**

- The forward migration is not suitable as a first migration: its prerequisite learner and credential tables are absent.
- Do not execute either candidate during this verification phase.
- Before any later migration, the owner must approve the exact project and branch, review the baseline and its effects on Supabase-managed objects, and preserve the existing Auth users and any Storage/Vault data.
- Confirm the dashboard's `main Production` branch label inside the staging project before authorizing any write.

## 7. Remaining blockers

- **REQUIRES OWNER APPROVAL:** any migration execution, including the fresh baseline.
- **REQUIRES OWNER APPROVAL:** confirm that the selected `main Production` branch label is the intended branch of the separate staging project before any write.
- Auth/Storage/Vault row data and stored files were intentionally not inspected; preserve them and determine their retention needs before considering a baseline.
- No Edge Functions were deployed in the prior dashboard inventory; deployment is outside this read-only phase.
- The duplicate Student ID preflight is not applicable until a `public.learners` table exists; never merge or delete users automatically.

## 8. Stop decision

**Stop after verification and report update.**

Only catalog SELECT statements were executed. No migration or database write was executed. No Auth user or other application row was read or modified. No Edge Function, secret, setting, or project configuration was changed.

The next safe step is owner review and explicit approval of the migration choice and staging branch. Do not share passwords, access tokens, or secret keys.

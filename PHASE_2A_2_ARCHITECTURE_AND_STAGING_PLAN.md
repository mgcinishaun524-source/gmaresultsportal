# GMA Results Portal - Phase 2A.2 Architecture & Staging Plan

**Scope:** Architecture investigation and planning only.

No database was contacted, no migration was executed, no Edge Function was deployed, no Supabase, staging or production configuration was changed, and remote academic modules remain disabled.

## 1. Executive summary

The repository contains a React/Vite frontend and Supabase SQL/Edge Function backend, but it does not contain a deployment manifest proving the public hosting, CDN/WAF, or gateway path in front of Supabase. The exact deployment platform and aggregate-ingress controls are therefore unknown.

The remaining architecture findings cannot be closed by repository edits alone:

- The trusted-proxy header is selected in application code, but ingress overwrite and header stripping require live hosting evidence.
- The database rate-limit table can grow through attacker-selected identities. Opportunistic cleanup limits cleanup work and stale-row retention, but it is not an aggregate abuse or storage-capacity control.
- The candidate migration is not evidence of a deployed migration, and duplicate Student IDs must be checked before the global uniqueness index is applied.
- Academic policy enforcement is partly source-correct and partly candidate-only or inconsistent, so staging must prove the actual database behavior.

**Recommended design:** retain the existing per-account/per-Student-ID/IP buckets, add a verified hosting-layer aggregate limit keyed by the ingress-observed source IP, add an independently scheduled bounded cleanup, and add rate-limit row-count alerting. Do not evict active records or route unknown identities into one shared fallback bucket.

**Phase 2B status: NOT READY.** Entry requires a selected, disposable staging project, an identified ingress path, and accepted architectural decisions for aggregate limiting and cleanup.

## 2. Hosting architecture findings

### Repository-evidenced deployment pieces

| Component | Repository evidence | Proven infrastructure |
|---|---|---|
| Frontend | Vite application, `package.json`, `dev`, `build` and `preview` scripts | Local build and local host only |
| Frontend deployment | AI Studio and README deployment text only | No Vercel, Netlify, Cloudflare, Docker, Kubernetes or static-host manifest |
| Database | Supabase SQL migration and Supabase JavaScript client | Supabase is intended, but no project-ref or deployed database is identified |
| Edge Functions | `supabase/functions/*/index.ts` and `_shared/supabaseAdmin.ts` | Supabase-hosted Edge Functions are the intended runtime; no Supabase CLI config or deployment history proves the deployed ingress |
| Secret configuration | `.env.example` and Edge Function `Deno.env` reads | Secret names are documented; no real secret value or deployment secret state exists |
| Aggregated ingress limiting | None identified | No repository manifest, WAF rule, CDN rule or gateway configuration can prove aggregate limiting |
| Scheduled cleanup | No scheduler or cron configuration identified | No independently scheduled database cleanup is proven |

The README's "AI Studio" deployment language is not evidence of the current public production ingress. The repository cannot establish whether requests pass through Supabase, an external proxy, a CDN/WAF, or the application host before reaching an Edge Function.

### Supabase request path

The source indicates:

```text
Browser
  -> public frontend deployment
  -> GMA allowed-origin check
  -> Supabase Edge Function
  -> private gma_private rate-limit table/RPC
  -> public/private Supabase SQL/ Auth
```

This path is only architectural. The actual network path must be confirmed by deployed ingress evidence.

## 3. Trusted proxy verification plan

### Source behavior

`GMA_TRUSTED_PROXY_IP_HEADER` is read only from server-side `Deno.env`. The resolver:

- Accepts only `cf-connecting-ip`, `x-real-ip`, or `x-forwarded-for`.
- Rejects missing settings, unsupported names and comma-separated configuration.
- Ignores alternate caller-controlled IP headers.
- Selects the rightmost `x-forwarded-for` value when that header is configured.
- Returns `unknown` for missing or malformed values.

Bootstrap refuses to proceed when the resolved IP is `unknown`.

This source behavior guarantees header allowlisting only. It does not prove that the hosting network overwrites the configured header.

### Required ingress evidence

Before setting the environment variable in any deployed environment:

1. Record the complete public ingress path and identify the proxy/CDN component that terminates external connections.
2. Determine which single header that ingress overwrites or removes.
3. Confirm that caller-provided copies are stripped before the Edge Function receives the request.
4. Confirm that spoofed `cf-connecting-ip`, `x-real-ip`, and `x-forwarded-for` values are ignored or overwritten.
5. Confirm that duplicate, comma-separated and malformed values are rejected or normalized safely.
6. For `x-forwarded-for`, confirm that the rightmost ingress-controlled value is the intended client address and is not a caller-controlled hop.
7. Confirm IPv4/IPv6 normalization so legitimate clients do not collide under different representations.

If the ingress cannot prove header overwrite, leave `GMA_TRUSTED_PROXY_IP_HEADER` unset. Staff, parent and change-password account protections should continue; bootstrap must continue to fail closed.

### Staging verification procedure

Run the following against the isolated staging ingress, not directly against an Edge Function bypass:

| Case | Expected staging evidence |
|---|---|
| No proxy header | An unset configuration yields `unknown`; bootstrap returns 503 and no `unknown` bootstrap row is created |
| Caller supplies the configured header with forged IP A | Request identity is not A; hosting log and Edge identity both show ingress-observed IP |
| Caller supplies conflicting alternate headers | Only the administrator-selected header can affect identity |
| Duplicate/multi-hop configured header | No caller-controlled rightmost hop is accepted |
| Malformed IP | Resolver yields `unknown`; no shared-bucket fallback is used |
| Two legitimate test clients | Different stable identities are recorded and do not share one lockout |
| NAT/shared network behind legitimate ingress | Client identity remains the hosting-observed source, with separate account/student buckets where applicable |

Acceptance requires deployed Edge logs or network/ingress logs, and at least one direct network test. Browser-only tests are insufficient.

## 4. Rate-limit capacity architecture

### Current implementation

The candidate SQL provides:

- One row per hashed bucket key.
- Atomic insert/update decision through `gma_private.consume_rate_limit`.
- A 24-hour stale-row condition.
- Cleanup of at most 500 unlocked, stale rows per call.
- `FOR UPDATE SKIP LOCKED` for concurrent cleanup calls.
- Active-lock exclusion for cleanup.

This implementation is safe for preventing stale cleanup from deleting active lock records, but it is not a storage cap.

High-cardinality callers can still create many rows because:

- Staff login combines normalized username and resolved IP and also creates a separate username-only bucket.
- Parent login combines resolved IP and Student ID and also creates a separate Student-ID bucket.
- Arbitrary well-formed usernames or Student IDs can create identity-derived IP buckets.
- Unknown IP resolution can reduce the IP component to a stable value, but it does not create a shared account bucket in the parent/staff paths. Bootstrap rejects unknown IP entirely.

### Design options

| Design | Security properties | Failure/impact | Storage implications | Recommendation |
|---|---|---|---|---|
| Database row cap with reject-all-at-capacity | Predictable hard row ceiling | Could deny all legitimate users once capacity is reached | Strictly bounded | Not recommended without staged capacity and recovery policy |
| Least-recently-used eviction | Automatic headroom | Eviction can remove the protective record for a victim or active lock; attacker churn can bypass protections | Self-bounded only if carefully isolated | Unsafe; do not implement |
| Coarse or unknown-IP shared bucket | Reduces row count | Shared lockout and denial of service | Small | Rejected |
| Opportunistic 500-row cleanup only | Preserves active locks and reduces stale data when traffic arrives | No independent storage bound or aggregate abuse control | Unbounded during traffic spikes | Partial mitigation only |
| Identity buckets plus scheduled TTL cleanup plus hosting ingress aggregate limit | Preserves account/student protections and blocks aggregate traffic near the source | Requires verified ingress, scheduler and monitoring | Bounded by aggregate volume and TTL, but still needs alerts and quota planning | **Recommended** |
| Identity buckets plus dedicated external bounded store | High performance and explicit memory/key eviction policy | New dependency, fail-open/fail-closed semantics, operational/DR complexity | Configurable by design | Valid later alternative if Postgres-backed control becomes a bottleneck |

### Recommended architecture

#### Layer 1: Hosting ingress aggregate protection

Add a per-source-IP or per-connection aggregate limit at the public edge/WAF/gateway before requests reach Edge Functions.

Acceptance properties:

- It is keyed by an ingress-observed source, not caller-supplied headers.
- It returns a clear 429 or 503 response without consuming a shared GMA identity bucket.
- It limits authentication/bootstrap endpoints and does not map unknown IP to one identity.
- It has endpoint-specific thresholds, monitoring and an emergency bypass controlled by deployment administrators.
- It is configured in staging and documented as infrastructure, not invented in source.

The repository's current source cannot prove which hosting control satisfies this requirement.

#### Layer 2: Existing account/student/IP buckets

Keep:

- Staff username-only protection.
- Staff username+IP protection.
- Parent Student-ID-only protection.
- Parent Student-ID+IP protection.
- Password/PIN-change learner or staff protection.
- Fail-closed database/store errors.

Do not remove account/student checks when adding aggregate limits. Do not turn unknown IP into a single shared bucket.

#### Layer 3: Bounded storage lifecycle

After staging sizing data is available:

- Add an independent scheduler such as Supabase scheduled jobs, an approved external worker or supported platform cron.
- Purge only stale unlocked rows; never purge a future `locked_until`.
- Use fixed purge batches and a retry/alert process.
- Record row count, stale-row count, active-lock count, cleanup duration and rejection count.
- Use alert thresholds rather than silently relying on cleanup success.
- Add a database quota/ceiling only as a fail-safe after staged load testing proves a safe capacity-exhaustion response. A fail-safe that denies all authentication is preferable to unsafe eviction but must be operated and monitored.

#### Layer 4: Identity admission

Before reserving a rate-limit bucket:

- For staff login, validate username syntax and resolve the internal identity; still retain the account-only bucket.
- For parent login, normalize and validate Student ID format; reject malformed input without creating a bucket.
- Add separate scope limits for bootstrap, staff login, PIN auth and PIN/password change.
- Do not store plaintext identities; continue to use hashed bucket keys.

This is a hardening recommendation, not proof that the current database can reject every high-cardinality identifier.

### Storage safety and legitimate-user impact

- Active rows must not be evicted or deleted.
- Legitimate users must retain account and IP protections.
- Unknown-IP staff/parent requests may fail rate-limit checks or receive stricter behavior, but must not be collapsed into a shared account bucket.
- Capacity exhaustion must trigger a monitored service-level fail-safe, not deletion of active locks or random bucket eviction.
- Bootstrap should remain unavailable when trusted IP is unknown; no shared unknown bucket should be created.

## 5. Migration review findings

### Candidate migration

The repository contains only:

- `supabase/migrations/202611230001_gma_production_core_v2.sql`
- `supabase/migrations/202611230001_gma_production_core_v2.down.sql`
- `supabase/verification/preflight_duplicate_student_ids.sql`

The forward migration header explicitly requires independent review and says not to run. No migration-history evidence proves whether it has ever been applied.

### Migration subjects

| Subject | Finding | Required staging action |
|---|---|---|
| Global Student ID uniqueness | Candidate adds `uq_learners_student_id_global` on normalized `upper(btrim(student_id))` | Run read-only duplicate preflight; data owner resolves duplicates; no merge/delete |
| Duplicate-ID preflight | Preflight queries normalized IDs and schools | Require zero duplicate normalized IDs before unique-index application |
| Rate-limit SQL | Candidate table/index/RPC uses 24-hour cleanup and 500-row batch | Verify active lock retention, concurrency, cleanup and fail-closed behavior against real PostgreSQL |
| Academic constraints | Assessment defaults and constraints are fixed to 30/70 and 100/100; grading tiers are fixed | Verify no policy rows conflict and apply approved constraints only through reviewed migration |
| RLS and grants | Public tables are force-RLS; private schema is revoked and service-role-only | Verify role isolation and PostgREST schema exposure against staging |
| Private schema | `gma_private` is revoked from `PUBLIC`, `anon` and `authenticated` | Confirm Supabase API schemas exclude `gma_private` and only Edge service role can execute private functions |
| Publication snapshots | Candidate freezes assessment/grade snapshots and stores subject/class fields | Verify mean ranking, subject rank/tie fields and historical immutability against live data |
| Rollback | `.down.sql` drops all GMA tables/functions/private tables and schema | Never use as ordinary rollback; staging-only destructiveness drill and backups only |

### Forward-migration rule

If the original migration is already recorded as applied in a database:

1. Do not reapply or edit it.
2. Add a new forward migration containing only unapplied deltas.
3. Include duplicate-ID handling before the global unique index.
4. Include reviewed academic constraints, mean-ranking and snapshot changes.
5. Include scheduled cleanup and aggregate-admission configuration only if database work is required.
6. Create a separate rollback plan with a data-preservation/recovery strategy rather than copying the destructive companion down migration.

If no migration history exists, staging should use a fresh database and document the exact baseline before application. A migration filename alone is not proof of application.

## 6. Staging environment plan

### 6.1 Project isolation

Provision a disposable Supabase project dedicated to GMA staging:

- Separate Supabase URL and project reference.
- Separate publishable/anon key.
- Separate service-role key.
- Separate database and Auth project.
- Separate Edge Function deployment.
- No production database URL or credentials.
- No production data or Auth users.

Production credentials must not be copied into staging.

### 6.2 Environment variables

Staging frontend variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- Optional `VITE_SUPABASE_PUBLISHABLE_KEY`

Staging Edge secrets:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GMA_BOOTSTRAP_SECRET`
- `GMA_PARENT_SESSION_SECRET`
- `GMA_ALLOWED_ORIGINS`
- `GMA_INTERNAL_AUTH_DOMAIN` if needed
- `GMA_DEFAULT_SCHOOL_NAME`
- `GMA_TRUSTED_PROXY_IP_HEADER` only after ingress overwrite proof

All secret values must be staging-only and generated through authorized secret management. Do not place service-role or private values in `VITE_*` variables.

### 6.3 Safe test accounts and data

Create synthetic data only:

- One active administrator.
- One headteacher.
- At least two teachers assigned to different classes/subjects.
- A class teacher and a subject teacher.
- At least two schools to test cross-school isolation.
- At least two learners per class.
- One PIN-change learner.
- Complete and incomplete subject result sets.
- A tied subject pair for `1,1,3`.
- A missing-mark draft.
- One correction scenario.
- One attendance and terminal-comment set.
- No real names, phone numbers, emails or PINs.

Record test passwords and PINs only in the staging test artifact, never in source or reports.

### 6.4 Migration sequence

1. Create an empty staging database and confirm the PostgreSQL, extension and schema baseline.
2. Verify that no migration is recorded or applied unless the staging baseline intentionally represents an existing deployment.
3. Back up the empty/seed database.
4. Independently review the candidate migration and companion down migration.
5. Run the duplicate Student-ID preflight on the staging data.
6. Authorize a separate forward migration for any already-applied database.
7. Apply the baseline migration or forward migration through one audited deployment process.
8. Verify migration history and schema objects immediately after application.
9. Run read-only SQL checks for constraints, indexes, RLS, grants and private-schema exposure.
10. Run live Edge deployment and role tests.
11. Perform backup, restore and a documented rollback drill before data-bearing acceptance tests.

Do not use the down migration as a normal rollback.

### 6.5 RLS and role verification

For anon, authenticated, administrator, headteacher, teacher and parent-style Edge tokens:

- Verify no cross-school row is visible.
- Verify an active admin cannot operate outside its school.
- Verify headteachers can review but cannot publish or modify unauthorized records.
- Verify subject teachers can edit only assigned class-subject marks.
- Verify class teachers cannot edit subjects they do not teach.
- Verify draft/unapproved/unpublished results are not visible through parent access.
- Verify direct table DML is denied for workflow and immutable tables.
- Verify private PIN/rate-limit tables are inaccessible to browser roles.
- Verify audit logs are immutable and visible only to authorized roles.
- Verify parent tokens cannot access a second learner or historical unpublished snapshot.

### 6.6 Authentication and PIN verification

- Verify bcrypt/PIN hashes rather than plaintext storage.
- Verify uniform parent invalid-ID/PIN responses.
- Verify failed PIN attempts and account lock behavior.
- Verify PIN reset by an authorized administrator.
- Verify no PIN or PIN hash appears in browser storage/API responses.
- Verify staff password change and session revocation.
- Verify bootstrap singleton replay protection and last-admin safeguards.
- Verify rate-limit store outage fails closed.

### 6.7 Workflow and report verification

Exercise:

1. Teacher draft saves.
2. Missing-mark submission rejection.
3. Teacher submission.
4. Headteacher return with reason.
5. Teacher correction and reapproval.
6. Headteacher approval.
7. Administrator publication.
8. Parent published-only retrieval.
9. Historical report retrieval and version preservation.
10. Retraction/amendment behavior.

Verify report cards freeze 30/70, 100/100, the approved grade table and the mean ranking used at publication.

## 7. Test and acceptance criteria

### Rate limiting

- Missing, malformed and forged headers do not produce a caller-selected IP.
- Bootstrap fails closed without an unknown shared bucket.
- Two legitimate test clients receive distinct identities.
- Staff account bucket and student bucket remain enforced.
- Store read/write errors deny requests.
- Concurrent rate-limit attempts do not exceed configured thresholds.
- Cleanup preserves active locks.
- Cleanup cannot delete active or future-lock rows.
- Row count, stale count and cleanup backlog are observable.
- Aggregate ingress limit is visible in deployed logs.
- Sustained high-cardinality traffic does not create unbounded retained rows.

### Academic policy

- 30/70 weighting is effective everywhere.
- Both maxima are 100.
- Missing components remain NULL and no missing result becomes zero or an estimated mark.
- Submission, approval and publication all reject incomplete assessments.
- Inclusive grade boundaries match A* 85-100 through U 0-39.
- Subject ranks use competition ranking `1,1,3`.
- Class rank uses mean percentage across complete published subject marks.
- Incomplete learners receive no class position.
- Historical snapshots retain their publication policy and remain immutable.

### Migration and security

- Preflight returns no unresolved duplicate normalized Student ID.
- Forward migration executes only in the expected database.
- RLS and grants pass negative cross-role tests.
- `gma_private` is not exposed through browser/PostgREST access.
- Service-role access is limited to Edge and authorized migration/admin operations.
- Backup restore and approved rollback/recovery drills complete.

## 8. Risks and unresolved questions

1. The public frontend, CDN/WAF and Edge ingress providers are not identified in source.
2. Supabase project-level Edge secret RBAC is not verifiable from the repository.
3. Supabase scheduled-job support and permissions are not evidenced locally.
4. An existing database may have already applied a changed migration or may contain duplicate Student IDs.
5. The candidate SQL still needs staged verification for policy constraints, ranking and publication snapshots.
6. The approved policy for permitted absence, deferral or exemption remains separate and undefined in implementation.
7. The school may require subject-specific optional/elective handling; the completeness set must be derived and tested.
8. IPv4/IPv6 normalization and NAT behavior require live network evidence.
9. Row-count capacity and appropriate cleanup thresholds have no repository data for sizing.

## 9. Phase 2B entry requirements

Phase 2B may begin only when all of the following are present:

- A disposable staging Supabase project and synthetic test data.
- An approved baseline/forward migration plan and restore/rollback procedure.
- Zero unresolved duplicate normalized Student IDs.
- A documented public ingress path and verified proxy-header overwrite behavior.
- Staging Edge secrets with least-privilege administration.
- A selected aggregate ingress limit and monitoring/alert plan.
- Scheduled bounded cleanup or an equivalent supported storage lifecycle.
- A staged row-capacity/quota plan that does not evict active records or create shared unknown-IP buckets.
- Live RLS, role-isolation, Auth, PIN and published-result tests.
- Live academic workflow and report-card snapshot tests.
- Explicit acceptance by the Headteacher/technical owner that remaining staging risks are understood.

**Current decision: Phase 2B is NOT READY.** Local source/test evidence is not sufficient for live migration, proxy trust, aggregate rate limiting or database isolation approval.

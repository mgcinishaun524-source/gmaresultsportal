import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { plugin } from 'bun';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPrivateSchemaClient,
  ensurePostgresSslMode,
  executeAsServiceRole,
} from '../supabase/functions/_shared/privateDb.ts';

// Resolve Deno esm.sh @supabase/supabase-js import to local npm @supabase/supabase-js for Bun tests
plugin({
  name: 'supabase-esm-sh-shim',
  setup(build) {
    build.onLoad({ filter: /supabase-js/, namespace: 'https' }, () => ({
      contents: `export * from ${JSON.stringify(path.resolve(process.cwd(), 'node_modules/@supabase/supabase-js/dist/index.mjs'))};`,
      loader: 'js',
    }));
  },
});

// Minimal browser globals for PortalService tests under Bun
const memoryStorage = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, val: string) => {
    memoryStorage.set(key, String(val));
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key);
  },
  clear: () => memoryStorage.clear(),
  key: (i: number) => Array.from(memoryStorage.keys())[i] ?? null,
  get length() {
    return memoryStorage.size;
  },
};
(globalThis as Record<string, unknown>).navigator = { onLine: true };

// Provide Deno.env polyfill for Edge Function modules
const denoEnvMap = new Map<string, string>();
(globalThis as Record<string, unknown>).Deno = {
  env: {
    get: (k: string) => denoEnvMap.get(k),
    set: (k: string, v: string) => denoEnvMap.set(k, v),
  },
};

function resetEnv() {
  denoEnvMap.clear();
  denoEnvMap.set('SUPABASE_URL', 'https://test-project.supabase.co');
  denoEnvMap.set('SUPABASE_ANON_KEY', 'test-anon-key');
  denoEnvMap.set('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key-secret-value');
  denoEnvMap.set('GMA_BOOTSTRAP_SECRET', 'super-secret-bootstrap-token-2026-gma');
  denoEnvMap.set('GMA_PARENT_SESSION_SECRET', 'super-secret-parent-hmac-signing-key-32ch');
  denoEnvMap.set('GMA_ALLOWED_ORIGINS', 'https://portal.gma.ac.zm,http://localhost:3000');
  denoEnvMap.set('GMA_INTERNAL_AUTH_DOMAIN', 'auth.gma.internal');
  denoEnvMap.set('GMA_DEFAULT_SCHOOL_NAME', 'Growing Minds Academy');
  denoEnvMap.set('GMA_TRUSTED_PROXY_IP_HEADER', 'cf-connecting-ip');
}

interface MockState {
  tables: Record<string, Record<string, unknown>[]>;
  authUsers: {
    id: string;
    email: string;
    password: string;
    ban_duration?: string;
    app_metadata?: Record<string, unknown>;
    user_metadata?: Record<string, unknown>;
  }[];
  revokedAuthUserIds: string[];
  pins: Map<string, { pin: string; mustChange: boolean; failedAttempts: number; lockedUntil: number | null; pinSessionVersion?: number }>;
  forceErrorOnTable?: string | null;
  forceAuthCreateError?: boolean;
  tokensToUserId: Map<string, string>;
}

function createMockSupabase(initial?: Partial<MockState>) {
  const state: MockState = {
    tables: {
      'public.schools': [],
      'public.school_settings': [],
      'public.assessment_configs': [],
      'public.staff_profiles': [],
      'public.school_classes': [],
      'public.subjects': [],
      'public.staff_class_assignments': [],
      'public.staff_subject_assignments': [],
      'public.learners': [],
      'public.academic_terms': [],
      'public.report_card_snapshots': [],
      'public.audit_logs': [],
      'gma_private.system_bootstrap_state': [],
      'gma_private.staff_auth_identities': [],
      'gma_private.auth_rate_limits': [],
    },
    authUsers: [],
    revokedAuthUserIds: [],
    pins: new Map(),
    forceErrorOnTable: null,
    forceAuthCreateError: false,
    tokensToUserId: new Map(),
    ...initial,
  };

  function makeQueryBuilder(schemaName: string, tableName: string) {
    const fullTable = `${schemaName}.${tableName}`;
    let filters: ((row: Record<string, unknown>) => boolean)[] = [];
    let pendingOp: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
    let countHead = false;
    let orderCol: string | null = null;
    let orderAsc = true;

    const execute = async (): Promise<{
      data: unknown;
      error: { message: string; code?: string } | null;
      count?: number;
    }> => {
      if (state.forceErrorOnTable === fullTable) {
        return { data: null, error: { message: `Forced error on ${fullTable}`, code: '23505' } };
      }

      const rows = (state.tables[fullTable] ||= []);

      if (pendingOp === 'insert') {
        const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
        const inserted: Record<string, unknown>[] = [];
        for (const item of items) {
          if (
            fullTable === 'gma_private.system_bootstrap_state' &&
            rows.some(r => r.singleton_key === item.singleton_key)
          ) {
            return { data: null, error: { message: 'duplicate singleton_key', code: '23505' } };
          }
          if (
            fullTable === 'public.schools' &&
            rows.some(r => r.code === item.code)
          ) {
            return { data: null, error: { message: 'duplicate school code', code: '23505' } };
          }
          if (
            fullTable === 'public.staff_profiles' &&
            rows.some(
              r =>
                r.school_id === item.school_id &&
                (r.username === item.username || r.staff_code === item.staff_code)
            )
          ) {
            return { data: null, error: { message: 'duplicate staff username or code', code: '23505' } };
          }
          const copy = {
            id: item.id || crypto.randomUUID(),
            ...item,
          };
          rows.push(copy);
          inserted.push(copy);
        }
        return { data: inserted, error: null };
      }

      if (pendingOp === 'upsert') {
        const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
        for (const item of items) {
          const idx = rows.findIndex(r => r.school_id && r.school_id === item.school_id);
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
          } else {
            rows.push({ id: item.id || crypto.randomUUID(), ...item });
          }
        }
        return { data: items, error: null };
      }

      if (pendingOp === 'update') {
        const updated: Record<string, unknown>[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (filters.every(fn => fn(rows[i]))) {
            // Simulate last-active-admin DB guard
            if (fullTable === 'public.staff_profiles') {
              const candidate = { ...rows[i], ...(payload as Record<string, unknown>) };
              if (rows[i].role === 'admin' && rows[i].status === 'active' && (candidate.role !== 'admin' || candidate.status !== 'active')) {
                const otherAdmins = rows.filter(
                  (r, j) => j !== i && r.school_id === rows[i].school_id && r.role === 'admin' && r.status === 'active'
                );
                if (otherAdmins.length === 0) {
                  return {
                    data: null,
                    error: {
                      message: 'Cannot remove or deactivate the last active System Administrator.',
                      code: 'P0001',
                    },
                  };
                }
              }
            }
            rows[i] = { ...rows[i], ...(payload as Record<string, unknown>) };
            updated.push(rows[i]);
          }
        }
        return { data: updated, error: null };
      }

      if (pendingOp === 'delete') {
        state.tables[fullTable] = rows.filter(r => !filters.every(fn => fn(r)));
        return { data: null, error: null };
      }

      let matched = rows.filter(r => filters.every(fn => fn(r))).map(r => ({ ...r }));

      // Join emulation for school_classes relation
      if (fullTable === 'public.staff_class_assignments' || fullTable === 'public.learners') {
        const classes = state.tables['public.school_classes'] || [];
        matched = matched.map(row => {
          const cid = row.class_id || row.current_class_id;
          const cls = classes.find(c => c.id === cid) || null;
          return {
            ...row,
            school_classes: cls ? { id: cls.id, name: cls.name, grade_level: cls.grade_level } : null,
          };
        });
      }

      if (orderCol) {
        matched.sort((a, b) => {
          const av = String(a[orderCol!] || '');
          const bv = String(b[orderCol!] || '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }

      if (countHead) {
        return { data: null, count: matched.length, error: null };
      }
      return { data: matched, error: null };
    };

    const builder: Record<string, unknown> = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) countHead = true;
        return builder;
      },
      insert(data: Record<string, unknown> | Record<string, unknown>[]) {
        pendingOp = 'insert';
        payload = data;
        return builder;
      },
      update(data: Record<string, unknown>) {
        pendingOp = 'update';
        payload = data;
        return builder;
      },
      upsert(data: Record<string, unknown> | Record<string, unknown>[]) {
        pendingOp = 'upsert';
        payload = data;
        return builder;
      },
      delete() {
        pendingOp = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push(row => row[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push(row => row[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push(row => vals.includes(row[col]));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        if (res.error) return res;
        const arr = Array.isArray(res.data) ? res.data : [];
        return { data: arr[0] ?? null, error: null };
      },
      async single() {
        const res = await execute();
        if (res.error) return res;
        const arr = Array.isArray(res.data) ? res.data : [];
        if (arr.length === 0) {
          return { data: null, error: { message: 'Row not found' } };
        }
        return { data: arr[0], error: null };
      },
      then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
        return execute().then(resolve, reject);
      },
    };

    return builder;
  }

  const rpcHandler = async (schema: string, fn: string, args: Record<string, unknown> = {}) => {
    if (schema === 'gma_private' && fn === 'consume_rate_limit') {
      const bucketKey = String(args.p_bucket_key);
      const scope = String(args.p_scope || 'default');
      const maxAttempts = Number(args.p_max_attempts || 5);
      const lockMinutes = Number(args.p_lock_minutes || 15);
      const rows = (state.tables['gma_private.auth_rate_limits'] ||= []);
      const now = Date.now();
      const staleCutoff = now - 24 * 60 * 60 * 1000;
      const staleIndexes = rows
        .map((row, index) => {
          const rowUpdatedAt = Date.parse(String(row.updated_at || row.window_started_at || ''));
          const rowLockedUntil = row.locked_until
            ? Date.parse(String(row.locked_until))
            : Number.NEGATIVE_INFINITY;
          return { index, rowUpdatedAt, rowLockedUntil };
        })
        .filter(row => row.rowUpdatedAt < staleCutoff && row.rowLockedUntil <= now)
        .sort((a, b) => a.rowUpdatedAt - b.rowUpdatedAt)
        .slice(0, 500)
        .map(row => row.index)
        .sort((a, b) => b - a);
      for (const index of staleIndexes) rows.splice(index, 1);

      let row = rows.find(r => r.bucket_key === bucketKey);

      if (!row) {
        row = {
          bucket_key: bucketKey,
          scope,
          attempts: 1,
          window_started_at: new Date(now).toISOString(),
          locked_until: null,
          updated_at: new Date(now).toISOString(),
        };
        rows.push(row);
      } else {
        const existingLock = row.locked_until ? new Date(String(row.locked_until)).getTime() : 0;
        if (existingLock > now) {
          return {
            data: [{ blocked: true, attempts: row.attempts, retry_after_minutes: Math.max(1, Math.ceil((existingLock - now) / 60000)) }],
            error: null,
          };
        }
        const nextAttempts = Number(row.attempts || 0) + 1;
        row.attempts = nextAttempts;
        row.updated_at = new Date(now).toISOString();
        if (nextAttempts >= maxAttempts) {
          row.locked_until = new Date(now + lockMinutes * 60_000).toISOString();
        }
      }
      const locked = Boolean(row.locked_until && new Date(String(row.locked_until)).getTime() > now);
      return {
        data: [{ blocked: locked, attempts: row.attempts, retry_after_minutes: locked ? lockMinutes : 0 }],
        error: null,
      };
    }

    if (schema === 'gma_private' && fn === 'verify_learner_pin') {
      const studentId = String(args.p_student_id || '').trim().toUpperCase();
      const plainPin = String(args.p_plain_pin || '');
      const lrn = (state.tables['public.learners'] || []).find(
        l => String(l.student_id).trim().toUpperCase() === studentId
      );
      if (!lrn) {
        return { data: [{ ok: false, reason: 'Invalid Student ID or PIN.', learner_id: null, school_id: null, must_change_pin: false }], error: null };
      }
      const pinRec = state.pins.get(String(lrn.id));
      if (!pinRec) {
        return { data: [{ ok: false, reason: 'Invalid Student ID or PIN.', learner_id: null, school_id: null, must_change_pin: false }], error: null };
      }
      if (pinRec.lockedUntil && pinRec.lockedUntil > Date.now()) {
        return { data: [{ ok: false, reason: 'Too many incorrect PIN attempts. Try again later.', learner_id: null, school_id: null, must_change_pin: false }], error: null };
      }
      if (pinRec.lockedUntil && pinRec.lockedUntil <= Date.now()) {
        pinRec.failedAttempts = 0;
        pinRec.lockedUntil = null;
      }
      if (pinRec.pin === plainPin) {
        pinRec.failedAttempts = 0;
        pinRec.lockedUntil = null;
        return { data: [{ ok: true, reason: null, learner_id: lrn.id, school_id: lrn.school_id, must_change_pin: pinRec.mustChange, pin_session_version: pinRec.pinSessionVersion || 0 }], error: null };
      }
      pinRec.failedAttempts += 1;
      if (pinRec.failedAttempts >= 5) {
        pinRec.lockedUntil = Date.now() + 15 * 60_000;
      }
      return { data: [{ ok: false, reason: 'Invalid Student ID or PIN.', learner_id: null, school_id: null, must_change_pin: false }], error: null };
    }

    if (schema === 'gma_private' && fn === 'set_learner_pin') {
      const learnerId = String(args.p_learner_id);
      const plainPin = String(args.p_plain_pin);
      const mustChange = Boolean(args.p_must_change);
      state.pins.set(learnerId, {
        pin: plainPin,
        mustChange,
        failedAttempts: 0,
        lockedUntil: null,
        pinSessionVersion: (state.pins.get(learnerId)?.pinSessionVersion || 0) + 1,
      });
      const credentialRows = (state.tables['gma_private.learner_pin_credentials'] ||= []);
      const existingCredential = credentialRows.find(r => r.learner_id === learnerId);
      if (existingCredential) {
        existingCredential.pin_session_version = (state.pins.get(learnerId)?.pinSessionVersion || 0);
      } else {
        const lrn = (state.tables['public.learners'] || []).find(l => l.id === learnerId);
        credentialRows.push({
          learner_id: learnerId,
          school_id: lrn?.school_id || null,
          pin_session_version: (state.pins.get(learnerId)?.pinSessionVersion || 0),
        });
      }
      return { data: null, error: null };
    }

    if (schema === 'gma_private' && fn === 'change_learner_pin') {
      const learnerId = String(args.p_learner_id);
      const schoolId = String(args.p_school_id);
      const oldPin = String(args.p_old_pin);
      const newPin = String(args.p_new_pin);
      const pinRec = state.pins.get(learnerId);
      const lrn = (state.tables['public.learners'] || []).find(
        l => String(l.id) === learnerId && String(l.school_id) === schoolId
      );
      if (!lrn || !pinRec) {
        return { data: [{ ok: false, reason: 'Learner or school binding is invalid.', pin_session_version: 0 }], error: null };
      }
      if (pinRec.lockedUntil && pinRec.lockedUntil > Date.now()) {
        return { data: [{ ok: false, reason: 'PIN change temporarily unavailable.', pin_session_version: pinRec.pinSessionVersion || 0 }], error: null };
      }
      if (pinRec.pin !== oldPin) {
        pinRec.failedAttempts += 1;
        if (pinRec.failedAttempts >= 5) pinRec.lockedUntil = Date.now() + 15 * 60_000;
        return { data: [{ ok: false, reason: 'Current PIN is incorrect.', pin_session_version: pinRec.pinSessionVersion || 0 }], error: null };
      }
      const nextVersion = (pinRec.pinSessionVersion || 0) + 1;
      pinRec.pin = newPin;
      pinRec.mustChange = false;
      pinRec.failedAttempts = 0;
      pinRec.lockedUntil = null;
      pinRec.pinSessionVersion = nextVersion;
      const credentialRows = (state.tables['gma_private.learner_pin_credentials'] ||= []);
      const credentialRow = credentialRows.find(r => r.learner_id === learnerId);
      if (credentialRow) credentialRow.pin_session_version = nextVersion;
      return { data: [{ ok: true, reason: null, pin_session_version: nextVersion }], error: null };
    }

    if (schema === 'gma_private' && fn === 'revoke_auth_user_sessions') {
      state.revokedAuthUserIds.push(String(args.p_auth_user_id));
      return { data: true, error: null };
    }

    return { data: null, error: { message: `Unknown RPC ${schema}.${fn}` } };
  };

  const client = {
    schema(schemaName: string) {
      return {
        from(tableName: string) {
          return makeQueryBuilder(schemaName, tableName);
        },
        rpc(fn: string, args?: Record<string, unknown>) {
          return rpcHandler(schemaName, fn, args);
        },
      };
    },
    from(tableName: string) {
      return makeQueryBuilder('public', tableName);
    },
    rpc(fn: string, args?: Record<string, unknown>) {
      return rpcHandler('public', fn, args);
    },
    auth: {
      admin: {
        async createUser(attrs: {
          email: string;
          password: string;
          ban_duration?: string;
          app_metadata?: Record<string, unknown>;
          user_metadata?: Record<string, unknown>;
        }) {
          if (state.forceAuthCreateError) {
            return { data: { user: null }, error: { message: 'Forced Auth error' } };
          }
          const user = {
            id: crypto.randomUUID(),
            email: attrs.email,
            password: attrs.password,
            ban_duration: attrs.ban_duration,
            app_metadata: attrs.app_metadata,
            user_metadata: attrs.user_metadata,
          };
          state.authUsers.push(user);
          return { data: { user }, error: null };
        },
        async updateUserById(userId: string, attrs: Record<string, unknown>) {
          const user = state.authUsers.find(u => u.id === userId);
          if (!user) return { data: null, error: { message: 'User not found' } };
          if (typeof attrs.password === 'string') user.password = attrs.password;
          if (typeof attrs.ban_duration === 'string') user.ban_duration = attrs.ban_duration;
          if (attrs.app_metadata) user.app_metadata = attrs.app_metadata as Record<string, unknown>;
          return { data: { user }, error: null };
        },
        async deleteUser(userId: string) {
          state.authUsers = state.authUsers.filter(u => u.id !== userId);
          return { data: null, error: null };
        },
      },
      async getUser(token: string) {
        const uid = state.tokensToUserId.get(token);
        const user = uid ? state.authUsers.find(u => u.id === uid) : null;
        if (!user) return { data: { user: null }, error: { message: 'Invalid token' } };
        return { data: { user }, error: null };
      },
      async signInWithPassword(creds: { email: string; password: string }) {
        const user = state.authUsers.find(
          u => u.email === creds.email && u.password === creds.password && u.ban_duration !== '876000h'
        );
        if (!user) return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
        const accessToken = `jwt-${user.id}-${crypto.randomUUID().slice(0, 8)}`;
        state.tokensToUserId.set(accessToken, user.id);
        return {
          data: {
            session: {
              access_token: accessToken,
              refresh_token: `ref-${user.id}`,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
            user: { id: user.id },
          },
          error: null,
        };
      },
    },
  };

  return {
    state,
    deps: {
      adminClient: client as unknown as import('@supabase/supabase-js').SupabaseClient,
      anonClient: client as unknown as import('@supabase/supabase-js').SupabaseClient,
      privateClient: client.schema('gma_private') as unknown as import('../supabase/functions/_shared/privateDb.ts').PrivateSchemaClient,
    },
  };
}

let corsMod: typeof import('../supabase/functions/_shared/cors.ts');
let sharedMod: typeof import('../supabase/functions/_shared/supabaseAdmin.ts');
let bootstrapMod: typeof import('../supabase/functions/bootstrap-first-admin/index.ts');
let staffLoginMod: typeof import('../supabase/functions/staff-login/index.ts');
let staffChangePwMod: typeof import('../supabase/functions/staff-change-password/index.ts');
let adminManageMod: typeof import('../supabase/functions/admin-manage-staff/index.ts');
let parentPinMod: typeof import('../supabase/functions/parent-pin-auth/index.ts');

beforeAll(async () => {
  resetEnv();
  corsMod = await import('../supabase/functions/_shared/cors.ts');
  sharedMod = await import('../supabase/functions/_shared/supabaseAdmin.ts');
  bootstrapMod = await import('../supabase/functions/bootstrap-first-admin/index.ts');
  staffLoginMod = await import('../supabase/functions/staff-login/index.ts');
  staffChangePwMod = await import('../supabase/functions/staff-change-password/index.ts');
  adminManageMod = await import('../supabase/functions/admin-manage-staff/index.ts');
  parentPinMod = await import('../supabase/functions/parent-pin-auth/index.ts');
});

beforeEach(() => {
  resetEnv();
  memoryStorage.clear();
});

describe('1. V2.1 SQL Migration & Rollback Structural Verification', () => {
  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202611230001_gma_production_core_v2.sql'),
    'utf8'
  );
  const downSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202611230001_gma_production_core_v2.down.sql'),
    'utf8'
  );
  const staffProfileGuardMigration = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202612210004_staff_profile_governance_guard.sql'),
    'utf8'
  );
  const freshStagingCandidate = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/bootstrap/fresh_staging_bootstrap_candidate.sql'),
    'utf8'
  );

  it('uses the verified caller role in the staff-profile guard and includes the fix in fresh staging bootstrap', () => {
    expect(staffProfileGuardMigration).toContain('COALESCE(auth.role(), session_user::text)');
    expect(staffProfileGuardMigration).not.toContain('pg_catalog.current_user');
    expect(staffProfileGuardMigration).toContain(
      "v_request_role NOT IN ('service_role', 'postgres', 'supabase_admin')"
    );
    expect(staffProfileGuardMigration).toContain('pg_advisory_xact_lock');
    expect(freshStagingCandidate).toContain(
      '-- BEGIN SOURCE: 202612210004_staff_profile_governance_guard.sql'
    );
    expect(freshStagingCandidate).toContain('COALESCE(auth.role(), session_user::text)');
  });

  it('installs pgcrypto in dedicated extensions schema and places extensions on PIN search_path', () => {
    expect(migrationSql).toContain('CREATE SCHEMA IF NOT EXISTS extensions;');
    expect(migrationSql).toContain('CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;');
    expect(migrationSql).toContain('SET search_path = pg_catalog, public, gma_private, extensions');
    expect(migrationSql).toContain('extensions.crypt(');
  });

  it('locks the learner PIN credential row and resets expired lockout state atomically', () => {
    expect(migrationSql).toContain(
      'FROM gma_private.learner_pin_credentials\n  WHERE learner_id = v_lrn.id\n  FOR UPDATE'
    );
    expect(migrationSql).toContain(
      'IF v_cred.locked_until IS NOT NULL AND v_cred.locked_until <= now()'
    );
    expect(migrationSql).toContain('WHEN failed_attempts + 1 >= 5');
    expect(migrationSql).toContain("now() + interval '15 minutes'");
    expect(migrationSql).toContain('pin_session_version bigint NOT NULL DEFAULT 0');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION gma_private.change_learner_pin');
  });

  it('creates all 24 public tables, enables & FORCES RLS universally on public schema, and defines policies on every table', () => {
    expect(migrationSql).toContain("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    expect(migrationSql).toContain("EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);");
    expect(migrationSql).toContain("EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);");

    const tables = [
      'schools',
      'school_settings',
      'school_sections',
      'school_grades',
      'academic_years',
      'academic_terms',
      'staff_profiles',
      'school_classes',
      'subjects',
      'staff_class_assignments',
      'staff_subject_assignments',
      'learners',
      'learner_enrollments',
      'class_subjects',
      'learner_subject_enrollments',
      'assessment_configs',
      'grading_scales',
      'subject_results',
      'class_result_submissions',
      'correction_requests',
      'terminal_comments',
      'attendance_records',
      'report_card_snapshots',
      'audit_logs',
    ];
    for (const tbl of tables) {
      expect(migrationSql).toContain(`CREATE TABLE public.${tbl}`);
      expect(migrationSql).toContain(`ON public.${tbl}`);
    }
  });

  it('revokes direct DML on workflow & immutable tables from browser roles', () => {
    expect(migrationSql).toContain('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;');
    expect(migrationSql).toContain('REVOKE ALL ON SCHEMA gma_private FROM PUBLIC, anon, authenticated;');

    const dmlGrantMatch = migrationSql.match(/GRANT INSERT, UPDATE, DELETE ON([\s\S]*?)TO authenticated;/);
    expect(dmlGrantMatch).not.toBeNull();
    const dmlGrantedTables = dmlGrantMatch?.[1] || '';

    for (const tbl of [
      'subject_results',
      'class_result_submissions',
      'correction_requests',
      'terminal_comments',
      'attendance_records',
      'report_card_snapshots',
      'audit_logs',
      'schools',
      'staff_profiles',
    ]) {
      expect(dmlGrantedTables).not.toContain(`public.${tbl}`);
    }
  });

  it('includes curriculum expectations, immutable snapshots, advisory lock, and atomic rate limit RPC', () => {
    expect(migrationSql).toContain('CREATE TABLE public.class_subjects');
    expect(migrationSql).toContain('CREATE TABLE public.learner_subject_enrollments');
    expect(migrationSql).toContain('CREATE TABLE public.report_card_snapshots');
    expect(migrationSql).toContain('CREATE TRIGGER trg_report_card_snapshots_immutable');
    expect(migrationSql).toContain('CREATE TRIGGER trg_academic_terms_publish_guard');
    expect(migrationSql).toContain('CREATE TRIGGER trg_subject_results_workflow_guard');
    expect(migrationSql).toContain('CREATE TRIGGER trg_audit_logs_immutable');
    expect(migrationSql).toContain('pg_advisory_xact_lock');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION gma_private.consume_rate_limit');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.gma_publish_term_results');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.gma_authorize_correction');
  });

  it('pins candidate database calculations and snapshots to approved academic policies', () => {
    expect(migrationSql).toContain('ca_weight integer NOT NULL DEFAULT 30 CHECK (ca_weight = 30)');
    expect(migrationSql).toContain('exam_weight integer NOT NULL DEFAULT 70 CHECK (exam_weight = 70)');
    expect(migrationSql).toContain("grade = 'A*' AND min_score = 85 AND max_score = 100");
    expect(migrationSql).toContain('new_ca_mark >= 0 AND new_ca_mark <= 100');
    expect(migrationSql).toContain('ORDER BY le.avg_pct DESC');
    expect(migrationSql).toContain("'subjectRankTied', ranked.subject_rank_tied");
  });

  it('requires globally unique normalized learner IDs and prunes only inactive rate-limit rows after 24 hours', () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX uq_learners_student_id_global\n  ON public.learners (upper(btrim(student_id)));'
    );
    expect(migrationSql).toContain(
      'WHERE upper(btrim(student_id)) = upper(btrim(p_student_id))'
    );
    const duplicateStudentIdPreflight = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/verification/preflight_duplicate_student_ids.sql'),
      'utf8'
    );
    expect(duplicateStudentIdPreflight).toContain('GROUP BY upper(btrim(student_id))');
    expect(duplicateStudentIdPreflight).toContain('HAVING count(*) > 1');
    const executablePreflightSql = duplicateStudentIdPreflight.replace(/--.*$/gm, '');
    expect(executablePreflightSql).not.toMatch(/\b(DELETE|UPDATE|INSERT|MERGE)\b/i);
    expect(migrationSql).toContain(
      'CREATE INDEX idx_auth_rate_limits_updated_at\n  ON gma_private.auth_rate_limits (updated_at);'
    );
    expect(migrationSql).toContain(
      "WHERE updated_at < v_now - interval '24 hours'\n      AND (locked_until IS NULL OR locked_until <= v_now)"
    );
    expect(migrationSql).toContain('LIMIT 500\n    FOR UPDATE SKIP LOCKED');
    expect(migrationSql).toContain('DELETE FROM gma_private.auth_rate_limits AS rate_limit\n  USING stale_buckets');
  });

  it('prunes at most 500 stale unlocked rate-limit rows while preserving active locks', async () => {
    const { state, deps } = createMockSupabase();
    const now = Date.now();
    const olderThan24Hours = new Date(now - 25 * 60 * 60 * 1000).toISOString();
    const rows = state.tables['gma_private.auth_rate_limits'];
    for (let i = 0; i < 501; i++) {
      rows.push({
        bucket_key: `stale-${i}`,
        attempts: 3,
        updated_at: olderThan24Hours,
        locked_until: null,
      });
    }
    const activeLockUntil = new Date(now + 10 * 60 * 1000).toISOString();
    rows.push({
      bucket_key: 'active-lock',
      attempts: 5,
      updated_at: olderThan24Hours,
      locked_until: activeLockUntil,
    });
    rows.push({
      bucket_key: 'recent',
      attempts: 2,
      updated_at: new Date(now - 23 * 60 * 60 * 1000).toISOString(),
      locked_until: null,
    });

    await deps.adminClient.schema('gma_private').rpc('consume_rate_limit', {
      p_bucket_key: 'new-attempt',
      p_scope: 'staff_login',
      p_max_attempts: 5,
      p_lock_minutes: 15,
    });

    expect(rows.filter(row => String(row.bucket_key).startsWith('stale-'))).toHaveLength(1);
    expect(rows.find(row => row.bucket_key === 'active-lock')?.locked_until).toBe(activeLockUntil);
    expect(rows.some(row => row.bucket_key === 'recent')).toBe(true);
    expect(rows.some(row => row.bucket_key === 'new-attempt')).toBe(true);
  });

  it('keeps concurrent same-bucket attempts within one locked rate-limit record', async () => {
    const { state, deps } = createMockSupabase();
    const attempts = Array.from({ length: 20 }, () =>
      deps.adminClient.schema('gma_private').rpc('consume_rate_limit', {
        p_bucket_key: 'concurrent-account-ip',
        p_scope: 'staff_login',
        p_max_attempts: 5,
        p_lock_minutes: 15,
      })
    );

    await Promise.all(attempts);
    const rows = state.tables['gma_private.auth_rate_limits'];
    const bucket = rows.find(row => row.bucket_key === 'concurrent-account-ip');
    expect(rows.filter(row => row.bucket_key === 'concurrent-account-ip')).toHaveLength(1);
    expect(bucket?.attempts).toBe(5);
    expect(Date.parse(String(bucket?.locked_until))).toBeGreaterThan(Date.now());
  });

  it('guards forward duplicate Student IDs and provides a data-preserving PIN rollback candidate', () => {
    const forwardSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/202612170001_parent_pin_atomic_verification.sql'),
      'utf8'
    );
    const forwardDownSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/202612170001_parent_pin_atomic_verification.down.sql'),
      'utf8'
    );

    expect(forwardSql).toContain('Forward migration blocked');
    expect(forwardSql).toContain('HAVING count(*) > 1');
    expect(forwardSql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_learners_student_id_global');
    expect(forwardSql).toContain('pin_session_version');
    expect(forwardSql).toContain('CREATE OR REPLACE FUNCTION gma_private.change_learner_pin');
    expect(forwardSql).toContain('FOR UPDATE');
    expect(forwardDownSql).toContain('DATA-PRESERVING FORWARD ROLLBACK');
    expect(forwardDownSql).not.toContain('DROP TABLE');
    expect(forwardDownSql).toContain('CREATE OR REPLACE FUNCTION gma_private.verify_learner_pin');
    expect(forwardDownSql).toContain('CREATE OR REPLACE FUNCTION gma_private.set_learner_pin');
    expect(forwardDownSql).toContain('CREATE OR REPLACE FUNCTION gma_private.change_learner_pin');
    expect(forwardDownSql).toContain('pin_session_version');
  });

  it('provides a complete companion rollback migration (.down.sql)', () => {
    expect(downSql).toContain('DROP TABLE IF EXISTS public.report_card_snapshots;');
    expect(downSql).toContain('DROP TABLE IF EXISTS public.class_subjects;');
    expect(downSql).toContain('DROP TABLE IF EXISTS public.learner_subject_enrollments;');
    expect(downSql).toContain('DROP SCHEMA IF EXISTS gma_private;');
  });
});

describe('Private schema PostgreSQL adapter', () => {
  it('forces sslmode=require while preserving encoded credentials and other options', () => {
    const connectionString =
      'postgresql://postgres.projectref:p%40ss%3Aword@pooler.example:6543/postgres?application_name=gma&sslmode=prefer';

    const securedConnectionString = ensurePostgresSslMode(connectionString);
    const parsed = new URL(securedConnectionString);

    expect(parsed.searchParams.get('sslmode')).toBe('require');
    expect(parsed.searchParams.get('application_name')).toBe('gma');
    expect(decodeURIComponent(parsed.password)).toBe('p@ss:word');
  });

  it('parameterizes values and rejects identifiers outside the private allowlist', async () => {
    let capturedQuery = '';
    let capturedArgs: unknown[] = [];
    const privateClient = createPrivateSchemaClient(async (query, args) => {
      capturedQuery = query;
      capturedArgs = args;
      return { rows: [{ staff_id: 'staff-1' }], rowCount: 1 };
    });

    const result = await privateClient
      .from('staff_auth_identities')
      .select('staff_id')
      .eq('username', "admin' OR '1'='1")
      .maybeSingle();

    expect(result).toEqual({ data: { staff_id: 'staff-1' }, error: null });
    expect(capturedQuery).toContain('"username" = $1');
    expect(capturedQuery).not.toContain("admin' OR '1'='1");
    expect(capturedArgs).toEqual(["admin' OR '1'='1"]);

    const invalidColumn = await privateClient
      .from('staff_auth_identities')
      .select('staff_id; DROP TABLE staff_profiles')
      .maybeSingle();
    expect(invalidColumn.error).not.toBeNull();
    expect(invalidColumn.data).toBeNull();
  });

  it('parameterizes batched bucket-key filters', async () => {
    let capturedQuery = '';
    let capturedArgs: unknown[] = [];
    const privateClient = createPrivateSchemaClient(async (query, args) => {
      capturedQuery = query;
      capturedArgs = args;
      return { rows: [], rowCount: 0 };
    });
    const bucketKeys = ["first' OR TRUE --", 'second-bucket'];

    await privateClient
      .from('auth_rate_limits')
      .select('bucket_key, attempts, window_started_at, locked_until')
      .in('bucket_key', bucketKeys);

    expect(capturedQuery).toContain('"bucket_key" IN ($1, $2)');
    expect(capturedQuery).not.toContain(bucketKeys[0]);
    expect(capturedArgs).toEqual(bucketKeys);
  });

  it('retrieves both rate-limit buckets in one read and preserves active lockouts', async () => {
    const { checkRateLimits } = await import('../supabase/functions/_shared/supabaseAdmin.ts');
    const bucketKeys = ['ip-bucket', 'user-bucket'];
    const futureLock = new Date(Date.now() + 120_000).toISOString();
    let queriedKeys: unknown[] = [];
    let queryCount = 0;
    const privateClient = {
      from: (table: string) => ({
        select: (columns: string) => ({
          in: (column: string, values: unknown[]) => {
            expect(table).toBe('auth_rate_limits');
            expect(columns).toContain('bucket_key');
            expect(column).toBe('bucket_key');
            queriedKeys = values;
            queryCount++;
            return Promise.resolve({
              data: [
                { bucket_key: 'ip-bucket', attempts: 5, locked_until: futureLock },
                { bucket_key: 'user-bucket', attempts: 3, locked_until: null },
              ],
              error: null,
            });
          },
        }),
      }),
    } as unknown as Parameters<typeof checkRateLimits>[0];

    const results = await checkRateLimits(privateClient, bucketKeys);

    expect(queryCount).toBe(1);
    expect(queriedKeys).toEqual(bucketKeys);
    expect(results).toEqual([
      { blocked: true, attempts: 5, retryAfterMinutes: 2 },
      { blocked: false, attempts: 0, retryAfterMinutes: 0 },
    ]);
  });

  it('treats missing buckets as unlocked and expired locks as cleared', async () => {
    const { checkRateLimits } = await import('../supabase/functions/_shared/supabaseAdmin.ts');
    const privateClient = {
      from: () => ({
        select: () => ({
          in: () =>
            Promise.resolve({
              data: [
                {
                  bucket_key: 'expired-bucket',
                  attempts: 5,
                  locked_until: new Date(Date.now() - 1_000).toISOString(),
                },
              ],
              error: null,
            }),
        }),
      }),
    } as unknown as Parameters<typeof checkRateLimits>[0];

    const results = await checkRateLimits(privateClient, ['expired-bucket', 'missing-bucket']);

    expect(results).toEqual([
      { blocked: false, attempts: 0, retryAfterMinutes: 0 },
      { blocked: false, attempts: 0, retryAfterMinutes: 0 },
    ]);
  });

  it('fails closed on batched rate-limit database errors and timeouts', async () => {
    const { checkRateLimits } = await import('../supabase/functions/_shared/supabaseAdmin.ts');
    const failedClient = {
      from: () => ({
        select: () => ({
          in: () =>
            Promise.resolve({
              data: null,
              error: { message: 'Private database query failed.' },
            }),
        }),
      }),
    } as unknown as Parameters<typeof checkRateLimits>[0];
    const timedOutClient = {
      from: () => ({
        select: () => ({
          in: () => new Promise(() => {}),
        }),
      }),
    } as unknown as Parameters<typeof checkRateLimits>[0];

    const failed = await checkRateLimits(failedClient, ['ip-bucket', 'user-bucket']);
    const timedOut = await checkRateLimits(timedOutClient, ['ip-bucket', 'user-bucket'], 10);

    expect(failed.every(result => result.unavailable && result.blocked)).toBe(true);
    expect(timedOut.every(result => result.unavailable && result.blocked)).toBe(true);
  });

  it('sets the service role inside a transaction and rolls back failed queries', async () => {
    const statements: string[] = [];
    let released = false;
    const pool = {
      async connect() {
        return {
          async queryObject(query: string) {
            statements.push(query);
            if (query === 'SELECT broken') throw new Error('query failed');
            return { rows: [], rowCount: 0 };
          },
          release() {
            released = true;
          },
        };
      },
    } as unknown as Parameters<typeof executeAsServiceRole>[0];

    await expect(executeAsServiceRole(pool, 'SELECT broken', [])).rejects.toThrow('query failed');
    expect(statements).toEqual([
      'BEGIN',
      'SET LOCAL ROLE service_role',
      "SET LOCAL statement_timeout = '5000ms'",
      'SELECT broken',
      'ROLLBACK',
    ]);
    expect(released).toBe(true);
  });
});

describe('2. Shared Edge Security Utilities (CORS, Timing-Safe, IP, Parent HMAC Token)', () => {
  it('enforces exact CORS origin allowlist and omits ACAO for unknown origins', () => {
    const okReq = new Request('https://fn.test', { headers: { origin: 'https://portal.gma.ac.zm' } });
    const badReq = new Request('https://fn.test', { headers: { origin: 'https://evil.attacker.com' } });

    const okRes = corsMod.buildCorsHeaders(okReq);
    const badRes = corsMod.buildCorsHeaders(badReq);

    expect(okRes.allowed).toBe(true);
    expect(okRes.headers['Access-Control-Allow-Origin']).toBe('https://portal.gma.ac.zm');
    expect(badRes.allowed).toBe(false);
    expect(badRes.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('performs fixed-length SHA-256 constant-time comparisons without length leaks', async () => {
    expect(await sharedMod.timingSafeEqualStrings('alpha-secret', 'alpha-secret')).toBe(true);
    expect(await sharedMod.timingSafeEqualStrings('alpha-secret', 'alpha')).toBe(false);
    expect(await sharedMod.timingSafeEqualStrings('', '')).toBe(false);
  });

  it('uses exactly one configured proxy header and falls back to unknown without verified configuration', () => {
    const req1 = new Request('https://fn.test', {
      headers: {
        'x-forwarded-for': '10.0.0.1, 198.51.100.77',
        'cf-connecting-ip': '203.0.113.5',
        'x-real-ip': '203.0.113.99',
      },
    });
    expect(sharedMod.extractClientIp(req1)).toBe('203.0.113.5');

    denoEnvMap.set('GMA_TRUSTED_PROXY_IP_HEADER', 'x-forwarded-for');
    const req2 = new Request('https://fn.test', {
      headers: {
        'x-forwarded-for': '127.0.0.1, 198.51.100.99',
        'cf-connecting-ip': '203.0.113.5',
      },
    });
    expect(sharedMod.extractClientIp(req2)).toBe('198.51.100.99');

    denoEnvMap.set('GMA_TRUSTED_PROXY_IP_HEADER', 'cf-connecting-ip,x-real-ip');
    expect(sharedMod.extractClientIp(req1)).toBe('unknown');

    denoEnvMap.delete('GMA_TRUSTED_PROXY_IP_HEADER');
    const callerControlled = new Request('https://fn.test', {
      headers: { 'x-real-ip': '203.0.113.250', 'cf-connecting-ip': '203.0.113.251' },
    });
    expect(sharedMod.extractClientIp(callerControlled)).toBe('unknown');
    resetEnv();
  });

  it('fails closed on PIN database errors, malformed results and verification timeout', async () => {
    const errorClient = {
      rpc: () => Promise.resolve({ data: null, error: new Error('database unavailable') }),
    } as unknown as Parameters<typeof sharedMod.verifyLearnerPinWithTimeout>[0];

    const errorResult = await sharedMod.verifyLearnerPinWithTimeout(
      errorClient,
      'GMA-2026-001',
      '4829',
      50
    );
    expect(errorResult.unavailable).toBe(true);
    expect(errorResult.ok).toBe(false);
    expect(errorResult.learnerId).toBeNull();

    const malformedClient = {
      rpc: () => Promise.resolve({ data: [{ unexpected: true }], error: null }),
    } as unknown as Parameters<typeof sharedMod.verifyLearnerPinWithTimeout>[0];

    const malformedResult = await sharedMod.verifyLearnerPinWithTimeout(
      malformedClient,
      'GMA-2026-001',
      '4829',
      50
    );
    expect(malformedResult.unavailable).toBe(true);
    expect(malformedResult.ok).toBe(false);

    const timeoutClient = {
      rpc: () => new Promise(() => {}),
    } as unknown as Parameters<typeof sharedMod.verifyLearnerPinWithTimeout>[0];

    const timeoutResult = await sharedMod.verifyLearnerPinWithTimeout(
      timeoutClient,
      'GMA-2026-001',
      '4829',
      10
    );
    expect(timeoutResult.unavailable).toBe(true);
    expect(timeoutResult.ok).toBe(false);
  });

  it('signs and verifies HMAC-SHA256 parent session tokens and rejects tampering', async () => {
    const token = await sharedMod.signParentSessionToken({
      learnerId: 'lrn-1',
      schoolId: 'sch-1',
      studentId: 'GMA-2026-001',
      pinSessionVersion: 0,
    });

    const ok = await sharedMod.verifyParentSessionToken(token);
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.claims.learnerId).toBe('lrn-1');
      expect(ok.claims.schoolId).toBe('sch-1');
    }

    const tampered = `${token.slice(0, -3)}xyz`;
    const bad = await sharedMod.verifyParentSessionToken(tampered);
    expect(bad.valid).toBe(false);

    // Changing server secret invalidates existing tokens
    denoEnvMap.set('GMA_PARENT_SESSION_SECRET', 'different-secret-that-is-over-24-chars');
    const wrongSecret = await sharedMod.verifyParentSessionToken(token);
    expect(wrongSecret.valid).toBe(false);
  });
});

describe('3. bootstrap-first-admin Edge Function Security', () => {
  it('uses a global bootstrap rate-limit bucket when trusted client IP is unavailable', async () => {
    const mock = createMockSupabase();
    denoEnvMap.delete('GMA_TRUSTED_PROXY_IP_HEADER');

    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await bootstrapMod.handleRequest(
        new Request('https://fn.test/bootstrap-first-admin', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'x-gma-bootstrap-token': 'invalid-token',
            'x-real-ip': `203.0.113.${attempt + 1}`,
            'cf-connecting-ip': `198.51.100.${attempt + 1}`,
          },
          body: JSON.stringify({}),
        }),
        mock.deps
      );
      expect(response.status).toBe(403);
    }

    const locked = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'x-gma-bootstrap-token': 'super-secret-bootstrap-token-2026-gma',
          'x-real-ip': '203.0.113.250',
          'cf-connecting-ip': '198.51.100.250',
        },
        body: JSON.stringify({}),
      }),
      mock.deps
    );

    const limitRows = mock.state.tables['gma_private.auth_rate_limits'];
    expect(locked.status).toBe(429);
    expect(limitRows).toHaveLength(1);
    expect(limitRows[0].scope).toBe('bootstrap');
    expect(limitRows[0].attempts).toBe(5);
  });

  it('checks both lock state and admin rows on GET, rejects invalid tokens with rate-limit lockout, provisions gma.century once, and blocks replay with 409', async () => {
    denoEnvMap.set('GMA_TRUSTED_PROXY_IP_HEADER', 'x-real-ip');
    const mock = createMockSupabase();

    // Initial GET: unbootstrapped
    const getBefore = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', { method: 'GET' }),
      mock.deps
    );
    expect(getBefore.status).toBe(200);
    expect(await getBefore.json()).toEqual({ bootstrapped: false });

    // 5 bad secret attempts -> 403, then 6th -> 429
    for (let i = 0; i < 5; i++) {
      const bad = await bootstrapMod.handleRequest(
        new Request('https://fn.test/bootstrap-first-admin', {
          method: 'POST',
          headers: { 'x-gma-bootstrap-token': 'wrong-token', 'x-real-ip': '203.0.113.10' },
          body: JSON.stringify({}),
        }),
        mock.deps
      );
      expect(bad.status).toBe(403);
    }
    const locked = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', {
        method: 'POST',
        headers: { 'x-gma-bootstrap-token': 'super-secret-bootstrap-token-2026-gma', 'x-real-ip': '203.0.113.10' },
        body: JSON.stringify({}),
      }),
      mock.deps
    );
    expect(locked.status).toBe(429);

    // Valid IP succeeds once for gma.century (no hardcoded credential in repo; supplied per request)
    const validRes = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', {
        method: 'POST',
        headers: {
          'x-gma-bootstrap-token': 'super-secret-bootstrap-token-2026-gma',
          'x-real-ip': '203.0.113.11',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Century Admin',
          username: 'gma.century',
          password: 'TestOnlyTempValue#2026',
          phone: '+260970000001',
        }),
      }),
      mock.deps
    );
    expect(validRes.status).toBe(201);
    const validJson = await validRes.json();
    expect(validJson.success).toBe(true);
    expect(validJson.admin.username).toBe('gma.century');
    expect(mock.state.tables['public.audit_logs'].some(a => a.action === 'FIRST_ADMIN_BOOTSTRAPPED')).toBe(true);

    // GET now returns bootstrapped: true, replay POST returns 409
    const getAfter = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', { method: 'GET' }),
      mock.deps
    );
    expect(await getAfter.json()).toEqual({ bootstrapped: true });

    const replay = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', {
        method: 'POST',
        headers: {
          'x-gma-bootstrap-token': 'super-secret-bootstrap-token-2026-gma',
          'x-real-ip': '203.0.113.12',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Second Admin',
          username: 'second.admin',
          password: 'TestOnlyTempValue#2026',
        }),
      }),
      mock.deps
    );
    expect(replay.status).toBe(409);
  });

  it('rolls back Auth user, staff profile, and identity when singleton bootstrap lock races (23505)', async () => {
    denoEnvMap.set('GMA_TRUSTED_PROXY_IP_HEADER', 'x-real-ip');
    const mock = createMockSupabase({ forceErrorOnTable: 'gma_private.system_bootstrap_state' });
    const res = await bootstrapMod.handleRequest(
      new Request('https://fn.test/bootstrap-first-admin', {
        method: 'POST',
        headers: {
          'x-gma-bootstrap-token': 'super-secret-bootstrap-token-2026-gma',
          'x-real-ip': '203.0.113.15',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Race Admin',
          username: 'gma.century',
          password: 'TestOnlyTempValue#2026',
        }),
      }),
      mock.deps
    );
    expect(res.status).toBe(409);
    expect(mock.state.authUsers.length).toBe(0);
    expect(mock.state.tables['public.staff_profiles'].length).toBe(0);
    expect(mock.state.tables['gma_private.staff_auth_identities'].length).toBe(0);
  });
});

describe('4. admin-manage-staff, staff-login, & staff-change-password Flows', () => {
  function seedSchoolAndAdmin(mock: ReturnType<typeof createMockSupabase>) {
    const schoolId = 'sch-gma-1';
    const classId = 'cls-f3-blue';
    const subjectId = 'sub-math-1';
    const adminAuthId = 'auth-admin-1';
    const adminStaffId = 'staff-admin-1';
    const adminToken = 'token-admin-1';

    mock.state.tables['public.schools'].push({ id: schoolId, code: 'GMA', name: 'Growing Minds Academy' });
    mock.state.tables['public.school_classes'].push({ id: classId, school_id: schoolId, name: 'Form 3 Blue', grade_level: 'Form 3' });
    mock.state.tables['public.subjects'].push({ id: subjectId, school_id: schoolId, name: 'Mathematics', code: 'MATH-01' });
    mock.state.authUsers.push({
      id: adminAuthId,
      email: 'staff.gma.admin@auth.gma.internal',
      password: 'AdminInitialPass#2026',
    });
    mock.state.tokensToUserId.set(adminToken, adminAuthId);
    mock.state.tables['public.staff_profiles'].push({
      id: adminStaffId,
      school_id: schoolId,
      auth_user_id: adminAuthId,
      staff_code: 'STAFF-GMA-001',
      username: 'gma.century',
      full_name: 'Century Admin',
      role: 'admin',
      status: 'active',
      must_change_password: false,
    });

    return { schoolId, classId, subjectId, adminStaffId, adminToken };
  }

  it('persists assignedClasses, enforces last-admin lock, revokes sessions on reset, hydrates login assignments, and enforces password rotation', async () => {
    const mock = createMockSupabase();
    const { classId, subjectId, adminStaffId, adminToken } = seedSchoolAndAdmin(mock);

    // 1. Last active admin cannot deactivate self (409)
    const lastAdminRes = await adminManageMod.handleRequest(
      new Request('https://fn.test/admin-manage-staff', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'update_account', staffId: adminStaffId, status: 'inactive' }),
      }),
      mock.deps
    );
    expect(lastAdminRes.status).toBe(409);

    // 2. Rejects cross-school/nonexistent class allocation cleanly
    const badAllocRes = await adminManageMod.handleRequest(
      new Request('https://fn.test/admin-manage-staff', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'create_staff',
          fullName: 'Chipo Moyo',
          staffId: 'STAFF-GMA-002',
          username: 'cmoyo',
          password: 'TempTeacherPass#2026',
          role: 'teacher',
          phone: '0971111111',
          assignedClasses: [{ classId: 'foreign-class-id', subjectIds: [subjectId], isClassTeacher: true }],
        }),
      }),
      mock.deps
    );
    expect(badAllocRes.status).toBe(400);
    expect(mock.state.tables['public.staff_profiles'].length).toBe(1);

    // 3. Provision teacher with real class + subject assignments
    const createRes = await adminManageMod.handleRequest(
      new Request('https://fn.test/admin-manage-staff', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'create_staff',
          fullName: 'Chipo Moyo',
          staffId: 'STAFF-GMA-002',
          username: 'cmoyo',
          password: 'TempTeacherPass#2026',
          role: 'teacher',
          phone: '0971111111',
          assignedClasses: [{ classId, subjectIds: [subjectId], isClassTeacher: true }],
        }),
      }),
      mock.deps
    );
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    expect(createdJson.staff.assignedClasses).toEqual([
      { classId, className: 'Form 3 Blue', subjectIds: [subjectId], isClassTeacher: true },
    ]);
    const teacherId = createdJson.staff.id as string;

    // 4. staff-login returns hydrated assignedClasses and uniform 401 on wrong password
    const badLogin = await staffLoginMod.handleRequest(
      new Request('https://fn.test/staff-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.50' },
        body: JSON.stringify({ username: 'cmoyo', password: 'WrongPassword!' }),
      }),
      mock.deps
    );
    expect(badLogin.status).toBe(401);
    expect(await badLogin.json()).toEqual({ success: false, error: 'Invalid username or password.' });

    const okLogin = await staffLoginMod.handleRequest(
      new Request('https://fn.test/staff-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.50' },
        body: JSON.stringify({ username: 'cmoyo', password: 'TempTeacherPass#2026' }),
      }),
      mock.deps
    );
    expect(okLogin.status).toBe(200);
    const loginJson = await okLogin.json();
    expect(loginJson.staff.mustChangePassword).toBe(true);
    expect(loginJson.staff.assignedClasses).toEqual([
      { classId, className: 'Form 3 Blue', subjectIds: [subjectId], isClassTeacher: true },
    ]);
    const teacherToken = loginJson.session.access_token as string;

    // 5. staff-change-password rejects wrong current password, succeeds with valid current password, clears must_change_password
    const wrongCurPw = await staffChangePwMod.handleRequest(
      new Request('https://fn.test/staff-change-password', {
        method: 'POST',
        headers: { authorization: `Bearer ${teacherToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'WrongCurrentPassword', newPassword: 'NewTeacherPass#2026' }),
      }),
      mock.deps
    );
    expect(wrongCurPw.status).toBe(401);

    const changePwOk = await staffChangePwMod.handleRequest(
      new Request('https://fn.test/staff-change-password', {
        method: 'POST',
        headers: { authorization: `Bearer ${teacherToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'TempTeacherPass#2026', newPassword: 'NewTeacherPass#2026' }),
      }),
      mock.deps
    );
    expect(changePwOk.status).toBe(200);
    const changePwJson = await changePwOk.json();
    expect(changePwJson.mustChangePassword).toBe(false);
    expect(mock.state.revokedAuthUserIds.length).toBeGreaterThan(0);

    // 6. Admin reset password revokes active sessions and re-enables must_change_password
    const prevRevokes = mock.state.revokedAuthUserIds.length;
    const resetRes = await adminManageMod.handleRequest(
      new Request('https://fn.test/admin-manage-staff', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'reset_password',
          staffId: teacherId,
          newPassword: 'ResetTeacherPass#2026',
          mustChangePassword: true,
        }),
      }),
      mock.deps
    );
    expect(resetRes.status).toBe(200);
    expect(mock.state.revokedAuthUserIds.length).toBe(prevRevokes + 1);

    // 7. Deactivated account login returns identical 401 message (no inactive-account oracle)
    await adminManageMod.handleRequest(
      new Request('https://fn.test/admin-manage-staff', {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'update_account', staffId: teacherId, status: 'inactive' }),
      }),
      mock.deps
    );
    const inactiveLogin = await staffLoginMod.handleRequest(
      new Request('https://fn.test/staff-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.51' },
        body: JSON.stringify({ username: 'cmoyo', password: 'ResetTeacherPass#2026' }),
      }),
      mock.deps
    );
    expect(inactiveLogin.status).toBe(401);
    expect(await inactiveLogin.json()).toEqual({ success: false, error: 'Invalid username or password.' });
  });
});

describe('5. parent-pin-auth Auth Token, Rate Limiting, & Snapshot Isolation', () => {
  it('enforces authenticated HMAC token for change_pin & get_published_report, CSPRNG admin reset, and snapshot isolation', async () => {
    const mock = createMockSupabase();
    const schoolId = 'sch-gma-1';
    const classId = 'cls-1';
    const learnerId = 'lrn-1';
    const otherLearnerId = 'lrn-2';

    mock.state.tables['public.school_classes'].push({ id: classId, school_id: schoolId, name: 'Form 3 Blue', grade_level: 'Form 3' });
    mock.state.tables['public.learners'].push(
      {
        id: learnerId,
        school_id: schoolId,
        student_id: 'GMA-2026-001',
        first_name: 'Tinashe',
        last_name: 'Banda',
        gender: 'M',
        date_of_birth: '2011-03-14',
        current_class_id: classId,
        parent_name: 'Grace Banda',
        parent_phone: '0972222222',
        status: 'active',
        enrollment_year: 2026,
      },
      {
        id: otherLearnerId,
        school_id: schoolId,
        student_id: 'GMA-2026-002',
        first_name: 'Other',
        last_name: 'Learner',
        gender: 'F',
        date_of_birth: '2011-05-02',
        current_class_id: classId,
        parent_name: 'Parent Two',
        parent_phone: '0973333333',
        status: 'active',
        enrollment_year: 2026,
      }
    );
    mock.state.pins.set(learnerId, { pin: '4829', mustChange: true, failedAttempts: 0, lockedUntil: null, pinSessionVersion: 1 });
    (mock.state.tables['gma_private.learner_pin_credentials'] ||= []).push({
      learner_id: learnerId,
      school_id: schoolId,
      pin_session_version: 1,
    });
    mock.state.tables['public.report_card_snapshots'].push(
      {
        id: 'snap-pub-1',
        school_id: schoolId,
        learner_id: learnerId,
        academic_term_id: 'term-1',
        is_current: true,
        status: 'published',
        verification_code: 'GMA-V1',
        published_at: '2026-04-05T10:00:00Z',
      },
      {
        id: 'snap-superseded',
        school_id: schoolId,
        learner_id: learnerId,
        academic_term_id: 'term-1',
        is_current: false,
        status: 'superseded',
        verification_code: 'GMA-V0',
        published_at: '2026-04-04T10:00:00Z',
      },
      {
        id: 'snap-other-learner',
        school_id: schoolId,
        learner_id: otherLearnerId,
        academic_term_id: 'term-1',
        is_current: true,
        status: 'published',
        verification_code: 'GMA-OTHER',
        published_at: '2026-04-05T10:00:00Z',
      }
    );

    // 1. Unauthenticated change_pin MUST be rejected (401)
    const unauthChange = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'change_pin', learnerId, oldPin: '4829', newPin: '9173' }),
      }),
      mock.deps
    );
    expect(unauthChange.status).toBe(401);

    // 2. verify_pin issues signed parentToken + mustChangePin
    const verifyOk = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.80' },
        body: JSON.stringify({ action: 'verify_pin', studentId: 'GMA-2026-001', pin: '4829' }),
      }),
      mock.deps
    );
    expect(verifyOk.status).toBe(200);
    const verifyJson = await verifyOk.json();
    expect(verifyJson.mustChangePin).toBe(true);
    expect(typeof verifyJson.parentToken).toBe('string');
    const parentToken = verifyJson.parentToken as string;

    // 3. Cross-learner access using valid parentToken MUST be rejected (403)
    const crossChange = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gma-parent-token': parentToken },
        body: JSON.stringify({ action: 'change_pin', learnerId: otherLearnerId, oldPin: '4829', newPin: '9173' }),
      }),
      mock.deps
    );
    expect(crossChange.status).toBe(403);

    // 4. Valid change_pin succeeds and clears mustChangePin
    const changeOk = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gma-parent-token': parentToken },
        body: JSON.stringify({ action: 'change_pin', learnerId, oldPin: '4829', newPin: '9173' }),
      }),
      mock.deps
    );
    expect(changeOk.status).toBe(200);
    const changedJson = await changeOk.json();
    expect(typeof changedJson.parentToken).toBe('string');
    expect(mock.state.pins.get(learnerId)?.pin).toBe('9173');
    expect(mock.state.pins.get(learnerId)?.mustChange).toBe(false);

    // The old parent token is revoked by the PIN-session revision.
    const oldTokenReport = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gma-parent-token': parentToken },
        body: JSON.stringify({ action: 'get_published_report', learnerId }),
      }),
      mock.deps
    );
    expect(oldTokenReport.status).toBe(401);

    // The change response provides a new token tied to the incremented PIN-session revision.
    const reportRes = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gma-parent-token': changedJson.parentToken as string },
        body: JSON.stringify({ action: 'get_published_report', learnerId }),
      }),
      mock.deps
    );
    expect(reportRes.status).toBe(200);
    const reportJson = await reportRes.json();
    expect(reportJson.snapshots.length).toBe(1);
    expect(reportJson.snapshots[0].id).toBe('snap-pub-1');

    // 6. Rate limiting locks after 5 wrong PIN attempts across verify_pin with uniform error message
    for (let i = 0; i < 5; i++) {
      const badPin = await parentPinMod.handleRequest(
        new Request('https://fn.test/parent-pin-auth', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.81' },
          body: JSON.stringify({ action: 'verify_pin', studentId: 'GMA-2026-001', pin: '0000' }),
        }),
        mock.deps
      );
      expect(badPin.status).toBe(401);
      expect(await badPin.json()).toEqual({ success: false, error: 'Invalid Student ID or PIN.' });
    }
    const lockedPin = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.81' },
        body: JSON.stringify({ action: 'verify_pin', studentId: 'GMA-2026-001', pin: '9173' }),
      }),
      mock.deps
    );
    expect(lockedPin.status).toBe(429);

    // 7. Non-admin admin_reset_pin denied & audited
    mock.state.authUsers.push({ id: 'auth-teacher-1', email: 't@auth.gma.internal', password: 'x' });
    mock.state.tokensToUserId.set('teacher-jwt', 'auth-teacher-1');
    mock.state.tables['public.staff_profiles'].push({
      id: 'staff-t-1',
      school_id: schoolId,
      auth_user_id: 'auth-teacher-1',
      full_name: 'Teacher One',
      role: 'teacher',
      status: 'active',
    });
    const deniedReset = await parentPinMod.handleRequest(
      new Request('https://fn.test/parent-pin-auth', {
        method: 'POST',
        headers: { authorization: 'Bearer teacher-jwt', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'admin_reset_pin', learnerId }),
      }),
      mock.deps
    );
    expect(deniedReset.status).toBe(403);
    expect(mock.state.tables['public.audit_logs'].some(a => a.action === 'PARENT_PIN_RESET_DENIED')).toBe(true);
  });
});

describe('6. PortalService Boundary, In-Memory Token, & Local Academic Workflow Gates', () => {
  it('keeps workflowsSwitchedToRemote false and enforces workflow completeness & reapproval gates', async () => {
    const { PortalService } = await import('../src/services/api/portalService');
    const service = new PortalService();

    expect(service.getBackendReadiness().workflowsSwitchedToRemote).toBe(false);
    expect(service.hasParentToken()).toBe(false);

    // Remote governance fails closed when Supabase is not configured in test runtime
    service.setSession({ id: 'adm-1', name: 'Admin User', role: 'admin' });
    const remoteRes = await service.provisionStaffAccountRemote({
      fullName: 'Test Staff',
      staffId: 'STAFF-GMA-900',
      username: 'tstaff',
      password: 'TempPassword#2026',
      role: 'teacher',
      phone: '0970000000',
    });
    expect(remoteRes.success).toBe(false);

    // Build real workflow entities locally to test academic integrity gates
    const ay = service.addAcademicYear({
      name: '2026',
      isCurrent: true,
      startDate: '2026-01-10',
      endDate: '2026-12-05',
    });
    const term = service.addAcademicTerm({
      yearId: ay.id,
      name: 'Term 1',
      isCurrent: true,
      totalDays: 60,
      startDate: '2026-01-13',
      endDate: '2026-04-04',
      resultsPublished: false,
    });
    const cls = service.addClass({
      name: 'Form 3 Blue',
      gradeLevel: 'Form 3',
      section: 'Secondary',
      classTeacherId: 't-1',
      classTeacherName: 'Teacher One',
    });
    const subj = service.addSubject({
      code: 'MATH-01',
      name: 'Mathematics',
      category: 'Core',
      gradesApplicable: ['Form 3'],
    });
    const lrn1 = service.addLearner({
      firstName: 'L1',
      lastName: 'One',
      gender: 'M',
      dob: '2011-01-01',
      classId: cls.id,
      className: cls.name,
      gradeLevel: cls.gradeLevel,
      parentName: 'Parent 1',
      parentPhone: '0971000001',
    });
    const lrn2 = service.addLearner({
      firstName: 'L2',
      lastName: 'Two',
      gender: 'F',
      dob: '2011-02-02',
      classId: cls.id,
      className: cls.name,
      gradeLevel: cls.gradeLevel,
      parentName: 'Parent 2',
      parentPhone: '0971000002',
    });
    const curriculum = await service.setClassSubjectsAsync(cls.id, term.id, [
      { subjectId: subj.id, isCompulsory: true },
    ]);
    expect(curriculum.success).toBe(true);

    // Teacher saves incomplete marks -> submitClassResults must block
    service.setSession({ id: 't-1', name: 'Teacher One', role: 'teacher' });
    const invalidMarks = await service.saveSubjectMarks(cls.id, subj.id, term.id, [
      { learnerId: lrn1.id, caMark: 101, examMark: 70 },
    ]);
    expect(invalidMarks.errorCode).toBe('VALIDATION_ERROR');
    expect(service.getResults(cls.id, subj.id, term.id)).toHaveLength(0);
    await service.saveSubjectMarks(cls.id, subj.id, term.id, [
      { learnerId: lrn1.id, caMark: 80, examMark: null },
    ]);
    expect(service.getResults(cls.id, subj.id, term.id)[0]).toMatchObject({
      caMark: 80,
      examMark: null,
      finalMark: null,
    });
    const incompleteSubmit = await service.submitClassResults(cls.id, subj.id, term.id);
    expect(incompleteSubmit.success).toBe(false);

    // Completing all expected learner assessments allows submission
    await service.saveSubjectMarks(cls.id, subj.id, term.id, [
      { learnerId: lrn2.id, caMark: 60, examMark: 65 },
    ]);
    expect((await service.submitClassResults(cls.id, subj.id, term.id)).success).toBe(false);
    await service.saveSubjectMarks(cls.id, subj.id, term.id, [
      { learnerId: lrn1.id, caMark: 80, examMark: 70 },
    ]);
    const completeSubmit = await service.submitClassResults(cls.id, subj.id, term.id);
    expect(completeSubmit.success).toBe(true);

    const subm = service.getSubmissions()[0];
    // Teacher cannot approve own submission
    expect(service.approveSubmission(subm.id, 'Self approve attempt')).toBe(false);

    // Admin cannot approve submission; only Headteacher approves
    service.setSession({ id: 'adm-1', name: 'Admin User', role: 'admin' });
    expect(service.approveSubmission(subm.id)).toBe(false);
    // Admin cannot publish unapproved submission
    expect(service.publishTermResults(term.id).success).toBe(false);

    // Headteacher approves
    service.setSession({ id: 'ht-1', name: 'Headteacher One', role: 'headteacher' });
    expect(service.approveSubmission(subm.id, 'Verified')).toBe(true);
    // Headteacher cannot publish
    expect(service.publishTermResults(term.id).success).toBe(false);

    // Correction request & authorization resets batch to 'submitted' requiring reapproval before publish
    service.setSession({ id: 't-1', name: 'Teacher One', role: 'teacher' });
    const corr = service.requestCorrection({
      learnerId: lrn1.id,
      learnerName: 'L1 One',
      studentId: lrn1.studentId,
      subjectId: subj.id,
      subjectName: subj.name,
      classId: cls.id,
      className: cls.name,
      termId: term.id,
      oldCaMark: 80,
      oldExamMark: 70,
      newCaMark: 85,
      newExamMark: 75,
      reason: 'Marking sheet addition error',
      requestedBy: 'Teacher One',
    });

    // Admin cannot publish while correction is pending
    service.setSession({ id: 'adm-1', name: 'Admin User', role: 'admin' });
    expect(service.publishTermResults(term.id).success).toBe(false);

    // Headteacher authorizes correction -> resets submission to 'submitted', so admin STILL cannot publish until reapproved
    service.setSession({ id: 'ht-1', name: 'Headteacher One', role: 'headteacher' });
    expect(service.authorizeCorrection(corr.id)).toBe(true);
    expect(service.getSubmissions()[0].status).toBe('submitted');

    service.setSession({ id: 'adm-1', name: 'Admin User', role: 'admin' });
    expect(service.publishTermResults(term.id).success).toBe(false);

    // Headteacher reapproves -> Admin publishes successfully
    service.setSession({ id: 'ht-1', name: 'Headteacher One', role: 'headteacher' });
    expect(service.approveSubmission(subm.id, 'Re-verified after correction')).toBe(true);

    service.setSession({ id: 'adm-1', name: 'Admin User', role: 'admin' });
    expect(service.publishTermResults(term.id).success).toBe(true);
    expect(service.getSubmissions()[0].status).toBe('published');

    // Audit log must never have forged roles
    const latestAudit = service.getAuditLogs()[0];
    expect(latestAudit.userRole).toBe('admin');

    // Parent token never stored in localStorage
    expect(memoryStorage.get('gma_parent_token')).toBeUndefined();
  });
});

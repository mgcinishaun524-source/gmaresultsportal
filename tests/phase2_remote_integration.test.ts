import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { plugin } from 'bun';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_GRADING_SCALE } from '../src/services/api/portalDefaults';

// Resolve Deno esm.sh @supabase/supabase-js import to local npm package for Bun tests
plugin({
  name: 'supabase-esm-sh-shim-p2',
  setup(build) {
    build.onLoad({ filter: /supabase-js/, namespace: 'https' }, () => ({
      contents: `export * from ${JSON.stringify(path.resolve(process.cwd(), 'node_modules/@supabase/supabase-js/dist/index.mjs'))};`,
      loader: 'js',
    }));
  },
});

// Provide isolated browser storage + navigator globals for PortalService under Bun
const memoryStorage = new Map<string, string>();
let mockOnline = true;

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

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    get onLine() {
      return mockOnline;
    },
  },
});

// Deno.env polyfill for Edge Function handlers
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
  denoEnvMap.set('GMA_TRUSTED_PROXY_IP_HEADER', 'x-real-ip');
  denoEnvMap.set('GMA_INTERNAL_AUTH_DOMAIN', 'auth.gma.internal');
  denoEnvMap.set('GMA_DEFAULT_SCHOOL_NAME', 'Growing Minds Academy');
}

const WORKFLOW_LOCKED_TABLES = new Set([
  'public.subject_results',
  'public.class_result_submissions',
  'public.correction_requests',
  'public.terminal_comments',
  'public.attendance_records',
  'public.report_card_snapshots',
  'public.audit_logs',
]);

interface MockServerState {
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
  tokensToUserId: Map<string, string>;
  activeAccessToken: string | null;
  clockSeq: number;
}

function createPhase2MockSupabase(
  edgeHandlers: {
    bootstrap: typeof import('../supabase/functions/bootstrap-first-admin/index.ts');
    staffLogin: typeof import('../supabase/functions/staff-login/index.ts');
    staffChangePw: typeof import('../supabase/functions/staff-change-password/index.ts');
    adminManage: typeof import('../supabase/functions/admin-manage-staff/index.ts');
    parentPin: typeof import('../supabase/functions/parent-pin-auth/index.ts');
  }
) {
  const state: MockServerState = {
    tables: {
      'public.schools': [],
      'public.school_settings': [],
      'public.school_sections': [],
      'public.school_grades': [],
      'public.academic_years': [],
      'public.academic_terms': [],
      'public.staff_profiles': [],
      'public.school_classes': [],
      'public.subjects': [],
      'public.staff_class_assignments': [],
      'public.staff_subject_assignments': [],
      'public.learners': [],
      'public.learner_enrollments': [],
      'public.class_subjects': [],
      'public.learner_subject_enrollments': [],
      'public.assessment_configs': [],
      'public.grading_scales': [],
      'public.subject_results': [],
      'public.class_result_submissions': [],
      'public.correction_requests': [],
      'public.terminal_comments': [],
      'public.attendance_records': [],
      'public.report_card_snapshots': [],
      'public.audit_logs': [],
      'gma_private.system_bootstrap_state': [],
      'gma_private.staff_auth_identities': [],
      'gma_private.auth_rate_limits': [],
    },
    authUsers: [],
    revokedAuthUserIds: [],
    pins: new Map(),
    tokensToUserId: new Map(),
    activeAccessToken: null,
    clockSeq: 1,
  };

  const nextIso = () => {
    const base = new Date('2026-11-23T08:00:00.000Z').getTime();
    state.clockSeq += 1;
    return new Date(base + state.clockSeq * 1000).toISOString();
  };

  const getActiveActor = () => {
    if (!state.activeAccessToken) return null;
    const uid = state.tokensToUserId.get(state.activeAccessToken);
    if (!uid) return null;
    const staff = (state.tables['public.staff_profiles'] || []).find(s => s.auth_user_id === uid);
    return staff || null;
  };

  const requireActiveStaff = () => {
    const actor = getActiveActor();
    if (!actor || actor.status !== 'active') {
      throw new Error('Authentication required: only authenticated active staff members may invoke this operation.');
    }
    return actor;
  };

  const isClassTeacher = (staffId: string, classId: string) => {
    const cls = (state.tables['public.school_classes'] || []).find(c => c.id === classId);
    if (cls && cls.class_teacher_staff_id === staffId) return true;
    return (state.tables['public.staff_class_assignments'] || []).some(
      a => a.staff_id === staffId && a.class_id === classId && a.is_class_teacher === true
    );
  };

  const isSubjectTeacher = (staffId: string, classId: string, subjectId: string) => {
    return (state.tables['public.staff_subject_assignments'] || []).some(
      a => a.staff_id === staffId && a.class_id === classId && a.subject_id === subjectId
    );
  };

  const resolveAssessmentConfig = (schoolId: string, termId: string) => {
    const rows = (state.tables['public.assessment_configs'] || []).filter(c => c.school_id === schoolId);
    const termCfg = rows.find(c => c.academic_term_id === termId);
    const globalCfg = rows.find(c => !c.academic_term_id && !c.academic_year_id);
    const row = termCfg || globalCfg;
    return {
      caWeight: Number(row?.ca_weight ?? 30),
      examWeight: Number(row?.exam_weight ?? 70),
      maxCaMark: Number(row?.max_ca_mark ?? 100),
      maxExamMark: Number(row?.max_exam_mark ?? 100),
      passMark: Number(row?.pass_mark ?? 50),
    };
  };

  const resolveGradingScale = (schoolId: string, termId: string) => {
    const rows = (state.tables['public.grading_scales'] || []).filter(g => g.school_id === schoolId);
    const termScale = rows.filter(g => g.academic_term_id === termId);
    const active = termScale.length > 0 ? termScale : rows.filter(g => !g.academic_term_id && !g.academic_year_id);
    if (active.length === 0) {
      return DEFAULT_GRADING_SCALE.map(tier => ({ ...tier }));
    }
    return active.map(r => ({
      minMark: Number(r.min_score),
      maxMark: Number(r.max_score),
      grade: String(r.grade),
      gpaPoint: Number(r.gpa_point),
      descriptor: String(r.descriptor),
    }));
  };

  const computeMarkAndGrade = (
    schoolId: string,
    termId: string,
    caMark: number | null,
    examMark: number | null
  ) => {
    const cfg = resolveAssessmentConfig(schoolId, termId);
    if (caMark !== null && (caMark < 0 || caMark > cfg.maxCaMark)) {
      throw new Error(`CA mark exceeds allowed bounds (0..${cfg.maxCaMark}).`);
    }
    if (examMark !== null && (examMark < 0 || examMark > cfg.maxExamMark)) {
      throw new Error(`Exam mark exceeds allowed bounds (0..${cfg.maxExamMark}).`);
    }
    if (caMark === null || examMark === null) {
      return { finalMark: null, grade: null };
    }
    const caPct = (caMark / cfg.maxCaMark) * cfg.caWeight;
    const examPct = (examMark / cfg.maxExamMark) * cfg.examWeight;
    const finalMark = Math.round((caPct + examPct) * 10) / 10;
    const scale = resolveGradingScale(schoolId, termId);
    const rounded = Math.round(finalMark);
    const tier = scale.find(t => rounded >= t.minMark && rounded <= t.maxMark) || scale[scale.length - 1];
    return { finalMark, grade: tier?.grade || 'U' };
  };

  const appendAudit = (
    schoolId: string,
    actor: Record<string, unknown> | null,
    action: string,
    details: string,
    targetId?: string | null
  ) => {
    state.tables['public.audit_logs'].unshift({
      id: crypto.randomUUID(),
      school_id: schoolId,
      actor_staff_id: actor?.id || null,
      actor_name: actor?.full_name || 'System',
      actor_role: actor?.role || 'system',
      action,
      details,
      target_id: targetId || null,
      occurred_at: nextIso(),
    });
  };

  const expectedLearnersForBatch = (classId: string, subjectId: string, termId: string) => {
    const classLearners = (state.tables['public.learners'] || []).filter(
      l => l.current_class_id === classId && l.status === 'active'
    );
    const cs = (state.tables['public.class_subjects'] || []).find(
      c => c.class_id === classId && c.subject_id === subjectId && c.academic_term_id === termId && c.is_active === true
    );
    const lses = (state.tables['public.learner_subject_enrollments'] || []).filter(
      e => e.class_id === classId && e.subject_id === subjectId && e.academic_term_id === termId
    );
    return classLearners.filter(lrn => {
      const ov = lses.find(e => e.learner_id === lrn.id);
      if (ov) return ov.status === 'enrolled';
      return cs ? Boolean(cs.is_compulsory) : true;
    });
  };

  function makeQueryBuilder(schemaName: string, tableName: string, privilegeMode: 'browser' | 'service') {
    const fullTable = `${schemaName}.${tableName}`;
    const filters: ((row: Record<string, unknown>) => boolean)[] = [];
    let pendingOp: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
    let countHead = false;
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;

    const execute = async (): Promise<{
      data: unknown;
      error: { message: string; code?: string } | null;
      count?: number;
    }> => {
      const rows = (state.tables[fullTable] ||= []);

      // Browser RLS & DML Revocation checks
      if (privilegeMode === 'browser') {
        if (schemaName === 'gma_private') {
          return { data: null, error: { message: `permission denied for schema gma_private`, code: '42501' } };
        }
        const actor = getActiveActor();
        if (!actor || actor.status !== 'active') {
          return { data: null, error: { message: 'Authentication required for table access', code: '42501' } };
        }
        if (pendingOp !== 'select') {
          if (WORKFLOW_LOCKED_TABLES.has(fullTable)) {
            return {
              data: null,
              error: { message: `permission denied for table ${tableName}`, code: '42501' },
            };
          }
          if (actor.role !== 'admin') {
            return {
              data: null,
              error: { message: `new row violates row-level security policy for table "${tableName}"`, code: '42501' },
            };
          }
          // trg_academic_terms_publish_guard
          if (fullTable === 'public.academic_terms') {
            const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
            for (const item of items) {
              if (
                'results_published' in item ||
                'published_at' in item ||
                'published_by_staff_id' in item
              ) {
                return {
                  data: null,
                  error: {
                    message: 'Only authorized term publication RPCs may modify publication status.',
                    code: 'P0001',
                  },
                };
              }
            }
          }
        }
        // Scope SELECT by actor.school_id
        filters.push(r => !r.school_id || r.school_id === actor.school_id);
      }

      if (pendingOp === 'insert') {
        const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
        const inserted: Record<string, unknown>[] = [];
        const now = nextIso();
        for (const item of items) {
          if (
            fullTable === 'gma_private.system_bootstrap_state' &&
            rows.some(r => r.singleton_key === item.singleton_key)
          ) {
            return { data: null, error: { message: 'duplicate singleton_key', code: '23505' } };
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
          if (
            fullTable === 'public.learners' &&
            rows.some(r => r.school_id === item.school_id && r.student_id === item.student_id)
          ) {
            return { data: null, error: { message: 'duplicate student_id', code: '23505' } };
          }
          if (
            fullTable === 'public.staff_class_assignments' &&
            item.is_class_teacher === true &&
            rows.some(r => r.class_id === item.class_id && r.is_class_teacher === true)
          ) {
            return { data: null, error: { message: 'duplicate class teacher assignment', code: '23505' } };
          }

          const copy = {
            id: item.id || crypto.randomUUID(),
            enrolled_at: item.enrolled_at ?? now,
            created_at: item.created_at ?? now,
            updated_at: item.updated_at ?? now,
            ...item,
          };
          rows.push(copy);
          inserted.push({ ...copy });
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
            if (fullTable === 'public.staff_profiles') {
              const candidate = { ...rows[i], ...(payload as Record<string, unknown>) };
              if (
                rows[i].role === 'admin' &&
                rows[i].status === 'active' &&
                (candidate.role !== 'admin' || candidate.status !== 'active')
              ) {
                const otherAdmins = rows.filter(
                  (r, j) => j !== i && r.school_id === rows[i].school_id && r.role === 'admin' && r.status === 'active'
                );
                if (otherAdmins.length === 0) {
                  return {
                    data: null,
                    error: { message: 'Cannot remove or deactivate the last active System Administrator.', code: 'P0001' },
                  };
                }
              }
            }
            rows[i] = { ...rows[i], ...(payload as Record<string, unknown>) };
            updated.push({ ...rows[i] });
          }
        }
        return { data: updated, error: null };
      }

      if (pendingOp === 'delete') {
        state.tables[fullTable] = rows.filter(r => !filters.every(fn => fn(r)));
        return { data: null, error: null };
      }

      // SELECT
      let matched = rows.filter(r => filters.every(fn => fn(r))).map(r => ({ ...r }));

      // Role-scoped read constraints for browser queries
      if (privilegeMode === 'browser') {
        const actor = getActiveActor()!;
        if (fullTable === 'public.audit_logs' && actor.role === 'teacher') {
          matched = [];
        }
        if (fullTable === 'public.subject_results' && actor.role === 'teacher') {
          matched = matched.filter(
            r =>
              isSubjectTeacher(String(actor.id), String(r.class_id), String(r.subject_id)) ||
              isClassTeacher(String(actor.id), String(r.class_id))
          );
        }
        if (fullTable === 'public.attendance_records' && actor.role === 'teacher') {
          matched = matched.filter(r => isClassTeacher(String(actor.id), String(r.class_id)));
        }
      }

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

      if (limitNum !== null) {
        matched = matched.slice(0, limitNum);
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
      is(col: string, val: unknown) {
        filters.push(row => (row[col] ?? null) === val);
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
      limit(n: number) {
        limitNum = n;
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
    try {
      // Private RPCs used by Edge Functions
      if (schema === 'gma_private' && fn === 'consume_rate_limit') {
        const bucketKey = String(args.p_bucket_key);
        const maxAttempts = Number(args.p_max_attempts || 5);
        const lockMinutes = Number(args.p_lock_minutes || 15);
        const rows = (state.tables['gma_private.auth_rate_limits'] ||= []);
        const now = Date.now();
        let row = rows.find(r => r.bucket_key === bucketKey);
        if (!row) {
          row = { bucket_key: bucketKey, attempts: 1, locked_until: null };
          rows.push(row);
        } else {
          const next = Number(row.attempts || 0) + 1;
          row.attempts = next;
          if (next >= maxAttempts) {
            row.locked_until = new Date(now + lockMinutes * 60_000).toISOString();
          }
        }
        const locked = Boolean(row.locked_until && new Date(String(row.locked_until)).getTime() > now);
        return { data: [{ blocked: locked, attempts: row.attempts, retry_after_minutes: locked ? lockMinutes : 0 }], error: null };
      }

      if (schema === 'gma_private' && fn === 'verify_learner_pin') {
        const studentId = String(args.p_student_id || '').trim().toUpperCase();
        const plainPin = String(args.p_plain_pin || '');
        const lrn = (state.tables['public.learners'] || []).find(
          l => String(l.student_id).toUpperCase() === studentId
        );
        if (!lrn) return { data: [{ ok: false, reason: 'Invalid Student ID or PIN.' }], error: null };
        const pinRec = state.pins.get(String(lrn.id));
        if (pinRec?.lockedUntil && pinRec.lockedUntil > Date.now()) {
          return { data: [{ ok: false, reason: 'Too many incorrect PIN attempts. Try again later.' }], error: null };
        }
        if (!pinRec || pinRec.pin !== plainPin) {
          if (pinRec?.lockedUntil && pinRec.lockedUntil <= Date.now()) {
            pinRec.failedAttempts = 0;
            pinRec.lockedUntil = null;
          }
          if (pinRec) {
            pinRec.failedAttempts += 1;
            if (pinRec.failedAttempts >= 5) {
              pinRec.lockedUntil = Date.now() + 15 * 60_000;
            }
          }
          if (pinRec?.lockedUntil && pinRec.lockedUntil > Date.now()) {
            return { data: [{ ok: false, reason: 'Too many incorrect PIN attempts. Try again later.' }], error: null };
          }
          return { data: [{ ok: false, reason: 'Invalid Student ID or PIN.' }], error: null };
        }
        pinRec.failedAttempts = 0;
        pinRec.lockedUntil = null;
        pinRec.pinSessionVersion = pinRec.pinSessionVersion || 0;
        return {
          data: [{ ok: true, reason: null, learner_id: lrn.id, school_id: lrn.school_id, must_change_pin: pinRec.mustChange, pin_session_version: pinRec.pinSessionVersion }],
          error: null,
        };
      }

      if (schema === 'gma_private' && fn === 'set_learner_pin') {
        state.pins.set(String(args.p_learner_id), {
          pin: String(args.p_plain_pin),
          mustChange: Boolean(args.p_must_change),
          failedAttempts: 0,
          lockedUntil: null,
          pinSessionVersion: (state.pins.get(String(args.p_learner_id))?.pinSessionVersion || 0) + 1,
        });
        const credentialRows = (state.tables['gma_private.learner_pin_credentials'] ||= []);
        const credentialRow = credentialRows.find(r => r.learner_id === String(args.p_learner_id));
        const lrn = (state.tables['public.learners'] || []).find(l => l.id === String(args.p_learner_id));
        if (credentialRow) {
          credentialRow.pin_session_version = state.pins.get(String(args.p_learner_id))?.pinSessionVersion || 0;
        } else {
          credentialRows.push({
            learner_id: String(args.p_learner_id),
            school_id: lrn?.school_id || null,
            pin_session_version: state.pins.get(String(args.p_learner_id))?.pinSessionVersion || 0,
          });
        }
        return { data: null, error: null };
      }

      if (schema === 'gma_private' && fn === 'change_learner_pin') {
        const learnerId = String(args.p_learner_id);
        const schoolId = String(args.p_school_id);
        const oldPin = String(args.p_old_pin);
        const newPin = String(args.p_new_pin);
        const lrn = (state.tables['public.learners'] || []).find(
          l => String(l.id) === learnerId && String(l.school_id) === schoolId
        );
        const pinRec = state.pins.get(learnerId);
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
        pinRec.pin = newPin;
        pinRec.mustChange = false;
        pinRec.failedAttempts = 0;
        pinRec.lockedUntil = null;
        pinRec.pinSessionVersion = (pinRec.pinSessionVersion || 0) + 1;
        const credentialRows = (state.tables['gma_private.learner_pin_credentials'] ||= []);
        const credentialRow = credentialRows.find(r => r.learner_id === learnerId);
        if (credentialRow) credentialRow.pin_session_version = pinRec.pinSessionVersion;
        return { data: [{ ok: true, reason: null, pin_session_version: pinRec.pinSessionVersion }], error: null };
      }

      if (schema === 'gma_private' && fn === 'revoke_auth_user_sessions') {
        state.revokedAuthUserIds.push(String(args.p_auth_user_id));
        return { data: true, error: null };
      }

      // Public V2.1 Workflow RPCs (enforcing caller auth & roles strictly)
      const actor = requireActiveStaff();
      const schoolId = String(actor.school_id);
      const actorId = String(actor.id);
      const actorRole = String(actor.role);

      if (fn === 'gma_actor_school_id') {
        return { data: schoolId, error: null };
      }

      if (fn === 'gma_write_audit_log') {
        appendAudit(
          schoolId,
          actor,
          String(args.p_action),
          String(args.p_details),
          args.p_target_id ? String(args.p_target_id) : null
        );
        return { data: null, error: null };
      }

      if (fn === 'gma_save_subject_marks') {
        const classId = String(args.p_class_id);
        const subjectId = String(args.p_subject_id);
        const termId = String(args.p_term_id);
        if (actorRole !== 'admin' && !isSubjectTeacher(actorId, classId, subjectId)) {
          throw new Error('Access denied: only assigned subject teachers or administrators may enter draft marks.');
        }
        const term = state.tables['public.academic_terms'].find(t => t.id === termId && t.school_id === schoolId);
        if (!term) throw new Error('Academic term not found.');

        const entries = Array.isArray(args.p_entries) ? (args.p_entries as Record<string, unknown>[]) : [];
        let savedCount = 0;
        const now = nextIso();
        for (const entry of entries) {
          const learnerId = String(entry.learnerId);
          const caMark = entry.caMark !== null && entry.caMark !== undefined ? Number(entry.caMark) : null;
          const examMark = entry.examMark !== null && entry.examMark !== undefined ? Number(entry.examMark) : null;
          const remarks = String(entry.remarks ?? '');
          const { finalMark, grade } = computeMarkAndGrade(schoolId, termId, caMark, examMark);

          const existing = state.tables['public.subject_results'].find(
            r => r.learner_id === learnerId && r.subject_id === subjectId && r.term_id === termId
          );
          if (existing) {
            if (existing.status !== 'draft') continue;
            existing.ca_mark = caMark;
            existing.exam_mark = examMark;
            existing.final_mark = finalMark;
            existing.grade = grade;
            existing.subject_teacher_remarks = remarks;
            existing.entered_by_staff_id = actorId;
            existing.updated_at = now;
          } else {
            state.tables['public.subject_results'].push({
              id: crypto.randomUUID(),
              school_id: schoolId,
              learner_id: learnerId,
              class_id: classId,
              subject_id: subjectId,
              academic_year_id: term.academic_year_id,
              term_id: termId,
              ca_mark: caMark,
              exam_mark: examMark,
              final_mark: finalMark,
              grade,
              subject_teacher_remarks: remarks,
              entered_by_staff_id: actorId,
              status: 'draft',
              updated_at: now,
            });
          }
          savedCount++;
        }
        appendAudit(schoolId, actor, 'MARKS_DRAFT_SAVED', `Saved ${savedCount} subject mark record(s).`, subjectId);
        return { data: savedCount, error: null };
      }

      if (fn === 'gma_submit_class_results') {
        const classId = String(args.p_class_id);
        const subjectId = String(args.p_subject_id);
        const termId = String(args.p_term_id);
        if (actorRole !== 'admin' && !isSubjectTeacher(actorId, classId, subjectId)) {
          throw new Error('Access denied: only assigned subject teachers or administrators may submit class marks.');
        }
        const term = state.tables['public.academic_terms'].find(t => t.id === termId && t.school_id === schoolId);
        if (!term) throw new Error('Academic term not found.');

        const csExists = state.tables['public.class_subjects'].some(
          cs => cs.class_id === classId && cs.subject_id === subjectId && cs.academic_term_id === termId && cs.is_active === true
        );
        if (!csExists) {
          throw new Error('Submission blocked: subject is not active in class curriculum for this term.');
        }

        const expected = expectedLearnersForBatch(classId, subjectId, termId);
        if (expected.length === 0) throw new Error('Submission blocked: no enrolled learners.');

        const batchResults = state.tables['public.subject_results'].filter(
          r => r.class_id === classId && r.subject_id === subjectId && r.term_id === termId
        );
        const incomplete = expected.filter(lrn => {
          const r = batchResults.find(row => row.learner_id === lrn.id);
          return !r || r.ca_mark === null || r.exam_mark === null;
        });
        if (incomplete.length > 0) {
          throw new Error(`Submission blocked: ${incomplete.length} learner(s) have incomplete marks.`);
        }

        const now = nextIso();
        for (const r of batchResults) {
          r.status = 'submitted';
          r.updated_at = now;
        }

        let subm = state.tables['public.class_result_submissions'].find(
          s => s.class_id === classId && s.subject_id === subjectId && s.term_id === termId
        );
        if (subm) {
          subm.status = 'submitted';
          subm.submitted_by_staff_id = actorId;
          subm.submitted_at = now;
          subm.total_learners = expected.length;
          subm.completed_learners = expected.length;
          subm.rejection_reason = null;
          subm.updated_at = now;
        } else {
          subm = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            class_id: classId,
            subject_id: subjectId,
            academic_year_id: term.academic_year_id,
            term_id: termId,
            submitted_by_staff_id: actorId,
            total_learners: expected.length,
            completed_learners: expected.length,
            status: 'submitted',
            submitted_at: now,
            updated_at: now,
          };
          state.tables['public.class_result_submissions'].push(subm);
        }
        appendAudit(schoolId, actor, 'RESULTS_SUBMITTED', 'Submitted class subject marks for approval.', String(subm.id));
        return { data: subm, error: null };
      }

      if (fn === 'gma_review_submission') {
        if (actorRole !== 'headteacher') {
          throw new Error('Access denied: only an active Headteacher can approve or reject submissions.');
        }
        const submissionId = String(args.p_submission_id);
        const approve = Boolean(args.p_approve);
        const comments = args.p_comments ? String(args.p_comments) : null;
        const subm = state.tables['public.class_result_submissions'].find(
          s => s.id === submissionId && s.school_id === schoolId
        );
        if (!subm) throw new Error('Submission batch not found.');
        if (subm.status !== 'submitted') throw new Error('Only submitted batches can be reviewed.');

        const now = nextIso();
        const batchResults = state.tables['public.subject_results'].filter(
          r => r.class_id === subm.class_id && r.subject_id === subm.subject_id && r.term_id === subm.term_id
        );

        if (approve) {
          subm.status = 'approved';
          subm.approved_by_staff_id = actorId;
          subm.approved_at = now;
          subm.headteacher_comments = comments;
          subm.rejection_reason = null;
          subm.updated_at = now;
          for (const r of batchResults) {
            r.status = 'approved';
            r.updated_at = now;
          }
          appendAudit(schoolId, actor, 'RESULTS_APPROVED', 'Headteacher approved class submission.', submissionId);
        } else {
          if (!comments || !comments.trim()) throw new Error('Rejection reason is required.');
          subm.status = 'draft';
          subm.rejection_reason = comments.trim();
          subm.updated_at = now;
          for (const r of batchResults) {
            r.status = 'draft';
            r.updated_at = now;
          }
          appendAudit(schoolId, actor, 'RESULTS_REJECTED', `Headteacher rejected submission: ${comments}`, submissionId);
        }
        return { data: subm, error: null };
      }

      if (fn === 'gma_request_correction') {
        const subjectResultId = String(args.p_subject_result_id);
        const newCa = Number(args.p_new_ca_mark);
        const newExam = Number(args.p_new_exam_mark);
        const reason = String(args.p_reason || '').trim();
        if (!reason) throw new Error('Correction justification reason is required.');

        const resRow = state.tables['public.subject_results'].find(
          r => r.id === subjectResultId && r.school_id === schoolId
        );
        if (!resRow) throw new Error('Target subject result row not found.');
        if (actorRole !== 'admin' && !isSubjectTeacher(actorId, String(resRow.class_id), String(resRow.subject_id))) {
          throw new Error('Access denied: only assigned subject teachers or admins may request corrections.');
        }
        if (!['submitted', 'approved', 'published'].includes(String(resRow.status))) {
          throw new Error('Corrections apply only to submitted, approved, or published results.');
        }
        computeMarkAndGrade(schoolId, String(resRow.term_id), newCa, newExam);

        const corr = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          subject_result_id: subjectResultId,
          learner_id: resRow.learner_id,
          class_id: resRow.class_id,
          subject_id: resRow.subject_id,
          term_id: resRow.term_id,
          old_ca_mark: resRow.ca_mark,
          old_exam_mark: resRow.exam_mark,
          new_ca_mark: newCa,
          new_exam_mark: newExam,
          reason,
          requested_by_staff_id: actorId,
          requested_at: nextIso(),
          status: 'pending',
        };
        state.tables['public.correction_requests'].push(corr);
        appendAudit(schoolId, actor, 'CORRECTION_REQUESTED', `Requested mark correction: ${reason}`, String(corr.id));
        return { data: corr, error: null };
      }

      if (fn === 'gma_authorize_correction') {
        if (actorRole !== 'headteacher') {
          throw new Error('Access denied: only an active Headteacher can authorize or reject mark corrections.');
        }
        const correctionId = String(args.p_correction_id);
        const authorize = Boolean(args.p_authorize);
        const corr = state.tables['public.correction_requests'].find(
          c => c.id === correctionId && c.school_id === schoolId
        );
        if (!corr) throw new Error('Correction request not found.');
        if (corr.status !== 'pending') throw new Error('Correction request is no longer pending.');

        const now = nextIso();
        if (!authorize) {
          const reason = String(args.p_rejection_reason || '').trim();
          if (!reason) throw new Error('Rejection reason is required.');
          corr.status = 'rejected';
          corr.rejection_reason = reason;
          corr.authorized_by_staff_id = actorId;
          corr.authorized_at = now;
          appendAudit(schoolId, actor, 'CORRECTION_REJECTED', `Declined correction: ${reason}`, correctionId);
          return { data: corr, error: null };
        }

        const resRow = state.tables['public.subject_results'].find(r => r.id === corr.subject_result_id);
        if (!resRow) throw new Error('Target subject result missing.');
        const { finalMark, grade } = computeMarkAndGrade(
          schoolId,
          String(resRow.term_id),
          Number(corr.new_ca_mark),
          Number(corr.new_exam_mark)
        );
        resRow.ca_mark = corr.new_ca_mark;
        resRow.exam_mark = corr.new_exam_mark;
        resRow.final_mark = finalMark;
        resRow.grade = grade;
        resRow.status = 'submitted';
        resRow.updated_at = now;

        const subm = state.tables['public.class_result_submissions'].find(
          s => s.class_id === resRow.class_id && s.subject_id === resRow.subject_id && s.term_id === resRow.term_id
        );
        if (subm) {
          subm.status = 'submitted';
          subm.approved_by_staff_id = null;
          subm.approved_at = null;
          subm.published_at = null;
          subm.updated_at = now;
        }

        corr.status = 'authorized';
        corr.authorized_by_staff_id = actorId;
        corr.authorized_at = now;
        appendAudit(schoolId, actor, 'CORRECTION_AUTHORIZED', 'Authorized mark correction; batch reset to submitted.', correctionId);
        return { data: corr, error: null };
      }

      if (fn === 'gma_save_class_teacher_comment') {
        const learnerId = String(args.p_learner_id);
        const termId = String(args.p_term_id);
        const comment = String(args.p_comment || '');
        const lrn = state.tables['public.learners'].find(l => l.id === learnerId && l.school_id === schoolId);
        const term = state.tables['public.academic_terms'].find(t => t.id === termId && t.school_id === schoolId);
        if (!lrn || !term) throw new Error('Learner or academic term not found.');
        if (actorRole !== 'admin' && !isClassTeacher(actorId, String(lrn.current_class_id))) {
          throw new Error('Access denied: only the assigned Class Teacher or Admin may save class teacher comments.');
        }

        const now = nextIso();
        let row = state.tables['public.terminal_comments'].find(
          c => c.learner_id === learnerId && c.term_id === termId
        );
        if (row) {
          row.class_teacher_comment = comment;
          row.class_teacher_name = actor.full_name;
          row.class_teacher_signed_date = now.split('T')[0];
          row.updated_at = now;
        } else {
          row = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            learner_id: learnerId,
            academic_year_id: term.academic_year_id,
            term_id: termId,
            class_teacher_comment: comment,
            class_teacher_name: actor.full_name,
            class_teacher_signed_date: now.split('T')[0],
            updated_at: now,
          };
          state.tables['public.terminal_comments'].push(row);
        }
        appendAudit(schoolId, actor, 'CLASS_TEACHER_COMMENT_UPDATED', 'Updated class teacher comment.', learnerId);
        return { data: row, error: null };
      }

      if (fn === 'gma_save_headteacher_comment') {
        if (actorRole !== 'headteacher') {
          throw new Error('Access denied: only an active Headteacher can save executive endorsements.');
        }
        const learnerId = String(args.p_learner_id);
        const termId = String(args.p_term_id);
        const comment = String(args.p_comment || '');
        const term = state.tables['public.academic_terms'].find(t => t.id === termId && t.school_id === schoolId);
        if (!term) throw new Error('Academic term not found.');

        const now = nextIso();
        let row = state.tables['public.terminal_comments'].find(
          c => c.learner_id === learnerId && c.term_id === termId
        );
        if (row) {
          row.headteacher_comment = comment;
          row.headteacher_name = actor.full_name;
          row.headteacher_signed_date = now.split('T')[0];
          row.updated_at = now;
        } else {
          row = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            learner_id: learnerId,
            academic_year_id: term.academic_year_id,
            term_id: termId,
            headteacher_comment: comment,
            headteacher_name: actor.full_name,
            headteacher_signed_date: now.split('T')[0],
            updated_at: now,
          };
          state.tables['public.terminal_comments'].push(row);
        }
        appendAudit(schoolId, actor, 'HEADTEACHER_COMMENT_UPDATED', 'Updated headteacher endorsement.', learnerId);
        return { data: row, error: null };
      }

      if (fn === 'gma_upsert_attendance') {
        const learnerId = String(args.p_learner_id);
        const termId = String(args.p_term_id);
        const daysPresent = Number(args.p_days_present);
        const daysAbsent = Number(args.p_days_absent);
        const allowCorrection = Boolean(args.p_allow_correction);
        const reason = args.p_correction_reason ? String(args.p_correction_reason).trim() : null;

        const lrn = state.tables['public.learners'].find(l => l.id === learnerId && l.school_id === schoolId);
        const term = state.tables['public.academic_terms'].find(t => t.id === termId && t.school_id === schoolId);
        if (!lrn || !term) throw new Error('Learner or term not found.');
        if (actorRole !== 'admin' && !isClassTeacher(actorId, String(lrn.current_class_id))) {
          throw new Error('Access denied: only the assigned Class Teacher or Administrator may manage attendance.');
        }

        const existing = state.tables['public.attendance_records'].find(
          a => a.learner_id === learnerId && a.term_id === termId
        );
        const now = nextIso();
        if (existing) {
          if (!allowCorrection) throw new Error('Duplicate attendance record exists. Authorize correction.');
          if (!reason) throw new Error('Correction reason is required.');
          existing.days_present = daysPresent;
          existing.days_absent = daysAbsent;
          existing.term_total_days = daysPresent + daysAbsent;
          existing.recorded_by_name = actor.full_name;
          existing.correction_reason = reason;
          existing.updated_at = now;
          appendAudit(schoolId, actor, 'ATTENDANCE_CORRECTED', `Corrected attendance: ${reason}`, String(existing.id));
          return { data: existing, error: null };
        }

        const rec = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          learner_id: learnerId,
          academic_year_id: term.academic_year_id,
          term_id: termId,
          class_id: lrn.current_class_id,
          days_present: daysPresent,
          days_absent: daysAbsent,
          term_total_days: daysPresent + daysAbsent,
          recorded_by_name: actor.full_name,
          updated_at: now,
        };
        state.tables['public.attendance_records'].push(rec);
        appendAudit(schoolId, actor, 'ATTENDANCE_RECORDED', 'Recorded learner term attendance.', String(rec.id));
        return { data: rec, error: null };
      }

      if (fn === 'gma_publish_term_results') {
        if (actorRole !== 'admin') {
          throw new Error('Access denied: only an active System Administrator may publish or retract term results.');
        }
        const termId = String(args.p_term_id);
        const publish = Boolean(args.p_publish);
        const amendmentReason = args.p_amendment_reason ? String(args.p_amendment_reason).trim() : null;
        const term = state.tables['public.academic_terms'].find(t => t.id === termId && t.school_id === schoolId);
        if (!term) throw new Error('Academic term not found.');
        const now = nextIso();

        if (!publish) {
          term.results_published = false;
          for (const s of state.tables['public.class_result_submissions'].filter(sub => sub.term_id === termId && sub.status === 'published')) {
            s.status = 'approved';
          }
          for (const r of state.tables['public.subject_results'].filter(res => res.term_id === termId && res.status === 'published')) {
            r.status = 'approved';
          }
          appendAudit(schoolId, actor, 'RESULTS_UNPUBLISHED', `Retracted publication: ${amendmentReason || 'Admin retraction'}`, termId);
          return { data: 0, error: null };
        }

        const pendingCorr = state.tables['public.correction_requests'].filter(
          c => c.term_id === termId && c.status === 'pending'
        );
        if (pendingCorr.length > 0) {
          throw new Error('Blocked: pending mark correction requests remain unresolved.');
        }

        const activeCS = state.tables['public.class_subjects'].filter(
          cs => cs.academic_term_id === termId && cs.is_active === true
        );
        if (activeCS.length === 0) {
          throw new Error('Blocked: no active class_subjects curriculum batches configured for this term.');
        }

        for (const cs of activeCS) {
          const subm = state.tables['public.class_result_submissions'].find(
            s => s.class_id === cs.class_id && s.subject_id === cs.subject_id && s.term_id === termId
          );
          if (!subm || (subm.status !== 'approved' && subm.status !== 'published')) {
            throw new Error('Blocked: one or more curriculum batches await Headteacher approval.');
          }
        }

        term.results_published = true;
        term.published_at = now;
        term.published_by_staff_id = actorId;
        for (const s of state.tables['public.class_result_submissions'].filter(sub => sub.term_id === termId && sub.status === 'approved')) {
          s.status = 'published';
          s.published_at = now;
        }
        for (const r of state.tables['public.subject_results'].filter(res => res.term_id === termId && res.status === 'approved')) {
          r.status = 'published';
        }

        const year = state.tables['public.academic_years'].find(y => y.id === term.academic_year_id);
        const termLearners = state.tables['public.learners'].filter(l => l.school_id === schoolId && l.status === 'active');

        // Supersede previous current snapshots cleanly
        let maxVersion = 0;
        for (const prev of state.tables['public.report_card_snapshots'].filter(sn => sn.academic_term_id === termId && sn.is_current)) {
          maxVersion = Math.max(maxVersion, Number(prev.publication_version || 1));
          prev.is_current = false;
          prev.status = 'superseded';
          prev.superseded_at = now;
          prev.amendment_reason = amendmentReason || 'Re-published amendment';
        }
        const nextVersion = maxVersion + 1;

        let snapshotCount = 0;
        for (const lrn of termLearners) {
          const cls = state.tables['public.school_classes'].find(c => c.id === lrn.current_class_id);
          const lrnResults = state.tables['public.subject_results'].filter(
            r => r.learner_id === lrn.id && r.term_id === termId
          );
          if (lrnResults.length === 0) continue;

          const totalMarks = lrnResults.reduce((acc, r) => acc + Number(r.final_mark || 0), 0);
          const averagePct = Math.round((totalMarks / lrnResults.length) * 10) / 10;
          const att = state.tables['public.attendance_records'].find(a => a.learner_id === lrn.id && a.term_id === termId);
          const com = state.tables['public.terminal_comments'].find(c => c.learner_id === lrn.id && c.term_id === termId);

          const subjSnapshots = lrnResults.map(r => {
            const sub = state.tables['public.subjects'].find(s => s.id === r.subject_id);
            return {
              subjectName: sub?.name || '',
              subjectCode: sub?.code || 'SUB',
              caMark: r.ca_mark,
              examMark: r.exam_mark,
              finalMark: r.final_mark,
              grade: r.grade || '—',
              descriptor: 'Standard',
              // V2.1 snapshot explicitly leaves subjectRank & classAverage null to verify null-safe rendering
              subjectRank: null,
              totalInClass: null,
              classAverage: null,
              teacherRemark: r.subject_teacher_remarks || '',
            };
          });

          state.tables['public.report_card_snapshots'].push({
            id: crypto.randomUUID(),
            school_id: schoolId,
            learner_id: lrn.id,
            academic_year_id: term.academic_year_id,
            academic_term_id: termId,
            class_id: lrn.current_class_id,
            publication_version: nextVersion,
            is_current: true,
            status: 'published',
            student_id_snapshot: lrn.student_id,
            learner_full_name: `${lrn.first_name} ${lrn.last_name}`,
            gender_snapshot: lrn.gender,
            class_name_snapshot: cls?.name || '',
            grade_level_snapshot: cls?.grade_level || '',
            academic_year_name: year?.name || '',
            academic_term_name: term.name,
            assessment_config_snapshot: resolveAssessmentConfig(schoolId, termId),
            grading_scale_snapshot: resolveGradingScale(schoolId, termId),
            subject_results_snapshot: subjSnapshots,
            expected_subject_count: lrnResults.length,
            completed_subject_count: lrnResults.length,
            is_complete: true,
            total_marks: totalMarks,
            average_percentage: averagePct,
            class_position: 1,
            total_learners_in_class: termLearners.filter(l => l.current_class_id === lrn.current_class_id).length,
            position_suffix: '1st',
            attendance_recorded: Boolean(att),
            days_present: att ? att.days_present : 0,
            days_absent: att ? att.days_absent : 0,
            term_total_days: att ? att.term_total_days : 0,
            class_teacher_comment: com?.class_teacher_comment || '',
            class_teacher_name: com?.class_teacher_name || '',
            class_teacher_signed_date: com?.class_teacher_signed_date || null,
            headteacher_comment: com?.headteacher_comment || '',
            headteacher_name: com?.headteacher_name || '',
            headteacher_signed_date: com?.headteacher_signed_date || null,
            verification_code: `GMA-SNAP-${termId.slice(-4)}-${lrn.student_id}-V${nextVersion}`,
            published_at: now,
            published_by_staff_id: actorId,
            published_by_name: actor.full_name,
            approving_authorities: [],
            amendment_reason: amendmentReason,
          });
          snapshotCount++;
        }

        appendAudit(schoolId, actor, 'RESULTS_PUBLISHED', `Published ${snapshotCount} immutable snapshots (v${nextVersion}).`, termId);
        return { data: snapshotCount, error: null };
      }

      return { data: null, error: { message: `Unknown RPC ${schema}.${fn}` } };
    } catch (err) {
      return {
        data: null,
        error: { message: err instanceof Error ? err.message : 'RPC error', code: 'P0001' },
      };
    }
  };

  // Service-role client for Edge Functions (bypasses browser RLS checks inside Edge Functions)
  const serviceClient = {
    schema(schemaName: string) {
      return {
        from(tableName: string) {
          return makeQueryBuilder(schemaName, tableName, 'service');
        },
        rpc(fn: string, args?: Record<string, unknown>) {
          return rpcHandler(schemaName, fn, args);
        },
      };
    },
    from(tableName: string) {
      return makeQueryBuilder('public', tableName, 'service');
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
  } as unknown as SupabaseClient;

  // Browser-facing SupabaseClient injected into PortalService
  const browserClient = {
    schema(schemaName: string) {
      return {
        from(tableName: string) {
          return makeQueryBuilder(schemaName, tableName, 'browser');
        },
        rpc(fn: string, args?: Record<string, unknown>) {
          return rpcHandler(schemaName, fn, args);
        },
      };
    },
    from(tableName: string) {
      return makeQueryBuilder('public', tableName, 'browser');
    },
    rpc(fn: string, args?: Record<string, unknown>) {
      return rpcHandler('public', fn, args);
    },
    auth: {
      async setSession(tokens: { access_token: string; refresh_token: string }) {
        state.activeAccessToken = tokens.access_token;
        return { data: { session: tokens }, error: null };
      },
      async signOut() {
        state.activeAccessToken = null;
        return { error: null };
      },
      async getSession() {
        return {
          data: {
            session: state.activeAccessToken ? { access_token: state.activeAccessToken } : null,
          },
          error: null,
        };
      },
    },
    functions: {
      async invoke(
        fnName: string,
        opts?: { body?: Record<string, unknown>; headers?: Record<string, string>; method?: string }
      ) {
        const method = opts?.method || 'POST';
        const headers: Record<string, string> = {
          'content-type': 'application/json',
          'x-real-ip': '203.0.113.200',
          ...(opts?.headers || {}),
        };
        if (state.activeAccessToken && !headers.authorization) {
          headers.authorization = `Bearer ${state.activeAccessToken}`;
        }

        const req = new Request(`https://fn.test/${fnName}`, {
          method,
          headers,
          body: method === 'GET' ? undefined : JSON.stringify(opts?.body || {}),
        });

        const deps = {
          adminClient: serviceClient,
          anonClient: serviceClient,
          privateClient: serviceClient.schema('gma_private') as unknown as import('../supabase/functions/_shared/privateDb.ts').PrivateSchemaClient,
        };
        let res: Response;
        if (fnName === 'bootstrap-first-admin') res = await edgeHandlers.bootstrap.handleRequest(req, deps);
        else if (fnName === 'staff-login') res = await edgeHandlers.staffLogin.handleRequest(req, deps);
        else if (fnName === 'staff-change-password') res = await edgeHandlers.staffChangePw.handleRequest(req, deps);
        else if (fnName === 'admin-manage-staff') res = await edgeHandlers.adminManage.handleRequest(req, deps);
        else if (fnName === 'parent-pin-auth') res = await edgeHandlers.parentPin.handleRequest(req, deps);
        else return { data: null, error: { message: `Unknown Edge Function ${fnName}` } };

        const json = await res.json();
        if (!res.ok) {
          return { data: json, error: { message: json?.error || `HTTP ${res.status}` } };
        }
        return { data: json, error: null };
      },
    },
  } as unknown as SupabaseClient;

  return { state, browserClient, serviceClient, nextIso };
}

let PortalServiceClass: typeof import('../src/services/api/portalService').PortalService;
let defaultPortalService: typeof import('../src/services/api/portalService').portalService;
let offlineStorageMod: typeof import('../src/services/db/indexedDB').offlineStorage;
let edgeHandlers: {
  bootstrap: typeof import('../supabase/functions/bootstrap-first-admin/index.ts');
  staffLogin: typeof import('../supabase/functions/staff-login/index.ts');
  staffChangePw: typeof import('../supabase/functions/staff-change-password/index.ts');
  adminManage: typeof import('../supabase/functions/admin-manage-staff/index.ts');
  parentPin: typeof import('../supabase/functions/parent-pin-auth/index.ts');
};

const ALL_REMOTE_MODULES = {
  schoolConfig: true,
  learners: true,
  staffHydration: true,
  marksAndSubmissions: true,
  approvalsAndCorrections: true,
  comments: true,
  attendance: true,
  publicationAndSnapshots: true,
};

beforeAll(async () => {
  resetEnv();
  edgeHandlers = {
    bootstrap: await import('../supabase/functions/bootstrap-first-admin/index.ts'),
    staffLogin: await import('../supabase/functions/staff-login/index.ts'),
    staffChangePw: await import('../supabase/functions/staff-change-password/index.ts'),
    adminManage: await import('../supabase/functions/admin-manage-staff/index.ts'),
    parentPin: await import('../supabase/functions/parent-pin-auth/index.ts'),
  };
  const psMod = await import('../src/services/api/portalService');
  PortalServiceClass = psMod.PortalService;
  defaultPortalService = psMod.portalService;
  offlineStorageMod = (await import('../src/services/db/indexedDB')).offlineStorage;
});

beforeEach(async () => {
  resetEnv();
  memoryStorage.clear();
  mockOnline = true;
  await offlineStorageMod.clearAllQueue();
  await offlineStorageMod.clearOfflineMarks();
  await offlineStorageMod.clearPublishedSnapshots();
});

describe('Phase 2 — End-to-End Supabase Remote Workflows, Offline Sync & Security Verification', () => {
  it('does not persist parent sessions without their memory-only verification token', () => {
    const service = new PortalServiceClass({ supabaseClient: null });
    service.setSession({ id: 'learner-parent-1', name: 'Parent User', role: 'parent' });

    expect(memoryStorage.has('gma_current_session')).toBe(false);

    memoryStorage.set(
      'gma_current_session',
      JSON.stringify({ id: 'learner-parent-1', name: 'Parent User', role: 'parent' })
    );
    const reloadedParent = new PortalServiceClass({ supabaseClient: null });
    expect(reloadedParent.getCurrentSession()).toBeNull();
    expect(memoryStorage.has('gma_current_session')).toBe(false);

    service.setSession({ id: 'admin-1', name: 'Admin User', role: 'admin' });
    const reloadedStaff = new PortalServiceClass({ supabaseClient: null });
    expect(reloadedStaff.getCurrentSession()?.role).toBe('admin');
  });

  it('verifies default global readiness flags remain disabled (workflowsSwitchedToRemote === false)', () => {
    const readiness = defaultPortalService.getBackendReadiness();
    expect(readiness.workflowsSwitchedToRemote).toBe(false);
    expect(readiness.activeMode).toBe('local');
    expect(Object.values(readiness.remoteModules).every(v => v === false)).toBe(true);
  });

  it('loads only the authenticated administrator school classes without enabling remote workflows', async () => {
    const mock = createPhase2MockSupabase(edgeHandlers);
    const schoolId = crypto.randomUUID();
    const adminId = crypto.randomUUID();
    const authUserId = crypto.randomUUID();
    const ownClassId = crypto.randomUUID();
    mock.state.tables['public.staff_profiles'].push({
      id: adminId,
      auth_user_id: authUserId,
      school_id: schoolId,
      full_name: 'Synthetic Admin',
      username: 'synthetic.admin',
      role: 'admin',
      status: 'active',
    });
    mock.state.activeAccessToken = 'synthetic-admin-token';
    mock.state.tokensToUserId.set(mock.state.activeAccessToken, authUserId);
    mock.state.tables['public.school_classes'].push(
      {
        id: ownClassId,
        school_id: schoolId,
        name: 'Synthetic Form 1',
        grade_level: 'Form 1',
        section: 'Secondary',
        class_teacher_staff_id: null,
        capacity: 30,
      },
      {
        id: crypto.randomUUID(),
        school_id: crypto.randomUUID(),
        name: 'Other School Form 1',
        grade_level: 'Form 1',
        section: 'Secondary',
        class_teacher_staff_id: null,
        capacity: 30,
      }
    );

    const service = new PortalServiceClass({ supabaseClient: mock.browserClient });
    service.setSession({ id: adminId, name: 'Synthetic Admin', role: 'admin' });

    const result = await service.hydrateAdminClasses();

    expect(result.success).toBe(true);
    expect(result.data?.count).toBe(1);
    expect(service.getClasses().map(schoolClass => schoolClass.id)).toEqual([ownClassId]);
    expect(service.getCurrentSession()?.schoolId).toBe(schoolId);
    expect(service.getRemoteModuleFlags()).toEqual({
      schoolConfig: false,
      learners: false,
      staffHydration: false,
      marksAndSubmissions: false,
      approvalsAndCorrections: false,
      comments: false,
      attendance: false,
      publicationAndSnapshots: false,
    });
  });

  it('does not allow non-administrator sessions to hydrate administrator classes', async () => {
    const mock = createPhase2MockSupabase(edgeHandlers);
    const service = new PortalServiceClass({ supabaseClient: mock.browserClient });
    service.setSession({
      id: 'teacher-1',
      schoolId: crypto.randomUUID(),
      name: 'Synthetic Teacher',
      role: 'teacher',
    });

    const result = await service.hydrateAdminClasses();

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('FORBIDDEN');
    expect(service.getClasses()).toEqual([]);
  });

  it('executes complete School E2E flow: Admin setup -> Teacher online/offline/conflict -> Headteacher review -> Snapshot Publish -> Parent access', async () => {
    const mock = createPhase2MockSupabase(edgeHandlers);
    const service = new PortalServiceClass({
      supabaseClient: mock.browserClient,
      remoteModules: ALL_REMOTE_MODULES,
    });

    // =========================================================================
    // 1. ADMIN SETUP & INSTITUTIONAL CONFIGURATION
    // =========================================================================
    const bsStatusBefore = await service.getBootstrapStatus();
    expect(bsStatusBefore.bootstrapped).toBe(false);

    const bootstrapRes = await service.bootstrapFirstAdmin({
      setupToken: 'super-secret-bootstrap-token-2026-gma',
      fullName: 'Century Administrator',
      username: 'gma.century',
      password: 'AdminCenturyPassword#2026',
      phone: '+260970000001',
    });
    expect(bootstrapRes.success).toBe(true);

    const adminLogin = await service.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    expect(adminLogin.success).toBe(true);
    expect(adminLogin.staff?.role).toBe('admin');

    const settingsRes = await service.updateSchoolSettingsAsync({
      schoolName: 'Growing Minds Academy',
      schoolMotto: 'Excellence Through Discipline',
      schoolAddress: 'Plot 14 Independence Ave, Lusaka',
      schoolPhone: '+260211000111',
      schoolEmail: 'registry@gma.ac.zm',
      schoolWebsite: 'https://gma.ac.zm',
      headteacherName: 'Dr. K. Mutale',
      headteacherTitle: 'Headteacher',
      officialRegNumber: 'MOE-GMA-2026',
      examCentreNumber: 'ECZ-4091',
    });
    expect(settingsRes.success).toBe(true);

    const yearRes = await service.addAcademicYearAsync({
      name: '2026',
      isCurrent: true,
      startDate: '2026-01-12',
      endDate: '2026-12-04',
    });
    expect(yearRes.success).toBe(true);
    const yearId = yearRes.data!.id;

    const termRes = await service.addAcademicTermAsync({
      yearId,
      name: 'Term 1',
      isCurrent: true,
      totalDays: 65,
      startDate: '2026-01-12',
      endDate: '2026-04-10',
      resultsPublished: false,
    });
    expect(termRes.success).toBe(true);
    const termId = termRes.data!.id;

    // Even if a caller passes resultsPublished: true to updateAcademicTermAsync, repository strips it safely
    const termUpdateRes = await service.updateAcademicTermAsync(termId, {
      totalDays: 66,
      resultsPublished: true,
    });
    expect(termUpdateRes.success).toBe(true);
    expect(termUpdateRes.data?.totalDays).toBe(66);
    expect(termUpdateRes.data?.resultsPublished).toBe(false);

    const gradeRes = await service.ensureGradeAsync('Secondary', 'Form 3');
    expect(gradeRes.success).toBe(true);

    const classRes = await service.addClassAsync({
      name: 'Form 3 Blue',
      gradeLevel: 'Form 3',
      section: 'Secondary',
      classTeacherId: '',
      classTeacherName: '',
      capacity: 40,
    });
    expect(classRes.success).toBe(true);
    const classId = classRes.data!.id;

    const secondClassRes = await service.addClassAsync({
      name: 'Form 4 Gold',
      gradeLevel: 'Form 4',
      section: 'Secondary',
      classTeacherId: '',
      classTeacherName: '',
      capacity: 40,
    });
    expect(secondClassRes.success).toBe(true);
    const form4Id = secondClassRes.data!.id;

    const mathRes = await service.addSubjectAsync({
      code: 'MATH-01',
      name: 'Mathematics',
      category: 'Core',
      section: 'Secondary',
      gradesApplicable: ['Form 3', 'Form 4'],
      isCore: true,
    });
    expect(mathRes.success).toBe(true);
    const mathId = mathRes.data!.id;

    const ictRes = await service.addSubjectAsync({
      code: 'ICT-02',
      name: 'Computer Studies',
      category: 'Practical',
      section: 'Secondary',
      gradesApplicable: ['Form 3'],
      isCore: false,
    });
    expect(ictRes.success).toBe(true);
    const ictId = ictRes.data!.id;

    // Configure Term Curriculum Matrix: MATH-01 compulsory, ICT-02 optional
    const csRes = await service.setClassSubjectsAsync(classId, termId, [
      { subjectId: mathId, isCompulsory: true, isActive: true },
      { subjectId: ictId, isCompulsory: false, isActive: true },
    ]);
    expect(csRes.success).toBe(true);
    expect(csRes.data?.length).toBe(2);

    const cfgRes = await service.updateAssessmentConfigAsync({
      yearId,
      termId,
      caWeight: 30,
      examWeight: 70,
      maxCaMark: 100,
      maxExamMark: 100,
      passMark: 50,
    });
    expect(cfgRes.success).toBe(true);

    const scaleRes = await service.updateGradingScaleAsync(
      DEFAULT_GRADING_SCALE.map(tier => ({ ...tier }))
    );
    expect(scaleRes.success).toBe(true);
    expect(scaleRes.data?.length).toBe(6);

    // Provision Teacher & Headteacher accounts
    const teacherProv = await service.provisionStaffAccountRemote({
      fullName: 'Chipo Moyo',
      staffId: 'STAFF-GMA-002',
      username: 'cmoyo',
      password: 'TempTeacherPass#2026',
      role: 'teacher',
      phone: '+260971111111',
      assignedClasses: [{ classId, subjectIds: [mathId, ictId], isClassTeacher: true }],
    });
    expect(teacherProv.success).toBe(true);
    const teacherId = teacherProv.staff!.id;

    const headProv = await service.provisionStaffAccountRemote({
      fullName: 'Dr. K. Mutale',
      staffId: 'STAFF-GMA-003',
      username: 'kmutale',
      password: 'TempHeadPass#2026',
      role: 'headteacher',
      phone: '+260972222222',
      assignedClasses: [],
    });
    expect(headProv.success).toBe(true);

    // Assign Class Teacher via async config helper too
    const ctAssign = await service.assignClassTeacherAsync(classId, teacherId);
    expect(ctAssign.success).toBe(true);

    // Register 2 learners in Form 3 Blue + exempt learner2 from optional ICT-02
    const lrn1Res = await service.addLearnerAsync({
      studentId: 'GMA-2026-001',
      firstName: 'Tinashe',
      lastName: 'Banda',
      gender: 'M',
      dob: '2011-04-12',
      classId,
      className: 'Form 3 Blue',
      gradeLevel: 'Form 3',
      parentName: 'Grace Banda',
      parentPhone: '+260973333333',
    });
    expect(lrn1Res.success).toBe(true);
    const learner1Id = lrn1Res.data!.id;

    const lrn2Res = await service.addLearnerAsync({
      studentId: 'GMA-2026-002',
      firstName: 'Chisomo',
      lastName: 'Phiri',
      gender: 'F',
      dob: '2011-09-21',
      classId,
      className: 'Form 3 Blue',
      gradeLevel: 'Form 3',
      parentName: 'Patrick Phiri',
      parentPhone: '+260974444444',
    });
    expect(lrn2Res.success).toBe(true);
    const learner2Id = lrn2Res.data!.id;

    // Enrol learner1 and exempt learner2 for optional ICT-02
    const lse1Res = await service.setLearnerSubjectEnrollmentsAsync(learner1Id, classId, termId, [
      { subjectId: ictId, status: 'enrolled', isCompulsory: false },
    ]);
    expect(lse1Res.success).toBe(true);
    const lseRes = await service.setLearnerSubjectEnrollmentsAsync(learner2Id, classId, termId, [
      { subjectId: ictId, status: 'exempt', isCompulsory: false },
    ]);
    expect(lseRes.success).toBe(true);

    // Issue Parent PIN for learner1
    const pinResetRes = await service.resetLearnerPinRemote(learner1Id);
    expect(pinResetRes.success).toBe(true);
    expect(pinResetRes.temporaryPin).toMatch(/^\d{4}$/);
    const learner1TempPin = pinResetRes.temporaryPin!;

    // Test promoteLearnerAsync on learner2 temporarily then move back, or verify enrollment history
    const promoRes = await service.promoteLearnerAsync(learner2Id, form4Id, yearId);
    expect(promoRes.success).toBe(true);
    expect(service.getLearnerEnrollmentHistory(learner2Id).some(h => h.classId === form4Id && h.isCurrent)).toBe(true);
    // Transfer learner2 back into Form 3 Blue for Term 1 assessments
    const transferBack = await service.promoteLearnerAsync(learner2Id, classId, yearId);
    expect(transferBack.success).toBe(true);
    expect(service.getLearnerEnrollmentHistory(learner2Id).length).toBe(3);

    service.logout();

    // =========================================================================
    // 2. TEACHER FLOW — LOGIN, PASSWORD CHANGE, ONLINE/OFFLINE MARKS & CONFLICT
    // =========================================================================
    const teacherLogin = await service.loginStaff('cmoyo', 'TempTeacherPass#2026');
    expect(teacherLogin.success).toBe(true);
    expect(teacherLogin.requiresPasswordChange).toBe(true);

    const pwChangeRes = await service.changeStaffPasswordRemote(
      'TempTeacherPass#2026',
      'SecureTeacher#2026'
    );
    expect(pwChangeRes.success).toBe(true);
    expect(service.getCurrentSession()?.mustChangePassword).toBe(false);

    // Re-hydrate workspace as teacher -> should see assigned Form 3 Blue and subjects
    await service.hydrateFromRemote({ force: true });
    expect(service.getCurrentSession()?.assignedClassIds).toContain(classId);

    // Online marks save for Mathematics (both learners)
    const mathSaveRes = await service.saveSubjectMarks(classId, mathId, termId, [
      { learnerId: learner1Id, caMark: 80, examMark: 90, remarks: 'Strong problem solving' },
      { learnerId: learner2Id, caMark: 70, examMark: 76, remarks: 'Consistent effort' },
    ]);
    expect(mathSaveRes.synced).toBe(true);
    expect(mathSaveRes.count).toBe(2);

    // Verify server computed weighted final marks & grades cleanly (80*0.3 + 90*0.7 = 87%)
    const mathResults = service.getResults(classId, mathId, termId);
    const r1Math = mathResults.find(r => r.learnerId === learner1Id)!;
    expect(r1Math.finalMark).toBe(87);
    expect(r1Math.grade).toBe('A*');

    // Offline marks save & edit coalescing for ICT-02 (only learner1 enrolled; learner2 is exempt)
    service.setSimulatedOffline(true);
    const ictOffline1 = await service.saveSubjectMarks(classId, ictId, termId, [
      { learnerId: learner1Id, caMark: 60, examMark: 65, remarks: 'Draft 1' },
    ]);
    expect(ictOffline1.synced).toBe(false);

    const ictOffline2 = await service.saveSubjectMarks(classId, ictId, termId, [
      { learnerId: learner1Id, caMark: 82, examMark: 88, remarks: 'Updated practical score' },
    ]);
    expect(ictOffline2.synced).toBe(false);

    // Coalescing must keep only 1 pending mark_save item for (classId, ictId, termId)
    const queueBeforeSync = await offlineStorageMod.getSyncQueue();
    const ictItems = queueBeforeSync.filter(q => q.type === 'mark_save' && q.payload.subjectId === ictId);
    expect(ictItems.length).toBe(1);
    expect(ictItems[0].payload.updatedMarks[0].caMark).toBe(82);

    // Simulate remote newer update conflict before reconnect for ICT-02
    const remoteTsFuture = new Date(Date.now() + 60_000).toISOString();
    mock.state.tables['public.subject_results'].push({
      id: crypto.randomUUID(),
      school_id: mock.state.tables['public.schools'][0].id,
      learner_id: learner1Id,
      class_id: classId,
      subject_id: ictId,
      academic_year_id: yearId,
      term_id: termId,
      ca_mark: 50,
      exam_mark: 50,
      final_mark: 50,
      grade: 'B',
      subject_teacher_remarks: 'Remote edit',
      status: 'draft',
      updated_at: remoteTsFuture,
    });

    // Reconnect -> should detect conflict rather than silently overwriting
    service.setSimulatedOffline(false);
    const syncConflictPass = await service.processSyncQueue();
    expect(syncConflictPass.failed).toBe(1);

    const queueAfterConflict = await offlineStorageMod.getSyncQueue();
    const conflictedItem = queueAfterConflict.find(q => q.status === 'conflict');
    expect(conflictedItem).toBeDefined();
    expect(conflictedItem?.conflictDetails).toContain('Central server marks were updated');

    // Resolve conflict keeping local offline edit (82 / 88) and sync again
    const resolveRes = await service.resolveSyncConflict(conflictedItem!.id, 'keep_local');
    expect(resolveRes.success).toBe(true);
    // Align remote row back so rebased timestamp wins cleanly
    const ictRow = mock.state.tables['public.subject_results'].find(
      r => r.subject_id === ictId && r.learner_id === learner1Id
    )!;
    ictRow.updated_at = new Date(Date.now() - 10_000).toISOString();

    const syncSuccessPass = await service.processSyncQueue();
    expect(syncSuccessPass.processed).toBe(1);
    expect(syncSuccessPass.failed).toBe(0);

    const ictSynced = service.getResults(classId, ictId, termId).find(r => r.learnerId === learner1Id)!;
    expect(ictSynced.caMark).toBe(82);
    expect(ictSynced.examMark).toBe(88);

    // Teacher submits Mathematics and ICT (learner2 exempt from ICT, so 1 learner satisfies 100%)
    const subMath = await service.submitClassResults(classId, mathId, termId);
    expect(subMath.success).toBe(true);
    const subIct = await service.submitClassResults(classId, ictId, termId);
    expect(subIct.success).toBe(true);

    // Teacher records Class Teacher Comment & Attendance for learner1
    const ctCommentRes = await service.updateClassTeacherCommentAsync(
      learner1Id,
      yearId,
      termId,
      'Focused and disciplined throughout Term 1.'
    );
    expect(ctCommentRes.success).toBe(true);

    const attInitial = await service.upsertAttendanceRecord({
      learnerId: learner1Id,
      yearId,
      termId,
      daysPresent: 60,
      daysAbsent: 6,
    });
    expect(attInitial.success).toBe(true);
    expect(attInitial.record?.termTotalDays).toBe(66);

    // Duplicate attendance without correction must be blocked; authorized correction succeeds
    const attDup = await service.upsertAttendanceRecord({
      learnerId: learner1Id,
      yearId,
      termId,
      daysPresent: 62,
      daysAbsent: 4,
    });
    expect(attDup.success).toBe(false);
    expect(attDup.errorCode).toBe('CONFLICT');

    const attCorr = await service.upsertAttendanceRecord({
      learnerId: learner1Id,
      yearId,
      termId,
      daysPresent: 62,
      daysAbsent: 4,
      allowCorrection: true,
      correctionReason: 'Updated medical absence slip verified',
    });
    expect(attCorr.success).toBe(true);
    expect(attCorr.isCorrection).toBe(true);

    service.logout();

    // =========================================================================
    // 3. HEADTEACHER REVIEW, REJECTION, APPROVAL & CORRECTION REAPPROVAL
    // =========================================================================
    const headLogin = await service.loginStaff('kmutale', 'TempHeadPass#2026');
    expect(headLogin.success).toBe(true);

    const submissions = service.getSubmissions('submitted');
    expect(submissions.length).toBe(2);

    const mathSub = submissions.find(s => s.subjectId === mathId)!;
    const ictSub = submissions.find(s => s.subjectId === ictId)!;

    // Approve both submissions
    expect((await service.approveSubmissionAsync(mathSub.id, 'Approved')).success).toBe(true);
    expect((await service.approveSubmissionAsync(ictSub.id, 'Approved')).success).toBe(true);

    // Headteacher records endorsement for learner1
    const htCommentRes = await service.updateHeadteacherCommentAsync(
      learner1Id,
      yearId,
      termId,
      'Outstanding performance. Keep aiming high.'
    );
    expect(htCommentRes.success).toBe(true);

    // Audit log check for Headteacher
    expect(service.getAuditLogs().some(a => a.action === 'RESULTS_APPROVED')).toBe(true);

    service.logout();

    // =========================================================================
    // 4. ADMIN PREVIEW, SNAPSHOT PUBLICATION, AMENDMENT & RE-PUBLISH
    // =========================================================================
    await service.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    const previewReady = service.getPublicationPreview(termId);
    expect(previewReady.readyToPublish).toBe(true);
    expect(previewReady.approvedClassSubjectsCount).toBe(2);

    const pubV1 = await service.publishTermResultsAsync(termId);
    expect(pubV1.success).toBe(true);
    expect(pubV1.data?.snapshotCount).toBe(2);

    // Verify immutable snapshot v1 was created with expected fields
    const v1Snaps = service.getPublishedSnapshotsForLearner(learner1Id, termId);
    expect(v1Snaps.length).toBe(1);
    expect(v1Snaps[0].publicationVersion).toBe(1);
    expect(v1Snaps[0].status).toBe('published');
    expect(v1Snaps[0].daysPresent).toBe(62);
    expect(v1Snaps[0].subjectResultsSnapshot.length).toBe(2);
    expect(v1Snaps[0].assessmentConfigSnapshot).toMatchObject({
      caWeight: 30,
      examWeight: 70,
      maxCaMark: 100,
      maxExamMark: 100,
    });
    const { snapshotToLearnerReportCard } = await import('../src/services/api/supabaseRepository');
    const frozenCard = snapshotToLearnerReportCard(v1Snaps[0]);
    expect(frozenCard.assessmentConfigSnapshot?.caWeight).toBe(30);
    expect(frozenCard.gradingScaleSnapshot?.find(tier => tier.grade === 'A*')).toMatchObject({
      minMark: 85,
      maxMark: 100,
    });
    expect(frozenCard.isHistoricalSnapshot).toBe(true);

    service.logout();

    // Teacher requests a post-publication mark correction on learner1 Mathematics
    await service.loginStaff('cmoyo', 'SecureTeacher#2026');
    const corrReqRes = await service.requestCorrectionAsync({
      subjectResultId: r1Math.id,
      learnerId: learner1Id,
      learnerName: 'Tinashe Banda',
      studentId: 'GMA-2026-001',
      subjectId: mathId,
      subjectName: 'Mathematics',
      classId,
      className: 'Form 3 Blue',
      termId,
      oldCaMark: 80,
      oldExamMark: 90,
      newCaMark: 85,
      newExamMark: 95,
      reason: 'Transcription error on Paper 2 script',
      requestedBy: 'Chipo Moyo',
    });
    expect(corrReqRes.success).toBe(true);
    const correctionId = corrReqRes.data!.id;
    service.logout();

    // Admin CANNOT publish while pending correction exists
    await service.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    const blockedPreview = service.getPublicationPreview(termId);
    expect(blockedPreview.readyToPublish).toBe(false);
    expect(blockedPreview.pendingCorrectionsCount).toBe(1);
    const blockedPub = await service.publishTermResultsAsync(termId, 'Blocked test');
    expect(blockedPub.success).toBe(false);
    service.logout();

    // Headteacher authorizes correction -> submission returns to 'submitted' requiring reapproval
    await service.loginStaff('kmutale', 'TempHeadPass#2026');
    const authCorrRes = await service.authorizeCorrectionAsync(correctionId);
    expect(authCorrRes.success).toBe(true);
    const mathSubAfterCorr = service.getSubmissions().find(s => s.id === mathSub.id)!;
    expect(mathSubAfterCorr.status).toBe('submitted');
    service.logout();

    // Admin STILL cannot publish until Headteacher formally reapproves
    await service.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    expect(service.getPublicationPreview(termId).readyToPublish).toBe(false);
    expect((await service.publishTermResultsAsync(termId, 'Missing reapproval')).success).toBe(false);
    service.logout();

    // Headteacher reapproves corrected batch
    await service.loginStaff('kmutale', 'TempHeadPass#2026');
    expect((await service.approveSubmissionAsync(mathSub.id, 'Reapproved after script verification')).success).toBe(true);
    service.logout();

    // Admin publishes v2 -> supersedes v1 cleanly with amendmentReason
    await service.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    const pubV2 = await service.publishTermResultsAsync(termId, 'Paper 2 transcription correction');
    expect(pubV2.success).toBe(true);
    const v2Snaps = service.getPublishedSnapshotsForLearner(learner1Id, termId);
    expect(v2Snaps.length).toBe(1);
    expect(v2Snaps[0].publicationVersion).toBe(2);
    const mathSnapItem = v2Snaps[0].subjectResultsSnapshot.find(s => s.subjectCode === 'MATH-01')!;
    expect(mathSnapItem.caMark).toBe(85);
    expect(mathSnapItem.examMark).toBe(95);
    expect(mathSnapItem.finalMark).toBe(92);

    // Retract and re-publish works cleanly
    expect((await service.unpublishTermResultsAsync(termId, 'Final print audit')).success).toBe(true);
    expect(service.getAcademicTerms().find(t => t.id === termId)?.resultsPublished).toBe(false);
    expect((await service.publishTermResultsAsync(termId, 'Print audit cleared')).success).toBe(true);
    service.logout();

    // =========================================================================
    // 5. PARENT LOGIN, PIN ROTATION, SNAPSHOT FETCH & OFFLINE CACHE REVISIT
    // =========================================================================
    const parentLogin = await service.loginParent('GMA-2026-001', learner1TempPin);
    expect(parentLogin.success).toBe(true);
    expect(parentLogin.mustChangePin).toBe(true);
    expect(service.hasParentToken()).toBe(true);

    // Parent rotates PIN
    const pinRotate = await service.changePin(learner1Id, learner1TempPin, '7492');
    expect(pinRotate.success).toBe(true);
    expect(service.getCurrentSession()?.mustChangePin).toBe(false);

    // Online fetch returns remote_snapshot and caches published snapshot in IndexedDB
    const onlineCardRes = await service.getPublishedReportCardAsync(learner1Id, termId);
    expect(onlineCardRes.success).toBe(true);
    expect(onlineCardRes.data?.source).toBe('remote_snapshot');
    expect(onlineCardRes.data?.reportCard?.verificationCode).toContain('GMA-SNAP-');
    // Null classAverage preserved cleanly from V2.1 snapshot
    expect(onlineCardRes.data?.reportCard?.subjectResults[0].classAverage).toBeNull();

    // Revisit while offline serves from offline_cache without PIN/token exposure
    service.setSimulatedOffline(true);
    const offlineCardRes = await service.getPublishedReportCardAsync(learner1Id, termId);
    expect(offlineCardRes.success).toBe(true);
    expect(offlineCardRes.data?.source).toBe('offline_cache');
    expect(offlineCardRes.data?.reportCard?.learner.studentId).toBe('GMA-2026-001');
    service.setSimulatedOffline(false);

    // Security check: no parentToken, plaintext PIN, or service_role secret anywhere in localStorage
    const storedValues = Array.from(memoryStorage.values());
    const containsExactStoredPin = (rawValue: string, pin: string): boolean => {
      if (rawValue === pin) return true;
      try {
        const visit = (value: unknown): boolean => {
          if (value === pin) return true;
          if (Array.isArray(value)) return value.some(visit);
          if (value && typeof value === 'object') return Object.values(value).some(visit);
          return false;
        };
        return visit(JSON.parse(rawValue) as unknown);
      } catch {
        return false;
      }
    };
    expect(storedValues.some(value => containsExactStoredPin(value, learner1TempPin))).toBe(false);
    const dumpedStorage = storedValues.join('\n');
    expect(dumpedStorage).not.toContain('test-service-role-key-secret-value');
    expect(dumpedStorage).not.toContain('parentToken');
  });

  it('enforces negative security boundaries: role isolation, direct DML blocks, cross-learner blocks, and expired parent tokens', async () => {
    const mock = createPhase2MockSupabase(edgeHandlers);
    const service = new PortalServiceClass({
      supabaseClient: mock.browserClient,
      remoteModules: ALL_REMOTE_MODULES,
    });

    // Bootstrap & seed basic structure as admin
    await service.bootstrapFirstAdmin({
      setupToken: 'super-secret-bootstrap-token-2026-gma',
      fullName: 'Sec Admin',
      username: 'gma.century',
      password: 'AdminCenturyPassword#2026',
    });
    await service.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    const yId = (await service.addAcademicYearAsync({
      name: '2026',
      isCurrent: true,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    })).data!.id;
    const tId = (await service.addAcademicTermAsync({
      yearId: yId,
      name: 'Term 1',
      isCurrent: true,
      totalDays: 60,
      startDate: '2026-01-10',
      endDate: '2026-04-01',
      resultsPublished: false,
    })).data!.id;
    const clsA = (await service.addClassAsync({
      name: 'Grade 6A',
      gradeLevel: 'Grade 6',
      section: 'Primary',
      classTeacherId: '',
      classTeacherName: '',
    })).data!.id;
    const clsB = (await service.addClassAsync({
      name: 'Grade 6B',
      gradeLevel: 'Grade 6',
      section: 'Primary',
      classTeacherId: '',
      classTeacherName: '',
    })).data!.id;
    const subId = (await service.addSubjectAsync({
      code: 'ENG-01',
      name: 'English',
      category: 'Languages',
      section: 'Primary',
      gradesApplicable: ['Grade 6'],
      isCore: true,
    })).data!.id;
    await service.setClassSubjectsAsync(clsA, tId, [{ subjectId: subId, isCompulsory: true }]);

    await service.provisionStaffAccountRemote({
      fullName: 'Teacher A',
      staffId: 'ST-A',
      username: 'teachera',
      password: 'TeacherAPassword#2026',
      role: 'teacher',
      phone: '0970000010',
      assignedClasses: [{ classId: clsA, subjectIds: [subId], isClassTeacher: true }],
    });
    await service.provisionStaffAccountRemote({
      fullName: 'Headteacher B',
      staffId: 'ST-H',
      username: 'headb',
      password: 'HeadteacherPass#2026',
      role: 'headteacher',
      phone: '0970000011',
      assignedClasses: [],
    });

    const lrnA = (await service.addLearnerAsync({
      studentId: 'GMA-2026-101',
      firstName: 'Luyando',
      lastName: 'Zulu',
      gender: 'F',
      dob: '2014-02-11',
      classId: clsA,
      className: 'Grade 6A',
      gradeLevel: 'Grade 6',
      parentName: 'Mary Zulu',
      parentPhone: '0971010101',
    })).data!;
    const lrnB = (await service.addLearnerAsync({
      studentId: 'GMA-2026-102',
      firstName: 'Kabwe',
      lastName: 'Mwila',
      gender: 'M',
      dob: '2014-06-15',
      classId: clsB,
      className: 'Grade 6B',
      gradeLevel: 'Grade 6',
      parentName: 'John Mwila',
      parentPhone: '0972020202',
    })).data!;
    const pinA = (await service.resetLearnerPinRemote(lrnA.id)).temporaryPin!;
    service.logout();

    // 1. Teacher CANNOT approve submissions, publish results, reset parent PIN, or access unassigned class B
    await service.loginStaff('teachera', 'TeacherAPassword#2026');
    expect((await service.approveSubmissionAsync('nonexistent')).success).toBe(false);
    expect((await service.publishTermResultsAsync(tId)).success).toBe(false);
    expect((await service.resetLearnerPinRemote(lrnA.id)).success).toBe(false);

    const unassignedMarks = await service.saveSubjectMarks(clsB, subId, tId, [
      { learnerId: lrnB.id, caMark: 50, examMark: 50 },
    ]);
    expect(unassignedMarks.synced).toBe(false);
    expect(unassignedMarks.errorCode).toBe('FORBIDDEN');

    const unassignedAtt = await service.upsertAttendanceRecord({
      learnerId: lrnB.id,
      yearId: yId,
      termId: tId,
      daysPresent: 50,
      daysAbsent: 5,
    });
    expect(unassignedAtt.success).toBe(false);
    expect(unassignedAtt.errorCode).toBe('FORBIDDEN');

    // Direct browser DML on workflow tables must fail even when authenticated
    const directInsert = await mock.browserClient.from('subject_results').insert({
      learner_id: lrnA.id,
      class_id: clsA,
      subject_id: subId,
      term_id: tId,
    });
    expect(directInsert.error?.message).toContain('permission denied');

    // Save + submit valid marks as Teacher A
    await service.saveSubjectMarks(clsA, subId, tId, [{ learnerId: lrnA.id, caMark: 70, examMark: 80 }]);
    await service.submitClassResults(clsA, subId, tId);
    service.logout();

    // 2. Headteacher CANNOT publish term results or directly toggle academic_terms.results_published
    await service.loginStaff('headb', 'HeadteacherPass#2026');
    const subA = service.getSubmissions()[0];
    expect((await service.approveSubmissionAsync(subA.id, 'Approved')).success).toBe(true);
    const htPubAttempt = await service.publishTermResultsAsync(tId);
    expect(htPubAttempt.success).toBe(false);
    expect(htPubAttempt.errorCode).toBe('FORBIDDEN');

    const directTermBypass = await mock.browserClient
      .from('academic_terms')
      .update({ results_published: true })
      .eq('id', tId);
    expect(directTermBypass.error).not.toBeNull();
    service.logout();

    // 3. Parent cross-learner access & SESSION_EXPIRED token detection
    await service.loginParent('GMA-2026-101', pinA);
    const crossLearnerRes = await service.getPublishedReportCardAsync(lrnB.id, tId);
    expect(crossLearnerRes.success).toBe(false);
    expect(crossLearnerRes.errorCode).toBe('FORBIDDEN');

    // Simulate expired parent session token via secret rotation or corrupted token
    denoEnvMap.set('GMA_PARENT_SESSION_SECRET', 'rotated-parent-session-secret-key-over-32-chars');
    const expiredRes = await service.getPublishedReportCardAsync(lrnA.id, tId);
    expect(expiredRes.success).toBe(false);
    expect(expiredRes.errorCode).toBe('SESSION_EXPIRED');
  });

  it('fails closed on rate-limit store error and hydrates fresh-device Parent Portal with frozen remote flags', async () => {
    const { checkRateLimit, consumeRateLimit } = await import('../supabase/functions/_shared/supabaseAdmin.ts');
    const failingPrivateClient = {
      rpc: async () => ({ data: null, error: { message: 'Private database query failed.' } }),
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { message: 'Private database query failed.' },
            }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof consumeRateLimit>[0];

    const rateRes = await consumeRateLimit(failingPrivateClient, 'bucket-1', 'staff_login_ip', 5, 15);
    expect(rateRes).toEqual({
      blocked: true,
      attempts: 5,
      retryAfterMinutes: 15,
      unavailable: true,
    });
    expect(await checkRateLimit(failingPrivateClient, 'bucket-1')).toMatchObject({
      blocked: true,
      unavailable: true,
      retryAfterMinutes: 1,
    });

    // Provision & publish on server via admin/teacher/headteacher
    const mock = createPhase2MockSupabase(edgeHandlers);
    const adminService = new PortalServiceClass({
      supabaseClient: mock.browserClient,
      remoteModules: ALL_REMOTE_MODULES,
    });

    await adminService.bootstrapFirstAdmin({
      setupToken: 'super-secret-bootstrap-token-2026-gma',
      fullName: 'Launch Admin',
      username: 'gma.century',
      password: 'AdminCenturyPassword#2026',
    });
    await adminService.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    const yId = (
      await adminService.addAcademicYearAsync({
        name: '2026',
        isCurrent: true,
        startDate: '2026-01-10',
        endDate: '2026-12-05',
      })
    ).data!.id;
    const tId = (
      await adminService.addAcademicTermAsync({
        yearId: yId,
        name: 'Term 1',
        isCurrent: true,
        totalDays: 60,
        startDate: '2026-01-13',
        endDate: '2026-04-04',
        resultsPublished: false,
      })
    ).data!.id;
    const clsId = (
      await adminService.addClassAsync({
        name: 'Grade 5A',
        gradeLevel: 'Grade 5',
        section: 'Primary',
        classTeacherId: '',
        classTeacherName: '',
      })
    ).data!.id;
    const subId = (
      await adminService.addSubjectAsync({
        code: 'SCI-01',
        name: 'Integrated Science',
        category: 'Sciences',
        section: 'Primary',
        gradesApplicable: ['Grade 5'],
        isCore: true,
      })
    ).data!.id;
    await adminService.setClassSubjectsAsync(clsId, tId, [{ subjectId: subId, isCompulsory: true }]);

    await adminService.provisionStaffAccountRemote({
      fullName: 'Teacher Five',
      staffId: 'ST-T5',
      username: 'teacher5',
      password: 'TeacherFivePassword#2026',
      role: 'teacher',
      phone: '0970000051',
      assignedClasses: [{ classId: clsId, subjectIds: [subId], isClassTeacher: true }],
    });
    await adminService.provisionStaffAccountRemote({
      fullName: 'Headteacher Five',
      staffId: 'ST-H5',
      username: 'head5',
      password: 'HeadteacherFivePassword#2026',
      role: 'headteacher',
      phone: '0970000052',
      assignedClasses: [],
    });

    const lrn = (
      await adminService.addLearnerAsync({
        studentId: 'GMA-2026-501',
        firstName: 'Dalitso',
        lastName: 'Phiri',
        gender: 'M',
        dob: '2015-03-19',
        classId: clsId,
        className: 'Grade 5A',
        gradeLevel: 'Grade 5',
        parentName: 'Grace Phiri',
        parentPhone: '0975010101',
      })
    ).data!;
    const tempPin = (await adminService.resetLearnerPinRemote(lrn.id)).temporaryPin!;
    adminService.logout();

    await adminService.loginStaff('teacher5', 'TeacherFivePassword#2026');
    await adminService.saveSubjectMarks(clsId, subId, tId, [{ learnerId: lrn.id, caMark: 88, examMark: 90 }]);
    await adminService.submitClassResults(clsId, subId, tId);
    adminService.logout();

    await adminService.loginStaff('head5', 'HeadteacherFivePassword#2026');
    const subBatch = adminService.getSubmissions()[0];
    await adminService.approveSubmissionAsync(subBatch.id, 'Approved');
    adminService.logout();

    await adminService.loginStaff('gma.century', 'AdminCenturyPassword#2026');
    expect((await adminService.publishTermResultsAsync(tId, 'Official release')).success).toBe(true);
    adminService.logout();

    // Simulate a completely clean fresh parent browser (empty localStorage & default frozen remoteModules=false)
    memoryStorage.clear();
    const freshParentDevice = new PortalServiceClass({
      supabaseClient: mock.browserClient,
    });
    expect(freshParentDevice.getAcademicTerms().length).toBe(0);
    expect(freshParentDevice.getBackendReadiness().workflowsSwitchedToRemote).toBe(false);

    const loginRes = await freshParentDevice.loginParent('GMA-2026-501', tempPin);
    expect(loginRes.success).toBe(true);

    // Hydrate parent published archive cleanly -> terms & years materialize without any prior staff sync
    const archiveRes = await freshParentDevice.hydrateParentPublishedArchive();
    expect(archiveRes.success).toBe(true);
    expect(archiveRes.metadataUpdated).toBe(true);
    expect(archiveRes.snapshots.length).toBe(1);
    expect(freshParentDevice.getAcademicTerms().length).toBe(1);
    expect(freshParentDevice.getAcademicTerms()[0].resultsPublished).toBe(true);
    expect(freshParentDevice.getAcademicYears()[0].name).toBe('2026');

    const reportRes = await freshParentDevice.getPublishedReportCardAsync(lrn.id, tId);
    expect(reportRes.success).toBe(true);
    expect(reportRes.data?.source).toBe('remote_snapshot');
    expect(reportRes.data?.reportCard?.subjectResults[0].subjectName).toBe('Integrated Science');
    expect(reportRes.data?.reportCard?.averagePercentage).toBe(89.4);
  });
});

/**
 * Growing Minds Academy — Versioned Demo Data Cleanup Utility
 *
 * Safely purges legacy factory/seed demo records from browser localStorage keys (`gma_*`)
 * without wiping genuine user-created records, application configuration, or IndexedDB schema.
 */

import { EMPTY_SCHOOL_SETTINGS } from '../api/portalDefaults';

export const STORAGE_CLEANUP_VERSION = '2026-11-23-prod-clean-v2';
export const STORAGE_CLEANUP_FLAG_KEY = 'gma_storage_cleanup_version';

export const DEMO_YEAR_IDS = new Set(['ay-2025', 'ay-2026']);
export const DEMO_TERM_IDS = new Set(['term-2025-3', 'term-2026-1', 'term-2026-2']);
export const DEMO_CLASS_IDS = new Set(['cls-f3b', 'cls-f3g', 'cls-f4e', 'cls-f2n']);
export const DEMO_SUBJECT_IDS = new Set([
  'sub-math',
  'sub-eng',
  'sub-sci',
  'sub-geo',
  'sub-hist',
  'sub-com',
  'sub-cs',
  'sub-lit',
]);
export const DEMO_STAFF_IDS = new Set(['st-01', 'st-02', 'st-head', 'st-admin']);
export const DEMO_LEARNER_IDS = new Set([
  'lrn-101',
  'lrn-102',
  'lrn-103',
  'lrn-104',
  'lrn-105',
  'lrn-106',
  'lrn-107',
  'lrn-108',
  'lrn-109',
  'lrn-110',
]);
export const DEMO_SUBMISSION_IDS = new Set([
  'subm-sci-f3b-t2',
  'subm-eng-f3g-t2',
  'subm-math-f3b-t1',
]);
export const DEMO_CORRECTION_IDS = new Set(['cor-001', 'cor-002']);
export const DEMO_AUDIT_LOG_IDS = new Set([
  'aud-001',
  'aud-002',
  'aud-003',
  'aud-004',
  'aud-005',
]);
export const DEMO_RESULT_ID_PREFIXES = [
  'res-m-',
  'res-e-',
  'res-s-',
  'res-g-',
  'res-cs-',
  'res-t2-sci-',
  'res-t2-m-',
];

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

function filterOutDemoArray<T extends Record<string, unknown>>(
  key: string,
  isDemoItem: (item: T) => boolean,
  transformGenuine?: (item: T) => T
): void {
  const existing = safeReadJson<unknown>(key);
  if (!Array.isArray(existing)) return;

  const cleaned = existing
    .filter((entry): entry is T => Boolean(entry && typeof entry === 'object' && !isDemoItem(entry as T)))
    .map(entry => (transformGenuine ? transformGenuine(entry) : entry));

  if (cleaned.length !== existing.length || transformGenuine) {
    safeWriteJson(key, cleaned);
  }
}

function cleanDemoSchoolSettings(): void {
  const existing = safeReadJson<Record<string, unknown>>('gma_settings');
  if (!existing || typeof existing !== 'object') return;

  const isExactDemoSettings =
    existing.officialRegNumber === 'MOSE-ZW-2018-0921' ||
    existing.examCentreNumber === 'ZW-8842' ||
    existing.schoolAddress === 'Plot 42 Borrowdale Brook Estate, Harare, Zimbabwe' ||
    existing.headteacherName === 'Dr. S. K. Sithole (PhD, M.Ed)';

  if (isExactDemoSettings) {
    safeWriteJson('gma_settings', EMPTY_SCHOOL_SETTINGS);
  }
}

function cleanDemoSession(): void {
  const existing = safeReadJson<Record<string, unknown>>('gma_current_session');
  if (!existing || typeof existing !== 'object') return;

  const sessionId = typeof existing.id === 'string' ? existing.id : '';
  const isDemoSession =
    DEMO_LEARNER_IDS.has(sessionId) ||
    DEMO_STAFF_IDS.has(sessionId) ||
    sessionId.startsWith('local-dev-') ||
    existing.isLocalDevPreview === true ||
    !existing.role;

  if (isDemoSession) {
    try {
      localStorage.removeItem('gma_current_session');
    } catch {
      // ignore
    }
  }
}

/**
 * Execute versioned localStorage demo cleanup idempotently.
 * Always checks/strips any residual demo IDs on version bump without disturbing genuine user data.
 */
export function runVersionedLocalStorageCleanup(): { migrated: boolean } {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { migrated: false };
  }

  let currentVersion: string | null = null;
  try {
    currentVersion = localStorage.getItem(STORAGE_CLEANUP_FLAG_KEY);
  } catch {
    return { migrated: false };
  }

  if (currentVersion === STORAGE_CLEANUP_VERSION) {
    return { migrated: false };
  }

  filterOutDemoArray<{ id?: string }>('gma_years', item => DEMO_YEAR_IDS.has(item.id || ''));
  filterOutDemoArray<{ id?: string }>('gma_terms', item => DEMO_TERM_IDS.has(item.id || ''));
  filterOutDemoArray<{ id?: string }>('gma_classes', item => DEMO_CLASS_IDS.has(item.id || ''));
  filterOutDemoArray<{ id?: string }>('gma_subjects', item => DEMO_SUBJECT_IDS.has(item.id || ''));
  filterOutDemoArray<{ id?: string }>('gma_staff', item => DEMO_STAFF_IDS.has(item.id || ''));

  // Remove demo learners and strip any legacy plaintext pinHash property from genuine learners
  filterOutDemoArray<{ id?: string; pinHash?: unknown }>(
    'gma_learners',
    item => DEMO_LEARNER_IDS.has(item.id || ''),
    item => {
      if ('pinHash' in item) {
        const { pinHash: _removed, ...rest } = item;
        return rest;
      }
      return item;
    }
  );

  filterOutDemoArray<{ id?: string; learnerId?: string; termId?: string }>(
    'gma_results',
    item =>
      DEMO_RESULT_ID_PREFIXES.some(prefix => (item.id || '').startsWith(prefix)) ||
      DEMO_LEARNER_IDS.has(item.learnerId || '') ||
      DEMO_TERM_IDS.has(item.termId || '')
  );

  filterOutDemoArray<{ id?: string; termId?: string }>(
    'gma_submissions',
    item => DEMO_SUBMISSION_IDS.has(item.id || '') || DEMO_TERM_IDS.has(item.termId || '')
  );

  filterOutDemoArray<{ id?: string; learnerId?: string }>(
    'gma_corrections',
    item => DEMO_CORRECTION_IDS.has(item.id || '') || DEMO_LEARNER_IDS.has(item.learnerId || '')
  );

  filterOutDemoArray<{ id?: string; userId?: string }>(
    'gma_audit_logs',
    item => DEMO_AUDIT_LOG_IDS.has(item.id || '') || DEMO_STAFF_IDS.has(item.userId || '')
  );

  filterOutDemoArray<{ learnerId?: string; termId?: string }>(
    'gma_terminal_comments',
    item => DEMO_LEARNER_IDS.has(item.learnerId || '') || DEMO_TERM_IDS.has(item.termId || '')
  );

  filterOutDemoArray<{ id?: string; learnerId?: string; termId?: string }>(
    'gma_attendance_records',
    item => DEMO_LEARNER_IDS.has(item.learnerId || '') || DEMO_TERM_IDS.has(item.termId || '')
  );

  cleanDemoSchoolSettings();
  cleanDemoSession();

  try {
    localStorage.setItem(STORAGE_CLEANUP_FLAG_KEY, STORAGE_CLEANUP_VERSION);
  } catch {
    // ignore
  }

  return { migrated: true };
}

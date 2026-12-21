/**
 * Growing Minds Academy Results Portal — Offline Client Storage & Sync Engine
 *
 * ARCHITECTURE NOTICE:
 * Browser IndexedDB and localStorage serve exclusively as client-side offline buffers
 * and local cache layers. They do NOT represent or replace the institution's authoritative
 * central database.
 *
 * Security Guarantees:
 * - Never stores parent PINs, `parentToken` HMAC tokens, or staff passwords in IndexedDB.
 * - `published_snapshots` store ONLY caches already-published ReportCardSnapshot payloads
 *   explicitly returned for an authenticated parent session (for offline revisiting).
 * - Sync queue supports deduplication/coalescing, conflict tracking, and retry backoff.
 */

import { OfflineSyncItem, ReportCardSnapshot } from '../../types';
import {
  DEMO_CLASS_IDS,
  DEMO_LEARNER_IDS,
  DEMO_SUBJECT_IDS,
  DEMO_TERM_IDS,
} from './storageCleanup';

const DB_NAME = 'GMA_Offline_Portal_DB';
const DB_VERSION = 2;
const MARKS_STORE = 'offline_marks';
const SYNC_QUEUE_STORE = 'sync_queue';
const PUBLISHED_SNAPSHOTS_STORE = 'published_snapshots';
const IDB_CLEANUP_FLAG_KEY = 'gma_idb_cleanup_version';
const IDB_CLEANUP_VERSION = '2026-11-23-prod-clean-v2';

function hasIndexedDB(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function isDemoOfflineRecord(record: any): boolean {
  if (!record || typeof record !== 'object') return false;
  if (DEMO_CLASS_IDS.has(record.classId || '')) return true;
  if (DEMO_SUBJECT_IDS.has(record.subjectId || '')) return true;
  if (DEMO_TERM_IDS.has(record.termId || '')) return true;
  if (DEMO_LEARNER_IDS.has(record.learnerId || '')) return true;

  const payload = record.payload;
  if (payload && typeof payload === 'object') {
    if (DEMO_CLASS_IDS.has(payload.classId || '')) return true;
    if (DEMO_SUBJECT_IDS.has(payload.subjectId || '')) return true;
    if (DEMO_TERM_IDS.has(payload.termId || '')) return true;
    if (DEMO_LEARNER_IDS.has(payload.learnerId || '')) return true;
    if (
      Array.isArray(payload.updatedMarks) &&
      payload.updatedMarks.some((m: any) => DEMO_LEARNER_IDS.has(m?.learnerId || ''))
    ) {
      return true;
    }
  }
  return false;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) {
      reject(new Error('IndexedDB is not supported in this environment'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(MARKS_STORE)) {
        db.createObjectStore(MARKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SYNC_QUEUE_STORE)) {
        db.createObjectStore(SYNC_QUEUE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PUBLISHED_SNAPSHOTS_STORE)) {
        const snapStore = db.createObjectStore(PUBLISHED_SNAPSHOTS_STORE, { keyPath: 'id' });
        snapStore.createIndex('learner_term', ['learnerId', 'termId'], { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Lightweight in-memory fallback when running in headless/node/bun test environments without IndexedDB
const memoryMarksFallback = new Map<string, any>();
const memorySyncQueueFallback = new Map<string, OfflineSyncItem>();
const memorySnapshotCacheFallback = new Map<string, ReportCardSnapshot>();

export const offlineStorage = {
  /**
   * Ensure IndexedDB initializes cleanly and remove any leftover demo records
   * from offline_marks and sync_queue while preserving object stores and genuine items.
   */
  async cleanDemoOfflineRecords(): Promise<{ removedMarks: number; removedQueueItems: number }> {
    if (!hasIndexedDB()) {
      return { removedMarks: 0, removedQueueItems: 0 };
    }

    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(IDB_CLEANUP_FLAG_KEY) === IDB_CLEANUP_VERSION) {
        await openDB();
        return { removedMarks: 0, removedQueueItems: 0 };
      }
    } catch {
      // continue to run cleanup
    }

    const db = await openDB();
    let removedMarks = 0;
    let removedQueueItems = 0;

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([MARKS_STORE, SYNC_QUEUE_STORE], 'readwrite');
      const marksStore = tx.objectStore(MARKS_STORE);
      const queueStore = tx.objectStore(SYNC_QUEUE_STORE);

      const marksReq = marksStore.getAll();
      marksReq.onsuccess = () => {
        const items = marksReq.result || [];
        for (const item of items) {
          if (isDemoOfflineRecord(item) && item.id) {
            marksStore.delete(item.id);
            removedMarks++;
          }
        }
      };

      const queueReq = queueStore.getAll();
      queueReq.onsuccess = () => {
        const items = queueReq.result || [];
        for (const item of items) {
          if (isDemoOfflineRecord(item) && item.id) {
            queueStore.delete(item.id);
            removedQueueItems++;
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(IDB_CLEANUP_FLAG_KEY, IDB_CLEANUP_VERSION);
      }
    } catch {
      // ignore
    }

    return { removedMarks, removedQueueItems };
  },

  async saveOfflineMark(markRecord: any): Promise<void> {
    if (!hasIndexedDB()) {
      memoryMarksFallback.set(markRecord.id, markRecord);
      return;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(MARKS_STORE, 'readwrite');
      tx.objectStore(MARKS_STORE).put(markRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async getOfflineMarks(): Promise<any[]> {
    if (!hasIndexedDB()) {
      return Array.from(memoryMarksFallback.values());
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(MARKS_STORE, 'readonly');
      const request = tx.objectStore(MARKS_STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  async clearOfflineMarks(ids?: string[]): Promise<void> {
    if (!hasIndexedDB()) {
      if (ids && ids.length > 0) {
        ids.forEach(id => memoryMarksFallback.delete(id));
      } else {
        memoryMarksFallback.clear();
      }
      return;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(MARKS_STORE, 'readwrite');
      const store = tx.objectStore(MARKS_STORE);
      if (ids && ids.length > 0) {
        ids.forEach(id => store.delete(id));
      } else {
        store.clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  /**
   * Cache already-published ReportCardSnapshot payloads for offline parent viewing.
   * Only `status === 'published'` snapshots are ever stored here; never unpublished drafts or PINs.
   */
  async savePublishedSnapshots(snapshots: ReportCardSnapshot[]): Promise<void> {
    const publishedOnly = snapshots.filter(s => s.status === 'published' && s.isCurrent);
    if (publishedOnly.length === 0) return;

    if (!hasIndexedDB()) {
      for (const snap of publishedOnly) {
        memorySnapshotCacheFallback.set(snap.id, snap);
      }
      return;
    }

    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PUBLISHED_SNAPSHOTS_STORE, 'readwrite');
      const store = tx.objectStore(PUBLISHED_SNAPSHOTS_STORE);
      for (const snap of publishedOnly) {
        store.put(snap);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async getPublishedSnapshots(learnerId?: string, termId?: string): Promise<ReportCardSnapshot[]> {
    const filterFn = (list: ReportCardSnapshot[]) =>
      list.filter(
        s =>
          s.status === 'published' &&
          (!learnerId || s.learnerId === learnerId) &&
          (!termId || s.termId === termId)
      );

    if (!hasIndexedDB()) {
      return filterFn(Array.from(memorySnapshotCacheFallback.values()));
    }

    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PUBLISHED_SNAPSHOTS_STORE, 'readonly');
      const request = tx.objectStore(PUBLISHED_SNAPSHOTS_STORE).getAll();
      request.onsuccess = () => resolve(filterFn(request.result || []));
      request.onerror = () => reject(request.error);
    });
  },

  async clearPublishedSnapshots(learnerId?: string): Promise<void> {
    if (!hasIndexedDB()) {
      if (!learnerId) {
        memorySnapshotCacheFallback.clear();
      } else {
        for (const [key, val] of memorySnapshotCacheFallback.entries()) {
          if (val.learnerId === learnerId) memorySnapshotCacheFallback.delete(key);
        }
      }
      return;
    }

    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PUBLISHED_SNAPSHOTS_STORE, 'readwrite');
      const store = tx.objectStore(PUBLISHED_SNAPSHOTS_STORE);
      if (!learnerId) {
        store.clear();
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          for (const item of req.result || []) {
            if (item.learnerId === learnerId) store.delete(item.id);
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  /**
   * Enqueue a synchronization task with idempotency dedup and sequential edit coalescing.
   */
  async enqueueSyncItem(item: OfflineSyncItem): Promise<void> {
    const existingQueue = await this.getSyncQueue();

    if (item.idempotencyKey) {
      const duplicate = existingQueue.find(
        q => q.idempotencyKey === item.idempotencyKey && (q.status === 'pending' || q.status === 'syncing')
      );
      if (duplicate) {
        if (duplicate.status === 'pending' && item.clientUpdatedAt) {
          await this.updateSyncItem({
            ...duplicate,
            clientUpdatedAt: item.clientUpdatedAt,
          });
        }
        return;
      }
    }

    // Coalesce pending offline mark_save drafts for the same class/subject/term
    if (item.type === 'mark_save' && item.payload) {
      const existingBatch = existingQueue.find(
        q =>
          q.type === 'mark_save' &&
          q.status === 'pending' &&
          q.payload?.classId === item.payload?.classId &&
          q.payload?.subjectId === item.payload?.subjectId &&
          q.payload?.termId === item.payload?.termId
      );
      if (existingBatch) {
        await this.updateSyncItem({
          ...existingBatch,
          idempotencyKey: item.idempotencyKey,
          payload: item.payload,
          clientUpdatedAt: item.clientUpdatedAt,
          baseTimestamp: existingBatch.baseTimestamp ?? item.baseTimestamp,
          createdAt: item.createdAt,
        });
        return;
      }
    }

    // Coalesce pending offline attendance_save drafts for the same learner/term
    if (item.type === 'attendance_save' && item.payload) {
      const existingAttendanceItem = existingQueue.find(
        q =>
          q.type === 'attendance_save' &&
          q.status === 'pending' &&
          q.payload?.learnerId === item.payload?.learnerId &&
          q.payload?.termId === item.payload?.termId
      );
      if (existingAttendanceItem) {
        const preservedCorrection =
          Boolean(existingAttendanceItem.payload?.allowCorrection) ||
          Boolean(item.payload?.allowCorrection);
        await this.updateSyncItem({
          ...existingAttendanceItem,
          idempotencyKey: item.idempotencyKey,
          payload: {
            ...item.payload,
            allowCorrection: preservedCorrection,
            correctionReason:
              item.payload?.correctionReason || existingAttendanceItem.payload?.correctionReason,
          },
          clientUpdatedAt: item.clientUpdatedAt,
          baseTimestamp: existingAttendanceItem.baseTimestamp ?? item.baseTimestamp,
          createdAt: item.createdAt,
        });
        return;
      }
    }

    // Coalesce pending offline comment_save drafts for same learner/term/commentRole
    if (item.type === 'comment_save' && item.payload) {
      const existingComment = existingQueue.find(
        q =>
          q.type === 'comment_save' &&
          q.status === 'pending' &&
          q.payload?.learnerId === item.payload?.learnerId &&
          q.payload?.termId === item.payload?.termId &&
          q.payload?.commentRole === item.payload?.commentRole
      );
      if (existingComment) {
        await this.updateSyncItem({
          ...existingComment,
          idempotencyKey: item.idempotencyKey,
          payload: item.payload,
          clientUpdatedAt: item.clientUpdatedAt,
          baseTimestamp: existingComment.baseTimestamp ?? item.baseTimestamp,
          createdAt: item.createdAt,
        });
        return;
      }
    }

    if (!hasIndexedDB()) {
      memorySyncQueueFallback.set(item.id, item);
      return;
    }

    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      tx.objectStore(SYNC_QUEUE_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async getSyncQueue(): Promise<OfflineSyncItem[]> {
    if (!hasIndexedDB()) {
      return Array.from(memorySyncQueueFallback.values());
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readonly');
      const request = tx.objectStore(SYNC_QUEUE_STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  },

  async getSyncItemById(id: string): Promise<OfflineSyncItem | undefined> {
    if (!hasIndexedDB()) {
      return memorySyncQueueFallback.get(id);
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readonly');
      const request = tx.objectStore(SYNC_QUEUE_STORE).get(id);
      request.onsuccess = () => resolve(request.result || undefined);
      request.onerror = () => reject(request.error);
    });
  },

  async updateSyncItem(item: OfflineSyncItem): Promise<void> {
    if (!hasIndexedDB()) {
      memorySyncQueueFallback.set(item.id, item);
      return;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      tx.objectStore(SYNC_QUEUE_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async markSyncItemConflict(id: string, conflictDetails: string): Promise<void> {
    const item = await this.getSyncItemById(id);
    if (!item) return;
    await this.updateSyncItem({
      ...item,
      status: 'conflict',
      conflictDetails,
    });
  },

  async removeSyncItem(id: string): Promise<void> {
    if (!hasIndexedDB()) {
      memorySyncQueueFallback.delete(id);
      return;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      tx.objectStore(SYNC_QUEUE_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async clearAllQueue(): Promise<void> {
    if (!hasIndexedDB()) {
      memorySyncQueueFallback.clear();
      return;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(SYNC_QUEUE_STORE, 'readwrite');
      tx.objectStore(SYNC_QUEUE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};

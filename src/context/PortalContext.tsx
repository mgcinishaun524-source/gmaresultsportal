/**
 * Growing Minds Academy — Portal Context & State Management
 * Connects UI components to portalService and manages session, remote hydration,
 * offline sync states, conflict counts, and toast notifications.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { UserSession } from '../types';
import { portalService } from '../services/api/portalService';
import { offlineStorage } from '../services/db/indexedDB';
import type { PortalBackendReadiness } from '../services/api/portalDataBoundary';

interface ToastState {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
}

export interface SyncQueueStats {
  totalUnresolved: number;
  pending: number;
  failed: number;
  conflict: number;
}

interface PortalContextType {
  session: UserSession | null;
  setSession: (session: UserSession | null) => void;
  logout: () => void;
  backendReadiness: PortalBackendReadiness;
  isOffline: boolean;
  isSyncing: boolean;
  isHydrating: boolean;
  toggleOfflineMode: () => void;
  pendingSyncCount: number;
  syncStats: SyncQueueStats;
  triggerSync: () => Promise<void>;
  hydrateWorkspace: (force?: boolean) => Promise<void>;
  toasts: ToastState[];
  showToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  refreshPortal: () => void;
  refreshKey: number;
}

const PortalContext = createContext<PortalContextType | undefined>(undefined);

export const PortalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSessionState] = useState<UserSession | null>(() =>
    portalService.getCurrentSession()
  );
  const [backendReadiness, setBackendReadiness] = useState<PortalBackendReadiness>(() =>
    portalService.getBackendReadiness()
  );
  const [isOffline, setIsOfflineState] = useState<boolean>(() => portalService.isOffline());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isHydrating, setIsHydrating] = useState<boolean>(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [syncStats, setSyncStats] = useState<SyncQueueStats>({
    totalUnresolved: 0,
    pending: 0,
    failed: 0,
    conflict: 0,
  });
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const hasRemoteModules = Object.values(portalService.getRemoteModuleFlags()).some(Boolean);

  const refreshPortal = useCallback(() => {
    setBackendReadiness(portalService.getBackendReadiness());
    setRefreshKey(prev => prev + 1);
  }, []);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
      const id = `toast-${Date.now()}-${Math.random()}`;
      setToasts(prev => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== id));
      }, 4500);
    },
    []
  );

  const updatePendingCount = useCallback(async () => {
    try {
      const queue = await offlineStorage.getSyncQueue();
      const pending = queue.filter(q => q.status === 'pending').length;
      const failed = queue.filter(q => q.status === 'failed').length;
      const conflict = queue.filter(q => q.status === 'conflict').length;
      const totalUnresolved = pending + failed + conflict;
      setPendingSyncCount(totalUnresolved);
      setSyncStats({ totalUnresolved, pending, failed, conflict });
    } catch {
      // ignore
    }
  }, []);

  const hydrateWorkspace = useCallback(
    async (force = false) => {
      const current = portalService.getCurrentSession();
      if (!current || current.role === 'parent' || portalService.isOffline()) return;
      setIsHydrating(true);
      try {
        const res = await portalService.hydrateFromRemote({ force });
        if (res.success && res.synced) {
          setSessionState(portalService.getCurrentSession());
          refreshPortal();
        } else if (!res.success && res.errorCode === 'SESSION_EXPIRED') {
          showToast(res.error || 'Session expired. Please sign in again.', 'warning');
        }
      } finally {
        setIsHydrating(false);
      }
    },
    [refreshPortal, showToast]
  );

  const triggerSync = useCallback(async () => {
    if (portalService.isOffline()) {
      showToast('Cannot synchronize while offline.', 'warning');
      return;
    }
    setIsSyncing(true);
    try {
      const { processed, failed } = await portalService.processSyncQueue();
      await updatePendingCount();
      refreshPortal();

      if (processed > 0 && failed === 0) {
        showToast(
          `Successfully synchronized ${processed} pending change(s) with central server.`,
          'success'
        );
      } else if (failed > 0) {
        showToast(
          `Sync completed: ${processed} synced, ${failed} require review or retry.`,
          'error'
        );
      } else if (processed === 0 && failed === 0) {
        showToast('All changes are already in sync with central records.', 'info');
      }
    } finally {
      setIsSyncing(false);
    }
  }, [refreshPortal, showToast, updatePendingCount]);

  useEffect(() => {
    updatePendingCount();
    const interval = setInterval(updatePendingCount, 5000);
    return () => clearInterval(interval);
  }, [updatePendingCount, refreshKey]);

  useEffect(() => {
    if (session?.role !== 'admin' || isOffline || hasRemoteModules) return;

    let cancelled = false;
    void portalService.hydrateAdminClasses().then(result => {
      if (cancelled) return;
      if (result.success) {
        refreshPortal();
      } else {
        showToast(result.error || 'Unable to retrieve school classes.', 'error');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [session?.id, session?.role, isOffline, hasRemoteModules, refreshPortal, showToast]);

  // Hydrate initial staff session if remote flags are active
  useEffect(() => {
    if (session && session.role !== 'parent' && !isOffline) {
      void hydrateWorkspace(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleOnline = () => {
      setIsOfflineState(false);
      portalService.setSimulatedOffline(false);
      showToast('Network connection restored. Checking pending offline changes...', 'success');
      void (async () => {
        const count = await portalService.getPendingSyncCount();
        if (count > 0) {
          await triggerSync();
        } else {
          await hydrateWorkspace(false);
        }
      })();
    };
    const handleOffline = () => {
      setIsOfflineState(true);
      showToast('Offline mode detected. Changes will be saved locally to IndexedDB.', 'warning');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [hydrateWorkspace, showToast, triggerSync]);

  const setSession = (newSession: UserSession | null) => {
    portalService.setSession(newSession);
    setSessionState(newSession);
    refreshPortal();
  };

  const logout = () => {
    portalService.logout();
    setSessionState(null);
    refreshPortal();
  };

  const toggleOfflineMode = () => {
    const nextState = !isOffline;
    setIsOfflineState(nextState);
    portalService.setSimulatedOffline(nextState);
    if (nextState) {
      showToast('Simulated Offline Mode enabled. Marks are cached locally.', 'warning');
    } else {
      showToast('Online mode re-enabled. Ready to synchronize pending changes.', 'info');
      void triggerSync();
    }
  };

  return (
    <PortalContext.Provider
      value={{
        session,
        setSession,
        logout,
        backendReadiness,
        isOffline,
        isSyncing,
        isHydrating,
        toggleOfflineMode,
        pendingSyncCount,
        syncStats,
        triggerSync,
        hydrateWorkspace,
        toasts,
        showToast,
        refreshPortal,
        refreshKey,
      }}
    >
      {children}

      {/* Global Toast Notifications */}
      <aside
        aria-label="Notifications"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
      >
        {toasts.map(toast => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto px-4 py-3 rounded-md text-sm border shadow-sm flex items-start gap-3 bg-white transition-all ${
              toast.type === 'success'
                ? 'border-emerald-200 text-emerald-950'
                : toast.type === 'error'
                ? 'border-red-200 text-red-950'
                : toast.type === 'warning'
                ? 'border-amber-200 text-amber-950'
                : 'border-[#E5EDF7] text-[#26344A]'
            }`}
          >
            <span className="font-semibold text-xs mt-0.5 uppercase tracking-wider shrink-0 text-[#243D70]">
              {toast.type}
            </span>
            <div className="flex-1 text-xs leading-relaxed font-normal">{toast.message}</div>
          </div>
        ))}
      </aside>
    </PortalContext.Provider>
  );
};

export const usePortal = (): PortalContextType => {
  const context = useContext(PortalContext);
  if (!context) {
    throw new Error('usePortal must be used within a PortalProvider');
  }
  return context;
};

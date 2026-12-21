import React, { useState, useEffect } from 'react';
import { usePortal } from '../../context/PortalContext';
import { offlineStorage } from '../../services/db/indexedDB';
import { portalService } from '../../services/api/portalService';
import { OfflineSyncItem } from '../../types';
import {
  RefreshCw,
  HardDrive,
  Wifi,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Database
} from 'lucide-react';

export const OfflineManagerPage: React.FC = () => {
  const { isOffline, isSyncing, syncStats, toggleOfflineMode, triggerSync, showToast, refreshPortal } = usePortal();
  const [queue, setQueue] = useState<OfflineSyncItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadQueue = async () => {
    try {
      const items = await offlineStorage.getSyncQueue();
      setQueue(items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadQueue();
  }, []);

  const handleSyncAll = async () => {
    if (isOffline) {
      showToast('Cannot sync while in offline mode. Please enable online status first.', 'warning');
      return;
    }
    setLoading(true);
    try {
      await triggerSync();
      await loadQueue();
    } finally {
      setLoading(false);
    }
  };

  const handleResolveConflict = async (
    itemId: string,
    resolution: 'keep_local' | 'discard_local'
  ) => {
    setLoading(true);
    try {
      const res = await portalService.resolveSyncConflict(itemId, resolution);
      if (!res.success) {
        showToast(res.error || 'Unable to resolve sync conflict.', 'error');
        return;
      }
      if (resolution === 'keep_local' && !isOffline) {
        await triggerSync();
      } else {
        refreshPortal();
      }
      await loadQueue();
      showToast(
        resolution === 'keep_local'
          ? 'Local draft re-queued to overwrite remote record on sync.'
          : 'Conflicting local edit discarded in favor of server record.',
        'info'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleClearSynced = async () => {
    const syncedIds = queue.filter(q => q.status === 'synced').map(q => q.id);
    for (const id of syncedIds) {
      await offlineStorage.removeSyncItem(id);
    }
    await loadQueue();
    showToast('Cleaned up completed synchronization logs.', 'info');
  };

  const busy = loading || isSyncing;

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Offline Synchronization & Local Storage</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            IndexedDB local persistence engine with timestamp conflict protection and automatic background queuing.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={toggleOfflineMode}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
              isOffline
                ? 'bg-amber-50 text-amber-900 border-amber-300'
                : 'bg-white text-[#243D70] border-[#E5EDF7] hover:border-[#79B9ED]'
            }`}
          >
            {isOffline ? <WifiOff className="w-4 h-4 text-amber-600" /> : <Wifi className="w-4 h-4 text-emerald-600" />}
            <span>{isOffline ? 'Simulating Offline' : 'Online Connected'}</span>
          </button>

          <button
            onClick={handleSyncAll}
            disabled={isOffline || busy}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              isOffline
                ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                : 'bg-[#243D70] text-white hover:bg-[#1B2F57] cursor-pointer disabled:opacity-60'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>{busy ? 'Processing Sync...' : 'Push Pending Changes'}</span>
          </button>
        </div>
      </div>

      {/* Persistence Architecture Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 flex items-start gap-3">
          <div className="p-2 bg-[#F0F6FC] rounded-md text-[#243D70]">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Database Engine</span>
            <span className="font-bold text-sm text-[#243D70] block mt-0.5">Browser IndexedDB v2</span>
            <p className="text-[11px] text-[#5B6E88] mt-1">
              Persistent object stores for offline marks batches, attendance, comments, and published snapshots.
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 flex items-start gap-3">
          <div className="p-2 bg-[#F0F6FC] rounded-md text-[#243D70]">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Queue Status</span>
            <span className="font-bold text-sm text-[#243D70] block mt-0.5">
              {syncStats.pending} Pending · {syncStats.failed} Failed · {syncStats.conflict} Conflict
            </span>
            <p className="text-[11px] text-[#5B6E88] mt-1">
              {isOffline ? 'Waiting for online reconnect.' : 'Ready for automatic batch dispatch to school registry.'}
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 flex items-start gap-3">
          <div className="p-2 bg-[#F0F6FC] rounded-md text-[#243D70]">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Conflict Policy</span>
            <span className="font-bold text-sm text-[#243D70] block mt-0.5">Optimistic Timestamp Check</span>
            <p className="text-[11px] text-[#5B6E88] mt-1">
              Server timestamps are checked prior to overwrite so conflicting edits pause for explicit resolution.
            </p>
          </div>
        </div>
      </div>

      {/* Sync Queue Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#E5EDF7] flex items-center justify-between bg-[#F9FBFE]">
          <div>
            <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
              Local Operation Dispatch Queue ({queue.length})
            </h3>
          </div>
          {queue.some(q => q.status === 'synced') && (
            <button
              onClick={handleClearSynced}
              className="text-xs text-[#5B6E88] hover:text-[#243D70] font-semibold cursor-pointer"
            >
              Clear Completed
            </button>
          )}
        </div>

        {queue.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B6E88] space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="font-semibold text-[#243D70]">Sync Queue Empty</p>
            <p className="text-[11px]">All marks, attendance, and qualitative remarks are synchronized with the central GMA database.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-white text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Task ID</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Enqueued At</th>
                  <th className="py-2.5 px-4">Sync State</th>
                  <th className="py-2.5 px-4">Retries</th>
                  <th className="py-2.5 px-4 text-right">Details / Actions</th>
                </tr>
              </thead>
              <tbody>
                {queue.map(item => (
                  <tr key={item.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE]">
                    <td className="py-3 px-4 font-mono text-[11px] font-semibold text-[#243D70]">{item.id}</td>
                    <td className="py-3 px-4 uppercase text-[11px] font-semibold text-[#26344A]">{item.type.replace('_', ' ')}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#5B6E88]">
                      {new Date(item.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4 space-y-1">
                      {item.status === 'pending' ? (
                        <span className="text-amber-800 font-bold text-xs flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending Dispatch
                        </span>
                      ) : item.status === 'syncing' ? (
                        <span className="text-blue-800 font-bold text-xs flex items-center gap-1">
                          <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" /> Transmitting
                        </span>
                      ) : item.status === 'synced' ? (
                        <span className="text-emerald-800 font-bold text-xs flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Synced to Server
                        </span>
                      ) : item.status === 'conflict' ? (
                        <span className="text-amber-800 font-bold text-xs flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Conflict — Reconciliation Required
                        </span>
                      ) : (
                        <span className="text-red-700 font-bold text-xs flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-600" /> Failed — Retry Needed
                        </span>
                      )}
                      {item.errorMessage && (
                        <p className="text-[11px] text-red-700 max-w-xs">{item.errorMessage}</p>
                      )}
                      {item.conflictDetails && (
                        <p className="text-[11px] text-amber-800 max-w-xs">{item.conflictDetails}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-center">{item.retries}</td>
                    <td className="py-3 px-4 text-right space-y-1">
                      <div className="font-mono text-[11px] text-[#5B6E88]">
                        {item.payload?.updatedMarks?.length
                          ? `${item.payload.updatedMarks.length} records`
                          : item.type === 'attendance_save' && item.payload
                          ? `${item.payload.daysPresent ?? 0}P / ${item.payload.daysAbsent ?? 0}A (${item.payload.termTotalDays ?? 0}d)`
                          : 'Batch action'}
                      </div>
                      {item.status === 'conflict' && (
                        <div className="inline-flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResolveConflict(item.id, 'keep_local')}
                            className="px-2 py-1 text-[10px] font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded cursor-pointer disabled:opacity-50"
                          >
                            Keep Local
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResolveConflict(item.id, 'discard_local')}
                            className="px-2 py-1 text-[10px] font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded cursor-pointer disabled:opacity-50"
                          >
                            Discard Local
                          </button>
                        </div>
                      )}
                      {item.status === 'failed' && !isOffline && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSyncAll}
                          className="px-2 py-1 text-[10px] font-bold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded cursor-pointer disabled:opacity-50"
                        >
                          Retry Sync
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

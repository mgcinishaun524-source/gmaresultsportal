import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { Wifi, WifiOff, RefreshCw, AlertCircle, CheckCircle2, HardDrive } from 'lucide-react';

export const OfflineSyncBadge: React.FC = () => {
  const { isOffline, toggleOfflineMode, pendingSyncCount, triggerSync } = usePortal();
  const [isSyncing, setIsSyncing] = useState(false);

  const handleManualSync = async () => {
    if (isOffline) return;
    setIsSyncing(true);
    try {
      await triggerSync();
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {/* Offline Status Toggle / Indicator */}
      <button
        onClick={toggleOfflineMode}
        title={isOffline ? 'Offline mode active (Click to simulate online)' : 'Online connection established (Click to test offline cache)'}
        className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
          isOffline
            ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
            : 'bg-white text-[#26344A] border-[#E5EDF7] hover:border-[#79B9ED]'
        }`}
      >
        {isOffline ? (
          <>
            <WifiOff className="w-3.5 h-3.5 text-amber-600" />
            <span className="font-semibold text-amber-800">Offline Mode</span>
          </>
        ) : (
          <>
            <Wifi className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-[#26344A]">Online</span>
          </>
        )}
      </button>

      {/* Pending Sync Counter & Trigger */}
      {pendingSyncCount > 0 ? (
        <button
          onClick={handleManualSync}
          disabled={isOffline || isSyncing}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors ${
            isOffline
              ? 'bg-slate-50 text-slate-700 border-slate-200 cursor-not-allowed opacity-90'
              : 'bg-[#243D70] text-white border-[#243D70] hover:bg-[#1B2F57] cursor-pointer'
          }`}
          title={isOffline ? 'Cannot sync while offline. Reconnect to push changes.' : 'Click to push queued IndexedDB changes to central server'}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{isSyncing ? 'Syncing...' : `${pendingSyncCount} Pending Sync`}</span>
        </button>
      ) : (
        <div
          className="hidden md:flex items-center gap-1.5 px-2 py-1 text-[11px] text-[#5B6E88] font-medium"
          title="All local marks and records match central school database"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          <span>Records Synced</span>
        </div>
      )}
    </div>
  );
};

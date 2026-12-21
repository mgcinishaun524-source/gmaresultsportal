import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { FileCheck2, CheckCircle2, XCircle, AlertCircle, Clock } from 'lucide-react';

export const CorrectionAuthorisationsPage: React.FC = () => {
  const { session, showToast, refreshPortal } = usePortal();
  const corrections = portalService.getCorrectionRequests();
  const pending = corrections.filter(c => c.status === 'pending');

  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const handleAuthorize = async (id: string) => {
    setIsProcessing(true);
    try {
      const res = await portalService.authorizeCorrectionAsync(id);
      refreshPortal();
      if (res.success) {
        showToast('Mark correction authorized. Subject batch returned to submitted state for formal reapproval before publication.', 'success');
      } else {
        showToast(res.error || 'Unable to authorize mark correction. Confirm Headteacher privileges and pending request status.', 'error');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReject = async (id: string) => {
    if (!rejectReason.trim()) {
      showToast('Please state a reason for declining the amendment.', 'error');
      return;
    }
    setIsProcessing(true);
    try {
      const res = await portalService.rejectCorrectionAsync(id, rejectReason.trim());
      refreshPortal();
      if (res.success) {
        showToast('Correction request declined.', 'info');
        setRejectingId(null);
        setRejectReason('');
      } else {
        showToast(res.error || 'Unable to decline correction request.', 'error');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Mark Correction Authorisations</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Executive oversight for post-submission or published mark amendments
        </p>
      </div>

      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#E5EDF7] bg-[#F9FBFE] flex items-center justify-between">
          <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
            Pending Staff Requests ({pending.length})
          </h3>
        </div>

        {pending.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B6E88] space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="font-semibold text-[#243D70]">No Correction Requests Pending</p>
            <p className="text-[11px]">All teacher mark amendment applications have been processed.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5EDF7]">
            {pending.map(c => (
              <div key={c.id} className="p-5 space-y-3 hover:bg-[#F9FBFE] transition-colors text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-bold text-[#243D70]">{c.learnerName}</span>
                    <span className="font-mono text-[#5B6E88] text-xs ml-2">({c.studentId})</span>
                    <span className="block text-xs font-medium text-[#26344A]">
                      {c.className} · {c.subjectName}
                    </span>
                  </div>

                  <div className="text-xs text-[#5B6E88]">
                    Requested by <strong className="text-[#243D70]">{c.requestedBy}</strong> on {new Date(c.requestedAt).toLocaleDateString()}
                  </div>
                </div>

                <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md grid grid-cols-2 gap-4 font-mono">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Current Recorded Marks:</span>
                    <span className="font-semibold text-[#26344A]">
                      CA: {c.oldCaMark !== null ? `${c.oldCaMark}%` : '—'} · Exam: {c.oldExamMark !== null ? `${c.oldExamMark}%` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#243D70] block">Proposed Amended Marks:</span>
                    <span className="font-bold text-[#243D70]">CA: {c.newCaMark}% · Exam: {c.newExamMark}%</span>
                  </div>
                </div>

                <div className="bg-white p-3 border border-[#E5EDF7] rounded text-xs text-[#26344A]">
                  <span className="text-[10px] uppercase font-bold text-[#5B6E88] block mb-1">Teacher Justification:</span>
                  <p className="italic leading-relaxed">"{c.reason}"</p>
                </div>

                {/* Reject Input if active */}
                {rejectingId === c.id && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded space-y-2">
                    <label className="block text-[11px] font-bold text-red-950 uppercase">Reason for declining:</label>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={e => setRejectReason(e.target.value)}
                      placeholder="Specify why amendment was not authorized..."
                      className="w-full p-2 text-xs border border-red-300 rounded bg-white text-[#26344A]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setRejectingId(null)}
                        className="px-3 py-1 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleReject(c.id)}
                        disabled={isProcessing}
                        className="px-3 py-1 text-xs font-semibold text-white bg-red-700 rounded hover:bg-red-800 cursor-pointer disabled:opacity-60"
                      >
                        Confirm Decline
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    onClick={() => setRejectingId(c.id)}
                    disabled={isProcessing}
                    className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Decline Request
                  </button>
                  <button
                    onClick={() => handleAuthorize(c.id)}
                    disabled={isProcessing}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Authorize & Commit Amendment
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { KeyRound, ShieldAlert, Search } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';

export const PinManagementPage: React.FC = () => {
  const { showToast, refreshPortal, backendReadiness } = usePortal();
  const learners = portalService.getLearners();
  const [searchTerm, setSearchTerm] = useState('');
  const [resetModal, setResetModal] = useState<{ open: boolean; studentId: string; name: string; newPin: string } | null>(null);

  const filtered = learners.filter(l =>
    l.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    l.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    l.studentId.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleResetPin = async (learnerId: string) => {
    const l = learners.find(item => item.id === learnerId);
    if (!l) return;
    const res = await portalService.resetLearnerPinRemote(learnerId);
    if (!res.success || !res.temporaryPin) {
      showToast(res.error || 'PIN reset requires configured Supabase authentication.', 'error');
      return;
    }
    refreshPortal();
    setResetModal({
      open: true,
      studentId: l.studentId,
      name: `${l.firstName} ${l.lastName}`,
      newPin: res.temporaryPin,
    });
    showToast(`Generated new secure PIN for ${l.firstName}.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Student ID & Access PIN Management</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Issue parent authentication slips, perform administrative PIN resets, and audit access credentials
        </p>
      </div>

      {!backendReadiness.supabase.configured && (
        <div className="p-4 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg flex items-start gap-3 text-xs text-[#243D70]">
          <ShieldAlert className="w-5 h-5 text-[#243D70] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Supabase Authentication Required for PIN Operations</span>
            <p className="text-[#5B6E88] mt-0.5 leading-relaxed">
              Plaintext local PIN generation and verification have been disabled. Issuing or resetting 4-digit parent PINs requires Supabase Edge Functions / RPC credential hashing to be active.
            </p>
          </div>
        </div>
      )}

      {/* Search Input */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm">
        <div className="relative max-w-md">
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search by student name or ID..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
          />
          <Search className="w-4 h-4 text-[#5B6E88] absolute left-3 top-2.5" />
        </div>
      </div>

      {/* Credentials Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={KeyRound}
              title={learners.length === 0 ? 'No Learner Credentials Available' : 'No Matching Learners'}
              description={
                learners.length === 0
                  ? 'Enrolled learner records will appear here once registered in the system or loaded from Supabase.'
                  : 'No learners match the current search query.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Student ID</th>
                  <th className="py-2.5 px-4">Learner Name</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Parent Contact</th>
                  <th className="py-2.5 px-4">PIN Status</th>
                  <th className="py-2.5 px-4 text-right">Administrative Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(lrn => (
                  <tr key={lrn.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-[#243D70]">{lrn.studentId}</td>
                    <td className="py-3 px-4 font-bold text-[#26344A]">{lrn.firstName} {lrn.lastName}</td>
                    <td className="py-3 px-4 font-semibold text-[#5B6E88]">{lrn.className}</td>
                    <td className="py-3 px-4 text-[#26344A]">
                      {lrn.parentName || '—'} {lrn.parentPhone ? `(${lrn.parentPhone})` : ''}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-mono text-[#5B6E88] text-xs">Managed via Supabase Auth</span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleResetPin(lrn.id)}
                        disabled={!backendReadiness.supabase.configured}
                        className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Generate New PIN
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Generated PIN Modal / Credential Slip */}
      {resetModal?.open && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border-2 border-[#243D70] shadow-xl max-w-md w-full p-6 space-y-4 text-center">
            <KeyRound className="w-8 h-8 text-[#243D70] mx-auto" />
            <div>
              <h3 className="text-base font-bold text-[#243D70]">
                Official Parent Portal Credential Slip
              </h3>
              <p className="text-xs text-[#5B6E88] mt-1">
                Issued for {resetModal.name} ({resetModal.studentId})
              </p>
            </div>

            <div className="bg-[#F9FBFE] border border-[#E5EDF7] p-4 rounded-md space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[#5B6E88]">Student ID:</span>
                <span className="font-mono font-bold text-[#243D70]">{resetModal.studentId}</span>
              </div>
              <div className="flex justify-between text-xs items-center">
                <span className="text-[#5B6E88]">Temporary 4-Digit PIN:</span>
                <span className="font-mono font-extrabold text-xl text-[#243D70] tracking-widest bg-white px-3 py-1 rounded border border-[#79B9ED]">
                  {resetModal.newPin}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-[#5B6E88] text-left leading-relaxed">
              Advise the parent to navigate to the Results Portal and update this temporary PIN immediately upon first sign in under the "Change PIN" section.
            </p>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                onClick={() => setResetModal(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] rounded-md hover:bg-[#1B2F57] cursor-pointer"
              >
                Close & Return
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { KeyRound, CheckCircle, AlertCircle, Shield } from 'lucide-react';

export const ChangePinPage: React.FC = () => {
  const { session, setSession, showToast, backendReadiness } = usePortal();
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const learner =
    (session?.id ? portalService.getLearnerById(session.id) : undefined) ||
    (session?.studentId ? portalService.getLearnerByStudentId(session.studentId) : undefined);

  if (!learner) {
    return (
      <div className="max-w-lg mx-auto space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Change Access PIN</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Update learner portal access credentials
          </p>
        </div>

        <EmptyState
          icon={KeyRound}
          title="No Learner Profile Linked"
          description="PIN management is available when signed in with an enrolled learner profile connected to Supabase."
        />
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (newPin !== confirmPin) {
      setError('New PIN and confirmation PIN do not match.');
      return;
    }

    if (!/^\d{4}$/.test(newPin)) {
      setError('PIN must be exactly 4 numeric digits.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await portalService.changePin(learner.id, oldPin, newPin);
      if (res.success) {
        setSuccess(true);
        const updatedSession = portalService.getCurrentSession();
        if (updatedSession) {
          setSession(updatedSession);
        }
        showToast('PIN successfully updated. Use this new PIN for future sign ins.', 'success');
        setOldPin('');
        setNewPin('');
        setConfirmPin('');
      } else {
        setError(res.error || 'Failed to update PIN.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Change Access PIN</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Update the 4-digit security PIN used to access records for {learner.firstName} {learner.lastName} ({learner.studentId})
        </p>
      </div>

      {session?.mustChangePin && !success && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-950 font-medium">
          You signed in using an administrator-issued temporary PIN. Please set a private 4-digit PIN now.
        </div>
      )}

      {!backendReadiness.supabase.configured && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-950">
          PIN rotation requires a configured Supabase backend with server-side salted hashing. Local browser storage does not store plaintext PINs.
        </div>
      )}

      <div className="bg-white border border-[#E5EDF7] rounded-lg p-6 shadow-sm">
        {success && (
          <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2.5 text-xs text-emerald-950">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-semibold">Security PIN changed successfully! Please keep it confidential.</span>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-center gap-2.5 text-xs text-red-950">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
              Current 4-Digit PIN
            </label>
            <input
              type="password"
              maxLength={4}
              required
              value={oldPin}
              onChange={e => setOldPin(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2 text-xs font-mono font-semibold tracking-widest border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
              New 4-Digit PIN
            </label>
            <input
              type="password"
              maxLength={4}
              required
              value={newPin}
              onChange={e => setNewPin(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2 text-xs font-mono font-semibold tracking-widest border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
            />
            <span className="text-[11px] text-[#5B6E88] mt-1 block">Must contain exactly 4 numbers (0–9).</span>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
              Confirm New PIN
            </label>
            <input
              type="password"
              maxLength={4}
              required
              value={confirmPin}
              onChange={e => setConfirmPin(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2 text-xs font-mono font-semibold tracking-widest border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 bg-[#243D70] hover:bg-[#1B2F57] text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{isSubmitting ? 'Updating PIN...' : 'Save New Security PIN'}</span>
            </button>
          </div>
        </form>

        <div className="mt-6 pt-4 border-t border-[#E5EDF7] text-xs text-[#5B6E88] flex items-start gap-2">
          <Shield className="w-4 h-4 text-[#79B9ED] shrink-0 mt-0.5" />
          <span>
            PINs protect private learner assessment records. If you forget your PIN, the academic registrar can issue a verified reset with school identity verification.
          </span>
        </div>
      </div>
    </div>
  );
};

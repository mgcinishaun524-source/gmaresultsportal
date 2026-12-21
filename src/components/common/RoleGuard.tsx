import React, { useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { UserRole } from '../../types';
import { SchoolCrest } from './SchoolCrest';
import { KeyRound, AlertCircle, LogOut, ShieldCheck } from 'lucide-react';

interface RoleGuardProps {
  allowedRoles: UserRole[];
  children?: React.ReactNode;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({ allowedRoles, children }) => {
  const { session, setSession, logout, showToast } = usePortal();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // Enforce authenticated session; reject unauthenticated or simulated local-dev sessions
  if (!session || !session.role || session.id.startsWith('local-dev-')) {
    return <Navigate to="/login" replace />;
  }

  // Check if current role has permission
  const hasAccess = allowedRoles.includes(session.role);

  if (!hasAccess) {
    // Determine safe fallback destination based on user's authorized role
    let fallback = '/parent';
    if (session.role === 'teacher') fallback = '/teacher';
    else if (session.role === 'headteacher') fallback = '/headteacher';
    else if (session.role === 'admin') fallback = '/admin';

    return <Navigate to={fallback} replace />;
  }

  // Mandatory temporary password rotation gate for staff accounts
  if (session.role !== 'parent' && session.mustChangePassword) {
    const minLength = session.role === 'admin' ? 12 : 10;

    const handlePasswordChange = async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);

      if (newPassword.length < minLength) {
        setError(`New password must be at least ${minLength} characters long.`);
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New password and confirmation password do not match.');
        return;
      }
      if (newPassword === currentPassword) {
        setError('New password must be different from your temporary password.');
        return;
      }

      setIsUpdating(true);
      try {
        const res = await portalService.changeStaffPasswordRemote(currentPassword, newPassword);
        if (!res.success) {
          setError(res.error || 'Unable to update staff password.');
          return;
        }
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setSession(portalService.getCurrentSession());
        showToast('Password updated. Full staff portal access is now active.', 'success');
      } finally {
        setIsUpdating(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F9FBFE] flex items-center justify-center p-4 font-sans text-[#26344A]">
        <div className="w-full max-w-md bg-white border border-[#E5EDF7] rounded-xl p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center justify-between border-b border-[#E5EDF7] pb-4">
            <SchoolCrest size={38} variant="full" />
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-1.5 text-xs font-semibold text-[#5B6E88] hover:text-[#243D70] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-amber-50 border border-amber-200 rounded text-[11px] font-bold text-amber-900">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Mandatory Password Change Required</span>
            </div>
            <h1 className="text-lg font-bold text-[#243D70] pt-1">
              Update Your Temporary Staff Password
            </h1>
            <p className="text-xs text-[#5B6E88] leading-relaxed">
              Signed in as <strong className="text-[#243D70]">{session.name}</strong> ({session.username || session.role}). You must replace your administrator-issued temporary password before accessing academic records.
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-950">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handlePasswordChange} className="space-y-3.5 text-xs">
            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Current Temporary Password
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder="Enter your temporary password"
                className="w-full px-3 py-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                New Password ({minLength}+ chars)
              </label>
              <input
                type="password"
                required
                minLength={minLength}
                autoComplete="new-password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder={`Minimum ${minLength} characters`}
                className="w-full px-3 py-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={minLength}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-3 py-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            <button
              type="submit"
              disabled={isUpdating}
              className="w-full py-2.5 px-4 bg-[#243D70] hover:bg-[#1B2F57] text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              <span>{isUpdating ? 'Updating Password...' : 'Save New Password & Continue'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : <Outlet />;
};

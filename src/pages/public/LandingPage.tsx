import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { SchoolCrest } from '../../components/common/SchoolCrest';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import {
  ShieldCheck,
  GraduationCap,
  ArrowRight,
  Lock,
  AlertCircle,
  User,
  Database,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';

type LoginTab = 'parent' | 'staff';

export const LandingPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<LoginTab>('parent');
  const [studentId, setStudentId] = useState('');
  const [pin, setPin] = useState('');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Server-verified one-time First System Administrator bootstrap state
  const [canShowBootstrap, setCanShowBootstrap] = useState(false);
  const [bootstrapMode, setBootstrapMode] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');

  const { setSession, showToast, backendReadiness } = usePortal();
  const navigate = useNavigate();

  const settings = portalService.getSchoolSettings();
  const years = portalService.getAcademicYears();
  const currentYear = years.find(y => y.isCurrent)?.name;
  const supabaseConnected = backendReadiness.supabase.configured;

  useEffect(() => {
    let mounted = true;
    if (!supabaseConnected) {
      setCanShowBootstrap(false);
      return;
    }

    void portalService.getBootstrapStatus().then(status => {
      if (mounted) {
        setCanShowBootstrap(status.configured && !status.bootstrapped);
      }
    });

    return () => {
      mounted = false;
    };
  }, [supabaseConnected]);

  const handleParentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setIsLoading(true);

    try {
      const result = await portalService.loginParent(studentId, pin);
      if (result.success && result.learner) {
        const currentSession = portalService.getCurrentSession();
        if (currentSession) {
          setSession(currentSession);
        }
        setPin('');
        if (result.mustChangePin) {
          showToast('Temporary PIN verified. Please choose a private 4-digit PIN before continuing.', 'warning');
          navigate('/parent/change-pin');
        } else {
          showToast(`Welcome back, ${result.learner.firstName}!`, 'success');
          navigate('/parent');
        }
      } else {
        setError(result.error || 'Authentication failed. Please verify credentials.');
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to connect to school authentication service.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setIsLoading(true);

    try {
      const result = await portalService.loginStaff(staffUsername, staffPassword);
      if (result.success) {
        const currentSession = portalService.getCurrentSession();
        const destination =
          currentSession?.role === 'admin'
            ? '/admin'
            : currentSession?.role === 'headteacher'
            ? '/headteacher'
            : '/teacher';
        if (currentSession) {
          setSession(currentSession);
        }
        setStaffPassword('');
        if (result.requiresPasswordChange) {
          showToast('Signed in with temporary password. Please update your password to continue.', 'warning');
        } else {
          showToast('Signed in to Growing Minds Academy Staff Portal.', 'success');
        }
        navigate(destination);
      } else {
        setError(result.error || 'Staff authentication failed.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reach Supabase authentication.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBootstrapFirstAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (adminPassword !== adminPasswordConfirm) {
      setError('Password and confirmation password do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await portalService.bootstrapFirstAdmin({
        setupToken,
        fullName: adminFullName,
        username: adminUsername,
        password: adminPassword,
      });

      if (!result.success) {
        setError(result.error || 'Unable to provision initial System Administrator.');
        return;
      }

      const provisionedUsername = adminUsername.trim().toLowerCase();
      // Clear sensitive inputs immediately and lock setup UI permanently
      setSetupToken('');
      setAdminFullName('');
      setAdminUsername('');
      setAdminPassword('');
      setAdminPasswordConfirm('');
      setCanShowBootstrap(false);
      setBootstrapMode(false);
      setStaffUsername(provisionedUsername);
      setStatusMessage(
        `Initial System Administrator "${provisionedUsername}" provisioned on server. One-time setup is now permanently disabled. Sign in with your username and password.`
      );
      showToast('System Administrator provisioned. Bootstrap permanently locked.', 'success');
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach administrator bootstrap service.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] flex flex-col font-sans text-[#26344A]">
      {/* Header */}
      <header className="border-b border-[#E5EDF7] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <SchoolCrest size={44} variant="full" />
          </div>

          <div className="flex items-center gap-4 text-xs">
            <span className="hidden sm:inline text-[#5B6E88]">
              {currentYear ? `Academic Year ${currentYear} · ` : ''}Official Results Portal
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveTab(activeTab === 'staff' ? 'parent' : 'staff');
                setError(null);
              }}
              className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-[#FFFFFF] border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
            >
              {activeTab === 'staff' ? 'Parent & Learner Sign In' : 'Staff Portal Access'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 flex flex-col lg:flex-row items-center justify-center gap-12 lg:gap-16">
        {/* Institutional Mission & Context */}
        <div className="flex-1 max-w-xl space-y-6 text-center lg:text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] rounded-md border border-[#E5EDF7]">
            <ShieldCheck className="w-4 h-4 text-[#79B9ED]" />
            <span>Authenticated Institutional Results System</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#243D70] leading-tight">
            Excellence in Academic Assessment & Reporting
          </h1>

          <p className="text-sm sm:text-base text-[#5B6E88] leading-relaxed">
            Welcome to the official {settings.schoolName || 'Growing Minds Academy'} Results Portal. Parents, learners, and staff securely access published terminal examinations, continuous assessments, and authenticated institutional report cards.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E5EDF7] text-left">
            <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#79B9ED] block">Confidentiality</span>
              <p className="text-xs font-semibold text-[#243D70] mt-1">Verified PIN & role access</p>
            </div>
            <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#79B9ED] block">Verification</span>
              <p className="text-xs font-semibold text-[#243D70] mt-1">Tamper-evident official seal</p>
            </div>
            <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#79B9ED] block">Institutional Rule</span>
              <p className="text-xs font-semibold text-[#243D70] mt-1">Published results only</p>
            </div>
          </div>
        </div>

        {/* Login Card */}
        <div className="w-full max-w-md bg-white border border-[#E5EDF7] rounded-xl p-6 sm:p-8 shadow-sm space-y-5">
          {/* Sign In Mode Selector */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setActiveTab('parent');
                setError(null);
              }}
              className={`py-2 px-3 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'parent'
                  ? 'bg-[#243D70] text-white'
                  : 'text-[#5B6E88] hover:text-[#243D70]'
              }`}
            >
              Parent & Learner
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('staff');
                setError(null);
              }}
              className={`py-2 px-3 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'staff'
                  ? 'bg-[#243D70] text-white'
                  : 'text-[#5B6E88] hover:text-[#243D70]'
              }`}
            >
              Staff Sign In
            </button>
          </div>

          <div>
            <h2 className="text-xl font-bold text-[#243D70]">
              {activeTab === 'parent' ? 'Learner & Parent Sign In' : 'Institutional Staff Sign In'}
            </h2>
            <p className="text-xs text-[#5B6E88] mt-1">
              {activeTab === 'parent'
                ? 'Enter the unique Student ID and 4-digit PIN issued by the Academic Registry.'
                : 'Sign in with your verified Growing Minds Academy staff account credentials.'}
            </p>
          </div>

          {/* Environment Readiness Notice */}
          <div
            className={`p-3 rounded-md border text-xs flex items-start gap-2.5 ${
              supabaseConnected
                ? 'bg-[#F0F6FC] border-[#79B9ED]/50 text-[#243D70]'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <Database className="w-4 h-4 shrink-0 mt-0.5 text-[#243D70]" />
            <div className="space-y-0.5 leading-relaxed">
              <span className="font-bold block">
                {supabaseConnected ? 'Supabase Backend Connected' : 'Local Development Mode — Authentication Standby'}
              </span>
              <span className="text-[11px] opacity-90 block">
                {supabaseConnected
                  ? 'Staging Supabase authentication is connected and verified. Production authentication has not been verified.'
                  : 'Supabase environment variables are not configured. Live PIN and staff login require active Supabase Auth & PostgreSQL deployment.'}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-xs text-red-950">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1 font-medium">{error}</div>
            </div>
          )}

          {statusMessage && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-start gap-2.5 text-xs text-emerald-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="flex-1 font-medium">{statusMessage}</div>
            </div>
          )}

          {activeTab === 'parent' ? (
            <form onSubmit={handleParentLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1.5">
                  Student ID
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={studentId}
                    onChange={e => setStudentId(e.target.value)}
                    placeholder="Enter assigned Student ID"
                    className="w-full px-3.5 py-2.5 text-xs font-mono font-semibold border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] focus:ring-1 focus:ring-[#79B9ED] text-[#26344A] bg-[#FFFFFF]"
                  />
                  <GraduationCap className="w-4 h-4 text-[#5B6E88] absolute right-3 top-3 pointer-events-none" />
                </div>
                <p className="text-[11px] text-[#5B6E88] mt-1">Issued on official learner enrollment documentation</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1.5">
                  4-Digit Access PIN
                </label>
                <div className="relative">
                  <input
                    type="password"
                    maxLength={4}
                    required
                    value={pin}
                    onChange={e => setPin(e.target.value)}
                    placeholder="••••"
                    className="w-full px-3.5 py-2.5 text-xs font-mono font-semibold tracking-widest border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] focus:ring-1 focus:ring-[#79B9ED] text-[#26344A] bg-[#FFFFFF]"
                  />
                  <Lock className="w-4 h-4 text-[#5B6E88] absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-[#243D70] hover:bg-[#1B2F57] text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{isLoading ? 'Verifying Credentials...' : 'Access Results Portal'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : bootstrapMode && canShowBootstrap ? (
            <form onSubmit={handleBootstrapFirstAdmin} className="space-y-3.5">
              <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md text-[11px] text-[#5B6E88] leading-relaxed">
                <strong className="text-[#243D70] block mb-0.5">
                  One-Time Server System Administrator Setup
                </strong>
                Requires the server-side bootstrap secret. This setup locks permanently after the first System Administrator account is created.
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Setup Authorization Token
                </label>
                <input
                  type="password"
                  required
                  value={setupToken}
                  onChange={e => setSetupToken(e.target.value)}
                  placeholder="Enter server bootstrap secret"
                  className="w-full px-3.5 py-2 text-xs font-mono border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Administrator Full Name
                </label>
                <input
                  type="text"
                  required
                  value={adminFullName}
                  onChange={e => setAdminFullName(e.target.value)}
                  placeholder="Enter administrator full legal name"
                  className="w-full px-3.5 py-2 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Administrator Username
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={adminUsername}
                  onChange={e => setAdminUsername(e.target.value)}
                  placeholder="3-32 lowercase letters, numbers, . _ -"
                  className="w-full px-3.5 py-2 text-xs font-mono border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
                    Password (12+ chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    value={adminPassword}
                    onChange={e => setAdminPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3 py-2 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    value={adminPasswordConfirm}
                    onChange={e => setAdminPasswordConfirm(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3 py-2 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setBootstrapMode(false);
                    setError(null);
                  }}
                  className="px-3 py-2.5 text-xs font-semibold text-[#5B6E88] bg-white border border-[#E5EDF7] rounded-md hover:border-[#79B9ED] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 py-2.5 px-4 bg-[#243D70] hover:bg-[#1B2F57] text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{isLoading ? 'Provisioning...' : 'Provision System Administrator'}</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleStaffLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1.5">
                  Staff Username
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={staffUsername}
                    onChange={e => setStaffUsername(e.target.value)}
                    placeholder="Enter staff username"
                    className="w-full px-3.5 py-2.5 text-xs font-mono border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] focus:ring-1 focus:ring-[#79B9ED] text-[#26344A] bg-[#FFFFFF]"
                  />
                  <User className="w-4 h-4 text-[#5B6E88] absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={staffPassword}
                    onChange={e => setStaffPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] focus:ring-1 focus:ring-[#79B9ED] text-[#26344A] bg-[#FFFFFF]"
                  />
                  <Lock className="w-4 h-4 text-[#5B6E88] absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-[#243D70] hover:bg-[#1B2F57] text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{isLoading ? 'Authenticating...' : 'Sign In to Staff Workspace'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {canShowBootstrap && (
                <div className="pt-2 border-t border-[#E5EDF7] text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setBootstrapMode(true);
                      setError(null);
                      setStatusMessage(null);
                    }}
                    className="text-[11px] font-semibold text-[#243D70] hover:underline cursor-pointer"
                  >
                    Initial Setup: Provision First System Administrator
                  </button>
                </div>
              )}
            </form>
          )}

          {settings.schoolEmail && (
            <div className="pt-3 border-t border-[#E5EDF7] text-center">
              <p className="text-[11px] text-[#5B6E88]">
                Registry support:{' '}
                <span className="font-mono text-[#243D70]">{settings.schoolEmail}</span>
              </p>
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#E5EDF7] bg-white py-6 text-xs text-[#5B6E88]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div>
            <span className="font-semibold text-[#243D70]">
              {settings.schoolName || 'Growing Minds Academy'}
            </span>
            {settings.schoolAddress && (
              <>
                <span className="mx-2">·</span>
                <span>{settings.schoolAddress}</span>
              </>
            )}
          </div>
          <div>
            <span>
              {settings.examCentreNumber
                ? `Examination Centre No. ${settings.examCentreNumber}`
                : 'Official Academic Results Portal'}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

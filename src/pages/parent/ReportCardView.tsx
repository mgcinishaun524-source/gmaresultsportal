import React, { useEffect, useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { LearnerReportCard } from '../../types';
import { OfficialReportCard } from '../../components/reportCard/OfficialReportCard';
import { EmptyState } from '../../components/common/EmptyState';
import { ArrowLeft, Clock, FileText, Loader2, WifiOff, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export const ReportCardView: React.FC = () => {
  const { session, refreshKey, refreshPortal, logout } = usePortal();
  const navigate = useNavigate();

  const terms = portalService.getAcademicTerms();
  const settings = portalService.getSchoolSettings();

  const [selectedTermId, setSelectedTermId] = useState<string>(() => {
    return terms.find(t => t.resultsPublished)?.id || terms[0]?.id || '';
  });

  const learner =
    (session?.id ? portalService.getLearnerById(session.id) : undefined) ||
    (session?.studentId ? portalService.getLearnerByStudentId(session.studentId) : undefined);

  const selectedTerm =
    terms.find(t => t.id === selectedTermId) || terms.find(t => t.resultsPublished) || terms[0];
  const isPublished = Boolean(selectedTerm?.resultsPublished);

  const [reportCard, setReportCard] = useState<LearnerReportCard | null>(null);
  const [source, setSource] = useState<'remote_snapshot' | 'offline_cache' | 'local'>('local');
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(learner));
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const syncedArchiveKeyRef = React.useRef<string | null>(null);

  useEffect(() => {
    if ((!selectedTermId || !terms.some(t => t.id === selectedTermId)) && terms.length > 0) {
      setSelectedTermId(terms.find(t => t.resultsPublished)?.id || terms[0].id);
    }
  }, [selectedTermId, terms]);

  useEffect(() => {
    let cancelled = false;
    if (!learner) {
      setReportCard(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setSessionExpired(false);
    setLoadError(null);

    const load = async () => {
      const syncKey = `${learner.id}:${portalService.hasParentToken() ? 'tok' : 'notok'}`;
      if (syncedArchiveKeyRef.current !== syncKey) {
        syncedArchiveKeyRef.current = syncKey;
        const archiveRes = await portalService.hydrateParentPublishedArchive();
        if (cancelled) return;
        if (!archiveRes.success && archiveRes.errorCode === 'SESSION_EXPIRED') {
          setSessionExpired(true);
        }
        if (archiveRes.metadataUpdated) {
          refreshPortal();
          return;
        }
      }

      const currentTerms = portalService.getAcademicTerms();
      const effectiveTerm =
        currentTerms.find(t => t.id === selectedTermId) ||
        currentTerms.find(t => t.resultsPublished) ||
        currentTerms[0];

      if (!effectiveTerm) {
        setReportCard(null);
        setIsLoading(false);
        return;
      }

      const res = await portalService.getPublishedReportCardAsync(learner.id, effectiveTerm.id);
      if (cancelled) return;
      if (!res.success) {
        if (res.errorCode === 'SESSION_EXPIRED') {
          setSessionExpired(true);
        } else if (res.errorCode !== 'FORBIDDEN') {
          setLoadError(res.error || 'Unable to load published report card.');
        }
        setReportCard(null);
      } else {
        setReportCard(res.data?.reportCard || null);
        setSource(res.data?.source || 'local');
      }
      setIsLoading(false);
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [learner?.id, selectedTerm?.id, refreshKey, refreshPortal, selectedTermId]);

  if (!learner) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Official Academic Report Card</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Printable official terminal document
          </p>
        </div>

        <EmptyState
          icon={FileText}
          title="No Learner Profile Linked"
          description="No learner enrollment record is associated with this session."
        />
      </div>
    );
  }

  if (isLoading && !selectedTerm) {
    return (
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-12 text-center space-y-2 text-xs text-[#5B6E88]">
        <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
        <p className="font-semibold text-[#243D70]">Loading Official Report Card Snapshot...</p>
      </div>
    );
  }

  if (!selectedTerm || terms.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Official Academic Report Card</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Printable official terminal document
          </p>
        </div>

        {sessionExpired && (
          <div className="no-print bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Parent Verification Session Expired</p>
                <p className="text-[11px] text-amber-900 mt-0.5">
                  Your temporary access token has expired. Sign in again with your Student ID and 4-digit PIN to retrieve authenticated snapshots.
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer shrink-0"
            >
              Sign In Again
            </button>
          </div>
        )}

        <EmptyState
          icon={FileText}
          title="No Academic Terms Configured"
          description="No published academic terms are available for this learner yet."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Controls Bar (Hidden during Print) */}
      <div className="no-print bg-white border border-[#E5EDF7] rounded-lg p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/parent')}
            className="p-1.5 text-[#5B6E88] hover:text-[#243D70] hover:bg-[#F0F6FC] rounded-md transition-colors cursor-pointer"
            title="Back to Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-sm font-bold text-[#243D70]">
              Official Academic Report Card
            </h1>
            <p className="text-xs text-[#5B6E88]">
              {learner.firstName} {learner.lastName} ({learner.studentId}) · {learner.className}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#5B6E88]">Select Term:</span>
            <select
              value={selectedTerm.id}
              onChange={e => setSelectedTermId(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
            >
              {terms.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.resultsPublished ? '' : '(Unpublished)'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Session Expired Notice */}
      {sessionExpired && (
        <div className="no-print bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Parent Verification Session Expired</p>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Your temporary access token has expired. Sign in again with your Student ID and 4-digit PIN to retrieve authenticated snapshots.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer shrink-0"
          >
            Sign In Again
          </button>
        </div>
      )}

      {/* Offline Cached Snapshot Indicator */}
      {source === 'offline_cache' && reportCard && (
        <div className="no-print bg-[#F0F6FC] border border-[#79B9ED] rounded-lg px-4 py-2.5 flex items-center gap-2 text-xs text-[#243D70]">
          <WifiOff className="w-4 h-4 text-[#79B9ED] shrink-0" />
          <span>
            <strong>Viewing Offline Cached Snapshot</strong> — Displayed from previously verified published report records stored on this device.
          </span>
        </div>
      )}

      {loadError && !sessionExpired && (
        <div className="no-print bg-red-50 border border-red-200 rounded-lg p-4 text-xs text-red-900">
          {loadError}
        </div>
      )}

      {/* Main Report Card Display or Unpublished Notice */}
      {isLoading ? (
        <div className="no-print bg-white border border-[#E5EDF7] rounded-lg p-12 text-center space-y-2 text-xs text-[#5B6E88]">
          <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
          <p className="font-semibold text-[#243D70]">Loading Official Report Card Snapshot...</p>
        </div>
      ) : !isPublished && !reportCard ? (
        <div className="no-print bg-white border border-[#E5EDF7] rounded-lg p-10 text-center max-w-xl mx-auto space-y-3">
          <Clock className="w-8 h-8 text-amber-600 mx-auto" />
          <h2 className="text-base font-bold text-[#243D70]">
            Report Card Unavailable
          </h2>
          <p className="text-xs text-[#5B6E88] leading-relaxed">
            The official terminal report card for {selectedTerm.name} has not been published yet. Once the Headteacher and Academic Registry complete approvals, your authenticated report card will appear here.
          </p>
        </div>
      ) : reportCard ? (
        <OfficialReportCard reportCard={reportCard} settings={settings} allowPrint={true} />
      ) : (
        <EmptyState
          icon={FileText}
          title="No Report Card Records Found"
          description="No published subject marks exist for the selected academic term."
        />
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { AcademicTerm, LearnerReportCard } from '../../types';
import { EmptyState } from '../../components/common/EmptyState';
import { History, Calendar, Loader2, WifiOff, AlertTriangle } from 'lucide-react';

interface HistoricalSummaryEntry {
  term: AcademicTerm;
  card: LearnerReportCard;
  source: 'remote_snapshot' | 'offline_cache' | 'local';
}

export const ResultsHistory: React.FC = () => {
  const { session, refreshKey, refreshPortal, logout } = usePortal();
  const navigate = useNavigate();
  const learner =
    (session?.id ? portalService.getLearnerById(session.id) : undefined) ||
    (session?.studentId ? portalService.getLearnerByStudentId(session.studentId) : undefined);

  const terms = portalService.getAcademicTerms();
  const historicalTerms = terms.filter(t => t.resultsPublished);

  const [termSummaries, setTermSummaries] = useState<HistoricalSummaryEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(learner));
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const syncedArchiveKeyRef = React.useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!learner) {
      setTermSummaries([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setSessionExpired(false);

    const loadHistory = async () => {
      let expired = false;
      const syncKey = `${learner.id}:${portalService.hasParentToken() ? 'tok' : 'notok'}`;
      if (syncedArchiveKeyRef.current !== syncKey) {
        syncedArchiveKeyRef.current = syncKey;
        const archiveRes = await portalService.hydrateParentPublishedArchive();
        if (cancelled) return;
        if (!archiveRes.success && archiveRes.errorCode === 'SESSION_EXPIRED') {
          expired = true;
        }
        if (archiveRes.metadataUpdated) {
          refreshPortal();
          return;
        }
      }

      const currentHistoricalTerms = portalService
        .getAcademicTerms()
        .filter(t => t.resultsPublished);

      if (currentHistoricalTerms.length === 0) {
        setSessionExpired(expired);
        setTermSummaries([]);
        setIsLoading(false);
        return;
      }

      const results = await Promise.all(
        currentHistoricalTerms.map(async t => {
          const res = await portalService.getPublishedReportCardAsync(learner.id, t.id);
          return { term: t, res };
        })
      );

      if (cancelled) return;
      const entries: HistoricalSummaryEntry[] = [];
      for (const { term, res } of results) {
        if (!res.success && res.errorCode === 'SESSION_EXPIRED') {
          expired = true;
        } else if (res.success && res.data?.reportCard) {
          entries.push({
            term,
            card: res.data.reportCard,
            source: res.data.source,
          });
        }
      }
      setSessionExpired(expired);
      setTermSummaries(entries);
      setIsLoading(false);
    };

    void loadHistory();

    return () => {
      cancelled = true;
    };
  }, [learner?.id, historicalTerms.length, refreshKey, refreshPortal]);

  if (!learner) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Academic Results History</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Longitudinal record of published academic terms
          </p>
        </div>

        <EmptyState
          icon={History}
          title="No Learner Profile Linked"
          description="Sign in with an enrolled learner account to inspect published academic history."
        />
      </div>
    );
  }

  const hasOfflineCached = termSummaries.some(s => s.source === 'offline_cache');

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Academic Results History</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Longitudinal academic record for {learner.firstName} {learner.lastName} ({learner.studentId})
        </p>
      </div>

      {sessionExpired && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Parent Verification Session Expired</p>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Sign in again with your Student ID and 4-digit PIN to access remote published history.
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

      {hasOfflineCached && (
        <div className="bg-[#F0F6FC] border border-[#79B9ED] rounded-lg px-4 py-2.5 flex items-center gap-2 text-xs text-[#243D70]">
          <WifiOff className="w-4 h-4 text-[#79B9ED] shrink-0" />
          <span>
            <strong>Viewing Offline Cached Snapshots</strong> — Historical term summaries loaded from local device cache.
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-12 text-center space-y-2 text-xs text-[#5B6E88]">
          <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
          <p className="font-semibold text-[#243D70]">Loading Published Academic Archive...</p>
        </div>
      ) : termSummaries.length === 0 ? (
        <EmptyState
          icon={History}
          title="No Published Term History"
          description="No officially published terminal report cards exist in the archive for this learner yet."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {termSummaries.map(({ term, card }) => (
            <div key={term.id} className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#79B9ED]" />
                    <h3 className="text-base font-bold text-[#243D70]">{term.name}</h3>
                  </div>
                  <span className="text-xs text-[#5B6E88]">
                    {card.academicYear ? `${card.academicYear} · ` : ''}{card.learner.className}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-extrabold font-mono text-[#243D70]">{card.averagePercentage}%</span>
                  <span className="block text-xs font-semibold text-emerald-800">Class Rank: {card.positionSuffix}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 py-3 border-y border-[#E5EDF7] text-center text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Subjects</span>
                  <span className="font-bold text-[#243D70] font-mono">{card.subjectResults.length}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Aggregate</span>
                  <span className="font-bold text-[#243D70] font-mono">{card.totalMarks}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Attendance</span>
                  <span className="font-bold text-[#243D70]">
                    {card.attendanceRecorded ? `${card.daysPresent}/${card.termTotalDays}` : '—'}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <span className="text-[10px] font-bold text-[#5B6E88] uppercase tracking-wider block">Key Subject Marks:</span>
                {card.subjectResults.map((sr, index) => (
                  <div key={`${sr.subjectCode}-${sr.subjectName}-${index}`} className="flex items-center justify-between py-1 border-b border-[#E5EDF7]/60">
                    <span className="text-[#26344A]">{sr.subjectName}</span>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="font-bold text-[#243D70]">
                        {sr.finalMark !== null ? `${sr.finalMark}%` : '—'}
                      </span>
                      <span className="text-xs font-bold w-6 text-right">{sr.grade}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-between text-xs text-[#5B6E88]">
                <span>Status: Officially Published</span>
                <span className="font-mono text-[10px]">{card.verificationCode}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

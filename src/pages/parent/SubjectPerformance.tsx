import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { LearnerReportCard } from '../../types';
import { EmptyState } from '../../components/common/EmptyState';
import { BookOpen, Loader2, WifiOff, AlertTriangle } from 'lucide-react';

export const SubjectPerformance: React.FC = () => {
  const { session, refreshKey, refreshPortal, logout } = usePortal();
  const navigate = useNavigate();
  const terms = portalService.getAcademicTerms();
  const [selectedTermId, setSelectedTermId] = useState<string>(() => {
    return terms.find(t => t.resultsPublished)?.id || terms[0]?.id || '';
  });

  const learner =
    (session?.id ? portalService.getLearnerById(session.id) : undefined) ||
    (session?.studentId ? portalService.getLearnerByStudentId(session.studentId) : undefined);

  const selectedTerm =
    terms.find(t => t.id === selectedTermId) || terms.find(t => t.resultsPublished) || terms[0];

  const [reportCard, setReportCard] = useState<LearnerReportCard | null>(null);
  const [source, setSource] = useState<'remote_snapshot' | 'offline_cache' | 'local'>('local');
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(learner));
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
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
          <h1 className="text-xl font-bold text-[#243D70]">Detailed Subject Performance</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Component-level assessment breakdown
          </p>
        </div>

        <EmptyState
          icon={BookOpen}
          title="No Learner Profile Linked"
          description="Sign in with an enrolled learner account to inspect published subject performance."
        />
      </div>
    );
  }

  if (isLoading && !selectedTerm) {
    return (
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-12 text-center space-y-2 text-xs text-[#5B6E88]">
        <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
        <p className="font-semibold text-[#243D70]">Loading Subject Performance Breakdown...</p>
      </div>
    );
  }

  if (!selectedTerm || terms.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Detailed Subject Performance</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Component-level assessment breakdown
          </p>
        </div>

        <EmptyState
          icon={BookOpen}
          title="No Academic Terms Configured"
          description="No published academic terms are available for this learner yet."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E5EDF7]">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Detailed Subject Performance</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Component-level breakdown for {learner.firstName} {learner.lastName} ({learner.studentId})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#5B6E88]">Academic Term:</span>
          <select
            value={selectedTerm.id}
            onChange={e => setSelectedTermId(e.target.value)}
            className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
          >
            {terms.map(t => (
              <option key={t.id} value={t.id}>
                {t.name} {t.resultsPublished ? '(Published)' : '(In Moderation)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      {sessionExpired && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Parent Verification Session Expired</p>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Sign in again with your Student ID and 4-digit PIN to inspect remote subject snapshots.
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

      {source === 'offline_cache' && reportCard && (
        <div className="bg-[#F0F6FC] border border-[#79B9ED] rounded-lg px-4 py-2.5 flex items-center gap-2 text-xs text-[#243D70]">
          <WifiOff className="w-4 h-4 text-[#79B9ED] shrink-0" />
          <span>
            <strong>Viewing Offline Cached Snapshot</strong> — Subject performance loaded from previously verified local snapshot cache.
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-12 text-center space-y-2 text-xs text-[#5B6E88]">
          <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
          <p className="font-semibold text-[#243D70]">Loading Subject Performance Breakdown...</p>
        </div>
      ) : !selectedTerm.resultsPublished && !reportCard ? (
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-8 text-center text-xs text-[#5B6E88]">
          Detailed subject records for {selectedTerm.name} are currently undergoing moderation and will be made viewable once officially published by the administration.
        </div>
      ) : reportCard ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reportCard.subjectResults.map((sr, index) => (
            <div key={`${sr.subjectCode}-${sr.subjectName}-${index}`} className="bg-white border border-[#E5EDF7] rounded-lg p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#243D70]">{sr.subjectName}</h3>
                  <span className="text-[11px] font-mono text-[#5B6E88]">{sr.subjectCode}</span>
                </div>
                <div className="text-right">
                  <span className="text-lg font-bold font-mono text-[#243D70]">
                    {sr.finalMark !== null ? `${sr.finalMark}%` : '—'}
                  </span>
                  <span className="block text-xs font-bold text-[#243D70]">Grade {sr.grade}</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[#5B6E88]">
                  <span>
                    Continuous Assessment:{' '}
                    <strong className="font-mono text-[#26344A]">
                      {sr.caMark !== null ? `${sr.caMark}%` : '—'}
                    </strong>
                  </span>
                  <span>
                    Examination:{' '}
                    <strong className="font-mono text-[#26344A]">
                      {sr.examMark !== null ? `${sr.examMark}%` : '—'}
                    </strong>
                  </span>
                </div>
                <div className="w-full bg-[#E5EDF7] h-2 rounded-full overflow-hidden flex">
                  <div style={{ width: `${sr.finalMark ?? 0}%` }} className="bg-[#243D70] h-full" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E5EDF7] text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Subject Rank</span>
                  <span className="font-semibold text-[#26344A]">
                    {sr.subjectRank !== null && sr.subjectRank !== undefined
                      ? `${sr.subjectRank} of ${sr.totalInClass ?? '—'} in class`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#5B6E88] block">Class Average</span>
                  <span className="font-semibold font-mono text-[#26344A]">
                    {sr.classAverage !== null && sr.classAverage !== undefined ? `${sr.classAverage}%` : '—'}
                  </span>
                </div>
              </div>

              <div className="pt-2 text-xs text-[#26344A] bg-[#F9FBFE] p-2.5 rounded border border-[#E5EDF7]">
                <span className="text-[10px] font-bold text-[#5B6E88] uppercase block mb-0.5">Teacher Remark:</span>
                <p className="italic leading-relaxed text-[#26344A]">
                  {sr.teacherRemark ? `"${sr.teacherRemark}"` : 'No remark recorded.'}
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={BookOpen}
          title="No Subject Results Found"
          description="No published subject marks were recorded for this term."
        />
      )}
    </div>
  );
};

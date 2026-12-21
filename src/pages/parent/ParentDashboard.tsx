import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { AcademicTerm, LearnerReportCard } from '../../types';
import { EmptyState } from '../../components/common/EmptyState';
import {
  Award,
  Calendar,
  CheckCircle,
  Clock,
  ArrowRight,
  Printer,
  BookOpen,
  FileText,
  Download,
  CheckCircle2,
  TrendingUp,
  FileCheck,
  GraduationCap,
  Loader2,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';

export const ParentDashboard: React.FC = () => {
  const { session, refreshKey, refreshPortal, logout } = usePortal();
  const navigate = useNavigate();

  const terms = portalService.getAcademicTerms();
  const settings = portalService.getSchoolSettings();
  const publishedTerms = terms.filter(t => t.resultsPublished);

  const [selectedTermId, setSelectedTermId] = useState<string>(() => {
    return publishedTerms[0]?.id || terms[0]?.id || '';
  });

  const learner =
    (session?.id ? portalService.getLearnerById(session.id) : undefined) ||
    (session?.studentId ? portalService.getLearnerByStudentId(session.studentId) : undefined);

  const publishedTerm = publishedTerms[0];
  const selectedTerm = terms.find(t => t.id === selectedTermId) || publishedTerm || terms[0];

  const [activeDisplayCard, setActiveDisplayCard] = useState<LearnerReportCard | null>(null);
  const [cardSource, setCardSource] = useState<'remote_snapshot' | 'offline_cache' | 'local'>('local');
  const [publishedHistoryCards, setPublishedHistoryCards] = useState<
    { term: AcademicTerm; card: LearnerReportCard }[]
  >([]);
  const [isLoadingCards, setIsLoadingCards] = useState<boolean>(false);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const syncedArchiveKeyRef = React.useRef<string | null>(null);

  useEffect(() => {
    if ((!selectedTermId || !terms.some(t => t.id === selectedTermId)) && terms.length > 0) {
      setSelectedTermId(publishedTerm?.id || terms[0].id);
    }
  }, [selectedTermId, terms, publishedTerm?.id]);

  useEffect(() => {
    let cancelled = false;
    if (!learner) {
      setActiveDisplayCard(null);
      setPublishedHistoryCards([]);
      setIsLoadingCards(false);
      return;
    }

    setIsLoadingCards(true);
    setSessionExpired(false);

    const loadSnapshots = async () => {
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

      const currentTerms = portalService.getAcademicTerms();
      const currentPublishedTerms = currentTerms.filter(t => t.resultsPublished);
      const currentPublishedTerm = currentPublishedTerms[0];
      const effectiveTerm =
        currentTerms.find(t => t.id === selectedTermId) || currentPublishedTerm || currentTerms[0];

      let resolvedCard: LearnerReportCard | null = null;
      let resolvedSource: 'remote_snapshot' | 'offline_cache' | 'local' = 'local';

      if (effectiveTerm) {
        const res = await portalService.getPublishedReportCardAsync(learner.id, effectiveTerm.id);
        if (!res.success && res.errorCode === 'SESSION_EXPIRED') {
          expired = true;
        } else if (res.success && res.data?.reportCard) {
          resolvedCard = res.data.reportCard;
          resolvedSource = res.data.source;
        }
      }

      if (!resolvedCard && currentPublishedTerm && currentPublishedTerm.id !== effectiveTerm?.id) {
        const benchRes = await portalService.getPublishedReportCardAsync(
          learner.id,
          currentPublishedTerm.id
        );
        if (!benchRes.success && benchRes.errorCode === 'SESSION_EXPIRED') {
          expired = true;
        } else if (benchRes.success && benchRes.data?.reportCard) {
          resolvedCard = benchRes.data.reportCard;
          resolvedSource = benchRes.data.source;
        }
      }

      const historyResults = await Promise.all(
        currentPublishedTerms.map(async t => {
          const r = await portalService.getPublishedReportCardAsync(learner.id, t.id);
          return { term: t, res: r };
        })
      );

      if (cancelled) return;

      const historyEntries: { term: AcademicTerm; card: LearnerReportCard }[] = [];
      for (const { term: histTerm, res } of historyResults) {
        if (!res.success && res.errorCode === 'SESSION_EXPIRED') {
          expired = true;
        } else if (res.success && res.data?.reportCard) {
          historyEntries.push({ term: histTerm, card: res.data.reportCard });
        }
      }

      setSessionExpired(expired);
      setActiveDisplayCard(resolvedCard);
      setCardSource(resolvedSource);
      setPublishedHistoryCards(historyEntries);
      setIsLoadingCards(false);
    };

    void loadSnapshots();

    return () => {
      cancelled = true;
    };
  }, [learner?.id, selectedTerm?.id, publishedTerm?.id, publishedTerms.length, refreshKey, refreshPortal, selectedTermId]);

  if (!learner) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Parent & Learner Portal</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Official academic performance and published report card summary
          </p>
        </div>

        <EmptyState
          icon={GraduationCap}
          title="No Learner Profile Linked"
          description="No learner enrollment record is currently linked to this session. Sign in with an enrolled learner account after administrator enrollment."
        />
      </div>
    );
  }

  const learnerClass = portalService.getClasses().find(c => c.id === learner.classId);
  const isPublished = Boolean(selectedTerm?.resultsPublished);

  const handlePrint = () => {
    navigate('/parent/report-card');
  };

  return (
    <div className="space-y-6">
      {/* 1. Personalised Welcome Section */}
      <div className="bg-white border border-[#E5EDF7] rounded-xl p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 rounded-xl bg-[#243D70] border-2 border-[#79B9ED] flex items-center justify-center text-white shrink-0 font-extrabold text-2xl shadow-xs">
              {learner.firstName[0]}
              {learner.lastName[0]}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#79B9ED] uppercase tracking-wider">
                  Welcome to {settings.schoolName || 'Growing Minds Academy'} Portal
                </span>
                <span className="text-xs text-[#5B6E88]">·</span>
                <span className="text-xs font-medium text-emerald-800 flex items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" /> {learner.status}
                </span>
              </div>
              <h1 className="text-2xl font-extrabold text-[#243D70] tracking-tight">
                {learner.firstName} {learner.lastName}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B6E88] font-medium pt-0.5">
                <span className="font-mono text-[#243D70] font-bold bg-[#F0F6FC] px-2 py-0.5 rounded border border-[#E5EDF7]">
                  {learner.studentId}
                </span>
                <span>
                  Class: <strong className="text-[#26344A]">{learner.className}</strong>
                </span>
                {learnerClass?.classTeacherName && (
                  <>
                    <span>·</span>
                    <span>
                      Form Head:{' '}
                      <strong className="text-[#26344A]">{learnerClass.classTeacherName}</strong>
                    </span>
                  </>
                )}
                <span>·</span>
                <span>
                  Guardian: <strong className="text-[#26344A]">{learner.parentName}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Quick Actions & Term Switcher */}
          {terms.length > 0 && (
            <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#E5EDF7]">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
                  Select Session:
                </label>
                <select
                  value={selectedTerm?.id || ''}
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

              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors shadow-xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Official Report Card</span>
                </button>
                <button
                  onClick={handlePrint}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#79B9ED]" />
                  <span>Save PDF</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Term In Moderation Notice */}
      {selectedTerm && !isPublished && (
        <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-amber-50 rounded-lg text-amber-700 border border-amber-200 shrink-0 mt-0.5">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-[#243D70]">
                  {selectedTerm.name} Results Currently in Moderation
                </h3>
                <span className="text-[10px] uppercase font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-300">
                  Assessment Phase
                </span>
              </div>
              <p className="text-xs text-[#5B6E88] mt-1 leading-relaxed">
                Marks for {selectedTerm.name} are undergoing continuous assessment review and headteacher moderation.
                {publishedTerm
                  ? ` Showing latest published records from ${publishedTerm.name} below.`
                  : ' Published records will appear here once authorized by the administration.'}
              </p>
            </div>
          </div>

          {publishedTerm && (
            <button
              onClick={() => setSelectedTermId(publishedTerm.id)}
              className="px-3.5 py-1.5 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded-md transition-colors cursor-pointer shrink-0"
            >
              Switch to Published {publishedTerm.name}
            </button>
          )}
        </div>
      )}

      {/* Session Expired & Offline Cache Indicators */}
      {sessionExpired && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Parent Verification Session Expired</p>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Your temporary access token has expired. Sign in again with your Student ID and 4-digit PIN to fetch fresh published results.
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

      {cardSource === 'offline_cache' && activeDisplayCard && (
        <div className="bg-[#F0F6FC] border border-[#79B9ED] rounded-xl px-4 py-3 flex items-center gap-2 text-xs text-[#243D70]">
          <WifiOff className="w-4 h-4 text-[#79B9ED] shrink-0" />
          <span>
            <strong>Viewing Offline Cached Snapshot</strong> — Showing verified published report data stored locally for offline access.
          </span>
        </div>
      )}

      {/* Loading or Empty State if no published results exist yet */}
      {isLoadingCards ? (
        <div className="bg-white border border-[#E5EDF7] rounded-xl p-12 text-center space-y-2 text-xs text-[#5B6E88]">
          <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
          <p className="font-semibold text-[#243D70]">Loading Published Academic Snapshots...</p>
        </div>
      ) : !activeDisplayCard ? (
        <EmptyState
          icon={FileText}
          title="No Published Results Available"
          description="No officially published terminal results are available for this learner yet. Marks remain restricted until approved by the Headteacher and published by the Administrator."
        />
      ) : (
        <>
          {/* 2. Academic Performance Summary (KPI Tiles) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88]">Class Position</span>
                <Award className="w-4 h-4 text-[#79B9ED]" />
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold text-[#243D70] tracking-tight">
                  {activeDisplayCard.positionSuffix}
                </span>
                <span className="text-xs text-[#5B6E88] font-medium">
                  of {activeDisplayCard.totalLearnersInClass} enrolled
                </span>
              </div>
              <span className="text-[11px] text-[#5B6E88] block mt-1">
                {activeDisplayCard.academicTerm}
              </span>
            </div>

            <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88]">Overall Final Average</span>
                <TrendingUp className="w-4 h-4 text-[#79B9ED]" />
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold font-mono text-[#243D70] tracking-tight">
                  {activeDisplayCard.averagePercentage}%
                </span>
                <span className="text-xs text-[#5B6E88] font-medium">
                  across {activeDisplayCard.subjectResults.length} subjects
                </span>
              </div>
              <span className="text-[11px] text-[#243D70] font-semibold block mt-1">
                Weighted CA & Examination Score
              </span>
            </div>

            <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88]">Total Aggregate</span>
                <BookOpen className="w-4 h-4 text-[#79B9ED]" />
              </div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="text-3xl font-extrabold font-mono text-[#243D70] tracking-tight">
                  {activeDisplayCard.totalMarks}
                </span>
                <span className="text-xs text-[#5B6E88] font-medium">points</span>
              </div>
              <span className="text-[11px] text-[#5B6E88] block mt-1">
                Combined continuous & exam score
              </span>
            </div>

            <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88]">Term Attendance</span>
                <Calendar className="w-4 h-4 text-[#79B9ED]" />
              </div>
              {activeDisplayCard.attendanceRecorded && activeDisplayCard.termTotalDays > 0 ? (
                <>
                  <div className="flex items-baseline gap-2 mt-2">
                    <span className="text-3xl font-extrabold text-[#243D70] tracking-tight">
                      {Math.round((activeDisplayCard.daysPresent / activeDisplayCard.termTotalDays) * 100)}%
                    </span>
                    <span className="text-xs text-[#5B6E88] font-medium">
                      {activeDisplayCard.daysPresent}/{activeDisplayCard.termTotalDays} days
                    </span>
                  </div>
                  <span className="text-[11px] text-[#5B6E88] block mt-1">
                    {activeDisplayCard.daysAbsent} absence(s) recorded
                  </span>
                </>
              ) : (
                <>
                  <div className="flex items-baseline gap-2 mt-2">
                    <span className="text-2xl font-extrabold text-[#243D70] tracking-tight">—</span>
                  </div>
                  <span className="text-[11px] text-[#5B6E88] block mt-1">
                    Attendance not yet recorded
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 3. Results Publication Information & Report Card Download Action */}
          <div className="bg-[#F0F6FC] border border-[#79B9ED]/50 rounded-xl p-5 sm:p-6 shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-start gap-4">
                <div className="p-3 bg-white border border-[#E5EDF7] rounded-lg text-[#243D70] shadow-2xs shrink-0">
                  <FileCheck className="w-6 h-6 text-[#243D70]" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
                      Official Results Publication Docket
                    </span>
                    <span className="text-xs text-[#5B6E88]">·</span>
                    <span className="text-xs font-semibold text-emerald-800 flex items-center gap-1">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600" /> Authenticated & Released
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[#243D70]">
                    {activeDisplayCard.academicYear} {activeDisplayCard.academicTerm} Terminal Certificate
                  </h3>
                  <p className="text-xs text-[#5B6E88] leading-relaxed">
                    {activeDisplayCard.publishedDate
                      ? `Published officially on ${new Date(activeDisplayCard.publishedDate).toLocaleDateString()} by the Academic Registry.`
                      : 'Released by the Academic Registry.'}
                  </p>
                  <div className="text-[11px] font-mono text-[#5B6E88] pt-1">
                    Verification Reference Code: <strong className="text-[#243D70]">{activeDisplayCard.verificationCode}</strong>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2.5 shrink-0">
                <button
                  onClick={handlePrint}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer shadow-xs"
                >
                  <FileText className="w-4 h-4" />
                  <span>View Official Report Card</span>
                </button>
                <button
                  onClick={handlePrint}
                  className="flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#79B9ED]" />
                  <span>Download Printable PDF</span>
                </button>
              </div>
            </div>
          </div>

          {/* 4. Subject Performance Table */}
          <div className="bg-white border border-[#E5EDF7] rounded-xl shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#243D70]">
                  Subject Performance Table — {activeDisplayCard.academicTerm}
                </h2>
                <p className="text-xs text-[#5B6E88] mt-0.5">
                  Continuous Assessment + Terminal Examination = Weighted Final Mark
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-[#5B6E88]">
                  {activeDisplayCard.subjectResults.length} Enrolled Subjects
                </span>
                <button
                  onClick={() => navigate('/parent/subjects')}
                  className="text-xs font-bold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Component Analysis</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F9FBFE] border-b border-[#E5EDF7] text-[#5B6E88] text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-3 text-center">CA Mark</th>
                    <th className="py-3 px-3 text-center">Exam Mark</th>
                    <th className="py-3 px-3 text-center font-bold text-[#243D70]">Final Mark</th>
                    <th className="py-3 px-3 text-center font-bold text-[#243D70]">Grade</th>
                    <th className="py-3 px-3 text-center">Descriptor</th>
                    <th className="py-3 px-3 text-center">Rank</th>
                    <th className="py-3 px-3 text-center">Class Avg</th>
                    <th className="py-3 px-4 min-w-[220px]">Teacher Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDisplayCard.subjectResults.map((sr, index) => (
                    <tr
                      key={`${sr.subjectCode}-${sr.subjectName}-${index}`}
                      className={`border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors ${
                        index % 2 === 0 ? 'bg-white' : 'bg-[#FAFCFE]'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-bold text-[#243D70]">
                        {sr.subjectName}
                        <span className="block text-[10px] font-mono text-[#5B6E88] font-normal">{sr.subjectCode}</span>
                      </td>
                      <td className="py-3.5 px-3 text-center font-mono tabular-nums text-[#26344A]">
                        {sr.caMark !== null ? `${sr.caMark}%` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-center font-mono tabular-nums text-[#26344A]">
                        {sr.examMark !== null ? `${sr.examMark}%` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-center font-mono font-bold text-sm text-[#243D70] tabular-nums">
                        {sr.finalMark !== null ? `${sr.finalMark}%` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-center font-bold text-xs">
                        <span className={sr.grade.startsWith('A') ? 'text-[#243D70]' : 'text-[#26344A]'}>
                          {sr.grade}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-center text-[11px] text-[#5B6E88] whitespace-nowrap">
                        {sr.descriptor.split('—')[0].trim()}
                      </td>
                      <td className="py-3.5 px-3 text-center font-mono text-[11px] text-[#5B6E88]">
                        {sr.subjectRank !== null && sr.subjectRank !== undefined ? `${sr.subjectRank}/${sr.totalInClass ?? '—'}` : '—'}
                      </td>
                      <td className="py-3.5 px-3 text-center font-mono text-[11px] text-[#5B6E88]">
                        {sr.classAverage !== null && sr.classAverage !== undefined ? `${sr.classAverage}%` : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-[#26344A] text-xs leading-relaxed">
                        {sr.teacherRemark || 'No remark recorded.'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 5. Recent Academic Results & Term Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#79B9ED]" />
              <h3 className="text-sm font-bold text-[#243D70]">Recent Academic Results History</h3>
            </div>
            <button
              onClick={() => navigate('/parent/history')}
              className="text-xs font-bold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Full Historical Record</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {publishedHistoryCards.length === 0 ? (
            <p className="text-xs text-[#5B6E88] py-4 text-center">
              No published historical term summaries recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {publishedHistoryCards.map(({ term, card }) => (
                <div
                  key={term.id}
                  className="p-4 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#243D70]">
                        {term.name} {card.academicYear ? `(${card.academicYear})` : ''}
                      </span>
                      <span className="text-[10px] font-bold uppercase text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Official Published
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-[#5B6E88] mt-2 font-mono">
                      <span>Subjects: {card.subjectResults.length}</span>
                      <span>·</span>
                      <span>Average: {card.averagePercentage}%</span>
                      <span>·</span>
                      <span>Position: {card.positionSuffix}</span>
                    </div>
                  </div>

                  <button
                    onClick={() => navigate('/parent/report-card')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    Inspect Report Card
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#E5EDF7]">
            <Calendar className="w-4 h-4 text-[#79B9ED]" />
            <h3 className="text-sm font-bold text-[#243D70]">Academic Terms & Schedule</h3>
          </div>

          {terms.length === 0 ? (
            <p className="text-xs text-[#5B6E88] py-4">
              No academic term schedule configured yet.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              {terms.map(t => (
                <div key={t.id} className="flex items-start gap-2.5 pb-2.5 border-b border-[#E5EDF7]/70 last:border-b-0">
                  <div className={`w-2 h-2 rounded-full mt-1 shrink-0 ${t.resultsPublished ? 'bg-emerald-600' : 'bg-[#243D70]'}`} />
                  <div>
                    <span className="font-bold text-[#243D70] block">{t.name}</span>
                    <span className="text-[11px] text-[#5B6E88]">
                      {t.startDate && t.endDate ? `${t.startDate} – ${t.endDate}` : 'Dates to be announced'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(settings.schoolEmail || settings.schoolPhone) && (
            <div className="pt-3 border-t border-[#E5EDF7] text-xs text-[#5B6E88] bg-[#F9FBFE] p-3 rounded-lg">
              <span className="font-bold text-[#243D70] block mb-0.5">Academic Registry Assistance</span>
              <p className="text-[11px] leading-relaxed">
                {settings.schoolEmail && (
                  <>
                    Email: <span className="font-mono text-[#243D70]">{settings.schoolEmail}</span>
                    <br />
                  </>
                )}
                {settings.schoolPhone && (
                  <>
                    Phone: <span className="font-mono text-[#243D70]">{settings.schoolPhone}</span>
                  </>
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { AttendanceRecord, Learner } from '../../types';
import {
  AlertCircle,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Loader2,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';

function parseStrictNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  return num;
}

export const AttendanceManagementPage: React.FC = () => {
  const { session, isOffline, showToast, refreshPortal, refreshKey } = usePortal();

  const isAdminSession = session?.role === 'admin';
  const isTeacherSession = session?.role === 'teacher';
  const currentStaff = session?.id ? portalService.getStaffById(session.id) : undefined;
  const isInactiveStaff = Boolean(isTeacherSession && currentStaff && currentStaff.status !== 'active');

  const years = portalService.getAcademicYears();
  const terms = portalService.getAcademicTerms();
  const allClasses = portalService.getClasses();

  const authorizedClasses = useMemo(() => {
    if (isAdminSession) return allClasses;
    if (!isTeacherSession || isInactiveStaff) return [];
    return allClasses.filter(
      cls =>
        cls.classTeacherId === session?.id ||
        currentStaff?.assignedClasses.some(ac => ac.classId === cls.id && ac.isClassTeacher)
    );
  }, [allClasses, currentStaff, isAdminSession, isInactiveStaff, isTeacherSession, session?.id]);

  const defaultYear = years.find(y => y.isCurrent) || years[0];
  const defaultTerm = terms.find(t => t.isCurrent) || terms[0];

  const [selectedYearId, setSelectedYearId] = useState<string>(
    defaultTerm?.yearId || defaultYear?.id || ''
  );
  const [selectedTermId, setSelectedTermId] = useState<string>(defaultTerm?.id || '');
  const [selectedClassId, setSelectedClassId] = useState<string>(authorizedClasses[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');

  // Form state for initial attendance recording
  const [selectedLearnerId, setSelectedLearnerId] = useState<string>('');
  const [daysPresentInput, setDaysPresentInput] = useState<string>('');
  const [daysAbsentInput, setDaysAbsentInput] = useState<string>('');

  // UI feedback states: loading, error, success
  const [isLoadingLedger, setIsLoadingLedger] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Authorized correction modal state
  const [correctionTarget, setCorrectionTarget] = useState<{
    learner: Learner;
    existing: AttendanceRecord;
  } | null>(null);
  const [corrPresentInput, setCorrPresentInput] = useState<string>('');
  const [corrAbsentInput, setCorrAbsentInput] = useState<string>('');
  const [corrReason, setCorrReason] = useState<string>('');
  const [corrError, setCorrError] = useState<string | null>(null);
  const [isCorrecting, setIsCorrecting] = useState<boolean>(false);

  const effectiveYearId = years.some(y => y.id === selectedYearId)
    ? selectedYearId
    : years.find(y => y.isCurrent)?.id || years[0]?.id || '';

  const termsForYear = useMemo(
    () => terms.filter(t => !effectiveYearId || t.yearId === effectiveYearId),
    [effectiveYearId, terms]
  );

  const effectiveTermId = termsForYear.some(t => t.id === selectedTermId)
    ? selectedTermId
    : termsForYear.find(t => t.isCurrent)?.id || termsForYear[0]?.id || '';

  const effectiveClassId = authorizedClasses.some(c => c.id === selectedClassId)
    ? selectedClassId
    : authorizedClasses[0]?.id || '';

  const selectedYear = years.find(y => y.id === effectiveYearId);
  const selectedTerm = terms.find(t => t.id === effectiveTermId);
  const selectedClass = authorizedClasses.find(c => c.id === effectiveClassId);

  const classLearners = useMemo(
    () => (effectiveClassId ? portalService.getLearners(effectiveClassId) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveClassId, refreshKey]
  );

  const attendanceRecords = useMemo(
    () =>
      effectiveClassId && effectiveTermId
        ? portalService.getAttendanceRecordsForClass(effectiveClassId, effectiveTermId)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveClassId, effectiveTermId, refreshKey]
  );

  const attendanceByLearner = useMemo(() => {
    const map: Record<string, AttendanceRecord> = {};
    attendanceRecords.forEach(rec => {
      map[rec.learnerId] = rec;
    });
    return map;
  }, [attendanceRecords]);

  const effectiveLearnerId = classLearners.some(l => l.id === selectedLearnerId)
    ? selectedLearnerId
    : classLearners.find(l => !attendanceByLearner[l.id])?.id || classLearners[0]?.id || '';

  const filteredLearners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return classLearners;
    return classLearners.filter(
      l =>
        `${l.firstName} ${l.lastName}`.toLowerCase().includes(q) ||
        l.studentId.toLowerCase().includes(q)
    );
  }, [classLearners, searchQuery]);

  // Brief explicit ledger refresh when context changes
  const handleRefreshLedger = () => {
    setIsLoadingLedger(true);
    setErrorMessage(null);
    setTimeout(() => {
      refreshPortal();
      setIsLoadingLedger(false);
    }, 150);
  };

  useEffect(() => {
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [effectiveClassId, effectiveTermId, effectiveYearId]);

  const parsedPresent = parseStrictNonNegativeInt(daysPresentInput);
  const parsedAbsent = parseStrictNonNegativeInt(daysAbsentInput);
  const computedTotalDays =
    parsedPresent !== null && parsedAbsent !== null ? parsedPresent + parsedAbsent : null;

  const parsedCorrPresent = parseStrictNonNegativeInt(corrPresentInput);
  const parsedCorrAbsent = parseStrictNonNegativeInt(corrAbsentInput);
  const computedCorrTotal =
    parsedCorrPresent !== null && parsedCorrAbsent !== null
      ? parsedCorrPresent + parsedCorrAbsent
      : null;

  const recordedCount = classLearners.filter(l => Boolean(attendanceByLearner[l.id])).length;

  const handleRecordAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!effectiveLearnerId || !effectiveYearId || !effectiveTermId) {
      setErrorMessage('Select an Academic Year, Academic Term, Class, and Learner before saving.');
      return;
    }

    if (parsedPresent === null) {
      setErrorMessage('Days present must be a non-negative whole integer (0 or greater).');
      return;
    }

    if (parsedAbsent === null) {
      setErrorMessage('Days absent must be a non-negative whole integer (0 or greater).');
      return;
    }

    setIsSaving(true);
    try {
      const result = await portalService.upsertAttendanceRecord({
        learnerId: effectiveLearnerId,
        yearId: effectiveYearId,
        termId: effectiveTermId,
        daysPresent: parsedPresent,
        daysAbsent: parsedAbsent,
      });

      if (!result.success || !result.record) {
        const msg = result.error || 'Unable to save attendance record.';
        setErrorMessage(msg);
        showToast(msg, 'error');
        return;
      }

      const learner = classLearners.find(l => l.id === effectiveLearnerId);
      const learnerLabel = learner ? `${learner.firstName} ${learner.lastName}` : 'Learner';
      const msg = result.synced
        ? `Attendance recorded for ${learnerLabel} (${selectedYear?.name} · ${selectedTerm?.name}): ${result.record.daysPresent} present, ${result.record.daysAbsent} absent (${result.record.termTotalDays} total recorded days).`
        : `Attendance saved offline for ${learnerLabel} (${result.record.daysPresent} present, ${result.record.daysAbsent} absent). Queued for central sync.`;

      setSuccessMessage(msg);
      showToast(msg, result.synced ? 'success' : 'info');
      setDaysPresentInput('');
      setDaysAbsentInput('');

      // Advance selector cleanly to the next unrecorded learner if available
      const nextUnrecorded = classLearners.find(
        l => l.id !== effectiveLearnerId && !attendanceByLearner[l.id]
      );
      if (nextUnrecorded) {
        setSelectedLearnerId(nextUnrecorded.id);
      }
      refreshPortal();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unexpected error saving attendance.';
      setErrorMessage(msg);
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const openCorrectionModal = (learner: Learner, existing: AttendanceRecord) => {
    setCorrectionTarget({ learner, existing });
    setCorrPresentInput(String(existing.daysPresent));
    setCorrAbsentInput(String(existing.daysAbsent));
    setCorrReason('');
    setCorrError(null);
  };

  const handleSaveCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget) return;
    setCorrError(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    if (parsedCorrPresent === null) {
      setCorrError('Days present must be a non-negative whole integer.');
      return;
    }

    if (parsedCorrAbsent === null) {
      setCorrError('Days absent must be a non-negative whole integer.');
      return;
    }

    if (!corrReason.trim()) {
      setCorrError('Provide a reason for this attendance correction for the audit trail.');
      return;
    }

    setIsCorrecting(true);
    try {
      const result = await portalService.upsertAttendanceRecord({
        learnerId: correctionTarget.learner.id,
        yearId: effectiveYearId,
        termId: effectiveTermId,
        daysPresent: parsedCorrPresent,
        daysAbsent: parsedCorrAbsent,
        allowCorrection: true,
        correctionReason: corrReason.trim(),
      });

      if (!result.success || !result.record) {
        const msg = result.error || 'Failed to amend attendance record.';
        setCorrError(msg);
        showToast(msg, 'error');
        return;
      }

      const learnerLabel = `${correctionTarget.learner.firstName} ${correctionTarget.learner.lastName}`;
      const msg = result.synced
        ? `Attendance corrected and audited for ${learnerLabel}: ${result.record.daysPresent} present, ${result.record.daysAbsent} absent (${result.record.termTotalDays} total days).`
        : `Attendance correction cached offline for ${learnerLabel} and queued for sync.`;

      setCorrectionTarget(null);
      setSuccessMessage(msg);
      showToast(msg, result.synced ? 'success' : 'info');
      refreshPortal();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unexpected error correcting attendance.';
      setCorrError(msg);
      showToast(msg, 'error');
    } finally {
      setIsCorrecting(false);
    }
  };

  // Unauthorized / Unassigned Role Gate
  if (!isAdminSession && !isTeacherSession) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Term Attendance Management</h1>
        </div>
        <EmptyState
          icon={ShieldAlert}
          title="Authorized Staff Access Required"
          description="Only Administrators and appointed Class Teachers can view or record official term attendance."
        />
      </div>
    );
  }

  if (years.length === 0 || terms.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Term Attendance Management</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Record and audit official learner term attendance for Official Report Cards
          </p>
        </div>
        <EmptyState
          icon={CalendarCheck}
          title="Academic Years or Terms Not Configured"
          description="Configure at least one Academic Year and Term in School Settings before recording learner attendance."
        />
      </div>
    );
  }

  if (authorizedClasses.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Term Attendance Management</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Record and audit official learner term attendance for Official Report Cards
          </p>
        </div>
        <EmptyState
          icon={ClipboardCheck}
          title={
            isInactiveStaff
              ? 'Inactive Staff Account'
              : !isAdminSession && allClasses.length > 0
              ? 'No Form Class Assignment'
              : 'No Classes Configured'
          }
          description={
            isInactiveStaff
              ? 'Your staff account is currently inactive and cannot record or modify attendance.'
              : !isAdminSession && allClasses.length > 0
              ? 'Only an appointed Class Teacher (Form Head) or Administrator can record attendance for a class.'
              : 'Create classes and assign learners before recording term attendance.'
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Term Attendance Management</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            {isAdminSession
              ? 'School-wide attendance ledger for all classes, academic years, and terms'
              : 'Class Teacher attendance register for your appointed form classes'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="text-[11px] font-mono font-semibold text-[#243D70] bg-[#F0F6FC] px-2.5 py-1.5 rounded border border-[#E5EDF7]">
            Recorded: {recordedCount} / {classLearners.length}
          </span>
          <button
            type="button"
            onClick={handleRefreshLedger}
            disabled={isLoadingLedger}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLedger ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Scope Selectors: Academic Year, Term, Class */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label
            htmlFor="att-year-select"
            className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
          >
            Academic Year
          </label>
          <select
            id="att-year-select"
            value={effectiveYearId}
            onChange={e => setSelectedYearId(e.target.value)}
            className="w-full text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-semibold"
          >
            {years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name} {y.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="att-term-select"
            className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
          >
            Academic Term
          </label>
          <select
            id="att-term-select"
            value={effectiveTermId}
            onChange={e => setSelectedTermId(e.target.value)}
            className="w-full text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-semibold"
          >
            {termsForYear.length === 0 ? (
              <option value="">No terms in selected year</option>
            ) : (
              termsForYear.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.isCurrent ? '(Current)' : ''}
                  {t.resultsPublished ? ' · Published' : ''}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label
            htmlFor="att-class-select"
            className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
          >
            {isAdminSession ? 'School Class' : 'Assigned Form Class'}
          </label>
          <select
            id="att-class-select"
            value={effectiveClassId}
            onChange={e => setSelectedClassId(e.target.value)}
            className="w-full text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-semibold"
          >
            {authorizedClasses.map(cls => (
              <option key={cls.id} value={cls.id}>
                {cls.name} ({cls.gradeLevel})
                {cls.classTeacherName ? ` — ${cls.classTeacherName}` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Explicit Error & Success Feedback States */}
      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start justify-between gap-3 text-xs text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">Validation / Authorization Error</span>
              <span className="text-red-800">{errorMessage}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-red-700 hover:text-red-950 p-0.5 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start justify-between gap-3 text-xs text-emerald-950"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">Attendance Saved</span>
              <span className="text-emerald-900">{successMessage}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-emerald-700 hover:text-emerald-950 p-0.5 cursor-pointer"
            aria-label="Dismiss success"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {termsForYear.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title="No Terms in Selected Academic Year"
          description={`No academic terms are configured for ${selectedYear?.name || 'this academic year'}.`}
        />
      ) : classLearners.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No Learners Enrolled in Class"
          description={`No learners are currently enrolled in ${selectedClass?.name || 'this class'}. Enroll learners before recording term attendance.`}
        />
      ) : (
        <>
          {/* Record Term Attendance Form */}
          <form
            onSubmit={handleRecordAttendance}
            className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5EDF7]">
              <div>
                <h2 className="text-sm font-bold text-[#243D70]">
                  Record Learner Term Attendance
                </h2>
                <p className="text-xs text-[#5B6E88] mt-0.5">
                  One record per learner per term. Total recorded days is calculated automatically from Days Present + Days Absent.
                </p>
              </div>
              {isOffline && (
                <span className="text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded self-start sm:self-auto">
                  Offline Mode: Queues to IndexedDB
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
              <div className="lg:col-span-2">
                <label
                  htmlFor="att-learner-select"
                  className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
                >
                  Learner
                </label>
                <select
                  id="att-learner-select"
                  value={effectiveLearnerId}
                  onChange={e => {
                    setSelectedLearnerId(e.target.value);
                    setErrorMessage(null);
                  }}
                  className="w-full text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-semibold"
                >
                  {classLearners.map(lrn => {
                    const hasRecord = Boolean(attendanceByLearner[lrn.id]);
                    return (
                      <option key={lrn.id} value={lrn.id}>
                        {lrn.firstName} {lrn.lastName} ({lrn.studentId}) —{' '}
                        {hasRecord ? 'Recorded' : 'Not recorded'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label
                  htmlFor="att-days-present"
                  className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
                >
                  Days Present
                </label>
                <input
                  id="att-days-present"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={daysPresentInput}
                  onChange={e => setDaysPresentInput(e.target.value)}
                  placeholder="e.g. 58"
                  className="w-full text-xs font-mono border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="att-days-absent"
                  className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
                >
                  Days Absent
                </label>
                <input
                  id="att-days-absent"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={daysAbsentInput}
                  onChange={e => setDaysAbsentInput(e.target.value)}
                  placeholder="e.g. 2"
                  className="w-full text-xs font-mono border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                />
              </div>

              <div>
                <span className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1">
                  Total Recorded Days
                </span>
                <div className="w-full text-xs font-mono font-bold border border-[#E5EDF7] rounded-md py-2 px-3 bg-[#F9FBFE] text-[#243D70]">
                  {computedTotalDays !== null ? `${computedTotalDays} days` : 'Auto-calculated'}
                </div>
              </div>
            </div>

            {effectiveLearnerId && attendanceByLearner[effectiveLearnerId] && (
              <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="text-[#5B6E88]">
                  Attendance is already recorded for this learner in {selectedTerm?.name} (
                  <strong className="font-mono text-[#243D70]">
                    {attendanceByLearner[effectiveLearnerId].daysPresent} /{' '}
                    {attendanceByLearner[effectiveLearnerId].termTotalDays} days
                  </strong>
                  ). Duplicate creation is blocked; use Authorized Correction to amend.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const lrn = classLearners.find(l => l.id === effectiveLearnerId);
                    if (lrn) {
                      openCorrectionModal(lrn, attendanceByLearner[effectiveLearnerId]);
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  Open Correction Dialog
                </button>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer disabled:opacity-60"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving Attendance...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>Record Attendance</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Class Attendance Ledger */}
          <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
            <div className="p-4 border-b border-[#E5EDF7] bg-[#F9FBFE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
                  {selectedClass?.name} — {selectedYear?.name} · {selectedTerm?.name} Register
                </h3>
                <p className="text-[11px] text-[#5B6E88] mt-0.5">
                  Learners without an entry display &ldquo;Not recorded&rdquo; on Official Report Cards until saved.
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter learner name or ID..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] bg-white text-[#26344A]"
                />
                <Search className="w-3.5 h-3.5 text-[#5B6E88] absolute left-2.5 top-2" />
              </div>
            </div>

            {isLoadingLedger ? (
              <div className="p-10 text-center space-y-2 text-xs text-[#5B6E88]">
                <Loader2 className="w-6 h-6 text-[#243D70] animate-spin mx-auto" />
                <p className="font-semibold text-[#243D70]">Loading class attendance ledger...</p>
              </div>
            ) : filteredLearners.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Search}
                  title="No Matching Learners"
                  description="No learners in this class match your current search filter."
                  actionLabel="Clear Search Filter"
                  onAction={() => setSearchQuery('')}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E5EDF7] bg-white text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                      <th className="py-2.5 px-4">Learner</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-center">Present</th>
                      <th className="py-2.5 px-3 text-center">Absent</th>
                      <th className="py-2.5 px-3 text-center">Total Days</th>
                      <th className="py-2.5 px-4">Audit / Last Updated</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLearners.map(lrn => {
                      const rec = attendanceByLearner[lrn.id];
                      return (
                        <tr
                          key={lrn.id}
                          className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors"
                        >
                          <td className="py-3 px-4">
                            <span className="font-bold text-[#243D70] block">
                              {lrn.firstName} {lrn.lastName}
                            </span>
                            <span className="font-mono text-[11px] text-[#5B6E88]">
                              {lrn.studentId}
                            </span>
                          </td>

                          <td className="py-3 px-3">
                            {rec ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Recorded
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-[#F9FBFE] text-[#5B6E88] border border-[#E5EDF7]">
                                Not recorded
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center font-mono font-bold text-[#243D70]">
                            {rec ? rec.daysPresent : '—'}
                          </td>

                          <td className="py-3 px-3 text-center font-mono text-[#26344A]">
                            {rec ? rec.daysAbsent : '—'}
                          </td>

                          <td className="py-3 px-3 text-center font-mono font-bold text-[#243D70]">
                            {rec ? rec.termTotalDays : '—'}
                          </td>

                          <td className="py-3 px-4 text-[11px] text-[#5B6E88] max-w-xs">
                            {rec ? (
                              <div className="space-y-0.5">
                                <span className="font-mono block text-[#26344A]">
                                  {new Date(rec.updatedAt).toLocaleString()}
                                </span>
                                {rec.recordedBy && (
                                  <span className="block">By: {rec.recordedBy}</span>
                                )}
                                {rec.correctionReason && (
                                  <span className="block text-amber-800">
                                    Amended: {rec.correctionReason}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span>Report card displays &ldquo;Not recorded&rdquo;</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right">
                            {rec ? (
                              <button
                                type="button"
                                onClick={() => openCorrectionModal(lrn, rec)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Correct</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedLearnerId(lrn.id);
                                  setErrorMessage(null);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded transition-colors cursor-pointer"
                              >
                                <span>Select to Record</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Authorized Attendance Correction Modal */}
      {correctionTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="att-correction-title"
        >
          <div className="bg-white border border-[#E5EDF7] rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5EDF7] bg-[#F9FBFE] flex items-center justify-between">
              <div>
                <h2 id="att-correction-title" className="text-sm font-bold text-[#243D70]">
                  Authorized Attendance Correction
                </h2>
                <p className="text-[11px] text-[#5B6E88] mt-0.5">
                  {correctionTarget.learner.firstName} {correctionTarget.learner.lastName} (
                  {correctionTarget.learner.studentId}) · {selectedTerm?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                className="p-1 text-[#5B6E88] hover:text-[#243D70] rounded cursor-pointer"
                aria-label="Close correction modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCorrection} className="p-5 space-y-4">
              <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md text-xs text-[#5B6E88]">
                Previous Recorded Attendance:{' '}
                <strong className="font-mono text-[#243D70]">
                  {correctionTarget.existing.daysPresent} present,{' '}
                  {correctionTarget.existing.daysAbsent} absent (
                  {correctionTarget.existing.termTotalDays} total days)
                </strong>
              </div>

              {corrError && (
                <div
                  role="alert"
                  className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-900 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{corrError}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="corr-days-present"
                    className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
                  >
                    Days Present
                  </label>
                  <input
                    id="corr-days-present"
                    type="number"
                    min={0}
                    step={1}
                    value={corrPresentInput}
                    onChange={e => setCorrPresentInput(e.target.value)}
                    className="w-full text-xs font-mono border border-[#E5EDF7] rounded-md py-2 px-2.5 focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="corr-days-absent"
                    className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
                  >
                    Days Absent
                  </label>
                  <input
                    id="corr-days-absent"
                    type="number"
                    min={0}
                    step={1}
                    value={corrAbsentInput}
                    onChange={e => setCorrAbsentInput(e.target.value)}
                    className="w-full text-xs font-mono border border-[#E5EDF7] rounded-md py-2 px-2.5 focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                  />
                </div>

                <div>
                  <span className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1">
                    Total Days
                  </span>
                  <div className="w-full text-xs font-mono font-bold border border-[#E5EDF7] rounded-md py-2 px-2.5 bg-[#F9FBFE] text-[#243D70]">
                    {computedCorrTotal !== null ? computedCorrTotal : '—'}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="corr-reason"
                  className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1"
                >
                  Correction Reason (Required for Audit Log)
                </label>
                <textarea
                  id="corr-reason"
                  rows={3}
                  value={corrReason}
                  onChange={e => setCorrReason(e.target.value)}
                  placeholder="State why this term attendance record is being amended..."
                  className="w-full text-xs border border-[#E5EDF7] rounded-md p-2.5 focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5EDF7]">
                <button
                  type="button"
                  onClick={() => setCorrectionTarget(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#243D70] bg-white border border-[#E5EDF7] rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCorrecting}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isCorrecting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Correction...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>Confirm Audited Correction</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

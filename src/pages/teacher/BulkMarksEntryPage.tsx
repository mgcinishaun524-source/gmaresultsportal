import React, { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { SpreadsheetGrid, MarkRowState } from '../../components/marks/SpreadsheetGrid';
import { EmptyState } from '../../components/common/EmptyState';
import { Lock, Table } from 'lucide-react';

export const BulkMarksEntryPage: React.FC = () => {
  const { session, showToast, refreshPortal, refreshKey } = usePortal();
  const location = useLocation();

  const currentTeacher = session?.id ? portalService.getStaffById(session.id) : undefined;
  const assignedClasses = currentTeacher?.assignedClasses || [];
  const sessionClassIds = session?.assignedClassIds || [];
  const sessionSubjectIds = session?.assignedSubjectIds || [];
  const isAdminSession = session?.role === 'admin';
  const allClasses = portalService.getClasses();
  const allSubjects = portalService.getSubjects();
  const terms = portalService.getAcademicTerms();
  const assessmentConfig = useMemo(
    () => portalService.getAssessmentConfig(),
    [refreshKey]
  );

  // Teachers see ONLY their assigned classes; Admins can inspect all configured classes
  const selectableClasses = isAdminSession
    ? allClasses
    : allClasses.filter(
        c =>
          assignedClasses.some(ac => ac.classId === c.id) ||
          sessionClassIds.includes(c.id) ||
          c.classTeacherId === session?.id
      );

  const routeState = location.state;
  const requestedClassId =
    typeof routeState === 'object' &&
    routeState !== null &&
    'classId' in routeState &&
    typeof routeState.classId === 'string'
      ? routeState.classId
      : '';
  const requestedSubjectId =
    typeof routeState === 'object' &&
    routeState !== null &&
    'subjectId' in routeState &&
    typeof routeState.subjectId === 'string'
      ? routeState.subjectId
      : '';

  const [selectedClassId, setSelectedClassId] = useState<string>(() =>
    selectableClasses.some(c => c.id === requestedClassId)
      ? requestedClassId
      : selectableClasses[0]?.id || ''
  );

  const activeClassAssigned = assignedClasses.find(ac => ac.classId === selectedClassId);
  const applicableSubjects = isAdminSession
    ? allSubjects
    : allSubjects.filter(s =>
        activeClassAssigned
          ? activeClassAssigned.subjectIds.includes(s.id)
          : sessionSubjectIds.includes(s.id)
      );

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    applicableSubjects.some(s => s.id === requestedSubjectId)
      ? requestedSubjectId
      : applicableSubjects[0]?.id || ''
  );
  const [selectedTermId, setSelectedTermId] = useState<string>(
    terms.find(t => t.isCurrent)?.id || terms[0]?.id || ''
  );

  if (selectableClasses.length === 0 || allSubjects.length === 0 || terms.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Bulk Marks Entry Spreadsheet</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Rapid spreadsheet entry with real-time continuous assessment calculation and validation.
          </p>
        </div>

        <EmptyState
          icon={Table}
          title={
            !isAdminSession && allClasses.length > 0 && selectableClasses.length === 0
              ? 'No Classes Assigned to Your Profile'
              : 'Marks Entry Prerequisites Required'
          }
          description={
            !isAdminSession && allClasses.length > 0 && selectableClasses.length === 0
              ? 'Contact an Administrator to assign classes and teaching subjects to your staff profile before entering marks.'
              : 'Marks entry requires at least one class, one subject, and one configured academic term in the school registry.'
          }
        />
      </div>
    );
  }

  const effectiveClassId = selectableClasses.some(c => c.id === selectedClassId)
    ? selectedClassId
    : selectableClasses[0].id;
  const effectiveAssigned = assignedClasses.find(ac => ac.classId === effectiveClassId);
  const effectiveSubjects = isAdminSession
    ? allSubjects
    : allSubjects.filter(s =>
        effectiveAssigned
          ? effectiveAssigned.subjectIds.includes(s.id)
          : sessionSubjectIds.includes(s.id)
      );
  const effectiveSubjectId = effectiveSubjects.some(s => s.id === selectedSubjectId)
    ? selectedSubjectId
    : effectiveSubjects[0]?.id || '';
  const effectiveTermId = terms.some(t => t.id === selectedTermId)
    ? selectedTermId
    : terms[0].id;

  const selectedClass = allClasses.find(c => c.id === effectiveClassId);
  const selectedSubject = allSubjects.find(s => s.id === effectiveSubjectId);
  const learners = useMemo(
    () => portalService.getLearners(effectiveClassId),
    [effectiveClassId, refreshKey]
  );

  const existingResults = useMemo(
    () =>
      effectiveSubjectId
        ? portalService.getResults(effectiveClassId, effectiveSubjectId, effectiveTermId)
        : [],
    [effectiveClassId, effectiveSubjectId, effectiveTermId, refreshKey]
  );
  const currentSubmission = effectiveSubjectId
    ? portalService
        .getSubmissions()
        .find(
          s =>
            s.classId === effectiveClassId &&
            s.subjectId === effectiveSubjectId &&
            s.termId === effectiveTermId
        )
    : undefined;

  const isReadOnly =
    currentSubmission?.status === 'submitted' ||
    currentSubmission?.status === 'approved' ||
    currentSubmission?.status === 'published';

  const initialMarks = useMemo<MarkRowState[]>(
    () =>
      existingResults.map(r => ({
        learnerId: r.learnerId,
        studentId: r.learnerStudentId,
        learnerName: r.learnerName,
        caMark: r.caMark,
        examMark: r.examMark,
        finalMark: r.finalMark,
        grade: r.grade,
        remarks: r.subjectTeacherRemarks || '',
        isDirty: false,
      })),
    [existingResults]
  );

  const handleSaveDraft = async (rows: MarkRowState[]): Promise<boolean> => {
    if (!effectiveSubjectId) return false;
    const payload = rows.map(r => ({
      learnerId: r.learnerId,
      caMark: r.caMark,
      examMark: r.examMark,
      remarks: r.remarks,
    }));

    const result = await portalService.saveSubjectMarks(
      effectiveClassId,
      effectiveSubjectId,
      effectiveTermId,
      payload
    );
    refreshPortal();

    if (result.error) {
      showToast(result.error, 'error');
      return false;
    }

    if (result.synced) {
      showToast(`Draft marks saved successfully for ${rows.length} learners.`, 'success');
    } else {
      showToast(
        `Saved ${rows.length} records locally in IndexedDB (Offline cache). Sync when connection is restored.`,
        'warning'
      );
    }
    return true;
  };

  const handleSubmitToHeadteacher = async (rows: MarkRowState[]) => {
    if (!effectiveSubjectId) return;
    const savedOk = await handleSaveDraft(rows);
    if (!savedOk) return;

    const submitResult = await portalService.submitClassResults(
      effectiveClassId,
      effectiveSubjectId,
      effectiveTermId
    );
    refreshPortal();

    if (submitResult.success) {
      if (submitResult.synced === false && portalService.isOffline()) {
        showToast('Submission queued offline and will dispatch automatically once online.', 'warning');
      } else {
        showToast('Results submitted to Headteacher for approval. Editing is now locked.', 'success');
      }
    } else {
      showToast(submitResult.error || 'Submission failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5EDF7]">
          <div>
            <h1 className="text-xl font-bold text-[#243D70]">Bulk Marks Entry Spreadsheet</h1>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Rapid spreadsheet entry with real-time continuous assessment calculation and validation.
            </p>
          </div>

          {isReadOnly && (
            <div className="flex items-center gap-2 px-3 py-1 bg-[#F0F6FC] border border-[#79B9ED]/50 rounded-md text-xs font-semibold text-[#243D70]">
              <Lock className="w-3.5 h-3.5" />
              <span>Submission Status: {currentSubmission?.status?.toUpperCase()} (Locked)</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
              Class:
            </label>
            <select
              value={effectiveClassId}
              onChange={e => {
                const nextCls = e.target.value;
                setSelectedClassId(nextCls);
                const assigned = assignedClasses.find(a => a.classId === nextCls);
                if (assigned && assigned.subjectIds.length > 0) {
                  setSelectedSubjectId(assigned.subjectIds[0]);
                }
              }}
              className="w-full px-3 py-2 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
            >
              {selectableClasses.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.gradeLevel})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
              Subject:
            </label>
            <select
              value={effectiveSubjectId}
              onChange={e => setSelectedSubjectId(e.target.value)}
              className="w-full px-3 py-2 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
            >
              {effectiveSubjects.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
              Academic Term:
            </label>
            <select
              value={effectiveTermId}
              onChange={e => setSelectedTermId(e.target.value)}
              className="w-full px-3 py-2 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
            >
              {terms.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.resultsPublished ? '(Published)' : '(Drafting)'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {!effectiveSubjectId ? (
        <EmptyState
          icon={Table}
          title="No Subjects Configured for This Class"
          description="Assign at least one subject to this class or teacher before entering marks."
        />
      ) : (
        <SpreadsheetGrid
          learners={learners}
          initialMarks={initialMarks}
          assessmentConfig={assessmentConfig}
          className={selectedClass?.name || 'Class'}
          subjectName={selectedSubject?.name || 'Subject'}
          isReadOnly={isReadOnly}
          onSaveDraft={handleSaveDraft}
          onSubmitToHeadteacher={handleSubmitToHeadteacher}
        />
      )}
    </div>
  );
};

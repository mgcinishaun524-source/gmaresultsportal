import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { FileEdit, Send, CheckCircle2, AlertCircle, Clock } from 'lucide-react';

export const CorrectionRequestsPage: React.FC = () => {
  const { session, showToast, refreshPortal } = usePortal();
  const corrections = portalService.getCorrectionRequests();
  const currentTeacher = session?.id ? portalService.getStaffById(session.id) : undefined;
  const assignedClasses = currentTeacher?.assignedClasses || [];
  const sessionClassIds = session?.assignedClassIds || [];
  const sessionSubjectIds = session?.assignedSubjectIds || [];
  const isAdminSession = session?.role === 'admin';

  const allClasses = portalService.getClasses();
  const allSubjects = portalService.getSubjects();
  const terms = portalService.getAcademicTerms();

  const classes = isAdminSession
    ? allClasses
    : allClasses.filter(
        c =>
          assignedClasses.some(ac => ac.classId === c.id) ||
          sessionClassIds.includes(c.id) ||
          c.classTeacherId === session?.id
      );

  const [classId, setClassId] = useState(classes[0]?.id || '');
  const effectiveClassId = classes.some(c => c.id === classId) ? classId : classes[0]?.id || '';
  const learners = effectiveClassId ? portalService.getLearners(effectiveClassId) : [];

  const activeAssigned = assignedClasses.find(ac => ac.classId === effectiveClassId);
  const subjects = isAdminSession
    ? allSubjects
    : allSubjects.filter(s =>
        activeAssigned
          ? activeAssigned.subjectIds.includes(s.id)
          : sessionSubjectIds.includes(s.id)
      );

  const [learnerId, setLearnerId] = useState(learners[0]?.id || '');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id || '');
  const [termId, setTermId] = useState(terms.find(t => t.isCurrent)?.id || terms[0]?.id || '');
  const [oldCa, setOldCa] = useState<string>('');
  const [oldExam, setOldExam] = useState<string>('');
  const [newCa, setNewCa] = useState<string>('');
  const [newExam, setNewExam] = useState<string>('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const effectiveLearnerId = learners.some(l => l.id === learnerId)
    ? learnerId
    : learners[0]?.id || '';
  const effectiveSubjectId = subjects.some(s => s.id === subjectId)
    ? subjectId
    : subjects[0]?.id || '';
  const effectiveTermId = terms.some(t => t.id === termId)
    ? termId
    : terms[0]?.id || '';

  const currentRecordedResult =
    effectiveClassId && effectiveSubjectId && effectiveTermId && effectiveLearnerId
      ? portalService
          .getResults(effectiveClassId, effectiveSubjectId, effectiveTermId)
          .find(r => r.learnerId === effectiveLearnerId)
      : undefined;

  const resolvedOldCa =
    oldCa.trim() !== ''
      ? parseFloat(oldCa)
      : currentRecordedResult?.caMark ?? null;
  const resolvedOldExam =
    oldExam.trim() !== ''
      ? parseFloat(oldExam)
      : currentRecordedResult?.examMark ?? null;

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveLearnerId || !effectiveSubjectId || !effectiveClassId) {
      showToast('Select a valid class, learner, and subject.', 'error');
      return;
    }
    if (!reason.trim()) {
      showToast('A detailed justification reason is mandatory for mark amendments.', 'error');
      return;
    }

    const parsedNewCa = parseFloat(newCa);
    const parsedNewExam = parseFloat(newExam);
    if (
      isNaN(parsedNewCa) ||
      isNaN(parsedNewExam) ||
      parsedNewCa < 0 ||
      parsedNewCa > 100 ||
      parsedNewExam < 0 ||
      parsedNewExam > 100
    ) {
      showToast('Enter valid numeric proposed CA and Exam marks (0–100).', 'error');
      return;
    }

    const selectedLearner = learners.find(l => l.id === effectiveLearnerId);
    const selectedSubj = subjects.find(s => s.id === effectiveSubjectId);
    const selectedClass = classes.find(c => c.id === effectiveClassId);

    setIsSubmitting(true);
    try {
      const res = await portalService.requestCorrectionAsync({
        subjectResultId: currentRecordedResult?.id,
        learnerId: effectiveLearnerId,
        learnerName: selectedLearner
          ? `${selectedLearner.firstName} ${selectedLearner.lastName}`
          : 'Learner',
        studentId: selectedLearner?.studentId || '',
        subjectId: effectiveSubjectId,
        subjectName: selectedSubj?.name || 'Subject',
        classId: effectiveClassId,
        className: selectedClass?.name || 'Class',
        termId: effectiveTermId || undefined,
        oldCaMark: resolvedOldCa,
        oldExamMark: resolvedOldExam,
        newCaMark: parsedNewCa,
        newExamMark: parsedNewExam,
        reason: reason.trim(),
        requestedBy: session?.name || 'Teacher',
      });
      if (!res.success) {
        showToast(res.error || 'Unable to submit correction request.', 'error');
        return;
      }
      refreshPortal();
      showToast('Formal correction request submitted for Headteacher authorization.', 'success');
      setReason('');
      setOldCa('');
      setOldExam('');
      setNewCa('');
      setNewExam('');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Formal Mark Correction Requests</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          In compliance with GMA academic policy, published or submitted marks cannot be altered without Headteacher sign-off.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Request Form */}
        <div className="lg:col-span-1 bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[#E5EDF7]">
            <FileEdit className="w-4 h-4 text-[#79B9ED]" />
            <h3 className="text-sm font-bold text-[#243D70]">Submit Amendment Request</h3>
          </div>

          {classes.length === 0 || learners.length === 0 || subjects.length === 0 || terms.length === 0 ? (
            <p className="text-xs text-[#5B6E88] py-4">
              {!isAdminSession && allClasses.length > 0 && classes.length === 0
                ? 'No classes or subjects are assigned to your staff profile yet.'
                : 'Enrolled learners, classes, subjects, and academic terms are required before submitting a correction request.'}
            </p>
          ) : (
            <form onSubmit={handleCreateRequest} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Academic Term:
                </label>
                <select
                  value={effectiveTermId}
                  onChange={e => setTermId(e.target.value)}
                  className="w-full px-3 py-2 font-medium text-[#26344A] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
                >
                  {terms.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name} {t.resultsPublished ? '(Published)' : '(Draft/Moderation)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Class:
                </label>
                <select
                  value={effectiveClassId}
                  onChange={e => setClassId(e.target.value)}
                  className="w-full px-3 py-2 font-medium text-[#26344A] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
                >
                  {classes.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Learner:
                </label>
                <select
                  value={effectiveLearnerId}
                  onChange={e => setLearnerId(e.target.value)}
                  className="w-full px-3 py-2 font-medium text-[#26344A] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
                >
                  {learners.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.firstName} {l.lastName} ({l.studentId})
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
                  onChange={e => setSubjectId(e.target.value)}
                  className="w-full px-3 py-2 font-medium text-[#26344A] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
                >
                  {subjects.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 p-2 bg-[#F9FBFE] border border-[#E5EDF7] rounded">
                <div>
                  <label className="block text-[10px] font-bold text-[#5B6E88] uppercase mb-1">Current CA</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={oldCa !== '' ? oldCa : currentRecordedResult?.caMark ?? ''}
                    onChange={e => setOldCa(e.target.value)}
                    placeholder="—"
                    className="w-full p-1.5 font-mono text-center border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#5B6E88] uppercase mb-1">Current Exam</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={oldExam !== '' ? oldExam : currentRecordedResult?.examMark ?? ''}
                    onChange={e => setOldExam(e.target.value)}
                    placeholder="—"
                    className="w-full p-1.5 font-mono text-center border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 p-2 bg-[#F0F6FC] border border-[#79B9ED]/40 rounded">
                <div>
                  <label className="block text-[10px] font-bold text-[#243D70] uppercase mb-1">Proposed CA</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    required
                    value={newCa}
                    onChange={e => setNewCa(e.target.value)}
                    placeholder="0–100"
                    className="w-full p-1.5 font-mono font-bold text-center border border-[#79B9ED] rounded bg-white text-[#243D70]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#243D70] uppercase mb-1">Proposed Exam</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    required
                    value={newExam}
                    onChange={e => setNewExam(e.target.value)}
                    placeholder="0–100"
                    className="w-full p-1.5 font-mono font-bold text-center border border-[#79B9ED] rounded bg-white text-[#243D70]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                  Mandatory Audit Justification:
                </label>
                <textarea
                  required
                  rows={3}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="State precise reason for mark amendment..."
                  className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2 px-3 bg-[#243D70] hover:bg-[#1B2F57] text-white font-semibold rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit for Headteacher Sign-Off</span>
              </button>
            </form>
          )}
        </div>

        {/* Existing Requests Log */}
        <div className="lg:col-span-2 bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
          <div className="p-4 border-b border-[#E5EDF7] bg-[#F9FBFE]">
            <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
              Correction Requests History & Authorisation Trail
            </h3>
          </div>

          {corrections.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={FileEdit}
                title="No Correction Requests Filed"
                description="Mark amendment requests submitted for Headteacher sign-off will appear in this audit trail."
              />
            </div>
          ) : (
            <div className="divide-y divide-[#E5EDF7]">
              {corrections.map(c => (
                <div key={c.id} className="p-4 space-y-2 hover:bg-[#F9FBFE] transition-colors text-xs">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="font-bold text-[#243D70] text-sm">{c.learnerName}</span>
                      <span className="text-xs font-mono text-[#5B6E88] ml-2">({c.studentId})</span>
                      <span className="block text-xs text-[#5B6E88] font-medium">{c.subjectName} · {c.className}</span>
                    </div>
                    <div>
                      {c.status === 'authorized' ? (
                        <span className="text-emerald-800 font-bold text-xs flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Authorized
                        </span>
                      ) : c.status === 'rejected' ? (
                        <span className="text-red-700 font-bold text-xs flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 text-red-600" /> Declined
                        </span>
                      ) : (
                        <span className="text-amber-800 font-bold text-xs flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending Review
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 bg-[#F9FBFE] rounded border border-[#E5EDF7] flex items-center justify-between font-mono">
                    <div>
                      <span className="text-[10px] text-[#5B6E88] block uppercase">Original Marks:</span>
                      <span className="font-semibold text-[#26344A]">
                        CA: {c.oldCaMark ?? '—'} · Exam: {c.oldExamMark ?? '—'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-[#243D70] block uppercase">Amended Marks:</span>
                      <span className="font-bold text-[#243D70]">
                        CA: {c.newCaMark}% · Exam: {c.newExamMark}%
                      </span>
                    </div>
                  </div>

                  <div className="text-xs text-[#26344A] bg-white p-2 border border-[#E5EDF7] rounded">
                    <span className="font-semibold text-[#5B6E88] block text-[10px] uppercase">Reason:</span>
                    <p className="italic text-[#26344A]">&quot;{c.reason}&quot;</p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#5B6E88] pt-1">
                    <span>Requested by {c.requestedBy} on {new Date(c.requestedAt).toLocaleDateString()}</span>
                    {c.authorizedBy && <span>Authorized by {c.authorizedBy}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

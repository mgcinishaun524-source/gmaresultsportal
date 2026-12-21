import React, { useState, useEffect } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { MessageSquare, Save } from 'lucide-react';

export const HeadteacherCommentsPage: React.FC = () => {
  const { showToast, refreshPortal } = usePortal();
  const classes = portalService.getClasses();
  const terms = portalService.getAcademicTerms();
  const currentTerm = terms.find(t => t.isCurrent) || terms[0];

  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [selectedTermId, setSelectedTermId] = useState<string>(currentTerm?.id || '');
  const [comments, setComments] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  const effectiveClassId = classes.some(c => c.id === selectedClassId)
    ? selectedClassId
    : classes[0]?.id || '';
  const effectiveTermId = terms.some(t => t.id === selectedTermId)
    ? selectedTermId
    : terms[0]?.id || '';

  const learners = effectiveClassId ? portalService.getLearners(effectiveClassId) : [];
  const selectedClass = classes.find(c => c.id === effectiveClassId);
  const selectedTerm = terms.find(t => t.id === effectiveTermId);
  const yearId = selectedTerm?.yearId || '';

  useEffect(() => {
    if (!effectiveClassId || !effectiveTermId) {
      setComments({});
      return;
    }
    const classLearners = portalService.getLearners(effectiveClassId);
    const loaded: Record<string, string> = {};
    classLearners.forEach(l => {
      const persisted = portalService.getTerminalComment(l.id, effectiveTermId);
      loaded[l.id] = persisted?.headteacherComment || '';
    });
    setComments(loaded);
  }, [effectiveClassId, effectiveTermId]);

  if (classes.length === 0 || terms.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Headteacher Official Endorsements</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Official terminal endorsements printed on institutional report cards
          </p>
        </div>

        <EmptyState
          icon={MessageSquare}
          title="Classes or Academic Terms Not Configured"
          description="Configure academic terms and classes before recording Headteacher endorsements."
        />
      </div>
    );
  }

  const handleSaveSingle = async (learnerId: string) => {
    const text = comments[learnerId] || '';
    setIsSaving(true);
    try {
      const res = await portalService.updateHeadteacherCommentAsync(
        learnerId,
        yearId,
        effectiveTermId,
        text
      );
      if (!res.success) {
        showToast(res.error || 'Unable to record headteacher endorsement.', 'error');
        return;
      }
      const lrn = learners.find(l => l.id === learnerId);
      showToast(
        res.synced === false && portalService.isOffline()
          ? `Executive endorsement queued offline for ${lrn?.firstName} ${lrn?.lastName}.`
          : `Executive endorsement recorded for ${lrn?.firstName} ${lrn?.lastName}.`,
        res.synced === false && portalService.isOffline() ? 'warning' : 'success'
      );
      refreshPortal();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAll = async () => {
    const updates = learners.map(l => ({
      learnerId: l.id,
      comment: comments[l.id] || '',
    }));
    setIsSaving(true);
    try {
      const res = await portalService.updateHeadteacherCommentsBatchAsync(
        updates,
        yearId,
        effectiveTermId
      );
      if (!res.success) {
        showToast(res.error || 'Unable to save executive endorsements batch.', 'error');
        return;
      }
      showToast(
        `Saved ${updates.length} executive endorsements for ${selectedClass?.name}.`,
        res.synced === false && portalService.isOffline() ? 'warning' : 'success'
      );
      refreshPortal();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Headteacher Official Endorsements</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Official terminal endorsements and executive commendations printed on institutional report cards
          </p>
        </div>

        {learners.length > 0 && (
          <button
            onClick={handleSaveAll}
            disabled={isSaving}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save All Endorsements'}</span>
          </button>
        )}
      </div>

      {/* Selectors Bar */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
        <div className="flex-1">
          <label className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1">
            Select Class / Form Room
          </label>
          <select
            value={effectiveClassId}
            onChange={e => setSelectedClassId(e.target.value)}
            className="w-full text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-semibold"
          >
            {classes.map(cls => (
              <option key={cls.id} value={cls.id}>
                {cls.name} ({cls.gradeLevel})
                {cls.classTeacherName ? ` — Class Teacher: ${cls.classTeacherName}` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="w-full sm:w-64">
          <label className="block text-[11px] font-bold uppercase text-[#5B6E88] tracking-wider mb-1">
            Academic Term
          </label>
          <select
            value={effectiveTermId}
            onChange={e => setSelectedTermId(e.target.value)}
            className="w-full text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-semibold"
          >
            {terms.map(t => (
              <option key={t.id} value={t.id}>
                {t.name} {t.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Learners Endorsements List */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm divide-y divide-[#E5EDF7]">
        {learners.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B6E88]">
            No learners enrolled in {selectedClass?.name || 'this class'}.
          </div>
        ) : (
          learners.map((lrn, idx) => (
            <div key={lrn.id} className="p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center gap-4">
              <div className="w-full md:w-64 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-[#5B6E88]">{idx + 1}.</span>
                  <span className="font-bold text-sm text-[#243D70]">{lrn.firstName} {lrn.lastName}</span>
                </div>
                <span className="block text-xs font-mono text-[#5B6E88] ml-5">{lrn.studentId} · {lrn.className}</span>
              </div>

              <div className="flex-1 w-full">
                <textarea
                  rows={2}
                  value={comments[lrn.id] || ''}
                  onChange={e => setComments({ ...comments, [lrn.id]: e.target.value })}
                  placeholder="Enter official executive remark for report card..."
                  className="w-full p-2.5 text-xs text-[#26344A] border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] focus:ring-1 focus:ring-[#79B9ED]"
                />
              </div>

              <button
                onClick={() => handleSaveSingle(lrn.id)}
                className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded border border-[#E5EDF7] transition-colors cursor-pointer shrink-0 self-end md:self-center"
              >
                Endorse Single
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

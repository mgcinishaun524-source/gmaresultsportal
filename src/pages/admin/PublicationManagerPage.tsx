import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { PublicationPreview } from '../../types';
import {
  Globe,
  CheckCircle2,
  Lock,
  AlertTriangle,
  ShieldAlert,
  Calendar,
  Plus,
  X
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';

export const PublicationManagerPage: React.FC = () => {
  const { showToast, refreshPortal } = usePortal();
  const years = portalService.getAcademicYears();
  const terms = portalService.getAcademicTerms();
  const submissions = portalService.getSubmissions();

  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    type: 'publish' | 'unpublish';
    termId: string;
    termName: string;
    alreadyPublished: boolean;
  }>({
    open: false,
    type: 'publish',
    termId: '',
    termName: '',
    alreadyPublished: false
  });
  const [amendmentReason, setAmendmentReason] = useState('');
  const [previewData, setPreviewData] = useState<PublicationPreview | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);

  // Academic Year Modal State
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [yearName, setYearName] = useState(String(new Date().getFullYear()));
  const [yearStart, setYearStart] = useState(`${new Date().getFullYear()}-01-10`);
  const [yearEnd, setYearEnd] = useState(`${new Date().getFullYear()}-12-05`);
  const [yearIsCurrent, setYearIsCurrent] = useState(true);
  const [isSavingYear, setIsSavingYear] = useState(false);

  // Academic Term Modal State
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termYearId, setTermYearId] = useState(years.find(y => y.isCurrent)?.id || years[0]?.id || '');
  const [termName, setTermName] = useState('Term 1');
  const [termStart, setTermStart] = useState(`${new Date().getFullYear()}-01-13`);
  const [termEnd, setTermEnd] = useState(`${new Date().getFullYear()}-04-04`);
  const [termDays, setTermDays] = useState(60);
  const [termIsCurrent, setTermIsCurrent] = useState(true);
  const [isSavingTerm, setIsSavingTerm] = useState(false);

  const handleTogglePublication = (termId: string, currentPublished: boolean, termNameLabel: string) => {
    setAmendmentReason('');
    setPreviewData(!currentPublished ? portalService.getPublicationPreview(termId) : null);
    setConfirmModal({
      open: true,
      type: currentPublished ? 'unpublish' : 'publish',
      termId,
      termName: termNameLabel,
      alreadyPublished: currentPublished
    });
  };

  const executeAction = async () => {
    setIsPublishing(true);
    try {
      if (confirmModal.type === 'publish') {
        const res = await portalService.publishTermResultsAsync(
          confirmModal.termId,
          amendmentReason.trim() || undefined
        );
        if (!res.success) {
          showToast(res.error || 'Unable to publish term results.', 'error');
          setConfirmModal({
            open: false,
            type: 'publish',
            termId: '',
            termName: '',
            alreadyPublished: false
          });
          return;
        }
        const snapCount = res.data?.snapshotCount ?? 0;
        showToast(
          `Results for ${confirmModal.termName} are now officially published (${snapCount} immutable report snapshot(s) issued).`,
          'success'
        );
      } else {
        const res = await portalService.unpublishTermResultsAsync(
          confirmModal.termId,
          amendmentReason.trim() || undefined
        );
        if (!res.success) {
          showToast(res.error || 'Unable to retract published results.', 'error');
          setConfirmModal({
            open: false,
            type: 'publish',
            termId: '',
            termName: '',
            alreadyPublished: false
          });
          return;
        }
        showToast(`Results for ${confirmModal.termName} have been retracted from the parent portal.`, 'warning');
      }
      refreshPortal();
      setConfirmModal({
        open: false,
        type: 'publish',
        termId: '',
        termName: '',
        alreadyPublished: false
      });
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!yearName.trim()) {
      showToast('Academic year label is required.', 'error');
      return;
    }
    setIsSavingYear(true);
    try {
      const res = await portalService.addAcademicYearAsync({
        name: yearName.trim(),
        startDate: yearStart,
        endDate: yearEnd,
        isCurrent: yearIsCurrent
      });
      if (!res.success || !res.data) {
        showToast(res.error || 'Unable to create academic year.', 'error');
        return;
      }
      setTermYearId(res.data.id);
      setYearModalOpen(false);
      refreshPortal();
      showToast(`Registered academic year ${res.data.name}.`, 'success');
    } finally {
      setIsSavingYear(false);
    }
  };

  const handleSetCurrentYear = async (yearId: string, name: string) => {
    const res = await portalService.setCurrentAcademicYearAsync(yearId);
    if (!res.success) {
      showToast(res.error || 'Unable to set active academic year.', 'error');
      return;
    }
    refreshPortal();
    showToast(`Academic year ${name} set as current.`, 'success');
  };

  const handleOpenTermModal = () => {
    setTermYearId(years.find(y => y.isCurrent)?.id || years[0]?.id || '');
    setTermModalOpen(true);
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedYearId = termYearId || years[0]?.id;
    if (!resolvedYearId) {
      showToast('Create an academic year before adding a term.', 'error');
      return;
    }
    if (!termName.trim()) {
      showToast('Term name is required.', 'error');
      return;
    }
    setIsSavingTerm(true);
    try {
      const res = await portalService.addAcademicTermAsync({
        yearId: resolvedYearId,
        name: termName.trim(),
        startDate: termStart,
        endDate: termEnd,
        totalDays: Math.max(1, termDays || 60),
        isCurrent: termIsCurrent,
        resultsPublished: false
      });
      if (!res.success || !res.data) {
        showToast(res.error || 'Unable to create academic term.', 'error');
        return;
      }
      setTermModalOpen(false);
      refreshPortal();
      showToast(`Configured academic term ${res.data.name}.`, 'success');
    } finally {
      setIsSavingTerm(false);
    }
  };

  const handleSetCurrentTerm = async (termId: string, name: string) => {
    const res = await portalService.updateAcademicTermAsync(termId, { isCurrent: true });
    if (!res.success) {
      showToast(res.error || 'Unable to set active term.', 'error');
      return;
    }
    refreshPortal();
    showToast(`${name} set as the active school term.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Academic Terms &amp; Results Publication Hub</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Configure academic years and terms, inspect completeness readiness, and publish official snapshots: Teacher Submission → Headteacher Approval → Administrator Publication.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setYearModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#79B9ED]" />
            <span>New Academic Year</span>
          </button>
          <button
            type="button"
            onClick={handleOpenTermModal}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Academic Term</span>
          </button>
        </div>
      </div>

      {/* Institutional Policy Rule Card */}
      <div className="p-4 bg-[#F0F6FC] border border-[#79B9ED]/50 rounded-lg flex items-start gap-3 text-xs text-[#243D70]">
        <ShieldAlert className="w-5 h-5 text-[#243D70] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">Strict Institutional Release Governance (Immediate Release):</span>
          <p className="text-[#5B6E88] mt-0.5 leading-relaxed">
            Teachers cannot publish marks and Headteachers cannot release results directly. Releasing a term generates immutable published report card snapshots for the Parent Portal immediately upon confirmation (scheduled future auto-release awaits V2.2 schema support).
          </p>
        </div>
      </div>

      {/* Academic Years Summary Bar */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
            Configured Academic Years ({years.length})
          </h3>
        </div>
        {years.length === 0 ? (
          <p className="text-xs text-[#5B6E88]">
            No academic years configured yet. Create an academic year first to attach school terms.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {years.map(y => (
              <div
                key={y.id}
                className={`px-3 py-1.5 rounded border text-xs flex items-center gap-2 ${
                  y.isCurrent
                    ? 'bg-[#F0F6FC] border-[#79B9ED] text-[#243D70] font-bold'
                    : 'bg-[#F9FBFE] border-[#E5EDF7] text-[#26344A]'
                }`}
              >
                <span>{y.name}</span>
                {y.startDate && y.endDate && (
                  <span className="text-[11px] font-mono text-[#5B6E88]">
                    ({y.startDate} – {y.endDate})
                  </span>
                )}
                {y.isCurrent ? (
                  <span className="text-[10px] uppercase font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                    Current
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSetCurrentYear(y.id, y.name)}
                    className="text-[10px] font-semibold text-[#243D70] hover:underline cursor-pointer"
                  >
                    Set Current
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Terms Publication Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#E5EDF7] bg-[#F9FBFE]">
          <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
            Academic Terms &amp; Portal Visibility Control
          </h3>
        </div>

        <div className="divide-y divide-[#E5EDF7]">
          {terms.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Calendar}
                title="No Academic Terms Configured"
                description="Create an academic year and term to enable marks entry, moderation, and official results publication."
                actionLabel={years.length === 0 ? 'Create Academic Year' : 'Create First Term'}
                onAction={years.length === 0 ? () => setYearModalOpen(true) : handleOpenTermModal}
              />
            </div>
          ) : (
            terms.map(term => {
              const approvedCount = submissions.filter(s => s.termId === term.id && (s.status === 'approved' || s.status === 'published')).length;
              const totalBatches = submissions.filter(s => s.termId === term.id).length;
              const parentYear = years.find(y => y.id === term.yearId);
              const preview = portalService.getPublicationPreview(term.id);

              return (
                <div key={term.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#F9FBFE] transition-colors">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[#243D70]">
                        {parentYear ? `${parentYear.name} — ` : ''}{term.name}
                      </h4>
                      {term.isCurrent && (
                        <span className="text-[10px] font-bold uppercase text-[#243D70] bg-[#F0F6FC] px-2 py-0.5 rounded border border-[#79B9ED]/60">
                          Active Term
                        </span>
                      )}
                      {term.resultsPublished ? (
                        <span className="text-emerald-800 text-xs font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Published to Portal
                        </span>
                      ) : (
                        <span className="text-amber-800 text-xs font-bold flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5 text-amber-600" /> Unpublished / Internal Moderation
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B6E88] mt-1">
                      <span>Period: {term.startDate || '—'} to {term.endDate || '—'}</span>
                      <span>·</span>
                      <span>Term Days: {term.totalDays}</span>
                      <span>·</span>
                      <span>
                        {totalBatches > 0
                          ? `Moderation Status: ${approvedCount} of ${totalBatches} class batches approved`
                          : 'Moderation Status: No class batches submitted yet'}
                      </span>
                    </div>
                    {!term.resultsPublished && (
                      <div className="text-[11px] text-[#5B6E88] mt-1">
                        Readiness Check:{' '}
                        <strong className={preview.readyToPublish ? 'text-emerald-700' : 'text-amber-800'}>
                          {preview.readyToPublish
                            ? `Ready (${preview.approvedClassSubjectsCount}/${preview.configuredClassSubjectsCount} approved · ${preview.expectedSnapshotCount} snapshots)`
                            : preview.blockers[0] || 'Incomplete moderation requirements'}
                        </strong>
                      </div>
                    )}
                    {term.publishedAt && (
                      <span className="block text-[11px] font-mono text-[#5B6E88] mt-1">
                        Published timestamp: {new Date(term.publishedAt).toLocaleString()}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {!term.isCurrent && (
                      <button
                        type="button"
                        onClick={() => handleSetCurrentTerm(term.id, term.name)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white hover:bg-[#F0F6FC] border border-[#E5EDF7] rounded-md transition-colors cursor-pointer"
                      >
                        Set Active Term
                      </button>
                    )}
                    {term.resultsPublished ? (
                      <button
                        onClick={() => handleTogglePublication(term.id, true, term.name)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors cursor-pointer"
                      >
                        Retract / Unpublish Term
                      </button>
                    ) : (
                      <button
                        onClick={() => handleTogglePublication(term.id, false, term.name)}
                        className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer flex items-center gap-1.5"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Preview &amp; Publish Term</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Create Academic Year Modal */}
      {yearModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5EDF7]">
              <h3 className="text-sm font-bold text-[#243D70]">Register Academic Year</h3>
              <button
                type="button"
                onClick={() => setYearModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateYear} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#243D70] uppercase mb-1">Academic Year *</label>
                <input
                  type="text"
                  required
                  value={yearName}
                  onChange={e => setYearName(e.target.value)}
                  placeholder="e.g. 2026"
                  className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Start Date</label>
                  <input
                    type="date"
                    value={yearStart}
                    onChange={e => setYearStart(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">End Date</label>
                  <input
                    type="date"
                    value={yearEnd}
                    onChange={e => setYearEnd(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-[#26344A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={yearIsCurrent}
                  onChange={e => setYearIsCurrent(e.target.checked)}
                />
                <span>Set as current active academic year</span>
              </label>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E5EDF7]">
                <button
                  type="button"
                  onClick={() => setYearModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingYear}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded cursor-pointer disabled:opacity-60"
                >
                  {isSavingYear ? 'Saving...' : 'Save Academic Year'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Academic Term Modal */}
      {termModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5EDF7]">
              <h3 className="text-sm font-bold text-[#243D70]">Create Academic Term</h3>
              <button
                type="button"
                onClick={() => setTermModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTerm} className="space-y-3 text-xs">
              {years.length === 0 && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-amber-900 text-[11px]">
                  Create an academic year first before adding a term.
                </div>
              )}

              <div>
                <label className="block font-bold text-[#243D70] uppercase mb-1">Academic Year *</label>
                <select
                  value={termYearId}
                  onChange={e => setTermYearId(e.target.value)}
                  disabled={years.length === 0}
                  className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A] disabled:bg-gray-100"
                >
                  {years.length === 0 ? (
                    <option value="">No academic years configured</option>
                  ) : (
                    years.map(y => (
                      <option key={y.id} value={y.id}>
                        {y.name} {y.isCurrent ? '(Current)' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Term Name *</label>
                  <input
                    type="text"
                    required
                    value={termName}
                    onChange={e => setTermName(e.target.value)}
                    placeholder="e.g. Term 1"
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Total Term Days *</label>
                  <input
                    type="number"
                    min={1}
                    max={150}
                    required
                    value={termDays}
                    onChange={e => setTermDays(parseInt(e.target.value, 10) || 60)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Start Date</label>
                  <input
                    type="date"
                    value={termStart}
                    onChange={e => setTermStart(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">End Date</label>
                  <input
                    type="date"
                    value={termEnd}
                    onChange={e => setTermEnd(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-[#26344A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={termIsCurrent}
                  onChange={e => setTermIsCurrent(e.target.checked)}
                />
                <span>Set as current active school term</span>
              </label>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E5EDF7]">
                <button
                  type="button"
                  onClick={() => setTermModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={years.length === 0 || isSavingTerm}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded cursor-pointer disabled:opacity-50"
                >
                  {isSavingTerm ? 'Creating...' : 'Create Term'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation & Pre-Publication Preview Dialog */}
      {confirmModal.open && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-lg w-full p-6 space-y-4 my-8">
            <div className="flex items-start gap-3">
              <div className={`p-2 rounded-md ${confirmModal.type === 'publish' ? 'bg-[#F0F6FC] text-[#243D70]' : 'bg-red-50 text-red-700'}`}>
                {confirmModal.type === 'publish' ? <Globe className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#243D70]">
                  {confirmModal.type === 'publish'
                    ? `Publish ${confirmModal.termName} Results?`
                    : `Retract ${confirmModal.termName} from Portal?`}
                </h4>
                <p className="text-xs text-[#5B6E88] mt-1 leading-relaxed">
                  {confirmModal.type === 'publish'
                    ? 'Publishing freezes approved marks into immutable official report card snapshots for parents and learners.'
                    : 'Retracting restricts parent and learner access immediately while leaving internal moderation records intact.'}
                </p>
              </div>
            </div>

            {confirmModal.type === 'publish' && previewData && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md text-center">
                  <div>
                    <span className="text-[10px] text-[#5B6E88] uppercase block">Approved</span>
                    <span className="font-mono font-bold text-[#243D70]">
                      {previewData.approvedClassSubjectsCount}/{previewData.configuredClassSubjectsCount}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#5B6E88] uppercase block">Missing Marks</span>
                    <span className="font-mono font-bold text-[#243D70]">{previewData.incompleteMarksCount}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#5B6E88] uppercase block">Corrections</span>
                    <span className="font-mono font-bold text-[#243D70]">{previewData.pendingCorrectionsCount}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#5B6E88] uppercase block">Snapshots</span>
                    <span className="font-mono font-bold text-[#243D70]">{previewData.expectedSnapshotCount}</span>
                  </div>
                </div>

                {previewData.blockers.length > 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-amber-950 space-y-1">
                    <span className="font-bold block">Publication Blockers Detected:</span>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {previewData.blockers.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-950 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>All curriculum gates, approvals, and marks checks passed. Ready to release.</span>
                  </div>
                )}
              </div>
            )}

            <div className="text-xs">
              <label className="block font-bold text-[#243D70] uppercase mb-1">
                {confirmModal.type === 'publish'
                  ? 'Audit / Amendment Note (Optional)'
                  : 'Retraction Reason (Optional)'}
              </label>
              <input
                type="text"
                value={amendmentReason}
                onChange={e => setAmendmentReason(e.target.value)}
                placeholder={
                  confirmModal.type === 'publish'
                    ? 'e.g. Initial term release or post-correction republication'
                    : 'State reason for retracting published term...'
                }
                className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setConfirmModal({ ...confirmModal, open: false })}
                className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={executeAction}
                disabled={
                  isPublishing ||
                  (confirmModal.type === 'publish' && Boolean(previewData && !previewData.readyToPublish))
                }
                className={`px-4 py-1.5 text-xs font-bold text-white rounded-md transition-colors cursor-pointer disabled:opacity-50 ${
                  confirmModal.type === 'publish' ? 'bg-[#243D70] hover:bg-[#1B2F57]' : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {isPublishing
                  ? 'Processing...'
                  : confirmModal.type === 'publish'
                  ? 'Confirm & Publish Worldwide'
                  : 'Confirm Retraction'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

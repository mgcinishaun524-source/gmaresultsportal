import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { ClassResultSubmission, SubjectResult } from '../../types';
import {
  CheckSquare,
  CheckCircle2,
  XCircle,
  Eye,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Send,
  MessageSquare
} from 'lucide-react';

export const ApprovalsQueuePage: React.FC = () => {
  const { session, showToast, refreshPortal } = usePortal();
  const submissions = portalService.getSubmissions();
  const assessmentConfig = portalService.getAssessmentConfig();
  const pending = submissions.filter(s => s.status === 'submitted');

  const [inspectingSubm, setInspectingSubm] = useState<ClassResultSubmission | null>(null);
  const [inspectionResults, setInspectionResults] = useState<SubjectResult[]>([]);
  const [endorsementComment, setEndorsementComment] = useState('');
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const handleOpenInspection = (subm: ClassResultSubmission) => {
    setInspectingSubm(subm);
    const results = portalService.getResults(subm.classId, subm.subjectId, subm.termId);
    setInspectionResults(results);
    setEndorsementComment(
      `Verified and approved by ${session?.name || 'Headteacher'}.`
    );
  };

  const handleApprove = async () => {
    if (!inspectingSubm) return;
    setIsProcessing(true);
    try {
      const res = await portalService.approveSubmissionAsync(inspectingSubm.id, endorsementComment);
      if (!res.success) {
        showToast(res.error || 'Approval blocked: confirm you are signed in as Headteacher and all learner marks are complete.', 'error');
        return;
      }
      refreshPortal();
      showToast(`Results for ${inspectingSubm.className} — ${inspectingSubm.subjectName} officially approved and queued for publication.`, 'success');
      setInspectingSubm(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!inspectingSubm) return;
    if (!rejectReason.trim()) {
      showToast('A clear rejection reason must be provided for the teacher to rectify.', 'error');
      return;
    }
    setIsProcessing(true);
    try {
      const res = await portalService.rejectSubmissionAsync(inspectingSubm.id, rejectReason.trim());
      if (!res.success) {
        showToast(res.error || 'Unable to return submission. Confirm Headteacher privileges and submission state.', 'error');
        return;
      }
      refreshPortal();
      showToast(`Results returned to ${inspectingSubm.teacherName} for revision.`, 'info');
      setRejectModalOpen(false);
      setInspectingSubm(null);
      setRejectReason('');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Pending Result Approvals Queue</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Inspect marks and provide executive endorsement prior to Administrator publication
          </p>
        </div>

        <div className="text-xs font-semibold text-[#5B6E88]">
          <span>Queue Count: <strong className="text-[#243D70]">{pending.length} Batches Waiting</strong></span>
        </div>
      </div>

      {/* Pending List */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        {pending.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#5B6E88] space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <h3 className="text-sm font-bold text-[#243D70]">No Batches Currently Awaiting Review</h3>
            <p className="max-w-md mx-auto">
              All submitted teacher assessments have been processed or are currently in draft.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-4">Teacher</th>
                  <th className="py-2.5 px-3 text-center">Learners</th>
                  <th className="py-2.5 px-4">Submitted At</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {pending.map(subm => (
                  <tr key={subm.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-bold text-[#243D70]">{subm.className}</td>
                    <td className="py-3 px-4 font-semibold text-[#26344A]">{subm.subjectName}</td>
                    <td className="py-3 px-4 text-[#26344A]">{subm.teacherName}</td>
                    <td className="py-3 px-3 text-center font-mono font-semibold">{subm.completedLearners}/{subm.totalLearners}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#5B6E88]">
                      {subm.submittedAt ? new Date(subm.submittedAt).toLocaleDateString() : 'Recent'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleOpenInspection(subm)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
                      >
                        Inspect & Approve
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Inspection & Endorsement Modal */}
      {inspectingSubm && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-4xl w-full p-6 space-y-5 my-8">
            <div className="flex items-start justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#79B9ED] block">
                  Headteacher Moderation Docket
                </span>
                <h3 className="text-lg font-bold text-[#243D70]">
                  {inspectingSubm.className} — {inspectingSubm.subjectName}
                </h3>
                <p className="text-xs text-[#5B6E88] mt-0.5">
                  Submitted by {inspectingSubm.teacherName} on {inspectingSubm.submittedAt ? new Date(inspectingSubm.submittedAt).toLocaleDateString() : 'Recent'}
                </p>
              </div>

              <button
                onClick={() => setInspectingSubm(null)}
                className="text-[#5B6E88] hover:text-[#26344A] text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Results Table for Inspection */}
            <div className="border border-[#E5EDF7] rounded-lg overflow-x-auto max-h-80">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#243D70] text-white text-[11px] font-semibold sticky top-0">
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">Learner</th>
                    <th className="py-2 px-3 text-center">CA Mark ({assessmentConfig.caWeight}%)</th>
                    <th className="py-2 px-3 text-center">Exam Mark ({assessmentConfig.examWeight}%)</th>
                    <th className="py-2 px-3 text-center">Final Mark</th>
                    <th className="py-2 px-3 text-center">Grade</th>
                    <th className="py-2 px-3">Teacher Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectionResults.map((r, i) => (
                    <tr key={r.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE]">
                      <td className="py-2 px-3 font-mono text-[#5B6E88]">{i + 1}</td>
                      <td className="py-2 px-3 font-semibold text-[#243D70]">{r.learnerName}</td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        {r.caMark !== null ? `${r.caMark}%` : '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        {r.examMark !== null ? `${r.examMark}%` : '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-[#243D70]">
                        {r.finalMark !== null ? `${r.finalMark}%` : '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-bold">{r.grade || '—'}</td>
                      <td className="py-2 px-3 text-[11px] text-[#26344A] max-w-xs truncate">{r.subjectTeacherRemarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Headteacher Endorsement Comment Input */}
            <div>
              <label className="block text-xs font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Headteacher Official Moderation Note:
              </label>
              <input
                type="text"
                value={endorsementComment}
                onChange={e => setEndorsementComment(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-[#E5EDF7]">
              <button
                onClick={() => setRejectModalOpen(true)}
                className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors cursor-pointer"
              >
                Return for Revision / Rectification
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  onClick={() => setInspectingSubm(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#26344A] rounded-md cursor-pointer"
                >
                  Close Inspection
                </button>
                <button
                  onClick={handleApprove}
                  disabled={isProcessing}
                  className="px-5 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
                >
                  {isProcessing ? 'Endorsing...' : 'Approve & Endorse Batch'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject / Return Confirmation Dialog */}
      {rejectModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 z-60 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-red-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-red-50 rounded-md text-red-700">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-red-950">Return Results Batch to Teacher?</h4>
                <p className="text-xs text-[#5B6E88] mt-1">
                  Specify what requires correction (e.g. mark distribution anomaly, missing qualitative remarks, discrepancy in practical grading).
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243D70] uppercase mb-1">
                Mandatory Feedback for Teacher:
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                placeholder="Detail the exact corrections requested..."
                className="w-full p-2.5 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-red-400 text-[#26344A]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setRejectModalOpen(false)}
                className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleReject}
                disabled={isProcessing}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors cursor-pointer"
              >
                Confirm Return
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

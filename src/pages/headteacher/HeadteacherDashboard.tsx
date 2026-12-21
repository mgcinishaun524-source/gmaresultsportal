import React from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import {
  ShieldCheck,
  CheckSquare,
  BarChart3,
  FileCheck2,
  Clock,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  GraduationCap
} from 'lucide-react';

export const HeadteacherDashboard: React.FC = () => {
  const { session } = usePortal();
  const navigate = useNavigate();

  const submissions = portalService.getSubmissions();
  const pendingApprovals = submissions.filter(s => s.status === 'submitted');
  const corrections = portalService.getCorrectionRequests();
  const pendingCorrections = corrections.filter(c => c.status === 'pending');
  const learners = portalService.getLearners();
  const classes = portalService.getClasses();
  const assessedResults = portalService.getAllResults().filter(r => r.finalMark !== null);
  const schoolAverage =
    assessedResults.length > 0
      ? Math.round(
          (assessedResults.reduce((acc, r) => acc + (r.finalMark || 0), 0) /
            assessedResults.length) *
            10
        ) / 10
      : null;

  return (
    <div className="space-y-6">
      {/* Executive Welcome Banner */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#243D70]">
                Headteacher Executive Workspace
              </h1>
              <span className="text-xs font-mono text-[#5B6E88] bg-[#F9FBFE] px-2 py-0.5 border border-[#E5EDF7] rounded">
                Academic Leadership
              </span>
            </div>
            <p className="text-xs text-[#5B6E88] mt-1">
              {session?.name || 'Headteacher'} · Terminal Moderation, Quality Assurance & Formal Endorsement Portal
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/headteacher/approvals')}
              className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
            >
              <CheckSquare className="w-4 h-4" />
              <span>Review Pending Batches ({pendingApprovals.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">Pending Approvals</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold text-[#243D70]">{pendingApprovals.length}</span>
            <span className="text-xs text-[#5B6E88]">class submissions</span>
          </div>
          <span className="text-[11px] text-amber-800 font-medium block mt-0.5">
            Requires moderation sign-off
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">Correction Authorisations</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold text-[#243D70]">{pendingCorrections.length}</span>
            <span className="text-xs text-[#5B6E88]">requests</span>
          </div>
          <span className="text-[11px] text-[#243D70] font-medium block mt-0.5">
            Audit-protected mark amendments
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">Enrolled Learners</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold font-mono text-[#243D70]">{learners.length}</span>
            <span className="text-xs text-[#5B6E88]">active</span>
          </div>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            Across {classes.length} forms and sections
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">School Average Score</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold font-mono text-[#243D70]">
              {schoolAverage !== null ? `${schoolAverage}%` : '—'}
            </span>
          </div>
          <span className="text-[11px] text-[#5B6E88] font-medium block mt-0.5">
            {assessedResults.length > 0
              ? `Computed from ${assessedResults.length} assessed result(s)`
              : 'No assessed results recorded yet'}
          </span>
        </div>
      </div>

      {/* Pending Approvals Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm">
        <div className="p-4 border-b border-[#E5EDF7] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#243D70]">
              Pending Result Moderation Queue
            </h3>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Teacher batches submitted for Headteacher review and endorsement prior to publication.
            </p>
          </div>

          <button
            onClick={() => navigate('/headteacher/approvals')}
            className="text-xs font-semibold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Open Queue</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {pendingApprovals.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B6E88]">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
            <p className="font-semibold text-[#243D70]">All Result Batches Moderated</p>
            <p className="text-[11px]">No submitted marks are currently waiting for your review.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5EDF7]">
            {pendingApprovals.map(subm => (
              <div key={subm.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F9FBFE] transition-colors">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#243D70]">{subm.className} — {subm.subjectName}</span>
                    <span className="text-[10px] bg-amber-50 text-amber-900 border border-amber-300 font-semibold px-2 py-0.5 rounded">
                      Submitted
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[#5B6E88] mt-1">
                    <span>Teacher: {subm.teacherName}</span>
                    <span>·</span>
                    <span>{subm.completedLearners} Learners</span>
                    <span>·</span>
                    <span>Submitted: {subm.submittedAt ? new Date(subm.submittedAt).toLocaleDateString() : 'Recent'}</span>
                  </div>
                </div>

                <button
                  onClick={() => navigate('/headteacher/approvals')}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto"
                >
                  Inspect & Endorse
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pending Correction Authorisations */}
      {pendingCorrections.length > 0 && (
        <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#243D70]">
                Pending Mark Amendment Requests ({pendingCorrections.length})
              </h3>
              <p className="text-xs text-[#5B6E88] mt-0.5">
                Staff have requested authorization to correct submitted or published marks.
              </p>
            </div>
            <button
              onClick={() => navigate('/headteacher/corrections')}
              className="text-xs font-semibold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View All</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="divide-y divide-[#E5EDF7]">
            {pendingCorrections.map(c => (
              <div key={c.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                <div>
                  <span className="font-bold text-[#243D70]">{c.learnerName} ({c.studentId})</span>
                  <span className="text-[#5B6E88] ml-2">in {c.subjectName}</span>
                  <p className="italic text-[#5B6E88] text-[11px] mt-0.5">"{c.reason}"</p>
                </div>
                <button
                  onClick={() => navigate('/headteacher/corrections')}
                  className="px-3 py-1 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded border border-[#E5EDF7] transition-colors cursor-pointer shrink-0"
                >
                  Review Request
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

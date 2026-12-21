import React from 'react';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { Send, CheckCircle2, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export const SubmissionsPage: React.FC = () => {
  const navigate = useNavigate();
  const submissions = portalService.getSubmissions();

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Result Submissions & Moderation Status</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Track the formal approval workflow for batches submitted to the Headteacher
        </p>
      </div>

      {submissions.length === 0 ? (
        <EmptyState
          icon={Send}
          title="No Submissions Recorded"
          description="Completed subject mark sheets submitted for Headteacher review will appear here."
          actionLabel="Open Marks Entry"
          onAction={() => navigate('/teacher/marks')}
        />
      ) : (
        <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-3 text-center">Learners</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Submitted At</th>
                  <th className="py-2.5 px-4">Moderation Details</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map(subm => (
                  <tr key={subm.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-bold text-[#243D70]">{subm.className}</td>
                    <td className="py-3 px-4 font-semibold text-[#26344A]">{subm.subjectName}</td>
                    <td className="py-3 px-3 text-center font-mono">
                      {subm.completedLearners}/{subm.totalLearners}
                    </td>
                    <td className="py-3 px-4">
                      {subm.status === 'published' ? (
                        <span className="text-emerald-800 font-bold text-xs flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Published to Parents
                        </span>
                      ) : subm.status === 'approved' ? (
                        <span className="text-[#243D70] font-bold text-xs flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#79B9ED]" /> Approved by Headteacher
                        </span>
                      ) : subm.status === 'submitted' ? (
                        <span className="text-amber-800 font-bold text-xs flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-600" /> Under Headteacher Review
                        </span>
                      ) : (
                        <span className="text-slate-700 font-semibold text-xs">Draft in Progress</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#5B6E88]">
                      {subm.submittedAt ? new Date(subm.submittedAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#5B6E88]">
                      {subm.approvedBy ? (
                        <span>Endorsed by {subm.approvedBy}</span>
                      ) : subm.rejectionReason ? (
                        <span className="text-red-700 font-medium">Returned: {subm.rejectionReason}</span>
                      ) : (
                        <span>Awaiting moderation queue</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => navigate('/teacher/marks')}
                        className="px-2.5 py-1 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded transition-colors cursor-pointer"
                      >
                        Inspect Sheet
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

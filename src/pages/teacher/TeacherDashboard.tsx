import React from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import {
  Table,
  CloudLightning,
  Clock,
  ArrowRight,
  Calendar,
  History,
  Users,
  BookOpen,
} from 'lucide-react';

export const TeacherDashboard: React.FC = () => {
  const { session, isOffline, pendingSyncCount, triggerSync } = usePortal();
  const navigate = useNavigate();

  const currentTeacher = session?.id ? portalService.getStaffById(session.id) : undefined;
  const assignedClasses = currentTeacher?.assignedClasses || [];
  const allClasses = portalService.getClasses();
  const allSubjects = portalService.getSubjects();
  const allLearners = portalService.getLearners();
  const years = portalService.getAcademicYears();
  const terms = portalService.getAcademicTerms();
  const currentYear = years.find(y => y.isCurrent) || years[0];
  const currentTerm = terms.find(t => t.isCurrent) || terms[0];

  const submissions = portalService.getSubmissions();
  const corrections = portalService
    .getCorrectionRequests()
    .filter(c => (session?.name ? c.requestedBy === session.name : false));

  const auditLogs = portalService
    .getAuditLogs()
    .filter(
      l =>
        (session?.id && l.userId === session.id) ||
        l.userRole === 'teacher' ||
        (currentTeacher && l.userName === currentTeacher.fullName)
    )
    .slice(0, 4);

  // Compute incomplete marks count across assigned class/subject pairs for the current term
  let totalIncomplete = 0;
  const batchProgress: {
    classId: string;
    className: string;
    subjectId: string;
    subjectName: string;
    subjectCode: string;
    totalLearners: number;
    completedLearners: number;
    status: string;
  }[] = [];

  if (currentTerm) {
    for (const ac of assignedClasses) {
      const classLearners = allLearners.filter(l => l.classId === ac.classId);
      for (const subjectId of ac.subjectIds) {
        const subj = allSubjects.find(s => s.id === subjectId);
        const results = portalService.getResults(ac.classId, subjectId, currentTerm.id);
        const completed = classLearners.filter(lrn => {
          const r = results.find(res => res.learnerId === lrn.id);
          return r && r.caMark !== null && r.examMark !== null;
        }).length;
        const incomplete = Math.max(0, classLearners.length - completed);
        totalIncomplete += incomplete;

        const subm = submissions.find(
          s => s.classId === ac.classId && s.subjectId === subjectId && s.termId === currentTerm.id
        );

        batchProgress.push({
          classId: ac.classId,
          className: ac.className,
          subjectId,
          subjectName: subj?.name || subjectId,
          subjectCode: subj?.code || 'SUB',
          totalLearners: classLearners.length,
          completedLearners: completed,
          status: subm?.status || 'draft',
        });
      }
    }
  }

  const formClasses = assignedClasses.filter(ac => ac.isClassTeacher).map(ac => ac.className);

  return (
    <div className="space-y-6">
      {/* 1. Academic Year & Term Context Strip */}
      <div className="bg-[#243D70] text-white rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-white/10 rounded-lg shrink-0">
            <Calendar className="w-5 h-5 text-[#79B9ED]" />
          </div>
          <div>
            <span className="text-[11px] font-semibold text-[#79B9ED] uppercase tracking-wider block">
              Current Academic Session
            </span>
            <h2 className="text-base sm:text-lg font-bold tracking-tight">
              {currentYear || currentTerm
                ? `${currentYear ? `Academic Year ${currentYear.name}` : 'Academic Session'}${
                    currentTerm ? ` · ${currentTerm.name}` : ''
                  }`
                : 'No Active Academic Term Configured'}
            </h2>
            <p className="text-xs text-white/80 mt-0.5">
              {currentTerm?.startDate && currentTerm?.endDate
                ? `Session Duration: ${currentTerm.startDate} – ${currentTerm.endDate}`
                : 'Academic year and term dates can be configured by an Administrator.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-center">
          <div className="text-left sm:text-right">
            <span className="text-[10px] uppercase font-bold text-[#79B9ED] block">Term End Date</span>
            <span className="font-mono font-bold text-sm text-white">
              {currentTerm?.endDate || 'Not scheduled'}
            </span>
          </div>
          <div className="h-8 w-px bg-white/20 hidden sm:block" />
          <button
            onClick={() => navigate('/teacher/marks')}
            className="px-3.5 py-2 text-xs font-bold text-[#243D70] bg-white hover:bg-[#F0F6FC] rounded-lg transition-colors cursor-pointer shadow-xs shrink-0"
          >
            Open Marks Grid
          </button>
        </div>
      </div>

      {/* 2. Welcome & Teacher Summary Banner */}
      <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#243D70]">
                Teacher Workspace{currentTeacher ? ` — ${currentTeacher.fullName}` : ''}
              </h1>
              {currentTeacher?.staffId && (
                <span className="text-xs font-mono text-[#5B6E88] bg-[#F9FBFE] px-2 py-0.5 border border-[#E5EDF7] rounded">
                  {currentTeacher.staffId}
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B6E88] mt-1">
              {formClasses.length > 0
                ? `Class Teacher: ${formClasses.join(', ')}`
                : currentTeacher
                ? 'Faculty Marks Entry & Continuous Assessment'
                : 'No staff profile assigned to this session yet.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => navigate('/teacher/marks')}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer shadow-xs min-h-[40px]"
            >
              <Table className="w-4 h-4" />
              <span>Bulk Marks Entry</span>
            </button>
            <button
              onClick={() => navigate('/teacher/classes')}
              className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer min-h-[40px]"
            >
              <Users className="w-4 h-4 text-[#79B9ED]" />
              <span>Class Rosters</span>
            </button>
            <button
              onClick={() => navigate('/teacher/offline')}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#243D70] bg-[#F9FBFE] border border-[#E5EDF7] rounded-md transition-colors cursor-pointer min-h-[40px]"
            >
              <CloudLightning className="w-4 h-4 text-amber-600" />
              <span>Offline Manager</span>
            </button>
          </div>
        </div>
      </div>

      {/* Offline Status Alert */}
      {(isOffline || pendingSyncCount > 0) && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-2.5">
            <CloudLightning className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <span className="font-bold">
                {isOffline ? 'Offline Mode Active' : 'Unsynchronized Changes Pending'}
              </span>
              <p className="text-[11px] text-amber-900 mt-0.5">
                {pendingSyncCount} mark entries are currently stored in browser IndexedDB.
                {isOffline
                  ? ' They will synchronize once connectivity is restored.'
                  : ' Click Sync Records Now to push pending items.'}
              </p>
            </div>
          </div>

          {!isOffline && pendingSyncCount > 0 && (
            <button
              onClick={triggerSync}
              className="px-3 py-1.5 bg-[#243D70] text-white font-semibold rounded-md hover:bg-[#1B2F57] transition-colors cursor-pointer shrink-0"
            >
              Sync Records Now
            </button>
          )}
        </div>
      )}

      {/* 3. Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5EDF7] rounded-xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88] block">Assigned Classes</span>
          <span className="text-2xl font-extrabold text-[#243D70] mt-1 block">
            {assignedClasses.length}
          </span>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            {assignedClasses.length > 0
              ? assignedClasses.map(ac => ac.className).join(', ')
              : 'No classes assigned'}
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88] block">Incomplete Marks</span>
          <span className="text-2xl font-extrabold text-amber-800 mt-1 block">
            {totalIncomplete}
          </span>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            {currentTerm ? `Across ${currentTerm.name} subjects` : 'No active term'}
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88] block">Pending Approvals</span>
          <span className="text-2xl font-extrabold text-[#243D70] mt-1 block">
            {submissions.filter(s => s.status === 'submitted').length}
          </span>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            With Headteacher for review
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6E88] block">Active Corrections</span>
          <span className="text-2xl font-extrabold text-[#243D70] mt-1 block">
            {corrections.filter(c => c.status === 'pending').length}
          </span>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            Amended marks awaiting sign-off
          </span>
        </div>
      </div>

      {/* 4. Submission Progress Section */}
      <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5EDF7]">
          <div>
            <h3 className="text-sm font-bold text-[#243D70]">
              Mark Submission Progress Tracker
            </h3>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Assessment batches must reach 100% completion before submission to the Headteacher moderation queue.
            </p>
          </div>

          <button
            onClick={() => navigate('/teacher/submissions')}
            className="text-xs font-bold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>View Submissions History</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {batchProgress.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No Mark Batches Assigned"
            description="Once an Administrator assigns classes, subjects, and an active academic term, submission progress will be tracked here."
          />
        ) : (
          <div className="space-y-4">
            {batchProgress.map(batch => {
              const pct =
                batch.totalLearners > 0
                  ? Math.round((batch.completedLearners / batch.totalLearners) * 100)
                  : 0;
              return (
                <div
                  key={`${batch.classId}-${batch.subjectId}`}
                  className="p-4 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-sm text-[#243D70]">
                        {batch.className} — {batch.subjectName}
                      </span>
                      <span className="text-xs text-[#5B6E88] ml-2 font-mono">({batch.subjectCode})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#243D70] bg-white px-2 py-0.5 rounded border border-[#E5EDF7] uppercase">
                        {batch.status}
                      </span>
                      {batch.status === 'draft' && (
                        <button
                          onClick={() =>
                            navigate('/teacher/marks', {
                              state: { classId: batch.classId, subjectId: batch.subjectId },
                            })
                          }
                          className="px-3 py-1 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded transition-colors cursor-pointer"
                        >
                          Enter Marks
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#5B6E88]">
                      <span>
                        Marks Entered:{' '}
                        <strong className="text-[#243D70]">
                          {batch.completedLearners} of {batch.totalLearners} learners ({pct}%)
                        </strong>
                      </span>
                    </div>
                    <div className="w-full bg-[#E5EDF7] h-2.5 rounded-full overflow-hidden">
                      <div style={{ width: `${pct}%` }} className="bg-[#79B9ED] h-full" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 5. Academic Term Schedule & Recent Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 pb-2.5 border-b border-[#E5EDF7]">
            <Clock className="w-4 h-4 text-[#79B9ED]" />
            <h3 className="text-sm font-bold text-[#243D70]">Configured Academic Terms</h3>
          </div>

          {terms.length === 0 ? (
            <p className="text-xs text-[#5B6E88] py-4 text-center">
              No academic term schedule configured yet.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              {terms.map(t => (
                <div
                  key={t.id}
                  className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg flex items-start justify-between gap-3"
                >
                  <div>
                    <span className="font-bold text-[#243D70] block">{t.name}</span>
                    <p className="text-[11px] text-[#5B6E88] mt-0.5">
                      {t.resultsPublished ? 'Results Published' : t.isCurrent ? 'Active Term' : 'Configured Term'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono font-bold text-[#243D70] bg-white px-2 py-0.5 rounded border border-[#E5EDF7] block text-[11px]">
                      {t.startDate && t.endDate ? `${t.startDate} – ${t.endDate}` : 'Dates unset'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-xl p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 pb-2.5 border-b border-[#E5EDF7]">
            <History className="w-4 h-4 text-[#79B9ED]" />
            <h3 className="text-sm font-bold text-[#243D70]">Recent Workspace Activity</h3>
          </div>

          <div className="space-y-2 text-xs">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[#5B6E88] py-4 text-center">No recent activity recorded.</p>
            ) : (
              auditLogs.map(log => (
                <div key={log.id} className="p-2.5 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#243D70] text-[11px]">
                      {log.action.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[10px] font-mono text-[#5B6E88]">
                      {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#26344A] leading-relaxed">{log.details}</p>
                </div>
              ))
            )}
          </div>

          <div className="pt-2 border-t border-[#E5EDF7] flex justify-end">
            <button
              onClick={() => navigate('/teacher/offline')}
              className="text-xs font-semibold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View Sync Queue Status</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 6. Assigned Classes Quick Jump */}
      <div className="bg-white border border-[#E5EDF7] rounded-xl shadow-xs">
        <div className="p-4 border-b border-[#E5EDF7] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#243D70]">
              Assigned Subject Classes — Mark Entry Portals
            </h3>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Select any class subject to open spreadsheet mark entry with automatic final mark calculation.
            </p>
          </div>

          <button
            onClick={() => navigate('/teacher/classes')}
            className="text-xs font-bold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>View All Roster Lists</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {assignedClasses.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#5B6E88]">
            No classes are currently assigned to this teacher profile.
          </div>
        ) : (
          <div className="divide-y divide-[#E5EDF7]">
            {assignedClasses.map((ac, idx) => {
              const cls = allClasses.find(c => c.id === ac.classId);
              const enrolledCount = allLearners.filter(l => l.classId === ac.classId).length;
              const subjectNames = ac.subjectIds
                .map(id => allSubjects.find(s => s.id === id)?.name || id)
                .join(', ');

              return (
                <div
                  key={idx}
                  className="p-4 hover:bg-[#F9FBFE] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#243D70]">{cls?.name || ac.className}</span>
                      {ac.isClassTeacher && (
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-[#F0F6FC] text-[#243D70] px-2 py-0.5 rounded border border-[#79B9ED]/40">
                          Class Teacher
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-[#5B6E88] mt-1">
                      <span>Subjects: {subjectNames || 'None assigned'}</span>
                      <span>·</span>
                      <span>{enrolledCount} Enrolled Learner(s)</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        navigate('/teacher/marks', { state: { classId: ac.classId } })
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
                    >
                      Enter Marks Spreadsheet
                    </button>
                    {ac.isClassTeacher && (
                      <>
                        <button
                          onClick={() => navigate('/teacher/attendance')}
                          className="px-3 py-1.5 text-xs font-semibold text-[#243D70] hover:bg-[#F0F6FC] bg-[#F9FBFE] border border-[#E5EDF7] rounded-md transition-colors cursor-pointer"
                        >
                          Record Attendance
                        </button>
                        <button
                          onClick={() => navigate('/teacher/comments')}
                          className="px-3 py-1.5 text-xs font-semibold text-[#5B6E88] hover:text-[#243D70] bg-[#F9FBFE] border border-[#E5EDF7] rounded-md transition-colors cursor-pointer"
                        >
                          Enter Term Comments
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import {
  Globe,
  GraduationCap,
  Users,
  Award,
  Layers,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Lock,
  History
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { APPROVED_ASSESSMENT_CONFIG, getAssessmentPolicyError } from '../../utils/academicCalculations';

export const AdminDashboard: React.FC = () => {
  const { session } = usePortal();
  const navigate = useNavigate();

  const learners = portalService.getLearners();
  const staff = portalService.getStaff();
  const classes = portalService.getClasses();
  const terms = portalService.getAcademicTerms();
  const assessmentConfig = portalService.getAssessmentConfig();
  const auditLogs = portalService.getAuditLogs().slice(0, 5);
  const assessmentPolicyError = getAssessmentPolicyError(assessmentConfig);

  const publishedTerm = terms.find(t => t.resultsPublished);
  const draftTerm = terms.find(t => !t.resultsPublished);

  return (
    <div className="space-y-6">
      {/* Admin Executive Header */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#243D70]">
                Academic Central Administration Console
              </h1>
              <span className="text-xs font-mono text-[#5B6E88] bg-[#F9FBFE] px-2 py-0.5 border border-[#E5EDF7] rounded">
                Registry Controller
              </span>
            </div>
            <p className="text-xs text-[#5B6E88] mt-1">
              {session?.name || 'Administrator'} · Institutional Configuration, Access Credentials & Results Publication Control
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/admin/publication')}
              className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              <span>Manage Results Publication</span>
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">Registered Learners</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold font-mono text-[#243D70]">{learners.length}</span>
            <span className="text-xs text-[#5B6E88]">students</span>
          </div>
          <span className="text-[11px] text-[#243D70] font-medium block mt-0.5">
            Active unique Student IDs
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">Staff Faculty</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold font-mono text-[#243D70]">{staff.length}</span>
            <span className="text-xs text-[#5B6E88]">educators</span>
          </div>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            Teachers & Academic Heads
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">Publication State</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-xl font-bold text-emerald-800">
              {publishedTerm?.name || 'None'}
            </span>
          </div>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            Live on Parent & Learner Portal
          </span>
        </div>

        <div className="bg-white border border-[#E5EDF7] rounded-lg p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88] block">School Forms / Classes</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold font-mono text-[#243D70]">{classes.length}</span>
            <span className="text-xs text-[#5B6E88]">sections</span>
          </div>
          <span className="text-[11px] text-[#5B6E88] block mt-0.5">
            Configured forms and sections
          </span>
        </div>
      </div>

      {/* Primary Administration Shortcuts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          onClick={() => navigate('/admin/publication')}
          className="bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-lg p-5 cursor-pointer transition-all shadow-xs group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70] group-hover:bg-[#243D70] group-hover:text-white transition-colors">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#243D70]">Results Publication Hub</h3>
              <p className="text-xs text-[#5B6E88] mt-0.5">
                Control parent visibility, release approved results, and schedule publications.
              </p>
            </div>
          </div>
        </div>

        <div
          onClick={() => navigate('/admin/assessment-config')}
          className="bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-lg p-5 cursor-pointer transition-all shadow-xs group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70] group-hover:bg-[#243D70] group-hover:text-white transition-colors">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#243D70]">Assessment Weighting & Scales</h3>
              <p className="text-xs text-[#5B6E88] mt-0.5">
                Approved policy: Continuous Assessment ({APPROVED_ASSESSMENT_CONFIG.caWeight}%) and Examination ({APPROVED_ASSESSMENT_CONFIG.examWeight}%); grade boundaries are fixed.
                {assessmentPolicyError ? ' Stored configuration requires review.' : ''}
              </p>
            </div>
          </div>
        </div>

        <div
          onClick={() => navigate('/admin/pins')}
          className="bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-lg p-5 cursor-pointer transition-all shadow-xs group"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70] group-hover:bg-[#243D70] group-hover:text-white transition-colors">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#243D70]">Student IDs & PIN Resets</h3>
              <p className="text-xs text-[#5B6E88] mt-0.5">
                Manage unique student IDs and issue secure parent 4-digit credential slips.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Central Audit Trail */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm">
        <div className="p-4 border-b border-[#E5EDF7] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#243D70]">
              Recent Academic Registry Audit Events
            </h3>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Complete auditable trail of submissions, approvals, publication toggles, and administrative edits.
            </p>
          </div>

          <button
            onClick={() => navigate('/admin/audit-logs')}
            className="text-xs font-semibold text-[#243D70] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Full Audit Trail</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="divide-y divide-[#E5EDF7]">
          {auditLogs.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={History}
                title="No Audit Events Recorded"
                description="Administrative actions, mark submissions, approvals, and publication events will appear here."
              />
            </div>
          ) : (
            auditLogs.map(log => (
              <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[#F9FBFE]">
                <div>
                  <span className="font-bold text-[#243D70] mr-2">{log.action.replace('_', ' ')}</span>
                  <span className="text-[#5B6E88]">by {log.userName} ({log.userRole})</span>
                  <p className="text-[#26344A] text-xs mt-0.5">{log.details}</p>
                </div>
                <span className="font-mono text-[11px] text-[#5B6E88] shrink-0">
                  {new Date(log.timestamp).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

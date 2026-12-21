import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { portalService } from '../../services/api/portalService';
import { APPROVED_ASSESSMENT_CONFIG, getAssessmentPolicyError } from '../../utils/academicCalculations';

export const AssessmentConfigPage: React.FC = () => {
  const currentConfig = portalService.getAssessmentConfig();
  const policyError = getAssessmentPolicyError(currentConfig);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Approved Assessment Policy</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Assessment settings are locked to the Headteacher-approved academic policy.
        </p>
      </div>

      {policyError ? (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Stored assessment configuration is not compliant.</p>
            <p className="mt-1 text-xs">{policyError}</p>
            <p className="mt-1 text-xs">No policy changes were made. Resolve the stored configuration through an authorized, reviewed database change.</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <p>Stored assessment configuration matches the approved policy.</p>
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 rounded-lg border border-[#E5EDF7] bg-white p-6 shadow-sm sm:grid-cols-2">
        <PolicyValue label="Continuous Assessment weight" value={`${APPROVED_ASSESSMENT_CONFIG.caWeight}%`} />
        <PolicyValue label="Examination weight" value={`${APPROVED_ASSESSMENT_CONFIG.examWeight}%`} />
        <PolicyValue label="Maximum CA mark" value={String(APPROVED_ASSESSMENT_CONFIG.maxCaMark)} />
        <PolicyValue label="Maximum examination mark" value={String(APPROVED_ASSESSMENT_CONFIG.maxExamMark)} />
        <PolicyValue label="Pass mark" value={`${APPROVED_ASSESSMENT_CONFIG.passMark}%`} />
      </section>
    </div>
  );
};

const PolicyValue: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-md border border-[#E5EDF7] bg-[#F9FBFE] p-4">
    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6E88]">{label}</p>
    <p className="mt-1 font-mono text-lg font-bold text-[#243D70]">{value}</p>
  </div>
);

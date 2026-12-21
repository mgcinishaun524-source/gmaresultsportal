import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { GradingScaleTier } from '../../types';
import { AlertCircle, Save } from 'lucide-react';
import { getGradingPolicyError } from '../../utils/academicCalculations';

export const GradingScalesPage: React.FC = () => {
  const { showToast, refreshPortal } = usePortal();
  const currentScale = portalService.getGradingScale();
  const [scale, setScale] = useState<GradingScaleTier[]>(currentScale);
  const [isSaving, setIsSaving] = useState(false);
  const policyError = getGradingPolicyError(currentScale);

  const updateGpaPoint = (idx: number, value: number) => {
    setScale(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], gpaPoint: value };
      return next;
    });
  };

  const updateDescriptor = (idx: number, value: string) => {
    setScale(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], descriptor: value };
      return next;
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await portalService.updateGradingScaleAsync(scale);
      if (!res.success) {
        showToast(res.error || 'Unable to save grading boundaries.', 'error');
        return;
      }
      refreshPortal();
      showToast('Grading descriptors updated. Approved grade boundaries remain fixed.', 'success');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Grading Scales & Level Descriptors</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Approved grade boundaries are fixed. Descriptors and points may be maintained separately.
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={isSaving}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Saving Boundaries...' : 'Save Grading Boundaries'}</span>
        </button>
      </div>

      {policyError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p>Stored grading scale is not compliant: {policyError} No grading configuration was changed.</p>
        </div>
      )}

      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                <th className="py-2.5 px-4 w-20 text-center">Grade</th>
                <th className="py-2.5 px-4 w-28 text-center">Min Mark (%)</th>
                <th className="py-2.5 px-4 w-28 text-center">Max Mark (%)</th>
                <th className="py-2.5 px-4 w-24 text-center">ZIMSEC Points</th>
                <th className="py-2.5 px-4">Official Performance Descriptor</th>
              </tr>
            </thead>
            <tbody>
              {scale.map((tier, idx) => (
                <tr key={tier.grade} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE]">
                  <td className="py-3 px-4 text-center font-bold text-sm text-[#243D70]">{tier.grade}</td>
                  <td className="py-2 px-3 text-center font-mono">{tier.minMark}</td>
                  <td className="py-2 px-3 text-center font-mono">{tier.maxMark}</td>
                  <td className="py-2 px-3 text-center">
                    <input
                      type="number"
                      value={tier.gpaPoint}
                      onChange={e => updateGpaPoint(idx, parseFloat(e.target.value))}
                      className="w-16 text-center p-1.5 font-mono text-xs border border-[#E5EDF7] rounded text-[#26344A]"
                    />
                  </td>
                  <td className="py-2 px-4">
                    <input
                      type="text"
                      value={tier.descriptor}
                      onChange={e => updateDescriptor(idx, e.target.value)}
                      className="w-full p-1.5 text-xs border border-[#E5EDF7] rounded text-[#26344A]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

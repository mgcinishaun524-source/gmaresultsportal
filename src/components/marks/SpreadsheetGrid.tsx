import React, { useState, useEffect, useRef } from 'react';
import { Learner, AssessmentConfig } from '../../types';
import {
  calculateGrade,
  calculateFinalMark,
  getAssessmentPolicyError,
  getGradingPolicyError,
} from '../../utils/academicCalculations';
import { portalService } from '../../services/api/portalService';
import { AlertCircle, Save, Send, Filter } from 'lucide-react';

export interface MarkRowState {
  learnerId: string;
  studentId: string;
  learnerName: string;
  caMark: number | null;
  examMark: number | null;
  finalMark: number | null;
  grade: string | null;
  remarks: string;
  isDirty?: boolean;
}

interface SpreadsheetGridProps {
  learners: Learner[];
  initialMarks: MarkRowState[];
  assessmentConfig: AssessmentConfig;
  className: string;
  subjectName: string;
  isReadOnly?: boolean;
  onSaveDraft: (rows: MarkRowState[]) => Promise<boolean>;
  onSubmitToHeadteacher: (rows: MarkRowState[]) => Promise<void>;
}

export const SpreadsheetGrid: React.FC<SpreadsheetGridProps> = ({
  learners,
  initialMarks,
  assessmentConfig,
  className,
  subjectName,
  isReadOnly = false,
  onSaveDraft,
  onSubmitToHeadteacher
}) => {
  const [rows, setRows] = useState<MarkRowState[]>([]);
  const [showIncompleteOnly, setShowIncompleteOnly] = useState(false);
  const [activeCell, setActiveCell] = useState<{ rowIdx: number; colKey: 'ca' | 'exam' | 'remarks' } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitConfirmationOpen, setSubmitConfirmationOpen] = useState(false);
  const [configurationError, setConfigurationError] = useState<string | null>(null);
  const hasUserEditedRows = useRef(false);

  // Initialize spreadsheet rows combining all learners with existing marks
  useEffect(() => {
    const gradingScale = portalService.getGradingScale();
    const policyError =
      getAssessmentPolicyError(assessmentConfig) || getGradingPolicyError(gradingScale);
    if (policyError) {
      setRows([]);
      setConfigurationError(policyError);
      return;
    }

    try {
      const combined = learners.map(l => {
        const existing = initialMarks.find(m => m.learnerId === l.id);
        const ca = existing?.caMark ?? null;
        const exam = existing?.examMark ?? null;
        const finalMark = calculateFinalMark(
          ca,
          exam,
          assessmentConfig.caWeight,
          assessmentConfig.examWeight,
          assessmentConfig.maxCaMark,
          assessmentConfig.maxExamMark
        );
        const gradeObj = calculateGrade(finalMark, gradingScale);

        return {
          learnerId: l.id,
          studentId: l.studentId,
          learnerName: `${l.firstName} ${l.lastName}`,
          caMark: ca,
          examMark: exam,
          finalMark,
          grade: gradeObj.grade,
          remarks: existing?.remarks || '',
          isDirty: false
        };
      });
      setRows(current =>
        hasUserEditedRows.current || current.some(row => row.isDirty) ? current : combined
      );
      setConfigurationError(null);
    } catch (error) {
      setRows([]);
      setConfigurationError(
        error instanceof Error ? error.message : 'Unable to calculate marks with the stored policy data.'
      );
    }
  }, [learners, initialMarks, assessmentConfig]);

  const updateCell = (index: number, col: 'ca' | 'exam' | 'remarks', value: string) => {
    if (isReadOnly || configurationError) return;
    hasUserEditedRows.current = true;
    setRows(prev => {
      const next = [...prev];
      const target = { ...next[index], isDirty: true };

      if (col === 'remarks') {
        target.remarks = value;
      } else {
        const numVal = value.trim() === '' ? null : Math.min(100, Math.max(0, parseFloat(value)));
        if (col === 'ca') {
          target.caMark = isNaN(numVal as number) ? null : numVal;
        } else if (col === 'exam') {
          target.examMark = isNaN(numVal as number) ? null : numVal;
        }

        target.finalMark = calculateFinalMark(
          target.caMark,
          target.examMark,
          assessmentConfig.caWeight,
          assessmentConfig.examWeight,
          assessmentConfig.maxCaMark,
          assessmentConfig.maxExamMark
        );
        target.grade = calculateGrade(target.finalMark, portalService.getGradingScale()).grade;
      }

      next[index] = target;
      return next;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent, rowIdx: number, colKey: 'ca' | 'exam' | 'remarks') => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rowIdx < visibleRows.length - 1) {
        setActiveCell({ rowIdx: rowIdx + 1, colKey });
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rowIdx > 0) {
        setActiveCell({ rowIdx: rowIdx - 1, colKey });
      }
    } else if (e.key === 'Tab' || e.key === 'Enter') {
      if (colKey === 'ca') {
        e.preventDefault();
        setActiveCell({ rowIdx, colKey: 'exam' });
      } else if (colKey === 'exam' && e.key === 'Enter') {
        e.preventDefault();
        if (rowIdx < visibleRows.length - 1) {
          setActiveCell({ rowIdx: rowIdx + 1, colKey: 'ca' });
        }
      }
    }
  };

  const incompleteCount = rows.filter(r => r.caMark === null || r.examMark === null).length;
  const completedCount = rows.length - incompleteCount;
  const dirtyCount = rows.filter(r => r.isDirty).length;

  const visibleRows = showIncompleteOnly
    ? rows.filter(r => r.caMark === null || r.examMark === null)
    : rows;

  const handleSaveDraft = async () => {
    if (configurationError) return;
    setIsSaving(true);
    try {
      const saved = await onSaveDraft(rows);
      if (saved) {
        setRows(prev => prev.map(r => ({ ...r, isDirty: false })));
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (configurationError) return;
    setIsSubmitting(true);
    try {
      await onSubmitToHeadteacher(rows);
      setSubmitConfirmationOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm flex flex-col">
      {configurationError && (
        <div role="alert" className="m-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p>Mark entry is blocked because the stored academic policy or marks are invalid: {configurationError}</p>
        </div>
      )}
      {/* Spreadsheet Action Toolbar */}
      <div className="p-4 border-b border-[#E5EDF7] flex flex-wrap items-center justify-between gap-3 bg-[#F9FBFE]">
        <div className="flex items-center gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#243D70]">
              {className} · {subjectName}
            </h3>
            <div className="flex items-center gap-2 text-xs text-[#5B6E88] mt-0.5">
              <span>CA Weight: {assessmentConfig.caWeight}%</span>
              <span>·</span>
              <span>Exam Weight: {assessmentConfig.examWeight}%</span>
              <span>·</span>
              <span className="tabular-nums font-mono">
                {completedCount} / {rows.length} Completed
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Incomplete Filter Toggle */}
          <button
            onClick={() => setShowIncompleteOnly(!showIncompleteOnly)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              showIncompleteOnly
                ? 'bg-amber-50 text-amber-900 border-amber-300'
                : 'bg-white text-[#26344A] border-[#E5EDF7] hover:border-[#79B9ED]'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>
              {showIncompleteOnly ? 'Showing Incomplete Only' : `Incomplete (${incompleteCount})`}
            </span>
          </button>

          {!isReadOnly && (
            <>
              {/* Save Draft Button */}
              <button
                onClick={handleSaveDraft}
                disabled={isSaving || Boolean(configurationError)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-[#79B9ED]" />
                <span>{isSaving ? 'Saving...' : dirtyCount > 0 ? `Save Draft (${dirtyCount})` : 'Save Draft'}</span>
              </button>

              {/* Submit to Headteacher Button */}
              <button
                onClick={() => setSubmitConfirmationOpen(true)}
                disabled={incompleteCount > 0 || Boolean(configurationError)}
                title={incompleteCount > 0 ? 'All marks must be completed prior to Headteacher submission' : 'Submit finalized marks for Headteacher approval'}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  incompleteCount > 0
                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                    : 'bg-[#243D70] text-white hover:bg-[#1B2F57] cursor-pointer'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit for Approval</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Spreadsheet Grid Container */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs font-sans">
          <thead>
            <tr className="bg-[#FFFFFF] border-b border-[#E5EDF7] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
              <th className="py-2.5 px-3 w-12 text-center border-r border-[#E5EDF7]">#</th>
              <th className="py-2.5 px-3 w-32 border-r border-[#E5EDF7]">Student ID</th>
              <th className="py-2.5 px-4 min-w-[180px] border-r border-[#E5EDF7]">Learner Name</th>
              <th className="py-2.5 px-3 w-28 text-center border-r border-[#E5EDF7] bg-[#F9FBFE]">
                CA ({assessmentConfig.caWeight}%)
              </th>
              <th className="py-2.5 px-3 w-28 text-center border-r border-[#E5EDF7] bg-[#F9FBFE]">
                Exam ({assessmentConfig.examWeight}%)
              </th>
              <th className="py-2.5 px-3 w-24 text-center border-r border-[#E5EDF7] bg-[#F0F6FC] text-[#243D70]">
                Final (100%)
              </th>
              <th className="py-2.5 px-3 w-20 text-center border-r border-[#E5EDF7] bg-[#F0F6FC] text-[#243D70]">
                Grade
              </th>
              <th className="py-2.5 px-4 min-w-[220px]">Teacher Remarks</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-10 text-xs text-[#5B6E88]">
                  {rows.length === 0
                    ? 'No learners are enrolled in this class yet.'
                    : 'No learners match the current filter.'}
                </td>
              </tr>
            ) : (
              visibleRows.map((row, index) => {
                const isIncomplete = row.caMark === null || row.examMark === null;
                const rowIndexInMain = rows.findIndex(r => r.learnerId === row.learnerId);

                return (
                  <tr
                    key={row.learnerId}
                    className={`border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors ${
                      isIncomplete ? 'bg-amber-50/40' : ''
                    }`}
                  >
                    {/* Index */}
                    <td className="py-2 px-3 text-center text-[#5B6E88] border-r border-[#E5EDF7] font-mono text-[11px]">
                      {index + 1}
                    </td>

                    {/* Student ID */}
                    <td className="py-2 px-3 border-r border-[#E5EDF7] font-mono font-medium text-[#26344A]">
                      {row.studentId}
                    </td>

                    {/* Learner Name */}
                    <td className="py-2 px-4 border-r border-[#E5EDF7] font-semibold text-[#243D70]">
                      <div className="flex items-center justify-between">
                        <span>{row.learnerName}</span>
                        {isIncomplete && (
                          <span
                            title="Missing continuous assessment or examination mark"
                            className="text-amber-800 text-[10px] font-semibold flex items-center gap-0.5"
                          >
                            <AlertCircle className="w-3 h-3 text-amber-600" /> Incomplete
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Editable CA Mark */}
                    <td className="py-1.5 px-2 border-r border-[#E5EDF7] text-center">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        disabled={isReadOnly}
                        value={row.caMark !== null ? row.caMark : ''}
                        placeholder="—"
                        onChange={e => updateCell(rowIndexInMain, 'ca', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, index, 'ca')}
                        className={`w-full min-h-[38px] py-1.5 text-center font-mono font-medium rounded border transition-all text-xs ${
                          row.caMark === null
                            ? 'border-amber-300 bg-amber-50/70 text-amber-900 focus:bg-white'
                            : 'border-[#E5EDF7] bg-white text-[#26344A] focus:border-[#79B9ED]'
                        } focus:outline-none focus:ring-1 focus:ring-[#79B9ED] disabled:bg-slate-50`}
                      />
                    </td>

                    {/* Editable Exam Mark */}
                    <td className="py-1.5 px-2 border-r border-[#E5EDF7] text-center">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        disabled={isReadOnly}
                        value={row.examMark !== null ? row.examMark : ''}
                        placeholder="—"
                        onChange={e => updateCell(rowIndexInMain, 'exam', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, index, 'exam')}
                        className={`w-full min-h-[38px] py-1.5 text-center font-mono font-medium rounded border transition-all text-xs ${
                          row.examMark === null
                            ? 'border-amber-300 bg-amber-50/70 text-amber-900 focus:bg-white'
                            : 'border-[#E5EDF7] bg-white text-[#26344A] focus:border-[#79B9ED]'
                        } focus:outline-none focus:ring-1 focus:ring-[#79B9ED] disabled:bg-slate-50`}
                      />
                    </td>

                    {/* Auto-calculated Final Mark */}
                    <td className="py-2 px-3 border-r border-[#E5EDF7] text-center font-mono font-bold text-xs bg-[#F9FBFE] tabular-nums text-[#243D70]">
                      {row.finalMark !== null ? `${row.finalMark}%` : '—'}
                    </td>

                    {/* Auto-calculated Grade */}
                    <td className="py-2 px-3 border-r border-[#E5EDF7] text-center font-bold text-xs bg-[#F9FBFE]">
                      <span className={row.grade?.startsWith('A') ? 'text-[#243D70]' : 'text-[#26344A]'}>
                        {row.grade || '—'}
                      </span>
                    </td>

                    {/* Remarks Input */}
                    <td className="py-1 px-3">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={row.remarks}
                        placeholder="Enter qualitative subject remark..."
                        onChange={e => updateCell(rowIndexInMain, 'remarks', e.target.value)}
                        onKeyDown={e => handleKeyDown(e, index, 'remarks')}
                        className="w-full py-1 px-2 text-xs border border-[#E5EDF7] rounded focus:outline-none focus:border-[#79B9ED] focus:ring-1 focus:ring-[#79B9ED] disabled:bg-slate-50 text-[#26344A]"
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Spreadsheet Status Footer */}
      <footer className="p-3 bg-[#F9FBFE] border-t border-[#E5EDF7] flex flex-wrap items-center justify-between gap-3 text-xs text-[#5B6E88]">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-200 border border-amber-400 inline-block"></span>
            Highlighted rows require pending marks
          </span>
          <span>·</span>
          <span>Keyboard: Arrow keys / Tab / Enter to navigate cells</span>
        </div>

        <div>
          {isReadOnly ? (
            <span className="text-[#243D70] font-semibold">Read-only mode (Results submitted or published)</span>
          ) : dirtyCount > 0 ? (
            <span className="text-amber-800 font-medium">Unsaved local draft changes ({dirtyCount})</span>
          ) : (
            <span className="text-emerald-800 font-medium">All changes saved locally</span>
          )}
        </div>
      </footer>

      {/* Submission Confirmation Modal */}
      {submitConfirmationOpen && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-[#F0F6FC] rounded-md text-[#243D70]">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#243D70]">
                  Submit Results to Headteacher?
                </h4>
                <p className="text-xs text-[#5B6E88] mt-1 leading-relaxed">
                  You are submitting finalized marks for <span className="font-semibold text-[#243D70]">{className} — {subjectName}</span> ({rows.length} learners).
                  Once submitted, results enter the Headteacher Moderation Queue and will be locked from further edits unless a formal correction is authorized.
                </p>
              </div>
            </div>

            <div className="bg-[#F9FBFE] border border-[#E5EDF7] p-3 rounded text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#5B6E88]">Total Learners:</span>
                <span className="font-semibold text-[#26344A]">{rows.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5B6E88]">Completion Status:</span>
                <span className="font-semibold text-emerald-800">100% Complete</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5B6E88]">Next Stage:</span>
                <span className="font-semibold text-[#243D70]">Headteacher Review & Endorsement</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setSubmitConfirmationOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#26344A] rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmSubmit}
                disabled={isSubmitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
              >
                {isSubmitting ? 'Submitting...' : 'Confirm Submission'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import { LearnerReportCard, SchoolSettings } from '../../types';
import { SchoolCrest } from '../common/SchoolCrest';
import { portalService } from '../../services/api/portalService';
import { calculateGrade, getGradingPolicyError } from '../../utils/academicCalculations';
import { Printer, Download, CheckCircle, Shield, Award } from 'lucide-react';

interface OfficialReportCardProps {
  reportCard: LearnerReportCard;
  settings: SchoolSettings;
  allowPrint?: boolean;
}

export const OfficialReportCard: React.FC<OfficialReportCardProps> = ({
  reportCard,
  settings,
  allowPrint = true
}) => {
  const { learner, subjectResults } = reportCard;
  const assessmentConfig = reportCard.isHistoricalSnapshot
    ? reportCard.policySnapshotsAvailable ? reportCard.assessmentConfigSnapshot : undefined
    : reportCard.assessmentConfigSnapshot ?? portalService.getAssessmentConfig();
  const gradingScale = reportCard.isHistoricalSnapshot
    ? reportCard.policySnapshotsAvailable ? reportCard.gradingScaleSnapshot : undefined
    : reportCard.gradingScaleSnapshot ?? portalService.getGradingScale();
  const averageDescriptor = reportCard.isHistoricalSnapshot
    ? reportCard.policySnapshotsAvailable
      ? 'As recorded at publication'
      : 'Historical policy snapshot unavailable'
    : gradingScale && !getGradingPolicyError(gradingScale)
      ? calculateGrade(reportCard.averagePercentage, gradingScale).descriptor.split('—')[0].trim()
      : 'Approved grading scale unavailable';

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="w-full max-w-4xl mx-auto">
      {/* Action Bar (Hidden when printing) */}
      {allowPrint && (
        <div className="no-print flex items-center justify-between pb-4 mb-4 border-b border-[#E5EDF7]">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#243D70]">
              Official Academic Document
            </span>
            <span className="text-xs text-[#5B6E88]">·</span>
            <span className="text-xs text-emerald-800 font-medium flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
              Published & Verified
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Official Report Card</span>
            </button>
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#79B9ED]" />
              <span>Save as PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* The Printable Official Institutional Document */}
      <div className="print-report-card bg-white border-2 border-[#243D70] p-6 sm:p-10 shadow-sm relative">
        {/* Decorative Traditional Institutional Double Border */}
        <div className="border border-[#79B9ED] p-5 sm:p-7">
          {/* Document Header */}
          <header className="border-b-2 border-[#243D70] pb-5 mb-5">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
              <div className="flex items-center gap-4">
                <SchoolCrest size={68} variant="shield-only" />
                <div>
                  <h1 className="text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-[#243D70]">
                    {settings.schoolName}
                  </h1>
                  {settings.schoolMotto && (
                    <p className="text-xs font-semibold text-[#79B9ED] tracking-widest uppercase">
                      {settings.schoolMotto}
                    </p>
                  )}
                  {settings.schoolAddress && (
                    <p className="text-[11px] text-[#5B6E88] mt-1">
                      {settings.schoolAddress}
                    </p>
                  )}
                </div>
              </div>

              <div className="text-xs sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-[#E5EDF7] text-[#26344A]">
                <p className="font-semibold text-[#243D70]">TERMINAL ACADEMIC REPORT</p>
                {settings.officialRegNumber && (
                  <p className="text-[11px] text-[#5B6E88]">Reg: {settings.officialRegNumber}</p>
                )}
                {settings.examCentreNumber && (
                  <p className="text-[11px] text-[#5B6E88]">Exam Centre: {settings.examCentreNumber}</p>
                )}
                <p className="text-[11px] font-mono mt-1 text-[#243D70]">{reportCard.verificationCode}</p>
              </div>
            </div>
          </header>

          {/* Learner & Session Information Block */}
          <div className="bg-[#F9FBFE] border border-[#E5EDF7] p-4 mb-6 text-xs text-[#26344A]">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 gap-x-4">
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Learner Full Name</span>
                <span className="font-bold text-[#243D70] text-sm">{learner.firstName} {learner.lastName}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Student ID</span>
                <span className="font-mono font-bold text-sm text-[#26344A]">{learner.studentId}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Class & Form</span>
                <span className="font-semibold text-[#26344A]">{learner.className} ({learner.gradeLevel})</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Academic Period</span>
                <span className="font-semibold text-[#26344A]">{reportCard.academicYear} — {reportCard.academicTerm}</span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Class Position</span>
                <span className="font-bold text-[#243D70] text-sm">
                  {reportCard.positionSuffix} <span className="font-normal text-xs text-[#5B6E88]">of {reportCard.totalLearnersInClass} learners</span>
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Term Attendance</span>
                <span className="font-semibold text-[#26344A]">
                  {reportCard.attendanceRecorded ? (
                    <>
                      {reportCard.daysPresent} / {reportCard.termTotalDays} days{' '}
                      <span className="text-[#5B6E88]">({reportCard.daysAbsent} absent)</span>
                    </>
                  ) : (
                    'Not recorded'
                  )}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Class Teacher</span>
                <span className="font-semibold text-[#26344A]">{reportCard.classTeacherName || 'Not assigned'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Publication Date</span>
                <span className="font-mono text-[#26344A]">
                  {reportCard.publishedDate ? new Date(reportCard.publishedDate).toLocaleDateString() : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Results Table (Institutional ZIMSEC format) */}
          <div className="mb-6 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#243D70] text-white">
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-[11px] border border-[#243D70]">Subject Name</th>
                  <th className="py-2.5 px-2 font-semibold uppercase tracking-wider text-[11px] text-center border border-[#243D70]">CA ({assessmentConfig?.caWeight ?? 'unavailable'}%)</th>
                  <th className="py-2.5 px-2 font-semibold uppercase tracking-wider text-[11px] text-center border border-[#243D70]">Exam ({assessmentConfig?.examWeight ?? 'unavailable'}%)</th>
                  <th className="py-2.5 px-2 font-semibold uppercase tracking-wider text-[11px] text-center border border-[#243D70]">Final Mark</th>
                  <th className="py-2.5 px-2 font-semibold uppercase tracking-wider text-[11px] text-center border border-[#243D70]">Grade</th>
                  <th className="py-2.5 px-2 font-semibold uppercase tracking-wider text-[11px] text-center border border-[#243D70]">Rank</th>
                  <th className="py-2.5 px-2 font-semibold uppercase tracking-wider text-[11px] text-center border border-[#243D70]">Class Avg</th>
                  <th className="py-2.5 px-3 font-semibold uppercase tracking-wider text-[11px] border border-[#243D70]">Subject Remarks</th>
                </tr>
              </thead>
              <tbody>
                {subjectResults.map((sr, index) => (
                  <tr
                    key={`${sr.subjectCode}-${sr.subjectName}-${index}`}
                    className={index % 2 === 0 ? 'bg-white' : 'bg-[#F9FBFE]'}
                  >
                    <td className="py-2.5 px-3 font-semibold text-[#243D70] border border-[#E5EDF7]">
                      {sr.subjectName}
                      <span className="block text-[10px] font-mono text-[#5B6E88] font-normal">{sr.subjectCode}</span>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums border border-[#E5EDF7]">
                      {sr.caMark !== null ? sr.caMark : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums border border-[#E5EDF7]">
                      {sr.examMark !== null ? sr.examMark : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono font-bold tabular-nums text-[#243D70] border border-[#E5EDF7]">
                      {sr.finalMark !== null ? `${sr.finalMark}%` : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-center font-bold text-sm border border-[#E5EDF7]">
                      <span className={sr.grade.startsWith('A') ? 'text-[#243D70]' : sr.grade === 'B' ? 'text-blue-700' : 'text-[#26344A]'}>
                        {sr.grade}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[11px] border border-[#E5EDF7]">
                      {sr.subjectRank !== null && sr.subjectRank !== undefined
                        ? `${sr.subjectRank}${sr.subjectRankTied ? ' (tied)' : ''}/${sr.totalInClass ?? '—'}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[11px] text-[#5B6E88] border border-[#E5EDF7]">
                      {sr.classAverage !== null && sr.classAverage !== undefined ? `${sr.classAverage}%` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-[#26344A] border border-[#E5EDF7] max-w-xs">
                      {sr.teacherRemark || 'No remark recorded.'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Academic Aggregate Summary & Performance Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div className="border border-[#243D70] p-3 text-center bg-[#F9FBFE]">
              <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Total Aggregate Marks</span>
              <span className="text-xl font-bold font-mono text-[#243D70]">{reportCard.totalMarks}</span>
              <span className="text-[10px] text-[#5B6E88] block">Combined across {subjectResults.length} subjects</span>
            </div>

            <div className="border border-[#243D70] p-3 text-center bg-[#F9FBFE]">
              <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Terminal Average</span>
              <span className="text-xl font-bold font-mono text-[#243D70]">{reportCard.averagePercentage}%</span>
              <span className="text-[10px] text-[#5B6E88] block">
                Grade Standard: {averageDescriptor}
              </span>
            </div>

            <div className="border border-[#243D70] p-3 text-center bg-[#F9FBFE]">
              <span className="text-[10px] uppercase font-bold text-[#5B6E88] tracking-wider block">Final Class Rank</span>
              <span className="text-xl font-bold text-[#243D70]">{reportCard.positionSuffix}</span>
              <span className="text-[10px] text-[#5B6E88] block">Out of {reportCard.totalLearnersInClass} enrolled learners</span>
            </div>
          </div>

          {/* Institutional Endorsements & Comments */}
          <div className="space-y-4 mb-6 text-xs text-[#26344A]">
            {/* Class Teacher's Appraisal */}
            <div className="border border-[#E5EDF7] p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold text-[#243D70] uppercase tracking-wider text-[11px]">Class Teacher&apos;s Remark:</span>
                <span className="text-[10px] text-[#5B6E88]">Date: {reportCard.classTeacherSignedDate || '—'}</span>
              </div>
              <p className="italic text-[#26344A] leading-relaxed mb-3">
                {reportCard.classTeacherComment ? `"${reportCard.classTeacherComment}"` : 'No remark recorded.'}
              </p>
              <div className="flex items-end justify-between pt-2 border-t border-dashed border-[#E5EDF7]">
                <div>
                  <span className="text-[10px] uppercase text-[#5B6E88] block">Teacher Name</span>
                  <span className="font-semibold text-[#243D70]">{reportCard.classTeacherName || 'Not assigned'}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-serif italic text-[#243D70] border-b border-[#243D70] pb-0.5 px-4 inline-block">
                    {reportCard.classTeacherSignedDate ? `${reportCard.classTeacherName || 'Class Teacher'} (Signed)` : 'Pending Signature'}
                  </span>
                  <span className="text-[9px] uppercase text-[#5B6E88] block mt-0.5">Signature</span>
                </div>
              </div>
            </div>

            {/* Headteacher's Endorsement & Official Seal */}
            <div className="border border-[#E5EDF7] p-4 bg-[#F9FBFE]">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold text-[#243D70] uppercase tracking-wider text-[11px]">Headteacher&apos;s Endorsement:</span>
                <span className="text-[10px] text-[#5B6E88]">Date: {reportCard.headteacherSignedDate || '—'}</span>
              </div>
              <p className="italic text-[#26344A] leading-relaxed mb-3">
                {reportCard.headteacherComment ? `"${reportCard.headteacherComment}"` : 'No endorsement recorded.'}
              </p>
              <div className="flex items-end justify-between pt-2 border-t border-dashed border-[#E5EDF7]">
                <div>
                  <span className="text-[10px] uppercase text-[#5B6E88] block">Headteacher</span>
                  <span className="font-semibold text-[#243D70]">{reportCard.headteacherName || 'Not configured'}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-serif italic text-[#243D70] border-b border-[#243D70] pb-0.5 px-4 inline-block">
                    {reportCard.headteacherSignedDate ? `${reportCard.headteacherName || 'Headteacher'} (Signed)` : 'Pending Signature'}
                  </span>
                  <span className="text-[9px] uppercase text-[#5B6E88] block mt-0.5">Signature</span>
                </div>
              </div>
            </div>
          </div>

          {/* Official Stamp & Verification Footer */}
          <footer className="pt-4 border-t-2 border-[#243D70] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              {/* Circular School Stamp Placeholder */}
              <div className="w-20 h-20 rounded-full border-2 border-dashed border-[#243D70] flex flex-col items-center justify-center text-center p-1 shrink-0 text-[#243D70]">
                <Shield className="w-3.5 h-3.5 text-[#79B9ED] mb-0.5" />
                <span className="text-[8px] font-bold uppercase leading-tight">Growing Minds</span>
                <span className="text-[7px] text-[#5B6E88] uppercase">Official Seal</span>
                <span className="text-[7px] font-mono text-[#243D70]">CONFIRMED</span>
              </div>

              <div>
                <p className="text-[10px] font-semibold text-[#243D70] uppercase">Official Growing Minds Academy Document</p>
                <p className="text-[9px] text-[#5B6E88] max-w-xs">
                  This academic record is authenticated by the registrar. Alteration, erasure, or unauthorised duplication renders this report invalid.
                </p>
              </div>
            </div>

            <div className="text-center sm:text-right font-mono text-[10px] text-[#5B6E88]">
              <p>Reference: <span className="font-bold text-[#243D70]">{reportCard.verificationCode}</span></p>
              <p>Next Term Commences: <span className="font-bold text-[#26344A]">{reportCard.nextTermStartDate || 'To be announced by Registry'}</span></p>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { BarChart3 } from 'lucide-react';

export const AcademicResultsReviewPage: React.FC = () => {
  const classes = portalService.getClasses();
  const subjects = portalService.getSubjects();
  const terms = portalService.getAcademicTerms();
  const gradingScale = portalService.getGradingScale();

  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || '');
  const [selectedTermId, setSelectedTermId] = useState(
    terms.find(t => t.resultsPublished)?.id || terms[0]?.id || ''
  );

  if (classes.length === 0 || subjects.length === 0 || terms.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Class & Subject Academic Performance Review</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Executive performance analytics, mark distributions, and moderation tracking
          </p>
        </div>

        <EmptyState
          icon={BarChart3}
          title="No Classes, Subjects, or Terms Configured"
          description="Configure academic terms, classes, and subjects to inspect class and subject assessment distributions."
        />
      </div>
    );
  }

  const effectiveClassId = classes.some(c => c.id === selectedClassId)
    ? selectedClassId
    : classes[0].id;
  const effectiveSubjectId = subjects.some(s => s.id === selectedSubjectId)
    ? selectedSubjectId
    : subjects[0].id;
  const effectiveTermId = terms.some(t => t.id === selectedTermId)
    ? selectedTermId
    : terms[0].id;

  const results = portalService.getResults(effectiveClassId, effectiveSubjectId, effectiveTermId);
  const selectedClass = classes.find(c => c.id === effectiveClassId);
  const selectedSubject = subjects.find(s => s.id === effectiveSubjectId);

  const gradeCounts: Record<string, number> = {};
  for (const tier of gradingScale) {
    gradeCounts[tier.grade] = results.filter(r => r.grade === tier.grade).length;
  }

  const totalAssessed = results.filter(r => r.finalMark !== null).length;
  const avgMark =
    totalAssessed > 0
      ? Math.round(
          (results.reduce((acc, r) => acc + (r.finalMark || 0), 0) / totalAssessed) * 10
        ) / 10
      : 0;

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Class & Subject Academic Performance Review</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Executive performance analytics, mark distributions, and moderation tracking
        </p>
      </div>

      {/* Filter Row */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div>
          <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">Class / Form:</label>
          <select
            value={effectiveClassId}
            onChange={e => setSelectedClassId(e.target.value)}
            className="w-full px-3 py-2 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
          >
            {classes.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">Subject:</label>
          <select
            value={effectiveSubjectId}
            onChange={e => setSelectedSubjectId(e.target.value)}
            className="w-full px-3 py-2 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
          >
            {subjects.map(s => (
              <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">Academic Term:</label>
          <select
            value={effectiveTermId}
            onChange={e => setSelectedTermId(e.target.value)}
            className="w-full px-3 py-2 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
          >
            {terms.map(t => (
              <option key={t.id} value={t.id}>
                {t.name} {t.resultsPublished ? '(Published)' : '(Draft/Moderation)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Grade Distribution Bar */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#243D70]">
              Grade Distribution — {selectedClass?.name} ({selectedSubject?.name})
            </h3>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Class Average: <strong className="font-mono text-[#243D70]">{avgMark}%</strong> · {totalAssessed} Assessed Learners
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono">
            {Object.entries(gradeCounts).map(([grd, count]) => (
              <div key={grd} className="flex items-center gap-1">
                <span className="font-bold text-[#243D70]">{grd}:</span>
                <span className="text-[#5B6E88] font-semibold">{count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="w-full h-3 bg-[#E5EDF7] rounded-full overflow-hidden flex">
          {totalAssessed > 0 &&
            Object.entries(gradeCounts).map(([grd, count]) => {
              const pct = (count / totalAssessed) * 100;
              if (pct === 0) return null;
              const bg =
                grd === 'A*'
                  ? 'bg-[#243D70]'
                  : grd === 'A'
                  ? 'bg-[#79B9ED]'
                  : grd === 'B'
                  ? 'bg-blue-600'
                  : grd === 'C'
                  ? 'bg-amber-500'
                  : 'bg-red-400';
              return (
                <div
                  key={grd}
                  style={{ width: `${pct}%` }}
                  className={bg}
                  title={`${grd}: ${count} learners (${Math.round(pct)}%)`}
                />
              );
            })}
        </div>
      </div>

      {/* Results Detail Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                <th className="py-2.5 px-4 w-12 text-center">#</th>
                <th className="py-2.5 px-4">Student ID</th>
                <th className="py-2.5 px-4">Learner Name</th>
                <th className="py-2.5 px-3 text-center">CA Mark</th>
                <th className="py-2.5 px-3 text-center">Exam Mark</th>
                <th className="py-2.5 px-3 text-center">Final Mark</th>
                <th className="py-2.5 px-3 text-center">Grade</th>
                <th className="py-2.5 px-4">Subject Teacher Remark</th>
              </tr>
            </thead>
            <tbody>
              {results.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-xs text-[#5B6E88]">
                    No mark records entered yet for this selection.
                  </td>
                </tr>
              ) : (
                results.map((r, i) => (
                  <tr key={r.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-mono text-[#5B6E88] text-center">{i + 1}</td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#243D70]">{r.learnerStudentId}</td>
                    <td className="py-3 px-4 font-bold text-[#26344A]">{r.learnerName}</td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums">{r.caMark !== null ? `${r.caMark}%` : '—'}</td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums">{r.examMark !== null ? `${r.examMark}%` : '—'}</td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-[#243D70] tabular-nums">{r.finalMark !== null ? `${r.finalMark}%` : '—'}</td>
                    <td className="py-3 px-3 text-center font-bold text-xs">{r.grade || '—'}</td>
                    <td className="py-3 px-4 text-xs text-[#26344A] max-w-sm">{r.subjectTeacherRemarks || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

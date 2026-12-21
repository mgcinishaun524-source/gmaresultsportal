import React from 'react';
import { portalService } from '../../services/api/portalService';
import { usePortal } from '../../context/PortalContext';
import { FileSpreadsheet, Download, Database } from 'lucide-react';

const escapeCsv = (val: string | number | null | undefined): string => {
  const str = val === null || val === undefined ? '' : String(val);
  return `"${str.replace(/"/g, '""')}"`;
};

export const DataTransferPage: React.FC = () => {
  const { showToast, backendReadiness } = usePortal();

  const handleExportLearnersCSV = () => {
    const learners = portalService.getLearners();
    if (learners.length === 0) {
      showToast('No learner records available to export.', 'warning');
      return;
    }

    const headers = ['StudentID', 'FirstName', 'LastName', 'Gender', 'Class', 'ParentName', 'ParentPhone'];
    const rows = learners.map(l => [
      escapeCsv(l.studentId),
      escapeCsv(l.firstName),
      escapeCsv(l.lastName),
      escapeCsv(l.gender),
      escapeCsv(l.className),
      escapeCsv(l.parentName),
      escapeCsv(l.parentPhone)
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `GMA_Learners_Registry_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Learner registry CSV exported successfully.', 'success');
  };

  const handleExportMarksCSV = () => {
    const results = portalService.getAllResults();
    if (results.length === 0) {
      showToast('No academic results available to export.', 'warning');
      return;
    }

    const headers = ['StudentID', 'LearnerName', 'ClassID', 'TermID', 'Subject', 'CAMark', 'ExamMark', 'FinalMark', 'Grade'];
    const rows = results.map(r => [
      escapeCsv(r.learnerStudentId),
      escapeCsv(r.learnerName),
      escapeCsv(r.classId),
      escapeCsv(r.termId),
      escapeCsv(r.subjectName),
      escapeCsv(r.caMark),
      escapeCsv(r.examMark),
      escapeCsv(r.finalMark),
      escapeCsv(r.grade)
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `GMA_Academic_Results_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Results spreadsheet CSV exported successfully.', 'success');
  };

  const handleDownloadBackup = () => {
    const backupData = {
      timestamp: new Date().toISOString(),
      learners: portalService.getLearners(),
      staff: portalService.getStaff(),
      classes: portalService.getClasses(),
      subjects: portalService.getSubjects(),
      academicTerms: portalService.getAcademicTerms(),
      results: portalService.getAllResults(),
      settings: portalService.getSchoolSettings(),
      scale: portalService.getGradingScale()
    };
    const jsonStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backupData, null, 2));
    const link = document.createElement('a');
    link.setAttribute('href', jsonStr);
    link.setAttribute('download', `GMA_Full_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Institutional data backup generated and downloaded.', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Academic Data Imports, Exports & Disaster Recovery</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Generate official spreadsheets for ZIMSEC registration, extract CSV mark sheets, and manage system backups
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Export Learners */}
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-3 flex flex-col justify-between">
          <div>
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70] w-fit mb-3">
              <FileSpreadsheet className="w-5 h-5 text-[#243D70]" />
            </div>
            <h3 className="text-sm font-bold text-[#243D70]">Export Learner Directory CSV</h3>
            <p className="text-xs text-[#5B6E88] mt-1 leading-relaxed">
              Standard comma-separated format compatible with ministry school census and exam registrations.
            </p>
          </div>
          <button
            onClick={handleExportLearnersCSV}
            className="w-full py-2 px-3 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Learners CSV</span>
          </button>
        </div>

        {/* Export Marks */}
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-3 flex flex-col justify-between">
          <div>
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70] w-fit mb-3">
              <Download className="w-5 h-5 text-[#243D70]" />
            </div>
            <h3 className="text-sm font-bold text-[#243D70]">Export Academic Results Sheet</h3>
            <p className="text-xs text-[#5B6E88] mt-1 leading-relaxed">
              Download terminal examination marks with separate continuous assessment and final scaled scores.
            </p>
          </div>
          <button
            onClick={handleExportMarksCSV}
            className="w-full py-2 px-3 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Marks CSV</span>
          </button>
        </div>

        {/* Full Database Backup */}
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-3 flex flex-col justify-between">
          <div>
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70] w-fit mb-3">
              <Database className="w-5 h-5 text-[#243D70]" />
            </div>
            <h3 className="text-sm font-bold text-[#243D70]">Registry Backup & Recovery</h3>
            <p className="text-xs text-[#5B6E88] mt-1 leading-relaxed">
              Full institutional JSON snapshot including grading boundaries, active staff, and learner rosters.
            </p>
          </div>
          <button
            onClick={handleDownloadBackup}
            className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Create Full Backup Snapshot</span>
          </button>
        </div>
      </div>

      {/* Institutional Architecture & Data Environment Clarification */}
      <div className="bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#243D70]">
            Data Architecture & Environment Status
          </span>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${
              backendReadiness.supabase.configured
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-[#F0F6FC] text-[#243D70] border-[#E5EDF7]'
            }`}
          >
            {backendReadiness.supabase.configured ? 'Supabase PostgreSQL Configured' : 'Local Persistence · Awaiting Supabase Schema'}
          </span>
        </div>
        <p className="text-xs text-[#5B6E88] leading-relaxed">
          Browser localStorage and native IndexedDB operate strictly as local client-side offline caches for draft marks and offline synchronization queues. Authoritative academic records, staff roles, and parent PINs require Supabase PostgreSQL connectivity.
        </p>
      </div>
    </div>
  );
};

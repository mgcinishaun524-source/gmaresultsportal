import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { Phone, GraduationCap, Users } from 'lucide-react';

export const AssignedClassesPage: React.FC = () => {
  const { session } = usePortal();
  const currentTeacher = session?.id ? portalService.getStaffById(session.id) : undefined;
  const assigned = currentTeacher?.assignedClasses || [];
  const isAdminSession = session?.role === 'admin';
  const allClasses = portalService.getClasses();

  const selectableClasses = isAdminSession
    ? allClasses.map(c => ({
        classId: c.id,
        className: c.name,
        isClassTeacher: false,
      }))
    : assigned.map(ac => ({
        classId: ac.classId,
        className: ac.className,
        isClassTeacher: ac.isClassTeacher,
      }));

  const [selectedClassId, setSelectedClassId] = useState<string>(
    selectableClasses[0]?.classId || ''
  );

  if (selectableClasses.length === 0) {
    return (
      <div className="space-y-6">
        <div className="pb-2 border-b border-[#E5EDF7]">
          <h1 className="text-xl font-bold text-[#243D70]">Assigned Classes & Learner Rosters</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Class teacher and subject allocations
          </p>
        </div>

        <EmptyState
          icon={Users}
          title={!isAdminSession && allClasses.length > 0 ? 'No Classes Assigned' : 'No Classes Available'}
          description={
            !isAdminSession && allClasses.length > 0
              ? 'No classes have been allocated to your staff profile yet. Contact an Administrator for teaching assignments.'
              : 'No classes have been configured yet. Classes created by the Administrator will appear here.'
          }
        />
      </div>
    );
  }

  const effectiveClassId = selectableClasses.some(c => c.classId === selectedClassId)
    ? selectedClassId
    : selectableClasses[0].classId;
  const learners = portalService.getLearners(effectiveClassId);
  const activeClass = allClasses.find(c => c.id === effectiveClassId);

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Assigned Classes & Learner Rosters</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            {currentTeacher
              ? `Class teacher and subject allocations for ${currentTeacher.fullName}`
              : 'Configured school class rosters'}
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#F0F6FC] p-1 rounded-md border border-[#E5EDF7]">
          {selectableClasses.map(ac => (
            <button
              key={ac.classId}
              onClick={() => setSelectedClassId(ac.classId)}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                effectiveClassId === ac.classId
                  ? 'bg-white text-[#243D70] shadow-xs'
                  : 'text-[#5B6E88] hover:text-[#243D70]'
              }`}
            >
              {ac.className} {ac.isClassTeacher ? '(Form Head)' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Class Meta Box */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#F0F6FC] rounded-md text-[#243D70]">
              <GraduationCap className="w-5 h-5 text-[#243D70]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#243D70]">{activeClass?.name} Roster</h3>
              <p className="text-xs text-[#5B6E88]">
                Grade Level: {activeClass?.gradeLevel} · Section: {activeClass?.section} · {learners.length} Active Learner(s)
              </p>
            </div>
          </div>

          <div className="text-xs text-[#5B6E88] font-medium">
            Class Teacher:{' '}
            <strong className="text-[#243D70]">
              {activeClass?.classTeacherName || 'Unassigned'}
            </strong>
          </div>
        </div>
      </div>

      {/* Learners Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#E5EDF7] bg-[#F9FBFE]">
          <h3 className="text-xs font-bold text-[#243D70] uppercase tracking-wider">
            Learner Directory & Parent Emergency Contacts
          </h3>
        </div>

        {learners.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5B6E88]">
            No learners are enrolled in {activeClass?.name || 'this class'} yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-white text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4 w-12 text-center">#</th>
                  <th className="py-2.5 px-4">Student ID</th>
                  <th className="py-2.5 px-4">Learner Name</th>
                  <th className="py-2.5 px-3 text-center">Gender</th>
                  <th className="py-2.5 px-4">Parent / Guardian</th>
                  <th className="py-2.5 px-4">Phone Contact</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody>
                {learners.map((lrn, idx) => (
                  <tr key={lrn.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 text-center font-mono text-[#5B6E88]">{idx + 1}</td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#243D70]">{lrn.studentId}</td>
                    <td className="py-3 px-4 font-bold text-[#26344A]">
                      {lrn.firstName} {lrn.lastName}
                    </td>
                    <td className="py-3 px-3 text-center font-mono">{lrn.gender}</td>
                    <td className="py-3 px-4 text-[#26344A]">{lrn.parentName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#5B6E88] flex items-center gap-1.5 mt-2 sm:mt-0">
                      <Phone className="w-3 h-3 text-[#79B9ED]" />
                      <span>{lrn.parentPhone}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-emerald-800 text-[11px] font-semibold uppercase">
                        {lrn.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

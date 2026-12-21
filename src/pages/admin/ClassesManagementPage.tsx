import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { SchoolClass, SchoolSectionCode, Subject } from '../../types';
import { Layers, GraduationCap, Plus, Edit2, X, Eye, UserPlus, BookOpen, BookMarked } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/common/EmptyState';

const GRADE_LEVEL_OPTIONS = [
  'ECD A',
  'ECD B',
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Form 1',
  'Form 2',
  'Form 3',
  'Form 4',
  'Form 5',
  'Form 6'
];

const SCHOOL_SECTIONS: SchoolSectionCode[] = ['ECD', 'Primary', 'Secondary'];

function inferSectionFromGrade(gradeLevel: string): SchoolSectionCode {
  if (gradeLevel.startsWith('ECD')) return 'ECD';
  if (gradeLevel.startsWith('Grade')) return 'Primary';
  return 'Secondary';
}

export const ClassesManagementPage: React.FC = () => {
  const { showToast, refreshPortal } = usePortal();
  const classes = portalService.getClasses();
  const subjects = portalService.getSubjects();
  const learners = portalService.getLearners();
  const terms = portalService.getAcademicTerms();
  const staff = portalService.getStaff().filter(s => s.status === 'active');
  const navigate = useNavigate();

  // Modals state
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [isSavingClass, setIsSavingClass] = useState(false);

  const [rosterModalOpen, setRosterModalOpen] = useState(false);
  const [viewingClass, setViewingClass] = useState<SchoolClass | null>(null);

  // Class Curriculum (class_subjects) modal state
  const [curriculumModalOpen, setCurriculumModalOpen] = useState(false);
  const [curriculumClass, setCurriculumClass] = useState<SchoolClass | null>(null);
  const [curriculumTermId, setCurriculumTermId] = useState<string>(
    terms.find(t => t.isCurrent)?.id || terms[0]?.id || ''
  );
  const [curriculumDraft, setCurriculumDraft] = useState<
    Record<string, { active: boolean; isCompulsory: boolean }>
  >({});
  const [isSavingCurriculum, setIsSavingCurriculum] = useState(false);

  // Form State
  const [formData, setFormData] = useState<{
    name: string;
    gradeLevel: string;
    section: SchoolSectionCode;
    classTeacherId: string;
    capacity: number;
  }>({
    name: '',
    gradeLevel: 'Form 1',
    section: 'Secondary',
    classTeacherId: '',
    capacity: 35
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Subject Modal State
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [subjectCode, setSubjectCode] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [subjectCategory, setSubjectCategory] = useState<Subject['category']>('Core');
  const [subjectGrades, setSubjectGrades] = useState<string[]>(['Form 1', 'Form 2', 'Form 3', 'Form 4']);
  const [isSavingSubject, setIsSavingSubject] = useState(false);

  const handleOpenCreateModal = () => {
    setEditingClass(null);
    setFormData({
      name: '',
      gradeLevel: 'Form 1',
      section: 'Secondary',
      classTeacherId: staff[0]?.id || '',
      capacity: 35
    });
    setFormErrors({});
    setClassModalOpen(true);
  };

  const handleOpenEditModal = (cls: SchoolClass) => {
    setEditingClass(cls);
    const validSection: SchoolSectionCode = SCHOOL_SECTIONS.includes(cls.section as SchoolSectionCode)
      ? (cls.section as SchoolSectionCode)
      : inferSectionFromGrade(cls.gradeLevel);

    setFormData({
      name: cls.name,
      gradeLevel: cls.gradeLevel,
      section: validSection,
      classTeacherId: cls.classTeacherId,
      capacity: cls.capacity || 35
    });
    setFormErrors({});
    setClassModalOpen(true);
  };

  const handleOpenRosterModal = (cls: SchoolClass) => {
    setViewingClass(cls);
    setRosterModalOpen(true);
  };

  const loadCurriculumDraftFor = (clsId: string, termId: string) => {
    const existing = termId ? portalService.getClassSubjects(clsId, termId) : [];
    const nextDraft: Record<string, { active: boolean; isCompulsory: boolean }> = {};
    for (const sub of subjects) {
      const match = existing.find(cs => cs.subjectId === sub.id);
      nextDraft[sub.id] = {
        active: Boolean(match && match.isActive),
        isCompulsory: match ? match.isCompulsory : true,
      };
    }
    setCurriculumDraft(nextDraft);
  };

  const handleOpenCurriculumModal = (cls: SchoolClass) => {
    const defaultTermId =
      curriculumTermId && terms.some(t => t.id === curriculumTermId)
        ? curriculumTermId
        : terms.find(t => t.isCurrent)?.id || terms[0]?.id || '';
    setCurriculumClass(cls);
    setCurriculumTermId(defaultTermId);
    loadCurriculumDraftFor(cls.id, defaultTermId);
    setCurriculumModalOpen(true);
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.name.trim() || formData.name.trim().length < 2) {
      errors.name = 'Class name is required (e.g. Form 1 A).';
    }
    if (!SCHOOL_SECTIONS.includes(formData.section)) {
      errors.section = 'Section must be ECD, Primary, or Secondary.';
    }
    if (formData.capacity < 10 || formData.capacity > 60) {
      errors.capacity = 'Class capacity must be between 10 and 60 learners.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const teacher = staff.find(s => s.id === formData.classTeacherId);
    const teacherName = teacher?.fullName || 'Unassigned';

    setIsSavingClass(true);
    try {
      if (editingClass) {
        const res = await portalService.updateClassAsync(editingClass.id, {
          name: formData.name.trim(),
          gradeLevel: formData.gradeLevel,
          section: formData.section,
          classTeacherId: formData.classTeacherId,
          classTeacherName: teacherName,
          capacity: formData.capacity
        });
        if (!res.success) {
          showToast(res.error || 'Unable to update class.', 'error');
          return;
        }
        if (formData.classTeacherId) {
          const assignRes = await portalService.assignClassTeacherAsync(editingClass.id, formData.classTeacherId);
          if (!assignRes.success) {
            showToast(assignRes.error || 'Class saved, but failed to assign Class Teacher.', 'warning');
          }
        }
        showToast(`Updated configuration for ${formData.name}.`, 'success');
      } else {
        const res = await portalService.addClassAsync({
          name: formData.name.trim(),
          gradeLevel: formData.gradeLevel,
          section: formData.section,
          classTeacherId: formData.classTeacherId,
          classTeacherName: teacherName,
          capacity: formData.capacity
        });
        if (!res.success || !res.data) {
          showToast(res.error || 'Unable to create class.', 'error');
          return;
        }
        if (formData.classTeacherId) {
          await portalService.assignClassTeacherAsync(res.data.id, formData.classTeacherId);
        }
        showToast(`Created new class ${formData.name}.`, 'success');
      }

      setClassModalOpen(false);
      refreshPortal();
    } finally {
      setIsSavingClass(false);
    }
  };

  const handleToggleSubjectGrade = (grade: string) => {
    setSubjectGrades(prev =>
      prev.includes(grade) ? prev.filter(g => g !== grade) : [...prev, grade]
    );
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = subjectCode.trim().toUpperCase();
    const name = subjectName.trim();
    if (!code || !name) {
      showToast('Subject code and subject name are required.', 'error');
      return;
    }
    if (subjects.some(s => s.code.toUpperCase() === code)) {
      showToast(`Subject code ${code} already exists.`, 'error');
      return;
    }
    setIsSavingSubject(true);
    try {
      const res = await portalService.addSubjectAsync({
        code,
        name,
        category: subjectCategory,
        gradesApplicable: subjectGrades.length > 0 ? subjectGrades : ['Form 1']
      });
      if (!res.success) {
        showToast(res.error || 'Unable to register academic subject.', 'error');
        return;
      }
      setSubjectCode('');
      setSubjectName('');
      setSubjectCategory('Core');
      setSubjectModalOpen(false);
      refreshPortal();
      showToast(`Added academic subject ${name} (${code}).`, 'success');
    } finally {
      setIsSavingSubject(false);
    }
  };

  const handleSaveCurriculum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curriculumClass || !curriculumTermId) {
      showToast('Select an academic term to configure class curriculum.', 'error');
      return;
    }

    const mappings = subjects.map(sub => {
      const entry = curriculumDraft[sub.id];
      return {
        subjectId: sub.id,
        isCompulsory: entry ? entry.isCompulsory : true,
        isActive: Boolean(entry?.active),
      };
    });

    setIsSavingCurriculum(true);
    try {
      const res = await portalService.setClassSubjectsAsync(
        curriculumClass.id,
        curriculumTermId,
        mappings
      );
      if (!res.success) {
        showToast(res.error || 'Unable to update class subject curriculum.', 'error');
        return;
      }
      refreshPortal();
      setCurriculumModalOpen(false);
      showToast(
        `Saved curriculum allocations (${mappings.filter(m => m.isActive).length} active subjects) for ${curriculumClass.name}.`,
        'success'
      );
    } finally {
      setIsSavingCurriculum(false);
    }
  };

  const activeTerm = terms.find(t => t.isCurrent) || terms[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Academic Sections, Grades & Classes</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Form structures, school section assignments (ECD / Primary / Secondary), Class Teachers, and term subject curriculum
          </p>
        </div>

        <button
          onClick={handleOpenCreateModal}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Class</span>
        </button>
      </div>

      {/* Classes Grid */}
      {classes.length === 0 ? (
        <div className="bg-white border border-[#E5EDF7] rounded-lg p-6 shadow-sm">
          <EmptyState
            icon={Layers}
            title="No Academic Classes Configured"
            description="Create grade levels and class streams before enrolling learners or assigning teachers."
            actionLabel="Create First Class"
            onAction={handleOpenCreateModal}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {classes.map(cls => {
            const classLearners = learners.filter(l => l.classId === cls.id);
            const count = classLearners.length;
            const capacity = cls.capacity || 35;
            const fillPercentage = Math.min(100, Math.round((count / capacity) * 100));
            const mappedSubjectsCount = activeTerm
              ? portalService.getClassSubjects(cls.id, activeTerm.id).length
              : 0;

            return (
              <div key={cls.id} className="bg-white border border-[#E5EDF7] rounded-lg p-5 shadow-sm space-y-3 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-base font-bold text-[#243D70]">{cls.name}</h3>
                      <span className="text-xs text-[#5B6E88] font-semibold">{cls.gradeLevel}</span>
                    </div>
                    <span className="font-mono text-xs bg-[#F0F6FC] text-[#243D70] px-2 py-0.5 rounded border border-[#E5EDF7] font-bold">
                      {cls.section}
                    </span>
                  </div>

                  <div className="pt-3 mt-3 border-t border-[#E5EDF7] text-xs space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-[#5B6E88]">Enrolled Learners:</span>
                      <span className="font-bold text-[#243D70] font-mono">
                        {count} <span className="text-[11px] text-[#5B6E88] font-normal">/ {capacity} cap</span>
                      </span>
                    </div>

                    {/* Capacity Bar */}
                    <div className="w-full bg-[#F0F6FC] rounded-full h-1.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          fillPercentage >= 90 ? 'bg-amber-500' : 'bg-[#79B9ED]'
                        }`}
                        style={{ width: `${fillPercentage}%` }}
                      />
                    </div>

                    <div className="pt-1">
                      <span className="text-[#5B6E88] block text-[11px]">Class Teacher:</span>
                      <span className="font-semibold text-[#243D70] flex items-center gap-1.5 mt-0.5">
                        <GraduationCap className="w-3.5 h-3.5 text-[#79B9ED] shrink-0" />
                        <span className="truncate">{cls.classTeacherName}</span>
                      </span>
                    </div>

                    {activeTerm && (
                      <div className="flex justify-between items-center pt-1 text-[11px] text-[#5B6E88]">
                        <span>{activeTerm.name} Curriculum:</span>
                        <span className="font-mono font-semibold text-[#243D70]">
                          {mappedSubjectsCount} subject(s)
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="pt-3 border-t border-[#E5EDF7] flex items-center justify-between gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenRosterModal(cls)}
                    className="flex items-center gap-1 text-[11px] font-semibold text-[#243D70] hover:text-[#1B2F57] cursor-pointer"
                  >
                    <Eye className="w-3 h-3 text-[#79B9ED]" />
                    <span>Roster ({count})</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenCurriculumModal(cls)}
                      className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#243D70] bg-white hover:bg-[#F0F6FC] rounded border border-[#E5EDF7] transition-colors cursor-pointer"
                      title="Configure Term Class Subjects"
                    >
                      <BookMarked className="w-3 h-3 text-[#79B9ED]" />
                      <span>Subjects</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(cls)}
                      className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded border border-[#E5EDF7] transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3 text-[#243D70]" />
                      <span>Configure</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Academic Subjects Registry Section */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#E5EDF7] bg-[#F9FBFE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#243D70]">Academic Subjects Curriculum Registry</h2>
            <p className="text-xs text-[#5B6E88] mt-0.5">
              Define official school subjects available for teacher allocations, class-subject mapping, and marks entry
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSubjectModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Academic Subject</span>
          </button>
        </div>

        {subjects.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={BookOpen}
              title="No Academic Subjects Configured"
              description="Register school subjects (e.g. Mathematics, English Language, Combined Science) so teachers can be assigned and record marks."
              actionLabel="Add First Subject"
              onAction={() => setSubjectModalOpen(true)}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Subject Name</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Applicable Grades / Forms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EDF7]">
                {subjects.map(subj => (
                  <tr key={subj.id} className="hover:bg-[#F9FBFE]">
                    <td className="py-2.5 px-4 font-mono font-bold text-[#243D70]">{subj.code}</td>
                    <td className="py-2.5 px-4 font-semibold text-[#26344A]">{subj.name}</td>
                    <td className="py-2.5 px-4 text-[#5B6E88]">{subj.category}</td>
                    <td className="py-2.5 px-4 text-[#5B6E88]">
                      {subj.gradesApplicable.join(', ') || 'All Grades'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Create or Edit Class */}
      {classModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-base font-bold text-[#243D70]">
                  {editingClass ? 'Configure Class & Teacher' : 'Create New Academic Class'}
                </h3>
                <p className="text-xs text-[#5B6E88]">
                  Define grade stream, school section, and appoint an educator
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClass} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#243D70] mb-1">Class Name *</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g. Form 1 A"
                  className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                />
                {formErrors.name && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.name}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Grade Level *</label>
                  <select
                    value={formData.gradeLevel}
                    onChange={e => {
                      const nextGrade = e.target.value;
                      setFormData({
                        ...formData,
                        gradeLevel: nextGrade,
                        section: inferSectionFromGrade(nextGrade),
                      });
                    }}
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  >
                    {GRADE_LEVEL_OPTIONS.map(grade => (
                      <option key={grade} value={grade}>{grade}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#243D70] mb-1">School Section *</label>
                  <select
                    value={formData.section}
                    onChange={e =>
                      setFormData({ ...formData, section: e.target.value as SchoolSectionCode })
                    }
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  >
                    {SCHOOL_SECTIONS.map(sec => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                  {formErrors.section && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.section}</p>}
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#243D70] mb-1">Appointed Class Teacher</label>
                <select
                  value={formData.classTeacherId}
                  onChange={e => setFormData({ ...formData, classTeacherId: e.target.value })}
                  className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                >
                  <option value="">Unassigned (assign later)</option>
                  {staff.map(member => (
                    <option key={member.id} value={member.id}>
                      {member.fullName} ({member.staffId} · {member.role})
                    </option>
                  ))}
                </select>
                {formErrors.classTeacherId && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.classTeacherId}</p>}
              </div>

              <div>
                <label className="block font-bold text-[#243D70] mb-1">Room Capacity (Learners) *</label>
                <input
                  type="number"
                  min={10}
                  max={60}
                  value={formData.capacity}
                  onChange={e => setFormData({ ...formData, capacity: parseInt(e.target.value, 10) || 30 })}
                  className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                />
                {formErrors.capacity && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.capacity}</p>}
              </div>

              <div className="pt-3 border-t border-[#E5EDF7] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#26344A] bg-white border border-[#E5EDF7] rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingClass}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md cursor-pointer disabled:opacity-60"
                >
                  {isSavingClass
                    ? 'Saving...'
                    : editingClass
                    ? 'Save Changes'
                    : 'Confirm Creation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Configure Class Subjects Curriculum */}
      {curriculumModalOpen && curriculumClass && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-xl w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-base font-bold text-[#243D70]">
                  {curriculumClass.name} — Term Curriculum Matrix
                </h3>
                <p className="text-xs text-[#5B6E88]">
                  Assign active subjects and designate Compulsory vs Optional status for publication validation
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCurriculumModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {terms.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                Configure at least one academic term in Publication Manager before mapping class subjects.
              </div>
            ) : subjects.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                Register subjects in the Academic Subjects Registry below before configuring class curriculum.
              </div>
            ) : (
              <form onSubmit={handleSaveCurriculum} className="space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Academic Term *</label>
                  <select
                    value={curriculumTermId}
                    onChange={e => {
                      const nextTerm = e.target.value;
                      setCurriculumTermId(nextTerm);
                      loadCurriculumDraftFor(curriculumClass.id, nextTerm);
                    }}
                    className="w-full p-2 border border-[#E5EDF7] rounded-md bg-white text-[#26344A] font-semibold"
                  >
                    {terms.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isCurrent ? '(Current)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="max-h-72 overflow-y-auto border border-[#E5EDF7] rounded-md divide-y divide-[#E5EDF7]">
                  {subjects.map(sub => {
                    const rowState = curriculumDraft[sub.id] || { active: false, isCompulsory: true };
                    return (
                      <div
                        key={sub.id}
                        className="p-3 flex items-center justify-between gap-3 hover:bg-[#F9FBFE]"
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={rowState.active}
                            onChange={e =>
                              setCurriculumDraft(prev => ({
                                ...prev,
                                [sub.id]: { ...rowState, active: e.target.checked },
                              }))
                            }
                          />
                          <div>
                            <span className="font-bold text-[#243D70]">{sub.name}</span>
                            <span className="ml-2 font-mono text-[11px] text-[#5B6E88]">
                              ({sub.code}) · {sub.category}
                            </span>
                          </div>
                        </label>

                        {rowState.active && (
                          <select
                            value={rowState.isCompulsory ? 'compulsory' : 'optional'}
                            onChange={e =>
                              setCurriculumDraft(prev => ({
                                ...prev,
                                [sub.id]: {
                                  ...rowState,
                                  isCompulsory: e.target.value === 'compulsory',
                                },
                              }))
                            }
                            className="px-2 py-1 text-[11px] font-semibold border border-[#E5EDF7] rounded bg-white text-[#243D70]"
                          >
                            <option value="compulsory">Compulsory</option>
                            <option value="optional">Optional</option>
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[#E5EDF7] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCurriculumModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#26344A] bg-white border border-[#E5EDF7] rounded-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCurriculum}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md cursor-pointer disabled:opacity-60"
                  >
                    {isSavingCurriculum ? 'Saving Curriculum...' : 'Save Class Curriculum'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: View Enrolled Learners in Class */}
      {rosterModalOpen && viewingClass && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-2xl w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-base font-bold text-[#243D70]">
                  {viewingClass.name} — Enrolled Class Roster
                </h3>
                <p className="text-xs text-[#5B6E88]">
                  Class Teacher: {viewingClass.classTeacherName} · {learners.filter(l => l.classId === viewingClass.id).length} learners enrolled
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRosterModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto border border-[#E5EDF7] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F9FBFE] border-b border-[#E5EDF7] text-[11px] font-semibold text-[#5B6E88] uppercase">
                    <th className="py-2.5 px-3">No.</th>
                    <th className="py-2.5 px-3">Student ID</th>
                    <th className="py-2.5 px-3">Full Name</th>
                    <th className="py-2.5 px-3">Gender</th>
                    <th className="py-2.5 px-3">Guardian Contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EDF7]">
                  {learners
                    .filter(l => l.classId === viewingClass.id)
                    .map((lrn, idx) => (
                      <tr key={lrn.id} className="hover:bg-[#F9FBFE]">
                        <td className="py-2.5 px-3 text-[#5B6E88] font-mono">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-[#243D70]">{lrn.studentId}</td>
                        <td className="py-2.5 px-3 font-bold text-[#26344A]">{lrn.firstName} {lrn.lastName}</td>
                        <td className="py-2.5 px-3 text-[#5B6E88]">{lrn.gender === 'M' ? 'Male' : 'Female'}</td>
                        <td className="py-2.5 px-3 text-[#5B6E88]">{lrn.parentName} ({lrn.parentPhone})</td>
                      </tr>
                    ))}
                  {learners.filter(l => l.classId === viewingClass.id).length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-[#5B6E88]">
                        No learners enrolled in this class yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="pt-2 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setRosterModalOpen(false);
                  navigate('/admin/learners');
                }}
                className="flex items-center gap-1.5 text-[#243D70] hover:underline font-semibold cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-[#79B9ED]" />
                <span>Go to Learner Enrollment</span>
              </button>

              <button
                type="button"
                onClick={() => setRosterModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded-md cursor-pointer border border-[#E5EDF7]"
              >
                Close Roster
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Academic Subject */}
      {subjectModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-base font-bold text-[#243D70]">Add Academic Subject</h3>
                <p className="text-xs text-[#5B6E88]">Register a subject into the GMA curriculum</p>
              </div>
              <button
                type="button"
                onClick={() => setSubjectModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddSubject} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Subject Code *</label>
                  <input
                    type="text"
                    required
                    value={subjectCode}
                    onChange={e => setSubjectCode(e.target.value)}
                    placeholder="e.g. MATH-01"
                    className="w-full p-2 border border-[#E5EDF7] rounded-md font-mono uppercase focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Category *</label>
                  <select
                    value={subjectCategory}
                    onChange={e => setSubjectCategory(e.target.value as Subject['category'])}
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  >
                    <option value="Core">Core</option>
                    <option value="Sciences">Sciences</option>
                    <option value="Humanities">Humanities</option>
                    <option value="Languages">Languages</option>
                    <option value="Practical">Practical</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#243D70] mb-1">Subject Name *</label>
                <input
                  type="text"
                  required
                  value={subjectName}
                  onChange={e => setSubjectName(e.target.value)}
                  placeholder="e.g. Mathematics"
                  className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#243D70] mb-1.5">Applicable Grades / Forms</label>
                <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto p-2 bg-[#F9FBFE] border border-[#E5EDF7] rounded-md">
                  {GRADE_LEVEL_OPTIONS.map(grade => (
                    <label key={grade} className="flex items-center gap-1.5 cursor-pointer text-[11px] text-[#26344A]">
                      <input
                        type="checkbox"
                        checked={subjectGrades.includes(grade)}
                        onChange={() => handleToggleSubjectGrade(grade)}
                      />
                      <span>{grade}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E5EDF7] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSubjectModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#26344A] bg-white border border-[#E5EDF7] rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSubject}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md cursor-pointer disabled:opacity-60"
                >
                  {isSavingSubject ? 'Saving Subject...' : 'Save Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

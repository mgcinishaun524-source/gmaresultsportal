import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { Learner } from '../../types';
import {
  GraduationCap,
  Plus,
  Search,
  Edit2,
  ArrowUpRight,
  BookOpen,
  X
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';

export const LearnerManagementPage: React.FC = () => {
  const { showToast, refreshPortal } = usePortal();
  const learners = portalService.getLearners();
  const classes = portalService.getClasses();
  const years = portalService.getAcademicYears();
  const terms = portalService.getAcademicTerms();
  const allSubjects = portalService.getSubjects();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterClassId, setFilterClassId] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLearner, setEditingLearner] = useState<Learner | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Learner Form State
  const [customStudentId, setCustomStudentId] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<'M' | 'F'>('M');
  const [dob, setDob] = useState('');
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [status, setStatus] = useState<Learner['status']>('active');

  // Promote / Transfer Modal State
  const [promoteLearnerTarget, setPromoteLearnerTarget] = useState<Learner | null>(null);
  const [targetClassId, setTargetClassId] = useState('');
  const [targetYearId, setTargetYearId] = useState('');
  const [isPromoting, setIsPromoting] = useState(false);

  // Subject Enrolments Modal State
  const [enrolmentLearner, setEnrolmentLearner] = useState<Learner | null>(null);
  const [enrolmentTermId, setEnrolmentTermId] = useState('');
  const [enrolmentStatuses, setEnrolmentStatuses] = useState<
    Record<string, 'enrolled' | 'exempt' | 'dropped'>
  >({});
  const [isSavingEnrolments, setIsSavingEnrolments] = useState(false);

  const filtered = learners.filter(l => {
    const matchesSearch =
      l.firstName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.lastName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.studentId.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesClass = filterClassId === 'all' || l.classId === filterClassId;
    return matchesSearch && matchesClass;
  });

  const handleOpenAddModal = () => {
    setEditingLearner(null);
    setCustomStudentId('');
    setFirstName('');
    setLastName('');
    setGender('M');
    setDob('');
    setClassId(classes[0]?.id || '');
    setParentName('');
    setParentPhone('');
    setParentEmail('');
    setStatus('active');
    setModalOpen(true);
  };

  const handleOpenEditModal = (lrn: Learner) => {
    setEditingLearner(lrn);
    setCustomStudentId(lrn.studentId);
    setFirstName(lrn.firstName);
    setLastName(lrn.lastName);
    setGender(lrn.gender);
    setDob(lrn.dob || '');
    setClassId(lrn.classId);
    setParentName(lrn.parentName || '');
    setParentPhone(lrn.parentPhone || '');
    setParentEmail(lrn.parentEmail || '');
    setStatus(lrn.status);
    setModalOpen(true);
  };

  const handleSaveLearner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) return;

    const selectedCls = classes.find(c => c.id === classId) || classes[0];
    if (!selectedCls) {
      showToast('Please create at least one class before registering a learner.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      if (editingLearner) {
        const res = await portalService.updateLearnerAsync(editingLearner.id, {
          studentId: customStudentId.trim().toUpperCase(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          gender,
          dob: dob.trim(),
          classId: selectedCls.id,
          className: selectedCls.name,
          gradeLevel: selectedCls.gradeLevel,
          parentName: parentName.trim(),
          parentPhone: parentPhone.trim(),
          parentEmail: parentEmail.trim(),
          status
        });
        if (!res.success) {
          showToast(res.error || 'Unable to update learner record.', 'error');
          return;
        }
        refreshPortal();
        showToast(`Updated learner profile for ${firstName.trim()} ${lastName.trim()}.`, 'success');
        setModalOpen(false);
        setEditingLearner(null);
        return;
      }

      const res = await portalService.addLearnerAsync({
        studentId: customStudentId.trim() ? customStudentId.trim().toUpperCase() : undefined,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        gender,
        dob: dob.trim(),
        classId: selectedCls.id,
        className: selectedCls.name,
        gradeLevel: selectedCls.gradeLevel,
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        parentEmail: parentEmail.trim()
      });
      if (!res.success || !res.data) {
        showToast(res.error || 'Unable to register learner.', 'error');
        return;
      }

      refreshPortal();
      showToast(
        `Learner ${res.data.firstName} ${res.data.lastName} registered with Student ID ${res.data.studentId}.`,
        'success'
      );
      setModalOpen(false);
      setCustomStudentId('');
      setFirstName('');
      setLastName('');
      setDob('');
      setParentName('');
      setParentPhone('');
      setParentEmail('');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenPromoteModal = (lrn: Learner) => {
    setPromoteLearnerTarget(lrn);
    setTargetClassId(classes.find(c => c.id !== lrn.classId)?.id || lrn.classId);
    setTargetYearId(years.find(y => y.isCurrent)?.id || years[0]?.id || '');
  };

  const handleConfirmPromote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteLearnerTarget || !targetClassId || !targetYearId) {
      showToast('Target class and academic year are required for learner transfer/promotion.', 'error');
      return;
    }

    setIsPromoting(true);
    try {
      const res = await portalService.promoteLearnerAsync(
        promoteLearnerTarget.id,
        targetClassId,
        targetYearId
      );
      if (!res.success) {
        showToast(res.error || 'Unable to transfer or promote learner.', 'error');
        return;
      }
      refreshPortal();
      const targetCls = classes.find(c => c.id === targetClassId);
      showToast(
        `${promoteLearnerTarget.firstName} ${promoteLearnerTarget.lastName} placed into ${targetCls?.name || 'selected class'}.`,
        'success'
      );
      setPromoteLearnerTarget(null);
    } finally {
      setIsPromoting(false);
    }
  };

  const loadLearnerSubjectDraft = (lrn: Learner, termId: string) => {
    const classSub = portalService.getClassSubjects(lrn.classId, termId);
    const existing = portalService.getLearnerSubjectEnrollments(lrn.id, termId);
    const subjectsList =
      classSub.length > 0
        ? allSubjects.filter(s => classSub.some(cs => cs.subjectId === s.id))
        : allSubjects;

    const nextMap: Record<string, 'enrolled' | 'exempt' | 'dropped'> = {};
    for (const sub of subjectsList) {
      const match = existing.find(e => e.subjectId === sub.id);
      if (match) {
        nextMap[sub.id] = match.status;
      } else {
        const csRow = classSub.find(cs => cs.subjectId === sub.id);
        nextMap[sub.id] = csRow ? (csRow.isCompulsory ? 'enrolled' : 'exempt') : 'enrolled';
      }
    }
    setEnrolmentStatuses(nextMap);
  };

  const handleOpenSubjectEnrolmentsModal = (lrn: Learner) => {
    const defaultTermId = terms.find(t => t.isCurrent)?.id || terms[0]?.id || '';
    setEnrolmentLearner(lrn);
    setEnrolmentTermId(defaultTermId);
    if (defaultTermId) {
      loadLearnerSubjectDraft(lrn, defaultTermId);
    }
  };

  const handleSaveSubjectEnrolments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrolmentLearner || !enrolmentTermId) return;

    const classSub = portalService.getClassSubjects(enrolmentLearner.classId, enrolmentTermId);
    const entries = Object.entries(enrolmentStatuses).map(([subjectId, subjectStatus]) => {
      const csRow = classSub.find(cs => cs.subjectId === subjectId);
      return {
        subjectId,
        status: subjectStatus,
        isCompulsory: csRow ? csRow.isCompulsory : true,
      };
    });

    setIsSavingEnrolments(true);
    try {
      const res = await portalService.setLearnerSubjectEnrollmentsAsync(
        enrolmentLearner.id,
        enrolmentLearner.classId,
        enrolmentTermId,
        entries
      );
      if (!res.success) {
        showToast(res.error || 'Unable to save learner subject enrolments.', 'error');
        return;
      }
      refreshPortal();
      setEnrolmentLearner(null);
      showToast(
        `Saved subject enrolment rules for ${enrolmentLearner.firstName} ${enrolmentLearner.lastName}.`,
        'success'
      );
    } finally {
      setIsSavingEnrolments(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Learner Directory &amp; Enrollment Management</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Registry records, unique student ID issuance, class promotions/transfers, and term subject enrolments
          </p>
        </div>

        <button
          onClick={handleOpenAddModal}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Register New Learner</span>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:w-72">
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search by student name or ID..."
            className="w-full pl-9 pr-3 py-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
          />
          <Search className="w-4 h-4 text-[#5B6E88] absolute left-3 top-2.5" />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="font-semibold text-[#5B6E88]">Filter Form:</span>
          <select
            value={filterClassId}
            onChange={e => setFilterClassId(e.target.value)}
            className="px-3 py-1.5 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
          >
            <option value="all">All School Classes ({learners.length})</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>
                {c.name} ({learners.filter(l => l.classId === c.id).length})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Learners Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={GraduationCap}
              title={learners.length === 0 ? 'No Learners Enrolled' : 'No Matching Learners'}
              description={
                learners.length === 0
                  ? 'Register learners once school classes are configured, or connect Supabase to load official enrollment records.'
                  : 'No enrolled learners match your current search term or class filter.'
              }
              actionLabel={learners.length === 0 && classes.length > 0 ? 'Register First Learner' : undefined}
              onAction={learners.length === 0 && classes.length > 0 ? handleOpenAddModal : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Student ID</th>
                  <th className="py-2.5 px-4">Full Name</th>
                  <th className="py-2.5 px-3 text-center">Gender</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Parent / Guardian</th>
                  <th className="py-2.5 px-4">Contact Phone</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(lrn => (
                  <tr key={lrn.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-[#243D70]">{lrn.studentId}</td>
                    <td className="py-3 px-4 font-bold text-[#26344A]">
                      {lrn.firstName} {lrn.lastName}
                    </td>
                    <td className="py-3 px-3 text-center font-mono">{lrn.gender}</td>
                    <td className="py-3 px-4 font-semibold text-[#243D70]">{lrn.className}</td>
                    <td className="py-3 px-4 text-[#26344A]">{lrn.parentName || '—'}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#5B6E88]">{lrn.parentPhone || '—'}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          lrn.status === 'active'
                            ? 'text-emerald-800'
                            : lrn.status === 'transferred'
                            ? 'text-amber-800'
                            : 'text-[#5B6E88]'
                        }`}
                      >
                        {lrn.status === 'active' ? `Active (${lrn.enrollmentYear})` : lrn.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSubjectEnrolmentsModal(lrn)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#243D70] bg-white hover:bg-[#F0F6FC] border border-[#E5EDF7] rounded cursor-pointer"
                          title="Manage Learner Subject Enrolments"
                        >
                          <BookOpen className="w-3 h-3 text-[#79B9ED]" />
                          <span>Subjects</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenPromoteModal(lrn)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#243D70] bg-white hover:bg-[#F0F6FC] border border-[#E5EDF7] rounded cursor-pointer"
                          title="Promote or Transfer Learner Class"
                        >
                          <ArrowUpRight className="w-3 h-3 text-[#79B9ED]" />
                          <span>Promote</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(lrn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Learner Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-lg w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5EDF7]">
              <h3 className="text-sm font-bold text-[#243D70]">
                {editingLearner ? 'Edit Learner Record & Student ID' : 'Enroll New Academy Learner'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingLearner(null);
                }}
                className="text-[#5B6E88] hover:text-[#26344A] text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveLearner} className="space-y-3 text-xs">
              {classes.length === 0 && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-amber-900 text-[11px]">
                  No classes are configured yet. Create at least one class before registering a learner.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">
                    {editingLearner ? 'Student ID *' : 'Student ID (Optional)'}
                  </label>
                  <input
                    type="text"
                    required={Boolean(editingLearner)}
                    value={customStudentId}
                    onChange={e => setCustomStudentId(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A] font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={dob}
                    onChange={e => setDob(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">First Name *</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={e => setFirstName(e.target.value)}
                    placeholder="First name"
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Last Name *</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={e => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Gender</label>
                  <select
                    value={gender}
                    onChange={e => setGender(e.target.value as 'M' | 'F')}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  >
                    <option value="M">Male (M)</option>
                    <option value="F">Female (F)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Class / Form</label>
                  <select
                    value={classId}
                    onChange={e => setClassId(e.target.value)}
                    disabled={classes.length === 0}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A] disabled:bg-gray-100"
                  >
                    {classes.length === 0 ? (
                      <option value="">No classes available</option>
                    ) : (
                      classes.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {editingLearner && (
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Enrollment Status</label>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value as Learner['status'])}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  >
                    <option value="active">Active</option>
                    <option value="transferred">Transferred</option>
                    <option value="graduated">Graduated</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#243D70] uppercase mb-1">Parent / Guardian Full Name *</label>
                <input
                  type="text"
                  required
                  value={parentName}
                  onChange={e => setParentName(e.target.value)}
                  placeholder="Parent or guardian full name"
                  className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Parent Phone *</label>
                  <input
                    type="tel"
                    required
                    value={parentPhone}
                    onChange={e => setParentPhone(e.target.value)}
                    placeholder="Contact phone number"
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Parent Email (Optional)</label>
                  <input
                    type="email"
                    value={parentEmail}
                    onChange={e => setParentEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E5EDF7]">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingLearner(null);
                  }}
                  className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={classes.length === 0 || isSaving}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded cursor-pointer disabled:opacity-50"
                >
                  {isSaving
                    ? 'Saving...'
                    : editingLearner
                    ? 'Save Changes'
                    : 'Confirm Enrollment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Promote / Transfer Class Modal */}
      {promoteLearnerTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-sm font-bold text-[#243D70]">
                  Promote or Transfer Learner Class
                </h3>
                <p className="text-xs text-[#5B6E88]">
                  {promoteLearnerTarget.firstName} {promoteLearnerTarget.lastName} ({promoteLearnerTarget.studentId})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPromoteLearnerTarget(null)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {years.length === 0 || classes.length === 0 ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                Both Academic Years and Academic Classes must be configured before recording a promotion or transfer.
              </div>
            ) : (
              <form onSubmit={handleConfirmPromote} className="space-y-3 text-xs">
                <div className="p-2.5 bg-[#F9FBFE] border border-[#E5EDF7] rounded text-[#5B6E88]">
                  Current Placement: <strong className="text-[#243D70]">{promoteLearnerTarget.className}</strong>
                </div>

                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Academic Year *</label>
                  <select
                    value={targetYearId}
                    onChange={e => setTargetYearId(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  >
                    {years.map(y => (
                      <option key={y.id} value={y.id}>
                        {y.name} {y.isCurrent ? '(Current)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Target Class / Stream *</label>
                  <select
                    value={targetClassId}
                    onChange={e => setTargetClassId(e.target.value)}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  >
                    {classes.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.gradeLevel})
                      </option>
                    ))}
                  </select>
                </div>

                {portalService.getLearnerEnrollmentHistory(promoteLearnerTarget.id).length > 0 && (
                  <div className="pt-2 border-t border-[#E5EDF7]">
                    <span className="block font-bold text-[#5B6E88] uppercase text-[10px] mb-1">
                      Enrollment History
                    </span>
                    <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] text-[#5B6E88]">
                      {portalService.getLearnerEnrollmentHistory(promoteLearnerTarget.id).map(h => {
                        const hCls = classes.find(c => c.id === h.classId);
                        const hYear = years.find(y => y.id === h.academicYearId);
                        return (
                          <div key={h.id} className="flex justify-between">
                            <span>{hCls?.name || h.classId} ({hYear?.name || h.academicYearId})</span>
                            <span className="font-mono">{h.isCurrent ? 'Current' : 'Past'}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E5EDF7]">
                  <button
                    type="button"
                    onClick={() => setPromoteLearnerTarget(null)}
                    className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPromoting}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded cursor-pointer disabled:opacity-60"
                  >
                    {isPromoting ? 'Updating Placement...' : 'Confirm Placement'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Learner Subject Enrolments Modal */}
      {enrolmentLearner && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-lg w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-sm font-bold text-[#243D70]">
                  Subject Enrolment Overrides
                </h3>
                <p className="text-xs text-[#5B6E88]">
                  {enrolmentLearner.firstName} {enrolmentLearner.lastName} · {enrolmentLearner.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnrolmentLearner(null)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {terms.length === 0 || allSubjects.length === 0 ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                Academic terms and registered subjects are required before managing learner subject enrolments.
              </div>
            ) : (
              <form onSubmit={handleSaveSubjectEnrolments} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-[#243D70] uppercase mb-1">Academic Term *</label>
                  <select
                    value={enrolmentTermId}
                    onChange={e => {
                      const nextTerm = e.target.value;
                      setEnrolmentTermId(nextTerm);
                      loadLearnerSubjectDraft(enrolmentLearner, nextTerm);
                    }}
                    className="w-full p-2 border border-[#E5EDF7] rounded bg-white text-[#26344A]"
                  >
                    {terms.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isCurrent ? '(Current)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="max-h-72 overflow-y-auto border border-[#E5EDF7] rounded divide-y divide-[#E5EDF7]">
                  {Object.keys(enrolmentStatuses).length === 0 ? (
                    <div className="p-4 text-center text-[#5B6E88]">
                      No subjects assigned to this class for the selected term yet.
                    </div>
                  ) : (
                    Object.entries(enrolmentStatuses).map(([subId, st]) => {
                      const sub = allSubjects.find(s => s.id === subId);
                      if (!sub) return null;
                      return (
                        <div key={subId} className="p-3 flex items-center justify-between gap-3">
                          <div>
                            <span className="font-bold text-[#243D70]">{sub.name}</span>
                            <span className="ml-2 font-mono text-[11px] text-[#5B6E88]">({sub.code})</span>
                          </div>
                          <select
                            value={st}
                            onChange={e =>
                              setEnrolmentStatuses(prev => ({
                                ...prev,
                                [subId]: e.target.value as 'enrolled' | 'exempt' | 'dropped',
                              }))
                            }
                            className="px-2 py-1 text-[11px] font-semibold border border-[#E5EDF7] rounded bg-white text-[#243D70]"
                          >
                            <option value="enrolled">Enrolled</option>
                            <option value="exempt">Exempt</option>
                            <option value="dropped">Dropped</option>
                          </select>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E5EDF7]">
                  <button
                    type="button"
                    onClick={() => setEnrolmentLearner(null)}
                    className="px-3 py-1.5 text-xs text-[#5B6E88] hover:text-[#26344A] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingEnrolments || Object.keys(enrolmentStatuses).length === 0}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded cursor-pointer disabled:opacity-60"
                  >
                    {isSavingEnrolments ? 'Saving...' : 'Save Subject Enrolments'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

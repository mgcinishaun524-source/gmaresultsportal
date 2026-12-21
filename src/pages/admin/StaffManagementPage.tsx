import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { StaffMember } from '../../types';
import { Users, Mail, Phone, Plus, Edit2, Search, X, KeyRound, ShieldAlert, User } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';

export const StaffManagementPage: React.FC = () => {
  const { showToast, refreshPortal, backendReadiness } = usePortal();
  const supabaseConnected = backendReadiness.supabase.configured;
  const staff = portalService.getStaff();
  const classes = portalService.getClasses();
  const subjects = portalService.getSubjects();

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'teacher' | 'headteacher' | 'admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Password Reset Modal State
  const [resetTarget, setResetTarget] = useState<StaffMember | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [resetRequireChange, setResetRequireChange] = useState(true);
  const [isResetting, setIsResetting] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    fullName: '',
    staffId: '',
    username: '',
    initialPassword: '',
    email: '',
    phone: '',
    role: 'teacher' as 'teacher' | 'headteacher' | 'admin',
    status: 'active' as 'active' | 'inactive',
    assignedClasses: [] as {
      classId: string;
      className: string;
      subjectIds: string[];
      isClassTeacher?: boolean;
    }[]
  });

  const [selectedAddClassId, setSelectedAddClassId] = useState<string>(classes[0]?.id || '');
  const [selectedAddSubjectIds, setSelectedAddSubjectIds] = useState<string[]>([]);
  const [isClassTeacherCheckbox, setIsClassTeacherCheckbox] = useState<boolean>(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const filteredStaff = staff.filter(m => {
    const matchQuery = m.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
                       m.staffId.toLowerCase().includes(searchTerm.toLowerCase()) ||
                       (m.username || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                       m.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchRole = roleFilter === 'all' || m.role === roleFilter;
    const matchStatus = statusFilter === 'all' || m.status === statusFilter;
    return matchQuery && matchRole && matchStatus;
  });

  const handleOpenAddModal = () => {
    setEditingStaff(null);
    const count = staff.length + 1;
    const autoStaffId = `STAFF-GMA-${String(count).padStart(3, '0')}`;
    setFormData({
      fullName: '',
      staffId: autoStaffId,
      username: '',
      initialPassword: '',
      email: '',
      phone: '',
      role: 'teacher',
      status: 'active',
      assignedClasses: []
    });
    setFormErrors({});
    setSelectedAddClassId(classes[0]?.id || '');
    setSelectedAddSubjectIds([]);
    setIsClassTeacherCheckbox(false);
    setModalOpen(true);
  };

  const handleOpenEditModal = (member: StaffMember) => {
    setEditingStaff(member);
    setFormData({
      fullName: member.fullName,
      staffId: member.staffId,
      username: member.username || '',
      initialPassword: '',
      email: member.email,
      phone: member.phone,
      role: member.role,
      status: member.status,
      assignedClasses: [...member.assignedClasses]
    });
    setFormErrors({});
    setSelectedAddClassId(classes[0]?.id || '');
    setSelectedAddSubjectIds([]);
    setIsClassTeacherCheckbox(false);
    setModalOpen(true);
  };

  const handleAddClassAssignment = () => {
    const targetClass = classes.find(c => c.id === selectedAddClassId);
    if (!targetClass) return;

    if (formData.assignedClasses.some(ac => ac.classId === selectedAddClassId)) {
      showToast('This class is already in the allocations list. You can edit subjects or remove it first.', 'warning');
      return;
    }

    setFormData(prev => ({
      ...prev,
      assignedClasses: [
        ...prev.assignedClasses,
        {
          classId: targetClass.id,
          className: targetClass.name,
          subjectIds: [...selectedAddSubjectIds],
          isClassTeacher: isClassTeacherCheckbox
        }
      ]
    }));
    setSelectedAddSubjectIds([]);
    setIsClassTeacherCheckbox(false);
  };

  const handleRemoveClassAssignment = (classId: string) => {
    setFormData(prev => ({
      ...prev,
      assignedClasses: prev.assignedClasses.filter(ac => ac.classId !== classId)
    }));
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    const normalizedUsername = formData.username.trim().toLowerCase();

    if (!formData.fullName.trim() || formData.fullName.trim().length < 3) {
      errors.fullName = 'Full Name is required (minimum 3 characters).';
    }
    if (!formData.staffId.trim()) {
      errors.staffId = 'Staff ID is required.';
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(normalizedUsername)) {
      errors.username = 'Username must be 3–32 characters (lowercase letters, numbers, . _ -).';
    } else {
      const duplicateUser = staff.find(
        s =>
          s.id !== editingStaff?.id &&
          (s.username || '').toLowerCase() === normalizedUsername
      );
      if (duplicateUser) {
        errors.username = `Username "${normalizedUsername}" is already assigned.`;
      }
    }
    if (!editingStaff && supabaseConnected && formData.initialPassword.length < 10) {
      errors.initialPassword = 'Temporary initial password must be at least 10 characters.';
    }
    if (formData.email.trim() && !formData.email.includes('@')) {
      errors.email = 'Enter a valid contact email address.';
    }
    if (!formData.phone.trim() || formData.phone.trim().length < 7) {
      errors.phone = 'Valid phone number is required.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const normalizedUsername = formData.username.trim().toLowerCase();
    setIsSubmitting(true);
    try {
      if (editingStaff) {
        if (supabaseConnected) {
          const remoteRes = await portalService.updateStaffAccountGovernanceRemote({
            staffId: editingStaff.id,
            staffCode: formData.staffId.trim(),
            fullName: formData.fullName.trim(),
            username: normalizedUsername,
            contactEmail: formData.email.trim(),
            phone: formData.phone.trim(),
            role: formData.role,
            status: formData.status,
            assignedClasses: formData.assignedClasses,
          });
          if (!remoteRes.success) {
            showToast(remoteRes.error || 'Failed to update staff account.', 'error');
            return;
          }
        } else {
          portalService.updateStaff(editingStaff.id, {
            fullName: formData.fullName.trim(),
            staffId: formData.staffId.trim(),
            username: normalizedUsername,
            email: formData.email.trim(),
            phone: formData.phone.trim(),
            role: formData.role,
            status: formData.status,
            assignedClasses: formData.assignedClasses,
          });
        }
        showToast(`Updated record for ${formData.fullName}.`, 'success');
      } else {
        if (supabaseConnected) {
          const provRes = await portalService.provisionStaffAccountRemote({
            fullName: formData.fullName.trim(),
            staffId: formData.staffId.trim(),
            username: normalizedUsername,
            password: formData.initialPassword,
            role: formData.role,
            contactEmail: formData.email.trim(),
            phone: formData.phone.trim(),
            status: formData.status,
            assignedClasses: formData.assignedClasses,
            mustChangePassword: true,
          });
          if (!provRes.success) {
            showToast(provRes.error || 'Failed to provision staff account.', 'error');
            return;
          }
        } else {
          portalService.addStaff({
            fullName: formData.fullName.trim(),
            staffId: formData.staffId.trim(),
            username: normalizedUsername,
            email: formData.email.trim(),
            phone: formData.phone.trim(),
            role: formData.role,
            status: formData.status,
            assignedClasses: formData.assignedClasses,
          });
        }
        showToast(`Registered new faculty member ${formData.fullName} (@${normalizedUsername}).`, 'success');
      }

      setFormData(prev => ({ ...prev, initialPassword: '' }));
      setModalOpen(false);
      refreshPortal();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (member: StaffMember) => {
    const nextStatus = member.status === 'active' ? 'inactive' : 'active';
    if (supabaseConnected) {
      const res = await portalService.updateStaffAccountGovernanceRemote({
        staffId: member.id,
        status: nextStatus,
      });
      if (!res.success) {
        showToast(res.error || 'Failed to update staff account status.', 'error');
        return;
      }
    } else {
      portalService.toggleStaffStatus(member.id);
    }
    showToast(`Staff member status changed to ${nextStatus}.`, 'info');
    refreshPortal();
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordInput.length < 10) {
      showToast('Temporary password must be at least 10 characters.', 'error');
      return;
    }

    setIsResetting(true);
    try {
      const res = await portalService.resetStaffPasswordRemote({
        staffId: resetTarget.id,
        newPassword: resetPasswordInput,
        mustChangePassword: resetRequireChange,
      });
      if (!res.success) {
        showToast(res.error || 'Unable to reset password.', 'error');
        return;
      }
      showToast(`Password reset completed for @${resetTarget.username || resetTarget.staffId}.`, 'success');
      setResetPasswordInput('');
      setResetTarget(null);
      refreshPortal();
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pb-2 border-b border-[#E5EDF7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#243D70]">Academic Staff & Faculty Allocations</h1>
          <p className="text-xs text-[#5B6E88] mt-0.5">
            Staff directory, appointment roles, class teacher assignments, and teaching subject allocations
          </p>
        </div>

        <button
          onClick={handleOpenAddModal}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Faculty Member</span>
        </button>
      </div>

      {!supabaseConnected && (
        <div className="p-4 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg flex items-start gap-3 text-xs text-[#243D70]">
          <ShieldAlert className="w-5 h-5 text-[#243D70] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Supabase Auth & Edge Functions Required for Live Login Credentials</span>
            <p className="text-[#5B6E88] mt-0.5 leading-relaxed">
              Staff profile directory changes are stored locally while Supabase is disconnected. Live account provisioning, password resets, and token revocation require deployed Supabase Auth Edge Functions.
            </p>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
        <div className="relative flex-1">
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search by name, username, Staff ID, or email..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
          />
          <Search className="w-4 h-4 text-[#5B6E88] absolute left-3 top-2.5" />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value as any)}
            className="text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-medium"
          >
            <option value="all">All Roles</option>
            <option value="teacher">Teachers</option>
            <option value="headteacher">Headteacher</option>
            <option value="admin">Administrators</option>
          </select>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="text-xs border border-[#E5EDF7] rounded-md py-2 px-3 focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white font-medium"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>
      </div>

      {/* Staff Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredStaff.length === 0 ? (
          <div className="col-span-full bg-white border border-[#E5EDF7] rounded-lg p-6">
            <EmptyState
              icon={Users}
              title={staff.length === 0 ? 'No Academic Staff Registered' : 'No Matching Faculty Members'}
              description={
                staff.length === 0
                  ? 'Register teachers, headteachers, and administrators or connect Supabase to synchronize staff accounts.'
                  : 'No faculty members match the current search filters.'
              }
              actionLabel={staff.length === 0 ? 'Add First Faculty Member' : undefined}
              onAction={staff.length === 0 ? handleOpenAddModal : undefined}
            />
          </div>
        ) : (
          filteredStaff.map(member => (
            <div
              key={member.id}
              className={`bg-white border rounded-lg p-5 shadow-sm space-y-3 transition-colors ${
                member.status === 'inactive' ? 'border-dashed border-gray-300 opacity-75' : 'border-[#E5EDF7]'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-[#243D70]">{member.fullName}</h3>
                    {member.status === 'active' ? (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Active
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-gray-700 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                        Inactive
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono text-[#5B6E88]">
                    {member.staffId}{member.username ? ` · @${member.username}` : ''}
                  </span>
                </div>

                <span className="text-xs font-bold uppercase tracking-wider text-[#243D70] bg-[#F0F6FC] px-2.5 py-0.5 rounded border border-[#E5EDF7]">
                  {member.role}
                </span>
              </div>

              <div className="space-y-1 text-xs text-[#5B6E88]">
                {member.username && (
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-[#79B9ED]" />
                    <span className="font-mono text-[#243D70]">Username: {member.username}</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#79B9ED]" />
                  <span>{member.email || 'No contact email'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#79B9ED]" />
                  <span>{member.phone}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-[#E5EDF7] text-xs">
                <span className="font-bold text-[#243D70] block mb-1">Assigned Classes & Subjects:</span>
                {member.assignedClasses.length === 0 ? (
                  <span className="text-[#5B6E88] italic">Executive / Administrative role (No teaching load)</span>
                ) : (
                  <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                    {member.assignedClasses.map((ac, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-[#F9FBFE] p-1.5 rounded border border-[#E5EDF7]">
                        <span className="font-semibold text-[#26344A]">
                          {ac.className} {ac.isClassTeacher ? '(Class Teacher)' : ''}
                        </span>
                        <span className="font-mono text-[11px] text-[#5B6E88]">
                          {ac.subjectIds.join(', ') || 'No subjects allocated'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-[#E5EDF7] flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={!supabaseConnected}
                  onClick={() => {
                    setResetTarget(member);
                    setResetPasswordInput('');
                    setResetRequireChange(true);
                  }}
                  title={
                    supabaseConnected
                      ? 'Reset staff account password on Supabase Auth'
                      : 'Requires active Supabase Auth Edge Functions'
                  }
                  className="flex items-center gap-1 px-3 py-1 text-xs font-semibold text-[#243D70] bg-white hover:bg-[#F9FBFE] rounded border border-[#E5EDF7] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <KeyRound className="w-3 h-3 text-[#243D70]" />
                  <span>Reset Password</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleStatus(member)}
                  className={`px-3 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                    member.status === 'active'
                      ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                      : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  {member.status === 'active' ? 'Deactivate' : 'Activate'}
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenEditModal(member)}
                  className="flex items-center gap-1 px-3 py-1 text-xs font-semibold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] rounded border border-[#E5EDF7] transition-colors cursor-pointer"
                >
                  <Edit2 className="w-3 h-3 text-[#243D70]" />
                  <span>Edit Profile</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal: Add or Edit Staff Member */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-xl w-full p-6 space-y-4 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-base font-bold text-[#243D70]">
                  {editingStaff ? 'Edit Faculty Member Record' : 'Register New Faculty Member'}
                </h3>
                <p className="text-xs text-[#5B6E88]">
                  {editingStaff ? `Updating allocations for ${editingStaff.staffId}` : 'Create a staff account with teaching or administrative allocations'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Full Legal Name *</label>
                  <input
                    type="text"
                    value={formData.fullName}
                    onChange={e => setFormData({ ...formData, fullName: e.target.value })}
                    placeholder="Enter full legal name"
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                  />
                  {formErrors.fullName && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.fullName}</p>}
                </div>

                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Staff ID *</label>
                  <input
                    type="text"
                    value={formData.staffId}
                    onChange={e => setFormData({ ...formData, staffId: e.target.value })}
                    placeholder="e.g. STAFF-GMA-001"
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] font-mono text-[#26344A]"
                  />
                  {formErrors.staffId && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.staffId}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Staff Login Username *</label>
                  <input
                    type="text"
                    value={formData.username}
                    onChange={e => setFormData({ ...formData, username: e.target.value })}
                    placeholder="e.g. cmoyo"
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] font-mono text-[#26344A]"
                  />
                  {formErrors.username && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.username}</p>}
                </div>

                {!editingStaff && supabaseConnected ? (
                  <div>
                    <label className="block font-bold text-[#243D70] mb-1">Temporary Initial Password *</label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={formData.initialPassword}
                      onChange={e => setFormData({ ...formData, initialPassword: e.target.value })}
                      placeholder="Minimum 10 characters"
                      className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                    />
                    {formErrors.initialPassword && (
                      <p className="text-[11px] text-red-600 mt-0.5">{formErrors.initialPassword}</p>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block font-bold text-[#243D70] mb-1">Contact Email (Optional)</label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={e => setFormData({ ...formData, email: e.target.value })}
                      placeholder="Enter institutional contact email"
                      className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                    />
                    {formErrors.email && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.email}</p>}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!editingStaff && supabaseConnected && (
                  <div>
                    <label className="block font-bold text-[#243D70] mb-1">Contact Email (Optional)</label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={e => setFormData({ ...formData, email: e.target.value })}
                      placeholder="Enter institutional contact email"
                      className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                    />
                    {formErrors.email && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.email}</p>}
                  </div>
                )}

                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Telephone Contact *</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="Enter contact phone number"
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                  />
                  {formErrors.phone && <p className="text-[11px] text-red-600 mt-0.5">{formErrors.phone}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Primary Role *</label>
                  <select
                    value={formData.role}
                    onChange={e => setFormData({ ...formData, role: e.target.value as any })}
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  >
                    <option value="teacher">Class Teacher / Subject Educator</option>
                    <option value="headteacher">Headteacher (Executive Approver)</option>
                    <option value="admin">Academic Administrator (Registrar)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#243D70] mb-1">Employment Status *</label>
                  <select
                    value={formData.status}
                    onChange={e => setFormData({ ...formData, status: e.target.value as any })}
                    className="w-full p-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A] bg-white"
                  >
                    <option value="active">Active Service</option>
                    <option value="inactive">Inactive / On Leave</option>
                  </select>
                </div>
              </div>

              {/* Class & Subject Allocations Builder */}
              {formData.role === 'teacher' && (
                <div className="pt-3 border-t border-[#E5EDF7] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#243D70]">Teaching Allocations (Classes & Subjects)</span>
                    <span className="text-[11px] text-[#5B6E88]">{formData.assignedClasses.length} class(es) allocated</span>
                  </div>

                  {/* Current Assigned Classes list */}
                  {formData.assignedClasses.length > 0 && (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {formData.assignedClasses.map(ac => (
                        <div key={ac.classId} className="flex items-center justify-between p-2 bg-[#F9FBFE] border border-[#E5EDF7] rounded">
                          <div>
                            <span className="font-bold text-[#243D70]">{ac.className}</span>
                            {ac.isClassTeacher && (
                              <span className="ml-2 text-[10px] bg-[#243D70] text-white px-1.5 py-0.5 rounded font-semibold">
                                Form Teacher
                              </span>
                            )}
                            <div className="text-[11px] text-[#5B6E88] font-mono mt-0.5">
                              Subjects: {ac.subjectIds.join(', ') || 'No subject selected'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveClassAssignment(ac.classId)}
                            className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                            title="Remove class allocation"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add Allocation Mini Form */}
                  <div className="p-3 bg-[#F0F6FC] border border-[#E5EDF7] rounded-md space-y-2">
                    <span className="font-bold text-[11px] text-[#243D70] block">Add Class Allocation:</span>
                    {classes.length === 0 ? (
                      <p className="text-[11px] text-[#5B6E88]">
                        No classes have been configured yet. Create classes first to assign teaching loads.
                      </p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-semibold text-[#5B6E88] block mb-0.5">Class / Stream</label>
                            <select
                              value={selectedAddClassId}
                              onChange={e => setSelectedAddClassId(e.target.value)}
                              className="w-full p-1.5 text-xs bg-white border border-[#E5EDF7] rounded"
                            >
                              {classes.map(c => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[10px] font-semibold text-[#5B6E88] block mb-0.5">Role in Class</label>
                            <label className="flex items-center gap-2 mt-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isClassTeacherCheckbox}
                                onChange={e => setIsClassTeacherCheckbox(e.target.checked)}
                                className="rounded border-[#E5EDF7] text-[#243D70]"
                              />
                              <span className="text-xs text-[#26344A]">Designated Form Teacher</span>
                            </label>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-semibold text-[#5B6E88] block mb-1">
                            Select Teaching Subjects in this Class:
                          </label>
                          {subjects.length === 0 ? (
                            <p className="text-[11px] text-[#5B6E88]">No subjects configured yet.</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                              {subjects.map(s => {
                                const isSelected = selectedAddSubjectIds.includes(s.id);
                                return (
                                  <button
                                    type="button"
                                    key={s.id}
                                    onClick={() => {
                                      if (isSelected) {
                                        setSelectedAddSubjectIds(selectedAddSubjectIds.filter(id => id !== s.id));
                                      } else {
                                        setSelectedAddSubjectIds([...selectedAddSubjectIds, s.id]);
                                      }
                                    }}
                                    className={`px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer transition-colors ${
                                      isSelected
                                        ? 'bg-[#243D70] text-white border-[#243D70]'
                                        : 'bg-white text-[#26344A] border-[#E5EDF7] hover:border-[#79B9ED]'
                                    }`}
                                  >
                                    {s.name}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={handleAddClassAssignment}
                          className="w-full mt-1 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#79B9ED] rounded hover:bg-[#F9FBFE] cursor-pointer"
                        >
                          + Allocate Class to Staff Member
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Modal Buttons */}
              <div className="pt-3 border-t border-[#E5EDF7] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6E88] hover:text-[#26344A] bg-white border border-[#E5EDF7] rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Processing...'
                    : editingStaff
                    ? 'Save Profile Changes'
                    : 'Confirm Registration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Password Reset Modal */}
      {resetTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-[#E5EDF7] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
              <div>
                <h3 className="text-base font-bold text-[#243D70]">Reset Staff Password</h3>
                <p className="text-xs text-[#5B6E88]">
                  {resetTarget.fullName} ({resetTarget.username || resetTarget.staffId})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="text-[#5B6E88] hover:text-[#26344A] p-1 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmPasswordReset} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#243D70] mb-1">New Temporary Password *</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={resetPasswordInput}
                  onChange={e => setResetPasswordInput(e.target.value)}
                  placeholder="Minimum 10 characters"
                  className="w-full p-2.5 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-[#26344A]">
                <input
                  type="checkbox"
                  checked={resetRequireChange}
                  onChange={e => setResetRequireChange(e.target.checked)}
                  className="rounded border-[#E5EDF7] text-[#243D70]"
                />
                <span>Require password change on next sign in</span>
              </label>

              <div className="pt-2 border-t border-[#E5EDF7] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6E88] bg-white border border-[#E5EDF7] rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md cursor-pointer disabled:opacity-60"
                >
                  {isResetting ? 'Updating...' : 'Apply Password Reset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

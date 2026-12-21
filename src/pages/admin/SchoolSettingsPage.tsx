import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { portalService } from '../../services/api/portalService';
import { SchoolSettings } from '../../types';
import { Save } from 'lucide-react';

export const SchoolSettingsPage: React.FC = () => {
  const { showToast, refreshPortal } = usePortal();
  const currentSettings = portalService.getSchoolSettings();
  const [formData, setFormData] = useState<SchoolSettings>(currentSettings);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const res = await portalService.updateSchoolSettingsAsync(formData);
      if (!res.success) {
        showToast(res.error || 'Unable to update school settings.', 'error');
        return;
      }
      refreshPortal();
      showToast('School profile and official credential settings updated.', 'success');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Official School Profile & Registry Settings</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Configure the institutional parameters printed on official ZIMSEC-style report cards and parent documentation
        </p>
      </div>

      <div className="bg-white border border-[#E5EDF7] rounded-lg p-6 shadow-sm">
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Official School Name:
              </label>
              <input
                type="text"
                required
                value={formData.schoolName}
                onChange={e => setFormData({ ...formData, schoolName: e.target.value })}
                placeholder="Enter official school name"
                className="w-full p-2.5 font-bold border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#243D70]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                School Motto:
              </label>
              <input
                type="text"
                value={formData.schoolMotto}
                onChange={e => setFormData({ ...formData, schoolMotto: e.target.value })}
                placeholder="Enter school motto"
                className="w-full p-2.5 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
              Physical Campus Address:
            </label>
            <input
              type="text"
              value={formData.schoolAddress}
              onChange={e => setFormData({ ...formData, schoolAddress: e.target.value })}
              placeholder="Enter physical campus address"
              className="w-full p-2.5 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Telephone Contact:
              </label>
              <input
                type="text"
                value={formData.schoolPhone}
                onChange={e => setFormData({ ...formData, schoolPhone: e.target.value })}
                placeholder="Enter school telephone"
                className="w-full p-2.5 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Official Email:
              </label>
              <input
                type="email"
                value={formData.schoolEmail}
                onChange={e => setFormData({ ...formData, schoolEmail: e.target.value })}
                placeholder="Enter official school email"
                className="w-full p-2.5 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#E5EDF7]">
            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Headteacher Name:
              </label>
              <input
                type="text"
                value={formData.headteacherName}
                onChange={e => setFormData({ ...formData, headteacherName: e.target.value })}
                placeholder="Enter headteacher full name"
                className="w-full p-2.5 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Official Reg Number:
              </label>
              <input
                type="text"
                value={formData.officialRegNumber}
                onChange={e => setFormData({ ...formData, officialRegNumber: e.target.value })}
                placeholder="Ministry registration number"
                className="w-full p-2.5 font-mono border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#243D70] uppercase tracking-wider mb-1">
                Exam Centre Code:
              </label>
              <input
                type="text"
                value={formData.examCentreNumber}
                onChange={e => setFormData({ ...formData, examCentreNumber: e.target.value })}
                placeholder="Examination centre code"
                className="w-full p-2.5 font-mono border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
              />
            </div>
          </div>

          <div className="pt-4 flex justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 text-xs font-bold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving Settings...' : 'Save Official Settings'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

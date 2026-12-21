import React, { useState } from 'react';
import { portalService } from '../../services/api/portalService';
import { ShieldAlert, Search } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';

export const AuditLogsPage: React.FC = () => {
  const auditLogs = portalService.getAuditLogs();
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  const filtered = auditLogs.filter(log => {
    const matchesSearch =
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.userName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.details.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = roleFilter === 'all' || log.userRole === roleFilter;
    return matchesSearch && matchesRole;
  });

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Comprehensive Security & Moderation Audit Trail</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Tamper-evident chronological record of all administrative operations, mark submissions, approvals, and PIN resets
        </p>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full sm:w-72">
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search by action, user, or detail..."
            className="w-full pl-9 pr-3 py-2 border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] text-[#26344A]"
          />
          <Search className="w-4 h-4 text-[#5B6E88] absolute left-3 top-2.5" />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="font-semibold text-[#5B6E88]">Filter Role:</span>
          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
            className="px-3 py-1.5 font-semibold text-[#243D70] bg-white border border-[#E5EDF7] rounded-md focus:outline-none focus:border-[#79B9ED] cursor-pointer"
          >
            <option value="all">All Roles ({auditLogs.length})</option>
            <option value="admin">Administrator</option>
            <option value="headteacher">Headteacher</option>
            <option value="teacher">Class Teacher</option>
            <option value="parent">Parent / Learner</option>
          </select>
        </div>
      </div>

      {/* Audit Logs Table */}
      <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={ShieldAlert}
              title={auditLogs.length === 0 ? 'No Audit Events Recorded' : 'No Matching Audit Events'}
              description={
                auditLogs.length === 0
                  ? 'Security events, mark submissions, approvals, and administrative updates will appear in this audit trail.'
                  : 'No audit log entries match the selected search term or role filter.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4 w-40">Timestamp</th>
                  <th className="py-2.5 px-4">Event Action</th>
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-4">Audit Details</th>
                  <th className="py-2.5 px-4 text-right">Log ID</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(log => (
                  <tr key={log.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-mono text-[11px] text-[#5B6E88] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-bold text-[#243D70]">
                      {log.action.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#26344A]">{log.userName}</td>
                    <td className="py-3 px-3 uppercase text-[10px] font-bold text-[#5B6E88]">{log.userRole}</td>
                    <td className="py-3 px-4 text-[#26344A] text-xs max-w-md">{log.details}</td>
                    <td className="py-3 px-4 text-right font-mono text-[11px] text-[#5B6E88]">{log.id}</td>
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

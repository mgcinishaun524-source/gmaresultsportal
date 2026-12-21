import React from 'react';
import { portalService } from '../../services/api/portalService';
import { EmptyState } from '../../components/common/EmptyState';
import { History } from 'lucide-react';

export const ApprovalHistoryPage: React.FC = () => {
  const auditLogs = portalService.getAuditLogs().filter(
    l =>
      l.userRole === 'headteacher' ||
      l.action.includes('APPROVED') ||
      l.action.includes('REJECTED') ||
      l.action.includes('CORRECTION')
  );

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-[#E5EDF7]">
        <h1 className="text-xl font-bold text-[#243D70]">Headteacher Approval History & Moderation Log</h1>
        <p className="text-xs text-[#5B6E88] mt-0.5">
          Auditable log of executive endorsements, batch releases, and mark correction authorisations
        </p>
      </div>

      {auditLogs.length === 0 ? (
        <EmptyState
          icon={History}
          title="No Approval History Recorded"
          description="Executive approvals, returned submissions, and authorized mark corrections will be logged here automatically."
        />
      ) : (
        <div className="bg-white border border-[#E5EDF7] rounded-lg shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E5EDF7] bg-[#F9FBFE] text-[#5B6E88] text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Officer</th>
                  <th className="py-2.5 px-4">Details & Target Subject</th>
                  <th className="py-2.5 px-4 text-right">Verification Code</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map(log => (
                  <tr key={log.id} className="border-b border-[#E5EDF7] hover:bg-[#F9FBFE] transition-colors">
                    <td className="py-3 px-4 font-mono text-[11px] text-[#5B6E88] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold text-xs text-[#243D70]">
                        {log.action.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#26344A] font-semibold">{log.userName}</td>
                    <td className="py-3 px-4 text-xs text-[#5B6E88] max-w-md">{log.details}</td>
                    <td className="py-3 px-4 text-right font-mono text-[11px] text-[#5B6E88]">
                      {log.id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

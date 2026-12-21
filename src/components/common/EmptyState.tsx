import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="bg-[#FFFFFF] border border-[#E5EDF7] rounded-lg p-8 sm:p-10 text-center space-y-3">
      <div className="w-10 h-10 rounded-lg bg-[#F9FBFE] border border-[#E5EDF7] text-[#243D70] flex items-center justify-center mx-auto">
        <Icon className="w-5 h-5 text-[#79B9ED]" />
      </div>
      <div className="space-y-1 max-w-md mx-auto">
        <h3 className="text-sm font-bold text-[#243D70]">{title}</h3>
        <p className="text-xs text-[#5B6E88] leading-relaxed">{description}</p>
      </div>
      {actionLabel && onAction && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#243D70] hover:bg-[#1B2F57] rounded-md transition-colors cursor-pointer"
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
};

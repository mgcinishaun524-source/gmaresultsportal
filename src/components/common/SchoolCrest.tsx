import React from 'react';

interface SchoolCrestProps {
  className?: string;
  size?: number;
  variant?: 'full' | 'shield-only' | 'monochrome';
}

export const SchoolCrest: React.FC<SchoolCrestProps> = ({
  className = '',
  size = 48,
  variant = 'full'
}) => {
  return (
    <div className={`inline-flex items-center gap-3 shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-label="Growing Minds Academy Crest"
      >
        {/* Outer Shield Outline */}
        <path
          d="M60 6C82 6 104 16 104 36C104 74 76 104 60 114C44 104 16 74 16 36C16 16 38 6 60 6Z"
          fill="#243D70"
          stroke="#79B9ED"
          strokeWidth="3.5"
        />

        {/* Inner Shield Inset */}
        <path
          d="M60 12C79 12 98 21 98 38C98 71 73 97 60 106C47 97 22 71 22 38C22 21 41 12 60 12Z"
          fill="#FFFFFF"
        />

        {/* Top Half Divider / Chevron in Sky Blue */}
        <path
          d="M26 44L60 26L94 44L60 62L26 44Z"
          fill="#E5EDF7"
          stroke="#79B9ED"
          strokeWidth="1.5"
        />

        {/* Tree of Growth / Seedling */}
        <path
          d="M60 28V52M60 38C55 35 48 37 47 43C52 44 58 41 60 38ZM60 35C65 32 72 34 73 40C68 41 62 38 60 35Z"
          stroke="#243D70"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Open Book of Knowledge */}
        <path
          d="M38 72C46 69 54 70 60 74C66 70 74 69 82 72V90C74 87 66 88 60 92C54 88 46 87 38 90V72Z"
          fill="#243D70"
        />
        <path
          d="M60 74V92"
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />
        <path
          d="M44 76C48 75 52 75 56 77M44 81C48 80 52 80 56 82M64 77C68 75 72 75 76 76M64 82C68 80 72 80 76 81"
          stroke="#79B9ED"
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Star of Excellence */}
        <polygon
          points="60,18 62,23 67,23 63,26 65,31 60,28 55,31 57,26 53,23 58,23"
          fill="#F59E0B"
        />
      </svg>

      {variant === 'full' && (
        <div className="flex flex-col">
          <span className="font-bold text-[#243D70] tracking-tight leading-tight text-base uppercase font-sans">
            Growing Minds
          </span>
          <span className="text-xs font-semibold text-[#79B9ED] uppercase tracking-widest leading-none">
            Academy
          </span>
        </div>
      )}
    </div>
  );
};

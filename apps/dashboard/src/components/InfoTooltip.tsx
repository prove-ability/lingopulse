import { useState } from 'react';

interface InfoTooltipProps {
  text: string;
}

/**
 * Lightweight hover/click tooltip (`?`) to explain technical concepts to first-time users
 * without cluttering the main dashboard layout.
 */
export function InfoTooltip({ text }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="도움말"
        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-600 text-[10px] font-bold text-slate-400 hover:border-indigo-400 hover:text-indigo-300"
      >
        ?
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left text-[11px] font-normal leading-relaxed text-slate-200 shadow-xl"
        >
          {text}
        </span>
      )}
    </span>
  );
}

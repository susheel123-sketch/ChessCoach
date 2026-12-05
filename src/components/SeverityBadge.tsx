import React from 'react';
import type { MistakeCategory, MistakeSeverity } from '../types/chess';
import { CATEGORY_LABELS } from '../analysis/gameRunner';

export const SEVERITY_STYLES: Record<
  MistakeSeverity,
  { symbol: string; label: string; pillClass: string; boardBg: string; borderClass: string }
> = {
  inaccuracy: {
    symbol: '?!',
    label: 'Inaccuracy',
    pillClass: 'bg-sky-100 text-sky-800 border-sky-200',
    boardBg: 'bg-sky-500',
    borderClass: 'border-sky-300 bg-sky-50/70',
  },
  mistake: {
    symbol: '?',
    label: 'Mistake',
    pillClass: 'bg-amber-100 text-amber-800 border-amber-200',
    boardBg: 'bg-amber-500',
    borderClass: 'border-amber-300 bg-amber-50/70',
  },
  blunder: {
    symbol: '??',
    label: 'Blunder',
    pillClass: 'bg-rose-100 text-rose-800 border-rose-200',
    boardBg: 'bg-rose-600',
    borderClass: 'border-rose-300 bg-rose-50/70',
  },
};

export const SeverityBadge: React.FC<{ severity: MistakeSeverity; compact?: boolean }> = ({
  severity,
  compact = false,
}) => {
  const s = SEVERITY_STYLES[severity];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${s.pillClass}`}
    >
      <span className="font-extrabold">{s.symbol}</span>
      {!compact && <span>{s.label}</span>}
    </span>
  );
};

export const CategoryBadge: React.FC<{ category: MistakeCategory }> = ({ category }) => {
  return (
    <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
      {CATEGORY_LABELS[category]}
    </span>
  );
};

import React from 'react';
import type { MistakeCategory, MistakeSeverity, MoveQuality } from '../types/chess';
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

/** Chess.com-style labels for every move (board badge, move list, summary). */
export const QUALITY_STYLES: Record<
  MoveQuality,
  { symbol: string; label: string; boardBg: string; textClass: string }
> = {
  brilliant: { symbol: '!!', label: 'Brilliant', boardBg: 'bg-[#1d9e8f]', textClass: 'text-[#13796d]' },
  best: { symbol: '★', label: 'Best', boardBg: 'bg-[#5f9136]', textClass: 'text-[#4a7429]' },
  excellent: { symbol: '✓', label: 'Excellent', boardBg: 'bg-[#7fa344]', textClass: 'text-[#5f7e2e]' },
  good: { symbol: '✓', label: 'Good', boardBg: 'bg-[#8f9a78]', textClass: 'text-[#6c7558]' },
  inaccuracy: { symbol: '?!', label: 'Inaccuracy', boardBg: 'bg-sky-500', textClass: 'text-sky-700' },
  mistake: { symbol: '?', label: 'Mistake', boardBg: 'bg-amber-500', textClass: 'text-amber-700' },
  miss: { symbol: '✗', label: 'Miss', boardBg: 'bg-[#c4573f]', textClass: 'text-[#a3432e]' },
  blunder: { symbol: '??', label: 'Blunder', boardBg: 'bg-rose-600', textClass: 'text-rose-700' },
};

export const QUALITY_ORDER: MoveQuality[] = [
  'brilliant',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

/** Labels worth flagging in the move list (good/best/excellent would just be noise). */
export const NOTABLE_QUALITIES = new Set<MoveQuality>(['brilliant', 'inaccuracy', 'mistake', 'miss', 'blunder']);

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

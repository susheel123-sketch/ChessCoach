import React, { useMemo, useState } from 'react';
import { ChevronDown, Lightbulb } from 'lucide-react';
import { planGuidelines } from '../analysis/positionIdeas';

interface IdeasPanelProps {
  fen: string;
}

/** Short guidelines to help you make your own plan in this position. */
export const IdeasPanel: React.FC<IdeasPanelProps> = ({ fen }) => {
  const guidelines = useMemo(() => {
    try {
      return planGuidelines(fen);
    } catch {
      return null;
    }
  }, [fen]);
  const [open, setOpen] = useState(true);

  if (!guidelines) return null;

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 text-sm font-bold text-stone-900">
          <Lightbulb className="h-4 w-4 text-amber-700" />
          Make your own plan
        </span>
        <ChevronDown className={`h-4 w-4 text-stone-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-stone-800">
          {guidelines.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      )}
    </section>
  );
};

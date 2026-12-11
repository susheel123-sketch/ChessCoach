import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Lightbulb, MinusCircle } from 'lucide-react';
import { findIdeas, suggestedIdea } from '../analysis/positionIdeas';

interface IdeasPanelProps {
  fen: string;
}

/** Walks through the questions a player should ask about this position, and shows the answers. */
export const IdeasPanel: React.FC<IdeasPanelProps> = ({ fen }) => {
  const checks = useMemo(() => {
    try {
      return findIdeas(fen);
    } catch {
      return null;
    }
  }, [fen]);
  const [open, setOpen] = useState(true);

  if (!checks) return null;
  const suggested = suggestedIdea(checks);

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
          Find an idea in this position
        </span>
        <ChevronDown className={`h-4 w-4 text-stone-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-relaxed text-stone-600">
            Ask these questions in order. The first "Yes" with example moves is usually your plan for this move.
          </p>

          <div className="rounded-xl border border-amber-300 bg-white p-3">
            {suggested ? (
              <>
                <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Suggested idea</p>
                <p className="mt-1 text-sm text-stone-900">{suggested.question}</p>
                <p className="mt-1 text-sm text-stone-700">{suggested.answer}</p>
                <p className="mt-2 text-xs text-stone-500">Example moves: <span className="font-mono text-stone-800">{suggested.examples.join('  ')}</span></p>
              </>
            ) : (
              <p className="text-sm text-stone-700">No clear idea stands out here. Look at the engine lines above for the best move.</p>
            )}
          </div>

          <ol className="space-y-2">
            {checks.map((c, i) => (
              <li key={c.id} className="rounded-xl border border-stone-200 bg-white p-3">
                <div className="flex items-start gap-2">
                  {c.found ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  ) : (
                    <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-stone-900">
                      {i + 1}. {c.question}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-stone-700">{c.answer}</p>
                    {c.examples.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {c.examples.map((san) => (
                          <span key={san} className="rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-800">
                            {san}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
};

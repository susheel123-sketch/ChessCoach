import React, { useMemo, useState } from 'react';
import type { Color } from 'chess.js';
import { AlertTriangle, ChevronDown, Lightbulb } from 'lucide-react';
import { buildPlan, evalInWords } from '../analysis/positionIdeas';
import { planFromLine } from '../analysis/movePlan';
import type { LiveLine } from '../engine/liveAnalysisEngine';

interface IdeasPanelProps {
  fen: string;
  /** The side you played in this game: the plan is always for you. */
  userColor: Color;
  /** Live engine lines for this position, if the engine is on. */
  lines?: LiveLine[] | null;
}

/** Below this depth the engine's line still changes a lot, so the plan is marked as provisional. */
const SETTLED_DEPTH = 12;

/** Your plan for the next few moves: a goal, then each of your moves in a few words. */
export const IdeasPanel: React.FC<IdeasPanelProps> = ({ fen, userColor, lines }) => {
  const [open, setOpen] = useState(true);

  const position = useMemo(() => {
    try {
      return buildPlan(fen, userColor);
    } catch {
      return null;
    }
  }, [fen, userColor]);

  const best = lines?.find((l) => l.multipv === 1) ?? null;
  const plan = useMemo(() => (best ? planFromLine(fen, best.pvUci, userColor, 5) : null), [best, fen, userColor]);

  if (!position) return null;
  const myTurn = position.toMove === userColor;
  const verdict = best ? evalInWords(best.eval.cp, best.eval.mate, userColor) : '';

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
          Your plan
          <span className="text-xs font-normal text-stone-500">
            {userColor === 'w' ? 'White' : 'Black'} · {myTurn ? 'your move' : 'their move'}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 text-stone-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-3 space-y-3 text-sm">
          {position.urgent.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
              {position.urgent.map((u) => (
                <li key={u.title} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="font-semibold">{u.title}</span>
                </li>
              ))}
            </ul>
          )}

          {plan ? (
            <>
              <p className="font-semibold text-stone-900">{plan.goal}</p>
              <ol className="space-y-1">
                {plan.steps.map((s, i) => (
                  <li key={`${i}-${s.san}`} className="flex items-baseline gap-3">
                    <span className="w-24 shrink-0 font-mono text-sm font-bold text-stone-900">
                      <span className="font-normal text-stone-400">{s.moveNo}</span> {s.san}
                    </span>
                    <span className="text-stone-700">{s.purpose}</span>
                  </li>
                ))}
              </ol>
              <p className="text-xs text-stone-500">
                {!myTurn && 'After their expected reply. '}
                {verdict}
                {best && best.depth < SETTLED_DEPTH ? ' Still thinking, the plan may change.' : ''}
              </p>
            </>
          ) : position.plan.length > 0 ? (
            <>
              <ol className="list-decimal space-y-1 pl-5 font-semibold text-stone-900">
                {position.plan.map((p) => (
                  <li key={p.title}>{p.title}</li>
                ))}
              </ol>
              <p className="text-xs text-stone-500">Turn on Analysis above to get a move-by-move plan.</p>
            </>
          ) : (
            <p className="text-stone-600">{position.summary}</p>
          )}
        </div>
      )}
    </section>
  );
};

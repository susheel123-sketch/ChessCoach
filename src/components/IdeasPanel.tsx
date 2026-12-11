import React, { useMemo, useState } from 'react';
import { Chess, type Color } from 'chess.js';
import { AlertTriangle, ChevronDown, Cpu, Lightbulb } from 'lucide-react';
import { buildPlan, evalInWords, type PlanPoint } from '../analysis/positionIdeas';
import { explainMove } from '../analysis/moveReasons';
import { pvToMoves } from '../analysis/pvFormat';
import type { LiveLine } from '../engine/liveAnalysisEngine';

interface IdeasPanelProps {
  fen: string;
  /** The side you played in this game: the plan is always for you. */
  userColor: Color;
  /** Live engine lines for this position, if the engine is on. */
  lines?: LiveLine[] | null;
}

const PHASE_STYLE = {
  opening: 'bg-sky-100 text-sky-900',
  middlegame: 'bg-violet-100 text-violet-900',
  endgame: 'bg-emerald-100 text-emerald-900',
} as const;

function Point({ point, index }: { point: PlanPoint; index?: number }) {
  return (
    <li className="flex gap-3">
      {index !== undefined && (
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-700 text-[11px] font-bold text-white">
          {index + 1}
        </span>
      )}
      <div className="min-w-0">
        <p className="font-semibold text-stone-900">{point.title}</p>
        <p className="text-stone-700">{point.why}</p>
        {point.how && <p className="mt-0.5 text-stone-600">{point.how}</p>}
      </div>
    </li>
  );
}

/** Plan for this position: what matters here for you, in order, and why. */
export const IdeasPanel: React.FC<IdeasPanelProps> = ({ fen, userColor, lines }) => {
  const plan = useMemo(() => {
    try {
      return buildPlan(fen, userColor);
    } catch {
      return null;
    }
  }, [fen, userColor]);
  const [open, setOpen] = useState(true);
  // Think first: the engine's idea is shown only for the position where you asked for it.
  const [engineShownFor, setEngineShownFor] = useState<string | null>(null);
  const showEngine = engineShownFor === fen;

  const engineIdea = useMemo(() => {
    const best = lines?.find((l) => l.multipv === 1);
    if (!best || best.pvUci.length === 0 || !plan) return null;
    const moves = pvToMoves(fen, best.pvUci, 6);
    if (moves.length === 0) return null;
    const firstSan = sanFromUci(fen, best.pvUci[0]);
    const firstWhy = firstSan ? explainMove(fen, firstSan) : [];
    return {
      line: moves.map((m) => `${m.number ?? ''}${m.number ? ' ' : ''}${m.san}`).join(' '),
      first: moves[0].san,
      firstWhy,
      verdict: evalInWords(best.eval.cp, best.eval.mate, userColor),
      depth: best.depth,
    };
  }, [lines, fen, plan, userColor]);

  if (!plan) return null;
  const myTurn = plan.toMove === userColor;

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
          Plan for this position
        </span>
        <ChevronDown className={`h-4 w-4 text-stone-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-3 space-y-3 text-sm leading-relaxed">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2 py-0.5 font-semibold ${PHASE_STYLE[plan.phase]}`}>{plan.phase}</span>
            <span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold text-stone-700">
              You are {userColor === 'w' ? 'White' : 'Black'}
            </span>
            <span className="text-stone-600">{plan.summary}</span>
          </div>

          {plan.urgent.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-800">
                <AlertTriangle className="h-3.5 w-3.5" /> First, look at this
              </p>
              <ul className="space-y-2">
                {plan.urgent.map((p) => (
                  <Point key={p.title} point={p} />
                ))}
              </ul>
            </div>
          )}

          {plan.plan.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-stone-500">
                {plan.urgent.length > 0 ? 'Then, your plan' : 'Your plan, in order'}
              </p>
              <ol className="space-y-3">
                {plan.plan.map((p, i) => (
                  <Point key={p.title} point={p} index={i} />
                ))}
              </ol>
            </div>
          )}

          <p className="rounded-lg bg-white/70 px-3 py-2 text-xs text-stone-600">
            Before every move: <strong>what does their last move threaten?</strong> And after your move,{' '}
            <strong>is any of your pieces left loose?</strong>
          </p>

          {engineIdea && (
            <div className="border-t border-amber-200 pt-3">
              {!showEngine ? (
                <button
                  type="button"
                  onClick={() => setEngineShownFor(fen)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {myTurn ? 'Made your choice? Check it against the engine' : "Show what your opponent's best move is"}
                </button>
              ) : (
                <div className="space-y-1 text-stone-800">
                  <p className="text-xs font-bold uppercase tracking-wide text-stone-500">
                    {myTurn ? "The engine's choice" : "Your opponent's best move"} · depth {engineIdea.depth}
                  </p>
                  <p>
                    <span className="font-mono font-bold">{engineIdea.first}</span>
                    {engineIdea.firstWhy.length > 0 && <span className="text-stone-600"> — {engineIdea.firstWhy.join('. ')}.</span>}
                  </p>
                  <p className="font-mono text-xs text-stone-500">{engineIdea.line}</p>
                  {engineIdea.verdict && <p className="text-xs text-stone-600">{engineIdea.verdict}</p>}
                  <p className="text-xs text-stone-500">
                    Compare it with the plan above. If they differ, ask why: the engine often sees a tactic first.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

/** Plain SAN ("Nf3") for a UCI move ("g1f3"), or '' if it isn't legal here. */
function sanFromUci(fen: string, uci: string): string {
  try {
    const chess = new Chess(fen);
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return '';
  }
}

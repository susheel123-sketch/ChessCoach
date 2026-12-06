import React from 'react';
import type { Color } from 'chess.js';
import type { EngineEval } from '../types/chess';
import { evalToWinPercent, formatEval } from '../analysis/chessHelpers';

interface EvalBarProps {
  evalData: EngineEval | null;
  orientation?: Color;
}

export const EvalBar: React.FC<EvalBarProps> = ({ evalData, orientation = 'w' }) => {
  const safeEval: EngineEval = evalData ?? { cp: 0, mate: null };
  const whitePct = evalToWinPercent(safeEval, 'w');
  const label = formatEval(safeEval);

  // For vertical bar: top corresponds to opposite of orientation
  const bottomIsWhite = orientation === 'w';
  const bottomPct = bottomIsWhite ? whitePct : 100 - whitePct;

  return (
    <>
      {/* Desktop vertical eval bar */}
      <div
        className="relative hidden w-7 shrink-0 self-stretch flex-col overflow-hidden rounded-xl bg-stone-800 shadow-xs ring-1 ring-black/15 sm:flex"
        title={`Evaluation: ${label}`}
      >
        <div
          className="w-full transition-all duration-300"
          style={{
            height: `${100 - bottomPct}%`,
            backgroundColor: bottomIsWhite ? '#262629' : '#fffdf8',
          }}
        />
        <div
          className="w-full transition-all duration-300"
          style={{
            height: `${bottomPct}%`,
            backgroundColor: bottomIsWhite ? '#fffdf8' : '#262629',
          }}
        />
        <span
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded px-0.5 text-[10px] font-bold tracking-tight ${
            whitePct >= 50
              ? `${bottomIsWhite ? 'bottom-1.5 text-stone-800' : 'top-1.5 text-stone-800'}`
              : `${bottomIsWhite ? 'top-1.5 text-stone-100' : 'bottom-1.5 text-stone-100'}`
          }`}
        >
          {label}
        </span>
      </div>

      {/* Mobile horizontal eval bar */}
      <div className="flex w-full items-center gap-2 sm:hidden">
        <span className="w-11 shrink-0 text-xs font-bold tabular-nums text-stone-700">
          {label}
        </span>
        <div className="relative h-3 flex-1 overflow-hidden rounded-full border border-stone-300 bg-stone-800">
          <div
            className="h-full bg-stone-50 transition-all duration-300"
            style={{ width: `${whitePct}%` }}
          />
        </div>
      </div>
    </>
  );
};

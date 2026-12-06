import React, { useMemo, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import type { LiveAnalysisState } from '../engine/liveAnalysisEngine';
import { formatLineEval, pvToMoves } from '../analysis/pvFormat';

interface EngineLinesPanelProps {
  fen: string;
  enabled: boolean;
  onToggle: () => void;
  analysis: LiveAnalysisState | null;
  /** Paused because full-game analysis is using the CPU. */
  paused?: boolean;
  /** Play the engine line up to and including move `index` on the board. */
  onPlayLine?: (pvUci: string[], index: number) => void;
  lineCount?: number;
}

export const EngineLinesPanel: React.FC<EngineLinesPanelProps> = ({
  fen,
  enabled,
  onToggle,
  analysis,
  paused = false,
  onPlayLine,
  lineCount = 3,
}) => {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  const rows = useMemo(
    () =>
      (analysis?.lines ?? []).slice(0, lineCount).map((line) => ({
        line,
        moves: pvToMoves(fen, line.pvUci),
      })),
    [analysis, fen, lineCount]
  );

  const searching = enabled && !paused && !analysis?.done;

  let status: React.ReactNode;
  if (!enabled) status = 'Off';
  else if (paused) status = 'Paused during game analysis';
  else if (analysis && analysis.lines.length === 0 && analysis.done) status = 'Game over';
  else
    status = (
      <>
        depth={analysis?.depth ?? 0}
        <span className="mx-1 text-stone-300">|</span>
        Stockfish 19 Lite
      </>
    );

  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-3 py-2">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={onToggle}
          className="inline-flex items-center gap-2 text-sm font-semibold text-stone-800"
        >
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
              enabled ? 'bg-emerald-600' : 'bg-stone-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                enabled ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </span>
          Analysis
        </button>
        <span className="flex items-center gap-1.5 truncate text-xs tabular-nums text-stone-500">
          {searching && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
          {status}
        </span>
      </div>

      {/* Lines */}
      {enabled && !paused && (
        <div className="divide-y divide-stone-100">
          {rows.length === 0 && !analysis?.done && (
            <div className="px-3 py-2.5 text-xs text-stone-400">Calculating…</div>
          )}
          {rows.map(({ line, moves }) => {
            const isOpen = Boolean(expanded[line.multipv]);
            const whiteBetter =
              line.eval.mate !== null ? line.eval.mate > 0 : (line.eval.cp ?? 0) >= 0;
            return (
              <div key={line.multipv} className="flex items-start gap-2 px-3 py-1.5">
                <span
                  className={`mt-0.5 w-14 shrink-0 rounded-md border px-1 py-0.5 text-center text-xs font-bold tabular-nums ${
                    whiteBetter
                      ? 'border-stone-300 bg-white text-stone-900'
                      : 'border-stone-800 bg-stone-800 text-white'
                  }`}
                >
                  {formatLineEval(line.eval)}
                </span>
                <div
                  className={`min-w-0 flex-1 text-[13px] leading-6 text-stone-700 ${
                    isOpen ? 'whitespace-normal break-words' : 'truncate'
                  }`}
                >
                  {moves.map((m, i) => (
                    <React.Fragment key={`${i}-${m.uci}`}>
                      {m.number && (
                        <span className="mr-0.5 font-semibold text-stone-500">{m.number}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => onPlayLine?.(line.pvUci, i)}
                        className={`mr-1.5 rounded px-0.5 hover:bg-emerald-100 hover:text-emerald-900 ${
                          i === 0 ? 'font-semibold text-stone-900' : ''
                        }`}
                        title="Play this line on the board up to here"
                      >
                        {m.san}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label={isOpen ? 'Collapse line' : 'Expand line'}
                  onClick={() =>
                    setExpanded((prev) => ({ ...prev, [line.multipv]: !prev[line.multipv] }))
                  }
                  className="mt-0.5 shrink-0 rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

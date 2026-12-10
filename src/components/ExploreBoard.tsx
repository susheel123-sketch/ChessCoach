import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Cpu, RotateCcw, X } from 'lucide-react';
import { Chess, type Square, type PieceSymbol } from 'chess.js';
import { getSharedEngine } from '../engine/stockfishEngine';
import { buildLineSteps } from '../analysis/lineSteps';
import { ChessBoard } from './ChessBoard';
import type { BoardThemeId } from './boardThemes';

const EXPLORE_DEPTH = 12;

interface ExploreBoardProps {
  startFen: string;
  theme: BoardThemeId;
  onClose: () => void;
}

interface EngineView {
  bestSan: string | null;
  line: string[];
  evalText: string;
}

function formatEval(cp: number | null, mate: number | null): string {
  if (mate !== null) return `Mate in ${Math.abs(mate)}${mate > 0 ? '' : ' (against)'}`;
  if (cp === null) return '—';
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

/** Free board: you move either side, and the engine shows its best line from every position. */
export const ExploreBoard: React.FC<ExploreBoardProps> = ({ startFen, theme, onClose }) => {
  // Positions visited, starting from startFen. Each entry is a FEN.
  const [fens, setFens] = useState<string[]>([startFen]);
  const [uciHistory, setUciHistory] = useState<string[]>([]);
  const [engine, setEngine] = useState<EngineView | null>(null);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fen = fens[fens.length - 1];
  const sideToMove = useMemo(() => (fen.split(' ')[1] === 'w' ? 'White' : 'Black'), [fen]);

  useEffect(() => {
    let cancelled = false;
    setThinking(true);
    setError(null);
    getSharedEngine()
      .evaluate(fen, EXPLORE_DEPTH)
      .then((res) => {
        if (cancelled) return;
        const bestUci = res.bestMoveUci && res.bestMoveUci.length >= 4 ? res.bestMoveUci : null;
        const steps = bestUci ? buildLineSteps(fen, res.pvUci.length ? res.pvUci : [bestUci]) : null;
        setEngine({
          bestSan: steps?.sans[0] ?? null,
          line: steps?.sans ?? [],
          evalText: formatEval(res.eval.cp, res.eval.mate),
        });
        setThinking(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError('The engine could not analyse this position.');
        setThinking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fen]);

  const playMove = (from: Square, to: Square, promotion?: PieceSymbol) => {
    const chess = new Chess(fen);
    let move;
    try {
      move = chess.move(promotion ? { from, to, promotion } : { from, to });
    } catch {
      return;
    }
    setFens((f) => [...f, chess.fen()]);
    setUciHistory((u) => [...u, `${move.from}${move.to}${move.promotion ?? ''}`]);
  };

  const playBestMove = () => {
    if (!engine?.bestSan) return;
    const chess = new Chess(fen);
    const move = chess.moves({ verbose: true }).find((m) => m.san === engine.bestSan);
    if (!move) return;
    setFens((f) => [...f, chess.fen()]);
    setUciHistory((u) => [...u, `${move.from}${move.to}${move.promotion ?? ''}`]);
  };

  const undo = () => {
    if (fens.length <= 1) return;
    setFens((f) => f.slice(0, -1));
    setUciHistory((u) => u.slice(0, -1));
  };

  const reset = () => {
    setFens([startFen]);
    setUciHistory([]);
  };

  const movesSoFar = useMemo(() => buildLineSteps(startFen, uciHistory).sans, [startFen, uciHistory]);

  return (
    <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-stone-900">Explore this position</p>
          <p className="text-xs text-stone-500">Move either side yourself. {sideToMove} to move.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close explore board" className="text-stone-400 hover:text-stone-900">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,320px)_1fr]">
        <div>
          <div className="mx-auto w-full max-w-[320px]">
            <ChessBoard fen={fen} interactive onUserMove={playMove} theme={theme} />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button type="button" onClick={undo} disabled={fens.length <= 1} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2 py-1 text-xs font-semibold disabled:opacity-40">
              <ChevronLeft className="h-3 w-3" /> Undo
            </button>
            <button type="button" onClick={reset} disabled={fens.length <= 1} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2 py-1 text-xs font-semibold disabled:opacity-40">
              <RotateCcw className="h-3 w-3" /> Back to start
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
            <p className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-stone-500">
              <Cpu className="h-3 w-3" /> Engine
            </p>
            {thinking && !engine ? (
              <p className="mt-1 text-sm text-stone-600">Analysing...</p>
            ) : error ? (
              <p className="mt-1 text-sm text-rose-700">{error}</p>
            ) : engine ? (
              <>
                <p className="mt-1 text-sm text-stone-800">
                  Best move: <strong>{engine.bestSan ?? 'none'}</strong> · Evaluation (White): <strong>{engine.evalText}</strong>
                </p>
                {engine.line.length > 0 && (
                  <p className="mt-1 font-mono text-xs leading-relaxed text-stone-700">{engine.line.join(' ')}</p>
                )}
                <button
                  type="button"
                  onClick={playBestMove}
                  disabled={!engine.bestSan || thinking}
                  className="mt-2 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-40"
                >
                  Play engine's move ({engine.bestSan ?? '—'})
                </button>
              </>
            ) : null}
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-stone-500">Your moves from here</p>
            <p className="mt-1 font-mono text-xs text-stone-700">{movesSoFar.length ? movesSoFar.join(' ') : 'No moves yet. Play on the board.'}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

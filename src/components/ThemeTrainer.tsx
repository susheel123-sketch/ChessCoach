import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { Eye, Lightbulb, RotateCcw, Shuffle, XCircle, CheckCircle2 } from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import type { BoardThemeId } from './boardThemes';
import {
  RATING_BANDS,
  THEME_PUZZLES,
  availableThemes,
  filterThemePuzzles,
  type ThemePuzzle,
} from '../analysis/themePuzzles';

interface ThemeTrainerProps {
  boardTheme: BoardThemeId;
}

type Status = 'playing' | 'wrong' | 'solved';

/** "mateIn2" -> "Mate in 2", "discoveredAttack" -> "Discovered attack" */
export function humanizeTheme(raw: string): string {
  const spaced = raw.replace(/([a-z])In(\d)/g, '$1 in $2').replace(/([a-z])([A-Z])/g, '$1 $2');
  const lower = spaced.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function pickRandom(list: ThemePuzzle[], avoidId: string | null): ThemePuzzle | null {
  if (list.length === 0) return null;
  const pool = list.length > 1 && avoidId ? list.filter((p) => p.id !== avoidId) : list;
  return pool[Math.floor(Math.random() * pool.length)];
}

function sideToMove(fen: string): Color {
  return fen.split(' ')[1] === 'w' ? 'w' : 'b';
}

export const ThemeTrainer: React.FC<ThemeTrainerProps> = ({ boardTheme }) => {
  const themes = useMemo(() => availableThemes(THEME_PUZZLES), []);
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [bandFilter, setBandFilter] = useState<string>('any');
  const [puzzle, setPuzzle] = useState<ThemePuzzle | null>(null);
  const [fen, setFen] = useState<string>('');
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Status>('playing');
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [hintSquare, setHintSquare] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [mistakes, setMistakes] = useState(0);
  const [pendingReply, setPendingReply] = useState(false);
  const timer = useRef<number | null>(null);

  const pool = useMemo(
    () => filterThemePuzzles(THEME_PUZZLES, themeFilter, bandFilter),
    [themeFilter, bandFilter]
  );

  const loadPuzzle = (p: ThemePuzzle | null) => {
    setPuzzle(p);
    setFen(p ? p.fen : '');
    setStep(0);
    setStatus('playing');
    setLastMove(null);
    setHintSquare(null);
    setRevealed(false);
    setMistakes(0);
    setPendingReply(false);
  };

  // Start with a random puzzle from the current filter.
  useEffect(() => {
    loadPuzzle(pickRandom(pool, null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeFilter, bandFilter]);

  // Play the opponent's reply after a short pause.
  useEffect(() => {
    if (!pendingReply || !puzzle) return;
    timer.current = window.setTimeout(() => {
      const uci = puzzle.solution[step];
      if (!uci) return;
      const chess = new Chess(fen);
      const move = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci[4] as PieceSymbol | undefined,
      });
      if (move) {
        setFen(chess.fen());
        setLastMove({ from: move.from, to: move.to });
        setStep(step + 1);
        if (step + 1 >= puzzle.solution.length) setStatus('solved');
      }
      setPendingReply(false);
    }, 500);
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingReply]);

  const expectedUci = puzzle && status === 'playing' && !pendingReply ? puzzle.solution[step] : undefined;

  const handleUserMove = (from: Square, to: Square, promotion?: PieceSymbol) => {
    if (!puzzle || status !== 'playing' || pendingReply) return;
    const uci = `${from}${to}${promotion ?? ''}`;
    if (uci === puzzle.solution[step]) {
      const chess = new Chess(fen);
      const move = chess.move({ from, to, promotion });
      if (!move) return;
      setFen(chess.fen());
      setLastMove({ from: move.from, to: move.to });
      setHintSquare(null);
      const next = step + 1;
      setStep(next);
      if (next >= puzzle.solution.length) {
        setStatus('solved');
      } else {
        setPendingReply(true);
      }
    } else {
      setMistakes((m) => m + 1);
      setStatus('wrong');
    }
  };

  const tryAgain = () => {
    setStatus('playing');
  };

  const showHint = () => {
    if (!expectedUci) return;
    setHintSquare(expectedUci.slice(0, 2));
  };

  const reveal = () => {
    if (!puzzle || status === 'solved') return;
    // Play out the rest of the line so the position is left correct.
    const chess = new Chess(fen);
    let lastFrom: string | null = null;
    let lastTo: string | null = null;
    for (let i = step; i < puzzle.solution.length; i++) {
      const uci = puzzle.solution[i];
      const move = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci[4] as PieceSymbol | undefined,
      });
      if (!move) break;
      lastFrom = move.from;
      lastTo = move.to;
    }
    setFen(chess.fen());
    if (lastFrom && lastTo) setLastMove({ from: lastFrom, to: lastTo });
    setStep(puzzle.solution.length);
    setRevealed(true);
    setStatus('solved');
    setPendingReply(false);
  };

  const next = () => loadPuzzle(pickRandom(pool, puzzle?.id ?? null));

  const highlightSquares: Record<string, string> = {};
  if (hintSquare) highlightSquares[hintSquare] = 'rgba(250, 204, 21, 0.55)';

  if (THEME_PUZZLES.length === 0) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
        <h2 className="text-lg font-semibold">Train by theme</h2>
        <p className="mt-2 text-sm">
          Theme puzzles are not loaded yet. The site owner needs to run the puzzle build script once
          (see the README), then the puzzles appear here.
        </p>
      </section>
    );
  }

  const humanSide = puzzle ? sideToMove(puzzle.fen) : 'w';
  const selectClass =
    'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          Theme
          <select className={selectClass} value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
            <option value="all">All themes</option>
            {themes.map((t) => (
              <option key={t} value={t}>
                {humanizeTheme(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          Rating
          <select className={selectClass} value={bandFilter} onChange={(e) => setBandFilter(e.target.value)}>
            {RATING_BANDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">{pool.length} puzzles</span>
      </div>

      {pool.length === 0 || !puzzle ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-600">
          No puzzles match this theme and rating. Try another choice.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-800 dark:text-slate-100">
                {humanSide === 'w' ? 'White' : 'Black'} to move
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Rating {puzzle.rating}</span>
            </div>
            <ChessBoard
              fen={fen}
              orientation={humanSide}
              interactive={status === 'playing' && !pendingReply && !revealed}
              onUserMove={handleUserMove}
              lastMove={lastMove}
              highlightSquares={highlightSquares}
              theme={boardTheme}
            />
            <div className="min-h-[2.5rem] text-sm">
              {status === 'playing' && !pendingReply && (
                <p className="text-slate-600 dark:text-slate-300">
                  {mistakes === 0 ? 'Find the best move.' : `Keep going. Mistakes so far: ${mistakes}.`}
                </p>
              )}
              {status === 'wrong' && (
                <p className="flex items-center gap-2 font-medium text-rose-600 dark:text-rose-400">
                  <XCircle className="h-4 w-4" /> Not the best move. Try again.
                </p>
              )}
              {status === 'solved' && (
                <p className="flex items-center gap-2 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  {revealed ? 'Solution shown.' : mistakes === 0 ? 'Solved first try.' : 'Solved.'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {status === 'playing' && (
                <>
                  <button type="button" onClick={showHint} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-600">
                    <Lightbulb className="h-4 w-4" /> Hint
                  </button>
                  <button type="button" onClick={reveal} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-600">
                    <Eye className="h-4 w-4" /> Show solution
                  </button>
                </>
              )}
              {status === 'wrong' && (
                <button type="button" onClick={tryAgain} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white dark:bg-slate-100 dark:text-slate-900">
                  <RotateCcw className="h-4 w-4" /> Try again
                </button>
              )}
              {status === 'solved' && (
                <button type="button" onClick={next} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white dark:bg-slate-100 dark:text-slate-900">
                  <Shuffle className="h-4 w-4" /> Next puzzle
                </button>
              )}
            </div>
            {puzzle.themes.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Themes: {puzzle.themes.map(humanizeTheme).join(', ')}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Chess, type Color } from 'chess.js';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Dumbbell,
  Eye,
  EyeOff,
  FlipVertical,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { AnalyzedGame, AnalyzedMove, GameRecord } from '../types/chess';
import { formatEval, uciToMoveObj } from '../analysis/chessHelpers';
import { ChessBoard, type BoardArrow, type BoardBadge } from './ChessBoard';
import { EvalBar } from './EvalBar';
import { CategoryBadge, SEVERITY_STYLES, SeverityBadge } from './SeverityBadge';

interface GameReviewViewProps {
  games: GameRecord[];
  selectedGame: GameRecord | null;
  analyzedMap: Record<string, AnalyzedGame>;
  isAnalyzing: boolean;
  onSelectGame: (gameId: string) => void;
  onAnalyzeSingle: (game: GameRecord) => void;
  onPracticeMistake: (puzzleId: string) => void;
  onBackToGames: () => void;
}

interface UnanalyzedMoveItem {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  isUserMove: boolean;
}

export const GameReviewView: React.FC<GameReviewViewProps> = ({
  games,
  selectedGame,
  analyzedMap,
  isAnalyzing,
  onSelectGame,
  onAnalyzeSingle,
  onPracticeMistake,
  onBackToGames,
}) => {
  const [ply, setPly] = useState<number>(0); // 0 = startpos, 1..N = after move N
  const [flipped, setFlipped] = useState(false);
  const [showBestArrow, setShowBestArrow] = useState(true);

  const game = selectedGame ?? games[0] ?? null;
  const analysis = game ? analyzedMap[game.id] ?? null : null;

  // Reset ply when game changes
  const [prevGameId, setPrevGameId] = useState<string | null>(game?.id ?? null);
  if ((game?.id ?? null) !== prevGameId) {
    setPrevGameId(game?.id ?? null);
    setPly(0);
    setFlipped(false);
  }

  // Fallback PGN replay when game is not analyzed yet
  const fallbackMoves = useMemo<UnanalyzedMoveItem[]>(() => {
    if (!game || analysis) return [];
    try {
      const ch = new Chess();
      ch.loadPgn(game.pgn);
      const hist = ch.history({ verbose: true });
      const replay = new Chess();
      return hist.map((mv, idx) => {
        const fenBefore = replay.fen();
        replay.move(mv);
        return {
          ply: idx + 1,
          moveNumber: Math.ceil((idx + 1) / 2),
          color: mv.color,
          san: mv.san,
          from: mv.from,
          to: mv.to,
          fenBefore,
          fenAfter: replay.fen(),
          isUserMove: mv.color === game.userColor,
        };
      });
    } catch {
      return [];
    }
  }, [game, analysis]);

  const totalPlies = analysis ? analysis.moves.length : fallbackMoves.length;
  const safePly = Math.max(0, Math.min(ply, totalPlies));

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPly((p) => Math.min(totalPlies, p + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setPly(totalPlies);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [totalPlies]);

  if (!game) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <p className="text-sm text-stone-600">
          Fetch your games or load demo games first to review them on the interactive board.
        </p>
        <button
          type="button"
          onClick={onBackToGames}
          className="mt-4 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Go to Games
        </button>
      </div>
    );
  }

  const orientation: Color = flipped
    ? game.userColor === 'w'
      ? 'b'
      : 'w'
    : game.userColor;

  const currentAnalyzedMove: AnalyzedMove | null =
    analysis && safePly > 0 ? analysis.moves[safePly - 1] : null;
  const currentFallbackMove: UnanalyzedMoveItem | null =
    !analysis && safePly > 0 ? fallbackMoves[safePly - 1] : null;

  const currentFen = currentAnalyzedMove
    ? currentAnalyzedMove.fenAfter
    : currentFallbackMove
    ? currentFallbackMove.fenAfter
    : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const lastMove = currentAnalyzedMove
    ? { from: currentAnalyzedMove.from, to: currentAnalyzedMove.to }
    : currentFallbackMove
    ? { from: currentFallbackMove.from, to: currentFallbackMove.to }
    : null;

  const currentEval = currentAnalyzedMove
    ? currentAnalyzedMove.evalAfter
    : analysis && analysis.moves.length > 0
    ? analysis.moves[0].evalBefore
    : { cp: 20, mate: null };

  // Build mistake indices (user mistakes only)
  const userMistakes = analysis
    ? analysis.moves.filter((m) => m.isUserMove && m.severity !== null)
    : [];

  const prevMistake = [...userMistakes].reverse().find((m) => m.ply < safePly) ?? null;
  const nextMistake = userMistakes.find((m) => m.ply > safePly) ?? null;

  // Build arrows & board badge when viewing a user mistake
  const arrows: BoardArrow[] = [];
  let badge: BoardBadge | null = null;
  if (currentAnalyzedMove && currentAnalyzedMove.severity) {
    const style = SEVERITY_STYLES[currentAnalyzedMove.severity];
    badge = {
      square: currentAnalyzedMove.to,
      label: style.symbol,
      bgClass: style.boardBg,
    };
    if (showBestArrow && currentAnalyzedMove.bestMoveUci) {
      const bestObj = uciToMoveObj(currentAnalyzedMove.bestMoveUci);
      if (bestObj && currentAnalyzedMove.bestMoveUci !== currentAnalyzedMove.uci) {
        arrows.push({ from: bestObj.from, to: bestObj.to, color: 'green' });
      }
    }
  }

  // Group moves into pairs for 2-column notation
  const moveRows: Array<{
    moveNumber: number;
    white?: AnalyzedMove | UnanalyzedMoveItem;
    black?: AnalyzedMove | UnanalyzedMoveItem;
  }> = [];

  const listToRender = analysis ? analysis.moves : fallbackMoves;
  for (let i = 0; i < listToRender.length; i += 2) {
    moveRows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: listToRender[i],
      black: listToRender[i + 1],
    });
  }

  return (
    <div className="space-y-4">
      {/* Top Game Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToGames}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Games
          </button>
          <select
            aria-label="Select game to review"
            value={game.id}
            onChange={(e) => onSelectGame(e.target.value)}
            className="max-w-[240px] truncate rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-800 sm:max-w-sm"
          >
            {games.map((g) => {
              const opp = g.userColor === 'w' ? g.black.username : g.white.username;
              const an = analyzedMap[g.id];
              return (
                <option key={g.id} value={g.id}>
                  vs {opp} ({g.result.toUpperCase()}) · {g.openingName}
                  {an ? ` · ${an.accuracy}%` : ''}
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {!analysis && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={() => onAnalyzeSingle(game)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Cpu className="h-3.5 w-3.5" />
              {isAnalyzing ? 'Analyzing...' : 'Analyze with Stockfish'}
            </button>
          )}
          {analysis && (
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
              Accuracy: {analysis.accuracy}%
            </span>
          )}
        </div>
      </div>

      {/* Main 2-column Board + Analysis layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Board + Eval + Controls */}
        <div className="space-y-3 lg:col-span-6">
          {/* Opponent banner */}
          <div className="flex items-center justify-between px-1 text-xs font-semibold text-stone-700">
            <div className="flex items-center gap-2">
              <span
                className={`h-3 w-3 rounded-full border border-stone-400 ${
                  orientation === 'w' ? 'bg-stone-900' : 'bg-white'
                }`}
              />
              <span>
                {orientation === 'w' ? game.black.username : game.white.username}
                {(orientation === 'w' ? game.black.rating : game.white.rating)
                  ? ` (${orientation === 'w' ? game.black.rating : game.white.rating})`
                  : ''}
              </span>
            </div>
            <span className="text-stone-400">{game.openingName}</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            {analysis && (
              <EvalBar evalData={currentEval} orientation={orientation} />
            )}
            <div className="mx-auto w-full max-w-[500px] flex-1">
              <ChessBoard
                fen={currentFen}
                orientation={orientation}
                lastMove={lastMove}
                arrows={arrows}
                badge={badge}
              />
            </div>
          </div>

          {/* User banner */}
          <div className="flex items-center justify-between px-1 text-xs font-semibold text-stone-700">
            <div className="flex items-center gap-2">
              <span
                className={`h-3 w-3 rounded-full border border-stone-400 ${
                  orientation === 'w' ? 'bg-white' : 'bg-stone-900'
                }`}
              />
              <span>
                {orientation === 'w' ? game.white.username : game.black.username}
                {(orientation === 'w' ? game.white.rating : game.black.rating)
                  ? ` (${orientation === 'w' ? game.white.rating : game.black.rating})`
                  : ''}
              </span>
            </div>
            <span className="text-stone-400">
              Move {safePly} / {totalPlies}
            </span>
          </div>

          {/* Playback & Mistake Jump Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-2.5 shadow-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="First move"
                onClick={() => setPly(0)}
                disabled={safePly === 0}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronFirst className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Previous move"
                onClick={() => setPly((p) => Math.max(0, p - 1))}
                disabled={safePly === 0}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next move"
                onClick={() => setPly((p) => Math.min(totalPlies, p + 1))}
                disabled={safePly >= totalPlies}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Last move"
                onClick={() => setPly(totalPlies)}
                disabled={safePly >= totalPlies}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronLast className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Flip board"
                onClick={() => setFlipped((f) => !f)}
                className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"
                title="Flip board"
              >
                <FlipVertical className="h-4 w-4" />
              </button>
            </div>

            {analysis && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!prevMistake}
                  onClick={() => prevMistake && setPly(prevMistake.ply)}
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-35"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                  Prev Mistake
                </button>
                <button
                  type="button"
                  disabled={!nextMistake}
                  onClick={() => nextMistake && setPly(nextMistake.ply)}
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-35"
                >
                  Next Mistake
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Coach Mistake Card + Jump Pills + Move List */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          {/* Coach Feedback Card */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            {!analysis ? (
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    Game not analyzed yet
                  </h3>
                  <p className="mt-1 text-xs text-stone-500">
                    Run Stockfish in your browser to label inaccuracies, mistakes, and blunders with plain-English explanations.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => onAnalyzeSingle(game)}
                  className="shrink-0 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  Analyze
                </button>
              </div>
            ) : currentAnalyzedMove && currentAnalyzedMove.severity ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={currentAnalyzedMove.severity} />
                    {currentAnalyzedMove.category && (
                      <CategoryBadge category={currentAnalyzedMove.category} />
                    )}
                    <span className="text-xs font-medium capitalize text-stone-400">
                      {currentAnalyzedMove.phase}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBestArrow((s) => !s)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-800"
                  >
                    {showBestArrow ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" /> Hide arrow
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" /> Show best arrow
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                      {currentAnalyzedMove.isUserMove ? 'You played' : 'Opponent played'}
                    </span>
                    <div className="mt-0.5 flex items-baseline justify-between">
                      <span className="text-base font-bold text-stone-900">
                        {currentAnalyzedMove.moveNumber}
                        {currentAnalyzedMove.color === 'w' ? '.' : '...'} {currentAnalyzedMove.san}
                      </span>
                      <span className="text-xs font-semibold text-rose-700">
                        {formatEval(currentAnalyzedMove.evalAfter)}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                      Best move
                    </span>
                    <div className="mt-0.5 flex items-baseline justify-between">
                      <span className="text-base font-bold text-emerald-950">
                        {currentAnalyzedMove.bestMoveSan}
                      </span>
                      <span className="text-xs font-semibold text-emerald-700">
                        {formatEval(currentAnalyzedMove.evalBefore)}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="rounded-xl bg-stone-50 px-3 py-2.5 text-sm leading-relaxed text-stone-800">
                  {currentAnalyzedMove.reason}
                </p>

                {currentAnalyzedMove.isUserMove &&
                  currentAnalyzedMove.bestMoveUci &&
                  currentAnalyzedMove.bestMoveUci !== currentAnalyzedMove.uci && (
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-xs text-stone-400">
                        Eval drop: -{(currentAnalyzedMove.cpLoss / 100).toFixed(2)} pawns
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onPracticeMistake(`${game.id}:${currentAnalyzedMove.ply}`)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                      >
                        <Dumbbell className="h-3.5 w-3.5" />
                        Practice this position
                      </button>
                    </div>
                  )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-bold text-stone-900">
                    {currentAnalyzedMove
                      ? `${currentAnalyzedMove.moveNumber}${
                          currentAnalyzedMove.color === 'w' ? '.' : '...'
                        } ${currentAnalyzedMove.san}`
                      : 'Starting position'}
                  </span>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {currentAnalyzedMove
                      ? 'Solid move — no significant evaluation drop.'
                      : 'Step forward or click any mistake below to inspect what went wrong.'}
                  </p>
                </div>
                <span className="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-bold tabular-nums text-stone-700">
                  Eval {formatEval(currentEval)}
                </span>
              </div>
            )}
          </div>

          {/* Quick Jump to Your Mistakes */}
          {analysis && (
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <div className="mb-2.5 flex items-center justify-between">
                <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  Your Mistakes ({userMistakes.length})
                </h4>
                <span className="text-[11px] text-stone-400">Tap to jump</span>
              </div>

              {userMistakes.length === 0 ? (
                <p className="text-xs text-emerald-700">
                  Clean game! No inaccuracies, mistakes, or blunders detected for you.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {userMistakes.map((m) => {
                    const style = SEVERITY_STYLES[m.severity!];
                    const active = safePly === m.ply;
                    return (
                      <button
                        key={m.ply}
                        type="button"
                        onClick={() => setPly(m.ply)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          active
                            ? 'ring-2 ring-stone-900 ring-offset-1 ' + style.pillClass
                            : style.pillClass + ' hover:brightness-95'
                        }`}
                      >
                        <span>
                          {m.moveNumber}
                          {m.color === 'w' ? '.' : '...'}
                          {m.san}
                        </span>
                        <span className="font-extrabold">{style.symbol}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Move List */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-600">
              Moves
            </h4>
            <div className="thin-scrollbar max-h-64 overflow-y-auto pr-1">
              <div className="grid grid-cols-[2.2rem_1fr_1fr] gap-y-1 text-xs">
                {moveRows.map((row) => (
                  <React.Fragment key={row.moveNumber}>
                    <div className="flex items-center font-medium text-stone-400">
                      {row.moveNumber}.
                    </div>
                    {[row.white, row.black].map((mv, idx) => {
                      if (!mv) return <div key={idx} />;
                      const sev = 'severity' in mv ? (mv as AnalyzedMove).severity : null;
                      const active = safePly === mv.ply;
                      const sym = sev ? SEVERITY_STYLES[sev].symbol : '';

                      return (
                        <button
                          key={mv.ply}
                          type="button"
                          onClick={() => setPly(mv.ply)}
                          className={`flex items-center justify-between rounded-md px-2 py-1 text-left font-medium transition ${
                            active
                              ? 'bg-emerald-700 font-bold text-white'
                              : mv.isUserMove && sev === 'blunder'
                              ? 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                              : mv.isUserMove && sev === 'mistake'
                              ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : mv.isUserMove && sev === 'inaccuracy'
                              ? 'bg-sky-50 text-sky-800 hover:bg-sky-100'
                              : 'text-stone-800 hover:bg-stone-100'
                          }`}
                        >
                          <span>{mv.san}</span>
                          {sym && (
                            <span
                              className={`ml-1 text-[10px] font-extrabold ${
                                active ? 'text-white' : ''
                              }`}
                            >
                              {sym}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

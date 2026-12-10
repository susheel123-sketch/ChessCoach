import React, { useEffect, useMemo, useState } from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Eye,
  Flame,
  Lightbulb,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  GamePhase,
  MistakeCategory,
  MistakeSeverity,
  PuzzleItem,
} from '../types/chess';
import { CATEGORY_LABELS } from '../analysis/gameRunner';
import { buildLineSteps, applyUci, puzzlePlan, type LineSteps } from '../analysis/lineSteps';
import { isDue, isLearned, getDailySet, markDailyDone, type ReviewMap } from '../storage/puzzleReview';
import { judgeUserMove } from '../analysis/puzzleJudge';
import { getSharedEngine } from '../engine/stockfishEngine';
import { ExploreBoard } from './ExploreBoard';
import { uciToMoveObj } from '../analysis/chessHelpers';
import { playChessSound, soundKindFromSan } from '../utils/soundEffects';
import type { BoardThemeId } from './boardThemes';
import { BoardThemePicker } from './BoardThemePicker';
import { ChessBoard, type BoardArrow, type BoardBadge } from './ChessBoard';
import { CategoryBadge, SeverityBadge } from './SeverityBadge';

interface PuzzleTrainerViewProps {
  puzzles: PuzzleItem[];
  reviewMap: ReviewMap;
  onAnswer: (puzzleId: string, correct: boolean) => void;
  initialPuzzleId: string | null;
  isAnalyzing: boolean;
  boardTheme: BoardThemeId;
  onChangeBoardTheme: (theme: BoardThemeId) => void;
  onAnalyzeAll: () => void;
  onOpenGame: (gameId: string) => void;
  onPlayFromPosition: (fen: string, userColor: Color, label: string) => void;
  totalGamesFetched: number;
  analyzedCount: number;
}

export const PuzzleTrainerView: React.FC<PuzzleTrainerViewProps> = ({
  puzzles,
  reviewMap,
  onAnswer,
  initialPuzzleId,
  isAnalyzing,
  boardTheme,
  onChangeBoardTheme,
  onAnalyzeAll,
  onOpenGame,
  onPlayFromPosition,
  totalGamesFetched,
  analyzedCount,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'all' | MistakeSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MistakeCategory>('all');
  const [phaseFilter, setPhaseFilter] = useState<'all' | GamePhase>('all');
  const [dueOnly, setDueOnly] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(initialPuzzleId);
  const [status, setStatus] = useState<'playing' | 'checking' | 'wrong' | 'solved' | 'revealed'>('playing');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [displayFen, setDisplayFen] = useState<string | null>(null);
  const [streak, setStreak] = useState(0);
  const [lineView, setLineView] = useState<'best' | 'punish' | null>(null);
  const [lineStep, setLineStep] = useState(0);
  // Moves played on the board from the puzzle position (UCI). Even length = your turn.
  const [history, setHistory] = useState<string[]>([]);
  // Engine's reply after a move that differs from the stored line.
  const [replyUci, setReplyUci] = useState<string | null>(null);
  const [missed, setMissed] = useState(false);
  const [todayOnly, setTodayOnly] = useState(false);
  // After solving, you can keep playing from the final position; the engine answers.
  const [playOn, setPlayOn] = useState(false);
  // Free exploration board, opened from the current puzzle position.
  const [exploreFen, setExploreFen] = useState<string | null>(null);
  const [dailyVersion, setDailyVersion] = useState(0);

  // Sync if caller passes a new initialPuzzleId
  const [prevInitialId, setPrevInitialId] = useState<string | null>(initialPuzzleId);
  if (initialPuzzleId !== prevInitialId) {
    setPrevInitialId(initialPuzzleId);
    if (initialPuzzleId) {
      setSelectedId(initialPuzzleId);
      setStatus('playing');
      setFeedback(null);
      setHintLevel(0);
      setDisplayFen(null);
    }
  }

  const daily = useMemo(() => getDailySet(puzzles, reviewMap), [puzzles, dailyVersion]);
  const dailyDoneCount = daily.done.length;

  const filteredPuzzles = useMemo(() => {
    return puzzles.filter((p) => {
      if (severityFilter !== 'all' && p.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (phaseFilter !== 'all' && p.phase !== phaseFilter) return false;
      // Keep the puzzle on screen after solving it, even though it is no longer due.
      if (dueOnly && !isDue(reviewMap[p.id]) && p.id !== selectedId) return false;
      if (todayOnly && !daily.ids.includes(p.id)) return false;
      return true;
    });
  }, [puzzles, severityFilter, categoryFilter, phaseFilter, dueOnly, reviewMap, todayOnly, daily, selectedId]);

  const currentIndex = useMemo(() => {
    if (filteredPuzzles.length === 0) return -1;
    if (selectedId) {
      const idx = filteredPuzzles.findIndex((p) => p.id === selectedId);
      if (idx !== -1) return idx;
    }
    return 0;
  }, [filteredPuzzles, selectedId]);

  const currentPuzzle = currentIndex >= 0 ? filteredPuzzles[currentIndex] : null;
  const learnedCount = puzzles.filter((p) => isLearned(reviewMap[p.id])).length;
  const dueCount = puzzles.filter((p) => isDue(reviewMap[p.id])).length;

  const resetPuzzleState = (nextId: string | null) => {
    setSelectedId(nextId);
    setStatus('playing');
    setFeedback(null);
    setHintLevel(0);
    setDisplayFen(null);
    setLineView(null);
    setLineStep(0);
    setHistory([]);
    setReplyUci(null);
    setMissed(false);
    setPlayOn(false);
    setExploreFen(null);
  };

  // Plays the opponent's replies and completes the puzzle when the whole line is found.
  useEffect(() => {
    if (!currentPuzzle || status !== 'playing') return;
    const planNow = puzzlePlan(currentPuzzle);
    const len = history.length;

    const finish = () => {
      setStatus('solved');
      if (!missed) onAnswer(currentPuzzle.id, true);
      markDailyDone(currentPuzzle.id);
      setDailyVersion((v) => v + 1);
    };

    if (len >= planNow.length) {
      finish();
      setFeedback(
        missed
          ? 'Line complete. Open the line below to see why each move works.'
          : 'Whole line found without a mistake. Good calculation.'
      );
      setStreak((st) => st + 1);
      return;
    }
    if (len % 2 === 1) {
      const onPlanNow = history.every((uci, i) => uci === planNow[i]);
      const reply = onPlanNow ? planNow[len] : replyUci;
      if (!reply) {
        finish();
        setFeedback('The line ends here.');
        return;
      }
      const timer = window.setTimeout(() => {
        const before = buildLineSteps(currentPuzzle.fen, history);
        const res = applyUci(before.fens[before.fens.length - 1], reply);
        if (!res) return;
        playChessSound(soundKindFromSan(res.san));
        setHistory((h) => [...h, reply]);
        setFeedback(`The opponent replies ${res.san}. Your move.`);
      }, 700);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [history, status, currentPuzzle?.id, missed, replyUci]);

  // In free play after a solve, the engine answers each of your moves.
  useEffect(() => {
    if (!playOn || !currentPuzzle || (status !== 'solved' && status !== 'revealed')) return;
    if (history.length % 2 !== 1) return;
    const line = buildLineSteps(currentPuzzle.fen, history);
    const fen = line.fens[line.fens.length - 1];
    if (new Chess(fen).isGameOver()) {
      setFeedback('The game is over. Press Retry Puzzle to start again.');
      return;
    }
    let cancelled = false;
    setFeedback('The engine is thinking...');
    getSharedEngine()
      .evaluate(fen, 11)
      .then((res) => {
        if (cancelled) return;
        const best = res.bestMoveUci;
        const reply = best && best.length >= 4 ? applyUci(fen, best) : null;
        if (!reply) {
          setFeedback('The engine has no reply here. Your move.');
          return;
        }
        playChessSound(soundKindFromSan(reply.san));
        setHistory((h) => [...h, best]);
        setFeedback(`The engine plays ${reply.san}. Your move.`);
      })
      .catch(() => {
        if (!cancelled) setFeedback('The engine could not reply. Try another move.');
      });
    return () => {
      cancelled = true;
    };
  }, [playOn, history, status, currentPuzzle?.id]);

  if (puzzles.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <h3 className="text-base font-bold text-stone-900">No mistake puzzles yet</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-stone-500">
          {totalGamesFetched === 0
            ? 'Import your games from Chess.com or Lichess (or try the demo games) and run Stockfish analysis to turn your mistakes into puzzles.'
            : 'Analyze your fetched games with Stockfish to generate interactive puzzles from your mistakes.'}
        </p>
        {totalGamesFetched > 0 && (
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onAnalyzeAll}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Cpu className="h-4 w-4" />
            {isAnalyzing ? 'Analyzing games...' : 'Analyze Games Now'}
          </button>
        )}
      </div>
    );
  }

  const plan = currentPuzzle ? puzzlePlan(currentPuzzle) : [];
  const planLine: LineSteps | null = currentPuzzle ? buildLineSteps(currentPuzzle.fen, plan) : null;
  const planUserMoves = Math.ceil(plan.length / 2);
  const progress = history.length;
  const onPlan = history.every((uci, i) => uci === plan[i]);
  const userFound = Math.ceil(progress / 2);
  const userTurnNow = progress % 2 === 0 && progress < plan.length && status !== 'checking';
  const expectedUci: string | null = userTurnNow && onPlan ? plan[progress] : null;
  const boardLine: LineSteps | null = currentPuzzle ? buildLineSteps(currentPuzzle.fen, history) : null;
  const activeFen = boardLine ? boardLine.fens[boardLine.fens.length - 1] : displayFen ?? '';

  // Line playback: the engine's best line, and what the opponent gets after your game move.
  const bestLine: LineSteps | null = planLine;
  const punishUci = currentPuzzle?.punishPvUci ?? [];
  const punishLine: LineSteps | null = (() => {
    if (!currentPuzzle || punishUci.length === 0) return null;
    const afterPlayed = applyUci(currentPuzzle.fen, currentPuzzle.playedMoveUci);
    return afterPlayed ? buildLineSteps(afterPlayed.fen, punishUci) : null;
  })();
  const activeLine = lineView === 'best' ? bestLine : lineView === 'punish' ? punishLine : null;
  const showingLine = activeLine !== null;
  const boardFen = activeLine ? activeLine.fens[Math.min(lineStep, activeLine.fens.length - 1)] : activeFen;
  const lineMoveLabel = (line: LineSteps, i: number, san: string): string => {
    const start = line.fens[0].split(' ');
    const fullMove = Number(start[5]) || 1;
    const whiteFirst = start[1] === 'w';
    const isWhite = whiteFirst ? i % 2 === 0 : i % 2 === 1;
    const moveNo = fullMove + Math.floor((i + (whiteFirst ? 0 : 1)) / 2);
    return isWhite ? `${moveNo}. ${san}` : `${moveNo}... ${san}`;
  };

  const acceptMove = (uci: string, san: string, reply: string | null, note: string) => {
    playChessSound(soundKindFromSan(san));
    setReplyUci(reply);
    setHistory((h) => [...h, uci]);
    setStatus('playing');
    setFeedback(`Correct: ${san}.${note}`);
  };

  const handleUserMove = (from: Square, to: Square, promotion?: PieceSymbol) => {
    if (!currentPuzzle || !boardLine) return;
    if (status === 'checking') return;
    const finished = status === 'solved' || status === 'revealed';
    if (finished && !playOn) return;
    if (progress % 2 !== 0) return;
    if (!finished && progress >= plan.length) return;

    const chess = new Chess(activeFen);
    let move;
    try {
      move = chess.move(promotion ? { from, to, promotion } : { from, to });
    } catch {
      return;
    }
    const playedUci = `${move.from}${move.to}${move.promotion ?? ''}`;

    if (finished) {
      // Free play after the puzzle: no scoring, the engine answers next.
      playChessSound(soundKindFromSan(move.san));
      setHistory((h) => [...h, playedUci]);
      setFeedback(`You played ${move.san}. The engine is replying...`);
      return;
    }

    if (expectedUci && playedUci === expectedUci) {
      acceptMove(playedUci, move.san, null, '');
      return;
    }

    // Not the stored line: the engine judges the move instead of rejecting it outright.
    setStatus('checking');
    setFeedback('Checking your move with the engine...');
    judgeUserMove(activeFen, playedUci)
      .then((res) => {
        if (res.ok) {
          acceptMove(
            playedUci,
            move.san,
            res.replyUci,
            res.lossCp === 0 ? ' Also the engine\'s top choice.' : ` Another strong move (loses only ${res.lossCp} centipawns).`
          );
          return;
        }
        playChessSound('error');
        setStreak(0);
        setStatus('wrong');
        if (!missed) {
          setMissed(true);
          onAnswer(currentPuzzle.id, false);
        }
        const isGameMove = progress === 0 && playedUci === currentPuzzle.playedMoveUci;
        setFeedback(
          isGameMove
            ? `That was your game move (${currentPuzzle.playedMoveSan})! ${currentPuzzle.reason} Find a line the engine accepts.`
            : `${move.san} loses about ${res.lossCp} centipawns. Look for a move that keeps the position.`
        );
      })
      .catch(() => {
        setStatus('playing');
        setFeedback('Could not check that move. Try again.');
      });
  };

  const handleHint = () => {
    if (!currentPuzzle || status === 'solved' || status === 'revealed') return;
    setHintLevel((lvl) => (lvl < 2 ? ((lvl + 1) as 0 | 1 | 2) : 2));
  };

  const handleReveal = () => {
    if (!currentPuzzle) return;
    onAnswer(currentPuzzle.id, false);
    setHistory(plan);
    setStatus('revealed');
    setStreak(0);
    setFeedback(`Full line: ${planLine?.sans.join(' ') ?? currentPuzzle.bestMoveSan}.`);
  };

  const goRelative = (delta: number) => {
    if (filteredPuzzles.length === 0) return;
    const nextIdx =
      (currentIndex + delta + filteredPuzzles.length) % filteredPuzzles.length;
    resetPuzzleState(filteredPuzzles[nextIdx].id);
  };

  // "Next Puzzle": skip puzzles you've already solved and prefer a different game.
  const goNextUnsolved = () => {
    const n = filteredPuzzles.length;
    if (n === 0) return;
    const curGame = currentPuzzle?.gameId;
    const candidates: number[] = [];
    for (let step = 1; step < n; step++) candidates.push((currentIndex + step + n) % n);
    const unsolved = candidates.filter((i) => isDue(reviewMap[filteredPuzzles[i].id]));
    const pick =
      unsolved.find((i) => filteredPuzzles[i].gameId !== curGame) ??
      unsolved[0] ??
      candidates.find((i) => filteredPuzzles[i].gameId !== curGame) ??
      candidates[0];
    if (pick !== undefined) resetPuzzleState(filteredPuzzles[pick].id);
  };

  const arrows: BoardArrow[] = [];
  const highlightSquares: Record<string, string> = {};
  const badge: BoardBadge | null = null;

  if (expectedUci && status !== 'solved' && status !== 'revealed') {
    const nextObj = uciToMoveObj(expectedUci);
    if (nextObj) {
      if (hintLevel >= 1) highlightSquares[nextObj.from] = 'ring-4 ring-inset ring-amber-400 bg-amber-300/40';
      if (hintLevel >= 2) arrows.push({ from: nextObj.from, to: nextObj.to, color: 'green' });
    }
  }

  return (
    <div className="space-y-4">
      {analyzedCount < totalGamesFetched && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs text-amber-900">
            Only <strong>{analyzedCount}</strong> of your {totalGamesFetched} games have been analyzed.
            Puzzles are only made from analyzed games, so analyze more to get puzzles from your other games.
          </p>
          <button
            type="button"
            onClick={onAnalyzeAll}
            disabled={isAnalyzing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            <Cpu className="h-4 w-4" />
            {isAnalyzing ? 'Analyzing games...' : 'Analyze all games'}
          </button>
        </div>
      )}

      {/* Today's practice */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <div>
          <p className="text-sm font-bold text-emerald-900">Today's practice</p>
          <p className="text-xs text-emerald-800">
            {daily.ids.length === 0
              ? 'Nothing is due today. Come back tomorrow, or practise all puzzles.'
              : `${dailyDoneCount} of ${daily.ids.length} done today`}
          </p>
        </div>
        {daily.ids.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setTodayOnly((v) => !v);
              resetPuzzleState(null);
            }}
            className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            {todayOnly ? 'Show all puzzles' : "Practise today's set"}
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => {
              setSeverityFilter(e.target.value as 'all' | MistakeSeverity);
              resetPuzzleState(null);
            }}
            className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-700"
          >
            <option value="all">All Severities</option>
            <option value="blunder">Blunders (??)</option>
            <option value="mistake">Mistakes (?)</option>
            <option value="inaccuracy">Inaccuracies (?!)</option>
          </select>

          <select
            aria-label="Filter by mistake type"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as 'all' | MistakeCategory);
              resetPuzzleState(null);
            }}
            className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-700"
          >
            <option value="all">All Mistake Types</option>
            {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by game phase"
            value={phaseFilter}
            onChange={(e) => {
              setPhaseFilter(e.target.value as 'all' | GamePhase);
              resetPuzzleState(null);
            }}
            className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-700"
          >
            <option value="all">All Phases</option>
            <option value="opening">Opening</option>
            <option value="middlegame">Middlegame</option>
            <option value="endgame">Endgame</option>
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700">
            <input
              type="checkbox"
              checked={dueOnly}
              onChange={(e) => {
                setDueOnly(e.target.checked);
                resetPuzzleState(null);
              }}
              className="accent-emerald-700"
            />
            Due for review
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <BoardThemePicker value={boardTheme} onChange={onChangeBoardTheme} />
          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-800">
            <Flame className="h-3.5 w-3.5 text-amber-500" />
            Streak: {streak}
          </span>
          <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-800">
            Learned: {learnedCount}/{puzzles.length} · Due: {dueCount}
          </span>
        </div>
      </div>

      {!currentPuzzle ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-stone-700">
            No puzzles match these filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSeverityFilter('all');
              setCategoryFilter('all');
              setPhaseFilter('all');
              setDueOnly(false);
              resetPuzzleState(null);
            }}
            className="mt-3 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Interactive Puzzle Board */}
          <div className="lg:col-span-6">
            <div className="mx-auto w-full max-w-[480px]">
              <ChessBoard
                fen={boardFen}
                orientation={currentPuzzle.userColor}
                interactive={status === 'playing' || status === 'wrong' || (playOn && (status === 'solved' || status === 'revealed'))}
                onUserMove={handleUserMove}
                lastMove={
                  status === 'playing' || status === 'wrong'
                    ? currentPuzzle.prevOpponentMove
                    : null
                }
                arrows={showingLine ? [] : arrows}
                highlightSquares={showingLine ? {} : highlightSquares}
                badge={showingLine ? null : badge}
                theme={boardTheme}
              />
            </div>
          </div>

          {/* Puzzle Prompt & Coaching Controls */}
          <div className="flex flex-col gap-4 lg:col-span-6">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  Puzzle {currentIndex + 1} of {filteredPuzzles.length}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <SeverityBadge severity={currentPuzzle.severity} />
                  <CategoryBadge category={currentPuzzle.category} />
                </div>
              </div>

              <h3 className="mt-3 text-lg font-bold text-stone-900">
                Your move as {currentPuzzle.userColor === 'w' ? 'White' : 'Black'}
              </h3>
              <p className="mt-1 text-sm text-stone-600">
                Against <strong>{currentPuzzle.opponent}</strong> ({currentPuzzle.openingName},{' '}
                {currentPuzzle.dateISO}), you played{' '}
                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-800">
                  {currentPuzzle.playedMoveSan}
                </span>
                . Find the next {planUserMoves} best move{planUserMoves > 1 ? 's' : ''} in a row. The opponent's replies are played for you.
              </p>

              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-stone-500">
                Found {userFound} of {planUserMoves} moves
              </p>

              {/* Status Feedback */}
              {feedback && (
                <div
                  className={`mt-4 flex items-start gap-2.5 rounded-xl border p-3 text-sm ${
                    status === 'solved'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : status === 'wrong'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-stone-200 bg-stone-50 text-stone-800'
                  }`}
                >
                  {status === 'solved' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : status === 'wrong' ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <Eye className="mt-0.5 h-4 w-4 shrink-0 text-stone-600" />
                  )}
                  <div className="space-y-1">
                    <p className="font-semibold">{feedback}</p>
                    {(status === 'solved' || status === 'revealed') && (
                      <p className="text-xs leading-relaxed opacity-90">
                        Why {currentPuzzle.playedMoveSan} was{' '}
                        {currentPuzzle.severity === 'inaccuracy' ? 'an' : 'a'}{' '}
                        {currentPuzzle.severity}: {currentPuzzle.reason}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Line playback */}
              {(status === 'solved' || status === 'revealed') && (bestLine || punishLine) && (
                <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3">
                  <div className="mb-2 flex flex-wrap gap-2">
                    {bestLine && (
                      <button type="button" onClick={() => { setLineView('best'); setLineStep(0); }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${lineView === 'best' ? 'bg-emerald-700 text-white' : 'border border-stone-300 bg-white text-stone-700'}`}>
                        Best line
                      </button>
                    )}
                    {punishLine && (
                      <button type="button" onClick={() => { setLineView('punish'); setLineStep(0); }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${lineView === 'punish' ? 'bg-rose-700 text-white' : 'border border-stone-300 bg-white text-stone-700'}`}>
                        What {currentPuzzle.playedMoveSan} allowed
                      </button>
                    )}
                    {showingLine && (
                      <button type="button" onClick={() => setLineView(null)} className="ml-auto text-xs font-semibold text-stone-500 hover:underline">
                        Hide
                      </button>
                    )}
                  </div>
                  {activeLine && (
                    <>
                      <p className="text-sm leading-relaxed text-stone-800">
                        {activeLine.sans.map((san, i) => (
                          <span key={i} className={`mr-1.5 whitespace-nowrap ${i === lineStep - 1 ? 'font-bold text-amber-800' : ''}`}>
                            {lineMoveLabel(activeLine, i, san)}
                          </span>
                        ))}
                      </p>
                      <p className="mt-2 min-h-[2.5rem] text-sm text-stone-700">
                        {lineStep === 0
                          ? 'Press Next to play the first move.'
                          : `${lineMoveLabel(activeLine, lineStep - 1, activeLine.sans[lineStep - 1])}: ${activeLine.hints[lineStep - 1] || 'a developing or supporting move'}.`}
                      </p>
                      <div className="mt-2 flex items-center justify-between">
                        <button type="button" onClick={() => setLineStep((s) => Math.max(0, s - 1))} disabled={lineStep === 0}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40">
                          <ChevronLeft className="h-3 w-3" /> Back
                        </button>
                        <span className="text-xs text-stone-500">Step {lineStep} of {activeLine.sans.length}</span>
                        <button type="button" onClick={() => setLineStep((s) => Math.min(activeLine.sans.length, s + 1))} disabled={lineStep >= activeLine.sans.length}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40">
                          Next <ChevronRight className="h-3 w-3" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="mt-4 flex flex-wrap gap-2">
                {status === 'playing' || status === 'wrong' || status === 'checking' ? (
                  <>
                    <button
                      type="button"
                      onClick={handleHint}
                      disabled={hintLevel >= 2}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
                    >
                      <Lightbulb className="h-3.5 w-3.5" />
                      {hintLevel === 0
                        ? 'Hint (Highlight Piece)'
                        : hintLevel === 1
                        ? 'Hint (Show Move)'
                        : 'Hint Shown'}
                    </button>

                    <button
                      type="button"
                      onClick={handleReveal}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Show Solution
                    </button>
                  </>
                ) : (
                  <>
                  <button
                    type="button"
                    onClick={() => resetPuzzleState(currentPuzzle.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Puzzle
                  </button>
                  <button
                    type="button"
                    disabled={playOn}
                    onClick={() => {
                      setPlayOn(true);
                      setFeedback('Keep playing from here. The engine answers each of your moves.');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    {playOn ? 'Playing on' : 'Keep playing from here'}
                  </button>
                  </>
                )}

                <div className="ml-auto flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onPlayFromPosition(
                        activeFen,
                        currentPuzzle.userColor,
                        `Puzzle vs ${currentPuzzle.opponent}`
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    Play vs Bot
                  </button>
                  <button
                    type="button"
                    onClick={() => setExploreFen(activeFen)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                  >
                    Explore this position
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenGame(currentPuzzle.gameId)}
                    className="text-xs font-semibold text-stone-500 hover:text-stone-900 hover:underline"
                  >
                    Open full game →
                  </button>
                </div>
              </div>
            </div>

            {exploreFen && (
              <ExploreBoard startFen={exploreFen} theme={boardTheme} onClose={() => setExploreFen(null)} />
            )}

            {/* Puzzle Navigation */}
            <div className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
              <button
                type="button"
                onClick={() => goRelative(-1)}
                className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </button>

              <span className="text-xs font-medium text-stone-500 capitalize">
                Phase: {currentPuzzle.phase}
              </span>

              <button
                type="button"
                onClick={goNextUnsolved}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Next Puzzle
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

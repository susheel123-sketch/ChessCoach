import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  Bot,
  Check,
  Clock,
  Eraser,
  Eye,
  EyeOff,
  Flag,
  FlipVertical,
  Lightbulb,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { EngineEval, GameRecord } from '../types/chess';
import { uciToMoveObj, uciToSan } from '../analysis/chessHelpers';
import {
  applyBotMove,
  buildFenFromEditor,
  buildGameRecordFromBotGame,
  evaluateTerminalStatus,
  parseFenToEditorGrid,
  replayBotGame,
  undoToUserTurn,
  validateCustomFen,
  type BotMoveEntry,
  type EditorGrid,
  type EditorPiece,
} from '../analysis/botGameLogic';
import { START_FEN } from '../analysis/variationLogic';
import {
  BOT_PROFILES,
  POSITION_PRESETS,
  type BotDifficultyId,
} from '../engine/botProfiles';
import { getSharedEngine } from '../engine/stockfishEngine';
import { playChessSound, soundKindFromSan } from '../utils/soundEffects';
import type { BoardThemeId } from './boardThemes';
import { BoardThemePicker } from './BoardThemePicker';
import { ChessBoard, type BoardArrow } from './ChessBoard';
import { ChessPieceSvg } from './ChessPieces';
import { EvalBar } from './EvalBar';

export interface BotStartPosition {
  id: number;
  fen: string;
  userColor: Color;
  label?: string;
}

interface PlayBotViewProps {
  initialPosition: BotStartPosition | null;
  boardTheme: BoardThemeId;
  onChangeBoardTheme: (theme: BoardThemeId) => void;
  isAnalyzingBatch: boolean;
  onReviewBotGame: (game: GameRecord) => void;
}

const CLOCK_OPTIONS = [
  { id: 'none', label: 'No clock', baseMs: 0, incMs: 0 },
  { id: '1+0', label: '1+0', baseMs: 60_000, incMs: 0 },
  { id: '3+2', label: '3+2', baseMs: 180_000, incMs: 2_000 },
  { id: '5+0', label: '5+0', baseMs: 300_000, incMs: 0 },
  { id: '10+0', label: '10+0', baseMs: 600_000, incMs: 0 },
] as const;

type ClockOptionId = (typeof CLOCK_OPTIONS)[number]['id'];

interface ClockState {
  remaining: Record<Color, number>;
  runningFor: Color | null;
  runningSince: number;
}

const freshClock = (baseMs: number): ClockState => ({
  remaining: { w: baseMs, b: baseMs },
  runningFor: null,
  runningSince: 0,
});

function formatClock(ms: number): string {
  if (ms < 10_000) {
    return `0:${(ms / 1000).toFixed(1).padStart(4, '0')}`;
  }
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const PALETTE_PIECES: EditorPiece[] = [
  { color: 'w', type: 'k' },
  { color: 'w', type: 'q' },
  { color: 'w', type: 'r' },
  { color: 'w', type: 'b' },
  { color: 'w', type: 'n' },
  { color: 'w', type: 'p' },
  { color: 'b', type: 'k' },
  { color: 'b', type: 'q' },
  { color: 'b', type: 'r' },
  { color: 'b', type: 'b' },
  { color: 'b', type: 'n' },
  { color: 'b', type: 'p' },
];

export const PlayBotView: React.FC<PlayBotViewProps> = ({
  initialPosition,
  boardTheme,
  onChangeBoardTheme,
  isAnalyzingBatch,
  onReviewBotGame,
}) => {
  const [startFen, setStartFen] = useState<string>(initialPosition?.fen ?? START_FEN);
  const [positionLabel, setPositionLabel] = useState<string>(
    initialPosition?.label ?? 'Standard Start'
  );
  const [fenInput, setFenInput] = useState<string>(initialPosition?.fen ?? START_FEN);
  const [fenError, setFenError] = useState<string | null>(null);

  const [moves, setMoves] = useState<BotMoveEntry[]>([]);
  const [userColor, setUserColor] = useState<Color>(initialPosition?.userColor ?? 'w');
  const [flipped, setFlipped] = useState<boolean>(false);
  const [difficultyId, setDifficultyId] = useState<BotDifficultyId>('club');
  const [resignedWinner, setResignedWinner] = useState<Color | null>(null);
  const [clockOptionId, setClockOptionId] = useState<ClockOptionId>('none');
  // The clock stays paused until the player presses "Start clock".
  const [clockStarted, setClockStarted] = useState<boolean>(false);
  const [clock, setClock] = useState<ClockState>(() => freshClock(0));
  const [clockNow, setClockNow] = useState<number>(() => Date.now());
  const [timedOutWinner, setTimedOutWinner] = useState<Color | null>(null);
  const lastMoveCountRef = useRef<number>(0);

  const [showEval, setShowEval] = useState<boolean>(true);
  const [currentEval, setCurrentEval] = useState<EngineEval | null>({ cp: 20, mate: null });
  const [hintMove, setHintMove] = useState<{ from: string; to: string; san: string } | null>(
    null
  );
  const [isHintLoading, setIsHintLoading] = useState<boolean>(false);
  const [botThinking, setBotThinking] = useState<boolean>(false);

  // Visual Board Editor state
  const [isEditingBoard, setIsEditingBoard] = useState<boolean>(false);
  const [editorGrid, setEditorGrid] = useState<EditorGrid>(() =>
    parseFenToEditorGrid(initialPosition?.fen ?? START_FEN).grid
  );
  const [editorTurn, setEditorTurn] = useState<Color>(() =>
    parseFenToEditorGrid(initialPosition?.fen ?? START_FEN).turn
  );
  const [selectedBrush, setSelectedBrush] = useState<EditorPiece | 'eraser'>({
    color: 'w',
    type: 'q',
  });
  const [editorError, setEditorError] = useState<string | null>(null);

  const sessionRef = useRef<number>(1);

  const bumpSession = () => {
    sessionRef.current += 1;
    setBotThinking(false);
    setHintMove(null);
  };

  const profile = useMemo(
    () => BOT_PROFILES.find((p) => p.id === difficultyId) ?? BOT_PROFILES[2],
    [difficultyId]
  );

  const currentChess = useMemo(() => {
    try {
      return replayBotGame(startFen, moves);
    } catch {
      return new Chess();
    }
  }, [startFen, moves]);

  const currentFen = currentChess.fen();
  const currentTurn = currentChess.turn();

  const gameResult = useMemo(() => {
    if (timedOutWinner) {
      return {
        status: 'resigned' as const,
        winner: timedOutWinner,
        reason: `${timedOutWinner === 'w' ? 'White' : 'Black'} wins on time`,
      };
    }
    if (resignedWinner) {
      return {
        status: 'resigned' as const,
        winner: resignedWinner,
        reason: `${resignedWinner === 'w' ? 'White' : 'Black'} wins by resignation`,
      };
    }
    return evaluateTerminalStatus(currentChess);
  }, [currentChess, resignedWinner, timedOutWinner]);

  const lastEntry = moves.length > 0 ? moves[moves.length - 1] : null;
  const orientation: Color = flipped ? (userColor === 'w' ? 'b' : 'w') : userColor;

  // ---- Clock ----
  const clockOption = CLOCK_OPTIONS.find((o) => o.id === clockOptionId) ?? CLOCK_OPTIONS[0];
  const clockEnabled = clockOption.baseMs > 0;
  const clockLocked = moves.length > 0 && gameResult.status === 'playing';
  const clockWaiting = clockEnabled && !clockStarted && gameResult.status === 'playing';

  // Keeps the clock in step with the game: charges elapsed time to the side
  // that was running, adds increment after each move, and switches sides.
  useEffect(() => {
    if (!clockEnabled) return;
    const now = Date.now();
    const playing = gameResult.status === 'playing';
    const moveDelta = moves.length - lastMoveCountRef.current;
    lastMoveCountRef.current = moves.length;

    setClock((prev) => {
      const remaining = { ...prev.remaining };
      if (prev.runningFor) {
        remaining[prev.runningFor] = Math.max(
          0,
          remaining[prev.runningFor] - Math.max(0, now - prev.runningSince)
        );
      }
      if (moveDelta === 1) {
        const mover: Color = currentTurn === 'w' ? 'b' : 'w';
        remaining[mover] += clockOption.incMs;
      }
      return {
        remaining,
        runningFor: playing && clockStarted ? currentTurn : null,
        runningSince: now,
      };
    });
    setClockNow(now);
  }, [moves.length, currentTurn, clockEnabled, clockOption.incMs, gameResult.status, clockStarted]);

  // Ticks the display and ends the game when the running side hits zero.
  useEffect(() => {
    if (!clockEnabled || clock.runningFor === null) return;
    const side = clock.runningFor;
    const id = window.setInterval(() => {
      const now = Date.now();
      setClockNow(now);
      const left = clock.remaining[side] - Math.max(0, now - clock.runningSince);
      if (left <= 0) {
        setTimedOutWinner(side === 'w' ? 'b' : 'w');
        setClock((prev) => ({
          ...prev,
          remaining: { ...prev.remaining, [side]: 0 },
          runningFor: null,
        }));
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [clockEnabled, clock.runningFor, clock.runningSince, clock.remaining]);

  const timeLeft = (side: Color): number => {
    const base = clock.remaining[side];
    if (clock.runningFor !== side) return base;
    return Math.max(0, base - Math.max(0, clockNow - clock.runningSince));
  };

  const renderClockChip = (side: Color) => {
    const ms = timeLeft(side);
    const active = clock.runningFor === side;
    const low = active && ms < 10_000;
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-xs tabular-nums ${
          low
            ? 'bg-rose-600 text-white'
            : active
            ? 'bg-emerald-700 text-white'
            : 'bg-stone-200 text-stone-700'
        }`}
      >
        <Clock className="h-3 w-3" />
        {formatClock(ms)}
      </span>
    );
  };

  // Trigger Stockfish bot move automatically whenever it's the bot's turn
  useEffect(() => {
    if (isEditingBoard || isAnalyzingBatch) return;
    if (gameResult.status !== 'playing') return;
    if (currentTurn === userColor) return;
    // Don't let the bot move until the player has agreed to start the clock.
    if (clockEnabled && !clockStarted) return;

    let cancelled = false;
    const mySession = sessionRef.current;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setBotThinking(true);
      setHintMove(null);
      const engine = getSharedEngine();
      void engine
        .evaluate(currentFen, profile.depth, { skillLevel: profile.skillLevel })
        .then((res) => {
          if (cancelled || sessionRef.current !== mySession) return;
          setBotThinking(false);
          setCurrentEval(res.eval);

          if (!res.bestMoveUci) return;
          const mvObj = uciToMoveObj(res.bestMoveUci);
          if (!mvObj) return;

          setMoves((prevMoves) => {
            const applied = applyBotMove(startFen, prevMoves, mvObj);
            if (!applied.ok) return prevMoves;

            playChessSound(soundKindFromSan(applied.lastEntry.san));
            if (applied.result.status === 'checkmate') {
              window.setTimeout(() => {
                playChessSound(applied.result.winner === userColor ? 'success' : 'error');
              }, 110);
            }
            return applied.moves;
          });
        })
        .catch(() => {
          if (!cancelled && sessionRef.current === mySession) {
            setBotThinking(false);
          }
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    currentFen,
    currentTurn,
    userColor,
    isEditingBoard,
    isAnalyzingBatch,
    gameResult.status,
    profile.depth,
    profile.skillLevel,
    startFen,
    clockEnabled,
    clockStarted,
  ]);

  // Also refresh eval bar when it's user's turn (if showEval is enabled and eval is missing)
  useEffect(() => {
    if (!showEval || isEditingBoard || isAnalyzingBatch) return;
    if (gameResult.status !== 'playing') return;
    if (currentTurn !== userColor) return;
    if (currentEval !== null && moves.length > 0) return;

    let cancelled = false;
    const mySession = sessionRef.current;
    void getSharedEngine()
      .evaluate(currentFen, 9, { skillLevel: 20 })
      .then((res) => {
        if (cancelled || sessionRef.current !== mySession) return;
        setCurrentEval(res.eval);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    showEval,
    isEditingBoard,
    isAnalyzingBatch,
    gameResult.status,
    currentTurn,
    userColor,
    currentFen,
    currentEval,
    moves.length,
  ]);

  const startFromPosition = (fen: string, nextUserColor: Color, label: string) => {
    bumpSession();
    setStartFen(fen);
    setFenInput(fen);
    setFenError(null);
    setPositionLabel(label);
    setMoves([]);
    setUserColor(nextUserColor);
    setFlipped(false);
    setResignedWinner(null);
    setTimedOutWinner(null);
    setClock(freshClock(clockOption.baseMs));
    setClockStarted(false);
    lastMoveCountRef.current = 0;
    setIsEditingBoard(false);
    setCurrentEval(null);
  };

  const handleClockChange = (id: ClockOptionId) => {
    if (clockLocked) return;
    const opt = CLOCK_OPTIONS.find((o) => o.id === id) ?? CLOCK_OPTIONS[0];
    setClockOptionId(id);
    setTimedOutWinner(null);
    setClock(freshClock(opt.baseMs));
    setClockStarted(false);
    lastMoveCountRef.current = moves.length;
  };

  const handleLoadFen = (e?: React.FormEvent) => {
    e?.preventDefault();
    const res = validateCustomFen(fenInput);
    if (!res.ok) {
      setFenError(res.error);
      return;
    }
    startFromPosition(res.fen, res.turn, 'Custom FEN');
  };

  const handleUserMove = (from: Square, to: Square, promotion?: PieceSymbol) => {
    if (isEditingBoard || botThinking || gameResult.status !== 'playing') return;
    if (currentTurn !== userColor) return;

    const applied = applyBotMove(startFen, moves, promotion ? { from, to, promotion } : { from, to });
    if (!applied.ok) return;

    bumpSession();
    setMoves(applied.moves);
    setCurrentEval(null);
    playChessSound(soundKindFromSan(applied.lastEntry.san));
    if (applied.result.status === 'checkmate') {
      window.setTimeout(() => {
        playChessSound(applied.result.winner === userColor ? 'success' : 'error');
      }, 110);
    }
  };

  const handleUndo = () => {
    if (moves.length === 0) return;
    bumpSession();
    const nextMoves = undoToUserTurn(moves, userColor);
    setMoves(nextMoves);
    setResignedWinner(null);
    setTimedOutWinner(null);
    // Takeback resets both clocks to full time, so undo can't be used to dodge the clock.
    setClock(freshClock(clockOption.baseMs));
    setClockStarted(false);
    lastMoveCountRef.current = nextMoves.length;
    setCurrentEval(null);
    playChessSound('move');
  };

  const handleSwapSides = () => {
    bumpSession();
    setUserColor((c) => (c === 'w' ? 'b' : 'w'));
    setFlipped(false);
  };

  const handleRequestHint = () => {
    if (isEditingBoard || gameResult.status !== 'playing' || isHintLoading || isAnalyzingBatch) {
      return;
    }
    const mySession = sessionRef.current;
    setIsHintLoading(true);
    void getSharedEngine()
      .evaluate(currentFen, 11, { skillLevel: 20 })
      .then((res) => {
        if (sessionRef.current !== mySession) return;
        setIsHintLoading(false);
        setCurrentEval(res.eval);
        if (!res.bestMoveUci) return;
        const mvObj = uciToMoveObj(res.bestMoveUci);
        if (!mvObj) return;
        setHintMove({
          from: mvObj.from,
          to: mvObj.to,
          san: uciToSan(currentFen, res.bestMoveUci),
        });
      })
      .catch(() => {
        if (sessionRef.current === mySession) setIsHintLoading(false);
      });
  };

  const openBoardEditor = () => {
    const parsed = parseFenToEditorGrid(currentFen);
    setEditorGrid(parsed.grid);
    setEditorTurn(parsed.turn);
    setEditorError(null);
    setIsEditingBoard(true);
  };

  const handleEditorSquareClick = (sq: Square) => {
    setEditorError(null);
    setEditorGrid((prev) => {
      const next = { ...prev };
      if (selectedBrush === 'eraser') {
        delete next[sq];
        return next;
      }
      const existing = next[sq];
      if (
        existing &&
        existing.type === selectedBrush.type &&
        existing.color === selectedBrush.color
      ) {
        delete next[sq];
      } else {
        next[sq] = { ...selectedBrush };
      }
      return next;
    });
  };

  const handleApplyEditor = () => {
    const built = buildFenFromEditor(editorGrid, editorTurn);
    if (!built.ok) {
      setEditorError(built.error);
      return;
    }
    startFromPosition(built.fen, built.turn, 'Custom Board Setup');
  };

  const arrows: BoardArrow[] = [];
  if (hintMove && !isEditingBoard) {
    arrows.push({ from: hintMove.from, to: hintMove.to, color: 'green' });
  }

  // Group moves for 2-column notation
  const moveRows: Array<{
    moveNumber: number;
    white?: BotMoveEntry;
    black?: BotMoveEntry;
  }> = [];
  for (const mv of moves) {
    const existing = moveRows.find((r) => r.moveNumber === mv.moveNumber);
    if (existing) {
      if (mv.color === 'w') existing.white = mv;
      else existing.black = mv;
    } else {
      moveRows.push({
        moveNumber: mv.moveNumber,
        white: mv.color === 'w' ? mv : undefined,
        black: mv.color === 'b' ? mv : undefined,
      });
    }
  }

  return (
    <div className="space-y-4">
      {/* Position Loader & Bot Settings Bar */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Bot className="h-4 w-4 text-emerald-700" />
              Play vs Bot from Any Position
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Paste a FEN, pick a preset, edit the board visually, or jump from any move in Board Review.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <BoardThemePicker value={boardTheme} onChange={onChangeBoardTheme} />
            <button
              type="button"
              onClick={() => (isEditingBoard ? setIsEditingBoard(false) : openBoardEditor())}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                isEditingBoard
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              {isEditingBoard ? 'Cancel Editor' : 'Edit Board'}
            </button>
          </div>
        </div>

        {/* Presets & FEN input */}
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label
              htmlFor="preset-select"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-stone-500"
            >
              Quick Presets
            </label>
            <select
              id="preset-select"
              value=""
              onChange={(e) => {
                const preset = POSITION_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  startFromPosition(preset.fen, preset.recommendedSide, preset.name);
                }
              }}
              className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-800 focus:border-emerald-600 focus:outline-none"
            >
              <option value="" disabled>
                Choose a preset position...
              </option>
              {POSITION_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleLoadFen} className="lg:col-span-8">
            <label
              htmlFor="fen-input"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-stone-500"
            >
              Custom FEN Position
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="fen-input"
                type="text"
                value={fenInput}
                onChange={(e) => {
                  setFenInput(e.target.value);
                  setFenError(null);
                }}
                placeholder="Paste any FEN string..."
                className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs text-stone-800 placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Load FEN
              </button>
            </div>
            {fenError && <p className="mt-1 text-xs font-medium text-rose-700">{fenError}</p>}
          </form>
        </div>
      </section>

      {isAnalyzingBatch && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          Batch game analysis is currently running — bot moves will resume automatically as soon as it finishes or is stopped.
        </div>
      )}

      {/* Main Board + Controls Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Board + Eval + Action Bar */}
        <div className="space-y-3 lg:col-span-6">
          {/* Top player banner (Bot or Editor) */}
          <div className="flex items-center justify-between gap-2 px-1 text-xs font-semibold text-stone-700">
            <div className="flex items-center gap-2">
              <span
                className={`h-3 w-3 rounded-full border border-stone-400 ${
                  orientation === 'w' ? 'bg-stone-900' : 'bg-white'
                }`}
              />
              <span>
                {isEditingBoard
                  ? 'Board Editor'
                  : `Stockfish Bot · ${profile.label} (${profile.eloHint})`}
              </span>
              {botThinking && (
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Thinking...
                </span>
              )}
            </div>
            {clockEnabled && !isEditingBoard && renderClockChip(userColor === 'w' ? 'b' : 'w')}
            <span className="truncate text-stone-400">{positionLabel}</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            {showEval && !isEditingBoard && (
              <EvalBar evalData={currentEval} orientation={orientation} />
            )}
            <div className="mx-auto w-full max-w-[420px] flex-1">
              <ChessBoard
                fen={currentFen}
                orientation={orientation}
                interactive={!isEditingBoard && gameResult.status === 'playing' && currentTurn === userColor && !botThinking}
                onUserMove={handleUserMove}
                onEditorSquareClick={isEditingBoard ? handleEditorSquareClick : undefined}
                editorGrid={isEditingBoard ? editorGrid : null}
                lastMove={
                  !isEditingBoard && lastEntry
                    ? { from: lastEntry.from, to: lastEntry.to }
                    : null
                }
                arrows={arrows}
                theme={boardTheme}
              />
            </div>
          </div>

          {/* Bottom player banner (User) */}
          <div className="flex items-center justify-between gap-2 px-1 text-xs font-semibold text-stone-700">
            <div className="flex items-center gap-2">
              <span
                className={`h-3 w-3 rounded-full border border-stone-400 ${
                  orientation === 'w' ? 'bg-white' : 'bg-stone-900'
                }`}
              />
              <span>You ({userColor === 'w' ? 'White' : 'Black'})</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {clockEnabled && !isEditingBoard && renderClockChip(userColor)}
              {clockWaiting && !isEditingBoard ? (
                <button
                  type="button"
                  onClick={() => setClockStarted(true)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Start clock
                </button>
              ) : (
                <span className="whitespace-nowrap text-stone-500">
                  {isEditingBoard
                    ? 'Tap squares to place/remove pieces'
                    : gameResult.status !== 'playing'
                    ? gameResult.reason
                    : currentTurn === userColor
                    ? 'Your turn'
                    : "Bot's turn"}
                </span>
              )}
            </div>
          </div>

          {/* Board Controls */}
          {!isEditingBoard && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-2.5 shadow-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={moves.length === 0}
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={handleRequestHint}
                  disabled={gameResult.status !== 'playing' || isHintLoading || botThinking}
                  className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-35"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  {isHintLoading ? 'Thinking...' : 'Hint'}
                </button>
                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="rounded-xl border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-50"
                  title="Flip board"
                  aria-label="Flip board"
                >
                  <FlipVertical className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowEval((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-600 hover:bg-stone-50"
                >
                  {showEval ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  Eval
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => startFromPosition(startFen, userColor, positionLabel)}
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  title="Restart from starting position"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restart
                </button>
                {gameResult.status === 'playing' && (
                  <button
                    type="button"
                    onClick={() => {
                      bumpSession();
                      setResignedWinner(userColor === 'w' ? 'b' : 'w');
                      playChessSound('error');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Resign
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Visual Editor Panel OR Bot Settings + Move List */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          {isEditingBoard ? (
            <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-stone-900">Visual Board Editor</h3>
                <span className="text-xs text-stone-500">Tap a piece, then tap squares</span>
              </div>

              <div className="mt-3 grid grid-cols-6 gap-1.5">
                {PALETTE_PIECES.map((p) => {
                  const active =
                    selectedBrush !== 'eraser' &&
                    selectedBrush.color === p.color &&
                    selectedBrush.type === p.type;
                  return (
                    <button
                      key={`${p.color}${p.type}`}
                      type="button"
                      onClick={() => setSelectedBrush(p)}
                      aria-label={`Select ${p.color === 'w' ? 'White' : 'Black'} ${p.type}`}
                      className={`flex h-11 items-center justify-center rounded-xl border transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30'
                          : 'border-stone-200 bg-stone-50 hover:bg-stone-100'
                      }`}
                    >
                      <ChessPieceSvg type={p.type} color={p.color} className="h-8 w-8" />
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedBrush('eraser')}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    selectedBrush === 'eraser'
                      ? 'border-rose-500 bg-rose-50 text-rose-800'
                      : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Eraser
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditorGrid({});
                    setEditorError(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Board
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFenToEditorGrid(START_FEN);
                    setEditorGrid(parsed.grid);
                    setEditorTurn('w');
                    setEditorError(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Starting Pieces
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-stone-600">Side to move:</span>
                  {(['w', 'b'] as Color[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditorTurn(c)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        editorTurn === c
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-stone-200 text-stone-600'
                      }`}
                    >
                      {c === 'w' ? 'White' : 'Black'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleApplyEditor}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Check className="h-4 w-4" />
                  Play from This Position
                </button>
              </div>

              {editorError && (
                <p className="mt-2.5 text-xs font-semibold text-rose-700">{editorError}</p>
              )}
            </div>
          ) : (
            <>
              {/* Game Over / Hint / Turn Card */}
              {gameResult.status !== 'playing' ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
                  <h3 className="text-base font-bold text-stone-900">{gameResult.reason}</h3>
                  <p className="mt-1 text-xs text-stone-600">
                    Want another try or want Stockfish to grade every move you played?
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => startFromPosition(startFen, userColor, positionLabel)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Rematch from Position
                    </button>
                    {moves.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onReviewBotGame(
                            buildGameRecordFromBotGame(
                              startFen,
                              moves,
                              userColor,
                              profile.label,
                              gameResult
                            )
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                        Review This Game
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                hintMove && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-semibold text-emerald-900">
                    Coach hint: consider{' '}
                    <span className="rounded bg-emerald-200/80 px-1.5 py-0.5 font-extrabold">
                      {hintMove.san}
                    </span>
                  </div>
                )
              )}

              {/* Bot Difficulty & Your Side */}
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Bot Strength
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-stone-500">You play:</span>
                    {(['w', 'b'] as Color[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          if (userColor !== c) handleSwapSides();
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          userColor === c
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        <span
                          className={`h-2.5 w-2.5 rounded-full border border-stone-400 ${
                            c === 'w' ? 'bg-white' : 'bg-stone-900'
                          }`}
                        />
                        {c === 'w' ? 'White' : 'Black'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs text-stone-500">
                    <Clock className="h-3 w-3" /> Clock:
                  </span>
                  {CLOCK_OPTIONS.map((opt) => {
                    const active = clockOptionId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={clockLocked}
                        onClick={() => handleClockChange(opt.id)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          active
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  {clockLocked && (
                    <span className="text-[11px] text-stone-400">Locked during a game</span>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {BOT_PROFILES.map((p) => {
                    const active = difficultyId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setDifficultyId(p.id)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition ${
                          active
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-600/20'
                            : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <div className="text-xs font-bold">{p.label}</div>
                        <div className="text-[10px] font-medium opacity-75">{p.eloHint}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-stone-500">{profile.description}</p>
              </div>

              {/* Bot Game Move List */}
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Moves ({moves.length})
                  </h4>
                  {moves.length > 0 && gameResult.status === 'playing' && (
                    <button
                      type="button"
                      onClick={() =>
                        onReviewBotGame(
                          buildGameRecordFromBotGame(
                            startFen,
                            moves,
                            userColor,
                            profile.label,
                            gameResult
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Analyze in Review
                    </button>
                  )}
                </div>

                {moves.length === 0 ? (
                  <p className="text-xs text-stone-500">
                    {currentTurn === userColor
                      ? 'Make a move on the board to start playing against the bot.'
                      : 'Bot is preparing its opening move...'}
                  </p>
                ) : (
                  <div className="thin-scrollbar max-h-56 overflow-y-auto pr-1">
                    <div className="grid grid-cols-[2.4rem_1fr_1fr] gap-y-1 text-xs">
                      {moveRows.map((row) => (
                        <React.Fragment key={row.moveNumber}>
                          <div className="flex items-center font-medium text-stone-400">
                            {row.moveNumber}.
                          </div>
                          <div className="rounded px-2 py-1 font-medium text-stone-800">
                            {row.white ? row.white.san : '…'}
                          </div>
                          <div className="rounded px-2 py-1 font-medium text-stone-800">
                            {row.black ? row.black.san : ''}
                          </div>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

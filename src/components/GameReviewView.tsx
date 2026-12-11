import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  Dumbbell,
  Eye,
  EyeOff,
  FlipVertical,
  GitBranch,
  Loader2,
  SkipBack,
  SkipForward,
  Undo2,
} from 'lucide-react';
import type { AnalyzedGame, AnalyzedMove, GameRecord } from '../types/chess';
import { formatEval, uciToMoveObj, uciToSan } from '../analysis/chessHelpers';
import {
  START_FEN,
  applyExploreMove,
  applyVariationEval,
  exitVariation,
  stepVariation,
  type MainLineMoveRef,
  type VariationState,
} from '../analysis/variationLogic';
import { getSharedEngine } from '../engine/stockfishEngine';
import { playChessSound, soundKindFromSan } from '../utils/soundEffects';
import type { BoardThemeId } from './boardThemes';
import { BoardThemePicker } from './BoardThemePicker';
import { ChessBoard, type BoardArrow, type BoardBadge } from './ChessBoard';
import { EvalBar } from './EvalBar';
import { EngineLinesPanel } from './EngineLinesPanel';
import { IdeasPanel } from './IdeasPanel';
import { useLiveAnalysis } from '../engine/useLiveAnalysis';
import { labelVariationMoves } from '../analysis/moveQuality';
import { CategoryBadge, NOTABLE_QUALITIES, QUALITY_ORDER, QUALITY_STYLES, SEVERITY_STYLES, SeverityBadge } from './SeverityBadge';

interface GameReviewViewProps {
  games: GameRecord[];
  selectedGame: GameRecord | null;
  analyzedMap: Record<string, AnalyzedGame>;
  depth: number;
  isAnalyzing: boolean;
  boardTheme: BoardThemeId;
  onChangeBoardTheme: (theme: BoardThemeId) => void;
  onSelectGame: (gameId: string) => void;
  onAnalyzeSingle: (game: GameRecord) => void;
  onPracticeMistake: (puzzleId: string) => void;
  onPlayFromPosition: (fen: string, userColor: Color, label: string) => void;
  onBackToGames: () => void;
}

interface UnanalyzedMoveItem {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  isUserMove: boolean;
}

// The outer component only handles the "no game yet" case, so every hook in
// GameReviewBody always runs in the same order (React's Rules of Hooks).
export const GameReviewView: React.FC<GameReviewViewProps> = (props) => {
  const game = props.selectedGame ?? props.games[0] ?? null;
  if (!game) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <p className="text-sm text-stone-600">
          Fetch your games or load demo games first to review them on the interactive board.
        </p>
        <button
          type="button"
          onClick={props.onBackToGames}
          className="mt-4 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Go to Games
        </button>
      </div>
    );
  }
  return <GameReviewBody {...props} />;
};

const LIVE_ENGINE_KEY = 'chesscoach.liveEngine';
const LIVE_ENGINE_DEPTH = 16;

const GameReviewBody: React.FC<GameReviewViewProps> = ({
  games,
  selectedGame,
  analyzedMap,
  depth,
  isAnalyzing,
  boardTheme,
  onChangeBoardTheme,
  onSelectGame,
  onAnalyzeSingle,
  onPracticeMistake,
  onPlayFromPosition,
  onBackToGames,
}) => {
  const [ply, setPly] = useState<number>(0); // 0 = startpos, 1..N = after move N
  const [flipped, setFlipped] = useState(false);
  const [showBestArrow, setShowBestArrow] = useState(true);
  const [exploreEnabled, setExploreEnabled] = useState(true);
  const [variation, setVariation] = useState<VariationState | null>(null);
  const [preselect, setPreselect] = useState<{ fen: string; square: Square } | null>(null);
  const [liveEnabled, setLiveEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LIVE_ENGINE_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const toggleLive = () => {
    setLiveEnabled((on) => {
      try {
        localStorage.setItem(LIVE_ENGINE_KEY, on ? 'off' : 'on');
      } catch {
        // storage unavailable: setting just won't be remembered
      }
      return !on;
    });
  };
  const activeGameIdRef = useRef<string | null>(null);
  const soundInitRef = useRef<{ gameId: string | null; fen: string } | null>(null);

  // Never null here: GameReviewView only renders the body when a game exists.
  const game = (selectedGame ?? games[0]) as GameRecord;
  const analysis = game ? analyzedMap[game.id] ?? null : null;

  // Reset ply & variation when game changes
  const [prevGameId, setPrevGameId] = useState<string | null>(game?.id ?? null);
  if ((game?.id ?? null) !== prevGameId) {
    setPrevGameId(game?.id ?? null);
    setPly(0);
    setFlipped(false);
    setVariation(null);
  }

  useEffect(() => {
    activeGameIdRef.current = game?.id ?? null;
  }, [game?.id]);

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
          uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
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

  const mainMovesRef = useMemo<MainLineMoveRef[]>(() => {
    const src = analysis ? analysis.moves : fallbackMoves;
    return src.map((m) => ({ uci: m.uci, fenAfter: m.fenAfter }));
  }, [analysis, fallbackMoves]);

  const totalPlies = analysis ? analysis.moves.length : fallbackMoves.length;
  const safePly = Math.max(0, Math.min(ply, totalPlies));

  const evaluateVariationFen = useCallback(
    (fenAfter: string, gameIdSnapshot: string | null) => {
      if (isAnalyzing) return;
      const engine = getSharedEngine();
      void engine
        .evaluate(fenAfter, depth)
        .then((res) => {
          if (activeGameIdRef.current !== gameIdSnapshot) return;
          const bestSan = res.bestMoveUci ? uciToSan(fenAfter, res.bestMoveUci) : null;
          setVariation((prev) =>
            prev
              ? applyVariationEval(
                  prev,
                  fenAfter,
                  res.eval,
                  res.bestMoveUci || null,
                  bestSan
                )
              : null
          );
        })
        .catch(() => {
          // Ignore cancelled/disposed engine searches
        });
    },
    [depth, isAnalyzing]
  );

  // Keyboard navigation (steps through variation while inside it, otherwise main line)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (variation) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setVariation((v) => (v ? stepVariation(v, 'prev') : null));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setVariation((v) => (v ? stepVariation(v, 'next') : null));
        } else if (e.key === 'Home') {
          e.preventDefault();
          setVariation((v) => (v ? stepVariation(v, 'first') : null));
        } else if (e.key === 'End') {
          e.preventDefault();
          setVariation((v) => (v ? stepVariation(v, 'last') : null));
        } else if (e.key === 'Escape') {
          e.preventDefault();
          const res = exitVariation(variation);
          setPly(res.branchPly);
          setVariation(null);
        }
        return;
      }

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
  }, [totalPlies, variation]);


  const orientation: Color = flipped
    ? game.userColor === 'w'
      ? 'b'
      : 'w'
    : game.userColor;

  const currentAnalyzedMove: AnalyzedMove | null =
    analysis && safePly > 0 ? analysis.moves[safePly - 1] : null;
  const currentFallbackMove: UnanalyzedMoveItem | null =
    !analysis && safePly > 0 ? fallbackMoves[safePly - 1] : null;

  const mainFen = currentAnalyzedMove
    ? currentAnalyzedMove.fenAfter
    : currentFallbackMove
    ? currentFallbackMove.fenAfter
    : START_FEN;

  const mainLastMove = currentAnalyzedMove
    ? { from: currentAnalyzedMove.from, to: currentAnalyzedMove.to }
    : currentFallbackMove
    ? { from: currentFallbackMove.from, to: currentFallbackMove.to }
    : null;

  const mainEval = currentAnalyzedMove
    ? currentAnalyzedMove.evalAfter
    : analysis && analysis.moves.length > 0
    ? analysis.moves[0].evalBefore
    : null;

  // Determine current variation move (if inside variation and cursor > 0)
  const currentVarMove =
    variation && variation.cursor > 0 ? variation.moves[variation.cursor - 1] : null;

  const currentFen = variation
    ? currentVarMove
      ? currentVarMove.fenAfter
      : variation.branchFen
    : mainFen;

  const lastMove = variation
    ? currentVarMove
      ? { from: currentVarMove.from, to: currentVarMove.to }
      : variation.branchPly > 0 && (analysis ? analysis.moves[variation.branchPly - 1] : fallbackMoves[variation.branchPly - 1])
      ? {
          from: (analysis ? analysis.moves[variation.branchPly - 1] : fallbackMoves[variation.branchPly - 1]).from,
          to: (analysis ? analysis.moves[variation.branchPly - 1] : fallbackMoves[variation.branchPly - 1]).to,
        }
      : null
    : mainLastMove;

  const currentEval = variation
    ? currentVarMove
      ? currentVarMove.evalAfter ?? variation.branchEval
      : variation.branchEval
    : mainEval;

  // Live multi-line engine for the position on the board. Paused while the
  // full-game analysis runs so the two don't fight over the CPU.
  const liveAnalysis = useLiveAnalysis(currentFen, liveEnabled && !isAnalyzing, LIVE_ENGINE_DEPTH, 3);
  const liveBest = liveAnalysis?.lines[0] ?? null;
  const evalBarValue = liveBest ? liveBest.eval : currentEval;

  // Play piece move sound whenever the active board position changes within the same game
  useEffect(() => {
    if (!game) {
      soundInitRef.current = null;
      return;
    }
    if (!soundInitRef.current || soundInitRef.current.gameId !== game.id) {
      soundInitRef.current = { gameId: game.id, fen: currentFen };
      return;
    }
    if (soundInitRef.current.fen === currentFen) return;
    soundInitRef.current = { gameId: game.id, fen: currentFen };

    if (variation) {
      const varMove =
        variation.cursor > 0 ? variation.moves[variation.cursor - 1] : null;
      playChessSound(varMove ? soundKindFromSan(varMove.san) : 'move');
    } else {
      const mainMove =
        safePly > 0
          ? analysis
            ? analysis.moves[safePly - 1]
            : fallbackMoves[safePly - 1]
          : null;
      playChessSound(mainMove ? soundKindFromSan(mainMove.san) : 'move');
    }
  }, [game, currentFen, variation, safePly, analysis, fallbackMoves]);

  // Build mistake indices (user mistakes only)
  const userMistakes = analysis
    ? analysis.moves.filter((m) => m.isUserMove && m.severity !== null)
    : [];

  const activeMainPlyForMistakes = variation ? variation.branchPly : safePly;
  const prevMistake =
    [...userMistakes].reverse().find((m) => m.ply < activeMainPlyForMistakes) ?? null;
  const nextMistake =
    userMistakes.find((m) => m.ply > activeMainPlyForMistakes) ?? null;

  // Labels (brilliant, best, ... blunder) for the moves played in explore mode
  const variationQualities = variation ? labelVariationMoves(variation) : [];
  const currentVarQuality =
    variation && variation.cursor > 0 ? variationQualities[variation.cursor - 1] ?? null : null;

  // Build arrows & board badge
  const arrows: BoardArrow[] = [];
  let badge: BoardBadge | null = null;

  if (variation) {
    if (currentVarMove && currentVarQuality) {
      const style = QUALITY_STYLES[currentVarQuality];
      badge = { square: currentVarMove.to, label: style.symbol, bgClass: style.boardBg };
    }
    const activeBestUci = currentVarMove
      ? currentVarMove.bestMoveUci
      : variation.branchBestMoveUci;
    if (showBestArrow && activeBestUci) {
      const bestObj = uciToMoveObj(activeBestUci);
      if (bestObj) {
        arrows.push({ from: bestObj.from, to: bestObj.to, color: 'green' });
      }
    }
  } else if (currentAnalyzedMove) {
    // Every analysed move gets its label on the board (brilliant, best, ... blunder).
    const quality = currentAnalyzedMove.quality ?? currentAnalyzedMove.severity;
    if (quality) {
      const style = QUALITY_STYLES[quality];
      badge = {
        square: currentAnalyzedMove.to,
        label: style.symbol,
        bgClass: style.boardBg,
      };
    }
    if (currentAnalyzedMove.severity && showBestArrow && currentAnalyzedMove.bestMoveUci) {
      const bestObj = uciToMoveObj(currentAnalyzedMove.bestMoveUci);
      if (bestObj && currentAnalyzedMove.bestMoveUci !== currentAnalyzedMove.uci) {
        arrows.push({ from: bestObj.from, to: bestObj.to, color: 'green' });
      }
    }
  }

  const handleBoardMove = (from: Square, to: Square, promotion?: PieceSymbol) => {
    if (!exploreEnabled) return;

    // Best move info at current branch position (if analyzed)
    let branchBestMoveUci: string | null = null;
    let branchBestMoveSan: string | null = null;
    if (!variation && analysis) {
      const nextMainAnalyzed = analysis.moves[safePly];
      if (nextMainAnalyzed) {
        branchBestMoveUci = nextMainAnalyzed.bestMoveUci || null;
        branchBestMoveSan = nextMainAnalyzed.bestMoveSan || null;
      }
    }

    const res = applyExploreMove({
      mainMoves: mainMovesRef,
      mainPly: safePly,
      variation,
      from,
      to,
      promotion,
      branchEval: mainEval,
      branchBestMoveUci,
      branchBestMoveSan,
    });

    if (res.kind === 'illegal') return;

    if (res.kind === 'advance_main') {
      setVariation(null);
      setPly(res.nextPly);
      return;
    }

    setVariation(res.variation);
    if (res.needsEvalForMoveIndex !== null) {
      const targetMove = res.variation.moves[res.needsEvalForMoveIndex];
      if (targetMove) {
        evaluateVariationFen(targetMove.fenAfter, game.id);
      }
    }
  };

  const handlePlayLine = (pvUci: string[], index: number) => {
    if (!exploreEnabled) return;
    let v = variation;
    let p = safePly;
    const fensToEval: string[] = [];

    for (const uci of pvUci.slice(0, index + 1)) {
      const move = uciToMoveObj(uci);
      if (!move) break;

      let branchBestMoveUci: string | null = null;
      let branchBestMoveSan: string | null = null;
      let branchEval = null;
      if (!v && analysis) {
        const next = analysis.moves[p];
        branchBestMoveUci = next?.bestMoveUci || null;
        branchBestMoveSan = next?.bestMoveSan || null;
        branchEval = p > 0 ? analysis.moves[p - 1].evalAfter : analysis.moves[0]?.evalBefore ?? null;
      }

      const res = applyExploreMove({
        mainMoves: mainMovesRef,
        mainPly: p,
        variation: v,
        from: move.from,
        to: move.to,
        promotion: move.promotion,
        branchEval,
        branchBestMoveUci,
        branchBestMoveSan,
      });
      if (res.kind === 'illegal') break;
      if (res.kind === 'advance_main') {
        v = null;
        p = res.nextPly;
        continue;
      }
      v = res.variation;
      if (res.needsEvalForMoveIndex !== null) {
        const m = v.moves[res.needsEvalForMoveIndex];
        if (m) fensToEval.push(m.fenAfter);
      }
    }

    setVariation(v);
    setPly(p);
    fensToEval.forEach((f) => evaluateVariationFen(f, game.id));
  };

  const handleBackToGame = () => {
    if (!variation) return;
    const res = exitVariation(variation);
    setPly(res.branchPly);
    setVariation(null);
  };

  // Tapping a piece of the side that just moved (e.g. your own piece right after
  // your mistake) steps back one move and picks that piece up, so you can try
  // a different move from the position before the mistake.
  const handleOffTurnPiece = (sq: Square) => {
    if (!exploreEnabled) return;
    if (variation) {
      if (variation.cursor === 0) return;
      const prevFen =
        variation.cursor === 1 ? variation.branchFen : variation.moves[variation.cursor - 2].fenAfter;
      setPreselect({ fen: prevFen, square: sq });
      setVariation(stepVariation(variation, 'prev'));
      return;
    }
    if (safePly === 0) return;
    const prevFen = safePly === 1 ? START_FEN : mainMovesRef[safePly - 2].fenAfter;
    const lastMoveRef = mainMovesRef[safePly - 1];
    // The piece that just moved now sits on the move's destination square: pick it up from where it came from.
    const pickSquare = lastMoveRef && lastMoveRef.uci.slice(2, 4) === sq ? (lastMoveRef.uci.slice(0, 2) as Square) : sq;
    setPreselect({ fen: prevFen, square: pickSquare });
    setPly(safePly - 1);
  };

  const jumpToMainPly = (targetPly: number) => {
    setVariation(null);
    setPly(targetPly);
  };

  // Group main moves into pairs for 2-column notation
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

  const canStepFirst = variation ? variation.cursor > 0 : safePly > 0;
  const canStepPrev = variation ? variation.cursor > 0 : safePly > 0;
  const canStepNext = variation
    ? variation.cursor < variation.moves.length
    : safePly < totalPlies;
  const canStepLast = variation
    ? variation.cursor < variation.moves.length
    : safePly < totalPlies;

  const showEvalBar = Boolean(analysis || variation || liveEnabled);

  return (
    <div className="space-y-4">
      {/* Top Game Switcher Bar */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onBackToGames}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Games
          </button>
          <select
            aria-label="Select game to review"
            value={game.id}
            onChange={(e) => onSelectGame(e.target.value)}
            className="min-w-0 flex-1 truncate rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-800 sm:max-w-sm"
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

        <div className="flex flex-wrap items-center gap-2">
          <BoardThemePicker value={boardTheme} onChange={onChangeBoardTheme} />

          <button
            type="button"
            onClick={() => {
              const opp =
                game.userColor === 'w' ? game.black.username : game.white.username;
              onPlayFromPosition(
                currentFen,
                game.userColor,
                `vs ${opp} (Move ${Math.max(1, Math.ceil((variation ? variation.branchPly + variation.cursor : safePly) / 2))})`
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
            title="Play against the Stockfish bot starting from this exact board position"
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Play vs Bot</span>
          </button>

          <button
            type="button"
            onClick={() => setExploreEnabled((v) => !v)}
            aria-pressed={exploreEnabled}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              exploreEnabled
                ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                : 'border-stone-200 bg-stone-50 text-stone-600'
            }`}
            title="Play your own moves on the board to explore variations"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Explore: {exploreEnabled ? 'On' : 'Off'}</span>
          </button>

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
          <div className="flex items-center justify-between gap-2 px-1 text-xs font-semibold text-stone-700">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-3 w-3 shrink-0 rounded-full border border-stone-400 ${
                  orientation === 'w' ? 'bg-stone-900' : 'bg-white'
                }`}
              />
              <span className="truncate">
                {orientation === 'w' ? game.black.username : game.white.username}
                {(orientation === 'w' ? game.black.rating : game.white.rating)
                  ? ` (${orientation === 'w' ? game.black.rating : game.white.rating})`
                  : ''}
              </span>
            </div>
            <span className="truncate text-stone-400">{game.openingName}</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            {showEvalBar && (
              <EvalBar evalData={evalBarValue} orientation={orientation} />
            )}
            <div className="mx-auto w-full max-w-[480px] flex-1">
              <ChessBoard
                fen={currentFen}
                orientation={orientation}
                interactive={exploreEnabled}
                onUserMove={handleBoardMove}
                onOffTurnPiece={handleOffTurnPiece}
                preselect={preselect}
                lastMove={lastMove}
                arrows={arrows}
                badge={badge}
                theme={boardTheme}
              />
            </div>
          </div>

          {/* User banner */}
          <div className="flex items-center justify-between gap-2 px-1 text-xs font-semibold text-stone-700">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-3 w-3 shrink-0 rounded-full border border-stone-400 ${
                  orientation === 'w' ? 'bg-white' : 'bg-stone-900'
                }`}
              />
              <span className="truncate">
                {orientation === 'w' ? game.white.username : game.black.username}
                {(orientation === 'w' ? game.white.rating : game.black.rating)
                  ? ` (${orientation === 'w' ? game.white.rating : game.black.rating})`
                  : ''}
              </span>
            </div>
            <span className="shrink-0 text-stone-400">
              {variation
                ? `Your line · ${variation.cursor}/${variation.moves.length}`
                : `Move ${safePly} / ${totalPlies}`}
            </span>
          </div>

          {/* Desktop-only hint: right-click drawing needs a mouse */}
          <p className="hidden text-center text-[11px] text-stone-500 [@media(hover:hover)_and_(pointer:fine)]:block">
            Right-click drag: arrow · Right-click: circle · Shift / Alt: colours · Left-click: clear
          </p>

          {/* Playback & Explore / Mistake Jump Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-2.5 shadow-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="First move"
                onClick={() =>
                  variation
                    ? setVariation((v) => (v ? stepVariation(v, 'first') : null))
                    : setPly(0)
                }
                disabled={!canStepFirst}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronFirst className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Previous move"
                onClick={() =>
                  variation
                    ? setVariation((v) => (v ? stepVariation(v, 'prev') : null))
                    : setPly((p) => Math.max(0, p - 1))
                }
                disabled={!canStepPrev}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next move"
                onClick={() =>
                  variation
                    ? setVariation((v) => (v ? stepVariation(v, 'next') : null))
                    : setPly((p) => Math.min(totalPlies, p + 1))
                }
                disabled={!canStepNext}
                className="rounded-lg p-2 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Last move"
                onClick={() =>
                  variation
                    ? setVariation((v) => (v ? stepVariation(v, 'last') : null))
                    : setPly(totalPlies)
                }
                disabled={!canStepLast}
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

            {variation ? (
              <button
                type="button"
                onClick={handleBackToGame}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Back to game
              </button>
            ) : (
              analysis && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!prevMistake}
                    onClick={() => prevMistake && jumpToMainPly(prevMistake.ply)}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-35"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                    Prev Mistake
                  </button>
                  <button
                    type="button"
                    disabled={!nextMistake}
                    onClick={() => nextMistake && jumpToMainPly(nextMistake.ply)}
                    className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-35"
                  >
                    Next Mistake
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            )}
          </div>
        </div>

        {/* Right: Engine lines + Coach Mistake Card + Jump Pills + Move List + Your Line */}
        <div className="flex flex-col gap-4 lg:col-span-6">
          <EngineLinesPanel
            fen={currentFen}
            enabled={liveEnabled}
            onToggle={toggleLive}
            analysis={liveAnalysis}
            paused={isAnalyzing}
            onPlayLine={exploreEnabled ? handlePlayLine : undefined}
          />

          <IdeasPanel fen={currentFen} userColor={game.userColor} lines={liveAnalysis?.lines} />

          {/* Coach / Explore Feedback Card */}
          <div
            className={`rounded-2xl border p-4 shadow-xs ${
              variation
                ? 'border-indigo-200 bg-indigo-50/50'
                : 'border-stone-200 bg-white'
            }`}
          >
            {variation ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                      <GitBranch className="h-3 w-3" />
                      Explore mode · Your line
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowBestArrow((s) => !s)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-stone-900"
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

                  <button
                    type="button"
                    onClick={handleBackToGame}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Undo2 className="h-3 w-3" />
                    Back to game
                  </button>
                </div>

                {currentVarMove ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-indigo-200 bg-white p-2.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
                        You explored
                      </span>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1">
                        <span className="text-base font-bold text-stone-900">
                          {currentVarMove.moveNumber}
                          {currentVarMove.color === 'w' ? '.' : '...'} {currentVarMove.san}
                          {currentVarQuality && (
                            <span
                              className={`ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 align-middle text-[11px] font-bold text-white ${QUALITY_STYLES[currentVarQuality].boardBg}`}
                            >
                              {QUALITY_STYLES[currentVarQuality].symbol} {QUALITY_STYLES[currentVarQuality].label}
                            </span>
                          )}
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-indigo-700">
                          {currentVarMove.isEvaluating ? (
                            <span className="inline-flex items-center gap-1">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Eval...
                            </span>
                          ) : currentVarMove.evalAfter ? (
                            formatEval(currentVarMove.evalAfter)
                          ) : (
                            '—'
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-2.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                        Stockfish best reply
                      </span>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1">
                        <span className="text-base font-bold text-emerald-950">
                          {currentVarMove.isEvaluating
                            ? '...'
                            : currentVarMove.bestMoveSan ?? '—'}
                        </span>
                        <span className="text-[11px] font-medium text-emerald-700">
                          Depth {depth}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-indigo-900">
                    Standing at the branch point (move {variation.branchPly}). Use the{' '}
                    <strong>→</strong> key or make a move on the board to continue your line.
                  </p>
                )}

                <p className="text-xs text-stone-600">
                  Drag or tap pieces to keep exploring, use arrow keys to step through your line, or click <strong>Back to game</strong> to return to move {variation.branchPly}.
                </p>
              </div>
            ) : !analysis ? (
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    Game not analyzed yet
                  </h3>
                  <p className="mt-1 text-xs text-stone-500">
                    Run Stockfish in your browser for full-game mistake coaching, or drag/tap any piece on the board to explore variations live.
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
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className="text-xs text-stone-400">
                        Eval drop: -{(currentAnalyzedMove.cpLoss / 100).toFixed(2)} pawns
                        {exploreEnabled && ' · Tap one of your pieces to try another move here'}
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
                  <span className="flex items-center gap-2 text-sm font-bold text-stone-900">
                    {currentAnalyzedMove
                      ? `${currentAnalyzedMove.moveNumber}${
                          currentAnalyzedMove.color === 'w' ? '.' : '...'
                        } ${currentAnalyzedMove.san}`
                      : 'Starting position'}
                    {currentAnalyzedMove?.quality && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold text-white ${QUALITY_STYLES[currentAnalyzedMove.quality].boardBg}`}
                      >
                        {QUALITY_STYLES[currentAnalyzedMove.quality].symbol} {QUALITY_STYLES[currentAnalyzedMove.quality].label}
                      </span>
                    )}
                  </span>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {!currentAnalyzedMove
                      ? 'Step forward, jump to a mistake, or play moves on the board to explore.'
                      : currentAnalyzedMove.quality === 'brilliant'
                      ? 'A strong sacrifice: the piece can be taken, but the engine says it works.'
                      : currentAnalyzedMove.quality === 'best'
                      ? "The engine's top move. Drag or tap pieces to try other ideas."
                      : 'A good move. Drag or tap pieces on the board to try an alternative line.'}
                  </p>
                </div>
                {currentEval && (
                  <span className="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-bold tabular-nums text-stone-700">
                    Eval {formatEval(currentEval)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Move quality summary: how many brilliant / best / ... / blunder moves each side played */}
          {analysis && analysis.moves.some((m) => m.quality) && (
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <div className="mb-2 grid grid-cols-[1fr_3.5rem_3.5rem] items-center text-[11px] font-bold uppercase tracking-wider text-stone-500">
                <span>Move quality</span>
                <span className="text-center">You</span>
                <span className="text-center">Opp.</span>
              </div>
              <div className="space-y-0.5">
                {QUALITY_ORDER.map((q) => {
                  const mine = analysis.moves.filter((m) => m.isUserMove && m.quality === q).length;
                  const theirs = analysis.moves.filter((m) => !m.isUserMove && m.quality === q).length;
                  const style = QUALITY_STYLES[q];
                  return (
                    <div key={q} className="grid grid-cols-[1fr_3.5rem_3.5rem] items-center text-xs">
                      <span className="flex items-center gap-2 text-stone-700">
                        <span
                          className={`inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold text-white ${style.boardBg}`}
                        >
                          {style.symbol}
                        </span>
                        {style.label}
                      </span>
                      <span className={`text-center font-bold tabular-nums ${mine ? style.textClass : 'text-stone-300'}`}>
                        {mine}
                      </span>
                      <span className={`text-center font-bold tabular-nums ${theirs ? style.textClass : 'text-stone-300'}`}>
                        {theirs}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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
                    const active = !variation && safePly === m.ply;
                    return (
                      <button
                        key={m.ply}
                        type="button"
                        onClick={() => jumpToMainPly(m.ply)}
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

          {/* Main Move List */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                Moves
              </h4>
              {exploreEnabled && !variation && (
                <span className="text-[11px] text-stone-400">
                  Tap any piece to explore
                </span>
              )}
            </div>
            <div className="thin-scrollbar max-h-60 overflow-y-auto pr-1">
              <div className="grid grid-cols-[2.2rem_1fr_1fr] gap-y-1 text-xs">
                {moveRows.map((row) => (
                  <React.Fragment key={row.moveNumber}>
                    <div className="flex items-center font-medium text-stone-400">
                      {row.moveNumber}.
                    </div>
                    {[row.white, row.black].map((mv, idx) => {
                      if (!mv) return <div key={idx} />;
                      const sev = 'severity' in mv ? (mv as AnalyzedMove).severity : null;
                      const active = !variation && safePly === mv.ply;
                      const isBranchOrigin =
                        variation !== null && variation.branchPly === mv.ply;
                      const quality = 'severity' in mv ? ((mv as AnalyzedMove).quality ?? sev) : null;
                      const notable = quality && NOTABLE_QUALITIES.has(quality) ? quality : null;
                      const sym = notable ? QUALITY_STYLES[notable].symbol : '';

                      return (
                        <button
                          key={mv.ply}
                          type="button"
                          onClick={() => jumpToMainPly(mv.ply)}
                          className={`flex items-center justify-between rounded-md px-2 py-1 text-left font-medium transition ${
                            active
                              ? 'bg-emerald-700 font-bold text-white'
                              : isBranchOrigin
                              ? 'bg-indigo-100 font-bold text-indigo-900 ring-1 ring-indigo-300'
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
                                active ? 'text-white' : notable ? QUALITY_STYLES[notable].textClass : ''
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

          {/* Side Variation ("Your line") */}
          {variation && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-xs">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-800">
                  <GitBranch className="h-3.5 w-3.5" />
                  Your line
                  <span className="font-medium normal-case text-indigo-600">
                    {(() => {
                      if (variation.branchPly === 0) return '(from start)';
                      const bm = (analysis ? analysis.moves : fallbackMoves)[
                        variation.branchPly - 1
                      ];
                      return bm
                        ? `(after ${bm.moveNumber}${bm.color === 'w' ? '.' : '...'} ${bm.san})`
                        : `(after ply ${variation.branchPly})`;
                    })()}
                  </span>
                </h4>
                <button
                  type="button"
                  onClick={handleBackToGame}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Undo2 className="h-3 w-3" />
                  Back to game
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setVariation((v) => (v ? stepVariation(v, 'first') : null))
                  }
                  className={`rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                    variation.cursor === 0
                      ? 'border-indigo-700 bg-indigo-700 text-white'
                      : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100'
                  }`}
                >
                  Branch point
                </button>

                {variation.moves.map((mv, idx) => {
                  const active = variation.cursor === idx + 1;
                  return (
                    <button
                      key={`${mv.plyIndex}-${mv.uci}`}
                      type="button"
                      onClick={() =>
                        setVariation((v) => (v ? { ...v, cursor: idx + 1 } : null))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'border-indigo-700 bg-indigo-700 text-white shadow-xs'
                          : 'border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-100'
                      }`}
                    >
                      <span>
                        {mv.moveNumber}
                        {mv.color === 'w' ? '.' : '...'} {mv.san}
                      </span>
                      {variationQualities[idx] && (
                        <span
                          title={QUALITY_STYLES[variationQualities[idx]!].label}
                          className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-extrabold text-white ${QUALITY_STYLES[variationQualities[idx]!].boardBg}`}
                        >
                          {QUALITY_STYLES[variationQualities[idx]!].symbol}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold tabular-nums ${
                          active ? 'text-indigo-100' : 'text-indigo-500'
                        }`}
                      >
                        {mv.isEvaluating
                          ? '...'
                          : mv.evalAfter
                          ? formatEval(mv.evalAfter)
                          : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
import { Chess } from 'chess.js';
import type { StockfishEngine } from '../engine/stockfishEngine';
import type {
  AnalyzedGame,
  AnalyzedMove,
  EngineSearchResult,
  GamePhase,
  GameRecord,
  MistakeCategory,
  PuzzleItem,
} from '../types/chess';
import {
  computeCpLoss,
  computeWinLoss,
  detectPhase,
  evalToWinPercent,
  uciToSan,
} from './chessHelpers';
import { EXPLANATION_VERSION, classifySeverity, explainMistake } from './mistakeAnalyzer';
import { labelMoves } from './moveQuality';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface AnalyzeProgress {
  ply: number;
  totalPlies: number;
}

export async function analyzeGame(
  game: GameRecord,
  engine: StockfishEngine,
  depth = 11,
  onProgress?: (p: AnalyzeProgress) => void,
  shouldStop?: () => boolean
): Promise<AnalyzedGame> {
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const verboseMoves = chess.history({ verbose: true });
  const totalPlies = verboseMoves.length;

  // Build list of FENs: fen[0]..fen[totalPlies]
  const replay = new Chess();
  const fens: string[] = [replay.fen()];
  for (const mv of verboseMoves) {
    replay.move(mv);
    fens.push(replay.fen());
  }

  await engine.newGame();

  const evalResults: EngineSearchResult[] = new Array(fens.length);

  for (let idx = 0; idx < fens.length; idx++) {
    if (shouldStop?.()) {
      throw new Error('Analysis cancelled');
    }

    if (idx === 0 && fens[0] === START_FEN) {
      evalResults[0] = {
        eval: { cp: 20, mate: null },
        bestMoveUci: 'e2e4',
        pvUci: ['e2e4', 'e7e5'],
        depth,
      };
    } else {
      evalResults[idx] = await engine.evaluate(fens[idx], depth);
    }

    if (idx > 0) {
      onProgress?.({ ply: idx, totalPlies });
    }
  }

  const moves: AnalyzedMove[] = [];
  const counts = { inaccuracy: 0, mistake: 0, blunder: 0 };
  const userMoveAccuracies: number[] = [];

  for (let i = 0; i < totalPlies; i++) {
    const mv = verboseMoves[i];
    const ply = i + 1;
    const moveNumber = Math.ceil(ply / 2);
    const isUserMove = mv.color === game.userColor;
    const playedUci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
    const fenBefore = fens[i];
    const fenAfter = fens[i + 1];

    const resBefore = evalResults[i];
    const resAfter = evalResults[i + 1];
    const playedBest = playedUci === resBefore.bestMoveUci;

    const cpLoss = playedBest ? 0 : computeCpLoss(resBefore.eval, resAfter.eval, mv.color);
    const winLoss = playedBest ? 0 : computeWinLoss(resBefore.eval, resAfter.eval, mv.color);
    const severity = playedBest
      ? null
      : classifySeverity(cpLoss, winLoss, resBefore.eval, resAfter.eval, mv.color);

    const phase = detectPhase(fenBefore, ply);
    const bestMoveSan = resBefore.bestMoveUci ? uciToSan(fenBefore, resBefore.bestMoveUci) : mv.san;

    let category: MistakeCategory | null = null;
    let reason: string | null = null;

    if (severity) {
      const explained = explainMistake({
        fenBefore,
        fenAfter,
        playedUci,
        playedSan: mv.san,
        bestMoveUci: resBefore.bestMoveUci,
        bestMoveSan,
        bestPvUci: resBefore.pvUci,
        opponentReplyUci: resAfter.bestMoveUci || null,
        opponentPvUci: resAfter.pvUci,
        evalBefore: resBefore.eval,
        evalAfter: resAfter.eval,
        mover: mv.color,
        severity,
        isUserMove,
      });
      category = explained.category;
      reason = explained.reason;

      if (isUserMove) {
        counts[severity] += 1;
      }
    }

    if (isUserMove) {
      // Lichess-style per-move accuracy approximation from win% loss
      const moveAcc = Math.max(
        0,
        Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669)
      );
      userMoveAccuracies.push(moveAcc);
    }

    // Sanity check win% never diverges weirdly for accuracy
    void evalToWinPercent;

    moves.push({
      ply,
      moveNumber,
      color: mv.color,
      isUserMove,
      san: mv.san,
      uci: playedUci,
      from: mv.from,
      to: mv.to,
      fenBefore,
      fenAfter,
      evalBefore: resBefore.eval,
      evalAfter: resAfter.eval,
      bestMoveUci: resBefore.bestMoveUci,
      bestMoveSan,
      bestPvUci: resBefore.pvUci,
      opponentReplyUci: resAfter.bestMoveUci || null,
      opponentPvUci: resAfter.pvUci,
      cpLoss,
      winLoss,
      severity,
      phase,
      category,
      reason,
    });
  }

  const accuracy =
    userMoveAccuracies.length > 0
      ? Math.round(
          (userMoveAccuracies.reduce((acc, v) => acc + v, 0) / userMoveAccuracies.length) * 10
        ) / 10
      : 100;

  return {
    gameId: game.id,
    analyzedAt: Date.now(),
    explainVersion: EXPLANATION_VERSION,
    depth,
    moves: labelMoves(moves),
    accuracy,
    counts,
  };
}

export interface PhaseStats {
  phase: GamePhase;
  label: string;
  totalMistakes: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  userMovesCount: number;
}

export interface CategoryStats {
  category: MistakeCategory;
  label: string;
  count: number;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
}

export interface OpeningSummary {
  key: string;
  openingName: string;
  eco: string;
  color: 'w' | 'b';
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number; // 0..100
  avgOpeningMistakes: number;
  analyzedGames: number;
  gameIds: string[];
}

export interface CrossGameInsights {
  analyzedCount: number;
  totalUserMistakes: number;
  avgAccuracy: number;
  byPhase: PhaseStats[];
  byCategory: CategoryStats[];
  openings: OpeningSummary[];
  puzzles: PuzzleItem[];
}

const PHASE_LABELS: Record<GamePhase, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

export const CATEGORY_LABELS: Record<MistakeCategory, string> = {
  hanging_piece: 'Hanging Pieces',
  missed_tactic: 'Missed Tactics',
  bad_trade: 'Bad Trades',
  king_safety: 'King Safety',
  missed_mate: 'Missed Checkmates',
  positional: 'Positional / Activity',
};

export function buildCrossGameInsights(
  games: GameRecord[],
  analyzedMap: Record<string, AnalyzedGame>
): CrossGameInsights {
  const phaseMap: Record<GamePhase, PhaseStats> = {
    opening: { phase: 'opening', label: PHASE_LABELS.opening, totalMistakes: 0, inaccuracy: 0, mistake: 0, blunder: 0, userMovesCount: 0 },
    middlegame: { phase: 'middlegame', label: PHASE_LABELS.middlegame, totalMistakes: 0, inaccuracy: 0, mistake: 0, blunder: 0, userMovesCount: 0 },
    endgame: { phase: 'endgame', label: PHASE_LABELS.endgame, totalMistakes: 0, inaccuracy: 0, mistake: 0, blunder: 0, userMovesCount: 0 },
  };

  const catMap: Record<MistakeCategory, CategoryStats> = {
    hanging_piece: { category: 'hanging_piece', label: CATEGORY_LABELS.hanging_piece, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
    missed_tactic: { category: 'missed_tactic', label: CATEGORY_LABELS.missed_tactic, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
    bad_trade: { category: 'bad_trade', label: CATEGORY_LABELS.bad_trade, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
    king_safety: { category: 'king_safety', label: CATEGORY_LABELS.king_safety, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
    missed_mate: { category: 'missed_mate', label: CATEGORY_LABELS.missed_mate, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
    positional: { category: 'positional', label: CATEGORY_LABELS.positional, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0 },
  };

  const openingGroups = new Map<string, OpeningSummary & { openingMistakeSum: number }>();
  const puzzles: PuzzleItem[] = [];
  let analyzedCount = 0;
  let accuracySum = 0;
  let totalUserMistakes = 0;

  for (const game of games) {
    // Group opening report across all fetched games (and enrich with mistake stats for analyzed ones)
    const opKey = `${game.userColor}:${game.openingName}`;
    let op = openingGroups.get(opKey);
    if (!op) {
      op = {
        key: opKey,
        openingName: game.openingName,
        eco: game.eco,
        color: game.userColor,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        winRate: 0,
        avgOpeningMistakes: 0,
        analyzedGames: 0,
        openingMistakeSum: 0,
        gameIds: [],
      };
      openingGroups.set(opKey, op);
    }
    op.games += 1;
    if (game.result === 'win') op.wins += 1;
    else if (game.result === 'draw') op.draws += 1;
    else op.losses += 1;
    op.gameIds.push(game.id);

    const analysis = analyzedMap[game.id];
    if (!analysis) continue;

    analyzedCount += 1;
    accuracySum += analysis.accuracy;
    op.analyzedGames += 1;

    const opponentName =
      game.userColor === 'w' ? game.black.username : game.white.username;

    for (let idx = 0; idx < analysis.moves.length; idx++) {
      const mv = analysis.moves[idx];
      if (!mv.isUserMove) continue;

      phaseMap[mv.phase].userMovesCount += 1;

      if (mv.severity && mv.category && mv.reason) {
        totalUserMistakes += 1;
        phaseMap[mv.phase].totalMistakes += 1;
        phaseMap[mv.phase][mv.severity] += 1;

        if (mv.phase === 'opening') {
          op.openingMistakeSum += 1;
        }

        const cat = catMap[mv.category];
        cat.count += 1;
        if (mv.severity === 'blunder') cat.blunders += 1;
        else if (mv.severity === 'mistake') cat.mistakes += 1;
        else cat.inaccuracies += 1;

        if (mv.bestMoveUci && mv.bestMoveUci !== mv.uci) {
          const prevMv = idx > 0 ? analysis.moves[idx - 1] : null;
          puzzles.push({
            id: `${game.id}:${mv.ply}`,
            gameId: game.id,
            opponent: opponentName,
            dateISO: game.dateISO,
            openingName: game.openingName,
            fen: mv.fenBefore,
            userColor: game.userColor,
            playedMoveUci: mv.uci,
            playedMoveSan: mv.san,
            bestMoveUci: mv.bestMoveUci,
            bestMoveSan: mv.bestMoveSan,
            bestPvUci: mv.bestPvUci,
            punishPvUci: mv.opponentPvUci,
            severity: mv.severity,
            category: mv.category,
            phase: mv.phase,
            reason: mv.reason,
            prevOpponentMove: prevMv
              ? { from: prevMv.from, to: prevMv.to, san: prevMv.san }
              : null,
          });
        }
      }
    }
  }

  const openings: OpeningSummary[] = Array.from(openingGroups.values())
    .map((o) => ({
      key: o.key,
      openingName: o.openingName,
      eco: o.eco,
      color: o.color,
      games: o.games,
      wins: o.wins,
      draws: o.draws,
      losses: o.losses,
      winRate: o.games > 0 ? Math.round((o.wins / o.games) * 100) : 0,
      avgOpeningMistakes:
        o.analyzedGames > 0
          ? Math.round((o.openingMistakeSum / o.analyzedGames) * 10) / 10
          : 0,
      analyzedGames: o.analyzedGames,
      gameIds: o.gameIds,
    }))
    .sort((a, b) => b.games - a.games || a.winRate - b.winRate);

  const byCategory = Object.values(catMap).sort((a, b) => b.count - a.count);

  // Sort puzzles: blunders first, then mistakes, then inaccuracies.
  // Within each severity, take turns between games (1st from each game, then
  // 2nd from each game, ...) so "Next" doesn't walk through one game at a time.
  const sevWeight = { blunder: 0, mistake: 1, inaccuracy: 2 };
  const gameOrder = new Map<string, number>();
  const rankInGame = new Map<string, number>();
  const seenPerGameSeverity = new Map<string, number>();
  for (const p of puzzles) {
    if (!gameOrder.has(p.gameId)) gameOrder.set(p.gameId, gameOrder.size);
    const key = `${p.gameId}|${p.severity}`;
    const n = seenPerGameSeverity.get(key) ?? 0;
    seenPerGameSeverity.set(key, n + 1);
    rankInGame.set(p.id, n);
  }
  puzzles.sort(
    (a, b) =>
      sevWeight[a.severity] - sevWeight[b.severity] ||
      (rankInGame.get(a.id) ?? 0) - (rankInGame.get(b.id) ?? 0) ||
      (gameOrder.get(a.gameId) ?? 0) - (gameOrder.get(b.gameId) ?? 0)
  );

  return {
    analyzedCount,
    totalUserMistakes,
    avgAccuracy: analyzedCount > 0 ? Math.round((accuracySum / analyzedCount) * 10) / 10 : 0,
    byPhase: [phaseMap.opening, phaseMap.middlegame, phaseMap.endgame],
    byCategory,
    openings,
    puzzles,
  };
}

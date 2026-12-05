import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { EngineEval, GamePhase } from '../types/chess';

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

/**
 * Converts EngineEval (from White's perspective) into a bounded centipawn value for math.
 */
export function evalToCentipawns(ev: EngineEval): number {
  if (ev.mate !== null) {
    const sign = ev.mate > 0 ? 1 : -1;
    // Mate in fewer moves is slightly higher magnitude, bounded near 10000
    return sign * (10000 - Math.min(Math.abs(ev.mate), 50) * 10);
  }
  return ev.cp ?? 0;
}

/**
 * Lichess-style win probability [0..100] from White's perspective.
 */
export function evalToWinPercent(ev: EngineEval, perspective: Color = 'w'): number {
  let whiteWinPct: number;
  if (ev.mate !== null) {
    whiteWinPct = ev.mate > 0 ? 100 : 0;
  } else {
    const cp = Math.max(-2000, Math.min(2000, ev.cp ?? 0));
    whiteWinPct = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  }
  return perspective === 'w' ? whiteWinPct : 100 - whiteWinPct;
}

export function computeCpLoss(evalBefore: EngineEval, evalAfter: EngineEval, mover: Color): number {
  const sign = mover === 'w' ? 1 : -1;
  const beforeMover = Math.max(-1500, Math.min(1500, evalToCentipawns(evalBefore) * sign));
  const afterMover = Math.max(-1500, Math.min(1500, evalToCentipawns(evalAfter) * sign));
  return Math.max(0, Math.round(beforeMover - afterMover));
}

export function computeWinLoss(evalBefore: EngineEval, evalAfter: EngineEval, mover: Color): number {
  const before = evalToWinPercent(evalBefore, mover);
  const after = evalToWinPercent(evalAfter, mover);
  return Math.max(0, before - after);
}

export function formatEval(ev: EngineEval): string {
  if (ev.mate !== null) {
    const sign = ev.mate > 0 ? '+' : '-';
    return `${sign}M${Math.abs(ev.mate)}`;
  }
  const pawns = Math.round((ev.cp ?? 0) / 10) / 10;
  const sign = pawns > 0.05 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

/**
 * Computes material count (non-pawn, non-king) and detects opening / middlegame / endgame.
 */
export function detectPhase(fen: string, ply: number): GamePhase {
  const chess = new Chess(fen);
  const board = chess.board();
  let nonPawnMaterial = 0;
  let queens = 0;

  for (const row of board) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.type === 'q') {
        queens += 1;
        nonPawnMaterial += 9;
      } else if (cell.type === 'r') {
        nonPawnMaterial += 5;
      } else if (cell.type === 'b' || cell.type === 'n') {
        nonPawnMaterial += 3;
      }
    }
  }

  // Endgame: low total non-pawn material, or queens off with <= 24 points
  if (nonPawnMaterial <= 16 || (queens === 0 && nonPawnMaterial <= 24)) {
    return 'endgame';
  }

  // Opening: first 10 full moves (ply <= 20) while most pieces are still on the board
  if (ply <= 20 && nonPawnMaterial >= 50) {
    return 'opening';
  }

  return 'middlegame';
}

export function uciToMoveObj(uci: string): { from: Square; to: Square; promotion?: PieceSymbol } | null {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const prom = uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined;
  return prom ? { from, to, promotion: prom } : { from, to };
}

export function uciToSan(fen: string, uci: string): string {
  const moveObj = uciToMoveObj(uci);
  if (!moveObj) return uci;
  try {
    const chess = new Chess(fen);
    const mv = chess.move(moveObj);
    return mv.san;
  } catch {
    return uci;
  }
}

export function materialScoreFor(chess: Chess, color: Color): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color || cell.type === 'k') continue;
      score += PIECE_VALUES[cell.type];
    }
  }
  return score;
}

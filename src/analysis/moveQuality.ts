import { Chess, type Color, type Square } from 'chess.js';
import type { AnalyzedMove, MoveQuality } from '../types/chess';
import { PIECE_VALUES } from './chessHelpers';
import { confirmedGain, isSafeFromCapture } from './mistakeAnalyzer';

/*
 * Chess.com-style move labels, worked out from data already stored per move
 * (no extra engine work):
 *   brilliant  best / near-best move that sacrifices a piece (not when already easily winning)
 *   best       exactly the engine's top move
 *   excellent  lost < 2% winning chance
 *   good       lost < 5% (smaller than an inaccuracy)
 *   miss       the opponent just made a mistake/blunder and this move failed to punish it
 *   inaccuracy / mistake / blunder   from the existing severity rules
 */

/** Centipawns from the mover's point of view (mate = ±10000). */
function cpFor(ev: { cp: number | null; mate: number | null }, mover: Color): number {
  const sign = mover === 'w' ? 1 : -1;
  if (ev.mate !== null) return (ev.mate > 0 ? 10000 : -10000) * sign;
  return (ev.cp ?? 0) * sign;
}

/** Does this move leave a piece (knight or bigger) where it can be won, on purpose? */
export function isSacrifice(m: AnalyzedMove): boolean {
  let before: Chess;
  let after: Chess;
  try {
    before = new Chess(m.fenBefore);
    after = new Chess(m.fenAfter);
  } catch {
    return false;
  }
  const mover = m.color;
  const captured = before.get(m.to as Square);
  const capturedValue = captured && captured.color !== mover ? PIECE_VALUES[captured.type] : 0;

  for (const row of after.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== mover || cell.type === 'p' || cell.type === 'k') continue;
      if (isSafeFromCapture(after, cell.square, mover)) continue;
      // Only count pieces this move put in danger (the moved piece, or one it stopped protecting).
      const wasAlreadyUnsafe = cell.square !== m.to && before.get(cell.square)?.type === cell.type && !isSafeFromCapture(before, cell.square, mover);
      if (wasAlreadyUnsafe) continue;
      // A capture that just trades equal (or better) material isn't a sacrifice.
      if (cell.square === m.to && capturedValue >= PIECE_VALUES[cell.type]) continue;
      return true;
    }
  }
  return false;
}

export function classifyMoveQuality(m: AnalyzedMove, prev: AnalyzedMove | null): MoveQuality {
  if (m.severity) {
    const opponentJustErred = prev !== null && (prev.severity === 'mistake' || prev.severity === 'blunder');
    if (opponentJustErred) {
      const hadMate = m.evalBefore.mate !== null && cpFor(m.evalBefore, m.color) > 0;
      const couldWinMaterial = confirmedGain(m.fenBefore, m.bestPvUci, m.color, 8) >= 2;
      if (hadMate || couldWinMaterial) return 'miss';
    }
    return m.severity;
  }

  const isBest = m.uci === m.bestMoveUci;
  if (isBest || m.winLoss < 1) {
    const before = cpFor(m.evalBefore, m.color);
    const after = cpFor(m.evalAfter, m.color);
    const notAlreadyWinning = before < 400;
    const stillFine = after > -50;
    if (notAlreadyWinning && stillFine && isSacrifice(m)) return 'brilliant';
  }
  if (isBest) return 'best';
  if (m.winLoss < 2) return 'excellent';
  return 'good';
}

/** Label every move of a game (each label depends on the move before it). */
export function labelMoves(moves: AnalyzedMove[]): AnalyzedMove[] {
  return moves.map((m, i) => ({ ...m, quality: classifyMoveQuality(m, i > 0 ? moves[i - 1] : null) }));
}

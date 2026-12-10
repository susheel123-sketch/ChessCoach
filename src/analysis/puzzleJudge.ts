import { Chess } from 'chess.js';
import { getSharedEngine } from '../engine/stockfishEngine';
import { computeCpLoss } from './chessHelpers';

/** Largest loss (in centipawns, 100 = one pawn) still accepted as a good move. */
export const ACCEPT_LOSS_CP = 30;
/** Search depth used to judge a move. Matches the game analysis depth. */
export const JUDGE_DEPTH = 11;

export interface JudgeResult {
  ok: boolean;
  lossCp: number;
  /** The engine's best reply after your move (UCI), or null if the game ends. */
  replyUci: string | null;
}

export function isAcceptableLoss(lossCp: number): boolean {
  return lossCp <= ACCEPT_LOSS_CP;
}

/** Asks the engine whether a move keeps the position about as good as its best move. */
export async function judgeUserMove(fen: string, uci: string): Promise<JudgeResult> {
  const engine = getSharedEngine();
  const chess = new Chess(fen);
  const mover = chess.turn();
  const before = await engine.evaluate(fen, JUDGE_DEPTH);

  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined });
  if (chess.isGameOver()) {
    // Only checkmate is accepted at the end of a line. Draws and other endings are not.
    const mate = chess.isCheckmate();
    return { ok: mate, lossCp: mate ? 0 : 999, replyUci: null };
  }

  const after = await engine.evaluate(chess.fen(), JUDGE_DEPTH);
  const lossCp = Math.max(0, computeCpLoss(before.eval, after.eval, mover));
  const replyUci = after.bestMoveUci && after.bestMoveUci.length >= 4 ? after.bestMoveUci : null;
  return { ok: isAcceptableLoss(lossCp), lossCp, replyUci };
}

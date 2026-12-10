import { Chess } from 'chess.js';
import { explainMove } from './openingExplorer';

export interface LineSteps {
  /** fens[0] is the start; fens[i] is the position after i moves. */
  fens: string[];
  /** SAN for each move, sans[i] goes from fens[i] to fens[i + 1]. */
  sans: string[];
  /** Short plain-English reason for each move. */
  hints: string[];
}

/** Plays one UCI move (e.g. "e2e4", "e7e8q") on a FEN. Returns the new FEN and SAN, or null if illegal. */
export function applyUci(fen: string, uci: string): { fen: string; san: string } | null {
  const chess = new Chess(fen);
  try {
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
    return { fen: chess.fen(), san: move.san };
  } catch {
    return null;
  }
}

/** Plays a list of UCI moves from a start position, stopping at the first illegal move. */
export function buildLineSteps(startFen: string, uciMoves: string[]): LineSteps {
  const steps: LineSteps = { fens: [startFen], sans: [], hints: [] };
  let fen = startFen;
  for (const uci of uciMoves) {
    const result = applyUci(fen, uci);
    if (!result) break;
    steps.hints.push(explainMove(fen, result.san)[0] ?? '');
    steps.sans.push(result.san);
    steps.fens.push(result.fen);
    fen = result.fen;
  }
  return steps;
}

/** Longest line you must find: 5 plies means three of your moves with two opponent replies between them. */
export const MAX_PLAN_PLIES = 5;

/**
 * The moves you must find, in order, starting from the puzzle position (you are to move).
 * Odd positions in the list are the opponent's replies, which are played for you.
 */
export function puzzlePlan(puzzle: { bestMoveUci: string; bestPvUci: string[] }): string[] {
  const pv = puzzle.bestPvUci.length > 0 && puzzle.bestPvUci[0] === puzzle.bestMoveUci
    ? puzzle.bestPvUci
    : [puzzle.bestMoveUci];
  return pv.slice(0, MAX_PLAN_PLIES);
}

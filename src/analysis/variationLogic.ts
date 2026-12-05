import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { EngineEval } from '../types/chess';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface MainLineMoveRef {
  uci: string;
  fenAfter: string;
}

export interface VariationMove {
  plyIndex: number;
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  evalAfter: EngineEval | null;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  isEvaluating: boolean;
}

export interface VariationState {
  branchPly: number;
  branchFen: string;
  branchEval: EngineEval | null;
  branchBestMoveUci: string | null;
  branchBestMoveSan: string | null;
  moves: VariationMove[];
  /** 0 = at branchFen, 1..moves.length = after variation move (cursor - 1) */
  cursor: number;
}

export type ExploreMoveResult =
  | { kind: 'illegal' }
  | { kind: 'advance_main'; nextPly: number }
  | {
      kind: 'variation_updated';
      variation: VariationState;
      needsEvalForMoveIndex: number | null;
    };

export interface ApplyExploreMoveInput {
  mainMoves: MainLineMoveRef[];
  mainPly: number;
  variation: VariationState | null;
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
  branchEval?: EngineEval | null;
  branchBestMoveUci?: string | null;
  branchBestMoveSan?: string | null;
}

export function applyExploreMove(input: ApplyExploreMoveInput): ExploreMoveResult {
  const {
    mainMoves,
    mainPly,
    variation,
    from,
    to,
    promotion,
    branchEval = null,
    branchBestMoveUci = null,
    branchBestMoveSan = null,
  } = input;

  const currentFen = variation
    ? variation.cursor === 0
      ? variation.branchFen
      : variation.moves[variation.cursor - 1].fenAfter
    : mainPly > 0 && mainMoves[mainPly - 1]
    ? mainMoves[mainPly - 1].fenAfter
    : START_FEN;

  const chess = new Chess(currentFen);
  let mv;
  try {
    mv = chess.move(promotion ? { from, to, promotion } : { from, to });
  } catch {
    return { kind: 'illegal' };
  }

  const playedUci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;

  // If on the main line (or standing right at the branch point), matching the game move advances the main line
  if (!variation || variation.cursor === 0) {
    const checkPly = variation ? variation.branchPly : mainPly;
    const nextMain = mainMoves[checkPly];
    if (nextMain && playedUci === nextMain.uci) {
      return { kind: 'advance_main', nextPly: checkPly + 1 };
    }
  }

  if (variation) {
    // If user played the exact existing move at cursor, just step forward in the variation
    const existingNext = variation.moves[variation.cursor];
    if (existingNext && playedUci === existingNext.uci) {
      return {
        kind: 'variation_updated',
        variation: {
          ...variation,
          cursor: variation.cursor + 1,
        },
        needsEvalForMoveIndex:
          existingNext.evalAfter === null && !existingNext.isEvaluating
            ? variation.cursor
            : null,
      };
    }

    // Truncate any later variation moves and continue from cursor
    const kept = variation.moves.slice(0, variation.cursor);
    const plyIndex = kept.length;
    const moveNumber = Math.floor((variation.branchPly + plyIndex) / 2) + 1;

    const newMove: VariationMove = {
      plyIndex,
      moveNumber,
      color: mv.color,
      san: mv.san,
      uci: playedUci,
      from: mv.from,
      to: mv.to,
      fenBefore: currentFen,
      fenAfter: chess.fen(),
      evalAfter: null,
      bestMoveUci: null,
      bestMoveSan: null,
      isEvaluating: true,
    };

    const nextMoves = [...kept, newMove];
    return {
      kind: 'variation_updated',
      variation: {
        ...variation,
        moves: nextMoves,
        cursor: nextMoves.length,
      },
      needsEvalForMoveIndex: nextMoves.length - 1,
    };
  }

  // Start a brand-new variation from mainPly
  const moveNumber = Math.floor(mainPly / 2) + 1;
  const firstMove: VariationMove = {
    plyIndex: 0,
    moveNumber,
    color: mv.color,
    san: mv.san,
    uci: playedUci,
    from: mv.from,
    to: mv.to,
    fenBefore: currentFen,
    fenAfter: chess.fen(),
    evalAfter: null,
    bestMoveUci: null,
    bestMoveSan: null,
    isEvaluating: true,
  };

  return {
    kind: 'variation_updated',
    variation: {
      branchPly: mainPly,
      branchFen: currentFen,
      branchEval,
      branchBestMoveUci,
      branchBestMoveSan,
      moves: [firstMove],
      cursor: 1,
    },
    needsEvalForMoveIndex: 0,
  };
}

export function stepVariation(
  variation: VariationState,
  direction: 'first' | 'prev' | 'next' | 'last'
): VariationState {
  let nextCursor = variation.cursor;
  if (direction === 'first') nextCursor = 0;
  else if (direction === 'prev') nextCursor = Math.max(0, variation.cursor - 1);
  else if (direction === 'next')
    nextCursor = Math.min(variation.moves.length, variation.cursor + 1);
  else if (direction === 'last') nextCursor = variation.moves.length;

  return nextCursor === variation.cursor ? variation : { ...variation, cursor: nextCursor };
}

export function exitVariation(variation: VariationState): { branchPly: number; variation: null } {
  return { branchPly: variation.branchPly, variation: null };
}

export function applyVariationEval(
  variation: VariationState,
  fenAfter: string,
  evalAfter: EngineEval,
  bestMoveUci: string | null,
  bestMoveSan: string | null
): VariationState {
  let changed = false;
  const moves = variation.moves.map((mv) => {
    if (mv.fenAfter === fenAfter) {
      changed = true;
      return {
        ...mv,
        evalAfter,
        bestMoveUci,
        bestMoveSan,
        isEvaluating: false,
      };
    }
    return mv;
  });
  return changed ? { ...variation, moves } : variation;
}

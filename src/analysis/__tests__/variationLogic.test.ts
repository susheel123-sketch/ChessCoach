import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  applyExploreMove,
  applyVariationEval,
  exitVariation,
  stepVariation,
  type MainLineMoveRef,
} from '../variationLogic';

function buildMainMoves(sans: string[]): MainLineMoveRef[] {
  const ch = new Chess();
  return sans.map((san) => {
    const mv = ch.move(san);
    return {
      uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
      fenAfter: ch.fen(),
    };
  });
}

describe('variationLogic', () => {
  const mainMoves = buildMainMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);

  it('rejects illegal moves without mutating state', () => {
    const res = applyExploreMove({
      mainMoves,
      mainPly: 0,
      variation: null,
      from: 'e2',
      to: 'e5',
    });
    expect(res.kind).toBe('illegal');
  });

  it('advances the main line when playing the same move as the actual game', () => {
    const res = applyExploreMove({
      mainMoves,
      mainPly: 0,
      variation: null,
      from: 'e2',
      to: 'e4',
    });
    expect(res).toEqual({ kind: 'advance_main', nextPly: 1 });

    // Also works mid-game
    const res2 = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: null,
      from: 'g1',
      to: 'f3',
    });
    expect(res2).toEqual({ kind: 'advance_main', nextPly: 3 });
  });

  it('branches into a new variation when playing a move different from the game', () => {
    const res = applyExploreMove({
      mainMoves,
      mainPly: 1, // after 1. e4 (Black to move; game move was 1... e5)
      variation: null,
      from: 'c7',
      to: 'c5', // Sicilian
      branchEval: { cp: 20, mate: null },
    });

    expect(res.kind).toBe('variation_updated');
    if (res.kind !== 'variation_updated') return;

    expect(res.needsEvalForMoveIndex).toBe(0);
    expect(res.variation.branchPly).toBe(1);
    expect(res.variation.cursor).toBe(1);
    expect(res.variation.moves).toHaveLength(1);
    expect(res.variation.moves[0].san).toBe('c5');
    expect(res.variation.moves[0].moveNumber).toBe(1);
    expect(res.variation.moves[0].color).toBe('b');
    expect(res.variation.moves[0].isEvaluating).toBe(true);
  });

  it('steps through variation moves and exits cleanly back to the branch ply', () => {
    const r1 = applyExploreMove({
      mainMoves,
      mainPly: 2, // after 1. e4 e5 (White played Nf3 in game)
      variation: null,
      from: 'f2',
      to: 'f4', // King's Gambit
    });
    if (r1.kind !== 'variation_updated') throw new Error('expected variation');

    const r2 = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: r1.variation,
      from: 'e5',
      to: 'f4',
    });
    if (r2.kind !== 'variation_updated') throw new Error('expected variation');
    expect(r2.variation.moves.map((m) => m.san)).toEqual(['f4', 'exf4']);
    expect(r2.variation.cursor).toBe(2);

    const prev = stepVariation(r2.variation, 'prev');
    expect(prev.cursor).toBe(1);
    const first = stepVariation(prev, 'first');
    expect(first.cursor).toBe(0);
    // Clamps at 0
    expect(stepVariation(first, 'prev').cursor).toBe(0);

    const last = stepVariation(first, 'last');
    expect(last.cursor).toBe(2);
    // Clamps at moves.length
    expect(stepVariation(last, 'next').cursor).toBe(2);

    const exited = exitVariation(last);
    expect(exited).toEqual({ branchPly: 2, variation: null });
  });

  it('truncates later variation moves when making a new move from the middle of a variation', () => {
    const r1 = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: null,
      from: 'd2',
      to: 'd4', // 2. d4
    });
    if (r1.kind !== 'variation_updated') throw new Error('expected variation');

    const r2 = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: r1.variation,
      from: 'e5',
      to: 'd4', // 2... exd4
    });
    if (r2.kind !== 'variation_updated') throw new Error('expected variation');

    const r3 = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: r2.variation,
      from: 'd1',
      to: 'd4', // 3. Qxd4
    });
    if (r3.kind !== 'variation_updated') throw new Error('expected variation');
    expect(r3.variation.moves.map((m) => m.san)).toEqual(['d4', 'exd4', 'Qxd4']);

    // Step back to cursor = 1 (after 2. d4), then play a DIFFERENT Black reply 2... Nc6
    const mid = stepVariation(stepVariation(r3.variation, 'prev'), 'prev');
    expect(mid.cursor).toBe(1);

    const rTrunc = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: mid,
      from: 'b8',
      to: 'c6', // 2... Nc6 replaces exd4, Qxd4
    });
    if (rTrunc.kind !== 'variation_updated') throw new Error('expected variation');

    expect(rTrunc.variation.moves.map((m) => m.san)).toEqual(['d4', 'Nc6']);
    expect(rTrunc.variation.cursor).toBe(2);
    expect(rTrunc.needsEvalForMoveIndex).toBe(1);
  });

  it('advances main line when stepping back to branch point (cursor 0) and playing the game move', () => {
    const r1 = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: null,
      from: 'f2',
      to: 'f4',
    });
    if (r1.kind !== 'variation_updated') throw new Error('expected variation');

    const atBranch = stepVariation(r1.variation, 'first');
    expect(atBranch.cursor).toBe(0);

    // Now play 2. Nf3 (the actual game move at ply 2)
    const backOnMain = applyExploreMove({
      mainMoves,
      mainPly: 2,
      variation: atBranch,
      from: 'g1',
      to: 'f3',
    });
    expect(backOnMain).toEqual({ kind: 'advance_main', nextPly: 3 });
  });

  it('applies live Stockfish evaluation updates immutably to matching variation move', () => {
    const r1 = applyExploreMove({
      mainMoves,
      mainPly: 1,
      variation: null,
      from: 'c7',
      to: 'c5',
    });
    if (r1.kind !== 'variation_updated') throw new Error('expected variation');

    const targetFen = r1.variation.moves[0].fenAfter;
    const updated = applyVariationEval(
      r1.variation,
      targetFen,
      { cp: 35, mate: null },
      'g1f3',
      'Nf3'
    );

    expect(updated.moves[0].isEvaluating).toBe(false);
    expect(updated.moves[0].evalAfter).toEqual({ cp: 35, mate: null });
    expect(updated.moves[0].bestMoveUci).toBe('g1f3');
    expect(updated.moves[0].bestMoveSan).toBe('Nf3');
    // Original state unchanged
    expect(r1.variation.moves[0].isEvaluating).toBe(true);
  });
});

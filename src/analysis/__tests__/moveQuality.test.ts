import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { AnalyzedMove } from '../../types/chess';
import { classifyMoveQuality, isSacrifice, labelMoves } from '../moveQuality';

/** Build an AnalyzedMove after playing `prelude` moves, then `san`. */
function mv(prelude: string[], san: string, over: Partial<AnalyzedMove> = {}): AnalyzedMove {
  const c = new Chess();
  prelude.forEach((m) => c.move(m));
  const fenBefore = c.fen();
  const played = c.move(san);
  return {
    ply: prelude.length + 1,
    moveNumber: Math.floor(prelude.length / 2) + 1,
    color: played.color,
    isUserMove: true,
    san: played.san,
    uci: played.from + played.to,
    from: played.from,
    to: played.to,
    fenBefore,
    fenAfter: c.fen(),
    evalBefore: { cp: 30, mate: null },
    evalAfter: { cp: 30, mate: null },
    bestMoveUci: played.from + played.to,
    bestMoveSan: played.san,
    bestPvUci: [],
    opponentReplyUci: null,
    opponentPvUci: [],
    cpLoss: 0,
    winLoss: 0,
    severity: null,
    phase: 'opening',
    category: null,
    reason: null,
    ...over,
  };
}

const FRIED_LIVER = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5'];

describe('move quality labels', () => {
  it('spots a real sacrifice (Fried Liver 6.Nxf7)', () => {
    expect(isSacrifice(mv(FRIED_LIVER, 'Nxf7'))).toBe(true);
  });

  it('does not call an even trade a sacrifice', () => {
    expect(isSacrifice(mv(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], 'Bxc6'))).toBe(false);
  });

  it('does not call a safe developing move a sacrifice', () => {
    expect(isSacrifice(mv(['e4', 'e5'], 'Nf3'))).toBe(false);
  });

  it('labels the best sacrifice brilliant, but not when already easily winning', () => {
    const m = mv(FRIED_LIVER, 'Nxf7', { evalBefore: { cp: 40, mate: null }, evalAfter: { cp: 60, mate: null } });
    expect(classifyMoveQuality(m, null)).toBe('brilliant');
    const crushing = { ...m, evalBefore: { cp: 900, mate: null }, evalAfter: { cp: 950, mate: null } };
    expect(classifyMoveQuality(crushing, null)).toBe('best');
  });

  it('labels best, excellent and good by how much winning chance was lost', () => {
    const base = mv(['e4', 'e5'], 'Nf3');
    expect(classifyMoveQuality(base, null)).toBe('best');
    expect(classifyMoveQuality({ ...base, bestMoveUci: 'b1c3', winLoss: 1.5 }, null)).toBe('excellent');
    expect(classifyMoveQuality({ ...base, bestMoveUci: 'b1c3', winLoss: 3.5 }, null)).toBe('good');
    expect(classifyMoveQuality({ ...base, bestMoveUci: 'b1c3', winLoss: 12, severity: 'mistake' }, null)).toBe('mistake');
  });

  it("labels a 'miss' when the opponent blundered and the punishment was skipped", () => {
    // Black just played ...Qh4?? hanging the queen to Nxh4; White plays a3 instead.
    const pre = ['e4', 'e5', 'Nf3', 'Qh4'];
    const opp = { ...mv(pre.slice(0, 3), 'Qh4'), isUserMove: false, severity: 'blunder' as const };
    const mine = mv(pre, 'a3', {
      severity: 'blunder',
      winLoss: 40,
      bestMoveUci: 'f3h4',
      bestMoveSan: 'Nxh4',
      bestPvUci: ['f3h4', 'g8f6', 'h4f3'],
    });
    expect(classifyMoveQuality(mine, opp)).toBe('miss');
    expect(classifyMoveQuality(mine, null)).toBe('blunder');
  });

  it('labels every move of a game', () => {
    const moves = labelMoves([mv([], 'e4'), mv(['e4'], 'e5')]);
    expect(moves.every((m) => m.quality === 'best')).toBe(true);
  });
});

describe('explore-mode labels', () => {
  it('labels an explored sacrifice brilliant once both evals are known', async () => {
    const { labelVariationMoves } = await import('../moveQuality');
    const c = new Chess();
    FRIED_LIVER.forEach((m) => c.move(m));
    const fenBefore = c.fen();
    const played = c.move('Nxf7');
    const variation = {
      branchPly: 10,
      branchFen: fenBefore,
      branchEval: { cp: 40, mate: null },
      branchBestMoveUci: 'g5f7',
      branchBestMoveSan: 'Nxf7',
      cursor: 1,
      moves: [
        {
          plyIndex: 11, moveNumber: 6, color: 'w' as const, san: played.san, uci: 'g5f7',
          from: 'g5', to: 'f7', fenBefore, fenAfter: c.fen(),
          evalAfter: { cp: 60, mate: null }, bestMoveUci: 'e8f7', bestMoveSan: 'Kxf7', isEvaluating: false,
        },
      ],
    };
    expect(labelVariationMoves(variation)).toEqual(['brilliant']);
    // Still thinking: no label yet
    expect(labelVariationMoves({ ...variation, moves: [{ ...variation.moves[0], evalAfter: null }] })).toEqual([null]);
  });
});

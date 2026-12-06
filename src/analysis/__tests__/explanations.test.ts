import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { confirmedGain, explainMistake, type ExplainMistakeInput } from '../mistakeAnalyzer';

function afterMove(fen: string, san: string): string {
  const c = new Chess(fen);
  c.move(san);
  return c.fen();
}

describe('honest mistake explanations', () => {
  it('does not call a rook check a "fork" when it only leads to an even trade', () => {
    // Black's Re1+ checks the king and hits the a1 rook, but White just trades rooks.
    const fenBefore = '4r1k1/4rppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const res = explainMistake({
      fenBefore,
      fenAfter: afterMove(fenBefore, 'h3'),
      playedUci: 'h2h3',
      playedSan: 'h3',
      bestMoveUci: 'a1a7',
      bestMoveSan: 'Ra7',
      bestPvUci: ['a1a7', 'g8f8'],
      opponentReplyUci: 'e7e1',
      opponentPvUci: ['e7e1', 'a1e1', 'e8e1', 'g1h2'],
      evalBefore: { cp: 0, mate: null },
      evalAfter: { cp: -60, mate: null },
      mover: 'w',
      severity: 'inaccuracy',
    });
    expect(res.reason.toLowerCase()).not.toContain('fork');
  });

  it('does not call an even bishop-for-knight trade a bad trade', () => {
    const c = new Chess();
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'].forEach((m) => c.move(m));
    const fenBefore = c.fen();
    const res = explainMistake({
      fenBefore,
      fenAfter: afterMove(fenBefore, 'Bxc6'),
      playedUci: 'b5c6',
      playedSan: 'Bxc6',
      bestMoveUci: 'b5a4',
      bestMoveSan: 'Ba4',
      bestPvUci: ['b5a4', 'g8f6'],
      opponentReplyUci: 'd7c6',
      opponentPvUci: ['d7c6', 'e1g1'],
      evalBefore: { cp: 40, mate: null },
      evalAfter: { cp: -15, mate: null },
      mover: 'w',
      severity: 'inaccuracy',
    });
    expect(res.category).not.toBe('bad_trade');
    expect(res.reason).toContain('evaluation went from +0.4 to −0.1');
  });

  it("describes the opponent's mistake from the opponent's side", () => {
    // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Be7 4.Ng5?? where White is the OPPONENT
    const c = new Chess();
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Be7'].forEach((m) => c.move(m));
    const fenBefore = c.fen();
    const input: ExplainMistakeInput = {
      fenBefore,
      fenAfter: afterMove(fenBefore, 'Ng5'),
      playedUci: 'f3g5',
      playedSan: 'Ng5',
      bestMoveUci: 'd2d4',
      bestMoveSan: 'd4',
      bestPvUci: ['d2d4'],
      opponentReplyUci: 'e7g5',
      opponentPvUci: ['e7g5', 'd2d4'],
      evalBefore: { cp: 40, mate: null },
      evalAfter: { cp: -310, mate: null },
      mover: 'w',
      severity: 'blunder',
      isUserMove: false,
    };
    const res = explainMistake(input);
    expect(res.category).toBe('hanging_piece');
    expect(res.reason).toContain('their knight');
    expect(res.reason).not.toContain('your knight');

    const mine = explainMistake({ ...input, isUserMove: true });
    expect(mine.reason).toContain('your knight');
  });

  it('does not invent reasons when nothing tactical happens', () => {
    const fenBefore = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const res = explainMistake({
      fenBefore,
      fenAfter: afterMove(fenBefore, 'g4'),
      playedUci: 'g2g4',
      playedSan: 'g4',
      bestMoveUci: 'e2e4',
      bestMoveSan: 'e4',
      bestPvUci: ['e2e4', 'e7e5'],
      opponentReplyUci: 'd7d5',
      opponentPvUci: ['d7d5', 'h2h3'],
      evalBefore: { cp: 30, mate: null },
      evalAfter: { cp: -90, mate: null },
      mover: 'w',
      severity: 'mistake',
    });
    expect(res.category).toBe('positional');
    expect(res.reason).not.toMatch(/activity|control/);
    expect(res.reason).toContain('No immediate tactic');
  });

  it('confirmedGain waits for the recapture before counting material', () => {
    // White QxQ, Black KxQ: an even trade, even if we stop counting early.
    const fen = '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1';
    expect(confirmedGain(fen, ['d1d8', 'e8d8', 'e1e2', 'd8e7'], 'w', 1)).toBe(0);
    expect(confirmedGain(fen, ['d1d8', 'e8d8', 'e1e2', 'd8e7'], 'w', 3)).toBe(0);
    // If Black can't recapture, the queen really is won.
    const hanging = '3q3k/8/8/8/8/8/8/3QK3 w - - 0 1';
    expect(confirmedGain(hanging, ['d1d8', 'h8h7', 'e1e2'], 'w', 3)).toBe(9);
  });
});

describe('upgrading saved analyses', () => {
  it('regenerates old explanations without the engine', async () => {
    const { refreshExplanations, EXPLANATION_VERSION } = await import('../mistakeAnalyzer');
    const c = new Chess();
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'].forEach((m) => c.move(m));
    const fenBefore = c.fen();
    const old = {
      gameId: 'g',
      analyzedAt: 1,
      depth: 11,
      accuracy: 90,
      counts: { inaccuracy: 1, mistake: 0, blunder: 0 },
      moves: [
        {
          ply: 7, moveNumber: 4, color: 'w' as const, isUserMove: true, san: 'Bxc6', uci: 'b5c6',
          from: 'b5', to: 'c6', fenBefore, fenAfter: afterMove(fenBefore, 'Bxc6'),
          evalBefore: { cp: 40, mate: null }, evalAfter: { cp: -15, mate: null },
          bestMoveUci: 'b5a4', bestMoveSan: 'Ba4', bestPvUci: ['b5a4', 'g8f6'],
          opponentReplyUci: 'd7c6', opponentPvUci: ['d7c6', 'e1g1'],
          cpLoss: 55, winLoss: 6, severity: 'inaccuracy' as const, phase: 'opening' as const,
          category: 'bad_trade' as const, reason: 'This capture on c6 led to a bad trade that lost material.',
        },
      ],
    };
    const upgraded = refreshExplanations(old);
    expect(upgraded.explainVersion).toBe(EXPLANATION_VERSION);
    expect(upgraded.moves[0].category).not.toBe('bad_trade');
    expect(upgraded.moves[0].reason).not.toContain('bad trade');
  });
});

describe('real game: 20...Nd5?? (reported by user)', () => {
  it('explains that the knight is lost because exd5 would expose the e7 bishop', () => {
    const fenBefore = '2r2rk1/4bppp/p3pn2/1b6/8/PBB5/1P1N1PPP/R3R1K1 b - - 0 20';
    const res = explainMistake({
      fenBefore,
      fenAfter: afterMove(fenBefore, 'Nd5'),
      playedUci: 'f6d5',
      playedSan: 'Nd5',
      bestMoveUci: 'f6d7',
      bestMoveSan: 'Nd7',
      bestPvUci: ['f6d7', 'd2e4'],
      opponentReplyUci: 'b3d5',
      opponentPvUci: ['b3d5', 'f8d8', 'a3a4', 'd8d5', 'a4b5', 'a6b5', 'd2f1', 'b5b4', 'c3d2'],
      evalBefore: { cp: -10, mate: null },
      evalAfter: { cp: 410, mate: null },
      mover: 'b',
      severity: 'blunder',
    });
    expect(res.category).toBe('hanging_piece');
    expect(res.reason).toContain('your knight');
    expect(res.reason).toContain('exd5');
    expect(res.reason).toContain('bishop on e7');
    expect(res.reason).toContain('rook on e1');
  });
});

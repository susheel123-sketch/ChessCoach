import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  computeCpLoss,
  computeWinLoss,
  detectPhase,
  evalToWinPercent,
  formatEval,
} from '../chessHelpers';
import { classifySeverity, explainMistake } from '../mistakeAnalyzer';
import { buildCrossGameInsights } from '../gameRunner';
import { SAMPLE_GAMES } from '../../data/sampleGames';
import type { AnalyzedGame } from '../../types/chess';

describe('chessHelpers & sample games', () => {
  it('loads every built-in sample PGN legally', () => {
    for (const g of SAMPLE_GAMES) {
      const ch = new Chess();
      ch.loadPgn(g.pgn);
      expect(ch.history().length).toBeGreaterThan(6);
    }
  });

  it('computes phase accurately across opening, middlegame, and endgame', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(detectPhase(startFen, 1)).toBe('opening');

    const midFen = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P1b1/2NP1N2/PPP2PPP/R2Q1RK1 w - - 4 9';
    expect(detectPhase(midFen, 24)).toBe('middlegame');

    const endFen = '8/5pk1/6p1/8/3R4/5P2/6PP/6K1 w - - 0 38';
    expect(detectPhase(endFen, 75)).toBe('endgame');
  });

  it('formats centipawn and mate evaluations cleanly', () => {
    expect(formatEval({ cp: 145, mate: null })).toBe('+1.5');
    expect(formatEval({ cp: -230, mate: null })).toBe('-2.3');
    expect(formatEval({ cp: null, mate: 3 })).toBe('+M3');
    expect(formatEval({ cp: null, mate: -2 })).toBe('-M2');
  });

  it('computes win% and cp loss from mover perspective', () => {
    const before = { cp: 50, mate: null };
    const after = { cp: -250, mate: null };
    expect(computeCpLoss(before, after, 'w')).toBe(300);
    expect(computeWinLoss(before, after, 'w')).toBeGreaterThan(20);
    expect(evalToWinPercent({ cp: 0, mate: null }, 'w')).toBeCloseTo(50, 1);
  });
});

describe('mistakeAnalyzer', () => {
  it('classifies inaccuracy, mistake, and blunder based on eval drops', () => {
    expect(
      classifySeverity(80, 6.5, { cp: 30, mate: null }, { cp: -50, mate: null }, 'w')
    ).toBe('inaccuracy');

    expect(
      classifySeverity(180, 13, { cp: 40, mate: null }, { cp: -140, mate: null }, 'w')
    ).toBe('mistake');

    expect(
      classifySeverity(400, 32, { cp: 50, mate: null }, { cp: -350, mate: null }, 'w')
    ).toBe('blunder');

    expect(
      classifySeverity(10, 1, { cp: 50, mate: null }, { cp: 40, mate: null }, 'w')
    ).toBeNull();
  });

  it('explains a bad trade (knight for pawn) and leaving a knight undefended', () => {
    // 1. e4 e5 2. Nf3 Nc6 3. Nxe5?? -> bad trade (knight for pawn)
    const ch = new Chess();
    ch.move('e4');
    ch.move('e5');
    ch.move('Nf3');
    ch.move('Nc6');
    const fenBeforeTrade = ch.fen();
    ch.move('Nxe5');
    const fenAfterTrade = ch.fen();

    const tradeRes = explainMistake({
      fenBefore: fenBeforeTrade,
      fenAfter: fenAfterTrade,
      playedUci: 'f3e5',
      playedSan: 'Nxe5',
      bestMoveUci: 'f1c4',
      bestMoveSan: 'Bc4',
      bestPvUci: ['f1c4', 'g8f6'],
      opponentReplyUci: 'c6e5',
      opponentPvUci: ['c6e5', 'd2d4'],
      evalBefore: { cp: 30, mate: null },
      evalAfter: { cp: -320, mate: null },
      mover: 'w',
      severity: 'blunder',
    });

    expect(tradeRes.category).toBe('bad_trade');
    expect(tradeRes.reason.toLowerCase()).toContain('knight');

    // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Be7 4. Ng5?? -> moves knight onto g5 attacked by Be7 (undefended)
    const ch2 = new Chess();
    ch2.move('e4');
    ch2.move('e5');
    ch2.move('Nf3');
    ch2.move('Nc6');
    ch2.move('Bc4');
    ch2.move('Be7');
    const fenBeforeHang = ch2.fen();
    ch2.move('Ng5');
    const fenAfterHang = ch2.fen();

    const hangRes = explainMistake({
      fenBefore: fenBeforeHang,
      fenAfter: fenAfterHang,
      playedUci: 'f3g5',
      playedSan: 'Ng5',
      bestMoveUci: 'd2d4',
      bestMoveSan: 'd4',
      bestPvUci: ['d2d4'],
      opponentReplyUci: 'e7g5',
      opponentPvUci: ['e7g5'],
      evalBefore: { cp: 40, mate: null },
      evalAfter: { cp: -310, mate: null },
      mover: 'w',
      severity: 'blunder',
    });

    expect(hangRes.category).toBe('hanging_piece');
    expect(hangRes.reason.toLowerCase()).toContain('knight');
    expect(hangRes.reason.toLowerCase()).toContain('undefended');
  });

  it('detects a missed knight fork', () => {
    // White knight on d5 can fork king e8 and rook a8 via Nc7+, instead plays a3
    const forkBoard = new Chess('r3k3/8/8/3N4/8/8/P7/4K3 w - - 0 1');
    const fenBefore = forkBoard.fen();
    forkBoard.move('a3');
    const fenAfter = forkBoard.fen();

    const res = explainMistake({
      fenBefore,
      fenAfter,
      playedUci: 'a2a3',
      playedSan: 'a3',
      bestMoveUci: 'd5c7',
      bestMoveSan: 'Nc7+',
      bestPvUci: ['d5c7', 'e8d7', 'c7a8'],
      opponentReplyUci: 'a8c8',
      opponentPvUci: ['a8c8'],
      evalBefore: { cp: 550, mate: null },
      evalAfter: { cp: -180, mate: null },
      mover: 'w',
      severity: 'blunder',
    });

    expect(res.category).toBe('missed_tactic');
    expect(res.reason.toLowerCase()).toContain('fork');
  });

  it('detects missing a forced checkmate', () => {
    const ch = new Chess('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1');
    const fenBefore = ch.fen();
    ch.move('h3');
    const fenAfter = ch.fen();

    const res = explainMistake({
      fenBefore,
      fenAfter,
      playedUci: 'h2h3',
      playedSan: 'h3',
      bestMoveUci: 'd1d8',
      bestMoveSan: 'Qd8#',
      bestPvUci: ['d1d8'],
      opponentReplyUci: 'h7h6',
      opponentPvUci: ['h7h6'],
      evalBefore: { cp: null, mate: 1 },
      evalAfter: { cp: 900, mate: null },
      mover: 'w',
      severity: 'blunder',
    });

    expect(res.category).toBe('missed_mate');
    expect(res.reason.toLowerCase()).toContain('checkmate');
  });
});

describe('buildCrossGameInsights', () => {
  it('aggregates phase, category, opening report, and puzzles', () => {
    const g = SAMPLE_GAMES[0];
    const mockAnalysis: AnalyzedGame = {
      gameId: g.id,
      analyzedAt: Date.now(),
      depth: 11,
      accuracy: 78.4,
      counts: { inaccuracy: 0, mistake: 1, blunder: 1 },
      moves: [
        {
          ply: 1,
          moveNumber: 1,
          color: 'w',
          isUserMove: true,
          san: 'e4',
          uci: 'e2e4',
          from: 'e2',
          to: 'e4',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          evalBefore: { cp: 20, mate: null },
          evalAfter: { cp: 20, mate: null },
          bestMoveUci: 'e2e4',
          bestMoveSan: 'e4',
          bestPvUci: ['e2e4'],
          opponentReplyUci: 'e7e5',
          opponentPvUci: ['e7e5'],
          cpLoss: 0,
          winLoss: 0,
          severity: null,
          phase: 'opening',
          category: null,
          reason: null,
        },
        {
          ply: 19,
          moveNumber: 10,
          color: 'w',
          isUserMove: true,
          san: 'Nd5',
          uci: 'c3d5',
          from: 'c3',
          to: 'd5',
          fenBefore: 'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 10',
          fenAfter: 'r1bq1rk1/pppp1ppp/2n2n2/2bNp3/2B1P3/3P1N2/PPP2PPP/R1BQ1RK1 b - - 1 10',
          evalBefore: { cp: 30, mate: null },
          evalAfter: { cp: -320, mate: null },
          bestMoveUci: 'h2h3',
          bestMoveSan: 'h3',
          bestPvUci: ['h2h3'],
          opponentReplyUci: 'f6d5',
          opponentPvUci: ['f6d5'],
          cpLoss: 350,
          winLoss: 30,
          severity: 'blunder',
          phase: 'middlegame',
          category: 'hanging_piece',
          reason: 'This left your knight undefended.',
        },
      ],
    };

    const insights = buildCrossGameInsights([g], { [g.id]: mockAnalysis });
    expect(insights.analyzedCount).toBe(1);
    expect(insights.totalUserMistakes).toBe(1);
    expect(insights.byPhase.find((p) => p.phase === 'middlegame')?.blunder).toBe(1);
    expect(insights.byCategory[0].category).toBe('hanging_piece');
    expect(insights.openings[0].losses).toBe(1);
    expect(insights.puzzles).toHaveLength(1);
    expect(insights.puzzles[0].bestMoveSan).toBe('h3');
  });

  it('mixes puzzles from different games instead of grouping them by game', () => {
    const [g1, g2] = SAMPLE_GAMES;
    const blunder = (ply: number) => ({
      ply,
      moveNumber: Math.ceil(ply / 2),
      color: 'w' as const,
      isUserMove: true,
      san: 'h3',
      uci: 'h2h3',
      from: 'h2',
      to: 'h3',
      fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      fenAfter: 'rnbqkbnr/pppppppp/8/8/8/7P/PPPPPPP1/RNBQKBNR b KQkq - 0 1',
      evalBefore: { cp: 30, mate: null },
      evalAfter: { cp: -320, mate: null },
      bestMoveUci: 'e2e4',
      bestMoveSan: 'e4',
      bestPvUci: ['e2e4'],
      opponentReplyUci: null,
      opponentPvUci: [],
      cpLoss: 350,
      winLoss: 30,
      severity: 'blunder' as const,
      phase: 'middlegame' as const,
      category: 'hanging_piece' as const,
      reason: 'Test blunder.',
    });
    const analysis = (gameId: string): AnalyzedGame => ({
      gameId,
      analyzedAt: 0,
      depth: 11,
      accuracy: 50,
      counts: { inaccuracy: 0, mistake: 0, blunder: 3 },
      moves: [blunder(11), blunder(21), blunder(31)],
    });
    const insights = buildCrossGameInsights([g1, g2], {
      [g1.id]: analysis(g1.id),
      [g2.id]: analysis(g2.id),
    });
    expect(insights.puzzles.map((p) => p.gameId)).toEqual([g1.id, g2.id, g1.id, g2.id, g1.id, g2.id]);
  });
});

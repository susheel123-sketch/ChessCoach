import { describe, expect, it } from 'vitest';
import { buildPlan, evalInWords } from '../positionIdeas';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const text = (fen: string, side: 'w' | 'b') => {
  const p = buildPlan(fen, side);
  return [p.summary, ...[...p.urgent, ...p.plan].flatMap((x) => [x.title, x.why, x.how ?? ''])].join(' ');
};

describe('plan for this position', () => {
  it('plans for your side, not the side to move', () => {
    // Start position, White to move, but you are Black.
    const plan = buildPlan(START, 'b');
    const all = text(START, 'b');
    expect(plan.side).toBe('b');
    expect(all).toMatch(/White to move/);
    expect(all).not.toMatch(/e1/);
    expect(all).toMatch(/knight g8 → /);
  });

  it('in the opening, puts development first and names good squares', () => {
    const plan = buildPlan(START, 'w');
    expect(plan.phase).toBe('opening');
    expect(plan.plan[0].title).toMatch(/Develop/);
    expect(plan.plan[0].how).toMatch(/knight g1 → (f3|e2|h3)/);
  });

  it('says what blocks castling', () => {
    // After 1.e4 e5 2.Nf3 Nc6: White's bishop on f1 is in the way.
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    expect(text(fen, 'w')).toMatch(/castle kingside, first move your bishop on f1/);
  });

  it('says when you can castle right now', () => {
    const fen = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    expect(text(fen, 'w')).toMatch(/You can castle right now kingside/);
  });

  it('warns first about a piece in danger, and names the attacker', () => {
    const plan = buildPlan('4k3/8/8/8/3p4/4N3/8/4K3 w - - 0 1', 'w');
    expect(plan.urgent[0].title).toBe('Save your knight on e3');
    expect(plan.urgent[0].why).toMatch(/pawn on d4/);
  });

  it('treats a defended piece attacked by a cheaper one as in danger', () => {
    // Black knight on d5, defended by the e6 pawn, attacked by White's c4 pawn.
    const plan = buildPlan('4k3/8/4p3/3n4/2P5/8/8/4K3 b - - 0 1', 'b');
    expect(plan.urgent.some((u) => u.title === 'Save your knight on d5')).toBe(true);
  });

  it('points at an enemy piece you can win', () => {
    const plan = buildPlan('4k3/8/8/8/3p4/2B5/8/4K3 w - - 0 1', 'w');
    expect(plan.urgent.some((u) => u.title === 'You can win the pawn on d4')).toBe(true);
  });

  it('spots a checkmate threat against you', () => {
    // White to move. Black's queen on h4 and bishop on c5 both hit f2: Qxf2 is mate.
    const fen = 'r1b1k1nr/pppp1ppp/2n5/2b1p3/2B1P2q/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1';
    const threat = buildPlan(fen, 'w').urgent.find((u) => /threatens checkmate/.test(u.title));
    expect(threat?.why).toMatch(/Qxf2#/);
    expect(buildPlan(START, 'w').urgent).toHaveLength(0);
  });

  it('in an endgame, says to stop their passed pawn and bring the king', () => {
    const fen = '8/8/8/2k5/8/8/1p6/6K1 w - - 0 1';
    const plan = buildPlan(fen, 'w');
    expect(plan.phase).toBe('endgame');
    const all = text(fen, 'w');
    expect(all).toMatch(/Stop the passed pawn on b2/);
    expect(all).toMatch(/b1/);
  });

  it('gives material advice when ahead', () => {
    const fen = '4k3/pppp4/8/8/8/8/PPPPQ3/4K3 w - - 0 1';
    expect(text(fen, 'w')).toMatch(/Trade pieces/);
  });

  it('turns the engine score into words for your side', () => {
    expect(evalInWords(20, null, 'w')).toBe('The position is about equal.');
    expect(evalInWords(-300, null, 'b')).toBe('You are winning.');
    expect(evalInWords(150, null, 'b')).toBe('Your opponent is clearly better.');
    expect(evalInWords(null, -2, 'b')).toBe('You have a forced mate in 2.');
  });

  it('stops at checkmate', () => {
    const mated = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const plan = buildPlan(mated, 'w');
    expect(plan.summary).toMatch(/Checkmate/);
    expect(plan.plan).toHaveLength(0);
  });
});

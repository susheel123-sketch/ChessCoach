import { describe, expect, it } from 'vitest';
import { planFromLine } from '../movePlan';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('plan from the engine line', () => {
  it('lists only your moves, each with a short purpose', () => {
    // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.O-O Nf6
    const plan = planFromLine(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1', 'g8f6'], 'w')!;
    expect(plan.steps.map((s) => s.san)).toEqual(['e4', 'Nf3', 'Bc4', 'O-O']);
    expect(plan.steps.map((s) => s.purpose)).toEqual([
      'claim the centre',
      'develop the knight',
      'develop the bishop',
      'castle: king to safety',
    ]);
    expect(plan.goal).toBe('Take the centre, finish your development, then get your king safe.');
  });

  it('plans for Black when you are Black, after White\'s expected move', () => {
    const plan = planFromLine(START, ['e2e4', 'c7c5', 'g1f3', 'd7d6'], 'b')!;
    expect(plan.steps.map((s) => `${s.moveNo} ${s.san}`)).toEqual(['1... c5', '2... d6']);
    expect(plan.line).toBe('1. e4 c5 2. Nf3 d6');
  });

  it('stops after five of your moves', () => {
    const line = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
    expect(planFromLine(START, line, 'w')!.steps).toHaveLength(5);
  });

  it('tells a trade from winning material', () => {
    // Knights trade on d5: 1.Nxd5 Nxd5
    const fen = '4k3/8/5n2/3n4/8/2N5/8/4K3 w - - 0 1';
    expect(planFromLine(fen, ['c3d5', 'f6d5'], 'w')!.steps[0].purpose).toBe('trade knights');
    const loose = '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1';
    expect(planFromLine(loose, ['c3d5'], 'w')!.steps[0].purpose).toBe('win the knight');
  });

  it('calls an exchange that keeps material even a trade, not a win', () => {
    // 1.Nxc6 (knight takes knight) dxc6: even.
    const fen = 'r1bqkbnr/ppp2ppp/2n5/3pp3/3NP3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
    expect(planFromLine(fen, ['d4c6', 'b7c6'], 'w')!.steps[0].purpose).toBe('trade knights');
    // Black's view of the same line: b7xc6 takes back.
    const asBlack = planFromLine(fen, ['d4c6', 'b7c6'], 'b')!;
    expect(asBlack.steps[0].purpose).toBe('take back the knight');
  });

  it('names threats, escapes and pawn plans', () => {
    // Bishop on c4 attacked by the d5 pawn: moving it is getting it out of danger.
    const danger = '4k3/8/8/3p4/2B5/8/8/4K3 w - - 0 1';
    expect(planFromLine(danger, ['c4b3'], 'w')!.steps[0].purpose).toBe('get the bishop out of danger');
    // Knight jumps to attack a loose rook.
    const fork = '4k3/8/8/r7/8/8/8/1N2K3 w - - 0 1';
    expect(planFromLine(fork, ['b1c3'], 'w')!.steps[0].purpose).not.toBe('reposition the knight');
    const space = '4k3/pppp4/8/8/8/8/P7/4K3 w - - 0 1';
    expect(planFromLine(space, ['a2a4'], 'w')!.steps[0].purpose).toBe('gain space on the queenside');
  });

  it('says checkmate plainly', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const plan = planFromLine(fen, ['a1a8'], 'w')!;
    expect(plan.steps[0].purpose).toBe('checkmate');
    expect(plan.goal).toMatch(/forced checkmate/);
  });

  it('returns null when the line has none of your moves or is illegal', () => {
    expect(planFromLine(START, ['e2e4'], 'b')).toBeNull();
    expect(planFromLine(START, ['e2e5'], 'w')).toBeNull();
  });
});

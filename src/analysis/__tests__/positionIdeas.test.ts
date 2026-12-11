import { describe, expect, it } from 'vitest';
import { planGuidelines } from '../positionIdeas';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('plan guidelines', () => {
  it('at the start, asks about development and the centre', () => {
    const text = planGuidelines(START).join(' ');
    expect(text).toMatch(/starting squares/);
    expect(text).toMatch(/centre/);
  });

  it('warns about a hanging piece first', () => {
    // White knight on e3 is attacked by the black pawn on d4 and nothing defends it.
    const first = planGuidelines('4k3/8/8/8/3p4/4N3/8/4K3 w - - 0 1')[0];
    expect(first).toMatch(/knight on e3 is attacked/);
  });

  it('points at an undefended enemy piece', () => {
    const text = planGuidelines('4k3/8/8/8/3p4/2B5/8/4K3 w - - 0 1').join(' ');
    expect(text).toMatch(/enemy pawn on d4 has no defender/);
  });

  it('always ends with the two general questions', () => {
    const list = planGuidelines(START);
    expect(list.length).toBeLessThanOrEqual(6);
    expect(list.some((g) => g.includes('opponent'))).toBe(true);
    expect(list.some((g) => g.includes('leave a piece hanging'))).toBe(true);
  });

  it('does not name example moves', () => {
    const text = planGuidelines(START).join(' ');
    expect(text).not.toMatch(/Example moves/i);
  });
});

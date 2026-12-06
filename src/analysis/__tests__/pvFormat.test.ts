import { describe, expect, it } from 'vitest';
import { formatLineEval, pvToMoves, toFigurine } from '../pvFormat';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('pvFormat', () => {
  it('numbers White moves and converts pieces to figurines', () => {
    const moves = pvToMoves(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(moves.map((m) => `${m.number ?? ''}${m.san}`)).toEqual(['1.e4', 'e5', '2.♘f3', '♘c6']);
  });

  it('starts a Black-to-move line with "N..."', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const moves = pvToMoves(fen, ['e7e5', 'g1f3']);
    expect(moves[0].number).toBe('1...');
    expect(moves[1].number).toBe('2.');
  });

  it('stops at the first illegal move', () => {
    expect(pvToMoves(START, ['e2e4', 'e2e4'])).toHaveLength(1);
  });

  it('formats promotions with figurines', () => {
    expect(toFigurine('e8=Q+')).toBe('e8=♕+');
    expect(toFigurine('Nxf7')).toBe('♘xf7');
  });

  it('formats scores like Lichess', () => {
    expect(formatLineEval({ cp: 28, mate: null })).toBe('+0.28');
    expect(formatLineEval({ cp: -150, mate: null })).toBe('-1.50');
    expect(formatLineEval({ cp: 0, mate: null })).toBe('0.00');
    expect(formatLineEval({ cp: null, mate: 3 })).toBe('#3');
    expect(formatLineEval({ cp: null, mate: -2 })).toBe('#-2');
  });
});

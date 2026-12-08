import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  applyBotMove,
  buildFenFromEditor,
  buildGameRecordFromBotGame,
  parseFenToEditorGrid,
  undoToUserTurn,
  validateCustomFen,
} from '../botGameLogic';
import { START_FEN } from '../variationLogic';

describe('botGameLogic', () => {
  it('validates custom FENs including 4-field FENs and rejects invalid ones', () => {
    const valid = validateCustomFen(
      'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.turn).toBe('w');
      expect(valid.result.status).toBe('playing');
    }

    const shortFen = validateCustomFen(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -'
    );
    expect(shortFen.ok).toBe(true);

    const invalid = validateCustomFen('not a valid fen');
    expect(invalid.ok).toBe(false);
  });

  it('plays moves from a custom FEN and detects checkmate', () => {
    // Fool's mate setup: Black to play Qh4#
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';
    const res = applyBotMove(fen, [], { from: 'd8', to: 'h4' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.lastEntry.san).toBe('Qh4#');
    expect(res.lastEntry.moveNumber).toBe(2);
    expect(res.lastEntry.color).toBe('b');
    expect(res.result.status).toBe('checkmate');
    expect(res.result.winner).toBe('b');
  });

  it('undoes back to the user turn cleanly', () => {
    const r1 = applyBotMove(START_FEN, [], { from: 'e2', to: 'e4' });
    if (!r1.ok) throw new Error('move 1 failed');
    const r2 = applyBotMove(START_FEN, r1.moves, { from: 'e7', to: 'e5' });
    if (!r2.ok) throw new Error('move 2 failed');

    // User is White, bot just replied 1...e5 -> undo pops both moves back to empty
    expect(undoToUserTurn(r2.moves, 'w')).toHaveLength(0);

    // If bot hasn't replied yet (user just played 1.e4), undo pops 1 move
    expect(undoToUserTurn(r1.moves, 'w')).toHaveLength(0);
  });

  it('round-trips editor grid to FEN and rejects invalid king counts or rank 1 pawns', () => {
    const { grid, turn } = parseFenToEditorGrid(START_FEN);
    expect(turn).toBe('w');
    const built = buildFenFromEditor(grid, 'w');
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.fen).toBe(START_FEN);
    }

    // Missing White king
    const noKingGrid = { ...grid };
    delete noKingGrid['e1'];
    expect(buildFenFromEditor(noKingGrid, 'w').ok).toBe(false);

    // Pawn on rank 8
    const badPawnGrid = { ...grid, a8: { type: 'p' as const, color: 'w' as const } };
    expect(buildFenFromEditor(badPawnGrid, 'w').ok).toBe(false);
  });

  it('exports a bot game from custom FEN into a valid PGN GameRecord', () => {
    const customFen = '4k3/8/8/8/8/8/4P3/4K2R w K - 0 1';
    const r1 = applyBotMove(customFen, [], { from: 'e1', to: 'g1' }); // O-O
    if (!r1.ok) throw new Error('castle failed');

    const record = buildGameRecordFromBotGame(customFen, r1.moves, 'w', 'Club', r1.result);
    const verifyChess = new Chess();
    verifyChess.loadPgn(record.pgn);
    expect(verifyChess.history()).toEqual(['O-O']);
  });
});

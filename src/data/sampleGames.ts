import type { GameRecord } from '../types/chess';

/**
 * Built-in sample games so users can test the Stockfish analyzer, insights,
 * opening report, and puzzle trainer immediately without needing an account.
 */
export const SAMPLE_USERNAME = 'DemoPlayer';

export const SAMPLE_GAMES: GameRecord[] = [
  {
    id: 'sample:1',
    platform: 'chesscom',
    url: 'https://www.chess.com/game/live/sample-1',
    endTime: Date.now() - 86400_000 * 1,
    dateISO: new Date(Date.now() - 86400_000 * 1).toISOString().slice(0, 10),
    timeControl: 'rapid',
    timeControlRaw: '600+0',
    userColor: 'w',
    white: { username: 'DemoPlayer', rating: 1180 },
    black: { username: 'TacticBot99', rating: 1210 },
    result: 'loss',
    resultReason: 'resigned',
    openingName: 'Italian Game: Two Knights Defense',
    eco: 'C55',
    moveCount: 16,
    pgn: `[Event "Live Chess"]
[White "DemoPlayer"]
[Black "TacticBot99"]
[Result "0-1"]
[ECO "C55"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. Nc3 d6 6. O-O O-O 7. Bg5 h6 8. Bh4 Bg4 9. Nd5 g5 10. Bg3 Nxd5 11. Bxd5 Nd4 12. c3 Nxf3+ 13. gxf3 Bh3 14. Re1 Qf6 15. Bxb7 Rab8 16. Bd5 Rxb2 0-1`,
  },
  {
    id: 'sample:2',
    platform: 'lichess',
    url: 'https://lichess.org/sample2',
    endTime: Date.now() - 86400_000 * 2,
    dateISO: new Date(Date.now() - 86400_000 * 2).toISOString().slice(0, 10),
    timeControl: 'blitz',
    timeControlRaw: '300+0',
    userColor: 'b',
    white: { username: 'KnightRider', rating: 1245 },
    black: { username: 'DemoPlayer', rating: 1195 },
    result: 'loss',
    resultReason: 'checkmate',
    openingName: 'Sicilian Defense: Open',
    eco: 'B32',
    moveCount: 17,
    pgn: `[Event "Rated Blitz game"]
[White "KnightRider"]
[Black "DemoPlayer"]
[Result "1-0"]
[ECO "B32"]

1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 e5 5. Nb5 d6 6. N1c3 a6 7. Na3 b5 8. Nd5 Nge7 9. c4 Nxd5 10. cxd5 Nd4 11. Be3 Be7 12. Bxd4 exd4 13. Qxd4 Bf6 14. Qd2 O-O 15. Be2 Re8 16. f3 Qb6 17. Nc2 Bxb2 1-0`,
  },
  {
    id: 'sample:3',
    platform: 'chesscom',
    url: 'https://www.chess.com/game/live/sample-3',
    endTime: Date.now() - 86400_000 * 3,
    dateISO: new Date(Date.now() - 86400_000 * 3).toISOString().slice(0, 10),
    timeControl: 'rapid',
    timeControlRaw: '600+0',
    userColor: 'w',
    white: { username: 'DemoPlayer', rating: 1205 },
    black: { username: 'EndgameFox', rating: 1170 },
    result: 'win',
    resultReason: 'checkmated',
    openingName: 'Queen\'s Gambit Declined',
    eco: 'D30',
    moveCount: 19,
    pgn: `[Event "Live Chess"]
[White "DemoPlayer"]
[Black "EndgameFox"]
[Result "1-0"]
[ECO "D30"]

1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 Nbd7 7. Rc1 c6 8. Bd3 dxc4 9. Bxc4 Nd5 10. Bxe7 Qxe7 11. O-O Nxc3 12. Rxc3 e5 13. dxe5 Nxe5 14. Nxe5 Qxe5 15. f4 Qe7 16. f5 b5 17. f6 gxf6 18. Bd3 Qxe3+ 19. Kh1 1-0`,
  },
  {
    id: 'sample:4',
    platform: 'lichess',
    url: 'https://lichess.org/sample4',
    endTime: Date.now() - 86400_000 * 5,
    dateISO: new Date(Date.now() - 86400_000 * 5).toISOString().slice(0, 10),
    timeControl: 'bullet',
    timeControlRaw: '60+0',
    userColor: 'b',
    white: { username: 'BlitzWizard', rating: 1260 },
    black: { username: 'DemoPlayer', rating: 1185 },
    result: 'loss',
    resultReason: 'resign',
    openingName: 'Italian Game: Fried Liver Attack',
    eco: 'C57',
    moveCount: 15,
    pgn: `[Event "Rated Bullet game"]
[White "BlitzWizard"]
[Black "DemoPlayer"]
[Result "1-0"]
[ECO "C57"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7 7. Qf3+ Ke6 8. Nc3 Nb4 9. Qe4 c6 10. a3 Na6 11. d4 Nc7 12. Qxe5+ Kf7 13. O-O Be6 14. Bg5 Qd7 15. Rfe1 1-0`,
  },
];

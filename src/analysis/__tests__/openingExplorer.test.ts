import { describe, expect, it } from 'vitest';
import {
  OPENING_LIBRARY,
  buildBeatMeReport,
  buildExplorerStats,
  buildLibraryHits,
  buildOpeningTree,
  openingAtPosition,
  parseMoveQuery,
  positionKeysAfterMoves,
  resolveTreeNode,
  shortVariationName,
  findTreeNode,
  OPENING_TREE,
  openingsOnPath,
  sanMovesFromPgn,
  searchLibrary,
  savedAsOpenings,
} from '../openingExplorer';
import type { AnalyzedGame, AnalyzedMove, GameRecord } from '../../types/chess';

const SICILIAN_PGN = '[Event "t"]\n\n1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 *';

function game(id: string, result: GameRecord['result'], pgn = SICILIAN_PGN): GameRecord {
  return {
    id,
    platform: 'lichess',
    url: '',
    endTime: 0,
    dateISO: '2026-12-01',
    timeControl: 'rapid',
    timeControlRaw: '600',
    userColor: 'b',
    white: { username: 'them' },
    black: { username: 'me' },
    result,
    resultReason: '',
    openingName: 'Sicilian Defense',
    eco: 'B20',
    pgn,
    moveCount: 5,
  };
}

describe('opening library', () => {
  it('loads the Lichess list with names, ECO codes and move lists', () => {
    expect(OPENING_LIBRARY.length).toBeGreaterThan(3000);
    const sicilian = OPENING_LIBRARY.find((o) => o.moves.join(' ') === 'e4 c5');
    expect(sicilian?.name).toBe('Sicilian Defense');
    expect(sicilian?.eco).toBe('B20');
  });

  it('finds every library opening a game passes through, shallow to deep', () => {
    const hits = openingsOnPath(sanMovesFromPgn(SICILIAN_PGN));
    expect(hits.length).toBeGreaterThan(1);
    expect(hits[0].moves.join(' ')).toBe('e4');
    expect(hits[hits.length - 1].name.toLowerCase()).toContain('sicilian');
  });

  it('searches by name, ECO code and moves', () => {
    expect(searchLibrary('sicilian').length).toBeGreaterThan(10);
    expect(searchLibrary('b20').every((o) => o.eco === 'B20')).toBe(true);
    expect(searchLibrary('e4 c5').some((o) => o.moves.join(' ') === 'e4 c5')).toBe(true);
    expect(searchLibrary('   ')).toBe(OPENING_LIBRARY);
  });
});

describe('explorer stats', () => {
  it('counts each game against every opening line it went through', () => {
    const games = [game('g1', 'win'), game('g2', 'loss')];
    const { played, deepestByGame } = buildLibraryHits(games);
    const e4 = played.get('e4');
    expect(e4?.games).toBe(2);
    expect(e4?.wins).toBe(1);
    expect(e4?.losses).toBe(1);
    expect(deepestByGame.get('g1')).toBeDefined();
  });
});

function move(partial: Partial<AnalyzedMove>): AnalyzedMove {
  return {
    ply: 1,
    moveNumber: 1,
    color: 'w',
    isUserMove: false,
    san: 'e4',
    uci: 'e2e4',
    from: 'e2',
    to: 'e4',
    fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    fenAfter: '',
    evalBefore: { cp: 0, mate: null },
    evalAfter: { cp: 0, mate: null },
    bestMoveUci: 'e2e4',
    bestMoveSan: 'e4',
    bestPvUci: [],
    opponentReplyUci: null,
    opponentPvUci: [],
    cpLoss: 0,
    winLoss: 0,
    severity: null,
    phase: 'opening',
    category: null,
    reason: null,
    ...partial,
  } as AnalyzedMove;
}

describe('moves that beat you', () => {
  it('pairs an opponent best move with your next mistake', () => {
    const analysis: AnalyzedGame = {
      gameId: 'g1',
      analyzedAt: 0,
      depth: 11,
      accuracy: 80,
      counts: { inaccuracy: 0, mistake: 1, blunder: 0 },
      moves: [
        move({ ply: 1, san: 'e4', isUserMove: false, quality: 'best' }),
        move({ ply: 2, san: 'Nh6', isUserMove: true, severity: 'mistake', bestMoveSan: 'e5', quality: 'mistake' }),
      ],
    };
    const report = buildBeatMeReport([game('g1', 'loss')], { g1: analysis });
    expect(report).toHaveLength(1);
    expect(report[0].opponentSan).toBe('e4');
    expect(report[0].yourSan).toBe('Nh6');
    expect(report[0].bestSan).toBe('e5');
    expect(report[0].count).toBe(1);
  });

  it('ignores opponent moves that were not best or brilliant, and your moves that were fine', () => {
    const analysis: AnalyzedGame = {
      gameId: 'g2',
      analyzedAt: 0,
      depth: 11,
      accuracy: 90,
      counts: { inaccuracy: 0, mistake: 0, blunder: 0 },
      moves: [
        move({ ply: 1, san: 'e4', isUserMove: false, quality: 'good' }),
        move({ ply: 2, san: 'e5', isUserMove: true, severity: 'mistake' }),
        move({ ply: 3, san: 'Nf3', isUserMove: false, quality: 'best' }),
        move({ ply: 4, san: 'Nc6', isUserMove: true, severity: null }),
      ],
    };
    expect(buildBeatMeReport([game('g2', 'loss')], { g2: analysis })).toHaveLength(0);
  });

  it('groups repeats of the same position and move, and sorts by count', () => {
    const mk = (id: string): [string, AnalyzedGame] => [
      id,
      {
        gameId: id,
        analyzedAt: 0,
        depth: 11,
        accuracy: 80,
        counts: { inaccuracy: 0, mistake: 0, blunder: 0 },
        moves: [
          move({ ply: 1, san: 'e4', isUserMove: false, quality: 'best' }),
          move({ ply: 2, san: 'Nh6', isUserMove: true, severity: 'blunder', bestMoveSan: 'e5' }),
        ],
      },
    ];
    const analyzed = Object.fromEntries([mk('a'), mk('b')]);
    const report = buildBeatMeReport([game('a', 'loss'), game('b', 'loss')], analyzed);
    expect(report).toHaveLength(1);
    expect(report[0].count).toBe(2);
    expect(report[0].gameIds).toEqual(['a', 'b']);
  });
});

describe('opening tree', () => {
  it('branches from the start into many first moves', () => {
    expect(OPENING_TREE.children.has('e4')).toBe(true);
    expect(OPENING_TREE.children.has('d4')).toBe(true);
    expect(OPENING_TREE.lineCount).toBe(OPENING_LIBRARY.length);
  });

  it('shows the replies to 1.d4 and the Queen\'s Gambit variations after 1.d4 d5 2.c4', () => {
    const afterD4 = findTreeNode(['d4']);
    expect(afterD4?.children.size).toBeGreaterThan(10);
    const queensGambit = findTreeNode(['d4', 'd5', 'c4']);
    expect(queensGambit).not.toBeNull();
    expect(queensGambit!.lineCount).toBeGreaterThan(20);
    const replies = [...queensGambit!.children.keys()];
    expect(replies.length).toBeGreaterThan(3);
  });

  it('returns null for a line that does not exist in the library', () => {
    expect(findTreeNode(['h4', 'h5', 'h6', 'h7'])).toBeNull();
  });

  it('builds a tree from any list of lines', () => {
    const tree = buildOpeningTree([
      { eco: 'X', name: 'A', moves: ['e4', 'e5'], position: 'a' },
      { eco: 'X', name: 'B', moves: ['e4', 'c5'], position: 'b' },
    ]);
    expect(tree.children.get('e4')?.lineCount).toBe(2);
    expect(tree.children.get('e4')?.children.get('c5')?.opening?.name).toBe('B');
  });
});

describe('per-position stats', () => {
  it('counts your games at every move along the path', () => {
    const { byPosition } = buildExplorerStats([game('g1', 'win')]);
    const at = (moves: string) => byPosition.get(positionKeysAfterMoves(moves.split(' ')).at(-1)!);
    expect(at('e4')?.games).toBe(1);
    expect(at('e4 c5')?.wins).toBe(1);
    expect(at('e4 e5')).toBeUndefined();
  });

  it('counts games that reach the same position by different move orders together', () => {
    const viaD4 = game('a', 'win', '1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 *');
    const viaC4 = game('b', 'loss', '1. c4 e6 2. Nc3 Nf6 3. d4 Bb4 *');
    const { byPosition } = buildExplorerStats([viaD4, viaC4]);
    const nimzo = byPosition.get(positionKeysAfterMoves(['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4']).at(-1)!);
    expect(nimzo).toEqual({ games: 2, wins: 1, draws: 0, losses: 1 });
  });
});

describe('transpositions', () => {
  const C4_ORDER = ['c4', 'e6', 'Nc3', 'Nf6', 'd4', 'Bb4'];

  it('names a position reached by a different move order', () => {
    const key = positionKeysAfterMoves(C4_ORDER).at(-1)!;
    expect(openingAtPosition(key)?.name).toBe('Nimzo-Indian Defense');
    expect(openingsOnPath(C4_ORDER).at(-1)?.name).toBe('Nimzo-Indian Defense');
  });

  it('lands on the tree node of the transposed line and keeps its continuations', () => {
    const { node, transposed } = resolveTreeNode(C4_ORDER);
    expect(transposed).toBe(true);
    expect(node?.opening?.name).toBe('Nimzo-Indian Defense');
    expect(node?.children.size).toBeGreaterThan(3);
    // Going one move deeper keeps following the Nimzo branch.
    const deeper = resolveTreeNode([...C4_ORDER, 'e3']);
    expect(deeper.node?.key).toBe('d4 Nf6 c4 e6 Nc3 Bb4 e3');
  });

  it('is not marked as transposed when the moves are the tree\'s own', () => {
    const { node, transposed } = resolveTreeNode(['e4', 'c5']);
    expect(transposed).toBe(false);
    expect(node?.opening?.name).toBe('Sicilian Defense');
  });

  it('returns null for moves that never reach a known position', () => {
    expect(resolveTreeNode(['a4', 'h5', 'Ra3', 'Rh6', 'Rg3']).node).toBeNull();
  });
});

describe('search', () => {
  it('ignores apostrophes and word order', () => {
    expect(searchLibrary('queens gambit declined')[0].name).toBe("Queen's Gambit Declined");
    const najdorf = searchLibrary('english najdorf');
    expect(najdorf.length).toBeGreaterThan(0);
    expect(najdorf.every((o) => /Najdorf/.test(o.name) && /English/.test(o.name))).toBe(true);
  });

  it('puts the main line first', () => {
    expect(searchLibrary('sicilian')[0].name).toBe('Sicilian Defense');
    expect(searchLibrary('caro kann')[0].name).toBe('Caro-Kann Defense');
  });

  it('understands short names', () => {
    expect(searchLibrary('qgd')[0].name).toBe("Queen's Gambit Declined");
    expect(searchLibrary('kid')[0].name).toBe("King's Indian Defense");
  });

  it('reads typed moves with numbers, lowercase pieces and castling with zeros', () => {
    expect(parseMoveQuery('1.e4 c5 2.nf3')).toEqual(['e4', 'c5', 'Nf3']);
    expect(parseMoveQuery('1. e4 e5 2. Nf3 Nc6 3. bb5')).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
    expect(parseMoveQuery('0-0')).toEqual(['O-O']);
    expect(parseMoveQuery('b4 bxc5')).toEqual(['b4', 'bxc5']);
    expect(parseMoveQuery('sicilian')).toBeNull();
  });

  it('finds lines by their first moves, not moves in the middle', () => {
    const hits = searchLibrary('1.e4 c5 2.Nf3');
    expect(hits[0].moves.join(' ')).toBe('e4 c5 Nf3');
    expect(hits.every((o) => o.moves.join(' ').startsWith('e4 c5 Nf3') || o.position === hits[0].position)).toBe(true);
  });

  it('finds a named position typed in another move order', () => {
    expect(searchLibrary('c4 e6 Nc3 Nf6 d4 Bb4').some((o) => o.name === 'Nimzo-Indian Defense')).toBe(true);
  });

  it('reads "e4" as a move and "E40" as an ECO code', () => {
    expect(searchLibrary('e4')[0].moves.join(' ')).toBe('e4');
    expect(searchLibrary('E40').every((o) => o.eco === 'E40')).toBe(true);
  });
});

import { buildRepertoireTree, sanForMove } from '../openingExplorer';
import { parseSavedLines } from '../../services/repertoireStore';

describe('your saved lines', () => {
  it('adds your saved line to the tree and marks its positions as yours', () => {
    const tree = buildRepertoireTree([
      { id: '1', name: 'My Dutch', moves: ['d4', 'f5'], createdAt: 0 },
    ]);
    const node = tree.children.get('d4')?.children.get('f5');
    expect(node?.mine).toBe(true);
    expect(node?.savedName).toBe('My Dutch');
  });

  it('makes a legal board move into SAN and rejects illegal ones', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(sanForMove(start, 'e2', 'e4')).toBe('e4');
    expect(sanForMove(start, 'e2', 'e5')).toBeNull();
  });

  it('keeps only saved lines whose moves are legal', () => {
    const kept = parseSavedLines([
      { id: 'a', name: 'Good', moves: ['e4', 'e5'] },
      { id: 'b', name: 'Bad', moves: ['e4', 'e4'] },
      { name: '', moves: ['d4'] },
      'nonsense',
    ]);
    expect(kept.map((l) => l.name)).toEqual(['Good', 'My line']);
  });

  it('returns nothing for data that is not a list', () => {
    expect(parseSavedLines({ not: 'a list' })).toEqual([]);
  });
});

describe('branch labels', () => {
  it('names the branch that starts a variation, even when no line ends there', () => {
    const node = findTreeNode(['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'e3', 'Be7', 'cxd5']);
    expect(node).not.toBeNull();
    expect(node!.opening).toBeNull();
    expect(node!.label).toContain('Exchange Variation');
  });

  it('labels each branch with the family name of its shortest line', () => {
    const qg = findTreeNode(['d4', 'd5', 'c4']);
    expect(qg?.label).toContain("Queen's Gambit");
  });

  it('shortens a variation name under its parent', () => {
    expect(
      shortVariationName("Queen's Gambit Declined: Exchange Variation", "Queen's Gambit Declined")
    ).toBe('Exchange Variation');
    expect(shortVariationName('Sicilian Defense', null)).toBe('Sicilian Defense');
  });
});

describe('all variation names at a branch', () => {
  it('lists every distinct line name that passes through a branch', () => {
    const node = findTreeNode(['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'e3', 'Be7', 'cxd5']);
    const names = [...node!.lines.values()].map((l) => l.name);
    expect(names).toContain("Queen's Gambit Declined: Exchange Variation");
    expect(findTreeNode(['d4', 'd5', 'c4'])!.lines.size).toBeGreaterThan(50);
  });
});

import { explainMove } from '../openingExplorer';

describe('what a move does', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  it('explains taking the centre and development', () => {
    expect(explainMove(start, 'e4')).toContain('Takes the centre');
    expect(explainMove(start, 'Nf3')).toContain('Develops a knight from its starting square');
  });
  it('explains captures and castling', () => {
    const after = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
    expect(explainMove(after, 'exd5').some((t) => t.startsWith('Captures a pawn'))).toBe(true);
    const castle = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    expect(explainMove(castle, 'O-O').some((t) => t.startsWith('Castles kingside'))).toBe(true);
  });
  it('returns nothing for an illegal move', () => {
    expect(explainMove(start, 'e5')).toEqual([]);
  });
});

describe('saved lines inside their opening', () => {
  const saved = [
    { id: 's1', name: "Queen's Gambit Declined:my line", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'h6', 'Bxf6'], createdAt: 1 },
    { id: 's2', name: 'Reti opening:sicilian invitation', moves: ['Nf3', 'c5', 'c3'], createdAt: 2 },
  ];

  it('lists a saved line among the library variations of every position it passes', () => {
    const tree = buildRepertoireTree(saved);
    const afterC4 = findTreeNode(['d4', 'd5', 'c4'], tree)!;
    const ids = [...afterC4.lines.values()].map((l) => l.savedId).filter(Boolean);
    expect(ids).toContain('s1');
    expect([...afterC4.lines.values()].some((l) => !l.savedId)).toBe(true);
  });

  it('finds saved lines by their own name in search', () => {
    const pool = [...savedAsOpenings(saved), ...OPENING_LIBRARY];
    expect(searchLibrary('reti opening sicilian', pool)[0].savedId).toBe('s2');
  });

  it('shortens names whether or not there is a space after the colon', () => {
    expect(shortVariationName("Queen's Gambit Declined:lasker", "Queen's Gambit Declined")).toBe('Lasker');
    expect(shortVariationName("Queen's Gambit Declined: Exchange Variation", "Queen's Gambit Declined")).toBe('Exchange Variation');
  });
});

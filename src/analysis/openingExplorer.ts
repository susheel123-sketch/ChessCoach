import { Chess } from 'chess.js';
import type { AnalyzedGame, AnalyzedMove, GameRecord, MoveQuality, PlayerColor } from '../types/chess';
import openingData from '../data/openings.json';

// ---- Opening library (Lichess chess-openings, CC0) ----

export interface LibraryOpening {
  eco: string;
  name: string;
  /** SAN moves without move numbers, e.g. ["e4", "c5", "Nf3"]. */
  moves: string[];
}

export const OPENING_LIBRARY: LibraryOpening[] = (
  openingData as { e: string; n: string; m: string }[]
).map((row) => ({ eco: row.e, name: row.n, moves: row.m.split(' ') }));

const LIBRARY_BY_MOVES = new Map<string, LibraryOpening>();
for (const opening of OPENING_LIBRARY) {
  const key = opening.moves.join(' ');
  if (!LIBRARY_BY_MOVES.has(key)) LIBRARY_BY_MOVES.set(key, opening);
}
const LONGEST_LINE = Math.max(...OPENING_LIBRARY.map((o) => o.moves.length));

/** Returns the SAN moves of a PGN, or [] if the PGN can't be read. */
export function sanMovesFromPgn(pgn: string): string[] {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return [];
  }
  return chess.history();
}

/** Every library opening that a game's moves pass through, from shallow to deep. */
export function openingsOnPath(sanMoves: string[]): LibraryOpening[] {
  const hits: LibraryOpening[] = [];
  const limit = Math.min(sanMoves.length, LONGEST_LINE);
  for (let k = 1; k <= limit; k++) {
    const opening = LIBRARY_BY_MOVES.get(sanMoves.slice(0, k).join(' '));
    if (opening) hits.push(opening);
  }
  return hits;
}

// ---- Your games mapped onto the library ----

export interface OpeningPlayStats {
  opening: LibraryOpening;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  gameIds: string[];
}

export interface PathStats {
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface ExplorerStats {
  /** Keyed by the opening's move string. Counts every game that went through that line. */
  played: Map<string, OpeningPlayStats>;
  /** Keyed by any position in the move tree (move string from the start). Counts your games through it. */
  byPath: Map<string, PathStats>;
  /** Deepest library opening each game reached, keyed by game id. */
  deepestByGame: Map<string, LibraryOpening>;
}

export function buildExplorerStats(games: GameRecord[]): ExplorerStats {
  const played = new Map<string, OpeningPlayStats>();
  const byPath = new Map<string, PathStats>();
  const deepestByGame = new Map<string, LibraryOpening>();

  for (const game of games) {
    const sans = sanMovesFromPgn(game.pgn);
    const limit = Math.min(sans.length, LONGEST_LINE);
    const hits: LibraryOpening[] = [];

    for (let k = 1; k <= limit; k++) {
      const key = sans.slice(0, k).join(' ');
      let path = byPath.get(key);
      if (!path) {
        path = { games: 0, wins: 0, draws: 0, losses: 0 };
        byPath.set(key, path);
      }
      path.games += 1;
      if (game.result === 'win') path.wins += 1;
      else if (game.result === 'draw') path.draws += 1;
      else path.losses += 1;

      const opening = LIBRARY_BY_MOVES.get(key);
      if (opening) hits.push(opening);
    }

    if (hits.length === 0) continue;
    deepestByGame.set(game.id, hits[hits.length - 1]);

    for (const opening of hits) {
      const key = opening.moves.join(' ');
      let stats = played.get(key);
      if (!stats) {
        stats = { opening, games: 0, wins: 0, draws: 0, losses: 0, gameIds: [] };
        played.set(key, stats);
      }
      stats.games += 1;
      if (game.result === 'win') stats.wins += 1;
      else if (game.result === 'draw') stats.draws += 1;
      else stats.losses += 1;
      stats.gameIds.push(game.id);
    }
  }

  return { played, byPath, deepestByGame };
}

// ---- Opening tree (move by move) ----

export interface TreeNode {
  /** The move that led to this position ('' at the start). */
  san: string;
  /** All moves from the start to this position. */
  path: string[];
  /** path joined with spaces. Empty string at the start. */
  key: string;
  children: Map<string, TreeNode>;
  /** Named library opening that ends exactly at this position, if any. */
  opening: LibraryOpening | null;
  /** How many library lines pass through this position. */
  lineCount: number;
  /** True if one of your saved lines passes through this position. */
  mine: boolean;
  /** Name of your saved line that ends exactly here, if any. */
  savedName: string | null;
  /** Name of the shortest library line that passes through here: the family this branch belongs to. */
  label: string | null;
  /** Length of the line that gave `label`. */
  labelDepth: number;
  /** Every distinct library line that passes through this position, keyed by its move string. */
  lines: Map<string, LibraryOpening>;
}

function makeNode(san: string, path: string[]): TreeNode {
  return {
    san,
    path,
    key: path.join(' '),
    children: new Map(),
    opening: null,
    lineCount: 0,
    mine: false,
    savedName: null,
    label: null,
    labelDepth: Infinity,
    lines: new Map<string, LibraryOpening>(),
  };
}

export function buildOpeningTree(library: LibraryOpening[] = OPENING_LIBRARY): TreeNode {
  const root = makeNode('', []);
  root.lineCount = library.length;
  for (const line of library) {
    let node = root;
    const path: string[] = [];
    const fullKey = line.moves.join(' ');
    for (const san of line.moves) {
      path.push(san);
      let child = node.children.get(san);
      if (!child) {
        child = makeNode(san, [...path]);
        node.children.set(san, child);
      }
      child.lineCount += 1;
      child.lines.set(fullKey, line);
      if (line.moves.length < child.labelDepth) {
        child.label = line.name;
        child.labelDepth = line.moves.length;
      }
      node = child;
    }
    if (!node.opening) node.opening = line;
  }
  return root;
}

export const OPENING_TREE: TreeNode = buildOpeningTree();

/** Finds the tree node for a list of moves, or null if no library line goes there. */
export function findTreeNode(moves: string[], root: TreeNode = OPENING_TREE): TreeNode | null {
  let node: TreeNode | undefined = root;
  for (const san of moves) {
    node = node.children.get(san);
    if (!node) return null;
  }
  return node;
}

/** Case-insensitive search by name, ECO code, or a move sequence. */
export function searchLibrary(query: string, library: LibraryOpening[] = OPENING_LIBRARY): LibraryOpening[] {
  const q = query.trim().toLowerCase();
  if (!q) return library;
  return library.filter(
    (o) =>
      o.name.toLowerCase().includes(q) ||
      o.eco.toLowerCase() === q ||
      o.moves.join(' ').toLowerCase().includes(q)
  );
}

// ---- Moves that beat you ----

export interface BeatMeItem {
  key: string;
  openingName: string;
  eco: string;
  userColor: PlayerColor;
  /** Board position just before the opponent's strong move (FEN). */
  fenBefore: string;
  opponentSan: string;
  opponentQuality: Extract<MoveQuality, 'best' | 'brilliant'>;
  yourSan: string;
  yourSeverity: 'mistake' | 'blunder';
  bestSan: string;
  count: number;
  gameIds: string[];
}

/** Keeps the position identity only: piece placement, side, castling and en passant. */
function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/**
 * Finds opponent moves rated best or brilliant that were immediately followed
 * by a mistake or blunder from you. Grouped by position and move.
 */
export function buildBeatMeReport(
  games: GameRecord[],
  analyzedMap: Record<string, AnalyzedGame>
): BeatMeItem[] {
  const gameById = new Map(games.map((g) => [g.id, g]));
  const items = new Map<string, BeatMeItem>();

  for (const [gameId, analysis] of Object.entries(analyzedMap)) {
    const game = gameById.get(gameId);
    if (!game) continue;
    const moves: AnalyzedMove[] = analysis.moves;

    for (let i = 0; i < moves.length - 1; i++) {
      const opp = moves[i];
      const mine = moves[i + 1];
      if (opp.isUserMove || !mine.isUserMove) continue;
      if (opp.quality !== 'best' && opp.quality !== 'brilliant') continue;
      if (mine.severity !== 'mistake' && mine.severity !== 'blunder') continue;

      const key = `${positionKey(opp.fenBefore)}|${opp.uci}`;
      let item = items.get(key);
      if (!item) {
        item = {
          key,
          openingName: game.openingName,
          eco: game.eco,
          userColor: game.userColor,
          fenBefore: opp.fenBefore,
          opponentSan: opp.san,
          opponentQuality: opp.quality,
          yourSan: mine.san,
          yourSeverity: mine.severity,
          bestSan: mine.bestMoveSan,
          count: 0,
          gameIds: [],
        };
        items.set(key, item);
      }
      item.count += 1;
      if (!item.gameIds.includes(gameId)) item.gameIds.push(gameId);
    }
  }

  return [...items.values()].sort((a, b) => b.count - a.count);
}

// ---- Your own saved lines (repertoire) ----

export interface SavedLine {
  id: string;
  name: string;
  /** SAN moves from the start, e.g. ["d4", "d5", "c4", "e6"]. */
  moves: string[];
  createdAt: number;
}

/** The library tree with your saved lines added on top. */
export function buildRepertoireTree(saved: SavedLine[], library: LibraryOpening[] = OPENING_LIBRARY): TreeNode {
  const root = buildOpeningTree(library);
  for (const line of saved) {
    let node = root;
    const path: string[] = [];
    for (const san of line.moves) {
      path.push(san);
      let child = node.children.get(san);
      if (!child) {
        child = makeNode(san, [...path]);
        node.children.set(san, child);
      }
      child.mine = true;
      node = child;
    }
    if (line.moves.length > 0) node.savedName = line.name;
  }
  return root;
}

/** SAN for a move made on the board, or null if it isn't legal. */
export function sanForMove(fen: string, from: string, to: string, promotion?: string): string | null {
  const chess = new Chess(fen);
  try {
    const move = chess.move({ from, to, promotion: promotion ?? 'q' });
    return move.san;
  } catch {
    return null;
  }
}

/**
 * Shortens a line name for display under its parent branch.
 * "Queen's Gambit Declined: Exchange Variation" under "Queen's Gambit Declined" becomes "Exchange Variation".
 */
export function shortVariationName(name: string, parent: string | null): string {
  if (parent && name.startsWith(`${parent}: `)) return name.slice(parent.length + 2);
  return name;
}

// ---- What a move does (rule-based, from the move itself) ----

const PIECE_NAME: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};
const CENTRE = ['d4', 'e4', 'd5', 'e5'];
const NEAR_CENTRE = ['c3', 'f3', 'c6', 'f6', 'c4', 'f4', 'c5', 'f5'];
const KNIGHT_HOME = ['b1', 'g1', 'b8', 'g8'];
const BISHOP_HOME = ['c1', 'f1', 'c8', 'f8'];

/** Short, plain reasons a move is played. Empty if nothing obvious applies. */
export function explainMove(fenBefore: string, san: string): string[] {
  const chess = new Chess(fenBefore);
  let move;
  try {
    move = chess.move(san);
  } catch {
    return [];
  }
  const tags: string[] = [];
  const moveNumber = Number(fenBefore.split(' ')[5]) || 1;

  if (move.isKingsideCastle()) tags.push('Castles kingside: king is safer and the rook joins the game');
  else if (move.isQueensideCastle()) tags.push('Castles queenside: king is safer and the rook joins the game');
  if (move.promotion) tags.push(`Promotes a pawn to a ${PIECE_NAME[move.promotion]}`);
  if (move.captured) tags.push(`Captures a ${PIECE_NAME[move.captured]}`);
  if (chess.inCheck()) tags.push('Gives check');

  if (move.piece === 'p') {
    if (CENTRE.includes(move.to)) tags.push('Takes the centre');
    else if (NEAR_CENTRE.includes(move.to) && !move.captured) tags.push('Pushes toward the centre to challenge it');
    else if (['g3', 'b3', 'g6', 'b6'].includes(move.to)) tags.push('Prepares to fianchetto a bishop onto the long diagonal');
  }
  if (move.piece === 'n') {
    if (KNIGHT_HOME.includes(move.from)) tags.push('Develops a knight from its starting square');
    if (NEAR_CENTRE.includes(move.to) || CENTRE.includes(move.to)) tags.push('Puts the knight where it presses on the centre');
  }
  if (move.piece === 'b' && BISHOP_HOME.includes(move.from)) tags.push('Develops a bishop from its starting square');
  if (move.piece === 'q' && moveNumber <= 4) tags.push('Brings the queen out early, where it can be chased');
  if (move.piece === 'r' && moveNumber <= 6 && tags.length === 0) tags.push('Moves a rook early, before the king is safe');

  if (tags.length === 0) tags.push(`Moves the ${PIECE_NAME[move.piece]} to ${move.to}`);
  return tags;
}

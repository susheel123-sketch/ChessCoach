import { Chess } from 'chess.js';
import type { GameRecord } from '../types/chess';
import openingData from '../data/openings.json';
import { OPENING_PLY_LIMIT, positionKeysAfterMoves, sanMovesFromPgn, type SavedLine } from './openingStats';

// The opening library and everything that needs it. This file loads the full
// opening list (about 3,900 lines), so only the Opening Explorer imports it.
// Stats that don't need the list live in openingStats.ts.

export * from './openingStats';
export { explainMove } from './moveReasons';

// ---- Opening library (Lichess chess-openings, CC0) ----

export interface LibraryOpening {
  eco: string;
  name: string;
  /** SAN moves without move numbers, e.g. ["e4", "c5", "Nf3"]. */
  moves: string[];
  /** positionKey() of the position at the end of the line. */
  position: string;
  /** Set when this is one of your saved lines, not a library line. */
  savedId?: string;
}

/** Your saved lines in the same shape as library lines, so they can sit beside them. */
export function savedAsOpenings(saved: SavedLine[]): LibraryOpening[] {
  return saved
    .filter((line) => line.moves.length > 0)
    .map((line) => {
      const keys = positionKeysAfterMoves(line.moves);
      const deepest = openingsOnPath(line.moves).at(-1);
      return {
        eco: deepest?.eco ?? '',
        name: line.name,
        moves: line.moves,
        position: keys[keys.length - 1] ?? '',
        savedId: line.id,
      };
    });
}

export const OPENING_LIBRARY: LibraryOpening[] = (
  openingData as { e: string; n: string; m: string; p: string }[]
).map((row) => ({ eco: row.e, name: row.n, moves: row.m.split(' '), position: row.p }));

const LIBRARY_BY_POSITION = new Map<string, LibraryOpening>();
for (const opening of OPENING_LIBRARY) {
  if (!LIBRARY_BY_POSITION.has(opening.position)) LIBRARY_BY_POSITION.set(opening.position, opening);
}

/** The named opening for a position (a positionKey), however the moves got there. */
export function openingAtPosition(key: string): LibraryOpening | null {
  return LIBRARY_BY_POSITION.get(key) ?? null;
}

/** Every library opening that a game's moves pass through, from shallow to deep. Follows transpositions. */
export function openingsOnPath(sanMoves: string[]): LibraryOpening[] {
  const hits: LibraryOpening[] = [];
  for (const key of positionKeysAfterMoves(sanMoves.slice(0, OPENING_PLY_LIMIT))) {
    const opening = LIBRARY_BY_POSITION.get(key);
    if (opening && !hits.includes(opening)) hits.push(opening);
  }
  return hits;
}

// ---- Your games mapped onto named openings ----

export interface OpeningPlayStats {
  opening: LibraryOpening;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  gameIds: string[];
}

export interface LibraryHits {
  /** Keyed by the opening's move string. Counts every game that reached that line's position. */
  played: Map<string, OpeningPlayStats>;
  /** Deepest named opening each game reached, keyed by game id. */
  deepestByGame: Map<string, LibraryOpening>;
}

export function buildLibraryHits(games: GameRecord[]): LibraryHits {
  const played = new Map<string, OpeningPlayStats>();
  const deepestByGame = new Map<string, LibraryOpening>();
  for (const game of games) {
    const hits = openingsOnPath(sanMovesFromPgn(game.pgn));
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
  return { played, deepestByGame };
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

export function makeNode(san: string, path: string[]): TreeNode {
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

export interface ResolvedNode {
  /** The tree node for this position, or null if neither the moves nor the position are known. */
  node: TreeNode | null;
  /** True when the moves reached a known position by a different move order than the tree's. */
  transposed: boolean;
}

/**
 * Finds the tree node for a list of moves. When the moves leave the tree, it checks
 * whether the position is a named opening reached by another move order, and carries
 * on from there. So 1.c4 e6 2.Nc3 Nf6 3.d4 Bb4 lands on the Nimzo-Indian.
 */
export function resolveTreeNode(moves: string[], root: TreeNode = OPENING_TREE): ResolvedNode {
  let node: TreeNode | null = root;
  let keys: string[] | null = null;
  for (let i = 0; i < moves.length; i++) {
    const next: TreeNode | undefined = node?.children.get(moves[i]);
    if (next) {
      node = next;
      continue;
    }
    keys ??= positionKeysAfterMoves(moves);
    const opening = keys[i] ? LIBRARY_BY_POSITION.get(keys[i]) : undefined;
    node = opening ? findTreeNode(opening.moves, root) : null;
  }
  return { node, transposed: node !== null && node.key !== moves.join(' ') };
}

// ---- Search ----

/** Short names people type for common openings. */
const ALIASES: Record<string, string> = {
  qgd: "queen's gambit declined",
  qga: "queen's gambit accepted",
  qg: "queen's gambit",
  kid: "king's indian defense",
  kia: "king's indian attack",
  kga: "king's gambit accepted",
  spanish: 'ruy lopez',
  ruy: 'ruy lopez',
  nimzo: 'nimzo-indian',
  bogo: 'bogo-indian',
  caro: 'caro-kann',
  grunfeld: 'grunfeld',
};

/** Lowercase, no accents, apostrophes dropped, other punctuation turned into spaces. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SAN_PATTERN = /^(O-O(-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](x[a-h])?[1-8](=?[QRBN])?)[+#!?]*$/;

/**
 * Turns typed moves like "1.e4 c5 2.nf3" or "0-0" into SAN tokens.
 * Returns null if any token doesn't look like a move.
 */
export function parseMoveQuery(query: string): string[] | null {
  const tokens = query
    .replace(/\d+\.(\.\.)?/g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const out: string[] = [];
  for (const raw of tokens) {
    let t = raw.replace(/0/g, 'O').replace(/o/g, 'O');
    if (!/^O-O/.test(t)) t = raw;
    // A lowercase piece letter: "nf3" -> "Nf3", "bc4" -> "Bc4". "b4" and "bxc5" stay pawn moves.
    if (/^[kqrn]/.test(t) || (/^b[a-h1-8]?x?[a-h][1-8]/.test(t) && !/^b(x[a-h])?[1-8]/.test(t))) {
      t = t[0].toUpperCase() + t.slice(1);
    }
    t = t.replace(/[+#!?]+$/, '');
    if (!SAN_PATTERN.test(t)) return null;
    out.push(t);
  }
  return out;
}

function nameScore(name: string, query: string): number {
  const n = normalizeText(name);
  if (n === query) return 0;
  if (n.startsWith(query)) return 1;
  const family = normalizeText(name.split(':')[0]);
  if (family.includes(query)) return 2;
  return 3;
}

/**
 * Finds openings by name, ECO code or moves, best matches first.
 * - Names: every word you type must start a word of the name, in any order.
 *   "najdorf english" finds "Sicilian Defense: Najdorf Variation, English Attack".
 *   Punctuation and accents are ignored, so "queens gambit" works.
 * - ECO: "B20" exact, or "B" for the whole volume. ("e4" is read as a move, not ECO E4x.)
 * - Moves: "e4 c5 Nf3" or "1.e4 c5 2.Nf3" finds lines that start with them,
 *   and lines that reach the same position by another move order.
 */
export function searchLibrary(query: string, library: LibraryOpening[] = OPENING_LIBRARY): LibraryOpening[] {
  const trimmed = query.trim();
  if (!trimmed) return library;

  if (/^[a-e](\d\d)?$/i.test(trimmed)) {
    const eco = trimmed.toUpperCase();
    return library
      .filter((o) => o.eco.startsWith(eco))
      .sort((a, b) => a.eco.localeCompare(b.eco) || a.moves.length - b.moves.length);
  }

  const moves = parseMoveQuery(trimmed);
  if (moves) {
    const prefix = moves.join(' ');
    const key = positionKeysAfterMoves(moves);
    const legal = key.length === moves.length;
    const target = legal ? key[key.length - 1] : null;
    const hits = library.filter((o) => {
      const line = o.moves.join(' ');
      return line === prefix || line.startsWith(`${prefix} `) || (target !== null && o.position === target);
    });
    if (hits.length > 0) {
      return hits.sort((a, b) => a.moves.length - b.moves.length || a.name.localeCompare(b.name));
    }
  }

  const q = normalizeText(trimmed);
  const expanded = normalizeText(ALIASES[q] ?? q);
  const words = expanded.split(' ').filter(Boolean);
  const hits = library.filter((o) => {
    const nameWords = normalizeText(o.name).split(' ');
    return words.every((w) => nameWords.some((nw) => nw.startsWith(w)));
  });
  return hits.sort(
    (a, b) =>
      nameScore(a.name, expanded) - nameScore(b.name, expanded) ||
      a.moves.length - b.moves.length ||
      a.name.localeCompare(b.name)
  );
}

// ---- Your own saved lines (repertoire) ----

/** The library tree with your saved lines added on top. */
/**
 * The library tree with your saved lines added on top. Each saved line is also
 * listed among the variations of every position it passes through, next to the
 * library lines, so it shows up inside its opening rather than apart from it.
 */
export function buildRepertoireTree(saved: SavedLine[], library: LibraryOpening[] = OPENING_LIBRARY): TreeNode {
  const root = buildOpeningTree(library);
  for (const line of savedAsOpenings(saved)) {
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
      child.lines.set(`saved:${line.savedId}`, line);
      node = child;
    }
    node.savedName = line.name;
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
  if (!parent) return name;
  // Case-insensitive, and the space after the colon is optional ("Queen's Gambit Declined:lasker").
  if (name.toLowerCase().startsWith(`${parent.toLowerCase()}:`)) {
    const rest = name.slice(parent.length + 1).trim();
    return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : name;
  }
  return name;
}

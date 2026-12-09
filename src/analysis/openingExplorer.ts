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

export interface ExplorerStats {
  /** Keyed by the opening's move string. Counts every game that went through that line. */
  played: Map<string, OpeningPlayStats>;
  /** Deepest library opening each game reached, keyed by game id. */
  deepestByGame: Map<string, LibraryOpening>;
}

export function buildExplorerStats(games: GameRecord[]): ExplorerStats {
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

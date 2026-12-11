import { Chess } from 'chess.js';
import type { AnalyzedGame, AnalyzedMove, GameRecord, MoveQuality, PlayerColor } from '../types/chess';

// Stats about your own games. This file does not load the opening list, so the
// main page can use it without downloading the whole library.

/** Opening positions are counted for this many half-moves. Library lines are at most 36. */
export const OPENING_PLY_LIMIT = 40;

/** Keeps the position identity only: piece placement, side, castling and en passant. */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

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

/** Position keys after each move of a SAN list. Stops at the first illegal move. */
export function positionKeysAfterMoves(sanMoves: string[]): string[] {
  const chess = new Chess();
  const keys: string[] = [];
  for (const san of sanMoves) {
    try {
      chess.move(san);
    } catch {
      break;
    }
    keys.push(positionKey(chess.fen()));
  }
  return keys;
}

export interface PathStats {
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface ExplorerStats {
  /**
   * Your games through each position, keyed by positionKey(). Keyed by position,
   * not by move order, so a game that reached the same position another way counts too.
   * Each game counts once per position.
   */
  byPosition: Map<string, PathStats>;
}

export function buildExplorerStats(games: GameRecord[]): ExplorerStats {
  const byPosition = new Map<string, PathStats>();
  for (const game of games) {
    const sans = sanMovesFromPgn(game.pgn).slice(0, OPENING_PLY_LIMIT);
    const seen = new Set<string>();
    for (const key of positionKeysAfterMoves(sans)) {
      if (seen.has(key)) continue;
      seen.add(key);
      let stats = byPosition.get(key);
      if (!stats) {
        stats = { games: 0, wins: 0, draws: 0, losses: 0 };
        byPosition.set(key, stats);
      }
      stats.games += 1;
      if (game.result === 'win') stats.wins += 1;
      else if (game.result === 'draw') stats.draws += 1;
      else stats.losses += 1;
    }
  }
  return { byPosition };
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

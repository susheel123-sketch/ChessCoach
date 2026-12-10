import { Chess } from 'chess.js';
import type { SavedLine } from '../analysis/openingExplorer';

const STORAGE_KEY = 'chesscoach.repertoire.v1';

/** Checks a list of saved lines: each must have a name and moves that replay legally from the start. */
export function parseSavedLines(raw: unknown): SavedLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: SavedLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { name, moves, id, createdAt } = item as Record<string, unknown>;
    if (typeof name !== 'string' || !Array.isArray(moves) || moves.length === 0) continue;
    if (!moves.every((m) => typeof m === 'string')) continue;

    const chess = new Chess();
    let legal = true;
    for (const san of moves as string[]) {
      try {
        chess.move(san);
      } catch {
        legal = false;
        break;
      }
    }
    if (!legal) continue;

    const cleanName = name.trim().slice(0, 80) || 'My line';
    lines.push({
      id: typeof id === 'string' ? id : `${Date.now()}-${lines.length}`,
      name: cleanName,
      moves: moves as string[],
      createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
    });
  }
  return lines;
}

/** Reads saved lines from this browser. Returns [] if storage is missing or blocked. */
export function loadSavedLines(): SavedLine[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? parseSavedLines(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** Writes saved lines to this browser. Fails quietly if storage is blocked. */
export function storeSavedLines(lines: SavedLine[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  } catch {
    // Storage full or blocked: the lines still work for this visit.
  }
}

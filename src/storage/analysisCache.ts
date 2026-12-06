import type { AnalyzedGame, GameRecord } from '../types/chess';
import { EXPLANATION_VERSION, refreshExplanations } from '../analysis/mistakeAnalyzer';

/*
 * Everything here lives in the browser's localStorage, so it survives reloads
 * and closing the tab, but it is per browser/device.
 *
 * v2 stores ONE analysis per game (the deepest one), so a game stays marked as
 * analysed no matter which depth is selected later. Old v1 entries (stored per
 * depth) are migrated the first time they are read.
 */

const ANALYSIS_V1_PREFIX = 'chesscoach:analysis:v1:';
const ANALYSIS_PREFIX = 'chesscoach:analysis:v2:';
/** gameId -> last time it was saved or opened (ms). Used to drop the oldest when storage is full. */
const ANALYSIS_INDEX_KEY = 'chesscoach:analysis_index:v2';
const GAMES_KEY = 'chesscoach:games:v1';
const DEPTH_KEY = 'chesscoach:depth:v1';
const SOLVED_KEY = 'chesscoach:solved_puzzles:v1';

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function readIndex(): Record<string, number> {
  return readJson<Record<string, number>>(ANALYSIS_INDEX_KEY) ?? {};
}

function writeIndex(index: Record<string, number>) {
  try {
    localStorage.setItem(ANALYSIS_INDEX_KEY, JSON.stringify(index));
  } catch {
    // Index is only a helper for clean-up; losing it is harmless.
  }
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22)
  );
}

/**
 * Save to localStorage. If storage is full, delete the oldest saved analyses
 * (never `protectGameId`) one by one until it fits. Returns false if it still can't fit.
 */
function setWithEviction(key: string, value: string, protectGameId?: string): boolean {
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (err) {
      if (!isQuotaError(err)) return false;
      const index = readIndex();
      const victim = Object.entries(index)
        .filter(([id]) => id !== protectGameId)
        .sort((a, b) => a[1] - b[1])[0]?.[0];
      if (!victim) return false;
      try {
        localStorage.removeItem(`${ANALYSIS_PREFIX}${victim}`);
      } catch {
        return false;
      }
      delete index[victim];
      writeIndex(index);
    }
  }
  return false;
}

/** Move any old per-depth (v1) analysis of this game into v2, keeping the deepest. */
function migrateV1(gameId: string): AnalyzedGame | null {
  let best: AnalyzedGame | null = null;
  const oldKeys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(`${ANALYSIS_V1_PREFIX}${gameId}:`)) oldKeys.push(key);
    }
  } catch {
    return null;
  }
  for (const key of oldKeys) {
    const a = readJson<AnalyzedGame>(key);
    if (a && (!best || a.depth > best.depth)) best = a;
  }
  if (best && saveCachedAnalysis(best)) {
    oldKeys.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
  }
  return best;
}

export function loadCachedAnalysis(gameId: string): AnalyzedGame | null {
  const cached = readJson<AnalyzedGame>(`${ANALYSIS_PREFIX}${gameId}`) ?? migrateV1(gameId);
  if (!cached) return null;
  // Saved with older explanation rules: regenerate the text and save the upgrade.
  if ((cached.explainVersion ?? 1) < EXPLANATION_VERSION) {
    const upgraded = refreshExplanations(cached);
    try {
      localStorage.setItem(`${ANALYSIS_PREFIX}${gameId}`, JSON.stringify(upgraded));
    } catch {
      // Couldn't save the upgrade; it will simply be redone next load.
    }
    return upgraded;
  }
  return cached;
}

/**
 * Save a finished analysis. A shallower analysis never replaces a deeper one.
 * Returns false only if it could not be stored at all.
 */
export function saveCachedAnalysis(analysis: AnalyzedGame): boolean {
  const key = `${ANALYSIS_PREFIX}${analysis.gameId}`;
  const existing = readJson<AnalyzedGame>(key);
  if (existing && existing.depth > analysis.depth) return true;

  const ok = setWithEviction(key, JSON.stringify(analysis), analysis.gameId);
  if (ok) {
    const index = readIndex();
    index[analysis.gameId] = Date.now();
    writeIndex(index);
  }
  return ok;
}

export function loadAllCachedAnalyses(gameIds: string[]): Record<string, AnalyzedGame> {
  const result: Record<string, AnalyzedGame> = {};
  for (const id of gameIds) {
    const cached = loadCachedAnalysis(id);
    if (cached) result[id] = cached;
  }
  return result;
}

/** The last fetched (or demo) games, so the list survives a page reload. */
export function loadSavedGames(): GameRecord[] {
  const games = readJson<GameRecord[]>(GAMES_KEY);
  return Array.isArray(games) ? games : [];
}

export function saveGames(games: GameRecord[]): void {
  // Analyses are worth more than the game list (games can be fetched again),
  // so never delete analyses to make room for the list.
  try {
    localStorage.setItem(GAMES_KEY, JSON.stringify(games));
  } catch {
    // ignore
  }
}

export function loadSavedDepth(fallback: number): number {
  const d = readJson<number>(DEPTH_KEY);
  return typeof d === 'number' && d > 0 ? d : fallback;
}

export function saveDepth(depth: number): void {
  try {
    localStorage.setItem(DEPTH_KEY, JSON.stringify(depth));
  } catch {
    // ignore
  }
}

export function loadSolvedPuzzleIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SOLVED_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function saveSolvedPuzzleIds(ids: Set<string>): void {
  try {
    localStorage.setItem(SOLVED_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore
  }
}

import type { AnalyzedGame, GameRecord } from '../types/chess';
import { EXPLANATION_VERSION, refreshExplanations } from '../analysis/mistakeAnalyzer';

/*
 * Saved analyses live in IndexedDB (a browser database with a much larger
 * limit than localStorage, which is about 5 MB). They survive reloads and
 * closing the tab, but are per browser/device.
 *
 * On start-up, `initAnalysisStore()` loads every saved analysis into memory
 * and moves any older localStorage copies across, so reads stay synchronous.
 * If IndexedDB is not available, the app falls back to localStorage as before.
 *
 * v2 stores ONE analysis per game (the deepest one), so a game stays marked as
 * analysed no matter which depth is selected later. Old v1 entries (stored per
 * depth) are migrated the first time they are read.
 */

const ANALYSIS_V1_PREFIX = 'chesscoach:analysis:v1:';
const ANALYSIS_PREFIX = 'chesscoach:analysis:v2:';
/** gameId -> last time it was saved (ms). Used only by the localStorage fallback. */
const ANALYSIS_INDEX_KEY = 'chesscoach:analysis_index:v2';
const GAMES_KEY = 'chesscoach:games:v1';
const DEPTH_KEY = 'chesscoach:depth:v1';
const SOLVED_KEY = 'chesscoach:solved_puzzles:v1';

const DB_NAME = 'chesscoach';
const DB_VERSION = 1;
const STORE = 'analyses';

/** IndexedDB handle, set once the store is ready. Null means localStorage fallback. */
let db: IDBDatabase | null = null;
/** Every saved analysis, by game id. Only used while `db` is open. */
const memory = new Map<string, AnalyzedGame>();
let initPromise: Promise<void> | null = null;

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
 * localStorage fallback. If storage is full, delete the oldest saved analyses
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

/** Move any old per-depth (v1) analysis of this game into v2, keeping the deepest (localStorage fallback). */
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

// ---- IndexedDB ----

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbPut(database: IDBDatabase, analysis: AnalyzedGame): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(analysis, analysis.gameId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function readAllFromDb(database: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = database.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          memory.set(String(cursor.key), cursor.value as AnalyzedGame);
          cursor.continue();
        } else {
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Moves analyses saved in localStorage (v1 and v2) into IndexedDB. Removes each copy only once it is safely stored. */
async function importLegacyLocalStorage(database: IDBDatabase): Promise<void> {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith(ANALYSIS_PREFIX) || key.startsWith(ANALYSIS_V1_PREFIX))) keys.push(key);
  }
  for (const key of keys) {
    const a = readJson<AnalyzedGame>(key);
    if (!a || typeof a.gameId !== 'string') {
      localStorage.removeItem(key);
      continue;
    }
    const current = memory.get(a.gameId);
    if (current && current.depth >= a.depth) {
      localStorage.removeItem(key);
      continue;
    }
    if (await idbPut(database, a)) {
      memory.set(a.gameId, a);
      localStorage.removeItem(key);
    }
  }
}

/**
 * Call once when the app starts. Opens IndexedDB, loads saved analyses into
 * memory and moves any localStorage copies across. Safe to call more than once.
 */
export function initAnalysisStore(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const opened = await openDb();
      if (!opened) return; // No IndexedDB: keep using localStorage.
      db = opened;
      await readAllFromDb(opened);
      await importLegacyLocalStorage(opened);
    })();
  }
  return initPromise;
}

// ---- Shared read and write ----

function loadExisting(gameId: string): AnalyzedGame | null {
  return db ? memory.get(gameId) ?? null : readJson<AnalyzedGame>(`${ANALYSIS_PREFIX}${gameId}`);
}

function persistAnalysis(analysis: AnalyzedGame): boolean {
  if (db) {
    memory.set(analysis.gameId, analysis);
    // Memory copy stays for this visit even if the disk write fails.
    void idbPut(db, analysis);
    return true;
  }
  const ok = setWithEviction(`${ANALYSIS_PREFIX}${analysis.gameId}`, JSON.stringify(analysis), analysis.gameId);
  if (ok) {
    const index = readIndex();
    index[analysis.gameId] = Date.now();
    writeIndex(index);
  }
  return ok;
}

export function loadCachedAnalysis(gameId: string): AnalyzedGame | null {
  const cached = db ? memory.get(gameId) ?? null : readJson<AnalyzedGame>(`${ANALYSIS_PREFIX}${gameId}`) ?? migrateV1(gameId);
  if (!cached) return null;
  // Saved with older explanation rules: regenerate the text and save the upgrade.
  if ((cached.explainVersion ?? 1) < EXPLANATION_VERSION) {
    const upgraded = refreshExplanations(cached);
    persistAnalysis(upgraded);
    return upgraded;
  }
  return cached;
}

/**
 * Save a finished analysis. A shallower analysis never replaces a deeper one.
 * Returns false only if it could not be stored at all (localStorage fallback only).
 */
export function saveCachedAnalysis(analysis: AnalyzedGame): boolean {
  const existing = loadExisting(analysis.gameId);
  if (existing && existing.depth > analysis.depth) return true;
  return persistAnalysis(analysis);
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

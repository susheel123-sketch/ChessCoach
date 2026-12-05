import type { AnalyzedGame } from '../types/chess';

const ANALYSIS_PREFIX = 'chesscoach:analysis:v1:';
const SOLVED_KEY = 'chesscoach:solved_puzzles:v1';

export function loadCachedAnalysis(gameId: string, depth: number): AnalyzedGame | null {
  try {
    const raw = localStorage.getItem(`${ANALYSIS_PREFIX}${gameId}:${depth}`);
    if (!raw) return null;
    return JSON.parse(raw) as AnalyzedGame;
  } catch {
    return null;
  }
}

export function saveCachedAnalysis(analysis: AnalyzedGame): void {
  try {
    localStorage.setItem(
      `${ANALYSIS_PREFIX}${analysis.gameId}:${analysis.depth}`,
      JSON.stringify(analysis)
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadAllCachedAnalyses(gameIds: string[], depth: number): Record<string, AnalyzedGame> {
  const result: Record<string, AnalyzedGame> = {};
  for (const id of gameIds) {
    const cached = loadCachedAnalysis(id, depth);
    if (cached) {
      result[id] = cached;
    }
  }
  return result;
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

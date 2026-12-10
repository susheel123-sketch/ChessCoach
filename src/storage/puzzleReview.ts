const STORAGE_KEY = 'chesscoach.puzzleReview.v1';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReviewState {
  /** Correct answers, counted only on days the puzzle was due. */
  correct: number;
  /** When the puzzle is next due (ms since epoch). */
  due: number;
  /** True after two correct answers on different days. */
  learned: boolean;
}

export type ReviewMap = Record<string, ReviewState>;

/** Pure: returns the new map after one answer. */
export function recordAnswer(map: ReviewMap, id: string, correct: boolean, now: number = Date.now()): ReviewMap {
  const prev = map[id];
  let next: ReviewState;
  if (!correct) {
    // A miss brings the puzzle back today and restarts the count.
    next = { correct: 0, due: now, learned: false };
  } else if (!prev) {
    next = { correct: 1, due: now + DAY_MS, learned: false };
  } else if (prev.learned) {
    next = prev;
  } else if (prev.due <= now) {
    const count = prev.correct + 1;
    next = count >= 2
      ? { correct: count, due: now, learned: true }
      : { correct: count, due: now + DAY_MS, learned: false };
  } else {
    // Practising before it is due doesn't move the schedule.
    next = prev;
  }
  return { ...map, [id]: next };
}

export function isLearned(state: ReviewState | undefined): boolean {
  return state?.learned === true;
}

export function isDue(state: ReviewState | undefined, now: number = Date.now()): boolean {
  if (!state) return true;
  return !state.learned && state.due <= now;
}

/** Reads the review map. Old "solved" ids carry over as one correct answer. */
export function loadReviewMap(legacySolved: Set<string> = new Set()): ReviewMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as ReviewMap;
    }
  } catch {
    // fall through to migration
  }
  const migrated: ReviewMap = {};
  const now = Date.now();
  for (const id of legacySolved) migrated[id] = { correct: 1, due: now + DAY_MS, learned: false };
  return migrated;
}

export function saveReviewMap(map: ReviewMap): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage blocked: the review still works for this visit.
  }
}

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

// ---- Today's practice set ----

const DAILY_KEY = 'chesscoach.dailyPractice.v1';

export interface DailySet {
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Puzzle ids chosen for the day. Fixed for the whole day. */
  ids: string[];
  /** Ids already answered today. */
  done: string[];
}

/** Local calendar date as YYYY-MM-DD. */
export function dayKey(now: number = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const SEVERITY_RANK: Record<string, number> = { blunder: 0, mistake: 1, inaccuracy: 2 };

/** Due puzzles, worst mistakes first, then the ones that have waited longest. */
export function pickDailyIds(
  puzzles: { id: string; severity: string }[],
  map: ReviewMap,
  now: number = Date.now(),
  count = 5
): string[] {
  return puzzles
    .filter((p) => isDue(map[p.id], now))
    .sort(
      (a, b) =>
        (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) ||
        (map[a.id]?.due ?? 0) - (map[b.id]?.due ?? 0)
    )
    .slice(0, count)
    .map((p) => p.id);
}

export function loadDailySet(): DailySet | null {
  try {
    const raw = window.localStorage.getItem(DAILY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DailySet;
    if (typeof parsed.date !== 'string' || !Array.isArray(parsed.ids) || !Array.isArray(parsed.done)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveDailySet(set: DailySet): void {
  try {
    window.localStorage.setItem(DAILY_KEY, JSON.stringify(set));
  } catch {
    // Storage blocked: the set is rebuilt on the next visit.
  }
}

/** Today's set. Created once per day and kept the same until midnight. */
export function getDailySet(
  puzzles: { id: string; severity: string }[],
  map: ReviewMap,
  now: number = Date.now(),
  count = 5
): DailySet {
  const today = dayKey(now);
  const existing = loadDailySet();
  if (existing && existing.date === today) return existing;
  const fresh: DailySet = { date: today, ids: pickDailyIds(puzzles, map, now, count), done: [] };
  saveDailySet(fresh);
  return fresh;
}

/** Marks a puzzle as answered in today's set. Puzzles outside the set are ignored. */
export function markDailyDone(id: string, now: number = Date.now()): void {
  const set = loadDailySet();
  if (!set || set.date !== dayKey(now) || !set.ids.includes(id) || set.done.includes(id)) return;
  saveDailySet({ ...set, done: [...set.done, id] });
}

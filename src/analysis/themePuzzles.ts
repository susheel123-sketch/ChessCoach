import data from '../data/lichess-puzzles.json';

export interface ThemePuzzle {
  id: string;
  /** Position where you are to move. */
  fen: string;
  /** Your moves and the opponent's replies, in UCI. You move on even positions (0, 2, 4...). */
  solution: string[];
  rating: number;
  themes: string[];
}

export const THEME_PUZZLES = data as ThemePuzzle[];

export function availableThemes(puzzles: ThemePuzzle[] = THEME_PUZZLES): string[] {
  const set = new Set<string>();
  for (const p of puzzles) for (const t of p.themes) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export const RATING_BANDS = [
  { id: 'any', label: 'Any rating', min: 0, max: 9999 },
  { id: 'lt1200', label: 'Under 1200', min: 0, max: 1199 },
  { id: '1200-1600', label: '1200 to 1599', min: 1200, max: 1599 },
  { id: '1600-2000', label: '1600 to 1999', min: 1600, max: 1999 },
  { id: 'gte2000', label: '2000 and up', min: 2000, max: 9999 },
] as const;

export function filterThemePuzzles(
  puzzles: ThemePuzzle[],
  theme: string,
  bandId: string
): ThemePuzzle[] {
  const band = RATING_BANDS.find((b) => b.id === bandId) ?? RATING_BANDS[0];
  return puzzles.filter(
    (p) =>
      (theme === 'all' || p.themes.includes(theme)) && p.rating >= band.min && p.rating <= band.max
  );
}

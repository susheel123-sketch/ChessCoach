import { describe, expect, it } from 'vitest';
import { availableThemes, filterThemePuzzles, THEME_PUZZLES, type ThemePuzzle } from '../themePuzzles';

const sample: ThemePuzzle[] = [
  { id: 'a', fen: 'x', solution: ['e2e4'], rating: 1000, themes: ['fork', 'short'] },
  { id: 'b', fen: 'x', solution: ['e2e4'], rating: 1800, themes: ['pin'] },
];

describe('theme puzzles', () => {
  it('lists themes once, sorted', () => {
    expect(availableThemes(sample)).toEqual(['fork', 'pin', 'short']);
  });

  it('filters by theme and rating band', () => {
    expect(filterThemePuzzles(sample, 'fork', 'any').map((p) => p.id)).toEqual(['a']);
    expect(filterThemePuzzles(sample, 'all', '1600-2000').map((p) => p.id)).toEqual(['b']);
    expect(filterThemePuzzles(sample, 'pin', 'lt1200')).toEqual([]);
  });

  it('every bundled puzzle has a solution and a side to move', () => {
    for (const p of THEME_PUZZLES) {
      expect(p.solution.length).toBeGreaterThan(0);
      expect(p.fen.split(' ')[1]).toMatch(/^[wb]$/);
    }
  });
});

import { humanizeTheme } from '../../components/ThemeTrainer';

describe('humanizeTheme', () => {
  it('turns Lichess theme names into readable labels', () => {
    expect(humanizeTheme('mateIn2')).toBe('Mate in 2');
    expect(humanizeTheme('discoveredAttack')).toBe('Discovered attack');
    expect(humanizeTheme('fork')).toBe('Fork');
  });
});

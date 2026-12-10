import { describe, expect, it } from 'vitest';
import { recordAnswer, isDue, isLearned } from '../../storage/puzzleReview';
import { applyUci, buildLineSteps } from '../lineSteps';

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_000_000_000_000;

describe('puzzle review schedule', () => {
  it('a new puzzle is due, and one correct answer makes it due again tomorrow', () => {
    expect(isDue(undefined, T0)).toBe(true);
    const map = recordAnswer({}, 'p1', true, T0);
    expect(isDue(map.p1, T0)).toBe(false);
    expect(isDue(map.p1, T0 + DAY)).toBe(true);
    expect(isLearned(map.p1)).toBe(false);
  });

  it('two correct answers on due days mean learned', () => {
    let map = recordAnswer({}, 'p1', true, T0);
    map = recordAnswer(map, 'p1', true, T0 + DAY);
    expect(isLearned(map.p1)).toBe(true);
    expect(isDue(map.p1, T0 + 10 * DAY)).toBe(false);
  });

  it('a practice answer before the due day does not count toward learned', () => {
    let map = recordAnswer({}, 'p1', true, T0);
    map = recordAnswer(map, 'p1', true, T0 + 1000);
    expect(isLearned(map.p1)).toBe(false);
  });

  it('a miss brings the puzzle back now and restarts the count', () => {
    let map = recordAnswer({}, 'p1', true, T0);
    map = recordAnswer(map, 'p1', false, T0 + DAY);
    expect(map.p1.correct).toBe(0);
    expect(isDue(map.p1, T0 + DAY)).toBe(true);
  });
});

describe('line playback', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  it('plays a UCI move and returns its SAN', () => {
    expect(applyUci(start, 'e2e4')?.san).toBe('e4');
    expect(applyUci(start, 'e2e5')).toBeNull();
  });

  it('builds every position of a line with a hint for each move', () => {
    const steps = buildLineSteps(start, ['e2e4', 'e7e5', 'g1f3']);
    expect(steps.sans).toEqual(['e4', 'e5', 'Nf3']);
    expect(steps.fens).toHaveLength(4);
    expect(steps.hints[0]).toContain('Takes the centre');
  });

  it('stops at the first illegal move', () => {
    const steps = buildLineSteps(start, ['e2e4', 'e2e5', 'd2d4']);
    expect(steps.sans).toEqual(['e4']);
  });
});

import { puzzlePlan } from '../lineSteps';

describe('puzzle plan', () => {
  it('uses the engine line, capped at five plies', () => {
    const plan = puzzlePlan({
      bestMoveUci: 'e2e4',
      bestPvUci: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3'],
    });
    expect(plan).toHaveLength(5);
    expect(plan[0]).toBe('e2e4');
  });

  it('falls back to the single best move when the line does not start with it', () => {
    expect(puzzlePlan({ bestMoveUci: 'd2d4', bestPvUci: ['e2e4'] })).toEqual(['d2d4']);
  });
});

import { pickDailyIds, dayKey } from '../../storage/puzzleReview';
import { isAcceptableLoss, ACCEPT_LOSS_CP } from '../puzzleJudge';

describe("today's set", () => {
  it('picks due puzzles with blunders first, skipping learned ones', () => {
    const puzzles = [
      { id: 'a', severity: 'inaccuracy' },
      { id: 'b', severity: 'blunder' },
      { id: 'c', severity: 'mistake' },
      { id: 'd', severity: 'blunder' },
    ];
    const map = { d: { correct: 2, due: 0, learned: true } };
    const ids = pickDailyIds(puzzles, map, 1_000, 2);
    expect(ids).toEqual(['b', 'c']);
  });

  it('caps the set at the requested size', () => {
    const puzzles = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, severity: 'blunder' }));
    expect(pickDailyIds(puzzles, {}, 1_000, 5)).toHaveLength(5);
  });

  it('formats the day as YYYY-MM-DD', () => {
    expect(dayKey(new Date(2026, 11, 9, 12).getTime())).toBe('2026-12-09');
  });
});

describe('move judge threshold', () => {
  it('accepts moves within the threshold and rejects bigger losses', () => {
    expect(isAcceptableLoss(0)).toBe(true);
    expect(isAcceptableLoss(ACCEPT_LOSS_CP)).toBe(true);
    expect(isAcceptableLoss(ACCEPT_LOSS_CP + 1)).toBe(false);
  });
});

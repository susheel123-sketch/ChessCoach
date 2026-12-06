// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalyzedGame } from '../../types/chess';
import {
  loadAllCachedAnalyses,
  loadCachedAnalysis,
  loadSavedDepth,
  saveCachedAnalysis,
  saveDepth,
} from '../analysisCache';

function fakeAnalysis(gameId: string, depth: number): AnalyzedGame {
  return {
    gameId,
    analyzedAt: 1,
    depth,
    moves: [],
    accuracy: 80,
    counts: { inaccuracy: 0, mistake: 0, blunder: 0 },
  };
}

describe('analysisCache', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('finds an analysis no matter which depth was used', () => {
    saveCachedAnalysis(fakeAnalysis('g1', 13));
    expect(loadCachedAnalysis('g1')?.depth).toBe(13);
    expect(Object.keys(loadAllCachedAnalyses(['g1', 'g2']))).toEqual(['g1']);
  });

  it('never replaces a deeper analysis with a shallower one', () => {
    saveCachedAnalysis(fakeAnalysis('g1', 13));
    saveCachedAnalysis(fakeAnalysis('g1', 9));
    expect(loadCachedAnalysis('g1')?.depth).toBe(13);
    saveCachedAnalysis(fakeAnalysis('g1', 16));
    expect(loadCachedAnalysis('g1')?.depth).toBe(16);
  });

  it('migrates old per-depth saves and keeps the deepest', () => {
    localStorage.setItem('chesscoach:analysis:v1:g1:9', JSON.stringify(fakeAnalysis('g1', 9)));
    localStorage.setItem('chesscoach:analysis:v1:g1:13', JSON.stringify(fakeAnalysis('g1', 13)));
    expect(loadCachedAnalysis('g1')?.depth).toBe(13);
    expect(localStorage.getItem('chesscoach:analysis:v1:g1:9')).toBeNull();
    expect(localStorage.getItem('chesscoach:analysis:v2:g1')).not.toBeNull();
  });

  it('drops the oldest analysis when storage is full', () => {
    saveCachedAnalysis(fakeAnalysis('old', 11));
    saveCachedAnalysis(fakeAnalysis('mid', 11));

    const realSet = Storage.prototype.setItem;
    let failures = 1;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k === 'chesscoach:analysis:v2:new' && failures-- > 0) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      return realSet.call(this, k, v);
    });

    expect(saveCachedAnalysis(fakeAnalysis('new', 11))).toBe(true);
    expect(loadCachedAnalysis('new')).not.toBeNull();
    expect(loadCachedAnalysis('old')).toBeNull();
    expect(loadCachedAnalysis('mid')).not.toBeNull();
  });

  it('remembers the chosen depth', () => {
    expect(loadSavedDepth(11)).toBe(11);
    saveDepth(13);
    expect(loadSavedDepth(11)).toBe(13);
  });
});

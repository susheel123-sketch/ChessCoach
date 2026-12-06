import { describe, expect, it } from 'vitest';
import { soundKindFromSan } from '../soundEffects';

describe('soundEffects helpers', () => {
  it('maps SAN strings to appropriate chess sound kinds', () => {
    expect(soundKindFromSan('Nf3')).toBe('move');
    expect(soundKindFromSan('Bxf7+')).toBe('check');
    expect(soundKindFromSan('Qd8#')).toBe('check');
    expect(soundKindFromSan('exd5')).toBe('capture');
    expect(soundKindFromSan('O-O')).toBe('castle');
    expect(soundKindFromSan('O-O-O')).toBe('castle');
  });
});

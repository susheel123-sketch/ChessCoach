import { describe, expect, it } from 'vitest';
import { arrowShape, colorFromModifiers, isKnightJump, squareCenter } from '../arrowGeometry';

const keys = (o: Partial<Record<'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey', boolean>>) => ({
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...o,
});

describe('arrowGeometry', () => {
  it('maps squares to centres for both orientations', () => {
    expect(squareCenter('a8', 'w')).toEqual({ x: 6.25, y: 6.25 });
    expect(squareCenter('a8', 'b')).toEqual({ x: 93.75, y: 93.75 });
    expect(squareCenter('z9', 'w')).toBeNull();
  });

  it('detects knight jumps', () => {
    expect(isKnightJump('g1', 'f3')).toBe(true);
    expect(isKnightJump('b1', 'd2')).toBe(true);
    expect(isKnightJump('e2', 'e4')).toBe(false);
  });

  it('draws straight arrows as one segment and knight arrows with a bend', () => {
    const straight = arrowShape('e2', 'e4', 'w')!;
    expect(straight.shaft.match(/L/g)).toHaveLength(1);
    const knight = arrowShape('g1', 'f3', 'w')!;
    expect(knight.shaft.match(/L/g)).toHaveLength(2);
    // long leg first: g1 -> g3 (vertical) then across to f3
    expect(knight.shaft.startsWith('M81.25 93.75 L81.25 68.75')).toBe(true);
  });

  it('returns nothing for a zero-length arrow', () => {
    expect(arrowShape('e4', 'e4', 'w')).toBeNull();
  });

  it('picks Lichess-style colours from modifier keys', () => {
    expect(colorFromModifiers(keys({}))).toBe('green');
    expect(colorFromModifiers(keys({ shiftKey: true }))).toBe('red');
    expect(colorFromModifiers(keys({ altKey: true }))).toBe('blue');
    expect(colorFromModifiers(keys({ ctrlKey: true }))).toBe('blue');
    expect(colorFromModifiers(keys({ shiftKey: true, altKey: true }))).toBe('amber');
  });
});

import { describe, expect, it } from 'vitest';
import { findIdeas, suggestedIdea } from '../positionIdeas';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const byId = (checks: ReturnType<typeof findIdeas>, id: string) => checks.find((c) => c.id === id)!;

describe('position ideas', () => {
  it('at the start, suggests development and centre moves', () => {
    const checks = findIdeas(START);
    expect(byId(checks, 'develop').found).toBe(true);
    expect(byId(checks, 'centre').examples).toEqual(expect.arrayContaining(['e4', 'd4']));
    expect(byId(checks, 'hanging').found).toBe(false);
  });

  it('finds a hanging piece of the side to move', () => {
    // White knight on e3 is attacked by the black pawn on d4 and nothing defends it.
    const checks = findIdeas('4k3/8/8/8/3p4/4N3/8/4K3 w - - 0 1');
    const hanging = byId(checks, 'hanging');
    expect(hanging.found).toBe(true);
    expect(hanging.examples.length).toBeGreaterThan(0);
  });

  it('finds an undefended enemy piece to win', () => {
    // White bishop on c3 attacks the black pawn on d4, which has no defender.
    const checks = findIdeas('4k3/8/8/8/3p4/2B5/8/4K3 w - - 0 1');
    const win = byId(checks, 'win');
    expect(win.found).toBe(true);
    expect(win.examples).toContain('Bxd4');
  });

  it('suggests the first idea that has a concrete move', () => {
    const idea = suggestedIdea(findIdeas(START));
    expect(idea).not.toBeNull();
    expect(idea!.examples.length).toBeGreaterThan(0);
  });

  it('reports nothing to suggest when no idea applies', () => {
    // Bare kings: nothing to develop, attack or defend.
    const checks = findIdeas('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(byId(checks, 'hanging').found).toBe(false);
    expect(byId(checks, 'develop').found).toBe(false);
  });
});

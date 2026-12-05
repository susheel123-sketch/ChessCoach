import { describe, expect, it } from 'vitest';
import { formatChessComOpening, parseLichessNdjson } from '../gameFetcher';

describe('gameFetcher parsers', () => {
  it('formats Chess.com opening URL slugs cleanly', () => {
    expect(
      formatChessComOpening(
        'https://www.chess.com/openings/Sicilian-Defense-Open-Najdorf-Variation-6.Bg5-e6',
        'B90'
      )
    ).toBe('Sicilian Defense Open Najdorf Variation');
    expect(formatChessComOpening('', 'C50')).toBe('ECO C50');
  });

  it('parses Lichess NDJSON game stream accurately', () => {
    const sampleNdjson = JSON.stringify({
      id: 'abcd1234',
      variant: 'standard',
      speed: 'blitz',
      status: 'resign',
      winner: 'white',
      lastMoveAt: 1733400000000,
      clock: { initial: 180, increment: 2 },
      opening: { eco: 'C50', name: 'Italian Game' },
      players: {
        white: { user: { name: 'Alice' }, rating: 1500 },
        black: { user: { name: 'Bob' }, rating: 1490 },
      },
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 1-0',
    });

    const parsedAlice = parseLichessNdjson(sampleNdjson, 'alice');
    expect(parsedAlice).toHaveLength(1);
    expect(parsedAlice[0].userColor).toBe('w');
    expect(parsedAlice[0].result).toBe('win');
    expect(parsedAlice[0].openingName).toBe('Italian Game');
    expect(parsedAlice[0].timeControl).toBe('blitz');

    const parsedBob = parseLichessNdjson(sampleNdjson, 'Bob');
    expect(parsedBob[0].userColor).toBe('b');
    expect(parsedBob[0].result).toBe('loss');
  });
});

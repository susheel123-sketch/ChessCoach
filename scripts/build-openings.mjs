// Builds src/data/openings.json from Lichess's chess-openings TSV files (CC0).
// Usage: node scripts/build-openings.mjs <folder containing a.tsv ... e.tsv>
//        node scripts/build-openings.mjs --refresh   (re-derive from the current openings.json)
//
// Each row is { e: ECO, n: name, m: SAN moves, p: position key }.
// The position key is the first four FEN fields (pieces, side to move, castling,
// en passant). It lets the site name a position however the moves got there.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, '..', 'src', 'data', 'openings.json');

const srcDir = process.argv[2];
if (!srcDir) {
  console.error('Pass the folder that holds a.tsv to e.tsv, or --refresh');
  process.exit(1);
}

/** [eco, name, sans[]] for every source line. */
function readRows() {
  if (srcDir === '--refresh') {
    return JSON.parse(readFileSync(target, 'utf8')).map((r) => [r.e, r.n, r.m.split(' ')]);
  }
  const rows = [];
  for (const letter of ['a', 'b', 'c', 'd', 'e']) {
    const lines = readFileSync(join(srcDir, `${letter}.tsv`), 'utf8').split('\n').slice(1);
    for (const line of lines) {
      if (!line.trim()) continue;
      const [eco, name, pgn] = line.split('\t');
      // Strip move numbers ("1. e4 e5 2. Nf3" -> ["e4", "e5", "Nf3"]).
      rows.push([eco, name, pgn.split(' ').filter((t) => t && !/^\d+\.+$/.test(t))]);
    }
  }
  return rows;
}

const out = [];
const failed = [];
{
  for (const [eco, name, sans] of readRows()) {
    const chess = new Chess();
    let legal = true;
    for (const san of sans) {
      try {
        chess.move(san);
      } catch {
        legal = false;
        break;
      }
    }
    if (!legal) {
      failed.push(`${eco} ${name}`);
      continue;
    }
    const position = chess.fen().split(' ').slice(0, 4).join(' ');
    out.push({ e: eco, n: name, m: sans.join(' '), p: position });
  }
}

writeFileSync(target, JSON.stringify(out));
console.log(`Wrote ${out.length} openings to src/data/openings.json`);
if (failed.length) console.log(`Skipped ${failed.length} lines that did not replay:\n${failed.join('\n')}`);

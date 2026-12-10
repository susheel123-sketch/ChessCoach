// Builds src/data/lichess-puzzles.json from Lichess's puzzle database (CC0).
//
// 1. Download lichess_db_puzzle.csv.zst from https://database.lichess.org/#puzzles
// 2. Decompress it:   zstd -d lichess_db_puzzle.csv.zst   (or 7-Zip on Windows)
// 3. Run:             node scripts/build-theme-puzzles.mjs path/to/lichess_db_puzzle.csv [perTheme]
//
// perTheme (default 150) limits how many puzzles are kept for each theme, so the file stays small.
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const input = process.argv[2];
const perTheme = Number(process.argv[3]) || 150;
if (!input) {
  console.error('Pass the path to lichess_db_puzzle.csv');
  process.exit(1);
}

const kept = new Map(); // puzzle id -> puzzle
const countByTheme = new Map();
let skippedIllegal = 0;

function isLegalPuzzle(fen, moves) {
  // Lichess: the first move is the opponent's, played before you start. The rest is your solution.
  const chess = new Chess(fen);
  try {
    chess.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
  } catch {
    return null;
  }
  const start = chess.fen();
  const check = new Chess(start);
  for (const uci of moves.slice(1)) {
    try {
      check.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return null;
    }
  }
  return start;
}

const rl = createInterface({ input: createReadStream(input), crlfDelay: Infinity });
let header = true;
for await (const line of rl) {
  if (header) {
    header = false;
    if (line.startsWith('PuzzleId')) continue;
  }
  const cols = line.split(',');
  if (cols.length < 8) continue;
  const [id, fen, movesRaw, ratingRaw, , , , themesRaw] = cols;
  const themes = themesRaw.split(' ').filter(Boolean);
  // Only keep puzzles that still have room in at least one of their themes.
  const wanted = themes.filter((t) => (countByTheme.get(t) ?? 0) < perTheme);
  if (wanted.length === 0 || kept.has(id)) continue;

  const moves = movesRaw.split(' ').filter(Boolean);
  if (moves.length < 2) continue;
  const start = isLegalPuzzle(fen, moves);
  if (!start) {
    skippedIllegal += 1;
    continue;
  }
  kept.set(id, {
    id,
    fen: start,
    solution: moves.slice(1),
    rating: Number(ratingRaw) || 0,
    themes,
  });
  for (const t of wanted) countByTheme.set(t, (countByTheme.get(t) ?? 0) + 1);
}

const puzzles = [...kept.values()];
const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, '..', 'src', 'data', 'lichess-puzzles.json');
writeFileSync(target, JSON.stringify(puzzles));
console.log(`Wrote ${puzzles.length} puzzles to src/data/lichess-puzzles.json`);
console.log(`Themes covered: ${countByTheme.size}. Skipped ${skippedIllegal} puzzles that did not replay.`);

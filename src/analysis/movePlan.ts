import { Chess, type Color, type Move, type PieceSymbol } from 'chess.js';

// Turns the engine's best line into a short plan for your next few moves:
// one goal sentence, then each of your moves with a few words on its purpose.

export type Theme =
  | 'mate'
  | 'castle'
  | 'promote'
  | 'win'
  | 'trade'
  | 'check'
  | 'develop'
  | 'centre'
  | 'attack'
  | 'rook'
  | 'passed'
  | 'king'
  | 'queen'
  | 'improve';

export interface PlanStep {
  /** "7." or "7..." */
  moveNo: string;
  san: string;
  /** A few words, e.g. "develop the knight". */
  purpose: string;
  theme: Theme;
}

export interface MovePlan {
  /** One sentence: where the next moves are heading. */
  goal: string;
  /** Your moves only, in order. */
  steps: PlanStep[];
  /** The whole line with both sides' moves, for reference. */
  line: string;
}

const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const HOME: Record<Color, string[]> = { w: ['b1', 'g1', 'c1', 'f1'], b: ['b8', 'g8', 'c8', 'f8'] };
const CENTRE_PUSH = ['c4', 'd4', 'e4', 'f4', 'c5', 'd5', 'e5', 'f5'];

const GOAL_PHRASE: Record<Theme, string> = {
  mate: 'force checkmate',
  castle: 'get your king safe',
  promote: 'make a new queen',
  win: 'win material',
  trade: 'trade pieces',
  check: 'keep the king under pressure',
  develop: 'finish your development',
  centre: 'take the centre',
  attack: 'attack the king',
  rook: 'activate your rooks',
  passed: 'push your passed pawn',
  king: 'activate your king',
  queen: 'bring your queen into play',
  improve: 'improve your pieces',
};

const fileOf = (sq: string) => sq[0];
const rankOf = (sq: string) => Number(sq[1]);
const dist = (a: string, b: string) =>
  Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(rankOf(a) - rankOf(b)));

function isPassedPawn(chess: Chess, square: string, color: Color): boolean {
  const f = square.charCodeAt(0);
  const r = rankOf(square);
  const dir = color === 'w' ? 1 : -1;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.type !== 'p' || p.color === color) continue;
      if (Math.abs(p.square.charCodeAt(0) - f) <= 1 && (rankOf(p.square) - r) * dir > 0) return false;
    }
  }
  return true;
}

function isEndgame(chess: Chess): boolean {
  let material = 0;
  for (const row of chess.board()) for (const p of row) if (p && p.type !== 'p' && p.type !== 'k') material += VALUE[p.type];
  return material <= 26;
}

/** Your material minus theirs. */
function balance(chess: Chess, color: Color): number {
  let sum = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.type === 'k') continue;
      sum += p.color === color ? VALUE[p.type] : -VALUE[p.type];
    }
  }
  return sum;
}

/** Attacked by the other side and either undefended or hit by a cheaper piece. */
function inDanger(chess: Chess, square: string, color: Color): boolean {
  const sq = square as Parameters<Chess['attackers']>[0];
  const piece = chess.get(sq);
  if (!piece || piece.type === 'k') return false;
  const enemy: Color = color === 'w' ? 'b' : 'w';
  const attackers = chess.attackers(sq, enemy);
  if (attackers.length === 0) return false;
  if (chess.attackers(sq, color).length === 0) return true;
  return attackers.some((a) => VALUE[chess.get(a)!.type] < VALUE[piece.type]);
}

const QUEENSIDE = ['a', 'b', 'c'];
const KINGSIDE = ['f', 'g', 'h'];

/**
 * Describes one of your moves in a few words. `before` is the position before
 * the move, `after` the position after it, `afterReply` the position after the
 * opponent's next move in the line (if there is one).
 */
function describe(
  before: Chess,
  move: Move,
  after: Chess,
  afterReply: Chess | null,
  previous: Move | undefined,
  beforePrevious: Chess | undefined
): { purpose: string; theme: Theme } {
  const piece = NAME[move.piece];
  const me = move.color;
  const enemy: Color = me === 'w' ? 'b' : 'w';
  if (move.san.includes('#')) return { purpose: 'checkmate', theme: 'mate' };
  if (move.isKingsideCastle() || move.isQueensideCastle()) return { purpose: 'castle: king to safety', theme: 'castle' };
  if (move.promotion) return { purpose: `promote to a ${NAME[move.promotion]}`, theme: 'promote' };
  if (move.captured) {
    // Judge the whole exchange: from before their capture (if this takes back) to after their reply.
    // So a trade or a recapture isn't called a win.
    const recapture = previous?.captured !== undefined && previous.to === move.to;
    const baseline = recapture && beforePrevious ? beforePrevious : before;
    const gain = balance(afterReply ?? after, me) - balance(baseline, me);
    if (gain > 0) return { purpose: `win the ${NAME[move.captured]}${move.san.includes('+') ? ' with check' : ''}`, theme: 'win' };
    if (recapture) return { purpose: `take back the ${NAME[move.captured]}`, theme: 'trade' };
    if (move.captured === move.piece) return { purpose: `trade ${NAME[move.captured]}s`, theme: 'trade' };
    return { purpose: `take on ${move.to}`, theme: 'trade' };
  }
  const endgame = isEndgame(before);
  if (move.piece === 'p' && isPassedPawn(before, move.from, me)) return { purpose: 'push the passed pawn', theme: 'passed' };
  if (move.san.includes('+')) return { purpose: `check with the ${piece}`, theme: 'check' };
  if (inDanger(before, move.from, me)) return { purpose: `get the ${piece} out of danger`, theme: 'improve' };
  if ((move.piece === 'n' || move.piece === 'b') && HOME[me].includes(move.from)) {
    return { purpose: `develop the ${piece}`, theme: 'develop' };
  }
  if (move.piece === 'p' && CENTRE_PUSH.includes(move.to) && !endgame) return { purpose: 'claim the centre', theme: 'centre' };
  if (move.piece === 'k') {
    if (endgame) return { purpose: 'bring the king forward', theme: 'king' };
    return { purpose: 'tuck the king away', theme: 'castle' };
  }

  const pieces = after.board().flat().filter((p): p is NonNullable<typeof p> => p !== null);
  const enemyKing = pieces.find((p) => p.type === 'k' && p.color === enemy)!;
  if (move.piece !== 'p' && dist(move.to, enemyKing.square) <= 2 && dist(move.from, enemyKing.square) > 2) {
    return { purpose: `${piece} joins the attack`, theme: 'attack' };
  }

  // A new threat: the moved piece now hits something worth more, or something loose.
  const hit = pieces
    .filter((p) => p.color === enemy && p.type !== 'k')
    .filter((p) => after.attackers(p.square, me).includes(move.to as never))
    .filter((p) => VALUE[p.type] > VALUE[move.piece] || after.attackers(p.square, enemy).length === 0)
    .sort((a, b) => VALUE[b.type] - VALUE[a.type])[0];
  if (hit) return { purpose: `attack the ${NAME[hit.type]} on ${hit.square}`, theme: 'attack' };

  // Defends a piece that was hanging.
  const saved = pieces
    .filter((p) => p.color === me && p.square !== move.to && p.type !== 'k')
    .find((p) => inDanger(before, p.square, me) && !inDanger(after, p.square, me));
  if (saved) return { purpose: `defend the ${NAME[saved.type]} on ${saved.square}`, theme: 'improve' };

  if (move.piece === 'r') {
    const ownPawnOnFile = pieces.some((p) => p.type === 'p' && p.color === me && fileOf(p.square) === fileOf(move.to));
    if (fileOf(move.from) !== fileOf(move.to) && !ownPawnOnFile) {
      return { purpose: `rook to the open ${fileOf(move.to)}-file`, theme: 'rook' };
    }
    return { purpose: 'connect and activate the rooks', theme: 'rook' };
  }
  if (move.piece === 'p') {
    const side = QUEENSIDE.includes(fileOf(move.to)) ? 'queenside' : KINGSIDE.includes(fileOf(move.to)) ? 'kingside' : 'centre';
    return { purpose: side === 'centre' ? 'support the centre' : `gain space on the ${side}`, theme: 'improve' };
  }
  if (move.piece === 'q') return { purpose: 'bring the queen into play', theme: 'queen' };
  return { purpose: `reposition the ${piece}`, theme: 'improve' };
}

function goalFrom(steps: PlanStep[]): string {
  if (steps.some((s) => s.theme === 'mate')) return 'There is a forced checkmate. Play it.';
  const order: Theme[] = [];
  for (const s of steps) if (!order.includes(s.theme)) order.push(s.theme);
  // "improve" says little; leave it out when there is something more specific.
  const useful = order.filter((t) => t !== 'improve');
  const phrases = (useful.length > 0 ? useful : order).slice(0, 3).map((t) => GOAL_PHRASE[t]);
  if (phrases.length === 1) return `${cap(phrases[0])}.`;
  return `${cap(phrases.slice(0, -1).join(', '))}, then ${phrases[phrases.length - 1]}.`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Your next moves from an engine line (UCI moves from `fen`), up to `maxSteps` of
 * your own moves. Returns null if the line has none of your moves.
 */
export function planFromLine(fen: string, pvUci: string[], side: Color, maxSteps = 5): MovePlan | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  const played: Move[] = [];
  const positions: Chess[] = [];
  for (const uci of pvUci) {
    const before = new Chess(chess.fen());
    try {
      played.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
    } catch {
      break;
    }
    positions.push(before);
  }

  const steps: PlanStep[] = [];
  const lineParts: string[] = [];
  for (let i = 0; i < played.length; i++) {
    const m = played[i];
    const moveNumber = Number(positions[i].fen().split(' ')[5]);
    const no = m.color === 'w' ? `${moveNumber}.` : `${moveNumber}...`;
    lineParts.push(m.color === 'w' || i === 0 ? `${no} ${m.san}` : m.san);
    if (m.color !== side || steps.length >= maxSteps) continue;
    const after = i + 1 < positions.length ? positions[i + 1] : chess;
    const afterReply = i + 2 < positions.length ? positions[i + 2] : i + 1 < played.length ? chess : null;
    const { purpose, theme } = describe(positions[i], m, after, afterReply, played[i - 1], positions[i - 1]);
    steps.push({ moveNo: no, san: m.san, purpose, theme });
    if (theme === 'mate') break;
  }
  if (steps.length === 0) return null;

  // The line shown stops after your last step.
  const lastIndex = played.findIndex((m, i) => m.color === side && played.slice(0, i + 1).filter((x) => x.color === side).length === steps.length);
  return { goal: goalFrom(steps), steps, line: lineParts.slice(0, lastIndex + 1).join(' ') };
}

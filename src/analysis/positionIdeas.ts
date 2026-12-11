import { Chess, type Color, type Move, type Square } from 'chess.js';

/** A piece on a square, as returned by chess.board(). */
type Placed = NonNullable<ReturnType<Chess['board']>[number][number]>;

/** One question a player should ask about a position, with the answer for this position. */
export interface IdeaCheck {
  id: string;
  question: string;
  /** True when this question points to a useful idea right now. */
  found: boolean;
  answer: string;
  /** Example legal moves (SAN) that fit this idea. */
  examples: string[];
}

const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const CENTRE: Square[] = ['d4', 'e4', 'd5', 'e5'];
const HOME_MINORS: Record<Color, Square[]> = {
  w: ['b1', 'g1', 'c1', 'f1'],
  b: ['b8', 'g8', 'c8', 'f8'],
};
const KING_HOME: Record<Color, Square> = { w: 'e1', b: 'e8' };
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function describe(p: Placed): string {
  return `${NAME[p.type]} on ${p.square}`;
}

/**
 * Checks a position against the questions a player should ask, in order:
 * hanging pieces, winning material, checks, king safety, development,
 * the centre, and open files. Works for whoever is to move.
 */
export function findIdeas(fen: string): IdeaCheck[] {
  const chess = new Chess(fen);
  const me: Color = chess.turn();
  const them: Color = me === 'w' ? 'b' : 'w';
  const legal = chess.moves({ verbose: true }) as Move[];
  const pieces: Placed[] = [];
  for (const row of chess.board()) {
    for (const square of row) {
      if (square) pieces.push(square);
    }
  }
  const mine = pieces.filter((p) => p.color === me);
  const theirs = pieces.filter((p) => p.color === them);
  const movesFrom = (squares: Square[]) => legal.filter((m) => squares.includes(m.from));
  const movesTo = (squares: Square[]) => legal.filter((m) => squares.includes(m.to));
  const sans = (moves: Move[]) => moves.map((m) => m.san).slice(0, 6);
  const checks: IdeaCheck[] = [];

  // 1. Is anything of mine hanging?
  const hanging = mine.filter(
    (p) => p.type !== 'k' && chess.isAttacked(p.square, them) && !chess.isAttacked(p.square, me)
  );
  checks.push({
    id: 'hanging',
    question: 'Is one of my pieces hanging?',
    found: hanging.length > 0,
    answer:
      hanging.length > 0
        ? `Yes. Your ${describe(hanging[0])} is attacked and nothing defends it. Move it, defend it, or block the attack.`
        : 'No. Nothing of yours is attacked without a defender.',
    examples: sans(movesFrom(hanging.map((p) => p.square))),
  });

  // 2. Can I win an undefended enemy piece?
  const targets = theirs.filter(
    (p) => p.type !== 'k' && chess.isAttacked(p.square, me) && !chess.isAttacked(p.square, them)
  );
  checks.push({
    id: 'win',
    question: 'Can I win an enemy piece that has no defender?',
    found: targets.length > 0,
    answer:
      targets.length > 0
        ? `Yes. The enemy ${describe(targets[0])} is attacked and undefended. Taking it wins material.`
        : 'No. Every attacked enemy piece is defended, or nothing is attacked.',
    examples: sans(movesTo(targets.map((p) => p.square))),
  });

  // 3. Do I have a check that forces a reply?
  const checking = legal.filter((m) => m.san.includes('+') || m.san.includes('#'));
  checks.push({
    id: 'check',
    question: 'Do I have a check that forces a reply?',
    found: checking.length > 0,
    answer:
      checking.length > 0
        ? 'Yes. A check takes away the opponent\'s choice. Use it only if it wins something or improves your position.'
        : 'No check is available right now.',
    examples: sans(checking),
  });

  // 4. Is my king safe? (Still on its home square means castling is the idea.)
  const kingAtHome = mine.some((p) => p.type === 'k' && p.square === KING_HOME[me]);
  const castles = legal.filter((m) => m.isKingsideCastle() || m.isQueensideCastle());
  checks.push({
    id: 'king',
    question: 'Is my king still in the centre?',
    found: kingAtHome,
    answer: kingAtHome
      ? castles.length > 0
        ? `Yes. Your king is on ${KING_HOME[me]}. Castling moves it to safety and brings a rook into play.`
        : `Yes. Your king is on ${KING_HOME[me]}, but you can't castle yet. Clear the pieces between king and rook first.`
      : 'No. Your king has already moved to safety.',
    examples: sans(castles),
  });

  // 5. Are my minor pieces developed?
  const undeveloped = mine.filter(
    (p) => (p.type === 'n' || p.type === 'b') && HOME_MINORS[me].includes(p.square)
  );
  checks.push({
    id: 'develop',
    question: 'Are my knights and bishops still on their starting squares?',
    found: undeveloped.length >= 2,
    answer:
      undeveloped.length >= 2
        ? `Yes. ${undeveloped.length} knights or bishops are still at home. Bring them out before starting big attacks.`
        : 'No. Most of your minor pieces are already out.',
    examples: sans(movesFrom(undeveloped.map((p) => p.square))),
  });

  // 6. Who controls the centre?
  const myCentrePawns = mine.filter((p) => p.type === 'p' && CENTRE.includes(p.square)).length;
  const centreMoves = legal.filter((m) => CENTRE.includes(m.to));
  checks.push({
    id: 'centre',
    question: 'Do I have pawns in the centre (d4, e4, d5, e5)?',
    found: myCentrePawns < 2 && centreMoves.length > 0,
    answer:
      myCentrePawns < 2
        ? `You have ${myCentrePawns} pawn(s) in the centre. Moves that land on d4, e4, d5 or e5 contest it. Pawns and knights do this best.`
        : 'Yes. You already hold the centre with pawns.',
    examples: sans(centreMoves),
  });

  // 7. Can a rook use an open file?
  const openFiles = FILES.filter(
    (f) => !pieces.some((p) => p.type === 'p' && p.square[0] === f)
  );
  const rookMoves = legal.filter((m) => m.piece === 'r' && openFiles.includes(m.to[0]));
  checks.push({
    id: 'rook',
    question: 'Can a rook reach an open file (no pawns on it)?',
    found: rookMoves.length > 0,
    answer:
      rookMoves.length > 0
        ? `Yes. Open files are ${openFiles.join(', ')}. Rooks on open files attack along the whole file.`
        : 'No rook can reach an open file right now.',
    examples: sans(rookMoves),
  });

  return checks;
}

/** The first question that points to an idea with a concrete move. */
export function suggestedIdea(checks: IdeaCheck[]): IdeaCheck | null {
  return checks.find((c) => c.found && c.examples.length > 0) ?? null;
}

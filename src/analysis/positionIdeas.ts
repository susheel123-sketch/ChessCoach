import { Chess, type Color, type Square } from 'chess.js';

/** A piece on a square, as returned by chess.board(). */
type Placed = NonNullable<ReturnType<Chess['board']>[number][number]>;

const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const CENTRE: Square[] = ['d4', 'e4', 'd5', 'e5'];
const HOME_MINORS: Record<Color, Square[]> = {
  w: ['b1', 'g1', 'c1', 'f1'],
  b: ['b8', 'g8', 'c8', 'f8'],
};
const KING_HOME: Record<Color, Square> = { w: 'e1', b: 'e8' };
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

/**
 * Plain-English guidelines to help you make your own plan in this position.
 * They point at what matters here. They don't pick a move for you.
 */
export function planGuidelines(fen: string): string[] {
  const chess = new Chess(fen);
  const me: Color = chess.turn();
  const them: Color = me === 'w' ? 'b' : 'w';
  const pieces: Placed[] = [];
  for (const row of chess.board()) {
    for (const square of row) {
      if (square) pieces.push(square);
    }
  }
  const mine = pieces.filter((p) => p.color === me);
  const theirs = pieces.filter((p) => p.color === them);
  const guidelines: string[] = [];

  // Safety first.
  const hanging = mine.find(
    (p) => p.type !== 'k' && chess.isAttacked(p.square, them) && !chess.isAttacked(p.square, me)
  );
  if (hanging) {
    guidelines.push(
      `Your ${NAME[hanging.type]} on ${hanging.square} is attacked and has no defender. Fix this first: move it, defend it, or trade it off.`
    );
  }

  // Opportunities.
  const target = theirs.find(
    (p) => p.type !== 'k' && chess.isAttacked(p.square, me) && !chess.isAttacked(p.square, them)
  );
  if (target) {
    guidelines.push(
      `The enemy ${NAME[target.type]} on ${target.square} has no defender. Ask: which of my pieces can attack it with a move that also improves my position?`
    );
  }
  if (chess.moves().some((m) => m.includes('+') || m.includes('#'))) {
    guidelines.push('You have a check available. Use it only if it wins something or improves your position. Otherwise it can waste the attack.');
  }

  // King.
  if (mine.some((p) => p.type === 'k' && p.square === KING_HOME[me])) {
    guidelines.push(
      `Your king is still on ${KING_HOME[me]}. Make getting it safe part of your plan: castle, or clear the pieces between the king and a rook.`
    );
  }

  // Development.
  const undeveloped = mine.filter((p) => (p.type === 'n' || p.type === 'b') && HOME_MINORS[me].includes(p.square));
  if (undeveloped.length >= 2) {
    guidelines.push(
      `${undeveloped.length} of your knights or bishops are still on their starting squares. Bringing them out is usually the first part of a plan. Ask: where does each one work best?`
    );
  }

  // Centre.
  const myCentrePawns = mine.filter((p) => p.type === 'p' && CENTRE.includes(p.square)).length;
  if (myCentrePawns < 2) {
    guidelines.push(
      'The centre (d4, e4, d5, e5) is not yet yours. Ask: which pawn or knight can take control of it?'
    );
  }

  // Files.
  const openFiles = FILES.filter((f) => !pieces.some((p) => p.type === 'p' && p.square[0] === f));
  if (openFiles.length > 0 && mine.some((p) => p.type === 'r')) {
    guidelines.push(
      `Open files (no pawns on them): ${openFiles.join(', ')}. Ask: which of my rooks can reach one?`
    );
  }

  // Always useful.
  guidelines.push('Ask: what is my opponent planning next? Look at their last move and what it prepares.');
  guidelines.push('Before you commit to a plan, check that your move does not leave a piece hanging.');

  return guidelines.slice(0, 6);
}

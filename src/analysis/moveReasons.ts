import { Chess } from 'chess.js';

// ---- What a move does (rule-based, from the move itself) ----

const PIECE_NAME: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};
const CENTRE = ['d4', 'e4', 'd5', 'e5'];
const NEAR_CENTRE = ['c3', 'f3', 'c6', 'f6', 'c4', 'f4', 'c5', 'f5'];
const KNIGHT_HOME = ['b1', 'g1', 'b8', 'g8'];
const BISHOP_HOME = ['c1', 'f1', 'c8', 'f8'];

/** Short, plain reasons a move is played. Empty if nothing obvious applies. */
export function explainMove(fenBefore: string, san: string): string[] {
  const chess = new Chess(fenBefore);
  let move;
  try {
    move = chess.move(san);
  } catch {
    return [];
  }
  const tags: string[] = [];
  const moveNumber = Number(fenBefore.split(' ')[5]) || 1;

  if (move.isKingsideCastle()) tags.push('Castles kingside: king is safer and the rook joins the game');
  else if (move.isQueensideCastle()) tags.push('Castles queenside: king is safer and the rook joins the game');
  if (move.promotion) tags.push(`Promotes a pawn to a ${PIECE_NAME[move.promotion]}`);
  if (move.captured) tags.push(`Captures a ${PIECE_NAME[move.captured]}`);
  if (chess.inCheck()) tags.push('Gives check');

  if (move.piece === 'p') {
    if (CENTRE.includes(move.to)) tags.push('Takes the centre');
    else if (NEAR_CENTRE.includes(move.to) && !move.captured) tags.push('Pushes toward the centre to challenge it');
    else if (['g3', 'b3', 'g6', 'b6'].includes(move.to)) tags.push('Prepares to fianchetto a bishop onto the long diagonal');
  }
  if (move.piece === 'n') {
    if (KNIGHT_HOME.includes(move.from)) tags.push('Develops a knight from its starting square');
    if (NEAR_CENTRE.includes(move.to) || CENTRE.includes(move.to)) tags.push('Puts the knight where it presses on the centre');
  }
  if (move.piece === 'b' && BISHOP_HOME.includes(move.from)) tags.push('Develops a bishop from its starting square');
  if (move.piece === 'q' && moveNumber <= 4) tags.push('Brings the queen out early, where it can be chased');
  if (move.piece === 'r' && moveNumber <= 6 && tags.length === 0) tags.push('Moves a rook early, before the king is safe');

  if (tags.length === 0) tags.push(`Moves the ${PIECE_NAME[move.piece]} to ${move.to}`);
  return tags;
}

import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

// "Plan for this position": reads the board and says, in plain words, what
// matters here for YOUR side and why, ordered by what to deal with first.
// It names pieces and target squares so the advice is concrete, but it does
// not pick the move: the engine's move is shown separately, only on request.

/** A piece on a square, as returned by chess.board(). */
type Placed = NonNullable<ReturnType<Chess['board']>[number][number]>;

export type Phase = 'opening' | 'middlegame' | 'endgame';

export interface PlanPoint {
  /** Short instruction, e.g. "Get your king safe". */
  title: string;
  /** Why it matters in this position. */
  why: string;
  /** What to look at: pieces and squares. Optional. */
  how?: string;
}

export interface PositionPlan {
  /** The side the plan is for (you). */
  side: Color;
  toMove: Color;
  phase: Phase;
  /** One or two sentences: what is going on. */
  summary: string;
  /** Deal with these before anything else: threats against you, or something you can win now. */
  urgent: PlanPoint[];
  /** Up to three longer-term aims, most important first. */
  plan: PlanPoint[];
}

const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const COLOR_NAME: Record<Color, string> = { w: 'White', b: 'Black' };
const CENTRE: Square[] = ['d4', 'e4', 'd5', 'e5'];
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const HOME_MINORS: Record<Color, Square[]> = { w: ['b1', 'g1', 'c1', 'f1'], b: ['b8', 'g8', 'c8', 'f8'] };
const KING_HOME: Record<Color, Square> = { w: 'e1', b: 'e8' };

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const fileOf = (sq: string) => sq[0];
const rankOf = (sq: string) => Number(sq[1]);
const fileIndex = (sq: string) => FILES.indexOf(sq[0]);

/** "the knight on e5" */
const pieceAt = (p: Placed) => `${NAME[p.type]} on ${p.square}`;

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Distance from the four centre squares (0 on d4/e4/d5/e5). */
function centreDistance(sq: string): number {
  const f = fileIndex(sq);
  const r = rankOf(sq) - 1;
  return Math.max(Math.max(3 - f, f - 4, 0), Math.max(3 - r, r - 4, 0));
}

/** The same position with the other side to move, so we can ask "what could they do?". */
function withTurn(chess: Chess, turn: Color): Chess | null {
  if (chess.turn() === turn) return chess;
  const parts = chess.fen().split(' ');
  parts[1] = turn;
  parts[3] = '-';
  try {
    return new Chess(parts.join(' '));
  } catch {
    return null;
  }
}

/**
 * Is this piece in danger? True when the other side attacks it and either
 * nothing defends it, or a cheaper piece attacks it (a pawn hitting a knight).
 */
function inDanger(chess: Chess, p: Placed): { attackers: Square[] } | null {
  if (p.type === 'k') return null;
  const enemy = other(p.color);
  const attackers = chess.attackers(p.square, enemy);
  if (attackers.length === 0) return null;
  const defended = chess.attackers(p.square, p.color).length > 0;
  const cheapest = Math.min(...attackers.map((sq) => VALUE[chess.get(sq)!.type]));
  if (!defended || cheapest < VALUE[p.type]) return { attackers };
  return null;
}

function material(pieces: Placed[], color: Color, withPawns = true): number {
  return pieces
    .filter((p) => p.color === color && p.type !== 'k' && (withPawns || p.type !== 'p'))
    .reduce((sum, p) => sum + VALUE[p.type], 0);
}

function phaseOf(chess: Chess, pieces: Placed[]): Phase {
  const pieceMaterial = material(pieces, 'w', false) + material(pieces, 'b', false);
  const queens = pieces.filter((p) => p.type === 'q').length;
  if (pieceMaterial <= 26 || (queens === 0 && pieceMaterial <= 32)) return 'endgame';
  const moveNumber = Number(chess.fen().split(' ')[5]) || 1;
  const athome = pieces.filter((p) => (p.type === 'n' || p.type === 'b') && HOME_MINORS[p.color].includes(p.square)).length;
  if (moveNumber <= 8 || (moveNumber <= 14 && athome >= 3)) return 'opening';
  return 'middlegame';
}

/** True if a pawn of `color` on `sq` has no enemy pawn in front of it on its own or neighbouring files. */
function isPassed(pieces: Placed[], pawn: Placed): boolean {
  const dir = pawn.color === 'w' ? 1 : -1;
  const f = fileIndex(pawn.square);
  const r = rankOf(pawn.square);
  return !pieces.some(
    (q) =>
      q.type === 'p' &&
      q.color !== pawn.color &&
      Math.abs(fileIndex(q.square) - f) <= 1 &&
      (rankOf(q.square) - r) * dir > 0
  );
}

function isIsolated(pieces: Placed[], pawn: Placed): boolean {
  const f = fileIndex(pawn.square);
  return !pieces.some((q) => q.type === 'p' && q.color === pawn.color && Math.abs(fileIndex(q.square) - f) === 1);
}

/** Squares attacked by any pawn of `color`. */
function pawnAttacks(pieces: Placed[], color: Color): Set<string> {
  const out = new Set<string>();
  const dir = color === 'w' ? 1 : -1;
  for (const p of pieces) {
    if (p.type !== 'p' || p.color !== color) continue;
    const f = fileIndex(p.square);
    const r = rankOf(p.square) + dir;
    if (r < 1 || r > 8) continue;
    if (f > 0) out.add(`${FILES[f - 1]}${r}`);
    if (f < 7) out.add(`${FILES[f + 1]}${r}`);
  }
  return out;
}

/** Can `color` give checkmate in one move in this position (with `color` to move)? */
function mateInOne(board: Chess | null): string | null {
  if (!board) return null;
  for (const m of board.moves({ verbose: true })) {
    if (!m.san.includes('#')) continue;
    return m.san;
  }
  return null;
}

// ---- The plan ----

export function buildPlan(fen: string, side: Color): PositionPlan {
  const chess = new Chess(fen);
  const toMove = chess.turn();
  const enemy = other(side);
  const myTurn = toMove === side;
  const pieces: Placed[] = chess.board().flat().filter((p): p is Placed => p !== null);
  const mine = pieces.filter((p) => p.color === side);
  const theirs = pieces.filter((p) => p.color === enemy);
  const phase = phaseOf(chess, pieces);
  const asMe = withTurn(chess, side);
  const asThem = withTurn(chess, enemy);
  const urgent: PlanPoint[] = [];

  // ---- Summary ----
  const diff = material(pieces, side) - material(pieces, enemy);
  const materialText =
    diff === 0
      ? 'Material is level.'
      : diff > 0
      ? `You are up ${diff} point${diff === 1 ? '' : 's'} of material.`
      : `You are down ${-diff} point${diff === -1 ? '' : 's'} of material.`;

  // ---- Urgent: game over, check, threats, tactics ----
  if (chess.isGameOver()) {
    return {
      side,
      toMove,
      phase,
      summary: chess.isCheckmate() ? 'Checkmate. The game is over.' : 'The game is drawn here.',
      urgent: [],
      plan: [],
    };
  }

  if (chess.inCheck()) {
    if (myTurn) {
      urgent.push({
        title: 'You are in check',
        why: 'You must get out of check before anything else.',
        how: 'There are three ways: move the king, block the check, or capture the checking piece. Capturing or blocking with tempo is often best; walking the king into the open is often worst.',
      });
    }
  }

  const theirMate = mateInOne(asThem);
  if (theirMate && !(myTurn && chess.inCheck())) {
    urgent.push({
      title: myTurn ? `${COLOR_NAME[enemy]} threatens checkmate` : `${COLOR_NAME[enemy]} has a checkmate in one`,
      why: myTurn
        ? `If you ignore it, ${theirMate} is checkmate next move.`
        : `${theirMate} would be checkmate. Next time, spot this threat one move earlier.`,
      how: myTurn ? 'Cover the mating square, give your king a flight square, or remove the attacking piece.' : undefined,
    });
  }

  const myMate = myTurn ? mateInOne(asMe) : null;
  if (myMate) {
    urgent.push({
      title: 'You have checkmate in one',
      why: 'One of your checks ends the game right now.',
      how: 'Go through every check you can give and see which one leaves the king no way out.',
    });
  }

  const danger = mine
    .map((p) => ({ p, d: inDanger(chess, p) }))
    .filter((x) => x.d)
    .sort((a, b) => VALUE[b.p.type] - VALUE[a.p.type]);
  if (danger.length > 0) {
    const { p, d } = danger[0];
    const by = d!.attackers.map((sq) => `${NAME[chess.get(sq)!.type]} on ${sq}`);
    urgent.push({
      title: myTurn ? `Save your ${pieceAt(p)}` : `Your ${pieceAt(p)} can be taken`,
      why: `It is attacked by the ${list(by)} and ${chess.attackers(p.square, side).length === 0 ? 'nothing defends it' : 'is worth more than the attacker'}.`,
      how: myTurn
        ? 'Move it to a safe square, defend it, or trade it for something of equal value. If you have a stronger threat (like a check that wins more), that can come first.'
        : `${COLOR_NAME[enemy]} is to move and can win it. Next time, check which of your pieces are loose before you move.`,
    });
    if (danger.length > 1) {
      urgent[urgent.length - 1].how += ` Also loose: ${list(danger.slice(1, 3).map((x) => `your ${pieceAt(x.p)}`))}.`;
    }
  }

  const targets = theirs
    .map((p) => ({ p, d: inDanger(chess, p) }))
    .filter((x) => x.d)
    .sort((a, b) => VALUE[b.p.type] - VALUE[a.p.type]);
  if (targets.length > 0 && myTurn) {
    const { p, d } = targets[0];
    const by = d!.attackers.map((sq) => `${NAME[chess.get(sq)!.type]} on ${sq}`);
    urgent.push({
      title: `You can win the ${pieceAt(p)}`,
      why: `Your ${list(by)} attack${by.length === 1 ? 's' : ''} it, and ${chess.attackers(p.square, enemy).length === 0 ? 'nothing defends it' : 'it is worth more than your attacker'}.`,
      how: 'Before you take, check: does taking walk into a trap, or leave one of your own pieces loose?',
    });
  }

  // ---- Plan candidates, each with a priority for this phase ----
  const candidates: { score: number; point: PlanPoint }[] = [];
  const add = (score: number, point: PlanPoint) => candidates.push({ score, point });

  const myKing = mine.find((p) => p.type === 'k')!;
  const theirKing = theirs.find((p) => p.type === 'k')!;
  const castling = chess.fen().split(' ')[2];
  const myRights = side === 'w' ? castling.replace(/[a-z-]/g, '') : castling.replace(/[A-Z-]/g, '').toUpperCase();

  // King safety.
  if (phase !== 'endgame' && myKing.square === KING_HOME[side]) {
    const rank = side === 'w' ? '1' : '8';
    const between = (files: string[]) =>
      mine.filter((p) => p.type !== 'k' && p.square[1] === rank && files.includes(fileOf(p.square)));
    const canNow = asMe?.moves({ verbose: true }).filter((m) => m.isKingsideCastle() || m.isQueensideCastle()) ?? [];
    if (myRights.length > 0) {
      let how: string;
      if (canNow.length > 0) {
        how = `You can castle right now${canNow.length === 2 ? ' on either side' : canNow[0].isKingsideCastle() ? ' kingside' : ' queenside'}.`;
      } else {
        const blockers = [
          ...(myRights.includes('K') ? between(['f', 'g']).map((x) => `${NAME[x.type]} on ${x.square}`) : []),
        ];
        const qBlockers = myRights.includes('Q') ? between(['b', 'c', 'd']).map((x) => `${NAME[x.type]} on ${x.square}`) : [];
        how =
          blockers.length > 0 && myRights.includes('K')
            ? `To castle kingside, first move your ${list(blockers)}.`
            : qBlockers.length > 0
            ? `To castle queenside, first move your ${list(qBlockers)}.`
            : 'Castling is blocked for now because the king would pass through an attacked square.';
      }
      add(phase === 'opening' ? 90 : 95, {
        title: 'Get your king safe',
        why: `Your king is still in the centre on ${myKing.square}. Once the centre opens, it becomes a target.`,
        how,
      });
    } else {
      add(80, {
        title: 'Keep your king covered',
        why: `Your king on ${myKing.square} can no longer castle.`,
        how: 'Keep pawns in front of it, avoid opening the files near it, and consider walking it to a safer corner when the centre is closed.',
      });
    }
  }

  // Their king in the centre: a target.
  if (phase !== 'endgame' && theirKing.square === KING_HOME[enemy] && phase === 'middlegame') {
    const openNear = ['d', 'e', 'f'].filter((f) => !pieces.some((p) => p.type === 'p' && fileOf(p.square) === f && p.color === enemy));
    add(85, {
      title: 'Attack the king left in the centre',
      why: `${COLOR_NAME[enemy]}'s king is still on ${theirKing.square}.`,
      how:
        openNear.length > 0
          ? `The ${list(openNear.map((f) => `${f}-file`))} ${openNear.length === 1 ? 'has' : 'have'} no ${COLOR_NAME[enemy].toLowerCase()} pawn. Bring a rook or queen there and open lines before they castle.`
          : 'Open the centre with a pawn break so your pieces can reach the king before it castles.',
    });
  }

  // Development, with good squares for each piece.
  const undeveloped = mine.filter((p) => (p.type === 'n' || p.type === 'b') && HOME_MINORS[side].includes(p.square));
  if (undeveloped.length > 0 && phase !== 'endgame') {
    const enemyPawnHits = pawnAttacks(pieces, enemy);
    const ideas: string[] = [];
    for (const p of undeveloped) {
      const squares = (asMe?.moves({ square: p.square, verbose: true }) ?? [])
        .filter((m) => !enemyPawnHits.has(m.to) && !m.captured)
        .sort((a, b) => centreDistance(a.to) - centreDistance(b.to))
        .slice(0, 2)
        .map((m) => m.to);
      ideas.push(
        squares.length > 0
          ? `${NAME[p.type]} ${p.square} → ${squares.join(' or ')}`
          : `${NAME[p.type]} ${p.square} (blocked: move a pawn to free it)`
      );
    }
    add(phase === 'opening' ? 100 : 70, {
      title: undeveloped.length === 1 ? 'Bring out your last minor piece' : `Develop your ${undeveloped.length} pieces still at home`,
      why: 'A piece on its starting square does nothing. The side with more active pieces usually gets the better game.',
      how: `Good squares are central and safe from enemy pawns: ${ideas.join('; ')}. Knights usually before bishops, and don't move the same piece twice without a reason.`,
    });
  }

  // Centre control.
  if (phase !== 'endgame') {
    const control = (c: Color) =>
      CENTRE.filter((sq) => {
        const occ = chess.get(sq);
        const a = chess.attackers(sq, c).length + (occ?.color === c ? 1 : 0);
        const b = chess.attackers(sq, other(c)).length + (occ?.color === other(c) ? 1 : 0);
        return a > b;
      }).length;
    const me = control(side);
    const them = control(enemy);
    if (me <= them) {
      const pushes = (asMe?.moves({ verbose: true }) ?? [])
        .filter((m) => m.piece === 'p' && ['c', 'd', 'e', 'f'].includes(fileOf(m.to)) && [4, 5].includes(rankOf(m.to)))
        .filter((m) => !inDangerAfter(asMe!, m.lan))
        .map((m) => m.san);
      add(phase === 'opening' ? 80 : 50, {
        title: me < them ? 'Fight for the centre' : 'Claim the centre',
        why: `You control ${me} of the 4 centre squares (d4, e4, d5, e5); ${COLOR_NAME[enemy]} controls ${them}. Pieces in the centre reach both sides of the board.`,
        how:
          pushes.length > 0
            ? `Pawn moves that do this safely: ${list(pushes.slice(0, 3))}. Knights on c3/f3 (or c6/f6) also press on the centre.`
            : 'Aim knights and bishops at the centre squares, and prepare a pawn move there.',
      });
    }
  }

  // Your worst piece.
  if (phase !== 'opening' && asMe) {
    const stuck = mine
      // Rooks are covered by the open-file advice; a rook at home is normal, not "stuck".
      .filter((p) => p.type === 'b' || p.type === 'n')
      .filter((p) => !HOME_MINORS[side].includes(p.square))
      .map((p) => ({ p, moves: asMe.moves({ square: p.square }).length }))
      .sort((a, b) => a.moves - b.moves)[0];
    if (stuck && stuck.moves <= 2) {
      add(65, {
        title: `Improve your ${pieceAt(stuck.p)}`,
        why: `It has only ${stuck.moves} legal move${stuck.moves === 1 ? '' : 's'}, so it is barely playing.`,
        how: 'Find it a better square, move the pawns that block it, or trade it for a more active enemy piece. Your plan is often "improve the worst piece".',
      });
    }
  }

  // Rooks and open files.
  const myRooks = mine.filter((p) => p.type === 'r');
  if (myRooks.length > 0 && phase !== 'opening') {
    const open = FILES.filter((f) => !pieces.some((p) => p.type === 'p' && fileOf(p.square) === f));
    const halfOpen = FILES.filter(
      (f) => !open.includes(f) && !mine.some((p) => p.type === 'p' && fileOf(p.square) === f)
    );
    const onGood = myRooks.some((r) => open.includes(fileOf(r.square)) || halfOpen.includes(fileOf(r.square)));
    if ((open.length > 0 || halfOpen.length > 0) && !onGood) {
      add(60, {
        title: 'Put a rook on an open file',
        why: 'Rooks need open lines. A rook behind its own pawns does very little.',
        how:
          open.length > 0
            ? `Open file${open.length > 1 ? 's' : ''} (no pawns): ${open.join(', ')}. Get a rook there before your opponent does.`
            : `Half-open file${halfOpen.length > 1 ? 's' : ''} (none of your pawns): ${halfOpen.join(', ')}. A rook there presses on the enemy pawn.`,
      });
    }
  }

  // Passed pawns.
  const myPassed = mine.filter((p) => p.type === 'p' && isPassed(pieces, p));
  const theirPassed = theirs.filter((p) => p.type === 'p' && isPassed(pieces, p));
  const advancement = (p: Placed) => (p.color === 'w' ? rankOf(p.square) : 9 - rankOf(p.square));
  if (theirPassed.length > 0) {
    const worst = theirPassed.sort((a, b) => advancement(b) - advancement(a))[0];
    const front = `${fileOf(worst.square)}${rankOf(worst.square) + (enemy === 'w' ? 1 : -1)}`;
    add(phase === 'endgame' ? 100 : 55 + advancement(worst) * 3, {
      title: `Stop the passed pawn on ${worst.square}`,
      why: 'No pawn of yours can stop it, so it will try to run and become a queen.',
      how: `Blockade it: put a piece on ${front}, the square in front of it. A knight or your king is the best blocker${phase === 'endgame' ? '; in this endgame, bring your king toward it' : ''}.`,
    });
  }
  if (myPassed.length > 0) {
    const best = myPassed.sort((a, b) => advancement(b) - advancement(a))[0];
    add(phase === 'endgame' ? 95 : 50 + advancement(best) * 3, {
      title: `Push your passed pawn on ${best.square}`,
      why: 'No enemy pawn can stop it. Every step forward makes it more dangerous.',
      how: 'Support it with your pieces as it advances. A rook belongs behind it, and in the endgame your king should walk with it.',
    });
  }

  // Pawn targets and weaknesses.
  if (phase !== 'opening') {
    const theirIsolated = theirs.filter((p) => p.type === 'p' && isIsolated(pieces, p) && !theirPassed.includes(p));
    if (theirIsolated.length > 0) {
      add(45, {
        title: `Target the weak pawn on ${theirIsolated[0].square}`,
        why: 'It has no pawn next to it, so only pieces can defend it. That ties their pieces down.',
        how: `Attack it with more pieces than can defend it, and control the square in front of it.`,
      });
    }
    const myIsolated = mine.filter((p) => p.type === 'p' && isIsolated(pieces, p) && !myPassed.includes(p));
    if (myIsolated.length > 0) {
      add(35, {
        title: `Watch your weak pawn on ${myIsolated[0].square}`,
        why: 'It has no pawn next to it, so your opponent will aim at it.',
        how: 'Keep it defended, or trade it off. Avoid going into an endgame where it simply falls.',
      });
    }
  }

  // Endgame king.
  if (phase === 'endgame') {
    const d = centreDistance(myKing.square);
    if (d >= 2) {
      add(90, {
        title: 'Bring your king forward',
        why: `In the endgame the king is a strong fighting piece, and yours on ${myKing.square} is far from the action.`,
        how: 'Walk it toward the centre or toward the pawns, so it can support yours and attack theirs.',
      });
    }
  }

  // Material advice.
  if (diff >= 2) {
    add(40, {
      title: 'Trade pieces, keep it simple',
      why: `You are ahead by ${diff}. Every even trade makes your extra material count for more.`,
      how: 'Offer trades, especially of queens, and avoid giving counter-chances.',
    });
  } else if (diff <= -2) {
    add(40, {
      title: 'Avoid trades, look for chances',
      why: `You are behind by ${-diff}. Simple positions favour the side with more material.`,
      how: 'Keep pieces on the board, create threats against the king, and make the game messy.',
    });
  }

  const plan = candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((c) => c.point);

  if (plan.length === 0) {
    plan.push({
      title: 'Improve slowly',
      why: 'Nothing urgent stands out. These are positions where small improvements win.',
      how: 'Find your least active piece and give it a better square. Check what your opponent wants to do next.',
    });
  }

  const turnText = myTurn ? 'Your move.' : `${COLOR_NAME[toMove]} to move.`;
  return {
    side,
    toMove,
    phase,
    summary: `${materialText} ${turnText}`,
    urgent,
    plan,
  };
}

/** After playing `lan`, is the moved piece in danger? */
function inDangerAfter(board: Chess, lan: string): boolean {
  const next = new Chess(board.fen());
  try {
    const m = next.move(lan);
    const placed = next.get(m.to);
    if (!placed) return false;
    return inDanger(next, { ...placed, square: m.to } as Placed) !== null;
  } catch {
    return true;
  }
}

/** Engine evaluation (White's view) turned into words for `side`. */
export function evalInWords(cp: number | null, mate: number | null, side: Color): string {
  if (mate !== null) {
    const mine = side === 'w' ? mate > 0 : mate < 0;
    const n = Math.abs(mate);
    return mine ? `You have a forced mate in ${n}.` : `Your opponent has a forced mate in ${n}.`;
  }
  if (cp === null) return '';
  const v = (side === 'w' ? cp : -cp) / 100;
  const a = Math.abs(v);
  const who = v > 0 ? 'You are' : 'Your opponent is';
  if (a < 0.4) return 'The position is about equal.';
  if (a < 1.2) return `${who} slightly better.`;
  if (a < 2.5) return `${who} clearly better.`;
  return `${who} winning.`;
}

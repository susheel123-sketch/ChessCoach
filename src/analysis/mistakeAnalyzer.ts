import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { EngineEval, MistakeCategory, MistakeSeverity } from '../types/chess';
import { PIECE_NAMES, PIECE_VALUES, materialScoreFor, uciToMoveObj } from './chessHelpers';

export interface MistakeAssessment {
  severity: MistakeSeverity | null;
  category: MistakeCategory | null;
  reason: string | null;
}

/**
 * Classifies evaluation drop into inaccuracy / mistake / blunder.
 */
export function classifySeverity(
  cpLoss: number,
  winLoss: number,
  evalBefore: EngineEval,
  evalAfter: EngineEval,
  mover: Color
): MistakeSeverity | null {
  const moverSign = mover === 'w' ? 1 : -1;
  const hadMateForMover = evalBefore.mate !== null && evalBefore.mate * moverSign > 0;
  const hasMateForMover = evalAfter.mate !== null && evalAfter.mate * moverSign > 0;
  const hasMateAgainstMover = evalAfter.mate !== null && evalAfter.mate * moverSign < 0;
  const hadMateAgainstMover = evalBefore.mate !== null && evalBefore.mate * moverSign < 0;

  // Missed a forced mate completely
  if (hadMateForMover && !hasMateForMover) {
    if (winLoss >= 20) return 'blunder';
    if (winLoss >= 10) return 'mistake';
    return 'inaccuracy';
  }

  // Walked into a forced mate when position wasn't already mate against mover
  if (!hadMateAgainstMover && hasMateAgainstMover) {
    return winLoss >= 15 ? 'blunder' : 'mistake';
  }

  // Standard win% thresholds (aligned with Lichess accuracy model) + competitive CP fallback
  if (winLoss >= 20 || (cpLoss >= 320 && winLoss >= 12)) {
    return 'blunder';
  }
  if (winLoss >= 10 || (cpLoss >= 160 && winLoss >= 6)) {
    return 'mistake';
  }
  if (winLoss >= 5) {
    return 'inaccuracy';
  }
  return null;
}

function getOpponent(c: Color): Color {
  return c === 'w' ? 'b' : 'w';
}

function listAttackedEnemyPieces(
  chess: Chess,
  attackerSquare: Square,
  attackerColor: Color
): Array<{ square: Square; type: PieceSymbol }> {
  const enemy = getOpponent(attackerColor);
  const targets: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== enemy) continue;
      const attackers = chess.attackers(cell.square, attackerColor);
      if (attackers.includes(attackerSquare)) {
        targets.push({ square: cell.square, type: cell.type });
      }
    }
  }
  return targets;
}

function isForkMove(chessBefore: Chess, moveUci: string, moverColor: Color): {
  isFork: boolean;
  pieceName: string;
  targetNames: string[];
  targetSquare: Square | null;
} {
  const moveObj = uciToMoveObj(moveUci);
  if (!moveObj) return { isFork: false, pieceName: '', targetNames: [], targetSquare: null };
  try {
    const sim = new Chess(chessBefore.fen());
    const mv = sim.move(moveObj);
    const attacked = listAttackedEnemyPieces(sim, mv.to, moverColor);
    const moverValue = PIECE_VALUES[mv.piece];

    // Valuable or undefended targets (exclude trivial pawn-only attacks unless king/queen/rook involved)
    const seriousTargets = attacked.filter((t) => {
      if (t.type === 'k' || t.type === 'q' || t.type === 'r') return true;
      if (PIECE_VALUES[t.type] > moverValue) return true;
      const defended = sim.isAttacked(t.square, getOpponent(moverColor));
      return t.type !== 'p' && !defended;
    });

    if (seriousTargets.length >= 2) {
      const names = seriousTargets.slice(0, 2).map((t) => PIECE_NAMES[t.type]);
      return {
        isFork: true,
        pieceName: PIECE_NAMES[mv.piece],
        targetNames: names,
        targetSquare: mv.to,
      };
    }
  } catch {
    // ignore
  }
  return { isFork: false, pieceName: '', targetNames: [], targetSquare: null };
}

function isBackRankMateThreat(chessAfter: Chess, defenderColor: Color): boolean {
  const kings = chessAfter.findPiece({ type: 'k', color: defenderColor });
  if (kings.length === 0) return false;
  const kingSq = kings[0];
  const backRank = defenderColor === 'w' ? '1' : '8';
  if (kingSq[1] !== backRank) return false;
  const escapeRank = defenderColor === 'w' ? '2' : '7';
  const fileIdx = 'abcdefgh'.indexOf(kingSq[0]);
  let blockedFront = 0;
  let totalFront = 0;
  for (let df = -1; df <= 1; df++) {
    const f = fileIdx + df;
    if (f < 0 || f > 7) continue;
    totalFront += 1;
    const sq = `${'abcdefgh'[f]}${escapeRank}` as Square;
    const piece = chessAfter.get(sq);
    if (piece && piece.color === defenderColor && piece.type === 'p') {
      blockedFront += 1;
    }
  }
  return totalFront > 0 && blockedFront >= totalFront - 0;
}

function detectPinInPv(
  chessAfterMove: Chess,
  pinnerSquare: Square,
  pinnerColor: Color
): { isPin: boolean; pinnedType: PieceSymbol | null; behindType: PieceSymbol | null } {
  const pinner = chessAfterMove.get(pinnerSquare);
  if (!pinner || (pinner.type !== 'b' && pinner.type !== 'r' && pinner.type !== 'q')) {
    return { isPin: false, pinnedType: null, behindType: null };
  }
  const enemy = getOpponent(pinnerColor);
  const dirs: Array<[number, number]> = [];
  if (pinner.type === 'r' || pinner.type === 'q') {
    dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  }
  if (pinner.type === 'b' || pinner.type === 'q') {
    dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  }

  const startFile = 'abcdefgh'.indexOf(pinnerSquare[0]);
  const startRank = Number(pinnerSquare[1]);

  for (const [df, dr] of dirs) {
    let f = startFile + df;
    let r = startRank + dr;
    let firstEnemy: { type: PieceSymbol; square: Square } | null = null;
    while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
      const sq = `${'abcdefgh'[f]}${r}` as Square;
      const cell = chessAfterMove.get(sq);
      if (cell) {
        if (cell.color !== enemy) break;
        if (!firstEnemy) {
          firstEnemy = { type: cell.type, square: sq };
        } else {
          if (
            (cell.type === 'k' || cell.type === 'q' || PIECE_VALUES[cell.type] > PIECE_VALUES[firstEnemy.type]) &&
            firstEnemy.type !== 'k'
          ) {
            return { isPin: true, pinnedType: firstEnemy.type, behindType: cell.type };
          }
          break;
        }
      }
      f += df;
      r += dr;
    }
  }

  return { isPin: false, pinnedType: null, behindType: null };
}

function simulatePvMaterialSwing(
  startFen: string,
  pvUci: string[],
  beneficiary: Color,
  maxPlies = 4
): number {
  const sim = new Chess(startFen);
  const startDiff = materialScoreFor(sim, beneficiary) - materialScoreFor(sim, getOpponent(beneficiary));
  const limit = Math.min(pvUci.length, maxPlies);
  for (let i = 0; i < limit; i++) {
    const mvObj = uciToMoveObj(pvUci[i]);
    if (!mvObj) break;
    try {
      sim.move(mvObj);
    } catch {
      break;
    }
  }
  const endDiff = materialScoreFor(sim, beneficiary) - materialScoreFor(sim, getOpponent(beneficiary));
  return endDiff - startDiff;
}

export interface ExplainMistakeInput {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  playedSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  bestPvUci: string[];
  opponentReplyUci: string | null;
  opponentPvUci: string[];
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  mover: Color;
  severity: MistakeSeverity;
}

/**
 * Generates a tactical category and concise plain-English reason for a mistake.
 */
export function explainMistake(input: ExplainMistakeInput): {
  category: MistakeCategory;
  reason: string;
} {
  const {
    fenBefore,
    fenAfter,
    playedUci,
    bestMoveUci,
    bestMoveSan,
    bestPvUci,
    opponentReplyUci,
    opponentPvUci,
    evalBefore,
    evalAfter,
    mover,
  } = input;

  const moverSign = mover === 'w' ? 1 : -1;
  const enemy = getOpponent(mover);
  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenAfter);

  const playedObj = uciToMoveObj(playedUci);
  let playedMove: Move | null = null;
  if (playedObj) {
    try {
      playedMove = new Chess(fenBefore).move(playedObj);
    } catch {
      playedMove = null;
    }
  }

  const bestObj = uciToMoveObj(bestMoveUci);
  let bestMove: Move | null = null;
  if (bestObj) {
    try {
      bestMove = new Chess(fenBefore).move(bestObj);
    } catch {
      bestMove = null;
    }
  }

  const oppObj = opponentReplyUci ? uciToMoveObj(opponentReplyUci) : null;
  let oppReply: Move | null = null;
  if (oppObj) {
    try {
      oppReply = new Chess(fenAfter).move(oppObj);
    } catch {
      oppReply = null;
    }
  }

  // 1. Missed forced mate / Allowed forced mate
  const hadMateForMover = evalBefore.mate !== null && evalBefore.mate * moverSign > 0;
  const hasMateForMover = evalAfter.mate !== null && evalAfter.mate * moverSign > 0;
  if (hadMateForMover && !hasMateForMover) {
    return {
      category: 'missed_mate',
      reason: `You missed a forced checkmate starting with ${bestMoveSan}.`,
    };
  }

  const hadMateAgainst = evalBefore.mate !== null && evalBefore.mate * moverSign < 0;
  const hasMateAgainst = evalAfter.mate !== null && evalAfter.mate * moverSign < 0;
  if (!hadMateAgainst && hasMateAgainst) {
    if (isBackRankMateThreat(chessAfter, mover) && oppReply && (oppReply.piece === 'r' || oppReply.piece === 'q')) {
      return {
        category: 'king_safety',
        reason: `This left your king vulnerable to a back-rank checkmate (${oppReply.san}).`,
      };
    }
    return {
      category: 'king_safety',
      reason: `This allowed your opponent a forced checkmate${oppReply ? ` starting with ${oppReply.san}` : ''}.`,
    };
  }

  // 2. Check if user's move was a bad trade (captured something, opponent recaptures and comes out ahead)
  if (playedMove && playedMove.captured && oppReply && oppReply.captured && oppReply.to === playedMove.to) {
    const gained = PIECE_VALUES[playedMove.captured];
    const lost = PIECE_VALUES[playedMove.piece];
    const oppSwing = simulatePvMaterialSwing(fenAfter, opponentPvUci, enemy, 3);
    if (lost > gained || oppSwing >= 1) {
      const lostName = PIECE_NAMES[playedMove.piece];
      const gainedName = PIECE_NAMES[playedMove.captured];
      if (lost > gained) {
        return {
          category: 'bad_trade',
          reason: `Unfavorable trade on ${playedMove.to}: you gave up your ${lostName} for a ${gainedName}.`,
        };
      }
      return {
        category: 'bad_trade',
        reason: `This capture on ${playedMove.to} led to a bad trade that lost material.`,
      };
    }
  }

  // 3. Hanging piece: user moved a piece onto an attacked/undefended square OR left a piece hanging that opponent immediately captures
  if (oppReply && oppReply.captured) {
    const capturedName = PIECE_NAMES[oppReply.captured];
    const capturedVal = PIECE_VALUES[oppReply.captured];
    const oppSwing = simulatePvMaterialSwing(fenAfter, opponentPvUci, enemy, 3);

    // Did the user just move the piece that gets captured?
    if (playedMove && oppReply.to === playedMove.to && capturedVal >= 3) {
      const defenders = chessAfter.attackers(playedMove.to, mover);
      if (defenders.length === 0) {
        return {
          category: 'hanging_piece',
          reason: `This moved your ${capturedName} onto ${playedMove.to} where it was undefended.`,
        };
      }
      if (oppSwing >= 1) {
        return {
          category: 'bad_trade',
          reason: `Your ${capturedName} on ${playedMove.to} wasn't adequately defended (${oppReply.san}).`,
        };
      }
    }

    // Did the user leave ANOTHER piece undefended / hanging?
    if (oppReply.captured !== 'p' && oppSwing >= 2) {
      const defendersOfTarget = chessAfter.attackers(oppReply.to, mover);
      if (defendersOfTarget.length === 0) {
        return {
          category: 'hanging_piece',
          reason: `This left your ${capturedName} on ${oppReply.to} undefended.`,
        };
      }
      if (PIECE_VALUES[oppReply.captured] > PIECE_VALUES[oppReply.piece]) {
        return {
          category: 'bad_trade',
          reason: `This allowed ${oppReply.san}, winning your higher-value ${capturedName}.`,
        };
      }
      return {
        category: 'hanging_piece',
        reason: `Your ${capturedName} on ${oppReply.to} could be captured by ${oppReply.san}.`,
      };
    }
  }

  // 4. Missed fork or walked into a fork
  if (bestMove) {
    const bestFork = isForkMove(chessBefore, bestMoveUci, mover);
    if (bestFork.isFork) {
      return {
        category: 'missed_tactic',
        reason: `You missed a ${bestFork.pieceName} fork on ${bestFork.targetSquare} attacking their ${bestFork.targetNames.join(' and ')}.`,
      };
    }
  }
  if (opponentReplyUci) {
    const oppFork = isForkMove(chessAfter, opponentReplyUci, enemy);
    if (oppFork.isFork) {
      return {
        category: 'missed_tactic',
        reason: `This walked into a ${oppFork.pieceName} fork (${oppReply?.san ?? opponentReplyUci}) targeting your ${oppFork.targetNames.join(' and ')}.`,
      };
    }
  }

  // 5. Missed pin or walked into a pin
  if (bestMove) {
    try {
      const afterBest = new Chess(fenBefore);
      afterBest.move(bestMove);
      const pinInfo = detectPinInPv(afterBest, bestMove.to, mover);
      if (pinInfo.isPin && pinInfo.pinnedType && pinInfo.behindType) {
        return {
          category: 'missed_tactic',
          reason: `You missed ${bestMoveSan}, pinning their ${PIECE_NAMES[pinInfo.pinnedType]} to the ${PIECE_NAMES[pinInfo.behindType]}.`,
        };
      }
    } catch {
      // ignore
    }
  }
  if (oppReply) {
    try {
      const afterOpp = new Chess(fenAfter);
      afterOpp.move(oppReply);
      const pinInfo = detectPinInPv(afterOpp, oppReply.to, enemy);
      if (pinInfo.isPin && pinInfo.pinnedType && pinInfo.behindType) {
        return {
          category: 'missed_tactic',
          reason: `This allowed ${oppReply.san}, pinning your ${PIECE_NAMES[pinInfo.pinnedType]} to your ${PIECE_NAMES[pinInfo.behindType]}.`,
        };
      }
    } catch {
      // ignore
    }
  }

  // 6. Missed winning capture or tactic via bestPv material swing
  const bestSwing = simulatePvMaterialSwing(fenBefore, bestPvUci, mover, 4);
  if (bestMove && bestMove.captured && bestSwing >= 2) {
    const capName = PIECE_NAMES[bestMove.captured];
    return {
      category: 'missed_tactic',
      reason: `You missed winning material with ${bestMoveSan} (capturing the ${capName} on ${bestMove.to}).`,
    };
  }
  if (bestSwing >= 2) {
    return {
      category: 'missed_tactic',
      reason: `You missed a tactical sequence starting with ${bestMoveSan} that wins material.`,
    };
  }

  // 7. Opponent wins material over next 2-4 plies via tactics
  const oppTacticSwing = simulatePvMaterialSwing(fenAfter, opponentPvUci, enemy, 4);
  if (oppTacticSwing >= 2) {
    return {
      category: 'missed_tactic',
      reason: `This allowed a tactical counter starting with ${oppReply?.san ?? 'your opponent’s reply'} that wins material.`,
    };
  }

  // 8. King safety check (exposed king / check allowed)
  if (oppReply && oppReply.san.includes('+')) {
    return {
      category: 'king_safety',
      reason: `This left your king exposed to ${oppReply.san}; ${bestMoveSan} kept things safer.`,
    };
  }

  // 9. Positional / development / missed better move
  if (bestMove) {
    if (bestMove.isKingsideCastle() || bestMove.isQueensideCastle()) {
      return {
        category: 'king_safety',
        reason: `Castling (${bestMoveSan}) was better here to get your king to safety.`,
      };
    }
    return {
      category: 'positional',
      reason: `${bestMoveSan} was much stronger here to improve piece activity and control.`,
    };
  }

  return {
    category: 'positional',
    reason: `This gave away advantage; ${bestMoveSan} was the best continuation.`,
  };
}

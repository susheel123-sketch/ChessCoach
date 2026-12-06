import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { AnalyzedGame, EngineEval, MistakeCategory, MistakeSeverity } from '../types/chess';
import { PIECE_NAMES, PIECE_VALUES, materialScoreFor, uciToMoveObj } from './chessHelpers';
import { labelMoves } from './moveQuality';

/**
 * Bump this whenever the explanation rules change. Saved analyses with an older
 * version get their explanations regenerated on load (no engine needed).
 */
export const EXPLANATION_VERSION = 4;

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

/*
 * How the explanations stay honest
 * --------------------------------
 * Every tactical claim (fork, pin, hanging piece, winning material) is only made
 * when Stockfish's own line confirms it: we replay the engine's moves and check
 * that material really changes hands. If nothing is confirmed, the reason falls
 * back to plain facts (the evaluation before and after) instead of a guess.
 */

/** Minimum confirmed material gain (in pawns) before we call something a tactic. */
const MIN_TACTIC_GAIN = 2;

/** Words for "you" vs "your opponent", so opponent mistakes are described from the right side. */
interface Voice {
  Subj: string; // "You" / "Your opponent"
  poss: string; // "your" / "their"
  enemyPoss: string; // "their" / "your"
  enemy: string; // "your opponent" / "you"
}
const USER_VOICE: Voice = { Subj: 'You', poss: 'your', enemyPoss: 'their', enemy: 'your opponent' };
const OPPONENT_VOICE: Voice = { Subj: 'Your opponent', poss: 'their', enemyPoss: 'your', enemy: 'you' };

function safeMove(fen: string, uci: string | null | undefined): Move | null {
  if (!uci) return null;
  const obj = uciToMoveObj(uci);
  if (!obj) return null;
  try {
    return new Chess(fen).move(obj);
  } catch {
    return null;
  }
}

function materialDiff(chess: Chess, color: Color): number {
  return materialScoreFor(chess, color) - materialScoreFor(chess, getOpponent(color));
}

/**
 * Net material `beneficiary` gains by playing `line` from `startFen`.
 * If we stop early (maxPlies), we stop right after the OTHER side's move, so we
 * never count a capture before the recapture has had a chance to happen.
 */
export function confirmedGain(startFen: string, line: string[], beneficiary: Color, maxPlies: number): number {
  let sim: Chess;
  try {
    sim = new Chess(startFen);
  } catch {
    return 0;
  }
  const start = materialDiff(sim, beneficiary);
  let lastSafe = start;
  let played = 0;
  for (const uci of line.slice(0, maxPlies)) {
    const obj = uciToMoveObj(uci);
    if (!obj) break;
    let mv: Move;
    try {
      mv = sim.move(obj);
    } catch {
      break;
    }
    played++;
    if (mv.color !== beneficiary || sim.isCheckmate()) lastSafe = materialDiff(sim, beneficiary);
  }
  const lineEnded = played === line.length || played < Math.min(line.length, maxPlies);
  const end = lineEnded ? materialDiff(sim, beneficiary) : lastSafe;
  return end - start;
}

function describeGain(gain: number): string {
  if (gain >= 8) return 'the queen (or as much material)';
  if (gain >= 4.5) return 'a rook’s worth of material';
  if (gain >= 3) return 'a piece';
  if (gain >= 2) return 'the exchange (about 2 pawns)';
  return 'material';
}

/** Is the piece on `sq` (owned by `owner`) safe from being won by capture? */
export function isSafeFromCapture(chess: Chess, sq: Square, owner: Color): boolean {
  const piece = chess.get(sq);
  if (!piece) return true;
  const enemy = getOpponent(owner);
  const attackers = chess.attackers(sq, enemy);
  if (attackers.length === 0) return true;
  const defended = chess.attackers(sq, owner).length > 0;
  if (!defended) return false;
  // Defended: only unsafe if a cheaper enemy piece (not the king) can take it.
  return !attackers.some((a) => {
    const p = chess.get(a);
    return p && p.type !== 'k' && PIECE_VALUES[p.type] < PIECE_VALUES[piece.type];
  });
}

/**
 * A real fork: after the move, the piece attacks two or more targets that can
 * each be won (the king, a more valuable piece, or an undefended non-pawn),
 * and the forking piece itself can't simply be taken.
 */
function findFork(
  fenBefore: string,
  moveUci: string,
  attackerColor: Color
): { pieceName: string; targetNames: string[]; square: Square } | null {
  const obj = uciToMoveObj(moveUci);
  if (!obj) return null;
  let sim: Chess;
  let mv: Move;
  try {
    sim = new Chess(fenBefore);
    mv = sim.move(obj);
  } catch {
    return null;
  }
  const enemy = getOpponent(attackerColor);
  if (!isSafeFromCapture(sim, mv.to, attackerColor)) return null;

  const forkerValue = PIECE_VALUES[mv.piece];
  const targets: PieceSymbol[] = [];
  for (const row of sim.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== enemy) continue;
      if (!sim.attackers(cell.square, attackerColor).includes(mv.to)) continue;
      const winnable =
        cell.type === 'k' ||
        PIECE_VALUES[cell.type] > forkerValue ||
        (cell.type !== 'p' && sim.attackers(cell.square, enemy).length === 0);
      if (winnable) targets.push(cell.type);
    }
  }
  if (targets.length < 2) return null;
  targets.sort((a, b) => PIECE_VALUES[b] - PIECE_VALUES[a]);
  return {
    pieceName: PIECE_NAMES[mv.piece],
    targetNames: targets.slice(0, 2).map((t) => PIECE_NAMES[t]),
    square: mv.to,
  };
}

/** After a slider moves to `pinnerSquare`, does it pin an enemy piece to a more valuable one behind it? */
function findPin(
  chessAfterMove: Chess,
  pinnerSquare: Square,
  pinnerColor: Color
): { pinnedType: PieceSymbol; behindType: PieceSymbol } | null {
  const pinner = chessAfterMove.get(pinnerSquare);
  if (!pinner || (pinner.type !== 'b' && pinner.type !== 'r' && pinner.type !== 'q')) return null;
  const enemy = getOpponent(pinnerColor);
  const dirs: Array<[number, number]> = [];
  if (pinner.type !== 'b') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  if (pinner.type !== 'r') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);

  const startFile = 'abcdefgh'.indexOf(pinnerSquare[0]);
  const startRank = Number(pinnerSquare[1]);
  for (const [df, dr] of dirs) {
    let f = startFile + df;
    let r = startRank + dr;
    let first: PieceSymbol | null = null;
    while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
      const cell = chessAfterMove.get(`${'abcdefgh'[f]}${r}` as Square);
      if (cell) {
        if (cell.color !== enemy) break;
        if (!first) {
          if (cell.type === 'k') break;
          first = cell.type;
        } else {
          if (cell.type === 'k' || PIECE_VALUES[cell.type] > PIECE_VALUES[first]) {
            return { pinnedType: first, behindType: cell.type };
          }
          break;
        }
      }
      f += df;
      r += dr;
    }
  }
  return null;
}

/** Does the engine's mating line end with a rook/queen mate on the defender's back rank? */
function isBackRankMate(fenAfter: string, matingLine: string[], defender: Color): boolean {
  let sim: Chess;
  try {
    sim = new Chess(fenAfter);
  } catch {
    return false;
  }
  let last: Move | null = null;
  for (const uci of matingLine.slice(0, 12)) {
    const obj = uciToMoveObj(uci);
    if (!obj) return false;
    try {
      last = sim.move(obj);
    } catch {
      return false;
    }
    if (sim.isCheckmate()) break;
  }
  if (!last || !sim.isCheckmate()) return false;
  const king = sim.findPiece({ type: 'k', color: defender })[0];
  const backRank = defender === 'w' ? '1' : '8';
  return Boolean(king && king[1] === backRank && last.to[1] === backRank && (last.piece === 'r' || last.piece === 'q'));
}

/**
 * After the opponent captures on `targetSq`, can the mover take back safely?
 * Returns the problem if EVERY recapture exposes another of the mover's pieces
 * (e.g. exd5 opens the e-file so a rook wins the bishop on e7).
 */
interface RecaptureProblem {
  defender: string;
  exposedName: string;
  exposedSq: Square;
  attacker: string;
}

function recaptureProblem(fenAfterCapture: string, targetSq: Square, mover: Color): RecaptureProblem | null {
  let chess: Chess;
  try {
    chess = new Chess(fenAfterCapture);
  } catch {
    return null;
  }
  if (chess.turn() !== mover) return null;
  const enemy = getOpponent(mover);
  const recaptures = chess.moves({ verbose: true }).filter((m) => m.to === targetSq && m.captured);
  if (recaptures.length === 0) return null;

  let firstProblem: RecaptureProblem | null = null;
  for (const rc of recaptures) {
    const sim = new Chess(fenAfterCapture);
    sim.move(rc);
    let problem: RecaptureProblem | null = null;
    for (const row of sim.board()) {
      for (const cell of row) {
        if (!cell || cell.color !== mover || cell.type === 'k' || cell.square === targetSq) continue;
        const newlyAttacked = chess.attackers(cell.square, enemy).length === 0 && sim.attackers(cell.square, enemy).length > 0;
        if (!newlyAttacked || isSafeFromCapture(sim, cell.square, mover)) continue;
        const attackerSq = sim.attackers(cell.square, enemy)[0];
        const attackerPiece = sim.get(attackerSq);
        problem = {
          defender: rc.san,
          exposedName: PIECE_NAMES[cell.type],
          exposedSq: cell.square,
          attacker: attackerPiece ? `${PIECE_NAMES[attackerPiece.type]} on ${attackerSq}` : attackerSq,
        };
        break;
      }
      if (problem) break;
    }
    if (!problem) return null; // at least one recapture is safe
    firstProblem ??= problem;
  }
  return firstProblem;
}

/** "+1.3" / "−0.4" / "mate" from the mover's point of view. */
function evalFor(ev: EngineEval, mover: Color): string {
  const sign = mover === 'w' ? 1 : -1;
  if (ev.mate !== null) return ev.mate * sign > 0 ? 'a forced mate' : 'getting mated';
  const v = ((ev.cp ?? 0) * sign) / 100;
  const txt = Math.abs(v).toFixed(1);
  return v > 0.05 ? `+${txt}` : v < -0.05 ? `−${txt}` : '0.0';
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
  /** False when explaining the opponent's mistake (changes "you"/"your" wording). Default true. */
  isUserMove?: boolean;
}

/**
 * Generates a tactical category and a short, plain-English reason for a mistake.
 * Tactics are only named when the engine's line confirms they win material.
 */
export function explainMistake(input: ExplainMistakeInput): {
  category: MistakeCategory;
  reason: string;
} {
  const {
    fenBefore,
    fenAfter,
    playedUci,
    playedSan,
    bestMoveUci,
    bestMoveSan,
    bestPvUci,
    opponentPvUci,
    evalBefore,
    evalAfter,
    mover,
  } = input;
  const v = input.isUserMove === false ? OPPONENT_VOICE : USER_VOICE;
  const enemy = getOpponent(mover);
  const moverSign = mover === 'w' ? 1 : -1;

  const playedMove = safeMove(fenBefore, playedUci);
  const bestMove = safeMove(fenBefore, bestMoveUci);
  // The opponent's best reply is the first move of the engine line after the mistake.
  const oppReplyUci = input.opponentReplyUci || opponentPvUci[0] || null;
  const oppReply = safeMove(fenAfter, oppReplyUci);
  const punishLine = oppReplyUci && opponentPvUci[0] !== oppReplyUci ? [oppReplyUci, ...opponentPvUci] : opponentPvUci;

  // Material the mover loses: their move + the opponent's best line (ends after the mover's reply).
  const lossAfterMove = confirmedGain(fenBefore, [playedUci, ...punishLine], enemy, 9);
  // Material the mover could have won with the best line.
  const missedGain = confirmedGain(fenBefore, bestPvUci, mover, 8);

  // 1. Missed a forced mate
  const hadMateForMover = evalBefore.mate !== null && evalBefore.mate * moverSign > 0;
  const hasMateForMover = evalAfter.mate !== null && evalAfter.mate * moverSign > 0;
  if (hadMateForMover && !hasMateForMover) {
    const n = Math.abs(evalBefore.mate ?? 0);
    return {
      category: 'missed_mate',
      reason: `${v.Subj} missed a forced checkmate${n > 0 ? ` in ${n}` : ''}, starting with ${bestMoveSan}.`,
    };
  }

  // 2. Allowed a forced mate
  const hadMateAgainst = evalBefore.mate !== null && evalBefore.mate * moverSign < 0;
  const hasMateAgainst = evalAfter.mate !== null && evalAfter.mate * moverSign < 0;
  if (!hadMateAgainst && hasMateAgainst) {
    const n = Math.abs(evalAfter.mate ?? 0);
    const start = oppReply ? `, starting with ${oppReply.san}` : '';
    if (isBackRankMate(fenAfter, punishLine, mover)) {
      return {
        category: 'king_safety',
        reason: `This allows a back-rank checkmate${n > 0 ? ` in ${n}` : ''}${start}: ${v.poss} king is trapped behind its own pawns.`,
      };
    }
    return {
      category: 'king_safety',
      reason: `This allows ${v.enemy} a forced checkmate${n > 0 ? ` in ${n}` : ''}${start}.`,
    };
  }

  // 3. A capture that loses material once the opponent recaptures
  if (playedMove?.captured && oppReply?.captured && oppReply.to === playedMove.to && lossAfterMove >= MIN_TACTIC_GAIN) {
    const lostName = PIECE_NAMES[playedMove.piece];
    const gainedName = PIECE_NAMES[playedMove.captured];
    if (PIECE_VALUES[playedMove.piece] > PIECE_VALUES[playedMove.captured]) {
      return {
        category: 'bad_trade',
        reason: `Bad trade on ${playedMove.to}: ${v.poss} ${lostName} is recaptured (${oppReply.san}), so it was given up for just a ${gainedName}.`,
      };
    }
    return {
      category: 'bad_trade',
      reason: `This capture on ${playedMove.to} loses material after ${oppReply.san} and the follow-up.`,
    };
  }

  // 4. The piece that just moved can be won
  if (playedMove && oppReply?.captured && oppReply.to === playedMove.to && PIECE_VALUES[oppReply.captured] >= 3 && lossAfterMove >= MIN_TACTIC_GAIN) {
    const name = PIECE_NAMES[oppReply.captured];
    const defended = new Chess(fenAfter).attackers(playedMove.to, mover).length > 0;
    const afterCapture = new Chess(fenAfter);
    afterCapture.move(oppReply);
    const problem = defended ? recaptureProblem(afterCapture.fen(), playedMove.to, mover) : null;
    if (problem) {
      return {
        category: 'hanging_piece',
        reason: `${playedSan} loses ${v.poss} ${name}: after ${oppReply.san}, ${problem.defender} isn't safe because it exposes ${v.poss} ${problem.exposedName} on ${problem.exposedSq} to the ${problem.attacker}.`,
      };
    }
    return {
      category: defended ? 'bad_trade' : 'hanging_piece',
      reason: defended
        ? `${playedSan} puts ${v.poss} ${name} on ${playedMove.to}, where it isn't defended well enough: ${oppReply.san} wins it.`
        : `${playedSan} moves ${v.poss} ${name} to ${playedMove.to}, where it is undefended and simply lost to ${oppReply.san}.`,
    };
  }

  // 5. Another piece is left to be captured
  if (oppReply?.captured && oppReply.captured !== 'p' && lossAfterMove >= MIN_TACTIC_GAIN) {
    const name = PIECE_NAMES[oppReply.captured];
    const sq = oppReply.to;
    const before = new Chess(fenBefore);
    const wasAlreadyAttacked =
      before.get(sq)?.type === oppReply.captured && before.attackers(sq, enemy).length > 0;
    const defended = new Chess(fenAfter).attackers(sq, mover).length > 0;
    if (wasAlreadyAttacked) {
      return {
        category: 'hanging_piece',
        reason: `${v.poss[0].toUpperCase()}${v.poss.slice(1)} ${name} on ${sq} was under attack and this move didn't save it: ${oppReply.san} wins it.`,
      };
    }
    if (!defended) {
      return {
        category: 'hanging_piece',
        reason: `This leaves ${v.poss} ${name} on ${sq} undefended: ${oppReply.san} wins it.`,
      };
    }
    return {
      category: 'bad_trade',
      reason: `This allows ${oppReply.san}, winning ${v.poss} ${name} for less material.`,
    };
  }

  // 6. Missed a fork (confirmed by the best line winning material)
  if (bestMove && missedGain >= MIN_TACTIC_GAIN) {
    const fork = findFork(fenBefore, bestMoveUci, mover);
    if (fork) {
      return {
        category: 'missed_tactic',
        reason: `${v.Subj} missed a ${fork.pieceName} fork: ${bestMoveSan} attacks ${v.enemyPoss} ${fork.targetNames.join(' and ')} at once and wins ${describeGain(missedGain)}.`,
      };
    }
  }

  // 7. Walked into a fork (confirmed by the opponent's line winning material)
  if (oppReplyUci && lossAfterMove >= MIN_TACTIC_GAIN) {
    const fork = findFork(fenAfter, oppReplyUci, enemy);
    if (fork) {
      return {
        category: 'missed_tactic',
        reason: `This allows a ${fork.pieceName} fork: ${oppReply?.san ?? oppReplyUci} attacks ${v.poss} ${fork.targetNames.join(' and ')} at once and wins ${describeGain(lossAfterMove)}.`,
      };
    }
  }

  // 8. Missed a pin / allowed a pin (both confirmed by material)
  if (bestMove && missedGain >= MIN_TACTIC_GAIN) {
    const after = new Chess(fenBefore);
    after.move(bestMove);
    const pin = findPin(after, bestMove.to, mover);
    if (pin) {
      return {
        category: 'missed_tactic',
        reason: `${v.Subj} missed ${bestMoveSan}, pinning ${v.enemyPoss} ${PIECE_NAMES[pin.pinnedType]} to the ${PIECE_NAMES[pin.behindType]} and winning ${describeGain(missedGain)}.`,
      };
    }
  }
  if (oppReply && lossAfterMove >= MIN_TACTIC_GAIN) {
    const after = new Chess(fenAfter);
    after.move(oppReply);
    const pin = findPin(after, oppReply.to, enemy);
    if (pin) {
      return {
        category: 'missed_tactic',
        reason: `This allows ${oppReply.san}, pinning ${v.poss} ${PIECE_NAMES[pin.pinnedType]} to ${v.poss} ${PIECE_NAMES[pin.behindType]} and winning ${describeGain(lossAfterMove)}.`,
      };
    }
  }

  // 9. Missed winning material (no named pattern, but the engine line wins it)
  if (bestMove && missedGain >= MIN_TACTIC_GAIN) {
    return {
      category: 'missed_tactic',
      reason: bestMove.captured
        ? `${v.Subj} missed ${bestMoveSan}: taking the ${PIECE_NAMES[bestMove.captured]} on ${bestMove.to} wins ${describeGain(missedGain)}.`
        : `${v.Subj} missed ${bestMoveSan}, which starts a sequence that wins ${describeGain(missedGain)}.`,
    };
  }

  // 10. Allowed the opponent to win material (no named pattern)
  if (lossAfterMove >= MIN_TACTIC_GAIN) {
    return {
      category: 'missed_tactic',
      reason: `This allows ${oppReply?.san ?? 'a strong reply'}, and ${v.enemy} wins ${describeGain(lossAfterMove)} by force.`,
    };
  }

  // 11. No material changes hands: say what we actually know, with the numbers.
  const evalNote = `The evaluation went from ${evalFor(evalBefore, mover)} to ${evalFor(evalAfter, mover)} for ${v.Subj === 'You' ? 'you' : 'them'}.`;
  if (bestMove && (bestMove.isKingsideCastle() || bestMove.isQueensideCastle())) {
    return {
      category: 'king_safety',
      reason: `Castling (${bestMoveSan}) was best here, getting ${v.poss} king to safety. ${evalNote}`,
    };
  }
  if (oppReply && oppReply.san.includes('+')) {
    return {
      category: 'king_safety',
      reason: `This gives ${v.enemy} an annoying check with ${oppReply.san}; ${bestMoveSan} was safer. ${evalNote}`,
    };
  }
  return {
    category: 'positional',
    reason: `No immediate tactic here, but ${bestMoveSan} kept a better position. ${evalNote}`,
  };
}

/** Re-run the explanation rules on a saved analysis (fast: uses the stored engine lines). */
export function refreshExplanations(analysis: AnalyzedGame): AnalyzedGame {
  return {
    ...analysis,
    explainVersion: EXPLANATION_VERSION,
    moves: labelMoves(analysis.moves.map((m) => {
      if (!m.severity) return m;
      try {
        const { category, reason } = explainMistake({
          fenBefore: m.fenBefore,
          fenAfter: m.fenAfter,
          playedUci: m.uci,
          playedSan: m.san,
          bestMoveUci: m.bestMoveUci,
          bestMoveSan: m.bestMoveSan,
          bestPvUci: m.bestPvUci,
          opponentReplyUci: m.opponentReplyUci,
          opponentPvUci: m.opponentPvUci,
          evalBefore: m.evalBefore,
          evalAfter: m.evalAfter,
          mover: m.color,
          severity: m.severity,
          isUserMove: m.isUserMove,
        });
        return { ...m, category, reason };
      } catch {
        return m;
      }
    })),
  };
}

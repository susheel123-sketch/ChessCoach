import { Chess } from 'chess.js';
import type { EngineEval } from '../types/chess';

export interface PvMove {
  /** e.g. "1." or "37..." — only on White moves and on the first move of the line. */
  number: string | null;
  /** SAN with figurine piece symbols, e.g. "♘f3". */
  san: string;
  uci: string;
}

const FIGURINES: Record<string, string> = {
  K: '♔',
  Q: '♕',
  R: '♖',
  B: '♗',
  N: '♘',
};

/** Replace piece letters in SAN with chess figurines ("Nf3" -> "♘f3", "e8=Q" -> "e8=♕"). */
export function toFigurine(san: string): string {
  return san.replace(/^[KQRBN]|=[QRBN]/g, (m) =>
    m.startsWith('=') ? `=${FIGURINES[m[1]]}` : FIGURINES[m]
  );
}

/**
 * Turn an engine line (UCI moves) into numbered, figurine SAN moves.
 * Stops early at the first illegal move, or after `maxPlies` moves.
 */
export function pvToMoves(fen: string, pvUci: string[], maxPlies = 20): PvMove[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }
  const out: PvMove[] = [];
  for (const uci of pvUci.slice(0, maxPlies)) {
    const turn = chess.turn();
    const moveNo = chess.moveNumber();
    try {
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      const number = turn === 'w' ? `${moveNo}.` : out.length === 0 ? `${moveNo}...` : null;
      out.push({ number, san: toFigurine(move.san), uci });
    } catch {
      break;
    }
  }
  return out;
}

/** Lichess-style score: "+0.28", "-1.50", "0.00", "#3", "#-3". */
export function formatLineEval(ev: EngineEval): string {
  if (ev.mate !== null) return `#${ev.mate}`;
  const pawns = (ev.cp ?? 0) / 100;
  if (Math.abs(pawns) < 0.005) return '0.00';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

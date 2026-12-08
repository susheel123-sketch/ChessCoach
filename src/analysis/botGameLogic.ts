import { Chess, validateFen, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { GameRecord } from '../types/chess';
import { START_FEN } from './variationLogic';

export interface BotMoveEntry {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenAfter: string;
}

export interface BotGameResult {
  status: 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'resigned';
  winner: Color | null;
  reason: string;
}

export type FenValidationResult =
  | { ok: true; fen: string; turn: Color; result: BotGameResult }
  | { ok: false; error: string };

export function evaluateTerminalStatus(chess: Chess): BotGameResult {
  if (chess.isCheckmate()) {
    const winner: Color = chess.turn() === 'w' ? 'b' : 'w';
    return {
      status: 'checkmate',
      winner,
      reason: `${winner === 'w' ? 'White' : 'Black'} wins by checkmate`,
    };
  }
  if (chess.isStalemate()) {
    return { status: 'stalemate', winner: null, reason: 'Draw by stalemate' };
  }
  if (chess.isInsufficientMaterial()) {
    return { status: 'draw', winner: null, reason: 'Draw by insufficient material' };
  }
  if (chess.isThreefoldRepetition()) {
    return { status: 'draw', winner: null, reason: 'Draw by threefold repetition' };
  }
  if (chess.isDrawByFiftyMoves()) {
    return { status: 'draw', winner: null, reason: 'Draw by 50-move rule' };
  }
  if (chess.isDraw()) {
    return { status: 'draw', winner: null, reason: 'Game drawn' };
  }
  return { status: 'playing', winner: null, reason: '' };
}

export function validateCustomFen(rawInput: string): FenValidationResult {
  const trimmed = rawInput.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { ok: false, error: 'Please enter a FEN string.' };
  }

  const parts = trimmed.split(' ');
  const normalized = parts.length === 4 ? `${trimmed} 0 1` : trimmed;

  const check = validateFen(normalized);
  if (!check.ok) {
    return { ok: false, error: check.error || 'Invalid FEN position.' };
  }

  try {
    const chess = new Chess(normalized);
    return {
      ok: true,
      fen: chess.fen(),
      turn: chess.turn(),
      result: evaluateTerminalStatus(chess),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid FEN position.',
    };
  }
}

function getInitialMoveNumber(fen: string): number {
  const parts = fen.split(' ');
  const num = Number(parts[5]);
  return Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
}

export function replayBotGame(startFen: string, moves: BotMoveEntry[]): Chess {
  const chess = new Chess(startFen);
  for (const mv of moves) {
    chess.move({
      from: mv.from as Square,
      to: mv.to as Square,
      promotion: mv.uci.length >= 5 ? (mv.uci[4] as PieceSymbol) : undefined,
    });
  }
  return chess;
}

export function applyBotMove(
  startFen: string,
  moves: BotMoveEntry[],
  moveInput: { from: Square; to: Square; promotion?: PieceSymbol }
):
  | {
      ok: true;
      moves: BotMoveEntry[];
      currentFen: string;
      result: BotGameResult;
      lastEntry: BotMoveEntry;
    }
  | { ok: false } {
  let chess: Chess;
  try {
    chess = replayBotGame(startFen, moves);
  } catch {
    return { ok: false };
  }

  const startTurn: Color = startFen.split(' ')[1] === 'b' ? 'b' : 'w';
  const startFullMove = getInitialMoveNumber(startFen);

  let mv;
  try {
    mv = chess.move(moveInput);
  } catch {
    return { ok: false };
  }

  const ply = moves.length + 1;
  const fullMoveOffset =
    startTurn === 'w' ? Math.floor((ply - 1) / 2) : Math.floor(ply / 2);

  const entry: BotMoveEntry = {
    ply,
    moveNumber: startFullMove + fullMoveOffset,
    color: mv.color,
    san: mv.san,
    uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
    from: mv.from,
    to: mv.to,
    fenAfter: chess.fen(),
  };

  return {
    ok: true,
    moves: [...moves, entry],
    currentFen: entry.fenAfter,
    result: evaluateTerminalStatus(chess),
    lastEntry: entry,
  };
}

export function undoToUserTurn(
  moves: BotMoveEntry[],
  userColor: Color
): BotMoveEntry[] {
  if (moves.length === 0) return moves;
  const last = moves[moves.length - 1];
  if (last.color !== userColor) {
    return moves.length >= 2 ? moves.slice(0, -2) : moves.slice(0, -1);
  }
  return moves.slice(0, -1);
}

export type EditorPiece = { type: PieceSymbol; color: Color };
export type EditorGrid = Partial<Record<Square, EditorPiece>>;

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

export function parseFenToEditorGrid(fen: string): { grid: EditorGrid; turn: Color } {
  const chess = new Chess(fen);
  const grid: EditorGrid = {};
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell) {
        grid[cell.square] = { type: cell.type, color: cell.color };
      }
    }
  }
  return { grid, turn: chess.turn() };
}

export function buildFenFromEditor(grid: EditorGrid, turn: Color): FenValidationResult {
  let whiteKings = 0;
  let blackKings = 0;

  const placementRows: string[] = [];
  for (const rank of RANKS) {
    let rowStr = '';
    let emptyRun = 0;
    for (const file of FILES) {
      const sq = `${file}${rank}` as Square;
      const p = grid[sq];
      if (!p) {
        emptyRun += 1;
      } else {
        if (p.type === 'p' && (rank === '1' || rank === '8')) {
          return { ok: false, error: 'Pawns cannot be placed on rank 1 or rank 8.' };
        }
        if (p.type === 'k') {
          if (p.color === 'w') whiteKings += 1;
          else blackKings += 1;
        }
        if (emptyRun > 0) {
          rowStr += String(emptyRun);
          emptyRun = 0;
        }
        rowStr += p.color === 'w' ? p.type.toUpperCase() : p.type.toLowerCase();
      }
    }
    if (emptyRun > 0) rowStr += String(emptyRun);
    placementRows.push(rowStr);
  }

  if (whiteKings !== 1 || blackKings !== 1) {
    return {
      ok: false,
      error: 'The board must contain exactly one White king and one Black king.',
    };
  }

  // Auto-detect sensible castling rights if kings/rooks sit on home squares
  let castling = '';
  const wk = grid['e1'];
  if (wk?.type === 'k' && wk.color === 'w') {
    if (grid['h1']?.type === 'r' && grid['h1'].color === 'w') castling += 'K';
    if (grid['a1']?.type === 'r' && grid['a1'].color === 'w') castling += 'Q';
  }
  const bk = grid['e8'];
  if (bk?.type === 'k' && bk.color === 'b') {
    if (grid['h8']?.type === 'r' && grid['h8'].color === 'b') castling += 'k';
    if (grid['a8']?.type === 'r' && grid['a8'].color === 'b') castling += 'q';
  }
  if (!castling) castling = '-';

  const candidate = `${placementRows.join('/')} ${turn} ${castling} - 0 1`;
  return validateCustomFen(candidate);
}

export function buildGameRecordFromBotGame(
  startFen: string,
  moves: BotMoveEntry[],
  userColor: Color,
  botLabel: string,
  result: BotGameResult
): GameRecord {
  const chess = replayBotGame(startFen, moves);
  if (startFen !== START_FEN) {
    chess.setHeader('SetUp', '1');
    chess.setHeader('FEN', startFen);
  }

  let pgnResult = '*';
  let userResult: 'win' | 'loss' | 'draw' = 'draw';
  if (result.status === 'checkmate' && result.winner) {
    pgnResult = result.winner === 'w' ? '1-0' : '0-1';
    userResult = result.winner === userColor ? 'win' : 'loss';
  } else if (result.status === 'resigned' && result.winner) {
    pgnResult = result.winner === 'w' ? '1-0' : '0-1';
    userResult = result.winner === userColor ? 'win' : 'loss';
  } else if (result.status === 'draw' || result.status === 'stalemate') {
    pgnResult = '1/2-1/2';
    userResult = 'draw';
  }

  chess.setHeader('White', userColor === 'w' ? 'You' : `Bot (${botLabel})`);
  chess.setHeader('Black', userColor === 'b' ? 'You' : `Bot (${botLabel})`);
  chess.setHeader('Result', pgnResult);

  const now = Date.now();
  return {
    id: `bot:${now}`,
    platform: 'lichess',
    url: '#',
    endTime: now,
    dateISO: new Date(now).toISOString().slice(0, 10),
    timeControl: 'rapid',
    timeControlRaw: 'Bot Practice',
    userColor,
    white: { username: userColor === 'w' ? 'You' : `Bot (${botLabel})` },
    black: { username: userColor === 'b' ? 'You' : `Bot (${botLabel})` },
    result: userResult,
    resultReason: result.reason || 'Practice game vs Bot',
    openingName: startFen === START_FEN ? 'Bot Practice Game' : 'Custom Position vs Bot',
    eco: '—',
    pgn: chess.pgn(),
    moveCount: Math.ceil(moves.length / 2),
  };
}

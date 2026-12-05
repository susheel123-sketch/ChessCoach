import { Chess } from 'chess.js';
import type { FetchFilter, GameRecord, PlayerColor, TimeControl } from '../types/chess';

const CHESSCOM_DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

export function parsePgnHeader(pgn: string, key: string): string {
  const re = new RegExp(`\\[${key}\\s+"([^"]*)"\\]`);
  const m = re.exec(pgn);
  return m ? m[1].trim() : '';
}

export function formatChessComOpening(ecoUrl: string, ecoCode: string): string {
  if (ecoUrl) {
    const slug = ecoUrl.split('/openings/')[1] ?? '';
    if (slug) {
      // Chess.com ECOUrl looks like "Sicilian-Defense-Open-Najdorf-Variation-6.Bg5-e6"
      // Cut off at the first move notation token (e.g. "-2." or "-3..." or "-4.")
      const withoutMoves = slug.replace(/-\d+\..*$/, '');
      const words = withoutMoves.split('-').filter(Boolean);
      if (words.length > 0) {
        return words.slice(0, 6).join(' ');
      }
    }
  }
  return ecoCode ? `ECO ${ecoCode}` : 'Unknown Opening';
}

function toDateISO(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateBoundaryMs(dateStr: string, endOfDay: boolean): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [y, m, d] = parts;
  if (endOfDay) {
    return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
  }
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

function countFullMovesFromPgn(pgn: string): number {
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    const history = chess.history();
    return Math.ceil(history.length / 2);
  } catch {
    return 0;
  }
}

function archiveOverlapsRange(archiveUrl: string, fromMs: number | null, toMs: number | null): boolean {
  const m = /\/(\d{4})\/(\d{2})$/.exec(archiveUrl);
  if (!m) return true;
  const year = Number(m[1]);
  const month = Number(m[2]); // 1..12
  const monthStart = new Date(year, month - 1, 1, 0, 0, 0, 0).getTime();
  const monthEnd = new Date(year, month, 0, 23, 59, 59, 999).getTime();
  if (fromMs !== null && monthEnd < fromMs) return false;
  if (toMs !== null && monthStart > toMs) return false;
  return true;
}

interface ChessComPlayerSide {
  username: string;
  rating?: number;
  result: string;
}

interface ChessComGameRaw {
  url: string;
  pgn?: string;
  time_control?: string;
  end_time: number; // seconds
  rules?: string;
  time_class?: string;
  white: ChessComPlayerSide;
  black: ChessComPlayerSide;
}

export async function fetchChessComGames(filter: FetchFilter): Promise<GameRecord[]> {
  const username = filter.username.trim().toLowerCase();
  if (!username) throw new Error('Please enter a Chess.com username.');

  const archivesResp = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`);
  if (archivesResp.status === 404) {
    throw new Error(`Player "${filter.username.trim()}" was not found on Chess.com.`);
  }
  if (!archivesResp.ok) {
    throw new Error(`Chess.com API returned status ${archivesResp.status}.`);
  }

  const archivesJson = (await archivesResp.json()) as { archives?: string[] };
  const archives = (archivesJson.archives ?? []).slice().reverse(); // newest first
  if (archives.length === 0) return [];

  const fromMs = parseDateBoundaryMs(filter.dateFrom, false);
  const toMs = parseDateBoundaryMs(filter.dateTo, true);
  const allowedTimeClasses = new Set<string>(filter.timeControls);

  const games: GameRecord[] = [];

  for (const url of archives) {
    if (!archiveOverlapsRange(url, fromMs, toMs)) continue;
    if (games.length >= filter.limit) break;

    const monthResp = await fetch(url);
    if (!monthResp.ok) continue;
    const monthData = (await monthResp.json()) as { games?: ChessComGameRaw[] };
    const rawGames = (monthData.games ?? []).slice().reverse(); // newest first

    for (const g of rawGames) {
      if (games.length >= filter.limit) break;
      if (g.rules && g.rules !== 'chess') continue;
      if (!g.pgn) continue;
      if (!g.time_class || !allowedTimeClasses.has(g.time_class)) continue;

      const endMs = g.end_time * 1000;
      if (fromMs !== null && endMs < fromMs) continue;
      if (toMs !== null && endMs > toMs) continue;

      const isWhite = g.white.username.toLowerCase() === username;
      const isBlack = g.black.username.toLowerCase() === username;
      if (!isWhite && !isBlack) continue;
      const userColor: PlayerColor = isWhite ? 'w' : 'b';

      if (filter.color === 'white' && userColor !== 'w') continue;
      if (filter.color === 'black' && userColor !== 'b') continue;

      const moveCount = countFullMovesFromPgn(g.pgn);
      if (moveCount < 3) continue; // skip aborted / ultra-short games

      const userSide = isWhite ? g.white : g.black;
      const oppSide = isWhite ? g.black : g.white;

      let result: 'win' | 'loss' | 'draw' = 'loss';
      let resultReason = oppSide.result;
      if (userSide.result === 'win') {
        result = 'win';
        resultReason = oppSide.result;
      } else if (CHESSCOM_DRAW_RESULTS.has(userSide.result)) {
        result = 'draw';
        resultReason = userSide.result;
      } else {
        result = 'loss';
        resultReason = userSide.result;
      }

      const eco = parsePgnHeader(g.pgn, 'ECO');
      const ecoUrl = parsePgnHeader(g.pgn, 'ECOUrl');
      const pgnOpening = parsePgnHeader(g.pgn, 'Opening');
      const openingName = pgnOpening || formatChessComOpening(ecoUrl, eco);

      games.push({
        id: `chesscom:${g.url.split('/').pop() ?? String(endMs)}`,
        platform: 'chesscom',
        url: g.url,
        endTime: endMs,
        dateISO: toDateISO(endMs),
        timeControl: g.time_class as TimeControl,
        timeControlRaw: g.time_control ?? g.time_class,
        userColor,
        white: { username: g.white.username, rating: g.white.rating },
        black: { username: g.black.username, rating: g.black.rating },
        result,
        resultReason,
        openingName,
        eco: eco || '—',
        pgn: g.pgn,
        moveCount,
      });
    }
  }

  return games;
}

interface LichessGameRaw {
  id: string;
  rated?: boolean;
  variant?: string;
  speed?: string;
  status?: string;
  createdAt?: number;
  lastMoveAt?: number;
  winner?: 'white' | 'black';
  moves?: string;
  pgn?: string;
  clock?: { initial: number; increment: number };
  opening?: { eco?: string; name?: string };
  players?: {
    white?: { user?: { name?: string }; rating?: number };
    black?: { user?: { name?: string }; rating?: number };
  };
}

export function parseLichessNdjson(text: string, usernameInput: string): GameRecord[] {
  const usernameLower = usernameInput.trim().toLowerCase();
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const games: GameRecord[] = [];

  for (const line of lines) {
    let raw: LichessGameRaw;
    try {
      raw = JSON.parse(line) as LichessGameRaw;
    } catch {
      continue;
    }

    if (raw.variant && raw.variant !== 'standard') continue;
    if (!raw.pgn) continue;
    if (raw.speed !== 'bullet' && raw.speed !== 'blitz' && raw.speed !== 'rapid') continue;

    const whiteName = raw.players?.white?.user?.name ?? 'White';
    const blackName = raw.players?.black?.user?.name ?? 'Black';
    const isWhite = whiteName.toLowerCase() === usernameLower;
    const userColor: PlayerColor = isWhite ? 'w' : 'b';

    const moveCount = countFullMovesFromPgn(raw.pgn);
    if (moveCount < 3) continue;

    let result: 'win' | 'loss' | 'draw' = 'draw';
    if (raw.winner === 'white') {
      result = userColor === 'w' ? 'win' : 'loss';
    } else if (raw.winner === 'black') {
      result = userColor === 'b' ? 'win' : 'loss';
    } else {
      result = 'draw';
    }

    const endMs = raw.lastMoveAt ?? raw.createdAt ?? Date.now();
    const timeControlRaw = raw.clock
      ? `${raw.clock.initial}+${raw.clock.increment}`
      : raw.speed;

    games.push({
      id: `lichess:${raw.id}`,
      platform: 'lichess',
      url: `https://lichess.org/${raw.id}`,
      endTime: endMs,
      dateISO: toDateISO(endMs),
      timeControl: raw.speed,
      timeControlRaw,
      userColor,
      white: { username: whiteName, rating: raw.players?.white?.rating },
      black: { username: blackName, rating: raw.players?.black?.rating },
      result,
      resultReason: raw.status ?? 'finished',
      openingName: raw.opening?.name ?? (raw.opening?.eco ? `ECO ${raw.opening.eco}` : 'Unknown Opening'),
      eco: raw.opening?.eco ?? '—',
      pgn: raw.pgn,
      moveCount,
    });
  }

  return games;
}

export async function fetchLichessGames(filter: FetchFilter): Promise<GameRecord[]> {
  const username = filter.username.trim();
  if (!username) throw new Error('Please enter a Lichess username.');
  if (filter.timeControls.length === 0) return [];

  const params = new URLSearchParams({
    max: String(Math.min(Math.max(filter.limit * 2, filter.limit), 100)),
    pgnInJson: 'true',
    opening: 'true',
    clocks: 'false',
    evals: 'false',
    perfType: filter.timeControls.join(','),
  });

  if (filter.color === 'white' || filter.color === 'black') {
    params.set('color', filter.color);
  }

  const fromMs = parseDateBoundaryMs(filter.dateFrom, false);
  const toMs = parseDateBoundaryMs(filter.dateTo, true);
  if (fromMs !== null) params.set('since', String(fromMs));
  if (toMs !== null) params.set('until', String(toMs));

  const resp = await fetch(
    `https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params.toString()}`,
    {
      headers: {
        Accept: 'application/x-ndjson',
      },
    }
  );

  if (resp.status === 404) {
    throw new Error(`Player "${username}" was not found on Lichess.`);
  }
  if (resp.status === 429) {
    throw new Error('Lichess rate limit reached — please wait a few seconds and try again.');
  }
  if (!resp.ok) {
    throw new Error(`Lichess API returned status ${resp.status}.`);
  }

  const text = await resp.text();
  return parseLichessNdjson(text, username).slice(0, filter.limit);
}

export async function fetchPlayerGames(filter: FetchFilter): Promise<GameRecord[]> {
  if (filter.timeControls.length === 0) {
    throw new Error('Select at least one time control (bullet, blitz, or rapid).');
  }
  if (filter.platform === 'chesscom') {
    return fetchChessComGames(filter);
  }
  return fetchLichessGames(filter);
}

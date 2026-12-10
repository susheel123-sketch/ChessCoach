export type Platform = 'chesscom' | 'lichess';

export type TimeControl = 'bullet' | 'blitz' | 'rapid';

export type ColorFilter = 'all' | 'white' | 'black';

export type PlayerColor = 'w' | 'b';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export type MistakeSeverity = 'inaccuracy' | 'mistake' | 'blunder';

export type MistakeCategory =
  | 'hanging_piece'
  | 'missed_tactic'
  | 'bad_trade'
  | 'king_safety'
  | 'missed_mate'
  | 'positional';

export interface PlayerInfo {
  username: string;
  rating?: number;
}

export interface GameRecord {
  id: string;
  platform: Platform;
  url: string;
  endTime: number; // unix ms
  dateISO: string; // YYYY-MM-DD
  timeControl: TimeControl;
  timeControlRaw: string;
  userColor: PlayerColor;
  white: PlayerInfo;
  black: PlayerInfo;
  result: 'win' | 'loss' | 'draw';
  resultReason: string;
  openingName: string;
  eco: string;
  pgn: string;
  moveCount: number; // full moves
}

export interface EngineEval {
  /** Evaluation in centipawns from White's perspective (+ = White better). Null if mate. */
  cp: number | null;
  /** Mate in N moves from White's perspective (+ = White mates, - = Black mates). */
  mate: number | null;
}

export interface EngineSearchResult {
  eval: EngineEval;
  bestMoveUci: string;
  pvUci: string[];
  depth: number;
}

export interface AnalyzedMove {
  ply: number; // 1-indexed half-move
  moveNumber: number; // 1-indexed full move
  color: PlayerColor;
  isUserMove: boolean;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  bestMoveUci: string;
  bestMoveSan: string;
  bestPvUci: string[];
  opponentReplyUci: string | null;
  opponentPvUci: string[];
  cpLoss: number;
  winLoss: number; // 0..100 win probability drop
  severity: MistakeSeverity | null;
  phase: GamePhase;
  category: MistakeCategory | null;
  reason: string | null;
  /** Chess.com-style move label (brilliant, best, ... blunder). Missing on very old saves. */
  quality?: MoveQuality;
}

export type MoveQuality =
  | 'brilliant'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface AnalyzedGame {
  gameId: string;
  analyzedAt: number;
  depth: number;
  moves: AnalyzedMove[];
  /** Version of the explanation rules used for `reason`/`category` (missing = old version). */
  explainVersion?: number;
  accuracy: number;
  counts: {
    inaccuracy: number;
    mistake: number;
    blunder: number;
  };
}

export interface PuzzleItem {
  id: string;
  gameId: string;
  opponent: string;
  dateISO: string;
  openingName: string;
  fen: string;
  userColor: PlayerColor;
  playedMoveUci: string;
  playedMoveSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  bestPvUci: string[];
  severity: MistakeSeverity;
  category: MistakeCategory;
  phase: GamePhase;
  reason: string;
  prevOpponentMove: {
    from: string;
    to: string;
    san: string;
  } | null;
  /** Engine line the opponent gets after your game move (UCI). Missing on older saves. */
  punishPvUci?: string[];
}

export interface FetchFilter {
  username: string;
  platform: Platform;
  timeControls: TimeControl[];
  color: ColorFilter;
  dateFrom: string; // YYYY-MM-DD or ''
  dateTo: string; // YYYY-MM-DD or ''
  limit: number;
}

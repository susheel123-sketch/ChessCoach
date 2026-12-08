export type BotDifficultyId = 'beginner' | 'casual' | 'club' | 'strong' | 'master';

export interface BotProfile {
  id: BotDifficultyId;
  label: string;
  eloHint: string;
  skillLevel: number;
  depth: number;
  description: string;
}

export const BOT_PROFILES: BotProfile[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    eloHint: '~800',
    skillLevel: 0,
    depth: 3,
    description: 'Makes occasional tactical slips — great for confidence.',
  },
  {
    id: 'casual',
    label: 'Casual',
    eloHint: '~1200',
    skillLevel: 5,
    depth: 6,
    description: 'Plays sensible development with human-like mistakes.',
  },
  {
    id: 'club',
    label: 'Club',
    eloHint: '~1600',
    skillLevel: 10,
    depth: 9,
    description: 'Solid tactics and steady positional play.',
  },
  {
    id: 'strong',
    label: 'Strong',
    eloHint: '~2000',
    skillLevel: 15,
    depth: 11,
    description: 'Punishes hanging pieces and weak king safety.',
  },
  {
    id: 'master',
    label: 'Master',
    eloHint: 'Max',
    skillLevel: 20,
    depth: 13,
    description: 'Full-strength Stockfish 19 Lite WASM.',
  },
];

export interface PositionPreset {
  id: string;
  name: string;
  fen: string;
  recommendedSide: 'w' | 'b';
}

export const POSITION_PRESETS: PositionPreset[] = [
  {
    id: 'start',
    name: 'Standard Start',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    recommendedSide: 'w',
  },
  {
    id: 'italian',
    name: 'Italian Game (after 3...Bc5)',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    recommendedSide: 'w',
  },
  {
    id: 'najdorf',
    name: 'Sicilian Najdorf (6.Bg5)',
    fen: 'rnbqkb1r/1p2pppp/p2p1n2/6B1/3NP3/2N5/PPP2PPP/R2QKB1R b KQkq - 1 6',
    recommendedSide: 'b',
  },
  {
    id: 'lucena',
    name: 'Lucena Rook Endgame',
    fen: '1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1',
    recommendedSide: 'w',
  },
  {
    id: 'philidor',
    name: 'Philidor Draw Defense',
    fen: '4k3/8/4P3/4K3/8/5r2/8/7R b - - 0 1',
    recommendedSide: 'b',
  },
];

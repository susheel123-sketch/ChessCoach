export type BoardThemeId = 'walnut' | 'sage' | 'slate';

export interface BoardTheme {
  id: BoardThemeId;
  label: string;
  frameBg: string;
  frameBorder: string;
  lightSquare: string;
  darkSquare: string;
  lightCoord: string;
  darkCoord: string;
  lastMoveOverlay: string;
  selectedOverlay: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  walnut: {
    id: 'walnut',
    label: 'Walnut',
    frameBg: '#5c3c24',
    frameBorder: '#7c5335',
    lightSquare: '#f0d9b5',
    darkSquare: '#b58863',
    lightCoord: '#8c6142',
    darkCoord: '#f6e7cf',
    lastMoveOverlay: 'rgba(245, 208, 66, 0.42)',
    selectedOverlay: 'rgba(245, 196, 48, 0.56)',
  },
  sage: {
    id: 'sage',
    label: 'Sage',
    frameBg: '#37482f',
    frameBorder: '#516946',
    lightSquare: '#eeeed2',
    darkSquare: '#769656',
    lightCoord: '#5b7740',
    darkCoord: '#eeeed2',
    lastMoveOverlay: 'rgba(246, 246, 105, 0.48)',
    selectedOverlay: 'rgba(246, 246, 105, 0.65)',
  },
  slate: {
    id: 'slate',
    label: 'Slate',
    frameBg: '#27303f',
    frameBorder: '#3e4b5e',
    lightSquare: '#e1e6ea',
    darkSquare: '#788b9e',
    lightCoord: '#566778',
    darkCoord: '#edf1f5',
    lastMoveOverlay: 'rgba(96, 165, 250, 0.38)',
    selectedOverlay: 'rgba(56, 189, 248, 0.52)',
  },
};

const THEME_STORAGE_KEY = 'chesscoach:board_theme:v1';

export function loadBoardTheme(): BoardThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'walnut' || raw === 'sage' || raw === 'slate') return raw;
  } catch {
    // ignore
  }
  return 'walnut';
}

export function saveBoardTheme(theme: BoardThemeId): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}

import React from 'react';
import type { Color, PieceSymbol } from 'chess.js';

interface PieceProps {
  type: PieceSymbol;
  color: Color;
  className?: string;
}

/*
 * ChessCoach "flat" piece set: original, bold flat silhouettes with thick outlines,
 * designed to stay readable at small sizes on phones. viewBox 0 0 45 45.
 * Shapes are drawn back-to-front; the plinth goes last so it sits on top of the body.
 */

interface Paint {
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinejoin?: 'round';
  strokeLinecap?: 'round';
}
type Builder = (s: { shape: Paint; detail: Paint; dot: Paint }) => React.ReactNode[];

const PALETTE: Record<Color, { fill: string; stroke: string; detail: string }> = {
  w: { fill: '#f7efdf', stroke: '#2b1d12', detail: '#2b1d12' },
  b: { fill: '#2f2117', stroke: '#140c07', detail: '#d6b47c' },
};

const STROKE = 1.7;

const PIECES: Record<PieceSymbol, Builder> = {
  p: (s) => [
      <path key="0" d="M15 35 C15 30 18.4 27 19.4 23.5 H25.6 C26.6 27 30 30 30 35 Z" {...s.shape} />,
      <rect key="1" x="16.25" y="20.25" width="12.5" height="3.75" rx="1.85" {...s.shape} />,
      <circle key="2" cx="22.5" cy="13.8" r="6.2" {...s.shape} />,
      <rect key="3" x="11" y="34.5" width="23" height="5.5" rx="2.2" {...s.shape} />,
  ],
  n: (s) => [
      <path key="0" d="M31.2 35 C31.8 28 31.8 22 30.3 17 C28.7 12 25.3 9 21.8 8.4 L20.6 4.6 L17.6 8.6 C14.8 10 12.4 13.6 10.4 18.4 C9.9 19.9 10.4 21.6 12 22.1 L15.6 22.6 C17.2 22.6 18.6 21.6 19.6 20.6 C19.8 24.5 16.6 28.5 15 35 Z" {...s.shape} />,
      <circle key="1" cx="19.3" cy="13.4" r="1.45" {...s.dot} />,
      <circle key="2" cx="12.7" cy="19.5" r="0.85" {...s.dot} />,
      <path key="3" d="M27.6 12.4 C29.8 16 30.4 22 30 30" {...s.detail} />,
      <rect key="4" x="9.5" y="34.5" width="26" height="5.5" rx="2.2" {...s.shape} />,
  ],
  b: (s) => [
      <path key="0" d="M15.5 35 C16 30.5 18.6 27.8 19 25 H26 C26.4 27.8 29 30.5 29.5 35 Z" {...s.shape} />,
      <rect key="1" x="15.75" y="21.5" width="13.5" height="3.75" rx="1.85" {...s.shape} />,
      <path key="2" d="M22.5 6.8 C28.4 10.8 30.4 16 27.7 21.6 H17.3 C14.6 16 16.6 10.8 22.5 6.8 Z" {...s.shape} />,
      <circle key="3" cx="22.5" cy="5" r="2.5" {...s.shape} />,
      <path key="4" d="M25.6 11.6 L21.2 17.2" {...s.detail} />,
      <rect key="5" x="11" y="34.5" width="23" height="5.5" rx="2.2" {...s.shape} />,
  ],
  r: (s) => [
      <path key="0" d="M13.6 35 L15.2 20.5 H29.8 L31.4 35 Z" {...s.shape} />,
      <path key="1" d="M11.75 21 V9.5 H16.4 V13.2 H20.3 V9.5 H24.7 V13.2 H28.6 V9.5 H33.25 V21 Z" {...s.shape} />,
      <path key="2" d="M14.3 30 H30.7" {...s.detail} />,
      <rect key="3" x="9.5" y="34.5" width="26" height="5.5" rx="2.2" {...s.shape} />,
  ],
  q: (s) => [
      <path key="0" d="M13.6 35 L10.6 15.2 L14.6 24 L16.6 12.2 L19.6 23 L22.5 10.2 L25.4 23 L28.4 12.2 L30.4 24 L34.4 15.2 L31.4 35 Z" {...s.shape} />,
      <circle key="1" cx="10.6" cy="13.6" r="2.2" {...s.shape} />,
      <circle key="2" cx="16.6" cy="10.6" r="2.2" {...s.shape} />,
      <circle key="3" cx="22.5" cy="8.4" r="2.3" {...s.shape} />,
      <circle key="4" cx="28.4" cy="10.6" r="2.2" {...s.shape} />,
      <circle key="5" cx="34.4" cy="13.6" r="2.2" {...s.shape} />,
      <path key="6" d="M13.4 30 H31.6" {...s.detail} />,
      <rect key="7" x="10" y="34.5" width="25" height="5.5" rx="2.2" {...s.shape} />,
  ],
  k: (s) => [
      <rect key="0" x="21" y="3.6" width="3" height="14.5" rx="0.9" {...s.shape} />,
      <rect key="1" x="17.3" y="6.9" width="10.4" height="3.1" rx="0.9" {...s.shape} />,
      <path key="2" d="M13.6 35 C13.6 28.5 11 24.4 12 19.8 C13 16.5 17.4 15.6 22.5 18.6 C27.6 15.6 32 16.5 33 19.8 C34 24.4 31.4 28.5 31.4 35 Z" {...s.shape} />,
      <path key="3" d="M13.6 30 H31.4" {...s.detail} />,
      <rect key="4" x="10" y="34.5" width="25" height="5.5" rx="2.2" {...s.shape} />,
  ],
};

const NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const ChessPieceSvg: React.FC<PieceProps> = ({ type, color, className = 'w-full h-full' }) => {
  const c = PALETTE[color];
  const shape: Paint = { fill: c.fill, stroke: c.stroke, strokeWidth: STROKE, strokeLinejoin: 'round' };
  const detail: Paint = { fill: 'none', stroke: c.detail, strokeWidth: STROKE, strokeLinecap: 'round' };
  const dot: Paint = { fill: c.detail };
  return (
    <svg viewBox="0 0 45 45" className={className} aria-label={`${color === 'w' ? 'white' : 'black'} ${NAMES[type]}`}>
      {PIECES[type]({ shape, detail, dot })}
    </svg>
  );
};

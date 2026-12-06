import React from 'react';
import type { Color, PieceSymbol } from 'chess.js';

interface PieceProps {
  type: PieceSymbol;
  color: Color;
  className?: string;
}

/*
 * "Maestro" piece set by sadsnake1, CC BY-NC-SA 4.0 (see public/pieces/maestro/LICENSE.txt).
 * Loaded as <img> files: the SVGs use internal filter ids that would clash if
 * several were inlined on one page, and image files are cached by the browser.
 */
const PIECE_SET = 'maestro';

const NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export function pieceImageUrl(type: PieceSymbol, color: Color): string {
  return `/pieces/${PIECE_SET}/${color}${type.toUpperCase()}.svg`;
}

export const ChessPieceSvg: React.FC<PieceProps> = ({ type, color, className = 'w-full h-full' }) => (
  <img
    src={pieceImageUrl(type, color)}
    alt={`${color === 'w' ? 'white' : 'black'} ${NAMES[type]}`}
    className={`${className} pointer-events-none select-none`}
    draggable={false}
    decoding="async"
  />
);

import React from 'react';
import type { Color } from 'chess.js';
import { ARROW_FILL, SHAFT_WIDTH, arrowShape, squareCenter, type ArrowColor } from './arrowGeometry';

export interface LayerArrow {
  from: string;
  to: string;
  color: ArrowColor;
}

export interface LayerCircle {
  square: string;
  color: ArrowColor;
}

interface BoardArrowsLayerProps {
  orientation: Color;
  arrows: LayerArrow[];
  circles?: LayerCircle[];
  /** The arrow being drawn right now (shown lighter). */
  preview?: LayerArrow | null;
}

/**
 * Arrows and circles drawn over the board.
 * Each arrow is painted fully opaque inside a semi-transparent group, so the
 * shaft and head merge cleanly and crossing arrows don't get darker spots.
 */
export const BoardArrowsLayer: React.FC<BoardArrowsLayerProps> = ({
  orientation,
  arrows,
  circles = [],
  preview = null,
}) => {
  if (arrows.length === 0 && circles.length === 0 && !preview) return null;

  const renderArrow = (a: LayerArrow, key: string, opacity: number) => {
    const shape = arrowShape(a.from, a.to, orientation);
    if (!shape) return null;
    const fill = ARROW_FILL[a.color];
    return (
      <g key={key} opacity={opacity}>
        <path
          d={shape.shaft}
          fill="none"
          stroke={fill}
          strokeWidth={SHAFT_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d={shape.head} fill={fill} stroke={fill} strokeWidth={0.6} strokeLinejoin="round" />
      </g>
    );
  };

  return (
    <svg
      viewBox="0 0 100 100"
      className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      style={{ filter: 'drop-shadow(0 0.8px 1.2px rgba(30, 18, 8, 0.35))' }}
      aria-hidden="true"
    >
      {circles.map((c) => {
        const p = squareCenter(c.square, orientation);
        if (!p) return null;
        return (
          <circle
            key={`c-${c.square}`}
            cx={p.x}
            cy={p.y}
            r={5.3}
            fill="none"
            stroke={ARROW_FILL[c.color]}
            strokeWidth={1.1}
            opacity={0.85}
          />
        );
      })}
      {arrows.map((a, i) => renderArrow(a, `a-${a.from}-${a.to}-${i}`, 0.82))}
      {preview && renderArrow(preview, 'preview', 0.5)}
    </svg>
  );
};

import type { Color } from 'chess.js';

/*
 * Geometry for board arrows, in the board's 0–100 SVG coordinate space
 * (one square = 12.5 units, square centres at 6.25 + 12.5 * n).
 */

export type ArrowColor = 'green' | 'red' | 'amber' | 'blue';

export interface Point {
  x: number;
  y: number;
}

export interface ArrowShape {
  /** Shaft path (stroked): straight, or L-shaped for knight jumps. */
  shaft: string;
  /** Arrow head triangle (filled). */
  head: string;
}

const FILES = 'abcdefgh';
const RANKS = '87654321';

/** Warm-theme friendly versions of the classic Lichess annotation colours. */
export const ARROW_FILL: Record<ArrowColor, string> = {
  green: '#3f8f45',
  red: '#b8352b',
  amber: '#dc9b1f',
  blue: '#2f62ac',
};

export const SHAFT_WIDTH = 2.5;
const HEAD_LENGTH = 4.6;
const HEAD_WIDTH = 6.8;
/** How far before the target square's centre the tip stops. */
const TIP_INSET = 1.6;

export function squareCenter(square: string, orientation: Color): Point | null {
  if (!square || square.length < 2) return null;
  const f = FILES.indexOf(square[0]);
  const r = RANKS.indexOf(square[1]);
  if (f === -1 || r === -1) return null;
  const col = orientation === 'w' ? f : 7 - f;
  const row = orientation === 'w' ? r : 7 - r;
  return { x: col * 12.5 + 6.25, y: row * 12.5 + 6.25 };
}

/** True if the two squares are a knight's jump apart. */
export function isKnightJump(from: string, to: string): boolean {
  const df = Math.abs(FILES.indexOf(from[0]) - FILES.indexOf(to[0]));
  const dr = Math.abs(Number(from[1]) - Number(to[1]));
  return (df === 1 && dr === 2) || (df === 2 && dr === 1);
}

const fmt = (n: number) => Number(n.toFixed(3));

export function arrowShape(from: string, to: string, orientation: Color): ArrowShape | null {
  const start = squareCenter(from, orientation);
  const end = squareCenter(to, orientation);
  if (!start || !end || from === to) return null;

  // Knight jumps bend once, going along the long leg first.
  let corner: Point | null = null;
  if (isKnightJump(from, to)) {
    corner =
      Math.abs(end.x - start.x) > Math.abs(end.y - start.y)
        ? { x: end.x, y: start.y }
        : { x: start.x, y: end.y };
  }

  const tailOfLastLeg = corner ?? start;
  const dx = end.x - tailOfLastLeg.x;
  const dy = end.y - tailOfLastLeg.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  const tip = { x: end.x - ux * TIP_INSET, y: end.y - uy * TIP_INSET };
  const base = { x: tip.x - ux * HEAD_LENGTH, y: tip.y - uy * HEAD_LENGTH };
  // Run the shaft slightly into the head so there is never a hairline gap.
  const shaftEnd = { x: base.x + ux * 0.6, y: base.y + uy * 0.6 };
  const px = -uy * (HEAD_WIDTH / 2);
  const py = ux * (HEAD_WIDTH / 2);

  const shaft = corner
    ? `M${fmt(start.x)} ${fmt(start.y)} L${fmt(corner.x)} ${fmt(corner.y)} L${fmt(shaftEnd.x)} ${fmt(shaftEnd.y)}`
    : `M${fmt(start.x)} ${fmt(start.y)} L${fmt(shaftEnd.x)} ${fmt(shaftEnd.y)}`;
  const head = `M${fmt(tip.x)} ${fmt(tip.y)} L${fmt(base.x + px)} ${fmt(base.y + py)} L${fmt(base.x - px)} ${fmt(base.y - py)} Z`;

  return { shaft, head };
}

/** Lichess-style modifier colours: none = green, Shift = red, Alt/Ctrl = blue, Shift+Alt/Ctrl = yellow. */
export function colorFromModifiers(e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): ArrowColor {
  const alt = e.altKey || e.ctrlKey || e.metaKey;
  if (e.shiftKey && alt) return 'amber';
  if (e.shiftKey) return 'red';
  if (alt) return 'blue';
  return 'green';
}

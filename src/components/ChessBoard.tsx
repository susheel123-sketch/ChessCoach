import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { EditorGrid } from '../analysis/botGameLogic';
import { ChessPieceSvg } from './ChessPieces';
import { BOARD_THEMES, type BoardThemeId } from './boardThemes';
import { BoardArrowsLayer, type LayerArrow, type LayerCircle } from './BoardArrowsLayer';
import { colorFromModifiers } from './arrowGeometry';

export interface BoardArrow {
  from: string;
  to: string;
  color: 'green' | 'red' | 'amber' | 'blue';
}

export interface BoardBadge {
  square: string;
  label: string;
  bgClass: string;
}

interface ChessBoardProps {
  fen: string;
  orientation?: Color;
  interactive?: boolean;
  onUserMove?: (from: Square, to: Square, promotion?: PieceSymbol) => void;
  onOffTurnPiece?: (sq: Square) => void;
  onEditorSquareClick?: (sq: Square) => void;
  editorGrid?: EditorGrid | null;
  preselect?: { fen: string; square: Square } | null;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  highlightSquares?: Record<string, string>;
  badge?: BoardBadge | null;
  theme?: BoardThemeId;
}

interface DragState {
  from: Square;
  piece: { type: PieceSymbol; color: Color };
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
  squareSize: number;
  hoveredSquare: Square | null;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function coordsToSquare(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  orientation: Color
): Square | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const relX = (clientX - rect.left) / rect.width;
  const relY = (clientY - rect.top) / rect.height;
  if (relX < 0 || relX >= 1 || relY < 0 || relY >= 1) return null;
  const col = Math.min(7, Math.max(0, Math.floor(relX * 8)));
  const row = Math.min(7, Math.max(0, Math.floor(relY * 8)));
  const file = orientation === 'w' ? FILES[col] : FILES[7 - col];
  const rank = orientation === 'w' ? RANKS[row] : RANKS[7 - row];
  return `${file}${rank}` as Square;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'w',
  interactive = false,
  onUserMove,
  onOffTurnPiece,
  onEditorSquareClick,
  editorGrid = null,
  preselect = null,
  lastMove = null,
  arrows = [],
  highlightSquares = {},
  badge = null,
  theme = 'walnut',
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const justDraggedRef = useRef(false);

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);

  // Arrows / circles the user draws with the right mouse button (cleared on new position or left click).
  const [userArrows, setUserArrows] = useState<LayerArrow[]>([]);
  const [userCircles, setUserCircles] = useState<LayerCircle[]>([]);
  const [drawing, setDrawing] = useState<LayerArrow | null>(null);

  const activeTheme = BOARD_THEMES[theme] ?? BOARD_THEMES.walnut;

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalDestinations = useMemo(() => {
    if (!interactive || !selectedSquare) return new Map<Square, boolean>();
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    const map = new Map<Square, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.promotion));
    }
    return map;
  }, [chess, interactive, selectedSquare]);

  // Reset selection if FEN changes (honoring preselect when stepping back)
  const [prevFen, setPrevFen] = useState(fen);
  if (prevFen !== fen) {
    setPrevFen(fen);
    setSelectedSquare(preselect && preselect.fen === fen ? preselect.square : null);
    setPendingPromotion(null);
    setDragState(null);
    setUserArrows([]);
    setUserCircles([]);
    setDrawing(null);
  }

  // Right-button drawing: follow the mouse, then add/remove the arrow or circle on release.
  useEffect(() => {
    if (!drawing) return;

    const handleMove = (e: PointerEvent) => {
      const rect = boardRef.current?.getBoundingClientRect();
      const sq = rect ? coordsToSquare(e.clientX, e.clientY, rect, orientation) : null;
      if (sq) setDrawing((prev) => (prev && prev.to !== sq ? { ...prev, to: sq } : prev));
    };

    const handleUp = (e: PointerEvent) => {
      const rect = boardRef.current?.getBoundingClientRect();
      const sq = rect ? coordsToSquare(e.clientX, e.clientY, rect, orientation) : null;
      const finished = drawing;
      setDrawing(null);
      if (!sq) return; // released outside the board: cancel
      if (sq === finished.from) {
        setUserCircles((prev) => {
          const exists = prev.find((c) => c.square === sq && c.color === finished.color);
          const others = prev.filter((c) => c.square !== sq);
          return exists ? others : [...others, { square: sq, color: finished.color }];
        });
      } else {
        setUserArrows((prev) => {
          const exists = prev.find(
            (a) => a.from === finished.from && a.to === sq && a.color === finished.color
          );
          const others = prev.filter((a) => !(a.from === finished.from && a.to === sq));
          return exists ? others : [...others, { from: finished.from, to: sq, color: finished.color }];
        });
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [drawing, orientation]);

  // Handle pointer move / pointer up for drag-and-drop
  const isDragging = dragState !== null;
  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = boardRef.current?.getBoundingClientRect();
      const hoveredSquare = rect
        ? coordsToSquare(e.clientX, e.clientY, rect, orientation)
        : null;
      setDragState((prev) => {
        if (!prev) return null;
        const dist = Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY);
        const nowActive = prev.active || dist > 6;
        if (nowActive && !prev.active) {
          setSelectedSquare(prev.from);
        }
        return {
          ...prev,
          currentX: e.clientX,
          currentY: e.clientY,
          active: nowActive,
          hoveredSquare: nowActive ? hoveredSquare : null,
        };
      });
    };

    const finishDrag = (e: PointerEvent) => {
      setDragState((prev) => {
        if (!prev) return null;
        if (prev.active) {
          justDraggedRef.current = true;
          window.setTimeout(() => {
            justDraggedRef.current = false;
          }, 0);

          const rect = boardRef.current?.getBoundingClientRect();
          const targetSq = rect ? coordsToSquare(e.clientX, e.clientY, rect, orientation) : null;
          if (targetSq && targetSq !== prev.from && onUserMove) {
            const moves = chess.moves({ square: prev.from, verbose: true });
            const matched = moves.find((m) => m.to === targetSq);
            if (matched) {
              if (matched.promotion) {
                setPendingPromotion({ from: prev.from, to: targetSq });
              } else {
                setSelectedSquare(null);
                onUserMove(prev.from, targetSq);
              }
            } else {
              setSelectedSquare(null);
            }
          } else if (targetSq !== prev.from) {
            setSelectedSquare(null);
          }
        }
        return null;
      });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [isDragging, chess, orientation, onUserMove]);

  const orderedRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const orderedFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const checkKingSquare = useMemo(() => {
    if (editorGrid || !chess.inCheck()) return null;
    const kings = chess.findPiece({ type: 'k', color: chess.turn() });
    return kings[0] ?? null;
  }, [chess, editorGrid]);

  const hoveredDragSquare = dragState?.active ? dragState.hoveredSquare : null;

  const handleSquareClick = (sq: Square) => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    if (onEditorSquareClick) {
      onEditorSquareClick(sq);
      return;
    }
    if (!interactive || !onUserMove) return;

    // If clicking a legal target from selectedSquare
    if (selectedSquare && legalDestinations.has(sq)) {
      const needsPromotion = legalDestinations.get(sq);
      if (needsPromotion) {
        setPendingPromotion({ from: selectedSquare, to: sq });
        return;
      }
      const from = selectedSquare;
      setSelectedSquare(null);
      onUserMove(from, sq);
      return;
    }

    const piece = chess.get(sq);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare((prev) => (prev === sq ? null : sq));
    } else if (piece && piece.color !== chess.turn() && onOffTurnPiece) {
      onOffTurnPiece(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>, sq: Square) => {
    // Right mouse button: start drawing an arrow (or a circle if released on the same square).
    if (e.pointerType === 'mouse' && e.button === 2) {
      e.preventDefault();
      setDrawing({ from: sq, to: sq, color: colorFromModifiers(e) });
      return;
    }
    // Left click clears your drawings, like on Lichess.
    if (e.button === 0 && (userArrows.length > 0 || userCircles.length > 0)) {
      setUserArrows([]);
      setUserCircles([]);
    }

    if (!interactive || !onUserMove) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const piece = chess.get(sq);
    if (!piece || piece.color !== chess.turn()) return;

    const rect = boardRef.current?.getBoundingClientRect();
    const squareSize = rect ? rect.width / 8 : 56;

    setDragState({
      from: sq,
      piece,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      active: false,
      squareSize,
      hoveredSquare: null,
    });
  };

  return (
    <div
      className="rounded-2xl p-1.5 shadow-[0_14px_30px_-12px_rgba(28,25,23,0.38)] ring-1 ring-black/15 sm:p-2"
      style={{
        backgroundColor: activeTheme.frameBg,
        boxShadow: `inset 0 1px 0 ${activeTheme.frameBorder}, 0 14px 30px -12px rgba(28, 25, 23, 0.38)`,
      }}
    >
      <div
        ref={boardRef}
        className="relative aspect-square w-full select-none overflow-hidden rounded-lg ring-1 ring-black/25"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="grid h-full w-full grid-cols-8 grid-rows-8">
          {orderedRanks.map((rank, rIdx) =>
            orderedFiles.map((file, fIdx) => {
              const sq = `${file}${rank}` as Square;
              const fileNum = FILES.indexOf(file);
              const rankNum = Number(rank);
              // a1 is a dark square (file 0 + rank 1 = odd), so even sums are light.
              const isLight = (fileNum + rankNum) % 2 === 0;
              const piece = editorGrid ? editorGrid[sq] : chess.get(sq);

              const isSelected = selectedSquare === sq;
              const isLastFrom = lastMove?.from === sq;
              const isLastTo = lastMove?.to === sq;
              const isLegalDest = legalDestinations.has(sq);
              const isCheck = checkKingSquare === sq;
              const customHighlight = highlightSquares[sq];
              const isDragSource = dragState?.active && dragState.from === sq;
              const isDragHovered = dragState?.active && hoveredDragSquare === sq && isLegalDest;
              const isMovablePiece = interactive && piece && piece.color === chess.turn();

              const baseColor = isLight ? activeTheme.lightSquare : activeTheme.darkSquare;
              const coordColor = isLight ? activeTheme.lightCoord : activeTheme.darkCoord;

              return (
                <button
                  key={sq}
                  type="button"
                  data-square={sq}
                  onPointerDown={(e) => handlePointerDown(e, sq)}
                  onClick={() => handleSquareClick(sq)}
                  aria-label={`Square ${sq}${piece ? ` ${piece.color} ${piece.type}` : ''}`}
                  style={{ backgroundColor: baseColor }}
                  className={`relative flex items-center justify-center p-0.5 transition-colors focus:outline-none ${
                    isMovablePiece
                      ? 'touch-none cursor-grab active:cursor-grabbing'
                      : interactive || onEditorSquareClick
                      ? 'cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  {/* Last move & selected overlays */}
                  {(isLastFrom || isLastTo) && !isSelected && (
                    <span
                      className="pointer-events-none absolute inset-0"
                      style={{ backgroundColor: activeTheme.lastMoveOverlay }}
                    />
                  )}
                  {isSelected && (
                    <span
                      className="pointer-events-none absolute inset-0"
                      style={{ backgroundColor: activeTheme.selectedOverlay }}
                    />
                  )}

                  {customHighlight && (
                    <span
                      className={`pointer-events-none absolute inset-0 ${customHighlight}`}
                    />
                  )}

                  {isDragHovered && (
                    <span className="pointer-events-none absolute inset-0 z-10 bg-emerald-500/20 ring-3 ring-inset ring-emerald-500/80" />
                  )}

                  {isCheck && (
                    <span
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'radial-gradient(circle, rgba(220,38,38,0.88) 0%, rgba(220,38,38,0.32) 48%, rgba(220,38,38,0) 76%)',
                      }}
                    />
                  )}

                  {/* Coordinates on outer edges */}
                  {fIdx === 0 && (
                    <span
                      style={{ color: coordColor }}
                      className="pointer-events-none absolute top-0.5 left-1 text-[10px] font-bold leading-none opacity-85"
                    >
                      {rank}
                    </span>
                  )}
                  {rIdx === 7 && (
                    <span
                      style={{ color: coordColor }}
                      className="pointer-events-none absolute right-1 bottom-0.5 text-[10px] font-bold leading-none opacity-85"
                    >
                      {file}
                    </span>
                  )}

                  {/* Piece */}
                  {piece && (
                    <ChessPieceSvg
                      type={piece.type}
                      color={piece.color}
                      className={`relative z-10 h-[95%] w-[95%] drop-shadow-[0_2px_3px_rgba(0,0,0,0.30)] transition-transform duration-150 ${
                        isDragSource
                          ? 'opacity-20'
                          : isMovablePiece
                          ? 'opacity-100 hover:scale-[1.04]'
                          : 'opacity-100'
                      }`}
                    />
                  )}

                  {/* Legal move indicator */}
                  {isLegalDest && !piece && (
                    <span className="pointer-events-none relative z-20 h-3 w-3 rounded-full bg-stone-950/24 ring-1 ring-white/25 sm:h-3.5 sm:w-3.5" />
                  )}
                  {isLegalDest && piece && (
                    <span className="pointer-events-none absolute inset-1 z-20 rounded-full border-[3.5px] border-stone-950/28 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.2)]" />
                  )}

                  {/* Move annotation badge */}
                  {badge && badge.square === sq && (
                    <span
                      className={`pointer-events-none absolute top-0.5 right-0.5 z-30 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-extrabold text-white shadow-md ring-1 ring-white/40 ${badge.bgClass}`}
                    >
                      {badge.label}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Subtle tactile lighting sheen */}
        <div
          className="pointer-events-none absolute inset-0 z-15"
          style={{
            background:
              'radial-gradient(circle at 28% 22%, rgba(255,255,255,0.08) 0%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.07) 100%)',
          }}
        />

        {/* Arrows: engine/coach arrows from props plus the user's own drawings */}
        <BoardArrowsLayer
          orientation={orientation}
          arrows={[...arrows, ...userArrows]}
          circles={userCircles}
          preview={drawing && drawing.to !== drawing.from ? drawing : null}
        />

        {/* Floating Dragged Piece */}
        {dragState?.active && (
          <div
            className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
            style={{
              left: dragState.currentX,
              top: dragState.currentY,
              width: dragState.squareSize,
              height: dragState.squareSize,
            }}
          >
            <ChessPieceSvg
              type={dragState.piece.type}
              color={dragState.piece.color}
              className="h-full w-full scale-110 drop-shadow-[0_8px_12px_rgba(0,0,0,0.38)]"
            />
          </div>
        )}

        {/* Promotion Picker Modal */}
        {pendingPromotion && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-stone-950/50 backdrop-blur-[2px]">
            <div className="rounded-xl bg-white p-3 shadow-xl ring-1 ring-black/10">
              <p className="mb-2 text-center text-xs font-semibold text-stone-700">
                Choose promotion
              </p>
              <div className="flex gap-2">
                {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      const { from, to } = pendingPromotion;
                      setPendingPromotion(null);
                      setSelectedSquare(null);
                      onUserMove?.(from, to, p);
                    }}
                    className="flex h-12 w-12 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 hover:bg-emerald-50"
                  >
                    <ChessPieceSvg type={p} color={chess.turn()} className="h-10 w-10" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

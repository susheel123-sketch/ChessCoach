import React, { useMemo, useState } from 'react';
import { ChevronLeft, RotateCcw, Search } from 'lucide-react';
import { Chess } from 'chess.js';
import {
  OPENING_LIBRARY,
  OPENING_TREE,
  findTreeNode,
  searchLibrary,
  type ExplorerStats,
  type LibraryOpening,
  type TreeNode,
} from '../analysis/openingExplorer';
import { ChessBoard } from './ChessBoard';

const SEARCH_LIMIT = 40;

/** Board position after a list of SAN moves. */
function fenAfter(moves: string[]): string {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  return chess.fen();
}

/** "1. e4" for white's move, "1... e5" for black's, given how many plies came before. */
function moveLabel(plyIndex: number, san: string): string {
  const moveNo = Math.floor(plyIndex / 2) + 1;
  return plyIndex % 2 === 0 ? `${moveNo}. ${san}` : `${moveNo}... ${san}`;
}

function recordText(p: { wins: number; draws: number; losses: number }): string {
  return `${p.wins}W ${p.draws}D ${p.losses}L`;
}

interface OpeningExplorerProps {
  stats: ExplorerStats;
}

export const OpeningExplorer: React.FC<OpeningExplorerProps> = ({ stats }) => {
  const [path, setPath] = useState<string[]>([]);
  const [query, setQuery] = useState('');

  const node: TreeNode | null = useMemo(() => findTreeNode(path, OPENING_TREE), [path]);
  const safeNode = node ?? OPENING_TREE;
  const boardFen = useMemo(() => fenAfter(safeNode.path), [safeNode]);

  const yours = stats.byPath.get(safeNode.key);
  const nextMoves = useMemo(
    () =>
      [...safeNode.children.values()].sort((a, b) => {
        const ga = stats.byPath.get(a.key)?.games ?? 0;
        const gb = stats.byPath.get(b.key)?.games ?? 0;
        if (gb !== ga) return gb - ga;
        if (b.lineCount !== a.lineCount) return b.lineCount - a.lineCount;
        return a.san.localeCompare(b.san);
      }),
    [safeNode, stats]
  );

  const searching = query.trim().length > 0;
  const searchResults: LibraryOpening[] = useMemo(
    () => (searching ? searchLibrary(query).slice(0, SEARCH_LIMIT) : []),
    [query, searching]
  );
  const searchTotal = useMemo(() => (searching ? searchLibrary(query).length : 0), [query, searching]);

  const jumpTo = (moves: string[]) => {
    setQuery('');
    setPath(moves);
  };

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find an opening by name, ECO code or moves (e.g. Queen's Gambit, B20)"
          className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
        />
      </div>

      {searching ? (
        <div className="space-y-2">
          <p className="text-xs text-stone-500">
            {searchTotal} match{searchTotal === 1 ? '' : 'es'}
            {searchTotal > SEARCH_LIMIT ? `, showing the first ${SEARCH_LIMIT}` : ''}. Click one to open it in the tree.
          </p>
          <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
            {searchResults.map((o) => (
              <li key={`${o.eco}-${o.name}-${o.moves.join(' ')}`}>
                <button
                  type="button"
                  onClick={() => jumpTo(o.moves)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-amber-50"
                >
                  <span className="w-10 shrink-0 font-mono text-xs font-bold text-amber-800">{o.eco}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-stone-900">{o.name}</span>
                    <span className="block truncate text-xs text-stone-500">{o.moves.join(' ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,280px)_1fr]">
          <div>
            <div className="mx-auto w-full max-w-[280px]">
              <ChessBoard fen={boardFen} interactive={false} />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPath(path.slice(0, -1))}
                disabled={path.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40"
              >
                <ChevronLeft className="h-3 w-3" /> Back
              </button>
              <button
                type="button"
                onClick={() => setPath([])}
                disabled={path.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" /> Start
              </button>
            </div>
          </div>

          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap gap-1 text-xs">
              <button
                type="button"
                onClick={() => setPath([])}
                className="rounded-md bg-stone-100 px-2 py-1 font-semibold text-stone-700 hover:bg-stone-200"
              >
                Start
              </button>
              {path.map((san, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setPath(path.slice(0, i + 1))}
                  className="rounded-md bg-stone-100 px-2 py-1 font-mono text-stone-700 hover:bg-stone-200"
                >
                  {moveLabel(i, san)}
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              {safeNode.opening ? (
                <>
                  <p className="text-xs font-bold uppercase tracking-wide text-amber-800">{safeNode.opening.eco}</p>
                  <p className="text-base font-bold text-stone-900">{safeNode.opening.name}</p>
                </>
              ) : (
                <p className="text-sm font-semibold text-stone-700">
                  {path.length === 0 ? 'Choose a first move' : 'No named opening ends here. Continue to see one.'}
                </p>
              )}
              <p className="mt-1 text-xs text-stone-500">
                {safeNode.lineCount} named line{safeNode.lineCount === 1 ? '' : 's'} pass through this position
              </p>
              <p className="mt-2 text-sm text-stone-700">
                {path.length === 0
                  ? 'Your games: every game starts here.'
                  : yours
                  ? `You reached this position in ${yours.games} game${yours.games === 1 ? '' : 's'} (${recordText(yours)}).`
                  : "You haven't reached this position in your fetched games."}
              </p>
            </div>

            {nextMoves.length === 0 ? (
              <p className="text-sm text-stone-600">No further lines in the library from here.</p>
            ) : (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-stone-500">
                  Next moves ({nextMoves.length})
                </p>
                <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
                  {nextMoves.map((child) => {
                    const mine = stats.byPath.get(child.key);
                    return (
                      <li key={child.key}>
                        <button
                          type="button"
                          onClick={() => setPath(child.path)}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-amber-50"
                        >
                          <span className="w-16 shrink-0 font-mono text-sm font-bold text-stone-900">
                            {moveLabel(safeNode.path.length, child.san)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-stone-800">
                              {child.opening ? child.opening.name : `${child.lineCount} named line${child.lineCount === 1 ? '' : 's'}`}
                            </span>
                            {child.opening && child.lineCount > 1 && (
                              <span className="block truncate text-xs text-stone-500">
                                {child.lineCount} lines continue from here
                              </span>
                            )}
                          </span>
                          {mine ? (
                            <span className="shrink-0 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                              {mine.games} game{mine.games === 1 ? '' : 's'} · {recordText(mine)}
                            </span>
                          ) : (
                            <span className="shrink-0 text-xs text-stone-400">not in your games</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      <p className="text-xs text-stone-400">
        Source: Lichess chess-openings list ({OPENING_LIBRARY.length} named lines), public domain (CC0).
      </p>
    </div>
  );
};

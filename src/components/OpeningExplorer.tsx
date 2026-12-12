import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, FlipVertical2, RotateCcw, Save, Search, Trash2, Upload } from 'lucide-react';
import { Chess } from 'chess.js';
import {
  buildRepertoireTree,
  makeNode,
  OPENING_LIBRARY,
  savedAsOpenings,
  openingAtPosition,
  openingsOnPath,
  positionKey,
  resolveTreeNode,
  searchLibrary,
  sanForMove,
  shortVariationName,
  explainMove,
  type ExplorerStats,
  type LibraryOpening,
  type PathStats,
  type SavedLine,
  type TreeNode,
} from '../analysis/openingExplorer';
import { loadSavedLines, parseSavedLines, storeSavedLines } from '../services/repertoireStore';
import { ChessBoard } from './ChessBoard';

const SEARCH_PAGE = 40;

function fenAfter(moves: string[]): string {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  return chess.fen();
}

/** Board position after the moves, and the last move's squares for highlighting. */
function replay(moves: string[]): { fen: string; lastMove: { from: string; to: string } | null } {
  const chess = new Chess();
  let lastMove: { from: string; to: string } | null = null;
  for (const san of moves) {
    const m = chess.move(san);
    lastMove = { from: m.from, to: m.to };
  }
  return { fen: chess.fen(), lastMove };
}

/** True when `prefix` is the start of `line` (or all of it). */
function startsWith(line: string[], prefix: string[]): boolean {
  return prefix.length <= line.length && prefix.every((m, i) => line[i] === m);
}

/** "1. e4" for white's move, "1... e5" for black's. plyIndex = moves before it. */
function moveLabel(plyIndex: number, san: string): string {
  const moveNo = Math.floor(plyIndex / 2) + 1;
  return plyIndex % 2 === 0 ? `${moveNo}. ${san}` : `${moveNo}... ${san}`;
}

function YourLineTag() {
  return <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-px align-middle text-[10px] font-bold uppercase tracking-wide text-emerald-800">Your line</span>;
}

/** "1. e4 c5 2. Nf3" from ["e4", "c5", "Nf3"]. */
function numberedMoves(moves: string[]): string {
  return moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ');
}

function recordText(p: { wins: number; draws: number; losses: number }): string {
  return `${p.wins}W ${p.draws}D ${p.losses}L`;
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface OpeningExplorerProps {
  stats: ExplorerStats;
}

export const OpeningExplorer: React.FC<OpeningExplorerProps> = ({ stats }) => {
  // `line` is the longest line you've walked; `ply` is how far along it you are.
  // Going back keeps the moves ahead, so you can step forward again.
  const [line, setLine] = useState<string[]>([]);
  const [ply, setPly] = useState(0);
  const path = useMemo(() => line.slice(0, ply), [line, ply]);
  const [orientation, setOrientation] = useState<'w' | 'b'>('w');
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<SavedLine[]>(() => loadSavedLines());
  const [nameDraft, setNameDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [openVariations, setOpenVariations] = useState<string | null>(null);
  const [searchShown, setSearchShown] = useState(SEARCH_PAGE);
  const [playedOnly, setPlayedOnly] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const setPath = useCallback(
    (moves: string[]) => {
      setOpenVariations(null);
      if (!startsWith(line, moves)) setLine(moves);
      setPly(moves.length);
    },
    [line]
  );
  const goBack = useCallback(() => setPly((p) => Math.max(0, p - 1)), []);
  const goForward = useCallback(() => setPly((p) => Math.min(line.length, p + 1)), [line.length]);

  // Arrow keys step through the line, unless you are typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft') goBack();
      else if (e.key === 'ArrowRight') goForward();
      else if (e.key === 'Home') setPly(0);
      else if (e.key === 'End') setPly(line.length);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goBack, goForward, line.length]);

  const updateSaved = (next: SavedLine[]) => {
    setSaved(next);
    storeSavedLines(next);
  };

  const tree = useMemo(() => buildRepertoireTree(saved), [saved]);
  const { node, transposed } = useMemo((): { node: TreeNode; transposed: boolean } => {
    const resolved = resolveTreeNode(path, tree);
    // A line you played on the board that isn't in the library or your saved lines yet.
    return { node: resolved.node ?? makeNode('', path), transposed: resolved.transposed };
  }, [path, tree]);

  const { fen: boardFen, lastMove } = useMemo(() => replay(path), [path]);
  const boardKey = positionKey(boardFen);
  // The tree node may sit on another move order. Its name always applies; for the
  // info card, a named position reached by a different route is named too.
  const namedHere = node.opening ?? (path.length > 0 ? openingAtPosition(boardKey) : null);
  const lastMoveWhy = useMemo(
    () => (path.length > 0 ? explainMove(fenAfter(path.slice(0, -1)), path[path.length - 1]) : []),
    [path]
  );
  const yours = stats.byPosition.get(boardKey);
  const matchingSaved = saved.find((line) => line.moves.join(' ') === node.key);

  /** Your record after each next move, keyed by the move. Counted by position, so transpositions are included. */
  const childStats = useMemo(() => {
    const out = new Map<string, PathStats | undefined>();
    for (const child of node.children.values()) {
      const chess = new Chess(boardFen);
      try {
        chess.move(child.san);
        out.set(child.san, stats.byPosition.get(positionKey(chess.fen())));
      } catch {
        out.set(child.san, undefined);
      }
    }
    return out;
  }, [node, boardFen, stats]);

  const nextMoves = useMemo(
    () =>
      [...node.children.values()].sort((a, b) => {
        const ga = childStats.get(a.san)?.games ?? 0;
        const gb = childStats.get(b.san)?.games ?? 0;
        if (gb !== ga) return gb - ga;
        if (b.lineCount !== a.lineCount) return b.lineCount - a.lineCount;
        return a.san.localeCompare(b.san);
      }),
    [node, childStats]
  );

  const savedOpenings = useMemo(() => savedAsOpenings(saved), [saved]);
  /** Saved lines grouped under the opening they belong to, e.g. "Queen's Gambit Declined". */
  const savedByOpening = useMemo(() => {
    const groups = new Map<string, { eco: string; lines: SavedLine[] }>();
    for (const line of saved) {
      const deepest = openingsOnPath(line.moves).at(-1);
      const family = deepest ? deepest.name.split(':')[0] : 'Your own openings';
      const group = groups.get(family) ?? { eco: deepest?.eco ?? '', lines: [] };
      group.lines.push(line);
      groups.set(family, group);
    }
    return [...groups.entries()].sort((a, b) => a[1].eco.localeCompare(b[1].eco) || a[0].localeCompare(b[0]));
  }, [saved]);
  const searching = query.trim().length > 0 || playedOnly;
  const searchAll = useMemo(() => {
    if (!searching) return [];
    // Your saved lines are searched along with the library, and come first.
    const pool = [...savedOpenings, ...OPENING_LIBRARY];
    const found = searchLibrary(query, pool);
    const hits = [...found.filter((o) => o.savedId), ...found.filter((o) => !o.savedId)];
    if (!playedOnly) return hits;
    // Most-played first when you only want your own openings.
    return hits
      .filter((o) => (stats.byPosition.get(o.position)?.games ?? 0) > 0)
      .sort((a, b) => (stats.byPosition.get(b.position)?.games ?? 0) - (stats.byPosition.get(a.position)?.games ?? 0));
  }, [query, searching, playedOnly, stats, savedOpenings]);
  const hasGames = stats.byPosition.size > 0;

  const jumpTo = (moves: string[]) => {
    setQuery('');
    setPlayedOnly(false);
    setSearchShown(SEARCH_PAGE);
    setNotice(null);
    setPath(moves);
  };

  const onBoardMove = (from: string, to: string, promotion?: string) => {
    const san = sanForMove(boardFen, from, to, promotion);
    if (!san) return;
    setNotice(null);
    setPath([...path, san]);
  };

  const saveCurrentLine = () => {
    if (path.length === 0) return;
    if (matchingSaved) {
      setNotice(`Already saved as "${matchingSaved.name}".`);
      return;
    }
    const name = nameDraft.trim() || namedHere?.name || node.savedName || 'My line';
    updateSaved([...saved, { id: newId(), name: name.slice(0, 80), moves: path, createdAt: Date.now() }]);
    setNameDraft('');
    setNotice(`Saved as "${name.slice(0, 80)}".`);
  };

  const deleteLine = (id: string) => {
    updateSaved(saved.filter((line) => line.id !== id));
    setNotice(null);
  };

  const exportLines = () => {
    const blob = new Blob([JSON.stringify(saved, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-openings.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importLines = async (file: File) => {
    try {
      const parsed = parseSavedLines(JSON.parse(await file.text()));
      if (parsed.length === 0) {
        setNotice('No valid lines found in that file.');
        return;
      }
      const existing = new Set(saved.map((l) => l.moves.join(' ')));
      const fresh = parsed.filter((l) => !existing.has(l.moves.join(' ')));
      updateSaved([...saved, ...fresh.map((l) => ({ ...l, id: newId() }))]);
      setNotice(`Imported ${fresh.length} line${fresh.length === 1 ? '' : 's'}${parsed.length > fresh.length ? ` (${parsed.length - fresh.length} already there)` : ''}.`);
    } catch {
      setNotice('That file could not be read. Use a file made by Export.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchShown(SEARCH_PAGE);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchAll.length > 0) jumpTo(searchAll[0].moves);
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder="Name, ECO or moves: najdorf, qgd, B20, 1.e4 c5 2.Nf3"
            aria-label="Find an opening"
            className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
          />
        </div>
        {hasGames && (
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
            <input
              type="checkbox"
              checked={playedOnly}
              onChange={(e) => {
                setPlayedOnly(e.target.checked);
                setSearchShown(SEARCH_PAGE);
              }}
              className="accent-amber-700"
            />
            Only openings I've played
          </label>
        )}
      </div>

      {searching ? (
        <div className="space-y-2">
          {searchAll.length === 0 ? (
            <p className="rounded-xl border border-stone-200 bg-white p-3 text-sm text-stone-600">
              {playedOnly
                ? "None of your fetched games reached a named opening that matches."
                : 'No opening matches. Try part of a name (najdorf), an ECO code (B90) or the first moves (1.e4 c5).'}
            </p>
          ) : (
            <>
              <p className="text-xs text-stone-500">
                {searchAll.length} match{searchAll.length === 1 ? '' : 'es'}. Click one to open it{query.trim() ? ', or press Enter for the first' : ''}.
              </p>
              <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
                {searchAll.slice(0, searchShown).map((o: LibraryOpening) => {
                  const mine = stats.byPosition.get(o.position);
                  return (
                    <li key={o.savedId ? `saved-${o.savedId}` : `${o.eco}-${o.name}-${o.moves.join(' ')}`}>
                      <button type="button" onClick={() => jumpTo(o.moves)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-amber-50">
                        <span className="w-10 shrink-0 font-mono text-xs font-bold text-amber-800">{o.eco}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-stone-900">
                            {o.name}
                            {o.savedId && <YourLineTag />}
                          </span>
                          <span className="block truncate font-mono text-xs text-stone-500">{numberedMoves(o.moves)}</span>
                        </span>
                        {mine && (
                          <span className="shrink-0 rounded-md bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-700">
                            {mine.games} game{mine.games === 1 ? '' : 's'} · {recordText(mine)}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {searchAll.length > searchShown && (
                <button
                  type="button"
                  onClick={() => setSearchShown(searchShown + SEARCH_PAGE)}
                  className="w-full rounded-lg border border-stone-300 bg-white py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Show {Math.min(SEARCH_PAGE, searchAll.length - searchShown)} more ({searchAll.length - searchShown} left)
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,320px)_1fr]">
          <div>
            <div className="mx-auto w-full max-w-[320px]">
              <ChessBoard fen={boardFen} orientation={orientation} lastMove={lastMove} interactive onUserMove={onBoardMove} />
            </div>
            <p className="mt-1 text-center text-xs text-stone-500">Drag or click a piece to play a move. Arrow keys step back and forward.</p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex gap-1">
                <button type="button" onClick={goBack} disabled={ply === 0} aria-label="Back one move" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40">
                  <ChevronLeft className="h-3 w-3" /> Back
                </button>
                <button type="button" onClick={goForward} disabled={ply >= line.length} aria-label="Forward one move" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40">
                  Forward <ChevronRight className="h-3 w-3" />
                </button>
              </div>
              <div className="flex gap-1">
                <button type="button" onClick={() => setOrientation(orientation === 'w' ? 'b' : 'w')} aria-label="Flip board" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold">
                  <FlipVertical2 className="h-3 w-3" /> Flip
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLine([]);
                    setPly(0);
                    setOpenVariations(null);
                  }}
                  disabled={line.length === 0}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" /> Clear
                </button>
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap gap-1 text-xs">
              <button type="button" onClick={() => setPly(0)} className={`rounded-md px-2 py-1 font-semibold hover:bg-stone-200 ${ply === 0 ? 'bg-amber-100 text-amber-900' : 'bg-stone-100 text-stone-700'}`}>Start</button>
              {line.map((san, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setPly(i + 1)}
                  aria-current={i + 1 === ply ? 'step' : undefined}
                  className={`rounded-md px-2 py-1 font-mono hover:bg-stone-200 ${
                    i + 1 === ply ? 'bg-amber-100 font-bold text-amber-900' : i < ply ? 'bg-stone-100 text-stone-700' : 'bg-white text-stone-400 ring-1 ring-stone-200'
                  }`}
                >
                  {moveLabel(i, san)}
                </button>
              ))}
            </div>
            {lastMoveWhy.length > 0 && (
              <p className="text-sm text-stone-700">
                <strong>{moveLabel(path.length - 1, path[path.length - 1])}:</strong> {lastMoveWhy.join('. ')}.
              </p>
            )}

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              {namedHere ? (
                <>
                  <p className="text-xs font-bold uppercase tracking-wide text-amber-800">{namedHere.eco}</p>
                  <p className="text-base font-bold text-stone-900">{namedHere.name}</p>
                  {namedHere.moves.join(' ') !== path.join(' ') && (
                    <p className="mt-1 text-xs text-stone-600">
                      Same position by a different move order. The usual order is{' '}
                      <span className="font-mono">{numberedMoves(namedHere.moves)}</span>.
                    </p>
                  )}
                </>
              ) : node.savedName ? (
                <p className="text-base font-bold text-stone-900">{node.savedName}</p>
              ) : node.label && path.length > 0 ? (
                <>
                  <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Inside</p>
                  <p className="text-base font-bold text-stone-900">{node.label}</p>
                  <p className="mt-1 text-xs text-stone-500">
                    No line ends exactly here{transposed ? ' (reached by a different move order)' : ''}. Pick a move below to go deeper.
                  </p>
                </>
              ) : (
                <p className="text-sm font-semibold text-stone-700">
                  {path.length === 0 ? 'Play a first move, or pick one below.' : 'No named opening here. This is your own line.'}
                </p>
              )}
              {path.length > 0 && (
                <p className="mt-2 text-sm text-stone-700">
                  {yours
                    ? `You reached this position in ${yours.games} game${yours.games === 1 ? '' : 's'} (${recordText(yours)}).`
                    : "You haven't reached this position in your fetched games."}
                </p>
              )}
            </div>

            {path.length > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                {matchingSaved ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm text-emerald-900">
                      Saved as <strong>{matchingSaved.name}</strong>
                    </p>
                    <button type="button" onClick={() => deleteLine(matchingSaved.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline">
                      <Trash2 className="h-3 w-3" /> Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder={namedHere?.name ?? 'Name this line (optional)'}
                      className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
                    />
                    <button type="button" onClick={saveCurrentLine} className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800">
                      <Save className="h-4 w-4" /> Save this line
                    </button>
                  </div>
                )}
                {notice && <p className="mt-2 text-xs text-emerald-900">{notice}</p>}
              </div>
            )}

            {nextMoves.length === 0 ? (
              <p className="text-sm text-stone-600">Nothing further is listed from here. Play a move on the board to add your own.</p>
            ) : (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-stone-500">Next moves</p>
                <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
                  {nextMoves.map((child) => {
                    const mine = childStats.get(child.san);
                    const hint = explainMove(boardFen, child.san)[0];
                    // Your saved lines first, then the library lines by name.
                    const variations = [...child.lines.values()].sort(
                      (a, b) =>
                        Number(!!b.savedId) - Number(!!a.savedId) ||
                        shortVariationName(a.name, node.label).localeCompare(shortVariationName(b.name, node.label))
                    );
                    const savedHere = variations.filter((v) => v.savedId).length;
                    const expanded = openVariations === child.key;
                    return (
                      <li key={child.key}>
                        <button type="button" onClick={() => setPath([...path, child.san])} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-amber-50">
                          <span className="w-16 shrink-0 font-mono text-sm font-bold text-stone-900">{moveLabel(path.length, child.san)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-stone-800">
                              {child.opening?.name ??
                                child.savedName ??
                                (child.label
                                  ? shortVariationName(child.label, node.label)
                                  : child.lineCount > 0
                                  ? `${child.lineCount} named line${child.lineCount === 1 ? '' : 's'}`
                                  : 'Your own moves')}
                            </span>
                            {hint && <span className="block text-xs text-stone-500">{hint}</span>}
                            {child.mine && <span className="block text-xs font-semibold text-emerald-700">Your line</span>}
                          </span>
                          {mine ? (
                            <span className="shrink-0 rounded-md bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-700">{mine.games} game{mine.games === 1 ? '' : 's'} · {recordText(mine)}</span>
                          ) : (
                            <span className="shrink-0 text-xs text-stone-400">not in your games</span>
                          )}
                        </button>
                        {savedHere > 0 && !expanded && (
                          // Your own lines through this move are always shown, without opening the full list.
                          <ul className="mx-3 mb-2 space-y-0.5 rounded-lg border-l-2 border-emerald-400 bg-emerald-50/60 text-xs">
                            {variations
                              .filter((v) => v.savedId)
                              .map((line) => {
                                const rest = line.moves.slice(child.path.length);
                                return (
                                  <li key={`saved-${line.savedId}`}>
                                    <button
                                      type="button"
                                      onClick={() => setPath([...path, child.san, ...rest])}
                                      className="block w-full px-2 py-1 text-left hover:bg-emerald-100"
                                    >
                                      <span className="block font-semibold text-stone-800">
                                        {shortVariationName(line.name, node.label?.split(':')[0] ?? null)}
                                        <YourLineTag />
                                      </span>
                                      <span className="block truncate font-mono text-[11px] text-stone-600">
                                        {rest.map((san, i) => moveLabel(path.length + 1 + i, san)).join(' ') || 'ends here'}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })}
                          </ul>
                        )}
                        {variations.length > 1 && (
                          <div className="px-3 pb-2">
                            <button
                              type="button"
                              onClick={() => setOpenVariations(expanded ? null : child.key)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline"
                            >
                              <ChevronDown className={`h-3 w-3 transition ${expanded ? 'rotate-180' : ''}`} />
                              {expanded ? 'Hide' : 'Show all'} {variations.length} lines
                              {savedHere > 0 && <span className="font-normal text-emerald-700">(incl. {savedHere} of yours)</span>}
                            </button>
                            {expanded && (
                              <ul className="mt-1 max-h-72 divide-y divide-stone-200 overflow-y-auto rounded-lg bg-stone-50 text-xs">
                                {variations.map((line) => {
                                  // Continue from your own moves, even if the tree's line used another order.
                                  const rest = line.moves.slice(child.path.length);
                                  const continuation = rest.map((san, i) => moveLabel(path.length + 1 + i, san)).join(' ');
                                  return (
                                    <li key={line.savedId ? `saved-${line.savedId}` : line.moves.join(' ')} className={line.savedId ? 'bg-emerald-50/60' : ''}>
                                      <button
                                        type="button"
                                        onClick={() => setPath([...path, child.san, ...rest])}
                                        className="block w-full px-2 py-1.5 text-left hover:bg-amber-50"
                                      >
                                        <span className="block font-semibold text-stone-800">
                                          {shortVariationName(line.name, node.label)}
                                          {line.savedId && <YourLineTag />}
                                        </span>
                                        <span className="block font-mono text-[11px] text-stone-600">
                                          {continuation || 'ends here'}
                                        </span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-stone-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-stone-900">My saved lines ({saved.length})</p>
          <div className="flex gap-2">
            <button type="button" onClick={exportLines} disabled={saved.length === 0} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2 py-1 text-xs font-semibold disabled:opacity-40">
              <Download className="h-3 w-3" /> Export
            </button>
            <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2 py-1 text-xs font-semibold">
              <Upload className="h-3 w-3" /> Import
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importLines(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>
        {saved.length === 0 ? (
          <p className="text-sm text-stone-600">Play a line on the board, then press "Save this line". Saved lines stay in this browser. Use Export to keep a backup.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-stone-500">
              Your lines also appear inside their opening above, in green under the move they go through. Here you can delete, export or import them.
            </p>
            {savedByOpening.map(([family, group]) => (
              <div key={family}>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-amber-800">
                  {group.eco && <span className="mr-1 font-mono">{group.eco.slice(0, 1)}</span>}
                  {family} ({group.lines.length})
                </p>
                <ul className="divide-y divide-stone-200 border-l-2 border-amber-200 pl-3">
                  {group.lines.map((line) => (
                    <li key={line.id} className="flex items-center gap-3 py-2">
                      <button type="button" onClick={() => jumpTo(line.moves)} className="min-w-0 flex-1 text-left hover:text-amber-800">
                        <span className="block truncate text-sm font-semibold text-stone-900">{shortVariationName(line.name, family)}</span>
                        <span className="block truncate text-xs text-stone-500">{numberedMoves(line.moves)}</span>
                      </button>
                      <button type="button" onClick={() => deleteLine(line.id)} aria-label={`Delete ${line.name}`} className="text-stone-400 hover:text-rose-700">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { Chess } from 'chess.js';
import type { ExplorerStats, LibraryOpening } from '../analysis/openingExplorer';
import { searchLibrary } from '../analysis/openingExplorer';
import { ChessBoard } from './ChessBoard';

const PAGE_SIZE = 60;

function fenAfter(moves: string[], count: number): string {
  const chess = new Chess();
  for (const san of moves.slice(0, count)) chess.move(san);
  return chess.fen();
}

interface OpeningExplorerProps {
  stats: ExplorerStats;
}

export const OpeningExplorer: React.FC<OpeningExplorerProps> = ({ stats }) => {
  const [query, setQuery] = useState('');
  const [playedOnly, setPlayedOnly] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<LibraryOpening | null>(null);
  const [step, setStep] = useState(0);

  const results = useMemo(() => {
    let list = searchLibrary(query);
    if (playedOnly) list = list.filter((o) => stats.played.has(o.moves.join(' ')));
    return list;
  }, [query, playedOnly, stats]);

  const select = (opening: LibraryOpening) => {
    setSelected(opening);
    setStep(opening.moves.length);
  };

  const boardFen = selected ? fenAfter(selected.moves, step) : null;
  const lastSan = selected && step > 0 ? selected.moves[step - 1] : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE_SIZE);
          }}
          placeholder="Search by name, ECO code (e.g. B20) or moves (e.g. e4 c5)"
          className="w-full flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
        />
        <label className="inline-flex items-center gap-2 whitespace-nowrap text-sm text-stone-700">
          <input
            type="checkbox"
            checked={playedOnly}
            onChange={(e) => {
              setPlayedOnly(e.target.checked);
              setShown(PAGE_SIZE);
            }}
          />
          Only openings I've played ({stats.played.size})
        </label>
      </div>

      {selected && boardFen && (
        <div className="grid gap-4 rounded-xl border border-stone-200 bg-stone-50 p-4 sm:grid-cols-[minmax(0,260px)_1fr]">
          <div className="mx-auto w-full max-w-[260px]">
            <ChessBoard fen={boardFen} lastMove={null} interactive={false} />
            <div className="mt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={step === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40"
              >
                <ChevronLeft className="h-3 w-3" /> Back
              </button>
              <span className="text-xs text-stone-500">
                Move {step} of {selected.moves.length}
              </span>
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(selected.moves.length, s + 1))}
                disabled={step === selected.moves.length}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-40"
              >
                Next <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-800">{selected.eco}</p>
            <h4 className="text-lg font-bold text-stone-900">{selected.name}</h4>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">
              {selected.moves.map((san, i) => (
                <span
                  key={i}
                  className={`mr-1 whitespace-nowrap ${i + 1 === step ? 'font-bold text-amber-800' : ''}`}
                >
                  {i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}
                  {san}
                </span>
              ))}
            </p>
            {lastSan && <p className="mt-2 text-xs text-stone-500">Last move: {lastSan}</p>}
            <StatsLine stats={stats} opening={selected} />
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="mt-3 text-xs font-semibold text-stone-600 underline"
            >
              Close
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-stone-500">
        Showing {Math.min(shown, results.length)} of {results.length} openings
      </p>
      <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
        {results.slice(0, shown).map((opening) => {
          const played = stats.played.get(opening.moves.join(' '));
          return (
            <li key={`${opening.eco}-${opening.name}-${opening.moves.join(' ')}`}>
              <button
                type="button"
                onClick={() => select(opening)}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-amber-50"
              >
                <span className="w-10 shrink-0 font-mono text-xs font-bold text-amber-800">{opening.eco}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-stone-900">{opening.name}</span>
                  <span className="block truncate text-xs text-stone-500">{opening.moves.join(' ')}</span>
                </span>
                {played ? (
                  <span className="shrink-0 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                    {played.games} game{played.games === 1 ? '' : 's'}
                  </span>
                ) : (
                  <BookOpen className="h-4 w-4 shrink-0 text-stone-300" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {results.length > shown && (
        <button
          type="button"
          onClick={() => setShown((s) => s + PAGE_SIZE)}
          className="w-full rounded-lg border border-stone-300 bg-white py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
        >
          Show more
        </button>
      )}
    </div>
  );
};

const StatsLine: React.FC<{ stats: ExplorerStats; opening: LibraryOpening }> = ({ stats, opening }) => {
  const played = stats.played.get(opening.moves.join(' '));
  if (!played) {
    return <p className="mt-3 text-sm text-stone-500">You haven't played this line in your fetched games.</p>;
  }
  return (
    <p className="mt-3 text-sm text-stone-700">
      You played this line in <strong>{played.games}</strong> game{played.games === 1 ? '' : 's'}:{' '}
      {played.wins} win{played.wins === 1 ? '' : 's'}, {played.draws} draw{played.draws === 1 ? '' : 's'},{' '}
      {played.losses} loss{played.losses === 1 ? '' : 'es'}.
    </p>
  );
};

import React from 'react';
import { ChessBoard } from './ChessBoard';
import type { BeatMeItem } from '../analysis/openingExplorer';

interface BeatMeReportProps {
  items: BeatMeItem[];
  totalAnalyzed: number;
  onOpenGame: (gameId: string) => void;
}

export const BeatMeReport: React.FC<BeatMeReportProps> = ({ items, totalAnalyzed, onOpenGame }) => {
  if (totalAnalyzed === 0) {
    return (
      <p className="text-sm text-stone-600">
        Analyze some games first. This report uses the engine's move ratings to find the moves that beat you.
      </p>
    );
  }
  if (items.length === 0) {
    return (
      <p className="text-sm text-stone-600">
        No repeated patterns yet. A move appears here when your opponent plays the engine's best move and you
        answer with a mistake or blunder.
      </p>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <li key={item.key} className="rounded-xl border border-stone-200 bg-white p-3">
          <div className="flex gap-3">
            <div className="w-24 shrink-0">
              <ChessBoard fen={item.fenBefore} orientation={item.userColor} interactive={false} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
                {item.eco} · {item.openingName}
              </p>
              <p className="mt-1 text-sm text-stone-900">
                They play <strong>{item.opponentSan}</strong>
                <span className="text-stone-500"> ({item.opponentQuality})</span>
              </p>
              <p className="text-sm text-stone-700">
                You reply <strong className="text-rose-700">{item.yourSan}</strong> ({item.yourSeverity})
              </p>
              <p className="text-sm text-stone-700">
                Better: <strong className="text-emerald-700">{item.bestSan}</strong>
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Happened in {item.count} game{item.count === 1 ? '' : 's'}
              </p>
              <button
                type="button"
                onClick={() => onOpenGame(item.gameIds[0])}
                className="mt-2 text-xs font-semibold text-amber-800 underline"
              >
                Open a game
              </button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};

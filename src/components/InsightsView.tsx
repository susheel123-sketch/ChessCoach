import React, { Suspense, lazy } from 'react';
import { BookOpen, Cpu, Layers, Target, TrendingDown } from 'lucide-react';
import type { CrossGameInsights } from '../analysis/gameRunner';
import type { BeatMeItem, ExplorerStats } from '../analysis/openingStats';
import { BeatMeReport } from './BeatMeReport';

// The explorer carries the full opening list (about 3,900 lines), so it loads
// in its own file, only when this tab is opened.
const OpeningExplorer = lazy(() => import('./OpeningExplorer').then((m) => ({ default: m.OpeningExplorer })));

interface InsightsViewProps {
  insights: CrossGameInsights;
  totalGamesFetched: number;
  isAnalyzing: boolean;
  onAnalyzeAll: () => void;
  onOpenGame: (gameId: string) => void;
  onStartPractice: () => void;
  explorer: ExplorerStats;
  beatMeItems: BeatMeItem[];
  analyzedCount: number;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  insights,
  totalGamesFetched,
  isAnalyzing,
  onAnalyzeAll,
  onOpenGame,
  onStartPractice,
  explorer,
  beatMeItems,
  analyzedCount,
}) => {
  if (totalGamesFetched === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <p className="text-sm text-stone-600">
          Fetch your games first to see mistake summaries by phase, mistake type, and your opening report.
        </p>
      </div>
    );
  }

  const maxPhaseMistakes = Math.max(
    1,
    ...insights.byPhase.map((p) => p.totalMistakes)
  );
  const maxCategoryCount = Math.max(
    1,
    ...insights.byCategory.map((c) => c.count)
  );

  // Weakest openings: played at least 1 game, sorted by lowest winRate then highest losses
  const troubleOpenings = [...insights.openings]
    .filter((o) => o.losses > 0)
    .sort((a, b) => a.winRate - b.winRate || b.losses - a.losses)
    .slice(0, 3);

  const topPhase = [...insights.byPhase].sort(
    (a, b) => b.totalMistakes - a.totalMistakes
  )[0];
  const topCategory = insights.byCategory[0];

  return (
    <div className="space-y-5">
      {/* Banner if not all games analyzed yet */}
      {insights.analyzedCount < totalGamesFetched && (
        <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-emerald-950">
              {insights.analyzedCount} of {totalGamesFetched} games analyzed
            </p>
            <p className="text-xs text-emerald-800">
              Opening win/loss stats include all {totalGamesFetched} games; mistake phase & type stats grow as games finish analyzing.
            </p>
          </div>
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onAnalyzeAll}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Cpu className="h-3.5 w-3.5" />
            {isAnalyzing ? 'Analyzing...' : 'Analyze Remaining Games'}
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <span className="text-xs font-medium text-stone-500">Analyzed Games</span>
          <div className="mt-1 text-2xl font-extrabold text-stone-900">
            {insights.analyzedCount}
            <span className="text-sm font-medium text-stone-400">/{totalGamesFetched}</span>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <span className="text-xs font-medium text-stone-500">Avg Accuracy</span>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700">
            {insights.analyzedCount > 0 ? `${insights.avgAccuracy}%` : '—'}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <span className="text-xs font-medium text-stone-500">Biggest Leak Phase</span>
          <div className="mt-1 text-lg font-extrabold text-stone-900">
            {insights.totalUserMistakes > 0 ? topPhase.label : '—'}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <span className="text-xs font-medium text-stone-500">Most Common Type</span>
          <div className="mt-1 text-base font-extrabold leading-snug text-stone-900 sm:text-lg">
            {insights.totalUserMistakes > 0 && topCategory.count > 0
              ? topCategory.label
              : '—'}
          </div>
        </div>
      </div>

      {/* Phase & Category Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* By Game Phase */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Layers className="h-4 w-4 text-emerald-700" />
              Mistakes by Game Phase
            </h3>
            <span className="text-xs text-stone-400">
              {insights.totalUserMistakes} total
            </span>
          </div>

          {insights.analyzedCount === 0 ? (
            <p className="mt-4 text-xs text-stone-500">
              Analyze at least one game to see your phase breakdown.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {insights.byPhase.map((p) => {
                const widthPct = Math.round((p.totalMistakes / maxPhaseMistakes) * 100);
                const mistakeRate =
                  p.userMovesCount > 0
                    ? Math.round((p.totalMistakes / p.userMovesCount) * 100)
                    : 0;
                return (
                  <div key={p.phase} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-stone-800">{p.label}</span>
                      <span className="text-stone-500">
                        <strong className="text-stone-900">{p.totalMistakes}</strong>{' '}
                        mistake{p.totalMistakes === 1 ? '' : 's'} ({mistakeRate}% of moves)
                      </span>
                    </div>
                    <div className="flex h-3 w-full overflow-hidden rounded-full bg-stone-100">
                      {p.totalMistakes > 0 && (
                        <div
                          className="flex h-full overflow-hidden rounded-full transition-all"
                          style={{ width: `${Math.max(widthPct, 6)}%` }}
                        >
                          {p.blunder > 0 && (
                            <div
                              className="bg-rose-500"
                              style={{ width: `${(p.blunder / p.totalMistakes) * 100}%` }}
                              title={`${p.blunder} blunders`}
                            />
                          )}
                          {p.mistake > 0 && (
                            <div
                              className="bg-amber-400"
                              style={{ width: `${(p.mistake / p.totalMistakes) * 100}%` }}
                              title={`${p.mistake} mistakes`}
                            />
                          )}
                          {p.inaccuracy > 0 && (
                            <div
                              className="bg-sky-400"
                              style={{ width: `${(p.inaccuracy / p.totalMistakes) * 100}%` }}
                              title={`${p.inaccuracy} inaccuracies`}
                            />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-3 text-[11px] text-stone-500">
                      <span className="text-rose-700">{p.blunder} blunders</span>
                      <span className="text-amber-700">{p.mistake} mistakes</span>
                      <span className="text-sky-700">{p.inaccuracy} inaccuracies</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* By Mistake Type */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Target className="h-4 w-4 text-emerald-700" />
              Mistakes by Type
            </h3>
            {insights.puzzles.length > 0 && (
              <button
                type="button"
                onClick={onStartPractice}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Practice all ({insights.puzzles.length}) →
              </button>
            )}
          </div>

          {insights.analyzedCount === 0 ? (
            <p className="mt-4 text-xs text-stone-500">
              Analyze at least one game to classify hanging pieces, missed tactics, and bad trades.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {insights.byCategory.map((c) => {
                const pct = Math.round((c.count / maxCategoryCount) * 100);
                return (
                  <div key={c.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-800">{c.label}</span>
                      <span className="font-bold tabular-nums text-stone-900">
                        {c.count}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all"
                        style={{ width: `${c.count > 0 ? Math.max(pct, 4) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Opening Report */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <BookOpen className="h-4 w-4 text-emerald-700" />
              Opening Report
            </h3>
            <p className="text-xs text-stone-500">
              Which openings you play most and where you lose.
            </p>
          </div>
        </div>

        {/* Where You Lose Most Highlight */}
        {troubleOpenings.length > 0 && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/60 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-rose-800">
              <TrendingDown className="h-3.5 w-3.5" />
              Where You Lose Most
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {troubleOpenings.map((op) => (
                <div
                  key={op.key}
                  className="flex flex-col justify-between rounded-xl border border-rose-200/80 bg-white p-3"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2.5 w-2.5 rounded-full border border-stone-400 ${
                          op.color === 'w' ? 'bg-white' : 'bg-stone-900'
                        }`}
                      />
                      <span className="text-xs font-bold text-stone-900 line-clamp-1">
                        {op.openingName}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {op.losses} loss{op.losses === 1 ? '' : 'es'} in {op.games} game
                      {op.games === 1 ? '' : 's'} · {op.winRate}% win rate
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenGame(op.gameIds[0])}
                    className="mt-2 self-start text-xs font-semibold text-rose-700 hover:underline"
                  >
                    Inspect game →
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Full Opening Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                <th className="py-2 pr-3">Opening</th>
                <th className="px-2 py-2">Color</th>
                <th className="px-2 py-2">Games</th>
                <th className="px-2 py-2">W / D / L</th>
                <th className="px-2 py-2">Win Rate</th>
                <th className="px-2 py-2">Avg Opening Mistakes</th>
                <th className="py-2 pl-2 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {insights.openings.map((op) => (
                <tr key={op.key} className="hover:bg-stone-50">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-stone-900">{op.openingName}</div>
                    <div className="text-[11px] text-stone-400">{op.eco}</div>
                  </td>
                  <td className="px-2 py-2.5">
                    <span className="inline-flex items-center gap-1.5 font-medium text-stone-700">
                      <span
                        className={`h-2.5 w-2.5 rounded-full border border-stone-400 ${
                          op.color === 'w' ? 'bg-white' : 'bg-stone-900'
                        }`}
                      />
                      {op.color === 'w' ? 'White' : 'Black'}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 font-bold tabular-nums text-stone-800">
                    {op.games}
                  </td>
                  <td className="px-2 py-2.5 tabular-nums">
                    <span className="font-semibold text-emerald-700">{op.wins}</span> /{' '}
                    <span className="text-stone-500">{op.draws}</span> /{' '}
                    <span className="font-semibold text-rose-700">{op.losses}</span>
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-16 overflow-hidden rounded-full bg-stone-200">
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${op.winRate}%` }}
                        />
                      </div>
                      <span className="font-bold tabular-nums text-stone-800">
                        {op.winRate}%
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-2.5 tabular-nums text-stone-600">
                    {op.analyzedGames > 0 ? op.avgOpeningMistakes : '—'}
                  </td>
                  <td className="py-2.5 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenGame(op.gameIds[0])}
                      className="rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h3 className="mb-1 flex items-center gap-2 text-base font-bold text-stone-900">
          <Target className="h-4 w-4 text-rose-700" />
          Moves that beat you
        </h3>
        <p className="mb-4 text-xs text-stone-500">
          Strong moves your opponents played right before you went wrong, grouped by position.
        </p>
        <BeatMeReport items={beatMeItems} totalAnalyzed={analyzedCount} onOpenGame={onOpenGame} />
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h3 className="mb-1 flex items-center gap-2 text-base font-bold text-stone-900">
          <BookOpen className="h-4 w-4 text-amber-800" />
          Opening Explorer
        </h3>
        <p className="mb-4 text-xs text-stone-500">
          Every named opening from the Lichess opening list (CC0). Openings you've played are marked.
        </p>
        <Suspense fallback={<p className="text-sm text-stone-500">Loading the opening list…</p>}>
          <OpeningExplorer stats={explorer} />
        </Suspense>
      </section>
    </div>
  );
};

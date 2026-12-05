import React from 'react';
import {
  Calendar,
  Cpu,
  ExternalLink,
  Filter,
  Loader2,
  Play,
  Search,
  Sparkles,
  Square,
  Zap,
} from 'lucide-react';
import type {
  AnalyzedGame,
  ColorFilter,
  FetchFilter,
  GameRecord,
  Platform,
  TimeControl,
} from '../types/chess';

interface GamesSectionProps {
  filter: FetchFilter;
  onChangeFilter: (next: FetchFilter) => void;
  onFetchGames: () => void;
  onLoadSampleGames: () => void;
  isFetching: boolean;
  fetchError: string | null;
  games: GameRecord[];
  analyzedMap: Record<string, AnalyzedGame>;
  depth: number;
  onChangeDepth: (d: number) => void;
  isAnalyzing: boolean;
  analysisProgress: {
    currentGameIndex: number;
    totalGames: number;
    currentGameTitle: string;
    ply: number;
    totalPlies: number;
  } | null;
  onAnalyzeAll: () => void;
  onAnalyzeSingle: (game: GameRecord) => void;
  onCancelAnalysis: () => void;
  onOpenReview: (gameId: string) => void;
}

const TIME_CONTROLS: Array<{ id: TimeControl; label: string }> = [
  { id: 'bullet', label: 'Bullet' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'rapid', label: 'Rapid' },
];

export const GamesSection: React.FC<GamesSectionProps> = ({
  filter,
  onChangeFilter,
  onFetchGames,
  onLoadSampleGames,
  isFetching,
  fetchError,
  games,
  analyzedMap,
  depth,
  onChangeDepth,
  isAnalyzing,
  analysisProgress,
  onAnalyzeAll,
  onAnalyzeSingle,
  onCancelAnalysis,
  onOpenReview,
}) => {
  const toggleTimeControl = (tc: TimeControl) => {
    const exists = filter.timeControls.includes(tc);
    const next = exists
      ? filter.timeControls.filter((x) => x !== tc)
      : [...filter.timeControls, tc];
    onChangeFilter({ ...filter, timeControls: next });
  };

  const unanalyzedCount = games.filter((g) => !analyzedMap[g.id]).length;

  return (
    <div className="space-y-5">
      {/* Search & Filters Card */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-stone-900">Import your recent games</h2>
            <p className="mt-0.5 text-sm text-stone-500">
              Uses public Chess.com and Lichess APIs — no login or password needed.
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadSampleGames}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-100 sm:self-auto"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            Try with demo games
          </button>
        </div>

        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onFetchGames();
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            {/* Platform Selector */}
            <div className="sm:col-span-4">
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Platform
              </label>
              <div className="grid grid-cols-2 rounded-xl border border-stone-200 bg-stone-100 p-1">
                {(
                  [
                    { id: 'chesscom', label: 'Chess.com' },
                    { id: 'lichess', label: 'Lichess' },
                  ] as Array<{ id: Platform; label: string }>
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onChangeFilter({ ...filter, platform: p.id })}
                    className={`rounded-lg py-2 text-sm font-semibold transition ${
                      filter.platform === p.id
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Username */}
            <div className="sm:col-span-5">
              <label
                htmlFor="username-input"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-500"
              >
                Username
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  id="username-input"
                  type="text"
                  value={filter.username}
                  onChange={(e) => onChangeFilter({ ...filter, username: e.target.value })}
                  placeholder={
                    filter.platform === 'chesscom' ? 'e.g. Hikaru or your handle' : 'e.g. DrNykterstein'
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pr-3 pl-9 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
                />
              </div>
            </div>

            {/* Fetch button */}
            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={isFetching || !filter.username.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-50"
              >
                {isFetching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Fetching...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    Fetch Games
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Filters Row */}
          <div className="grid grid-cols-1 gap-3 border-t border-stone-100 pt-3.5 sm:grid-cols-12">
            {/* Time Control */}
            <div className="sm:col-span-4">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <Zap className="h-3 w-3" /> Time control
              </span>
              <div className="flex flex-wrap gap-1.5">
                {TIME_CONTROLS.map((tc) => {
                  const active = filter.timeControls.includes(tc.id);
                  return (
                    <button
                      key={tc.id}
                      type="button"
                      onClick={() => toggleTimeControl(tc.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                      }`}
                    >
                      {tc.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Filter */}
            <div className="sm:col-span-3">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <Filter className="h-3 w-3" /> Color
              </span>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'white', label: 'White' },
                    { id: 'black', label: 'Black' },
                  ] as Array<{ id: ColorFilter; label: string }>
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onChangeFilter({ ...filter, color: c.id })}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      filter.color === c.id
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Date Range */}
            <div className="sm:col-span-3">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <Calendar className="h-3 w-3" /> Date range
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  aria-label="From date"
                  value={filter.dateFrom}
                  onChange={(e) => onChangeFilter({ ...filter, dateFrom: e.target.value })}
                  className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-xs text-stone-700 focus:border-emerald-600 focus:outline-none"
                />
                <input
                  type="date"
                  aria-label="To date"
                  value={filter.dateTo}
                  onChange={(e) => onChangeFilter({ ...filter, dateTo: e.target.value })}
                  className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-xs text-stone-700 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Limit */}
            <div className="sm:col-span-2">
              <label
                htmlFor="limit-select"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-500"
              >
                Max games
              </label>
              <select
                id="limit-select"
                value={filter.limit}
                onChange={(e) => onChangeFilter({ ...filter, limit: Number(e.target.value) })}
                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 focus:border-emerald-600 focus:outline-none"
              >
                <option value={5}>5 games</option>
                <option value={10}>10 games</option>
                <option value={20}>20 games</option>
                <option value={40}>40 games</option>
              </select>
            </div>
          </div>
        </form>

        {fetchError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {fetchError}
          </div>
        )}
      </section>

      {/* Games List & Browser Stockfish Runner */}
      {games.length > 0 && (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-6">
          <div className="flex flex-col gap-3 border-b border-stone-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-bold text-stone-900">
                Fetched Games ({games.length})
              </h3>
              <p className="text-xs text-stone-500">
                {games.length - unanalyzedCount} analyzed in browser · Stockfish 19 WASM runs locally at zero cost
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-stone-600">
                <span>Depth:</span>
                <select
                  value={depth}
                  disabled={isAnalyzing}
                  onChange={(e) => onChangeDepth(Number(e.target.value))}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-semibold text-stone-800"
                >
                  <option value={9}>Fast (9)</option>
                  <option value={11}>Balanced (11)</option>
                  <option value={13}>Deep (13)</option>
                </select>
              </label>

              {isAnalyzing ? (
                <button
                  type="button"
                  onClick={onCancelAnalysis}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop Analysis
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onAnalyzeAll}
                  disabled={unanalyzedCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-40"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {unanalyzedCount === 0
                    ? 'All Games Analyzed'
                    : `Analyze ${unanalyzedCount} Game${unanalyzedCount > 1 ? 's' : ''}`}
                </button>
              )}
            </div>
          </div>

          {/* Live Stockfish Progress Bar */}
          {isAnalyzing && analysisProgress && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-900">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
                  Analyzing game {analysisProgress.currentGameIndex} of{' '}
                  {analysisProgress.totalGames}: {analysisProgress.currentGameTitle}
                </span>
                <span className="tabular-nums">
                  Move {analysisProgress.ply}/{analysisProgress.totalPlies}
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-emerald-200/70">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                  style={{
                    width: `${
                      analysisProgress.totalPlies > 0
                        ? Math.round((analysisProgress.ply / analysisProgress.totalPlies) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Game Cards */}
          <div className="mt-4 divide-y divide-stone-100">
            {games.map((game) => {
              const analysis = analyzedMap[game.id];
              const opp = game.userColor === 'w' ? game.black : game.white;
              const user = game.userColor === 'w' ? game.white : game.black;

              const resultBadge =
                game.result === 'win'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : game.result === 'draw'
                  ? 'bg-stone-100 text-stone-700 border-stone-200'
                  : 'bg-rose-100 text-rose-800 border-rose-200';

              return (
                <div
                  key={game.id}
                  className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-block h-3 w-3 rounded-full border border-stone-400 ${
                          game.userColor === 'w' ? 'bg-white' : 'bg-stone-900'
                        }`}
                        title={`You played ${game.userColor === 'w' ? 'White' : 'Black'}`}
                      />
                      <span className="truncate text-sm font-bold text-stone-900">
                        vs {opp.username}
                        {opp.rating ? ` (${opp.rating})` : ''}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase ${resultBadge}`}
                      >
                        {game.result}
                      </span>
                      <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium capitalize text-stone-600">
                        {game.timeControl}
                      </span>
                      <span className="text-xs text-stone-400">{game.dateISO}</span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                      <span className="font-medium text-stone-700">{game.openingName}</span>
                      <span>
                        {user.rating ? `You: ${user.rating} · ` : ''}
                        {game.moveCount} moves
                      </span>
                      <a
                        href={game.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-stone-400 hover:text-stone-700"
                      >
                        Source <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  {/* Right side: Mistake counts + Action */}
                  <div className="flex flex-wrap items-center gap-2">
                    {analysis ? (
                      <>
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="rounded-md bg-stone-100 px-2 py-1 font-semibold text-stone-700">
                            {analysis.accuracy}% acc
                          </span>
                          {analysis.counts.blunder > 0 && (
                            <span className="rounded-md bg-rose-100 px-2 py-1 font-bold text-rose-800">
                              {analysis.counts.blunder} ??
                            </span>
                          )}
                          {analysis.counts.mistake > 0 && (
                            <span className="rounded-md bg-amber-100 px-2 py-1 font-bold text-amber-800">
                              {analysis.counts.mistake} ?
                            </span>
                          )}
                          {analysis.counts.inaccuracy > 0 && (
                            <span className="rounded-md bg-sky-100 px-2 py-1 font-bold text-sky-800">
                              {analysis.counts.inaccuracy} ?!
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenReview(game.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Review
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => onAnalyzeSingle(game)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-40"
                        >
                          <Cpu className="h-3.5 w-3.5 text-emerald-700" />
                          Analyze
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenReview(game.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
                        >
                          View Board
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

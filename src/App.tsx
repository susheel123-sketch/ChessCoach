import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bot,
  Crown,
  Dumbbell,
  Gamepad2,
  ListChecks,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Color } from 'chess.js';
import { analyzeGame, buildCrossGameInsights } from './analysis/gameRunner';
import { buildBeatMeReport, buildExplorerStats } from './analysis/openingExplorer';
import { getSharedEngine } from './engine/stockfishEngine';
import { fetchPlayerGames } from './services/gameFetcher';
import { SAMPLE_GAMES, SAMPLE_USERNAME } from './data/sampleGames';
import {
  loadAllCachedAnalyses,
  loadSavedDepth,
  loadSavedGames,
  saveDepth,
  saveGames,
  loadSolvedPuzzleIds,
  saveCachedAnalysis,
  initAnalysisStore,
} from './storage/analysisCache';
import { loadReviewMap, recordAnswer, saveReviewMap, type ReviewMap } from './storage/puzzleReview';
import type { AnalyzedGame, FetchFilter, GameRecord } from './types/chess';
import {
  loadBoardTheme,
  saveBoardTheme,
  type BoardThemeId,
} from './components/boardThemes';
import {
  isSoundEnabled,
  playChessSound,
  preloadChessSounds,
  setSoundEnabled as persistSoundEnabled,
} from './utils/soundEffects';
import { GamesSection } from './components/GamesSection';
import { GameReviewView } from './components/GameReviewView';
import { InsightsView } from './components/InsightsView';
import { PuzzleTrainerView } from './components/PuzzleTrainerView';
import { ThemeTrainer } from './components/ThemeTrainer';
import { PlayBotView, type BotStartPosition } from './components/PlayBotView';

type TabId = 'games' | 'review' | 'insights' | 'practice' | 'bot';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('games');
  const [filter, setFilter] = useState<FetchFilter>({
    username: '',
    platform: 'chesscom',
    timeControls: ['bullet', 'blitz', 'rapid'],
    color: 'all',
    dateFrom: '',
    dateTo: '',
    limit: 10,
  });

  // Restore the last game list, depth and saved analyses so nothing is lost on reload.
  const [games, setGames] = useState<GameRecord[]>(() => loadSavedGames());
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [depth, setDepth] = useState<number>(() => loadSavedDepth(11));
  const [analyzedMap, setAnalyzedMap] = useState<Record<string, AnalyzedGame>>(() =>
    loadAllCachedAnalyses(loadSavedGames().map((g) => g.id))
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<{
    currentGameIndex: number;
    totalGames: number;
    currentGameTitle: string;
    ply: number;
    totalPlies: number;
  } | null>(null);
  const cancelRef = useRef(false);

  // Once IndexedDB is open, pull in every saved analysis (and move any old localStorage ones across).
  useEffect(() => {
    let alive = true;
    void initAnalysisStore().then(() => {
      if (!alive) return;
      const ids = loadSavedGames().map((g) => g.id);
      const loaded = loadAllCachedAnalyses(ids);
      setAnalyzedMap((prev) => ({ ...loaded, ...prev }));
    });
    return () => {
      alive = false;
    };
  }, []);

  const [selectedGameId, setSelectedGameId] = useState<string | null>(
    () => loadSavedGames()[0]?.id ?? null
  );
  const [practicePuzzleId, setPracticePuzzleId] = useState<string | null>(null);
  const [practiceMode, setPracticeMode] = useState<'mistakes' | 'theme'>('mistakes');
  const [reviewMap, setReviewMap] = useState<ReviewMap>(() => loadReviewMap(loadSolvedPuzzleIds()));
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>(() => loadBoardTheme());
  const [botStartPos, setBotStartPos] = useState<BotStartPosition | null>(null);
  const botLaunchSeqRef = useRef(0);

  // Browsers only allow audio after the user interacts, so load sounds on the first tap/click.
  useEffect(() => {
    const unlock = () => {
      void preloadChessSounds();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    persistSoundEnabled(next);
    if (next) {
      playChessSound('move');
    }
  };

  const handleChangeBoardTheme = (nextTheme: BoardThemeId) => {
    setBoardTheme(nextTheme);
    saveBoardTheme(nextTheme);
  };

  const insights = useMemo(
    () => buildCrossGameInsights(games, analyzedMap),
    [games, analyzedMap]
  );
  const explorerStats = useMemo(() => buildExplorerStats(games), [games]);
  const beatMeItems = useMemo(
    () => buildBeatMeReport(games, analyzedMap),
    [games, analyzedMap]
  );

  const applyFetchedGames = (loaded: GameRecord[]) => {
    setGames(loaded);
    saveGames(loaded);
    const cached = loadAllCachedAnalyses(loaded.map((g) => g.id));
    setAnalyzedMap((prev) => ({ ...prev, ...cached }));
    if (loaded.length > 0) {
      setSelectedGameId(loaded[0].id);
    } else {
      setSelectedGameId(null);
    }
  };

  const handleFetchGames = async () => {
    setFetchError(null);
    setIsFetching(true);
    try {
      const fetched = await fetchPlayerGames(filter);
      if (fetched.length === 0) {
        setFetchError(
          'No standard games matched your username and filters. Try widening the date range or selecting more time controls.'
        );
      }
      applyFetchedGames(fetched);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to fetch games.');
    } finally {
      setIsFetching(false);
    }
  };

  const handleLoadSampleGames = () => {
    setFetchError(null);
    setFilter((f) => ({
      ...f,
      username: SAMPLE_USERNAME,
      timeControls: ['bullet', 'blitz', 'rapid'],
      color: 'all',
      dateFrom: '',
      dateTo: '',
    }));
    applyFetchedGames(SAMPLE_GAMES);
  };

  const runAnalysisQueue = async (targets: GameRecord[], targetDepth: number) => {
    if (targets.length === 0 || isAnalyzing) return;
    cancelRef.current = false;
    setIsAnalyzing(true);

    const engine = getSharedEngine();

    try {
      for (let i = 0; i < targets.length; i++) {
        if (cancelRef.current) break;
        const g = targets[i];
        const opp = g.userColor === 'w' ? g.black.username : g.white.username;
        setAnalysisProgress({
          currentGameIndex: i + 1,
          totalGames: targets.length,
          currentGameTitle: `vs ${opp}`,
          ply: 0,
          totalPlies: g.moveCount * 2,
        });

        const result = await analyzeGame(
          g,
          engine,
          targetDepth,
          (p) => {
            setAnalysisProgress({
              currentGameIndex: i + 1,
              totalGames: targets.length,
              currentGameTitle: `vs ${opp}`,
              ply: p.ply,
              totalPlies: p.totalPlies,
            });
          },
          () => cancelRef.current
        );

        if (!saveCachedAnalysis(result)) {
          setFetchError(
            'Analysis finished, but your browser storage is full, so it will not be remembered after a reload.'
          );
        }
        setAnalyzedMap((prev) => ({ ...prev, [g.id]: result }));
      }
    } catch (err) {
      if ((err as Error)?.message !== 'Analysis cancelled') {
        setFetchError(
          err instanceof Error ? err.message : 'Stockfish encountered an error.'
        );
      }
    } finally {
      setIsAnalyzing(false);
      setAnalysisProgress(null);
    }
  };

  const handleAnalyzeAll = () => {
    const queue = games.filter((g) => !analyzedMap[g.id]);
    void runAnalysisQueue(queue, depth);
  };

  const handleAnalyzeSingle = (game: GameRecord) => {
    void runAnalysisQueue([game], depth);
  };

  const handleCancelAnalysis = () => {
    cancelRef.current = true;
    getSharedEngine().cancelAll();
    setIsAnalyzing(false);
    setAnalysisProgress(null);
  };

  const handleChangeDepth = (nextDepth: number) => {
    setDepth(nextDepth);
    saveDepth(nextDepth);
    // Analyses are kept regardless of depth: a game analysed once stays analysed.
  };

  const handleAnswer = (puzzleId: string, correct: boolean) => {
    setReviewMap((prev) => {
      const next = recordAnswer(prev, puzzleId, correct);
      saveReviewMap(next);
      return next;
    });
  };

  const handlePlayFromPosition = (fen: string, userColor: Color, label: string) => {
    botLaunchSeqRef.current += 1;
    setBotStartPos({
      id: botLaunchSeqRef.current,
      fen,
      userColor,
      label,
    });
    setActiveTab('bot');
  };

  const handleReviewBotGame = (botGame: GameRecord) => {
    setGames((prev) => {
      const next = [botGame, ...prev];
      saveGames(next);
      return next;
    });
    setSelectedGameId(botGame.id);
    setActiveTab('review');
  };

  const selectedGame =
    games.find((g) => g.id === selectedGameId) ?? games[0] ?? null;

  const navItems: Array<{
    id: TabId;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
  }> = [
    {
      id: 'games',
      label: 'Games',
      icon: <ListChecks className="h-4 w-4" />,
      badge: games.length > 0 ? games.length : undefined,
    },
    {
      id: 'review',
      label: 'Board Review',
      icon: <Gamepad2 className="h-4 w-4" />,
    },
    {
      id: 'insights',
      label: 'Insights & Openings',
      icon: <BarChart3 className="h-4 w-4" />,
      badge: insights.analyzedCount > 0 ? insights.analyzedCount : undefined,
    },
    {
      id: 'practice',
      label: 'Practice Mistakes',
      icon: <Dumbbell className="h-4 w-4" />,
      badge: insights.puzzles.length > 0 ? insights.puzzles.length : undefined,
    },
    {
      id: 'bot',
      label: 'Play Bot',
      icon: <Bot className="h-4 w-4" />,
    },
  ];

  return (
    <div className="min-h-screen pb-20 sm:pb-10">
      {/* Sticky Header */}
      <header className="walnut-bar brass-rule sticky top-0 z-30">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-b from-[#e3c47a] to-[#a67c2e] text-[#2a1d12] shadow-[0_0_0_2px_#2e2016,0_0_0_3px_#b0852f]">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-wide text-[#f3e6c8] sm:text-xl">
                ChessCoach
              </h1>
              <p className="hidden text-[11px] italic text-[#c9b38a] sm:block">
                Free browser Stockfish analysis · Learn from your own games
              </p>
            </div>
          </div>

          {/* Desktop Navigation & Sound Toggle */}
          <div className="flex items-center gap-2">
            <nav className="hidden items-center gap-1 sm:flex" aria-label="Main navigation">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                      active
                        ? 'bg-gradient-to-b from-[#d9b66a] to-[#a67c2e] text-[#24180f] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                        : 'text-[#d8c6a2] hover:bg-white/10 hover:text-[#f8ecd2]'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active
                            ? 'bg-[#2e2016] text-[#f0d999]'
                            : 'bg-white/15 text-[#f3e6c8]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={soundOn ? 'Mute move sounds' : 'Unmute move sounds'}
              title={soundOn ? 'Sound: On' : 'Sound: Muted'}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                soundOn
                  ? 'border-[#b0852f]/60 bg-white/5 text-[#f3e6c8] hover:bg-white/10'
                  : 'border-white/15 bg-transparent text-[#a8906c] hover:text-[#f3e6c8]'
              }`}
            >
              {soundOn ? <Volume2 className="h-4 w-4 text-[#e3c47a]" /> : <VolumeX className="h-4 w-4" />}
              <span className="hidden md:inline">{soundOn ? 'Sound' : 'Muted'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {activeTab === 'games' && (
          <GamesSection
            filter={filter}
            onChangeFilter={setFilter}
            onFetchGames={handleFetchGames}
            onLoadSampleGames={handleLoadSampleGames}
            isFetching={isFetching}
            fetchError={fetchError}
            games={games}
            analyzedMap={analyzedMap}
            depth={depth}
            onChangeDepth={handleChangeDepth}
            isAnalyzing={isAnalyzing}
            analysisProgress={analysisProgress}
            onAnalyzeAll={handleAnalyzeAll}
            onAnalyzeSingle={handleAnalyzeSingle}
            onCancelAnalysis={handleCancelAnalysis}
            onOpenReview={(id) => {
              setSelectedGameId(id);
              setActiveTab('review');
            }}
          />
        )}

        {activeTab === 'review' && (
          <GameReviewView
            games={games}
            selectedGame={selectedGame}
            analyzedMap={analyzedMap}
            depth={depth}
            isAnalyzing={isAnalyzing}
            boardTheme={boardTheme}
            onChangeBoardTheme={handleChangeBoardTheme}
            onSelectGame={(id) => setSelectedGameId(id)}
            onAnalyzeSingle={handleAnalyzeSingle}
            onPracticeMistake={(puzzleId) => {
              setPracticePuzzleId(puzzleId);
              setActiveTab('practice');
            }}
            onPlayFromPosition={handlePlayFromPosition}
            onBackToGames={() => setActiveTab('games')}
          />
        )}

        {activeTab === 'insights' && (
          <InsightsView
            insights={insights}
            totalGamesFetched={games.length}
            isAnalyzing={isAnalyzing}
            onAnalyzeAll={handleAnalyzeAll}
            onOpenGame={(id) => {
              setSelectedGameId(id);
              setActiveTab('review');
            }}
            onStartPractice={() => {
              setPracticePuzzleId(null);
              setActiveTab('practice');
            }}
            explorer={explorerStats}
            beatMeItems={beatMeItems}
            analyzedCount={Object.keys(analyzedMap).length}
          />
        )}

        {activeTab === 'practice' && (
          <div className="flex flex-col gap-4">
            <div className="mx-auto inline-flex rounded-full border border-slate-300 bg-white p-1 text-sm dark:border-slate-600 dark:bg-slate-900">
              {(
                [
                  ['mistakes', 'My mistakes'],
                  ['theme', 'Train by theme'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPracticeMode(id)}
                  className={`rounded-full px-4 py-1.5 font-medium transition ${
                    practiceMode === id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {practiceMode === 'theme' ? (
              <ThemeTrainer boardTheme={boardTheme} />
            ) : (
          <PuzzleTrainerView
            puzzles={insights.puzzles}
            reviewMap={reviewMap}
            onAnswer={handleAnswer}
            initialPuzzleId={practicePuzzleId}
            isAnalyzing={isAnalyzing}
            boardTheme={boardTheme}
            onChangeBoardTheme={handleChangeBoardTheme}
            onAnalyzeAll={handleAnalyzeAll}
            onOpenGame={(id) => {
              setSelectedGameId(id);
              setActiveTab('review');
            }}
            onPlayFromPosition={handlePlayFromPosition}
            totalGamesFetched={games.length}
            analyzedCount={insights.analyzedCount}
          />
            )}
          </div>
        )}

        {activeTab === 'bot' && (
          <PlayBotView
            key={botStartPos?.id ?? 'default'}
            initialPosition={botStartPos}
            boardTheme={boardTheme}
            onChangeBoardTheme={handleChangeBoardTheme}
            isAnalyzingBatch={isAnalyzing}
            onReviewBotGame={handleReviewBotGame}
          />
        )}
      </main>

      {/* Credits (required by the piece set's CC BY-NC-SA licence) */}
      <footer className="mx-auto max-w-7xl px-4 pt-8 pb-4 text-center text-[11px] text-stone-500 sm:px-6">
        Pieces:{' '}
        <a className="underline hover:text-stone-700" href="https://github.com/lichess-org/lila/tree/master/public/piece/maestro" target="_blank" rel="noreferrer">
          Maestro
        </a>{' '}
        by sadsnake1 (
        <a className="underline hover:text-stone-700" href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">
          CC BY-NC-SA 4.0
        </a>
        ) · Engine:{' '}
        <a className="underline hover:text-stone-700" href="https://stockfishchess.org" target="_blank" rel="noreferrer">
          Stockfish
        </a>{' '}
        (GPL-3.0)
        <p className="mt-1">Your games and analysis stay in your browser. Nothing is sent to our servers.</p>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="walnut-bar fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t-2 border-[#b0852f] pb-[env(safe-area-inset-bottom)] sm:hidden"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
                active ? 'text-[#e8c877]' : 'text-[#b9a481]'
              }`}
            >
              {item.icon}
              <span className="truncate px-0.5">
                {item.id === 'bot' ? 'Bot' : item.label.split(' ')[0]}
              </span>
              {item.badge !== undefined && (
                <span className="absolute top-1 right-3 rounded-full bg-[#b0852f] px-1 text-[9px] font-bold text-[#24180f]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;

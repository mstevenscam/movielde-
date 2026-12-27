"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  FolderOpen,
  HelpCircle,
  Infinity as InfinityIcon,
  Settings,
} from "lucide-react";
import {
  DEFAULT_PREFS,
  DEFAULT_STATS,
  getArchiveProgressMap,
  getDailyProgressMap,
  getPlayerPreferences,
  getPlayerStats,
  recordCompletionStats,
  saveArchiveProgress,
  saveDailyProgress,
  savePlayerPreferences,
} from "@/lib/clientStorage";
import { getDailyPuzzle, verifyGuessLocally } from "@/lib/staticEngine";
import { useIsMobile } from "@/lib/useIsMobile";
import type {
  CatalogMovie,
  PlayerPreferences,
  PlayerStats,
  PuzzleProgress,
  StaticPublicPuzzle,
} from "@/lib/types";
import { ArchiveModal } from "./ArchiveModal";
import { AttemptStrip } from "./AttemptStrip";
import { CinemaPlayer } from "./CinemaPlayer";
import { EpilepsyModal } from "./EpilepsyModal";
import { GuessInput } from "./GuessInput";
import { HowToPlayModal } from "./HowToPlayModal";
import { RevealCard } from "./RevealCard";
import { SettingsModal } from "./SettingsModal";
import { StatsModal } from "./StatsModal";

interface MoviedleGameProps {
  initialPuzzles: StaticPublicPuzzle[];
  catalog: CatalogMovie[];
}

export function MoviedleGame({ initialPuzzles, catalog }: MoviedleGameProps) {
  const [mode, setMode] = useState<"daily" | "archive">("daily");
  const [utcDate, setUtcDate] = useState<string>("2026-12-16");
  const [selectedArchiveId, setSelectedArchiveId] = useState<string>(
    initialPuzzles[0]?.id ?? ""
  );

  const [dailyProgressMap, setDailyProgressMap] = useState<
    Record<string, PuzzleProgress>
  >({});
  const [archiveProgressMap, setArchiveProgressMap] = useState<
    Record<string, PuzzleProgress>
  >({});
  const [stats, setStats] = useState<PlayerStats>(DEFAULT_STATS);
  const [prefs, setPrefs] = useState<PlayerPreferences>(DEFAULT_PREFS);
  const [hydrated, setHydrated] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [showHowTo, setShowHowTo] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [isWideStage, setIsWideStage] = useState(false);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const isMobile = useIsMobile();

  useEffect(() => {
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      const storedDaily = getDailyProgressMap();
      const storedArchive = getArchiveProgressMap();
      setDailyProgressMap(storedDaily);
      setArchiveProgressMap(storedArchive);
      setStats(getPlayerStats());
      setPrefs(getPlayerPreferences());
      setUtcDate(new Date().toISOString().slice(0, 10));
      setHydrated(true);

      if (initialPuzzles.length > 0) {
        setSelectedArchiveId((prev) => {
          if (prev && initialPuzzles.some((p) => p.id === prev)) return prev;
          const firstUnplayed = initialPuzzles.find(
            (p) =>
              !storedArchive[p.id] || storedArchive[p.id].status === "playing"
          );
          return firstUnplayed?.id ?? initialPuzzles[0].id;
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [initialPuzzles]);

  const dailyData = useMemo(
    () => getDailyPuzzle(initialPuzzles, utcDate),
    [initialPuzzles, utcDate]
  );

  const activePuzzle: StaticPublicPuzzle | null = useMemo(() => {
    if (mode === "daily") {
      return dailyData?.puzzle ?? null;
    }
    return (
      initialPuzzles.find((p) => p.id === selectedArchiveId) ??
      initialPuzzles[0] ??
      null
    );
  }, [mode, dailyData, initialPuzzles, selectedArchiveId]);

  const activeProgress: PuzzleProgress = useMemo(() => {
    if (!activePuzzle) {
      return { puzzleId: "", attempts: [], status: "playing" };
    }
    if (mode === "daily" && dailyData) {
      const existing = dailyProgressMap[dailyData.date];
      if (existing && existing.puzzleId === activePuzzle.id) {
        return existing;
      }
      return { puzzleId: activePuzzle.id, attempts: [], status: "playing" };
    }
    return (
      archiveProgressMap[activePuzzle.id] ?? {
        puzzleId: activePuzzle.id,
        attempts: [],
        status: "playing",
      }
    );
  }, [
    activePuzzle,
    mode,
    dailyData,
    dailyProgressMap,
    archiveProgressMap,
  ]);

  const currentAttempt = Math.min(6, activeProgress.attempts.length + 1);

  const nextUnplayedArchive = useMemo(() => {
    return initialPuzzles.find(
      (p) =>
        p.id !== activePuzzle?.id &&
        (!archiveProgressMap[p.id] ||
          archiveProgressMap[p.id].status === "playing")
    );
  }, [initialPuzzles, activePuzzle, archiveProgressMap]);

  const persistProgress = useCallback(
    (nextProgress: PuzzleProgress) => {
      if (mode === "daily" && dailyData) {
        saveDailyProgress(dailyData.date, nextProgress);
        setDailyProgressMap((prev) => ({
          ...prev,
          [dailyData.date]: nextProgress,
        }));
      } else if (activePuzzle) {
        saveArchiveProgress(activePuzzle.id, nextProgress);
        setArchiveProgressMap((prev) => ({
          ...prev,
          [activePuzzle.id]: nextProgress,
        }));
      }
    },
    [mode, dailyData, activePuzzle]
  );

  const sendAttempt = useCallback(
    async (payload: { guess?: string; skip?: boolean }): Promise<boolean> => {
      if (!activePuzzle || activeProgress.status !== "playing" || submitting) {
        return false;
      }

      setSubmitting(true);
      try {
        let guessedYear: number | null = null;
        if (payload.guess) {
          const gNorm = payload.guess
            .replace(/\(\d{4}\)\s*$/g, "")
            .trim()
            .toLowerCase();
          const yearMatch = payload.guess.match(/\((\d{4})\)\s*$/);
          if (yearMatch) {
            guessedYear = Number(yearMatch[1]);
          } else {
            const found = catalog.find(
              (m) => m.title.trim().toLowerCase() === gNorm
            );
            guessedYear = found?.year ?? null;
          }
        }

        const data = await verifyGuessLocally(
          activePuzzle,
          {
            attempt: currentAttempt,
            ...payload,
          },
          guessedYear
        );

        const nextAttempts = [
          ...activeProgress.attempts,
          {
            attempt: currentAttempt,
            type: payload.skip ? ("skip" as const) : ("guess" as const),
            ...(payload.guess ? { guess: payload.guess } : {}),
            correct: data.correct,
            ...(data.clue ? { clue: data.clue } : {}),
          },
        ];

        const nextStatus = data.correct
          ? ("won" as const)
          : data.gameOver
            ? ("lost" as const)
            : ("playing" as const);

        const nextProgress: PuzzleProgress = {
          puzzleId: activePuzzle.id,
          attempts: nextAttempts,
          status: nextStatus,
          ...(data.reveal ? { reveal: data.reveal } : {}),
        };

        persistProgress(nextProgress);

        if (nextStatus !== "playing") {
          const updatedStats = recordCompletionStats({
            mode,
            date: mode === "daily" ? dailyData?.date : undefined,
            won: nextStatus === "won",
            attemptsUsed: nextAttempts.length,
          });
          setStats(updatedStats);
        }

        return data.correct;
      } finally {
        setSubmitting(false);
      }
    },
    [
      activePuzzle,
      activeProgress,
      submitting,
      currentAttempt,
      persistProgress,
      mode,
      dailyData,
      catalog,
    ]
  );

  const handleToggleReducedFlash = (value: boolean) => {
    const next = { ...prefs, reducedFlash: value };
    setPrefs(next);
    savePlayerPreferences(next);
  };

  const handleToggleSound = (value: boolean) => {
    const next = { ...prefs, soundEnabled: value };
    setPrefs(next);
    savePlayerPreferences(next);
  };

  const handleToggleAutoPlayNext = (value: boolean) => {
    const next = { ...prefs, autoPlayNext: value };
    setPrefs(next);
    savePlayerPreferences(next);
  };

  const handleShowEpilepsyNotice = () => {
    const next = { ...prefs, epilepsyAcknowledged: false };
    setPrefs(next);
    savePlayerPreferences(next);
  };

  const scrollToStageTop = () => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const selectArchivePuzzle = (puzzleId: string) => {
    setSelectedArchiveId(puzzleId);
    scrollToStageTop();
  };

  const handlePlayRandomUnplayed = () => {
    const unplayed = initialPuzzles.filter(
      (p) =>
        p.id !== activePuzzle?.id &&
        (!archiveProgressMap[p.id] ||
          archiveProgressMap[p.id].status === "playing")
    );
    const pool = unplayed.length > 0 ? unplayed : initialPuzzles;
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    selectArchivePuzzle(pick.id);
  };

  const handleAcknowledgeEpilepsy = () => {
    const next = { ...prefs, epilepsyAcknowledged: true };
    setPrefs(next);
    savePlayerPreferences(next);
  };

  const anyModalOpen =
    showHowTo ||
    showStats ||
    showSettings ||
    showArchive ||
    (hydrated && !prefs.epilepsyAcknowledged);

  return (
    <div
      className="flex min-h-screen flex-col bg-[#f8f6fc] text-[#220538]"
      style={{
        backgroundImage:
          "radial-gradient(circle at 12% 10%, rgba(127, 34, 208, 0.07), transparent 42%), radial-gradient(circle at 88% 12%, rgba(0, 212, 245, 0.08), transparent 40%), radial-gradient(circle at 50% 95%, rgba(236, 67, 149, 0.06), transparent 50%)",
      }}
    >
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-[#e4dbf2] bg-white shadow-sm">
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-[#7f22d0] via-[#fe6a00] via-[#ffd000] via-[#86cb15] via-[#ec4395] to-[#00d4f5]"
        />
        <div
          className={`mx-auto flex items-center justify-between gap-1.5 px-2 py-1.5 transition-[max-width] duration-300 sm:gap-3 sm:px-4 sm:py-2.5 ${
            isWideStage ? "max-w-6xl" : "max-w-4xl"
          }`}
        >
          {/* Uploaded Logo */}
          <div className="flex shrink-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="Moviedle — Part Two: Electric Boogaloo"
              className="h-8 w-auto select-none sm:h-14"
            />
            <span className="hidden rounded-full border border-[#e4dbf2] bg-[#f8f6fc] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#7f22d0] md:inline-block">
              {mode === "daily" && dailyData
                ? `Daily #${dailyData.dailyNumber} • ${dailyData.date}`
                : activePuzzle
                  ? `Archive #${activePuzzle.puzzleNumber}`
                  : "1s Movie Puzzle"}
            </span>
          </div>

          {/* Mode Toggle Pills */}
          <div className="flex shrink-0 items-center rounded-xl border border-[#e4dbf2] bg-[#f3eefb] p-0.5 sm:p-1">
            <button
              type="button"
              onClick={() => setMode("daily")}
              className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition sm:gap-1.5 sm:px-3 sm:text-xs ${
                mode === "daily"
                  ? "bg-[#7f22d0] text-white shadow-sm"
                  : "text-[#220538]/70 hover:text-[#220538]"
              }`}
            >
              <Calendar className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              Daily
            </button>
            <button
              type="button"
              onClick={() => setMode("archive")}
              className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition sm:gap-1.5 sm:px-3 sm:text-xs ${
                mode === "archive"
                  ? "bg-[#7f22d0] text-white shadow-sm"
                  : "text-[#220538]/70 hover:text-[#220538]"
              }`}
            >
              <InfinityIcon className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              Unlimited
            </button>
          </div>

          {/* Utility Buttons */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {mode === "archive" && (
              <button
                type="button"
                onClick={() => setShowArchive(true)}
                aria-label="Browse archive"
                title="Browse archive"
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg p-1.5 text-[#220538]/75 transition hover:bg-[#f3eefb] hover:text-[#7f22d0] sm:p-2"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHowTo(true)}
              aria-label="How to play"
              title="How to play"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg p-1.5 text-[#220538]/75 transition hover:bg-[#f3eefb] hover:text-[#7f22d0] sm:p-2"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowStats(true)}
              aria-label="Statistics"
              title="Statistics"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg p-1.5 text-[#220538]/75 transition hover:bg-[#f3eefb] hover:text-[#7f22d0] sm:p-2"
            >
              <BarChart3 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="Settings"
              title="Settings"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg p-1.5 text-[#220538]/75 transition hover:bg-[#f3eefb] hover:text-[#7f22d0] sm:p-2"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Theater Stage */}
      <main
        className={`mx-auto flex w-full flex-1 flex-col gap-2.5 px-2 py-2.5 transition-[max-width] duration-300 sm:gap-3 sm:px-4 sm:py-4 ${
          isWideStage ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        {!activePuzzle ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-[#e4dbf2] bg-white p-10 text-center shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="Moviedle"
              className="h-20 w-auto"
            />
            <h2 className="mt-4 text-lg font-bold text-[#220538]">
              No movie puzzles seeded yet
            </h2>
            <p className="mt-1 max-w-md text-sm text-[#220538]/70">
              Run <code className="font-semibold text-[#7f22d0]">npm run seed-starter-pack</code>{" "}
              to generate the Public Domain starter films, or{" "}
              <code className="font-semibold text-[#7f22d0]">npm run generate-puzzle</code> to
              add your own local movie.
            </p>
          </div>
        ) : (
          <>
            {/* Archive Quick Selector Banner */}
            {mode === "archive" && (
              <div className="flex items-center justify-between rounded-xl border border-[#e4dbf2] bg-white px-4 py-2 text-xs shadow-sm">
                <span className="font-mono font-semibold text-[#7f22d0]">
                  Archive Puzzle #{activePuzzle.puzzleNumber} of{" "}
                  {initialPuzzles.length}
                </span>
                <button
                  type="button"
                  onClick={() => setShowArchive(true)}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#fe6a00] hover:underline"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Switch Movie
                </button>
              </div>
            )}

            {/* Cinema Canvas Sprite Player */}
            <CinemaPlayer
              key={`${activePuzzle.id}-${currentAttempt}-${activeProgress.status}`}
              spriteUrl={activePuzzle.spriteUrl}
              cols={activePuzzle.cols}
              frameCount={activePuzzle.frameCount}
              frameWidth={activePuzzle.frameWidth}
              frameHeight={activePuzzle.frameHeight}
              fps={activePuzzle.fps}
              attempt={currentAttempt}
              status={activeProgress.status}
              reducedFlash={prefs.reducedFlash}
              soundEnabled={prefs.soundEnabled ?? true}
              autoPlayNext={prefs.autoPlayNext ?? false}
              canHotkeyPlay={!anyModalOpen}
              isWide={isWideStage}
              onToggleWide={() => setIsWideStage((prev) => !prev)}
              onAttemptClipEnded={() => setFocusTrigger((n) => n + 1)}
            />

            {/* 6-Slot Attempt Strip */}
            <AttemptStrip
              attempts={activeProgress.attempts}
              currentAttempt={currentAttempt}
              status={activeProgress.status}
            />

            {/* Guess Input or End-of-Round Reveal */}
            {activeProgress.status === "playing" ? (
              <GuessInput
                catalog={catalog}
                currentAttempt={currentAttempt}
                attempts={activeProgress.attempts}
                submitting={submitting}
                focusTrigger={focusTrigger}
                isMobile={isMobile}
                onSubmitGuess={(guess) => sendAttempt({ guess })}
                onSkip={async () => {
                  await sendAttempt({ skip: true });
                }}
              />
            ) : (
              activeProgress.reveal && (
                <RevealCard
                  mode={mode}
                  dailyDate={dailyData?.date ?? ""}
                  puzzleId={activePuzzle.id}
                  puzzleNumber={activePuzzle.puzzleNumber}
                  status={activeProgress.status}
                  attempts={activeProgress.attempts}
                  reveal={activeProgress.reveal}
                  catalog={catalog}
                  streak={stats.currentStreak}
                  hasNextUnplayed={Boolean(nextUnplayedArchive)}
                  onSwitchToArchive={() => setMode("archive")}
                  onPlayNextUnplayed={() => {
                    if (nextUnplayedArchive) {
                      selectArchivePuzzle(nextUnplayedArchive.id);
                    }
                  }}
                  onReplayArchive={() => {
                    if (!activePuzzle) return;
                    const reset: PuzzleProgress = {
                      puzzleId: activePuzzle.id,
                      attempts: [],
                      status: "playing",
                    };
                    saveArchiveProgress(activePuzzle.id, reset);
                    setArchiveProgressMap((prev) => ({
                      ...prev,
                      [activePuzzle.id]: reset,
                    }));
                  }}
                  onOpenArchiveModal={() => setShowArchive(true)}
                />
              )
            )}
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-[#e4dbf2] bg-white/60 py-4 text-center font-mono text-[11px] text-[#220538]/60">
        Inspired by the classic 2022 Moviedle • Starter films sourced from the
        Public Domain
      </footer>

      {/* Modals */}
      <EpilepsyModal
        open={hydrated && !prefs.epilepsyAcknowledged}
        reducedFlash={prefs.reducedFlash}
        onToggleReducedFlash={handleToggleReducedFlash}
        onAcknowledge={handleAcknowledgeEpilepsy}
      />

      <HowToPlayModal open={showHowTo} onClose={() => setShowHowTo(false)} />

      <StatsModal
        open={showStats}
        stats={stats}
        totalPuzzles={initialPuzzles.length}
        onClose={() => setShowStats(false)}
      />

      <SettingsModal
        open={showSettings}
        reducedFlash={prefs.reducedFlash}
        soundEnabled={prefs.soundEnabled ?? true}
        autoPlayNext={prefs.autoPlayNext ?? false}
        onToggleReducedFlash={handleToggleReducedFlash}
        onToggleSound={handleToggleSound}
        onToggleAutoPlayNext={handleToggleAutoPlayNext}
        onShowEpilepsyNotice={handleShowEpilepsyNotice}
        onClose={() => setShowSettings(false)}
      />

      <ArchiveModal
        open={showArchive}
        puzzles={initialPuzzles}
        currentPuzzleId={activePuzzle?.id ?? ""}
        archiveProgress={archiveProgressMap}
        onSelectPuzzle={(id) => selectArchivePuzzle(id)}
        onPlayRandomUnplayed={handlePlayRandomUnplayed}
        onClose={() => setShowArchive(false)}
      />
    </div>
  );
}

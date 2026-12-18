"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import {
  resolveCanonicalGuessLabel,
  submitOrFetchCommunityStats,
} from "@/lib/communityClient";
import type {
  AttemptRecord,
  CatalogMovie,
  CommunityStatsResponse,
} from "@/lib/types";

interface CommunityGuessesProps {
  mode: "daily" | "archive";
  dailyDate: string;
  puzzleId: string;
  won: boolean;
  attempts: AttemptRecord[];
  catalog: CatalogMovie[];
}

type StageKey = "1" | "2" | "3" | "4" | "5" | "6";

export function CommunityGuesses({
  mode,
  dailyDate,
  puzzleId,
  won,
  attempts,
  catalog,
}: CommunityGuessesProps) {
  const defaultStage = String(
    attempts.find((a) => a.correct)?.attempt ?? 1
  ) as StageKey;

  const [selectedStage, setSelectedStage] = useState<StageKey>(defaultStage);
  const [stats, setStats] = useState<CommunityStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setSelectedStage(
        String(attempts.find((a) => a.correct)?.attempt ?? 1) as StageKey
      );

      submitOrFetchCommunityStats({
        mode,
        dailyDate,
        puzzleId,
        won,
        attempts,
        catalog,
      })
        .then((data) => {
          if (!cancelled) {
            setStats(data);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [mode, dailyDate, puzzleId, won, attempts, catalog]);

  const userAttemptForStage = attempts.find(
    (a) => String(a.attempt) === selectedStage
  );
  const userPickLabel = userAttemptForStage
    ? resolveCanonicalGuessLabel(userAttemptForStage, catalog)
    : null;

  const stageData = stats?.stages[selectedStage];

  return (
    <div className="mt-4 border-t border-[#e4dbf2] pt-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Users className="h-4 w-4 text-[#7f22d0]" />
          <h3 className="text-sm font-bold tracking-tight text-[#220538]">
            What Everyone Else Picked
          </h3>
          {stats && (
            <span
              className={`whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                stats.source === "cloudflare"
                  ? "border-[#86cb15]/60 bg-[#86cb15]/15 text-[#3a6b00]"
                  : "border-[#dfd0fa] bg-[#f4eeff] text-[#7f22d0]"
              }`}
            >
              {stats.source === "cloudflare" ? "Live Community" : "Local Preview"}
            </span>
          )}
        </div>

        {stats && (
          <span className="font-mono text-xs font-medium text-[#220538]/70">
            {stats.plays.toLocaleString()} play{stats.plays === 1 ? "" : "s"} •{" "}
            {stats.winRate}% solved
          </span>
        )}
      </div>

      {/* Stage Selector Tabs (1s - 6s) */}
      <div className="mt-3 grid grid-cols-6 gap-1.5">
        {(["1", "2", "3", "4", "5", "6"] as const).map((sec) => {
          const active = selectedStage === sec;
          const participated = attempts.some((a) => String(a.attempt) === sec);
          return (
            <button
              key={sec}
              type="button"
              onClick={() => setSelectedStage(sec)}
              className={`relative flex items-center justify-center gap-1 rounded-lg border py-1.5 font-mono text-xs font-semibold transition ${
                active
                  ? "border-[#7f22d0] bg-[#7f22d0] text-white shadow-xs"
                  : "border-[#e4dbf2] bg-[#faf7ff] text-[#220538]/70 hover:border-[#7f22d0]/50 hover:text-[#220538]"
              }`}
            >
              <span>{sec}s</span>
              {participated && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    active ? "bg-[#ffd000]" : "bg-[#fe6a00]"
                  }`}
                  title="You guessed at this stage"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Top Picks Breakdown for Selected Stage */}
      <div className="mt-3 space-y-2 rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-3">
        {loading ? (
          <p className="py-2 text-center font-mono text-xs text-[#220538]/55">
            Loading community picks...
          </p>
        ) : !stageData || stageData.totalResponses === 0 ? (
          <p className="py-2 text-center font-mono text-xs text-[#220538]/55">
            No community picks recorded at {selectedStage}s yet.
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between font-mono text-[11px] text-[#220538]/60">
              <span>Top picks at {selectedStage}s</span>
              <span>
                {stageData.totalResponses.toLocaleString()} response
                {stageData.totalResponses === 1 ? "" : "s"}
              </span>
            </div>

            {stageData.topPicks.map((pick) => {
              const isUserPick =
                userPickLabel !== null &&
                pick.label.toLowerCase() === userPickLabel.toLowerCase();

              const barColor = pick.isCorrect
                ? "bg-[#86cb15]"
                : pick.label === "Skipped"
                  ? "bg-[#06b3d1]"
                  : "bg-[#ec4395]";

              return (
                <div key={pick.label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`truncate font-medium ${
                          pick.isCorrect
                            ? "font-semibold text-[#3a6b00]"
                            : pick.label === "Skipped"
                              ? "italic text-[#066d82]"
                              : "text-[#220538]"
                        }`}
                      >
                        {pick.label}
                      </span>
                      {isUserPick && (
                        <span className="shrink-0 rounded bg-[#7f22d0]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#7f22d0]">
                          Your pick
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-medium text-[#220538]/75">
                      {pick.pct}%{" "}
                      <span className="text-[#220538]/45">({pick.count})</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e4dbf2]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.max(4, pick.pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

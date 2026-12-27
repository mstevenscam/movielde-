"use client";

import { BarChart3, Flame, Trophy, X } from "lucide-react";
import type { PlayerStats } from "@/lib/types";

interface StatsModalProps {
  open: boolean;
  stats: PlayerStats;
  totalPuzzles: number;
  onClose: () => void;
}

export function StatsModal({
  open,
  stats,
  totalPuzzles,
  onClose,
}: StatsModalProps) {
  if (!open) return null;

  const winRate =
    stats.dailyPlayed > 0
      ? Math.round((stats.dailyWon / stats.dailyPlayed) * 100)
      : 0;
  const archiveWinRate =
    stats.archivePlayed > 0
      ? Math.round((stats.archiveWon / stats.archivePlayed) * 100)
      : 0;
  const maxBar = Math.max(1, ...stats.distribution);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#220538]/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stats-modal-title"
    >
      <div className="w-full max-w-md rounded-t-2xl border border-[#e4dbf2] bg-white p-6 text-[#220538] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#e4dbf2] pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#7f22d0]" />
            <h2
              id="stats-modal-title"
              className="text-lg font-bold text-[#220538]"
            >
              Player Statistics
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close statistics"
            className="rounded-lg p-1.5 text-[#220538]/60 hover:bg-[#f3eefb] hover:text-[#7f22d0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Daily KPIs */}
        <p className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-widest text-[#7f22d0]">
          Daily Challenge
        </p>
        <div className="mt-2 grid grid-cols-4 gap-2">
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="font-mono text-xl font-bold text-[#220538]">
              {stats.dailyPlayed}
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Played</div>
          </div>
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="font-mono text-xl font-bold text-[#06b3d1]">
              {winRate}%
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Win %</div>
          </div>
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 font-mono text-xl font-bold text-[#fe6a00]">
              <Flame className="h-4 w-4" />
              {stats.currentStreak}
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Streak</div>
          </div>
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 font-mono text-xl font-bold text-[#5a9604]">
              <Trophy className="h-4 w-4" />
              {stats.maxStreak}
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Max</div>
          </div>
        </div>

        {/* Unlimited Archive KPIs */}
        <p className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-widest text-[#ec4395]">
          Unlimited Archive ({stats.archivePlayed}/{totalPuzzles})
        </p>
        <div className="mt-2 grid grid-cols-4 gap-2">
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="font-mono text-xl font-bold text-[#220538]">
              {stats.archivePlayed}
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Played</div>
          </div>
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="font-mono text-xl font-bold text-[#06b3d1]">
              {archiveWinRate}%
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Win %</div>
          </div>
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 font-mono text-xl font-bold text-[#fe6a00]">
              <Flame className="h-4 w-4" />
              {stats.archiveCurrentStreak ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Streak</div>
          </div>
          <div className="rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 font-mono text-xl font-bold text-[#5a9604]">
              <Trophy className="h-4 w-4" />
              {stats.archiveMaxStreak ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-[#220538]/60">Max</div>
          </div>
        </div>

        {/* Guess Distribution */}
        <p className="mt-5 font-mono text-[11px] font-semibold uppercase tracking-widest text-[#7f22d0]">
          Solve Speed Distribution (Daily + Archive)
        </p>
        <div className="mt-2.5 space-y-2">
          {stats.distribution.map((count, idx) => {
            const widthPct = Math.max(8, Math.round((count / maxBar) * 100));
            return (
              <div key={idx} className="flex items-center gap-2.5 font-mono text-xs">
                <span className="w-6 text-right font-semibold text-[#220538]/70">
                  {idx + 1}s
                </span>
                <div className="flex-1 rounded-md bg-[#f3eefb] p-0.5">
                  <div
                    className={`flex h-5 items-center justify-end rounded px-2 text-[11px] font-bold transition-all ${
                      count > 0
                        ? "bg-gradient-to-r from-[#7f22d0] to-[#ec4395] text-white"
                        : "bg-[#e4dbf2]/70 text-[#220538]/45"
                    }`}
                    style={{ width: `${count > 0 ? widthPct : 10}%` }}
                  >
                    {count}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

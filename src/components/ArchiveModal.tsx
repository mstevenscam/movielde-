"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Film,
  Play,
  Search,
  Shuffle,
  X,
  XCircle,
} from "lucide-react";
import type { PuzzleProgress, StaticPublicPuzzle } from "@/lib/types";

interface ArchiveModalProps {
  open: boolean;
  puzzles: StaticPublicPuzzle[];
  currentPuzzleId: string;
  archiveProgress: Record<string, PuzzleProgress>;
  onSelectPuzzle: (puzzleId: string) => void;
  onPlayRandomUnplayed: () => void;
  onClose: () => void;
}

type ArchiveFilter = "all" | "unplayed" | "won" | "lost";

export function ArchiveModal({
  open,
  puzzles,
  currentPuzzleId,
  archiveProgress,
  onSelectPuzzle,
  onPlayRandomUnplayed,
  onClose,
}: ArchiveModalProps) {
  const [filter, setFilter] = useState<ArchiveFilter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    let won = 0;
    let lost = 0;
    let unplayed = 0;
    for (const p of puzzles) {
      const s = archiveProgress[p.id]?.status;
      if (s === "won") won++;
      else if (s === "lost") lost++;
      else unplayed++;
    }
    return { total: puzzles.length, played: won + lost, won, lost, unplayed };
  }, [puzzles, archiveProgress]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return puzzles.filter((p) => {
      const prog = archiveProgress[p.id];
      const status = prog?.status ?? "playing";
      if (filter === "won" && status !== "won") return false;
      if (filter === "lost" && status !== "lost") return false;
      if (filter === "unplayed" && (status === "won" || status === "lost")) {
        return false;
      }
      if (!q) return true;
      const numMatch =
        `#${p.puzzleNumber}`.includes(q) || String(p.puzzleNumber) === q;
      const titleMatch = prog?.reveal
        ? `${prog.reveal.title} ${prog.reveal.year}`.toLowerCase().includes(q)
        : false;
      return numMatch || titleMatch;
    });
  }, [puzzles, archiveProgress, filter, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#220538]/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-t-2xl border border-[#e4dbf2] bg-white text-[#220538] shadow-2xl sm:max-h-[85vh] sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#e4dbf2] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="archive-modal-title"
                className="text-lg font-bold text-[#220538]"
              >
                Unlimited Archive
              </h2>
              <span className="rounded-full border border-[#dfd0fa] bg-[#f4eeff] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#7f22d0]">
                {counts.played} / {counts.total} played • {counts.won} solved
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#220538]/65">
              Unplayed titles stay hidden to keep puzzles spoiler-free.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close archive"
            className="rounded-lg p-1.5 text-[#220538]/60 hover:bg-[#f3eefb] hover:text-[#7f22d0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search, Filter Pills & Random Unplayed */}
        <div className="space-y-2.5 border-b border-[#e4dbf2] bg-[#faf7ff] px-5 py-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#220538]/45" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search #number or revealed movie..."
                className="w-full rounded-lg border border-[#d8cce8] bg-white py-2 pl-8 pr-3 text-xs text-[#220538] placeholder-[#220538]/45 outline-none focus:border-[#7f22d0]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                onPlayRandomUnplayed();
                onClose();
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#7f22d0] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#9332e9]"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Random Unplayed
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", `All (${counts.total})`],
                ["unplayed", `Unplayed (${counts.unplayed})`],
                ["won", `Solved (${counts.won})`],
                ["lost", `Missed (${counts.lost})`],
              ] as Array<[ArchiveFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full border px-3 py-1 font-mono text-[11px] font-semibold transition ${
                  filter === key
                    ? "border-[#7f22d0] bg-[#7f22d0] text-white"
                    : "border-[#d8cce8] bg-white text-[#220538]/70 hover:border-[#7f22d0]/50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 overflow-y-auto p-5 sm:grid-cols-2">
          {filtered.length === 0 ? (
            <p className="col-span-full py-8 text-center text-sm text-[#220538]/55">
              No puzzles match that filter.
            </p>
          ) : (
            filtered.map((p) => {
              const prog = archiveProgress[p.id];
              const isSelected = p.id === currentPuzzleId;
              const status = prog?.status ?? "unplayed";

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectPuzzle(p.id);
                    onClose();
                  }}
                  className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-[#7f22d0] bg-[#f4eeff]"
                      : "border-[#e4dbf2] bg-[#faf7ff] hover:border-[#7f22d0]/50"
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-2 font-mono text-xs text-[#7f22d0]">
                      <span>#{p.puzzleNumber}</span>
                      {prog &&
                        prog.attempts.length > 0 &&
                        status === "playing" && (
                          <span className="text-[#fe6a00]">
                            • Attempt {prog.attempts.length + 1}/6
                          </span>
                        )}
                    </div>
                    <p className="mt-0.5 flex items-baseline gap-1 text-sm font-semibold text-[#220538]">
                      {prog?.reveal ? (
                        <>
                          <span className="truncate">{prog.reveal.title}</span>
                          <span className="shrink-0 font-mono text-xs font-normal text-[#7f22d0]">
                            ({prog.reveal.year})
                          </span>
                        </>
                      ) : (
                        <span className="truncate">
                          Mystery Film #{p.puzzleNumber}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {status === "won" ? (
                      <CheckCircle2 className="h-5 w-5 text-[#68a30c]" />
                    ) : status === "lost" ? (
                      <XCircle className="h-5 w-5 text-[#ec4395]" />
                    ) : isSelected ? (
                      <Play className="h-4 w-4 text-[#fe6a00]" />
                    ) : (
                      <Film className="h-4 w-4 text-[#220538]/40" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { CheckCircle2, Film, Play, X, XCircle } from "lucide-react";
import type { PuzzleProgress, StaticPublicPuzzle } from "@/lib/types";

interface ArchiveModalProps {
  open: boolean;
  puzzles: StaticPublicPuzzle[];
  currentPuzzleId: string;
  archiveProgress: Record<string, PuzzleProgress>;
  onSelectPuzzle: (puzzleId: string) => void;
  onClose: () => void;
}

export function ArchiveModal({
  open,
  puzzles,
  currentPuzzleId,
  archiveProgress,
  onSelectPuzzle,
  onClose,
}: ArchiveModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#220538]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-modal-title"
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-[#e4dbf2] bg-white text-[#220538] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e4dbf2] px-5 py-4">
          <div>
            <h2
              id="archive-modal-title"
              className="text-lg font-bold text-[#220538]"
            >
              Unlimited Archive
            </h2>
            <p className="text-xs text-[#220538]/65">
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

        <div className="grid grid-cols-1 gap-2 overflow-y-auto p-5 sm:grid-cols-2">
          {puzzles.map((p) => {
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
                    {prog && prog.attempts.length > 0 && status === "playing" && (
                      <span className="text-[#fe6a00]">
                        • Attempt {prog.attempts.length + 1}/6
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[#220538]">
                    {prog?.reveal
                      ? `${prog.reveal.title} (${prog.reveal.year})`
                      : `Mystery Film #${p.puzzleNumber}`}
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
          })}
        </div>
      </div>
    </div>
  );
}

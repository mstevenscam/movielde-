"use client";

import { Film, Lock, Play, X } from "lucide-react";

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export function HowToPlayModal({ open, onClose }: HowToPlayModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#220538]/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="howto-title"
    >
      <div className="w-full max-w-md rounded-t-2xl border border-[#e4dbf2] bg-white p-6 text-[#220538] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#e4dbf2] pb-3">
          <div className="flex items-center gap-2">
            <Film className="h-5 w-5 text-[#7f22d0]" />
            <h2 id="howto-title" className="text-lg font-bold text-[#220538]">
              How to Play Moviedle
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close how to play"
            className="rounded-lg p-1.5 text-[#220538]/60 hover:bg-[#f3eefb] hover:text-[#7f22d0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ul className="mt-4 space-y-3 text-sm text-[#220538]/80">
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#7f22d0]/15 font-mono text-xs font-bold text-[#7f22d0]">
              1
            </span>
            <span>
              <strong className="text-[#220538]">Entire movie in 1 second:</strong>{" "}
              Hit play to start a 3-second countdown, then watch an entire
              feature film compressed into a rapid-fire 1-second montage.
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#ec4395]/15 font-mono text-xs font-bold text-[#ec4395]">
              <Lock className="h-3.5 w-3.5" />
            </span>
            <span>
              <strong className="text-[#220538]">One shot per clip:</strong> Just
              like the classic 2022 game, clips cannot be paused or replayed
              until the round ends.
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#fe6a00]/15 font-mono text-xs font-bold text-[#fe6a00]">
              +1s
            </span>
            <span>
              <strong className="text-[#220538]">6 guesses, +1s per miss:</strong>{" "}
              Every wrong guess or skip slows the full-movie montage down by 1
              second (2s, 3s, 4s, 5s, up to 6s).
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#86cb15]/20 font-mono text-xs font-bold text-[#3a6b00]">
              <Play className="h-3.5 w-3.5" />
            </span>
            <span>
              <strong className="text-[#220538]">Daily & Unlimited modes:</strong>{" "}
              Keep your daily streak alive, or switch to{" "}
              <strong className="text-[#7f22d0]">Unlimited</strong> to play
              through the archive.
            </span>
          </li>
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-xl bg-[#7f22d0] py-2.5 text-sm font-semibold text-white transition hover:bg-[#9332e9]"
        >
          Got It
        </button>
      </div>
    </div>
  );
}

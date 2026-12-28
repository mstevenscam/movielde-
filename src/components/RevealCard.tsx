"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Clock,
  ExternalLink,
  Film,
  FolderOpen,
  PlayCircle,
  RotateCcw,
  Share2,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import type {
  AttemptRecord,
  CatalogMovie,
  GameStatus,
  RevealData,
} from "@/lib/types";
import { CommunityGuesses } from "./CommunityGuesses";
import { SpriteThumb } from "./SpriteThumb";

interface RevealCardProps {
  mode: "daily" | "archive";
  dailyDate: string;
  puzzleId: string;
  puzzleNumber: number;
  status: GameStatus;
  attempts: AttemptRecord[];
  reveal: RevealData;
  catalog: CatalogMovie[];
  streak: number;
  hasNextUnplayed: boolean;
  onSwitchToArchive: () => void;
  onPlayNextUnplayed: () => void;
  onReplayArchive: () => void;
  onOpenArchiveModal: () => void;
}

function buildShareGrid(attempts: AttemptRecord[]): string {
  const squares: string[] = [];
  for (let i = 1; i <= 6; i++) {
    const rec = attempts.find((a) => a.attempt === i);
    if (!rec) {
      squares.push("⬜");
    } else if (rec.correct) {
      squares.push("🟩");
    } else if (rec.type === "skip") {
      squares.push("🟦");
    } else {
      squares.push("🟥");
    }
  }
  return squares.join(" ");
}

function getTimeUntilUtcMidnight(): string {
  const now = new Date();
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const diff = Math.max(0, nextMidnight - now.getTime());
  const hrs = Math.floor(diff / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  const secs = Math.floor((diff % 60_000) / 1000);
  return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
}

export function RevealCard({
  mode,
  dailyDate,
  puzzleId,
  puzzleNumber,
  status,
  attempts,
  reveal,
  catalog,
  streak,
  hasNextUnplayed,
  onSwitchToArchive,
  onPlayNextUnplayed,
  onReplayArchive,
  onOpenArchiveModal,
}: RevealCardProps) {
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState(getTimeUntilUtcMidnight);

  useEffect(() => {
    if (mode !== "daily") return;
    const interval = setInterval(() => {
      setCountdown(getTimeUntilUtcMidnight());
    }, 1000);
    return () => clearInterval(interval);
  }, [mode]);

  const won = status === "won";
  const winningAttempt = attempts.find((a) => a.correct)?.attempt;

  const handleShare = async () => {
    const grid = buildShareGrid(attempts);
    const header =
      mode === "daily"
        ? `#Moviedle #${dailyDate} 🎥 ${grid}`
        : `#Moviedle Archive #${puzzleNumber} 🎥 ${grid}`;
    const summary = won
      ? mode === "daily"
        ? `Guessed in ${winningAttempt}s • Streak: ${streak}`
        : `Guessed in ${winningAttempt}s`
      : mode === "daily"
        ? `Missed • Streak: 0`
        : `Missed (${reveal.title})`;
    const text = `${header}\n${summary}`;

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for non-clipboard environments
      setCopied(false);
    }
  };

  return (
    <div
      className={`overflow-hidden rounded-2xl border-2 bg-white p-5 shadow-md ${
        won ? "border-[#86cb15]" : "border-[#ec4395]"
      }`}
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        {/* Movie Thumbnail */}
        <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-[#e4dbf2] bg-[#1b042a] sm:w-44">
          <SpriteThumb
            spriteUrl={reveal.spriteUrl}
            cols={reveal.cols}
            frameCount={reveal.frameCount}
            frameWidth={reveal.frameWidth}
            frameHeight={reveal.frameHeight}
            alt={`${reveal.title} still`}
          />
        </div>

        {/* Reveal Metadata */}
        <div className="flex flex-1 flex-col justify-between">
          <div>
            <div className="flex items-center gap-2">
              {won ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#86cb15]/50 bg-[#f1fae1] px-3 py-1 font-mono text-xs font-bold text-[#2f5a00] shadow-xs">
                  <Trophy className="h-3.5 w-3.5 text-[#fe6a00]" />
                  🎉 SOLVED IN {winningAttempt} SECOND
                  {winningAttempt === 1 ? "" : "S"}!
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ec4395]/15 px-2.5 py-0.5 font-mono text-xs font-bold text-[#a31458]">
                  <XCircle className="h-3.5 w-3.5 text-[#ec4395]" />
                  OUT OF GUESSES
                </span>
              )}
            </div>

            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#220538]">
              {reveal.title}{" "}
              <span className="font-mono text-lg font-normal text-[#7f22d0]">
                ({reveal.year})
              </span>
            </h2>

            <a
              href={
                reveal.imdbId
                  ? `https://www.imdb.com/title/${reveal.imdbId}/`
                  : `https://www.imdb.com/find/?q=${encodeURIComponent(
                      `${reveal.title} ${reveal.year}`
                    )}&s=tt&ttype=ft`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-[#d9a900]/70 bg-[#f5c518] px-2 py-0.5 font-mono text-[11px] font-bold tracking-tight text-[#121212] shadow-xs transition hover:brightness-105"
            >
              <span>IMDb</span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <p className="mt-1 text-sm text-[#220538]/75">
              Directed by{" "}
              <span className="font-semibold text-[#220538]">{reveal.director}</span>{" "}
              • {reveal.runtimeMinutes} min
            </p>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {reveal.genres.map((g) => (
                <span
                  key={g}
                  className="rounded-md border border-[#dfd0fa] bg-[#f4eeff] px-2 py-0.5 font-mono text-[11px] font-medium text-[#6619ad]"
                >
                  {g}
                </span>
              ))}
              <span className="rounded-md border border-[#e4dbf2] bg-[#f8f6fc] px-2 py-0.5 font-mono text-[11px] text-[#220538]/60">
                {reveal.sourceNote}
              </span>
            </div>
          </div>

          {/* Actions Row */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-2 rounded-xl bg-[#ffd000] px-4 py-2.5 text-xs font-bold text-[#220538] shadow-xs transition hover:bg-[#ffdc33] active:scale-[0.98]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-[#220538]" />
                  Copied!
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" />
                  Share Results
                </>
              )}
            </button>

            {mode === "daily" ? (
              <>
                <button
                  type="button"
                  onClick={onSwitchToArchive}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#dfd0fa] bg-[#f4eeff] px-4 py-2.5 text-xs font-semibold text-[#220538] transition hover:border-[#7f22d0]"
                >
                  <Sparkles className="h-4 w-4 text-[#fe6a00]" />
                  Play Unlimited Archive
                </button>
                <div className="ml-auto flex items-center gap-1.5 font-mono text-xs font-medium text-[#067c94]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Next daily in {countdown}</span>
                </div>
              </>
            ) : (
              <>
                {hasNextUnplayed && (
                  <button
                    type="button"
                    onClick={onPlayNextUnplayed}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#7f22d0] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#9332e9]"
                  >
                    <PlayCircle className="h-4 w-4" />
                    Next Unplayed Movie
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenArchiveModal}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#dfd0fa] bg-[#f4eeff] px-4 py-2.5 text-xs font-semibold text-[#220538] transition hover:border-[#7f22d0]"
                >
                  <FolderOpen className="h-4 w-4" />
                  Browse Archive
                </button>
                <button
                  type="button"
                  onClick={onReplayArchive}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#d8cce8] bg-white px-4 py-2.5 text-xs font-semibold text-[#067c94] transition hover:border-[#06b3d1]"
                >
                  <RotateCcw className="h-4 w-4" />
                  Replay Movie
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Community Stage-by-Stage Guesses */}
      <CommunityGuesses
        mode={mode}
        dailyDate={dailyDate}
        puzzleId={puzzleId}
        won={won}
        attempts={attempts}
        catalog={catalog}
      />

      {/* Emoji Strip Preview */}
      <div className="mt-4 flex items-center justify-between border-t border-[#e4dbf2] pt-3 font-mono text-xs text-[#220538]/65">
        <span className="flex items-center gap-1.5">
          <Film className="h-3.5 w-3.5 text-[#7f22d0]" />
          {buildShareGrid(attempts)}
        </span>
        <span>
          {mode === "daily" ? `Daily #${dailyDate}` : `Puzzle #${puzzleNumber}`}
        </span>
      </div>
    </div>
  );
}

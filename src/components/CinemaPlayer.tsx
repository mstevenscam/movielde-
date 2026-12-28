"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Film,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import type { GameStatus } from "@/lib/types";
import { AudienceRowLayer } from "./TheaterAudience";

interface CinemaPlayerProps {
  spriteUrl: string;
  cols: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
  attempt: number;
  status: GameStatus;
  reducedFlash: boolean;
  soundEnabled: boolean;
  autoPlayNext?: boolean;
  canHotkeyPlay: boolean;
  isWide?: boolean;
  onToggleWide?: () => void;
  onAttemptClipEnded: (attempt: number) => void;
}

const SEAT_ROW_1 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const SEAT_ROW_2 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const SEAT_ROW_3 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const SEAT_ROW_4 = [0, 1, 2, 3, 4, 5, 6, 7];

export function CinemaPlayer({
  spriteUrl,
  cols,
  frameCount,
  frameWidth,
  frameHeight,
  fps,
  attempt,
  status,
  reducedFlash,
  soundEnabled,
  autoPlayNext = false,
  canHotkeyPlay,
  isWide = false,
  onToggleWide,
  onAttemptClipEnded,
}: CinemaPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const countdownTimersRef = useRef<number[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const autoTriggeredRef = useRef(false);
  const wonChimedRef = useRef(false);

  const isGameOver = status !== "playing";
  const maxDurationSec = isGameOver ? 6 : attempt;

  const [phase, setPhase] = useState<
    "ready" | "countdown" | "playing" | "finished"
  >("ready");
  const [countdownValue, setCountdownValue] = useState<3 | 2 | 1>(3);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isImageLoaded, setIsImageLoaded] = useState(false);

  const playBeep = useCallback(
    (freq: number, durationMs: number, volume = 0.08) => {
      if (!soundEnabled || typeof window === "undefined") return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;

        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          void ctx.resume();
        }

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, ctx.currentTime);

        gain.gain.setValueAtTime(0.001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.015);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          ctx.currentTime + durationMs / 1000
        );

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
      } catch {
        // Ignore Web Audio errors in restricted environments
      }
    },
    [soundEnabled]
  );

  const clearCountdownTimers = useCallback(() => {
    for (const id of countdownTimersRef.current) {
      window.clearTimeout(id);
    }
    countdownTimersRef.current = [];
  }, []);

  const drawFrame = useCallback(
    (frameIdx: number) => {
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (!canvas || !img || !img.complete) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const clamped = Math.max(0, Math.min(frameCount - 1, frameIdx));
      const col = clamped % cols;
      const row = Math.floor(clamped / cols);
      ctx.drawImage(
        img,
        col * frameWidth,
        row * frameHeight,
        frameWidth,
        frameHeight,
        0,
        0,
        frameWidth,
        frameHeight
      );
    },
    [cols, frameCount, frameHeight, frameWidth]
  );

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.src = spriteUrl;
    imgRef.current = img;

    img.onload = () => {
      if (cancelled) return;
      setIsImageLoaded(true);
      if (isGameOver) {
        drawFrame(0);
      }
    };

    return () => {
      cancelled = true;
      clearCountdownTimers();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [spriteUrl, drawFrame, clearCountdownTimers, isGameOver]);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const runPlayback = useCallback(
    (durationSec: number, startOffsetSec: number, lockedAttemptMode: boolean) => {
      if (!imgRef.current || !imgRef.current.complete) return;
      stopAnimation();

      const durationMs = durationSec * 1000;
      const sampleCount = Math.min(
        frameCount,
        Math.max(1, Math.round(durationSec * fps))
      );
      const startTs = performance.now() - startOffsetSec * 1000;

      const tick = (now: number) => {
        const elapsed = Math.max(0, now - startTs);
        if (elapsed >= durationMs) {
          const lastFrame = frameCount - 1;
          drawFrame(lastFrame);
          setCurrentFrame(lastFrame);
          setCurrentTime(durationSec);
          rafRef.current = null;

          if (lockedAttemptMode) {
            const canvas = canvasRef.current;
            const ctx = canvas?.getContext("2d");
            if (ctx) {
              ctx.clearRect(0, 0, frameWidth, frameHeight);
            }
            setPhase("finished");
            onAttemptClipEnded(attempt);
          } else {
            setReplayPlaying(false);
          }
          return;
        }

        const progress = elapsed / durationMs;
        const sampleSlot = Math.min(
          sampleCount - 1,
          Math.floor(progress * sampleCount)
        );
        const frameIdx = Math.min(
          frameCount - 1,
          Math.round(
            (sampleSlot * (frameCount - 1)) / Math.max(1, sampleCount - 1)
          )
        );

        drawFrame(frameIdx);
        setCurrentFrame(frameIdx);
        setCurrentTime(elapsed / 1000);
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [
      attempt,
      drawFrame,
      fps,
      frameCount,
      frameHeight,
      frameWidth,
      onAttemptClipEnded,
      stopAnimation,
    ]
  );

  const startCountdownAndPlay = useCallback(() => {
    if (isGameOver || phase !== "ready" || !isImageLoaded) return;

    clearCountdownTimers();
    setCurrentTime(0);
    setCurrentFrame(0);
    const initialCount: 3 | 2 = attempt === 1 ? 3 : 2;
    setCountdownValue(initialCount);
    setPhase("countdown");
    playBeep(660, 140, 0.08);

    const timers: number[] = [];
    if (initialCount === 3) {
      timers.push(
        window.setTimeout(() => {
          setCountdownValue(2);
          playBeep(660, 140, 0.08);
        }, 1000)
      );
      timers.push(
        window.setTimeout(() => {
          setCountdownValue(1);
          playBeep(660, 140, 0.08);
        }, 2000)
      );
      timers.push(
        window.setTimeout(() => {
          playBeep(880, 170, 0.09);
          setPhase("playing");
          runPlayback(attempt, 0, true);
        }, 3000)
      );
    } else {
      timers.push(
        window.setTimeout(() => {
          setCountdownValue(1);
          playBeep(660, 140, 0.08);
        }, 1000)
      );
      timers.push(
        window.setTimeout(() => {
          playBeep(880, 170, 0.09);
          setPhase("playing");
          runPlayback(attempt, 0, true);
        }, 2000)
      );
    }

    countdownTimersRef.current = timers;
  }, [
    attempt,
    clearCountdownTimers,
    isGameOver,
    isImageLoaded,
    phase,
    playBeep,
    runPlayback,
  ]);

  // Optional auto-play next clip (Attempts 2–6)
  useEffect(() => {
    if (
      !autoPlayNext ||
      attempt <= 1 ||
      isGameOver ||
      !isImageLoaded ||
      phase !== "ready" ||
      autoTriggeredRef.current
    ) {
      return;
    }
    autoTriggeredRef.current = true;
    const id = window.setTimeout(() => {
      startCountdownAndPlay();
    }, 350);
    return () => window.clearTimeout(id);
  }, [autoPlayNext, attempt, isGameOver, isImageLoaded, phase, startCountdownAndPlay]);

  // Gentle 3-note ascending Web Audio victory chime on win
  useEffect(() => {
    if (status !== "won" || !soundEnabled || wonChimedRef.current) return;
    wonChimedRef.current = true;
    const t1 = window.setTimeout(() => playBeep(523.25, 160, 0.07), 60);
    const t2 = window.setTimeout(() => playBeep(659.25, 160, 0.07), 190);
    const t3 = window.setTimeout(() => playBeep(783.99, 320, 0.09), 320);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [status, soundEnabled, playBeep]);

  useEffect(() => {
    if (!canHotkeyPlay || isGameOver || phase !== "ready" || !isImageLoaded) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "button") return;
      e.preventDefault();
      startCountdownAndPlay();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canHotkeyPlay, isGameOver, isImageLoaded, phase, startCountdownAndPlay]);

  const toggleReplay = () => {
    if (!isGameOver || !isImageLoaded) return;
    if (replayPlaying) {
      stopAnimation();
      setReplayPlaying(false);
    } else {
      const startSec =
        currentFrame >= frameCount - 1
          ? 0
          : (currentFrame / Math.max(1, frameCount - 1)) * 6;
      if (startSec === 0) {
        setCurrentFrame(0);
        setCurrentTime(0);
      }
      setReplayPlaying(true);
      runPlayback(6, startSec, false);
    }
  };

  const restartReplay = () => {
    if (!isGameOver || !isImageLoaded) return;
    setCurrentFrame(0);
    setCurrentTime(0);
    setReplayPlaying(true);
    runPlayback(6, 0, false);
  };

  const handleScrub = (nextFrame: number) => {
    if (!isGameOver || !isImageLoaded) return;
    stopAnimation();
    setReplayPlaying(false);
    setCurrentFrame(nextFrame);
    setCurrentTime((nextFrame / Math.max(1, frameCount - 1)) * 6);
    drawFrame(nextFrame);
  };

  const formatSec = (val: number) => `00:${val.toFixed(2).padStart(5, "0")}`;
  const progressPct =
    maxDurationSec > 0
      ? Math.min(100, (currentTime / maxDurationSec) * 100)
      : 0;

  return (
    <div className="relative isolate w-full overflow-hidden rounded-2xl border-2 border-[#220538] bg-[#1b042a] cinema-vignette">
      {/* Ambient Theater Screen Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_35%,rgba(0,226,254,0.12),rgba(127,34,208,0.14)_45%,rgba(236,67,149,0.08)_65%,transparent_80%)]"
      />

      {/* Top Film Slate Telemetry Bar */}
      <div className="relative z-30 flex items-center justify-between border-b border-[#3d175c] bg-[#220538] px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-white/90">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              phase === "playing" || replayPlaying
                ? "animate-pulse bg-[#ec4395]"
                : phase === "countdown"
                  ? "animate-ping bg-[#ffd000]"
                  : isGameOver
                    ? "bg-[#86cb15]"
                    : "bg-[#00e2fe]/60"
            }`}
          />
          <span>
            {isGameOver
              ? "REPLAY UNLOCKED • 6s FULL MONTAGE"
              : phase === "countdown"
                ? `GET READY • ${attempt}s CLIP IN ${countdownValue}...`
                : `ATTEMPT ${attempt}/6 • ${attempt} SECOND${attempt > 1 ? "S" : ""}`}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="tabular-nums text-[#00e2fe]">
            {formatSec(currentTime)} / {formatSec(maxDurationSec)}
          </div>
          {onToggleWide && (
            <button
              type="button"
              onClick={onToggleWide}
              title={
                isWide
                  ? "Return to standard screen size"
                  : "Expand to wide theater view"
              }
              className="hidden items-center gap-1 rounded border border-[#4d2073] bg-[#2f0a4d] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-white/85 transition hover:border-[#00e2fe]/60 hover:text-[#00e2fe] sm:inline-flex"
            >
              {isWide ? (
                <>
                  <Minimize2 className="h-3 w-3" />
                  NORMAL
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" />
                  WIDE
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Proscenium Side Velvet Curtains (framing screen & faux seats) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-20 w-3 select-none shadow-[6px_0_18px_rgba(12,2,22,0.75)] sm:w-8"
      >
        <svg
          viewBox="0 0 40 400"
          preserveAspectRatio="none"
          className="block h-full w-full"
        >
          <defs>
            <linearGradient id="curtainPleatsLeft" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1b0329" />
              <stop offset="16%" stopColor="#5c1049" />
              <stop offset="30%" stopColor="#861b5c" />
              <stop offset="44%" stopColor="#2c063e" />
              <stop offset="60%" stopColor="#6c1452" />
              <stop offset="74%" stopColor="#942066" />
              <stop offset="88%" stopColor="#350846" />
              <stop offset="100%" stopColor="#180224" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="40" height="400" fill="url(#curtainPleatsLeft)" />
          <line x1="12" y1="0" x2="12" y2="400" stroke="#a82874" strokeOpacity="0.22" strokeWidth="1" />
          <line x1="29" y1="0" x2="29" y2="400" stroke="#a82874" strokeOpacity="0.24" strokeWidth="1" />
          <line x1="39.2" y1="0" x2="39.2" y2="400" stroke="#ffd000" strokeOpacity="0.28" strokeWidth="1.2" />
        </svg>
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-20 w-3 select-none shadow-[-6px_0_18px_rgba(12,2,22,0.75)] sm:w-8"
      >
        <svg
          viewBox="0 0 40 400"
          preserveAspectRatio="none"
          className="block h-full w-full"
        >
          <defs>
            <linearGradient id="curtainPleatsRight" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0%" stopColor="#1b0329" />
              <stop offset="16%" stopColor="#5c1049" />
              <stop offset="30%" stopColor="#861b5c" />
              <stop offset="44%" stopColor="#2c063e" />
              <stop offset="60%" stopColor="#6c1452" />
              <stop offset="74%" stopColor="#942066" />
              <stop offset="88%" stopColor="#350846" />
              <stop offset="100%" stopColor="#180224" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="40" height="400" fill="url(#curtainPleatsRight)" />
          <line x1="11" y1="0" x2="11" y2="400" stroke="#a82874" strokeOpacity="0.24" strokeWidth="1" />
          <line x1="28" y1="0" x2="28" y2="400" stroke="#a82874" strokeOpacity="0.22" strokeWidth="1" />
          <line x1="0.8" y1="0" x2="0.8" y2="400" stroke="#ffd000" strokeOpacity="0.28" strokeWidth="1.2" />
        </svg>
      </div>

      {/* Proscenium Top Scalloped Velvet Valance */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative z-20 -mb-3 w-full select-none sm:-mb-5"
      >
        <svg
          viewBox="0 0 800 44"
          preserveAspectRatio="none"
          className="block h-5 w-full drop-shadow-[0_6px_10px_rgba(12,2,22,0.7)] sm:h-10"
        >
          <defs>
            <linearGradient id="valanceVelvet" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#240535" />
              <stop offset="45%" stopColor="#6d1452" />
              <stop offset="80%" stopColor="#8d1e62" />
              <stop offset="100%" stopColor="#430943" />
            </linearGradient>
          </defs>
          <path
            d="M0 0 L800 0 L800 22 Q720 42 640 22 Q560 42 480 22 Q400 42 320 22 Q240 42 160 22 Q80 42 0 22 Z"
            fill="url(#valanceVelvet)"
          />
          <path
            d="M20 4 Q80 30 140 4 M180 4 Q240 30 300 4 M340 4 Q400 30 460 4 M500 4 Q560 30 620 4 M660 4 Q720 30 780 4"
            fill="none"
            stroke="#240433"
            strokeOpacity="0.45"
            strokeWidth="2"
          />
          <path
            d="M40 2 Q80 23 120 2 M200 2 Q240 23 280 2 M360 2 Q400 23 440 2 M520 2 Q560 23 600 2 M680 2 Q720 23 760 2"
            fill="none"
            stroke="#b42d7c"
            strokeOpacity="0.28"
            strokeWidth="1.5"
          />
          <path
            d="M0 22 Q80 42 160 22 Q240 42 320 22 Q400 42 480 22 Q560 42 640 22 Q720 42 800 22"
            fill="none"
            stroke="#ffd000"
            strokeOpacity="0.32"
            strokeWidth="1.6"
          />
        </svg>
      </div>

      {/* Theater Stage + Silver Screen */}
      <div className="relative z-10 px-3.5 pt-3 sm:px-8 sm:pt-4">
        <div
          className="relative aspect-video w-full select-none overflow-hidden rounded-xl border-2 border-[#4d2073] bg-black shadow-[0_0_40px_rgba(0,226,254,0.14)]"
          onContextMenu={(e) => {
            if (!isGameOver) e.preventDefault();
          }}
        >
          <canvas
            ref={canvasRef}
            width={frameWidth}
            height={frameHeight}
            className={`h-full w-full object-contain ${
              reducedFlash ? "reduced-flash-video" : ""
            } ${!isGameOver ? "pointer-events-none" : ""}`}
          />

          {/* Ready Overlay */}
          {!isGameOver && phase === "ready" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-[#220538] via-[#1b042a] to-[#130320] p-3 text-center sm:p-6">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#563196] bg-[#220538]/90 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-[#00e2fe] sm:mb-3 sm:gap-2 sm:px-3 sm:py-1 sm:text-[11px]">
                <Film className="h-3.5 w-3.5 text-[#ffd000]" />
                Entire Movie in {attempt}s
              </div>

              <button
                type="button"
                disabled={!isImageLoaded}
                onClick={startCountdownAndPlay}
                className="group relative flex items-center gap-2.5 rounded-full bg-gradient-to-r from-[#7f22d0] via-[#ec4395] to-[#fe6a00] px-5 py-2.5 text-xs font-bold tracking-wide text-white shadow-xl shadow-[#7f22d0]/35 transition hover:scale-[1.02] hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 sm:gap-3 sm:px-7 sm:py-3.5 sm:text-sm"
              >
                <Play className="h-4 w-4 fill-white" />
                {isImageLoaded ? `PLAY ${attempt}s CLIP` : "LOADING REEL..."}
              </button>

              <p className="mt-2 text-[11px] text-[#00e2fe]/90 sm:mt-3 sm:text-xs">
                {isImageLoaded
                  ? `${attempt === 1 ? "3-second" : "2-second"} countdown, then plays once straight through`
                  : "Fetching film reel..."}
              </p>
            </div>
          )}

          {/* 3-Second Cinema Leader Countdown Overlay */}
          {!isGameOver && phase === "countdown" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1b042a] p-6 text-center">
              <div className="relative flex h-28 w-28 items-center justify-center rounded-full border-2 border-[#ffd000]/85 bg-[#220538]/95 shadow-[0_0_38px_rgba(255,208,0,0.3)]">
                <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#4d2073]" />
                <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#4d2073]" />
                <span className="absolute inset-2 animate-ping rounded-full border border-[#ec4395]/70" />
                <span className="relative z-10 font-mono text-5xl font-bold text-[#ffd000]">
                  {countdownValue}
                </span>
              </div>
              <p className="mt-4 font-mono text-xs uppercase tracking-[0.2em] text-[#00e2fe]">
                Eyes on screen • {attempt}s clip starting
              </p>
            </div>
          )}

          {/* Locked Post-Clip Slate */}
          {!isGameOver && phase === "finished" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1b042a] p-6 text-center">
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full border border-[#563196] bg-[#220538] text-[#ffd000]">
                <Lock className="h-5 w-5 text-[#ffd000]" />
              </div>
              <p className="text-sm font-semibold text-white">
                {attempt}s clip finished
              </p>
              <p className="mt-1 max-w-xs text-xs text-[#00e2fe]/90">
                {attempt < 6
                  ? `Submit your guess below or skip to unlock the ${attempt + 1}s clip.`
                  : "Final attempt — submit your final guess or give up to reveal the movie."}
              </p>
            </div>
          )}

          {/* Game Over Free Replay Controls */}
          {isGameOver && (
            <>
              <button
                type="button"
                onClick={restartReplay}
                className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full border border-[#00e2fe]/40 bg-[#220538]/85 px-3 py-1 font-mono text-[11px] font-medium text-[#00e2fe] backdrop-blur transition hover:bg-[#330f50]"
              >
                <RotateCcw className="h-3 w-3" />
                Rewatch 6s
              </button>

              <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-[#1b042a]/95 via-[#220538]/75 to-transparent px-4 pb-2.5 pt-6">
                <button
                  type="button"
                  onClick={toggleReplay}
                  aria-label={replayPlaying ? "Pause replay" : "Play replay"}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#7f22d0] text-white transition hover:bg-[#ec4395]"
                >
                  {replayPlaying ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4 fill-white" />
                  )}
                </button>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, frameCount - 1)}
                  value={currentFrame}
                  onChange={(e) => handleScrub(Number(e.target.value))}
                  aria-label="Scrub 6-second montage"
                  className="h-1.5 flex-1 cursor-pointer accent-[#ffd000]"
                />

                <span className="font-mono text-[11px] tabular-nums text-[#00e2fe]">
                  {currentFrame + 1}/{frameCount}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Screen Bottom Progress Rail (Subtle) */}
        <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full transition-[width] duration-75 ${
              isGameOver ? "bg-[#86cb15]/60" : "bg-[#ec4395]/65"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Foreground Theater Chair Backs (4 Staggered Auditorium Rows) + Seated Animal Audience */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative z-10 -mt-1 w-full select-none overflow-hidden bg-[#130320]"
      >
        <svg
          viewBox="0 0 800 152"
          preserveAspectRatio="xMidYMax meet"
          className={
            isWide
              ? "block aspect-[800/152] w-full"
              : "block aspect-[800/152] max-h-24 w-full sm:max-h-28"
          }
        >
          <defs>
            <linearGradient id="seatRow1" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2f0c4c" />
              <stop offset="55%" stopColor="#220538" />
              <stop offset="100%" stopColor="#130320" />
            </linearGradient>
            <linearGradient id="seatRow2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5f189e" />
              <stop offset="55%" stopColor="#3a0d63" />
              <stop offset="100%" stopColor="#1b042a" />
            </linearGradient>
            <linearGradient id="seatRow3" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a6237d" />
              <stop offset="50%" stopColor="#651256" />
              <stop offset="100%" stopColor="#2b0738" />
            </linearGradient>
            <linearGradient id="seatRow4" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ec4395" />
              <stop offset="45%" stopColor="#a61e68" />
              <stop offset="100%" stopColor="#4c0c36" />
            </linearGradient>
          </defs>

          {/* Row 1 (Back, farthest from viewer) */}
          {SEAT_ROW_1.map((i) => {
            const x = i * 74 - 12;
            return (
              <g key={`r1-${i}`}>
                <rect
                  x={x}
                  y={22}
                  width={64}
                  height={54}
                  rx={14}
                  fill="url(#seatRow1)"
                  stroke="#7f22d0"
                  strokeOpacity="0.45"
                  strokeWidth="1.1"
                />
                <path
                  d={`M ${x + 12} 27 Q ${x + 32} 24 ${x + 52} 27`}
                  stroke="#00e2fe"
                  strokeOpacity="0.28"
                  strokeWidth="1.2"
                  fill="none"
                />
              </g>
            );
          })}

          {/* Row 2 (Mid-Back, staggered) */}
          {SEAT_ROW_2.map((i) => {
            const x = i * 82 - 4;
            return (
              <g key={`r2-${i}`}>
                <rect
                  x={x}
                  y={42}
                  width={72}
                  height={58}
                  rx={16}
                  fill="url(#seatRow2)"
                  stroke="#9332e9"
                  strokeOpacity="0.55"
                  strokeWidth="1.2"
                />
                <path
                  d={`M ${x + 13} 47 Q ${x + 36} 43 ${x + 59} 47`}
                  stroke="#00e2fe"
                  strokeOpacity="0.34"
                  strokeWidth="1.4"
                  fill="none"
                />
              </g>
            );
          })}

          {/* Seated Characters in Row 3 (tucked behind Row 3 chair backs) */}
          <AudienceRowLayer
            row="back"
            isFlashing={phase === "playing"}
            status={status}
          />

          {/* Row 3 (Mid-Front, staggered) */}
          {SEAT_ROW_3.map((i) => {
            const x = i * 90 - 2;
            return (
              <g key={`r3-${i}`}>
                <rect
                  x={x}
                  y={62}
                  width={80}
                  height={62}
                  rx={18}
                  fill="url(#seatRow3)"
                  stroke="#ec4395"
                  strokeOpacity="0.55"
                  strokeWidth="1.3"
                />
                <path
                  d={`M ${x + 14} 68 Q ${x + 40} 63 ${x + 66} 68`}
                  stroke="#ffd000"
                  strokeOpacity="0.35"
                  strokeWidth="1.6"
                  fill="none"
                />
              </g>
            );
          })}

          {/* Seated Characters in Row 4 (tucked behind Row 4 chair backs) */}
          <AudienceRowLayer
            row="front"
            isFlashing={phase === "playing"}
            status={status}
          />

          {/* Row 4 (Front, closest to viewer) */}
          {SEAT_ROW_4.map((i) => {
            const x = i * 100 + 6;
            return (
              <g key={`r4-${i}`}>
                <rect
                  x={x}
                  y={84}
                  width={90}
                  height={72}
                  rx={20}
                  fill="url(#seatRow4)"
                  stroke="#ffd000"
                  strokeOpacity="0.45"
                  strokeWidth="1.5"
                />
                <path
                  d={`M ${x + 16} 90 Q ${x + 45} 85 ${x + 74} 90`}
                  stroke="#ffd000"
                  strokeOpacity="0.55"
                  strokeWidth="1.9"
                  fill="none"
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

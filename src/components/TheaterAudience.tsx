"use client";

import { useEffect, useState } from "react";
import type { GameStatus } from "@/lib/types";

interface AudienceRowLayerProps {
  row: "back" | "front";
  isFlashing: boolean;
  status: GameStatus;
}

type PoseIndex = 0 | 1 | 2 | 3;

interface SeatNpcConfig {
  id: string;
  label: string;
  spriteUrl: string;
  row: "back" | "front";
  // Exact SVG coordinates inside CinemaPlayer's 800x152 seat-bank viewBox
  x: number;
  y: number;
  width: number;
  height: number;
  initialDelayMs: number;
}

/**
 * 4 cute humanoid animals (2 couples) seated directly behind the
 * existing Row 3 ("back") and Row 4 ("front") SVG theater seat backs:
 * - Row 3 seats: x = i * 90 - 2, width = 80, y = 62
 *   - Couple 1 (Red Panda & Shiba Inu): Seats 1 & 2 (x = 88..258)
 * - Row 4 seats: x = i * 100 + 6, width = 90, y = 84
 *   - Couple 2 (Bunny & Cat): Seats 5 & 6 (x = 506..696)
 */
const SEAT_NPCS: SeatNpcConfig[] = [
  {
    id: "couple-1",
    label: "Red Panda and Shiba Inu sharing popcorn",
    spriteUrl: "/audience/couple-1.webp",
    row: "back",
    x: 86,
    y: 4,
    width: 174,
    height: 116,
    initialDelayMs: 2200,
  },
  {
    id: "couple-2",
    label: "Bunny and Cat whispering with soda",
    spriteUrl: "/audience/couple-2.webp",
    row: "front",
    x: 506,
    y: 16,
    width: 190,
    height: 127,
    initialDelayMs: 6100,
  },
];

function SvgAudienceNpc({
  unit,
  isFlashing,
  status,
}: {
  unit: SeatNpcConfig;
  isFlashing: boolean;
  status: GameStatus;
}) {
  const [pose, setPose] = useState<PoseIndex>(0);

  // Randomized 1–2 minute organic theater behavior loop per seat unit
  useEffect(() => {
    if (isFlashing || status !== "playing") return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const scheduleNext = (delayMs: number) => {
      timer = setTimeout(() => {
        if (cancelled) return;

        // 45% relaxed watching (0), 25% shifting (1), 30% snacking/sipping/whispering (2)
        const roll = Math.random();
        const nextPose: PoseIndex = roll < 0.45 ? 0 : roll < 0.7 ? 1 : 2;
        setPose(nextPose);

        const holdMs =
          nextPose === 0
            ? 6500 + Math.random() * 9500
            : 3200 + Math.random() * 3500;
        scheduleNext(holdMs);
      }, delayMs);
    };

    scheduleNext(unit.initialDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isFlashing, status, unit.initialDelayMs]);

  const effectivePose: PoseIndex = isFlashing
    ? 0
    : status === "won"
      ? 3
      : status === "lost"
        ? 1
        : pose;

  // Instant quadrant swap inside fixed clipPath (zero sliding!)
  const col = effectivePose % 2;
  const row = Math.floor(effectivePose / 2);
  const clipId = `npc-clip-${unit.id}`;

  return (
    <g
      style={{
        opacity: isFlashing ? 0.55 : 1,
        transition: "opacity 250ms ease",
      }}
    >
      <defs>
        <clipPath id={clipId}>
          <rect
            x={unit.x}
            y={unit.y}
            width={unit.width}
            height={unit.height}
          />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <image
          href={unit.spriteUrl}
          x={unit.x - col * unit.width}
          y={unit.y - row * unit.height}
          width={unit.width * 2}
          height={unit.height * 2}
          preserveAspectRatio="none"
        />
      </g>
    </g>
  );
}

export function AudienceRowLayer({
  row,
  isFlashing,
  status,
}: AudienceRowLayerProps) {
  const units = SEAT_NPCS.filter((u) => u.row === row);
  return (
    <g data-audience-row={row}>
      {units.map((unit) => (
        <SvgAudienceNpc
          key={unit.id}
          unit={unit}
          isFlashing={isFlashing}
          status={status}
        />
      ))}
    </g>
  );
}

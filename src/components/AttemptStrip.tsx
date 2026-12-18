"use client";

import type { AttemptRecord, GameStatus } from "@/lib/types";
import { Check, FastForward, X } from "lucide-react";

interface AttemptStripProps {
  attempts: AttemptRecord[];
  currentAttempt: number;
  status: GameStatus;
}

export function AttemptStrip({
  attempts,
  currentAttempt,
  status,
}: AttemptStripProps) {
  return (
    <div className="grid grid-cols-6 gap-2">
      {[1, 2, 3, 4, 5, 6].map((sec) => {
        const record = attempts.find((a) => a.attempt === sec);
        const isCurrent = status === "playing" && sec === currentAttempt;

        let containerClass =
          "border-[#e4dbf2] bg-white text-[#220538]/45 shadow-xs";
        let icon = null;

        if (record) {
          if (record.correct) {
            containerClass =
              "border-[#86cb15] bg-[#f1fae1] text-[#2c5200] shadow-sm";
            icon = <Check className="h-3.5 w-3.5 text-[#5a9604]" />;
          } else if (record.type === "skip") {
            containerClass =
              "border-[#06b3d1]/60 bg-[#e6fafe] text-[#056175]";
            icon = <FastForward className="h-3.5 w-3.5 text-[#06b3d1]" />;
          } else {
            containerClass =
              "border-[#ec4395] bg-[#fdebf4] text-[#9b1256] animate-wrong-pop";
            icon = <X className="h-3.5 w-3.5 text-[#ec4395]" />;
          }
        } else if (isCurrent) {
          containerClass =
            "border-[#fe6a00] bg-[#fff8eb] text-[#220538] ring-2 ring-[#ffd000]/60 shadow-sm";
        }

        return (
          <div
            key={sec}
            className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2 font-mono text-xs transition ${containerClass}`}
          >
            <div className="flex items-center gap-1 font-semibold">
              <span>{sec}s</span>
              {icon}
            </div>
            <span className="mt-0.5 text-[10px] uppercase tracking-wider opacity-80">
              {record
                ? record.correct
                  ? "Hit"
                  : record.type === "skip"
                    ? "Skip"
                    : "Miss"
                : isCurrent
                  ? "Now"
                  : "Locked"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

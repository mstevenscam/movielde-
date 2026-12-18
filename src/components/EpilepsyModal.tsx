"use client";

import { AlertTriangle, Eye, Film } from "lucide-react";

interface EpilepsyModalProps {
  open: boolean;
  reducedFlash: boolean;
  onToggleReducedFlash: (value: boolean) => void;
  onAcknowledge: () => void;
}

export function EpilepsyModal({
  open,
  reducedFlash,
  onToggleReducedFlash,
  onAcknowledge,
}: EpilepsyModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#220538]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="epilepsy-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#e4dbf2] bg-white p-6 text-[#220538] shadow-2xl">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ffd000]/25 text-[#fe6a00] ring-1 ring-[#fe6a00]/35">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[#fe6a00]">
              Photosensitivity Notice
            </p>
            <h2
              id="epilepsy-modal-title"
              className="text-lg font-bold text-[#220538]"
            >
              Rapid Flashing Imagery Warning
            </h2>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-[#220538]/80">
          Moviedle compresses an entire feature film into a rapid{" "}
          <span className="font-semibold text-[#7f22d0]">1 to 6 second</span>{" "}
          clip (15 frames per second). Because scenes cut rapidly in quick
          succession, playback contains intense visual flashing that may affect
          players with photosensitive epilepsy.
        </p>

        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-3.5 transition hover:border-[#7f22d0]/50">
          <input
            type="checkbox"
            checked={reducedFlash}
            onChange={(e) => onToggleReducedFlash(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[#d8cce8] bg-white accent-[#7f22d0]"
          />
          <div className="text-xs leading-relaxed">
            <span className="flex items-center gap-1.5 font-semibold text-[#220538]">
              <Eye className="h-3.5 w-3.5 text-[#06b3d1]" />
              Enable Reduced Flash Mode
            </span>
            <span className="mt-0.5 block text-[#220538]/65">
              Softens contrast and brightness during playback to dampen sharp
              frame transitions.
            </span>
          </div>
        </label>

        <button
          type="button"
          onClick={onAcknowledge}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#7f22d0] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[#7f22d0]/25 transition hover:bg-[#9332e9] active:scale-[0.99]"
        >
          <Film className="h-4 w-4" />
          Enter Theater
        </button>
      </div>
    </div>
  );
}

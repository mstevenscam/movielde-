"use client";

import { Eye, Settings, Volume2, X } from "lucide-react";

interface SettingsModalProps {
  open: boolean;
  reducedFlash: boolean;
  soundEnabled: boolean;
  onToggleReducedFlash: (value: boolean) => void;
  onToggleSound: (value: boolean) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  reducedFlash,
  soundEnabled,
  onToggleReducedFlash,
  onToggleSound,
  onClose,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#220538]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#e4dbf2] bg-white p-6 text-[#220538] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e4dbf2] pb-3">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-[#7f22d0]" />
            <h2
              id="settings-modal-title"
              className="text-lg font-bold text-[#220538]"
            >
              Theater Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-[#220538]/60 hover:bg-[#f3eefb] hover:text-[#7f22d0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-4 transition hover:border-[#7f22d0]/50">
            <div className="text-sm">
              <span className="flex items-center gap-2 font-semibold text-[#220538]">
                <Eye className="h-4 w-4 text-[#06b3d1]" />
                Reduced Flash Mode
              </span>
              <span className="mt-1 block text-xs text-[#220538]/65">
                Lowers contrast and peak brightness during 1s–6s playback to
                soften rapid cuts.
              </span>
            </div>
            <input
              type="checkbox"
              checked={reducedFlash}
              onChange={(e) => onToggleReducedFlash(e.target.checked)}
              className="h-5 w-5 shrink-0 rounded border-[#d8cce8] bg-white accent-[#7f22d0]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#e4dbf2] bg-[#faf7ff] p-4 transition hover:border-[#7f22d0]/50">
            <div className="text-sm">
              <span className="flex items-center gap-2 font-semibold text-[#220538]">
                <Volume2 className="h-4 w-4 text-[#fe6a00]" />
                Countdown Beeps
              </span>
              <span className="mt-1 block text-xs text-[#220538]/65">
                Play a 3-2-1 cinema countdown beep before each clip starts.
              </span>
            </div>
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => onToggleSound(e.target.checked)}
              className="h-5 w-5 shrink-0 rounded border-[#d8cce8] bg-white accent-[#7f22d0]"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

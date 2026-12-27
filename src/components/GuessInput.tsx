"use client";

import { useEffect, useRef, useState } from "react";
import { FastForward, Search, Send, X } from "lucide-react";
import { searchCatalog } from "@/lib/staticEngine";
import type { AttemptRecord, CatalogMovie } from "@/lib/types";

interface GuessInputProps {
  catalog: CatalogMovie[];
  currentAttempt: number;
  attempts: AttemptRecord[];
  submitting: boolean;
  focusTrigger?: number;
  isMobile?: boolean;
  onSubmitGuess: (guess: string) => Promise<boolean>;
  onSkip: () => Promise<void>;
}

export function GuessInput({
  catalog,
  currentAttempt,
  attempts,
  submitting,
  focusTrigger = 0,
  isMobile = false,
  onSubmitGuess,
  onSkip,
}: GuessInputProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogMovie[]>([]);
  const [openDropdown, setOpenDropdown] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [wrongFlash, setWrongFlash] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Auto-focus guess input when a clip finishes playing (skip on touch/mobile so keyboard doesn't jump over the screen)
  useEffect(() => {
    if (!isMobile && focusTrigger > 0 && inputRef.current) {
      inputRef.current.focus();
    }
  }, [focusTrigger, isMobile]);

  const checkDropdownDirection = () => {
    const el = inputRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    setDropUp(spaceBelow < 270 && rect.top > 270);
  };

  // Close dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenDropdown(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const triggerShake = (msg: string) => {
    setErrorMsg(msg);
    setShake(true);
    setTimeout(() => setShake(false), 680);
  };

  const handleSubmit = async (titleOverride?: string) => {
    const candidate = (titleOverride ?? query).trim();
    if (!candidate) {
      triggerShake("Type a movie title or click Skip.");
      return;
    }

    const normalizedCandidate = candidate
      .replace(/\(\d{4}\)\s*$/g, "")
      .trim()
      .toLowerCase();

    const alreadyGuessed = attempts.some(
      (a) =>
        a.type === "guess" &&
        a.guess &&
        a.guess.replace(/\(\d{4}\)\s*$/g, "").trim().toLowerCase() ===
          normalizedCandidate
    );

    if (alreadyGuessed) {
      triggerShake("You already guessed that movie.");
      return;
    }

    setErrorMsg(null);
    setOpenDropdown(false);
    const won = await onSubmitGuess(candidate);
    setQuery("");
    setResults([]);
    if (!won) {
      setShake(true);
      setWrongFlash(true);
      setTimeout(() => setShake(false), 680);
      setTimeout(() => setWrongFlash(false), 900);
      inputRef.current?.focus();
    }
  };

  const selectMovie = (movie: CatalogMovie) => {
    setQuery(movie.title);
    setOpenDropdown(false);
    setActiveIndex(-1);
    setErrorMsg(null);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (!openDropdown || results.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      if (!openDropdown || results.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === "Escape") {
      setOpenDropdown(false);
      setActiveIndex(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (openDropdown && activeIndex >= 0 && results[activeIndex]) {
        selectMovie(results[activeIndex]);
      } else {
        void handleSubmit();
      }
    }
  };

  return (
    <div className="space-y-3">
      <div ref={containerRef} className="relative">
        <div
          className={`flex flex-col gap-2 sm:flex-row ${
            shake ? "animate-shake" : ""
          }`}
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#220538]/45" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              disabled={submitting}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                setErrorMsg(null);
                if (!next.trim()) {
                  setResults([]);
                  setOpenDropdown(false);
                  setActiveIndex(-1);
                } else {
                  const matches = searchCatalog(catalog, next);
                  checkDropdownDirection();
                  setResults(matches);
                  setOpenDropdown(matches.length > 0);
                  setActiveIndex(-1);
                }
              }}
              onFocus={() => {
                if (isMobile) {
                  window.setTimeout(() => {
                    inputRef.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    });
                  }, 180);
                }
                if (results.length > 0) {
                  checkDropdownDirection();
                  setOpenDropdown(true);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search for a movie title..."
              role="combobox"
              aria-label="Guess the movie title"
              aria-autocomplete="list"
              aria-controls="guess-listbox"
              aria-expanded={openDropdown}
              aria-activedescendant={
                openDropdown && activeIndex >= 0
                  ? `guess-option-${activeIndex}`
                  : undefined
              }
              className={`w-full rounded-xl border bg-white py-3 pl-10 pr-9 text-base text-[#220538] placeholder-[#220538]/40 outline-none shadow-xs transition duration-300 disabled:opacity-50 sm:text-sm ${
                wrongFlash
                  ? "border-[#ec4395] ring-2 ring-[#ec4395]/35"
                  : "border-[#d8cce8] focus:border-[#7f22d0] focus:ring-2 focus:ring-[#7f22d0]/20"
              }`}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setResults([]);
                  setOpenDropdown(false);
                }}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#220538]/50 hover:text-[#7f22d0]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#7f22d0] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-[#7f22d0]/25 transition hover:bg-[#9332e9] disabled:opacity-50 sm:flex-initial"
            >
              <Send className="h-4 w-4" />
              Submit
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setErrorMsg(null);
                setOpenDropdown(false);
                setQuery("");
                setResults([]);
                void onSkip();
              }}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#d8cce8] bg-white px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wide text-[#067c94] shadow-xs transition hover:border-[#06b3d1] hover:bg-[#f0fcff] disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5" />
              {currentAttempt < 6 ? "Skip (+1s)" : "Give Up"}
            </button>
          </div>
        </div>

        {/* Autocomplete Dropdown (auto-flips upward near viewport bottom) */}
        {openDropdown && results.length > 0 && (
          <ul
            id="guess-listbox"
            role="listbox"
            className={`absolute z-30 max-h-64 w-full overflow-y-auto rounded-xl border border-[#d8cce8] bg-white p-1.5 shadow-xl ${
              dropUp ? "bottom-full mb-1.5" : "mt-1.5"
            }`}
          >
            {results.map((movie, idx) => {
              const isHighlighted = idx === activeIndex;
              return (
                <li key={`${movie.title}-${movie.year}`}>
                  <button
                    id={`guess-option-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isHighlighted}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectMovie(movie);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition sm:py-2 ${
                      isHighlighted
                        ? "bg-[#7f22d0] text-white"
                        : "text-[#220538] hover:bg-[#f5f0fc]"
                    }`}
                  >
                    <span className="font-medium">{movie.title}</span>
                    <span
                      className={`font-mono text-xs ${
                        isHighlighted ? "text-white/85" : "text-[#7f22d0]/80"
                      }`}
                    >
                      {movie.year}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {errorMsg && (
        <p className="text-xs font-semibold text-[#fe6a00]">{errorMsg}</p>
      )}

      {/* Previous Guesses Log */}
      {attempts.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {attempts.map((item) => (
            <div
              key={item.attempt}
              className={`flex items-center justify-between rounded-lg border border-[#e4dbf2] bg-white px-3 py-2 text-xs shadow-2xs ${
                item.type === "guess" && !item.correct
                  ? "animate-wrong-slide"
                  : ""
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[11px] font-bold text-[#fe6a00]">
                  {item.attempt}s
                </span>
                {item.type === "skip" ? (
                  <span className="italic text-[#066d82]">Skipped</span>
                ) : (
                  <span className="font-medium text-[#220538]">
                    {item.guess}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {item.type === "guess" && !item.correct && item.clue && (
                  <span className="rounded-full border border-[#ffd000]/60 bg-[#fff8eb] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#8a5200]">
                    {item.clue}
                  </span>
                )}
                <span
                  className={`font-mono text-[11px] font-semibold uppercase ${
                    item.type === "skip" ? "text-[#06b3d1]" : "text-[#ec4395]"
                  }`}
                >
                  {item.type === "skip" ? "Skipped" : "Wrong"}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

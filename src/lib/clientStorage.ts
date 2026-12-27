import type {
  PlayerPreferences,
  PlayerStats,
  PuzzleProgress,
} from "./types";

const STORAGE_KEYS = {
  daily: "moviedle_daily_progress_v2",
  archive: "moviedle_archive_progress_v2",
  stats: "moviedle_stats_v1",
  prefs: "moviedle_prefs_v1",
} as const;

export const DEFAULT_STATS: PlayerStats = {
  dailyPlayed: 0,
  dailyWon: 0,
  currentStreak: 0,
  maxStreak: 0,
  lastCompletedDailyDate: null,
  distribution: [0, 0, 0, 0, 0, 0],
  archivePlayed: 0,
  archiveWon: 0,
  archiveCurrentStreak: 0,
  archiveMaxStreak: 0,
};

export const DEFAULT_PREFS: PlayerPreferences = {
  epilepsyAcknowledged: false,
  reducedFlash: false,
  soundEnabled: true,
  autoPlayNext: false,
};

function safeRead<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDailyProgressMap(): Record<string, PuzzleProgress> {
  return safeRead<Record<string, PuzzleProgress>>(STORAGE_KEYS.daily, {});
}

export function saveDailyProgress(
  date: string,
  progress: PuzzleProgress
): void {
  const map = getDailyProgressMap();
  map[date] = progress;
  safeWrite(STORAGE_KEYS.daily, map);
}

export function getArchiveProgressMap(): Record<string, PuzzleProgress> {
  return safeRead<Record<string, PuzzleProgress>>(STORAGE_KEYS.archive, {});
}

export function saveArchiveProgress(
  puzzleId: string,
  progress: PuzzleProgress
): void {
  const map = getArchiveProgressMap();
  map[puzzleId] = progress;
  safeWrite(STORAGE_KEYS.archive, map);
}

export function getPlayerStats(): PlayerStats {
  return safeRead<PlayerStats>(STORAGE_KEYS.stats, { ...DEFAULT_STATS });
}

export function savePlayerStats(stats: PlayerStats): void {
  safeWrite(STORAGE_KEYS.stats, stats);
}

export function getPlayerPreferences(): PlayerPreferences {
  return safeRead<PlayerPreferences>(STORAGE_KEYS.prefs, {
    ...DEFAULT_PREFS,
  });
}

export function savePlayerPreferences(prefs: PlayerPreferences): void {
  safeWrite(STORAGE_KEYS.prefs, prefs);
}

function previousUtcDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Updates daily or archive stats when a round finishes (won or lost).
 */
export function recordCompletionStats(params: {
  mode: "daily" | "archive";
  date?: string;
  won: boolean;
  attemptsUsed: number;
}): PlayerStats {
  const stats = getPlayerStats();
  const next: PlayerStats = {
    ...stats,
    distribution: [...stats.distribution] as PlayerStats["distribution"],
  };

  if (params.mode === "daily" && params.date) {
    if (next.lastCompletedDailyDate === params.date) {
      return next;
    }
    next.dailyPlayed += 1;
    if (params.won) {
      next.dailyWon += 1;
      const yesterday = previousUtcDate(params.date);
      next.currentStreak =
        next.lastCompletedDailyDate === yesterday
          ? next.currentStreak + 1
          : 1;
      next.maxStreak = Math.max(next.maxStreak, next.currentStreak);
      const idx = Math.min(5, Math.max(0, params.attemptsUsed - 1));
      next.distribution[idx] += 1;
    } else {
      next.currentStreak = 0;
    }
    next.lastCompletedDailyDate = params.date;
  } else {
    next.archivePlayed += 1;
    const prevArchStreak = next.archiveCurrentStreak ?? 0;
    const prevArchMax = next.archiveMaxStreak ?? 0;
    if (params.won) {
      next.archiveWon += 1;
      next.archiveCurrentStreak = prevArchStreak + 1;
      next.archiveMaxStreak = Math.max(prevArchMax, next.archiveCurrentStreak);
      const idx = Math.min(5, Math.max(0, params.attemptsUsed - 1));
      next.distribution[idx] += 1;
    } else {
      next.archiveCurrentStreak = 0;
      next.archiveMaxStreak = prevArchMax;
    }
  }

  savePlayerStats(next);
  return next;
}

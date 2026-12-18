import { normalizeTitle } from "./staticEngine";
import type {
  AttemptRecord,
  CatalogMovie,
  CommunityStatsResponse,
  StageBreakdown,
  StageGuessStat,
} from "./types";

const SUBMITTED_KEY = "moviedle_community_submitted_v1";
const LOCAL_STORE_KEY = "moviedle_local_community_v1";

interface LocalPuzzleBucket {
  plays: number;
  wins: number;
  solveDistribution: [number, number, number, number, number, number];
  stages: Record<
    "1" | "2" | "3" | "4" | "5" | "6",
    Record<string, { count: number; isCorrect: boolean }>
  >;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

export function resolveCanonicalGuessLabel(
  attempt: AttemptRecord,
  catalog: CatalogMovie[]
): string {
  if (attempt.type === "skip") return "Skipped";
  const raw = attempt.guess?.trim() || "";
  if (!raw) return "Other Guess";

  const exact = normalizeTitle(raw, { stripLeadingThe: false });
  const loose = normalizeTitle(raw, { stripLeadingThe: true });

  for (const movie of catalog) {
    if (normalizeTitle(movie.title, { stripLeadingThe: false }) === exact) {
      return movie.title;
    }
  }
  for (const movie of catalog) {
    if (normalizeTitle(movie.title, { stripLeadingThe: true }) === loose) {
      return movie.title;
    }
  }
  return "Other Guess";
}

function buildLocalResponse(
  puzzleId: string,
  bucket: LocalPuzzleBucket
): CommunityStatsResponse {
  const stages = {} as CommunityStatsResponse["stages"];
  for (const s of ["1", "2", "3", "4", "5", "6"] as const) {
    const entries = Object.entries(bucket.stages[s] ?? {}).sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      return a[0].localeCompare(b[0]);
    });
    const totalResponses = entries.reduce((sum, [, v]) => sum + v.count, 0);
    const topPicks: StageGuessStat[] = entries.slice(0, 5).map(([label, v]) => ({
      label,
      count: v.count,
      pct:
        totalResponses > 0 ? Math.round((v.count / totalResponses) * 100) : 0,
      isCorrect: v.isCorrect,
    }));
    const breakdown: StageBreakdown = { totalResponses, topPicks };
    stages[s] = breakdown;
  }

  return {
    source: "local",
    puzzleId,
    plays: bucket.plays,
    wins: bucket.wins,
    winRate: bucket.plays > 0 ? Math.round((bucket.wins / bucket.plays) * 100) : 0,
    solveDistribution: bucket.solveDistribution,
    stages,
  };
}

function emptyLocalBucket(): LocalPuzzleBucket {
  return {
    plays: 0,
    wins: 0,
    solveDistribution: [0, 0, 0, 0, 0, 0],
    stages: {
      "1": {},
      "2": {},
      "3": {},
      "4": {},
      "5": {},
      "6": {},
    },
  };
}

function submitOrReadLocalFallback(params: {
  submissionKey: string;
  puzzleId: string;
  won: boolean;
  winningStage?: number;
  attempts: AttemptRecord[];
  catalog: CatalogMovie[];
  alreadySubmitted: boolean;
}): CommunityStatsResponse {
  const store = readJson<Record<string, LocalPuzzleBucket>>(LOCAL_STORE_KEY, {});
  const bucket = store[params.puzzleId] ?? emptyLocalBucket();

  if (!params.alreadySubmitted) {
    bucket.plays += 1;
    if (params.won) {
      bucket.wins += 1;
      if (params.winningStage && params.winningStage >= 1 && params.winningStage <= 6) {
        bucket.solveDistribution[params.winningStage - 1] += 1;
      }
    }
    for (const att of params.attempts) {
      const key = String(att.attempt) as "1" | "2" | "3" | "4" | "5" | "6";
      const label = resolveCanonicalGuessLabel(att, params.catalog);
      const prev = bucket.stages[key][label] ?? { count: 0, isCorrect: false };
      bucket.stages[key][label] = {
        count: prev.count + 1,
        isCorrect: prev.isCorrect || (att.type === "guess" && att.correct),
      };
    }
    store[params.puzzleId] = bucket;
    writeJson(LOCAL_STORE_KEY, store);

    const submittedMap = readJson<Record<string, boolean>>(SUBMITTED_KEY, {});
    submittedMap[params.submissionKey] = true;
    writeJson(SUBMITTED_KEY, submittedMap);
  }

  return buildLocalResponse(params.puzzleId, bucket);
}

/**
 * Submits a completed round to Cloudflare Worker `/api/community` (once per round),
 * or fetches existing stats on revisit. Falls back to localStorage preview if
 * running under plain `next dev` without Wrangler.
 */
export async function submitOrFetchCommunityStats(params: {
  mode: "daily" | "archive";
  dailyDate?: string;
  puzzleId: string;
  won: boolean;
  attempts: AttemptRecord[];
  catalog: CatalogMovie[];
}): Promise<CommunityStatsResponse> {
  const submissionKey =
    params.mode === "daily" && params.dailyDate
      ? `daily:${params.dailyDate}:${params.puzzleId}`
      : `archive:${params.puzzleId}`;

  const submittedMap = readJson<Record<string, boolean>>(SUBMITTED_KEY, {});
  const alreadySubmitted = Boolean(submittedMap[submissionKey]);
  const winningStage = params.attempts.find((a) => a.correct)?.attempt;

  try {
    const res = alreadySubmitted
      ? await fetch(`/api/community/${encodeURIComponent(params.puzzleId)}`)
      : await fetch("/api/community", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            puzzleId: params.puzzleId,
            won: params.won,
            ...(winningStage ? { winningStage } : {}),
            attempts: params.attempts.map((a) => ({
              stage: a.attempt,
              type: a.type,
              ...(a.guess ? { guess: a.guess } : {}),
              correct: a.correct,
            })),
          }),
        });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as CommunityStatsResponse;
    if (!alreadySubmitted) {
      submittedMap[submissionKey] = true;
      writeJson(SUBMITTED_KEY, submittedMap);
    }
    return data;
  } catch {
    return submitOrReadLocalFallback({
      submissionKey,
      puzzleId: params.puzzleId,
      won: params.won,
      winningStage,
      attempts: params.attempts,
      catalog: params.catalog,
      alreadySubmitted,
    });
  }
}

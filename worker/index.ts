import catalogData from "../public/data/catalog.json";

interface CatalogEntry {
  title: string;
  year: number;
}

interface IncomingAttempt {
  stage: number;
  type: "guess" | "skip";
  guess?: string;
  correct: boolean;
}

interface CommunitySubmitBody {
  puzzleId: string;
  won: boolean;
  winningStage?: number;
  attempts: IncomingAttempt[];
}

interface StageGuessStat {
  label: string;
  count: number;
  pct: number;
  isCorrect: boolean;
}

interface StageBreakdown {
  totalResponses: number;
  topPicks: StageGuessStat[];
}

interface CommunityStatsResponse {
  source: "cloudflare";
  puzzleId: string;
  plays: number;
  wins: number;
  winRate: number;
  solveDistribution: [number, number, number, number, number, number];
  stages: Record<"1" | "2" | "3" | "4" | "5" | "6", StageBreakdown>;
}

const PUZZLE_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

function normalizeTitle(
  input: string,
  { stripLeadingThe = true }: { stripLeadingThe?: boolean } = {}
): string {
  let cleaned = String(input)
    .trim()
    .replace(/\(\d{4}\)\s*$/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (stripLeadingThe) {
    cleaned = cleaned.replace(/^the\s+/i, "").trim();
  }
  return cleaned;
}

const exactCatalogMap = new Map<string, string>();
const looseCatalogMap = new Map<string, string>();

for (const entry of catalogData as CatalogEntry[]) {
  const exact = normalizeTitle(entry.title, { stripLeadingThe: false });
  const loose = normalizeTitle(entry.title, { stripLeadingThe: true });
  if (exact && !exactCatalogMap.has(exact)) {
    exactCatalogMap.set(exact, entry.title);
  }
  if (loose && !looseCatalogMap.has(loose)) {
    looseCatalogMap.set(loose, entry.title);
  }
}

function sanitizeGuessLabel(attempt: IncomingAttempt): string {
  if (attempt.type === "skip") {
    return "Skipped";
  }
  const raw = typeof attempt.guess === "string" ? attempt.guess.trim() : "";
  if (!raw) return "Other Guess";

  const exact = normalizeTitle(raw, { stripLeadingThe: false });
  if (exact && exactCatalogMap.has(exact)) {
    return exactCatalogMap.get(exact)!;
  }
  const loose = normalizeTitle(raw, { stripLeadingThe: true });
  if (loose && looseCatalogMap.has(loose)) {
    return looseCatalogMap.get(loose)!;
  }
  return "Other Guess";
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function fetchCommunityStats(
  db: D1Database,
  puzzleId: string
): Promise<CommunityStatsResponse> {
  const totalsRow = await db
    .prepare(
      `SELECT plays, wins, win_1, win_2, win_3, win_4, win_5, win_6
       FROM puzzle_totals
       WHERE puzzle_id = ?`
    )
    .bind(puzzleId)
    .first<{
      plays: number;
      wins: number;
      win_1: number;
      win_2: number;
      win_3: number;
      win_4: number;
      win_5: number;
      win_6: number;
    }>();

  const guessesResult = await db
    .prepare(
      `SELECT stage, guess_label, is_correct, count
       FROM stage_guesses
       WHERE puzzle_id = ?
       ORDER BY stage ASC, count DESC, guess_label ASC`
    )
    .bind(puzzleId)
    .all<{
      stage: number;
      guess_label: string;
      is_correct: number;
      count: number;
    }>();

  const plays = Number(totalsRow?.plays ?? 0);
  const wins = Number(totalsRow?.wins ?? 0);
  const winRate = plays > 0 ? Math.round((wins / plays) * 100) : 0;
  const solveDistribution: [number, number, number, number, number, number] = [
    Number(totalsRow?.win_1 ?? 0),
    Number(totalsRow?.win_2 ?? 0),
    Number(totalsRow?.win_3 ?? 0),
    Number(totalsRow?.win_4 ?? 0),
    Number(totalsRow?.win_5 ?? 0),
    Number(totalsRow?.win_6 ?? 0),
  ];

  const grouped = new Map<
    number,
    Array<{ label: string; count: number; isCorrect: boolean }>
  >();
  for (let s = 1; s <= 6; s++) grouped.set(s, []);

  for (const row of guessesResult.results ?? []) {
    const stage = Number(row.stage);
    const arr = grouped.get(stage);
    if (!arr) continue;
    arr.push({
      label: row.guess_label,
      count: Number(row.count),
      isCorrect: Number(row.is_correct) === 1,
    });
  }

  const stages = {} as CommunityStatsResponse["stages"];
  for (const s of ["1", "2", "3", "4", "5", "6"] as const) {
    const rows = grouped.get(Number(s)) ?? [];
    const totalResponses = rows.reduce((sum, r) => sum + r.count, 0);
    const topPicks: StageGuessStat[] = rows.slice(0, 5).map((r) => ({
      label: r.label,
      count: r.count,
      pct:
        totalResponses > 0 ? Math.round((r.count / totalResponses) * 100) : 0,
      isCorrect: r.isCorrect,
    }));
    stages[s] = { totalResponses, topPicks };
  }

  return {
    source: "cloudflare",
    puzzleId,
    plays,
    wins,
    winRate,
    solveDistribution,
    stages,
  };
}

const worker: ExportedHandler<Env> = {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (request.method === "POST" && pathname === "/api/community") {
      let body: CommunitySubmitBody;
      try {
        body = (await request.json()) as CommunitySubmitBody;
      } catch {
        return jsonResponse({ error: "Invalid JSON payload" }, 400);
      }

      const puzzleId = String(body?.puzzleId ?? "").trim();
      if (!PUZZLE_ID_RE.test(puzzleId)) {
        return jsonResponse({ error: "Invalid puzzleId" }, 400);
      }

      if (!Array.isArray(body.attempts) || body.attempts.length < 1 || body.attempts.length > 6) {
        return jsonResponse({ error: "attempts must contain 1 to 6 entries" }, 400);
      }

      const seenStages = new Set<number>();
      const validAttempts: Array<{
        stage: number;
        label: string;
        isCorrect: number;
      }> = [];

      for (const att of body.attempts) {
        const stage = Number(att?.stage);
        if (!Number.isInteger(stage) || stage < 1 || stage > 6 || seenStages.has(stage)) {
          return jsonResponse({ error: "Invalid or duplicate attempt stage" }, 400);
        }
        seenStages.add(stage);
        const type = att.type === "skip" ? "skip" : "guess";
        const isCorrect = type === "guess" && Boolean(att.correct) ? 1 : 0;
        const label = sanitizeGuessLabel({
          stage,
          type,
          guess: att.guess,
          correct: Boolean(att.correct),
        });
        validAttempts.push({ stage, label, isCorrect });
      }

      const won = Boolean(body.won);
      const winningStage =
        won &&
        Number.isInteger(body.winningStage) &&
        body.winningStage! >= 1 &&
        body.winningStage! <= 6
          ? Number(body.winningStage)
          : won
            ? validAttempts.find((a) => a.isCorrect === 1)?.stage ?? 0
            : 0;

      const statements: D1PreparedStatement[] = [
        env.DB.prepare(
          `INSERT INTO puzzle_totals (
             puzzle_id, plays, wins, win_1, win_2, win_3, win_4, win_5, win_6, updated_at
           )
           VALUES (
             ?, 1, ?,
             CASE WHEN ? = 1 THEN 1 ELSE 0 END,
             CASE WHEN ? = 2 THEN 1 ELSE 0 END,
             CASE WHEN ? = 3 THEN 1 ELSE 0 END,
             CASE WHEN ? = 4 THEN 1 ELSE 0 END,
             CASE WHEN ? = 5 THEN 1 ELSE 0 END,
             CASE WHEN ? = 6 THEN 1 ELSE 0 END,
             datetime('now')
           )
           ON CONFLICT(puzzle_id) DO UPDATE SET
             plays = plays + 1,
             wins = wins + excluded.wins,
             win_1 = win_1 + excluded.win_1,
             win_2 = win_2 + excluded.win_2,
             win_3 = win_3 + excluded.win_3,
             win_4 = win_4 + excluded.win_4,
             win_5 = win_5 + excluded.win_5,
             win_6 = win_6 + excluded.win_6,
             updated_at = datetime('now')`
        ).bind(
          puzzleId,
          won ? 1 : 0,
          winningStage,
          winningStage,
          winningStage,
          winningStage,
          winningStage,
          winningStage
        ),
      ];

      for (const item of validAttempts) {
        statements.push(
          env.DB.prepare(
            `INSERT INTO stage_guesses (puzzle_id, stage, guess_label, is_correct, count)
             VALUES (?, ?, ?, ?, 1)
             ON CONFLICT(puzzle_id, stage, guess_label) DO UPDATE SET
               count = count + 1,
               is_correct = MAX(is_correct, excluded.is_correct)`
          ).bind(puzzleId, item.stage, item.label, item.isCorrect)
        );
      }

      await env.DB.batch(statements);

      console.log(
        JSON.stringify({
          event: "community_submit",
          puzzleId,
          won,
          winningStage,
          stagesCount: validAttempts.length,
        })
      );

      const stats = await fetchCommunityStats(env.DB, puzzleId);
      return jsonResponse(stats, 200);
    }

    if (request.method === "GET" && pathname.startsWith("/api/community/")) {
      const puzzleId = decodeURIComponent(
        pathname.replace("/api/community/", "")
      ).trim();
      if (!PUZZLE_ID_RE.test(puzzleId)) {
        return jsonResponse({ error: "Invalid puzzleId" }, 400);
      }
      const stats = await fetchCommunityStats(env.DB, puzzleId);
      return jsonResponse(stats, 200);
    }

    return env.ASSETS.fetch(request);
  },
};

export default worker;

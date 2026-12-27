import type {
  CatalogMovie,
  DailyPuzzleInfo,
  GuessRequest,
  GuessResponse,
  RevealData,
  StaticPublicPuzzle,
} from "./types";

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);
const MS_PER_DAY = 86_400_000;

export function normalizeTitle(
  input: string,
  { stripLeadingThe = true }: { stripLeadingThe?: boolean } = {}
): string {
  let cleaned = input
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

// Compact pure-JS SHA-256 fallback for environments without crypto.subtle (e.g. non-HTTPS LAN)
function sha256FallbackHex(str: string): string {
  const bytes = new TextEncoder().encode(str);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

export async function sha256Hex(text: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return sha256FallbackHex(text);
}

export function decodeReveal(
  puzzleId: string,
  revealEncoded: string
): RevealData {
  const binary = atob(revealEncoded);
  const key = new TextEncoder().encode(`moviedle-reveal:${puzzleId}`);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i) ^ key[i % key.length];
  }
  const json = new TextDecoder().decode(out);
  return JSON.parse(json) as RevealData;
}

export function getTodayUtcDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getDailyPuzzle(
  puzzles: StaticPublicPuzzle[],
  dateStr?: string | null
): DailyPuzzleInfo | null {
  if (puzzles.length === 0) return null;

  const date =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? dateStr
      : getTodayUtcDateString();
  const [y, m, d] = date.split("-").map(Number);
  const dayMs = Date.UTC(y, m - 1, d);
  const daysSinceEpoch = Math.floor((dayMs - EPOCH_UTC_MS) / MS_PER_DAY);
  const dailyNumber = Math.max(1, daysSinceEpoch + 1);
  const index =
    ((daysSinceEpoch % puzzles.length) + puzzles.length) % puzzles.length;

  return {
    date,
    dailyNumber,
    totalPuzzles: puzzles.length,
    puzzle: puzzles[index],
  };
}

function buildYearClue(targetYear: number, guessedYear: number): string {
  const diff = targetYear - guessedYear;
  if (diff === 0) return "Exact release year!";
  const absDiff = Math.abs(diff);
  const dir = diff > 0 ? "Newer ↑" : "Older ↓";
  if (absDiff <= 3) {
    return `Very close! ${dir}`;
  }
  const targetDecade = Math.floor(targetYear / 10) * 10;
  const guessedDecade = Math.floor(guessedYear / 10) * 10;
  if (targetDecade === guessedDecade) {
    return `Same decade (${targetDecade}s) • ${dir}`;
  }
  return `${diff > 0 ? "Newer" : "Older"} than ${guessedYear} ${diff > 0 ? "↑" : "↓"}`;
}

export async function verifyGuessLocally(
  puzzle: StaticPublicPuzzle,
  body: GuessRequest,
  guessedYear?: number | null
): Promise<GuessResponse> {
  const isSkip = Boolean(body.skip);
  const guessText = typeof body.guess === "string" ? body.guess.trim() : "";

  let correct = false;
  if (!isSkip && guessText) {
    const exactNorm = normalizeTitle(guessText, { stripLeadingThe: false });
    const looseNorm = normalizeTitle(guessText, { stripLeadingThe: true });

    const candidateHashes: string[] = [];
    if (exactNorm) {
      candidateHashes.push(await sha256Hex(`moviedle:${puzzle.id}:${exactNorm}`));
    }
    if (looseNorm && looseNorm !== exactNorm) {
      candidateHashes.push(await sha256Hex(`moviedle:${puzzle.id}:${looseNorm}`));
    }

    correct = candidateHashes.some((h) => puzzle.answerHashes.includes(h));
  }

  const gameOver = correct || body.attempt >= 6;
  const reveal = decodeReveal(puzzle.id, puzzle.revealEncoded);

  let clue: string | undefined;
  if (
    !isSkip &&
    !correct &&
    !gameOver &&
    typeof guessedYear === "number" &&
    Number.isFinite(guessedYear)
  ) {
    clue = buildYearClue(reveal.year, guessedYear);
  }

  return {
    correct,
    gameOver,
    ...(clue ? { clue } : {}),
    ...(gameOver ? { reveal } : {}),
  };
}

export function searchCatalog(
  catalog: CatalogMovie[],
  rawQuery: string
): CatalogMovie[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  const qLower = trimmed.toLowerCase();
  const qNorm = normalizeTitle(trimmed, { stripLeadingThe: false });
  const qLoose = normalizeTitle(trimmed, { stripLeadingThe: true });
  const startsWithDigitPenalty = (title: string) =>
    /^(the\s+)?\d/.test(title.trim().toLowerCase()) ? 1 : 0;

  const isWholeWordMatch = (haystack: string, needle: string): boolean => {
    if (!needle) return false;
    let idx = haystack.indexOf(needle);
    while (idx !== -1) {
      const beforeOk = idx === 0 || haystack[idx - 1] === " ";
      const afterIdx = idx + needle.length;
      const afterOk = afterIdx === haystack.length || haystack[afterIdx] === " ";
      if (beforeOk && afterOk) return true;
      idx = haystack.indexOf(needle, idx + 1);
    }
    return false;
  };

  const isWordPrefix = (haystack: string, needle: string): boolean => {
    if (!needle || !haystack.startsWith(needle)) return false;
    return haystack.length === needle.length || haystack[needle.length] === " ";
  };

  const scored: Array<{
    title: string;
    year: number;
    score: number;
    len: number;
    digitPen: number;
  }> = [];

  for (const movie of catalog) {
    const titleLower = movie.title.toLowerCase();
    const titleNorm = normalizeTitle(movie.title, { stripLeadingThe: false });
    const titleLoose = normalizeTitle(movie.title, { stripLeadingThe: true });
    const display = `${movie.title} (${movie.year})`.toLowerCase();

    let score = -1;
    if (qNorm && titleNorm === qNorm) {
      score = 0;
    } else if (isWordPrefix(titleNorm, qNorm) || titleLower === qLower) {
      score = 1;
    } else if (
      titleLower.startsWith(qLower) ||
      (qNorm && titleNorm.startsWith(qNorm))
    ) {
      score = 2;
    } else if (qLoose && isWordPrefix(titleLoose, qLoose)) {
      score = 3;
    } else if (
      (qNorm && isWholeWordMatch(titleNorm, qNorm)) ||
      (qLoose && isWholeWordMatch(titleLoose, qLoose))
    ) {
      score = 4;
    } else if (
      titleLower.includes(qLower) ||
      display.includes(qLower) ||
      (qLoose && titleLoose.includes(qLoose))
    ) {
      score = 5;
    }

    if (score >= 0) {
      scored.push({
        title: movie.title,
        year: movie.year,
        score,
        len: movie.title.length,
        digitPen: qNorm === "the" ? startsWithDigitPenalty(movie.title) : 0,
      });
    }
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.digitPen !== b.digitPen) return a.digitPen - b.digitPen;
    if (a.len !== b.len) return a.len - b.len;
    return a.title.localeCompare(b.title);
  });

  // Light franchise diversity when typing short queries (e.g. "star" shows both Star Trek & Star Wars)
  const wordCount = qNorm ? qNorm.split(" ").length : 0;
  if (wordCount === 1 && scored.length > 8) {
    const primary: typeof scored = [];
    const overflow: typeof scored = [];
    const prefixCounts = new Map<string, number>();
    for (const item of scored) {
      const words = normalizeTitle(item.title, { stripLeadingThe: true }).split(" ");
      const key = words.length >= 2 ? `${words[0]} ${words[1]}` : words[0];
      const count = prefixCounts.get(key) ?? 0;
      if (count < 2) {
        prefixCounts.set(key, count + 1);
        primary.push(item);
      } else {
        overflow.push(item);
      }
    }
    return [...primary, ...overflow]
      .slice(0, 8)
      .map(({ title, year }) => ({ title, year }));
  }

  return scored.slice(0, 8).map(({ title, year }) => ({ title, year }));
}

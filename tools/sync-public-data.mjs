import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(PROJECT_ROOT, "data");
const PUBLIC_DATA_DIR = path.join(PROJECT_ROOT, "public", "data");

export function normalizeTitle(
  input,
  { stripLeadingThe = true } = {}
) {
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

function sha256Hex(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function encodeReveal(puzzleId, revealData) {
  const payload = Buffer.from(JSON.stringify(revealData), "utf8");
  const key = Buffer.from(`moviedle-reveal:${puzzleId}`, "utf8");
  const xored = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) {
    xored[i] = payload[i] ^ key[i % key.length];
  }
  return xored.toString("base64");
}

function readJsonArray(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  return JSON.parse(raw);
}

/**
 * Generates spoiler-safe `public/data/puzzles.public.json` and
 * `public/data/catalog.json` from `data/puzzles.json` and `data/catalog.json`.
 */
export function syncPublicData() {
  const puzzles = readJsonArray(path.join(DATA_DIR, "puzzles.json")).sort(
    (a, b) => a.puzzleNumber - b.puzzleNumber
  );
  const baseCatalog = readJsonArray(path.join(DATA_DIR, "catalog.json"));

  const publicPuzzles = puzzles.map((p) => {
    const candidates = [p.title, ...(p.aliases ?? [])];
    const hashSet = new Set();

    for (const candidate of candidates) {
      const exact = normalizeTitle(candidate, { stripLeadingThe: false });
      const loose = normalizeTitle(candidate, { stripLeadingThe: true });
      if (exact) hashSet.add(sha256Hex(`moviedle:${p.id}:${exact}`));
      if (loose) hashSet.add(sha256Hex(`moviedle:${p.id}:${loose}`));
    }

    const revealData = {
      title: p.title,
      year: p.year,
      director: p.director,
      genres: p.genres,
      runtimeMinutes: p.runtimeMinutes,
      sourceNote: p.sourceNote,
      ...(p.imdbId ? { imdbId: p.imdbId } : {}),
      spriteUrl: p.spriteUrl,
      cols: p.cols,
      rows: p.rows,
      frameCount: p.frameCount,
      frameWidth: p.frameWidth,
      frameHeight: p.frameHeight,
      fps: p.fps,
    };

    return {
      id: p.id,
      puzzleNumber: p.puzzleNumber,
      spriteUrl: p.spriteUrl,
      cols: p.cols,
      rows: p.rows,
      frameCount: p.frameCount,
      frameWidth: p.frameWidth,
      frameHeight: p.frameHeight,
      fps: p.fps,
      answerHashes: Array.from(hashSet),
      revealEncoded: encodeReveal(p.id, revealData),
    };
  });

  // Merge puzzles into public catalog
  const seen = new Set(
    baseCatalog.map((m) => `${m.title.trim().toLowerCase()}::${m.year}`)
  );
  const mergedCatalog = [...baseCatalog];
  for (const p of puzzles) {
    const key = `${p.title.trim().toLowerCase()}::${p.year}`;
    if (!seen.has(key)) {
      seen.add(key);
      mergedCatalog.push({ title: p.title, year: p.year });
    }
  }
  mergedCatalog.sort((a, b) => a.title.localeCompare(b.title));

  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(PUBLIC_DATA_DIR, "puzzles.public.json"),
    JSON.stringify(publicPuzzles, null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(PUBLIC_DATA_DIR, "catalog.json"),
    JSON.stringify(mergedCatalog) + "\n",
    "utf8"
  );

  console.log(
    `[sync-data] Wrote ${publicPuzzles.length} public puzzle(s) and ${mergedCatalog.length} catalog entries to public/data/.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncPublicData();
}

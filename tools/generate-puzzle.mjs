import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { syncPublicData } from "./sync-public-data.mjs";

const require = createRequire(import.meta.url);
const PROJECT_ROOT = path.resolve(import.meta.dirname, "..");
const PUZZLES_JSON_PATH = path.join(PROJECT_ROOT, "data", "puzzles.json");
const CATALOG_JSON_PATH = path.join(PROJECT_ROOT, "data", "catalog.json");
const PUBLIC_PUZZLES_DIR = path.join(PROJECT_ROOT, "public", "puzzles");
const USER_AGENT = "MoviedleGenerator/1.0";

function resolveFfmpegBinary() {
  const ffmpegPath = process.env.FFMPEG_PATH || require("ffmpeg-static");
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
    throw new Error(`ffmpeg binary not found at: ${ffmpegPath}`);
  }
  return ffmpegPath;
}

function runProcess(cmd, args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      reject(new Error(`${path.basename(cmd)} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${path.basename(cmd)} exited with ${code}: ${stderr.slice(-500)}`));
      }
    });
  });
}

function isRemoteInput(input) {
  return /^https?:\/\//i.test(input);
}

async function resolveFinalUrl(url) {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    return res.url || url;
  } catch {
    return url;
  }
}

async function probeDuration(ffmpegPath, input) {
  const args = ["-hide_banner"];
  if (isRemoteInput(input)) {
    args.push("-user_agent", USER_AGENT);
  }
  args.push("-i", input);

  const stderr = await new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let errBuf = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      reject(new Error("ffmpeg duration probe timed out after 30000ms"));
    }, 30000);

    child.stderr.on("data", (d) => {
      errBuf += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", () => {
      clearTimeout(timer);
      if (!timedOut) resolve(errBuf);
    });
  });

  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (!match) {
    throw new Error(`Could not determine valid video duration for: ${input}`);
  }
  const duration =
    Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Could not determine valid video duration for: ${input}`);
  }
  return duration;
}

async function extractSingleFrame(ffmpegPath, input, timestamp, outFile, frameWidth, frameHeight) {
  const remote = isRemoteInput(input);
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  if (remote) {
    args.push(
      "-reconnect",
      "1",
      "-reconnect_streamed",
      "1",
      "-reconnect_delay_max",
      "2",
      "-user_agent",
      USER_AGENT
    );
  }
  args.push(
    "-ss",
    timestamp.toFixed(3),
    "-i",
    input,
    "-frames:v",
    "1",
    "-vf",
    `scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=decrease,setsar=1,pad=${frameWidth}:${frameHeight}:(ow-iw)/2:(oh-ih)/2:black`,
    "-q:v",
    "3",
    "-update",
    "1",
    outFile
  );

  await runProcess(ffmpegPath, args, { timeoutMs: 30000 });
  if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
    throw new Error(`Empty frame output at ${timestamp.toFixed(3)}s`);
  }
}

async function extractWithRetry(
  ffmpegPath,
  input,
  timestamp,
  outFile,
  frameWidth,
  frameHeight,
  maxAttempts = 2
) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await extractSingleFrame(ffmpegPath, input, timestamp, outFile, frameWidth, frameHeight);
      return true;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 500));
      }
    }
  }
  console.warn(`  [warn] Frame at ${timestamp.toFixed(2)}s failed after ${maxAttempts} tries: ${lastErr?.message}`);
  return false;
}

async function downloadAndNormalizeFrame(
  ffmpegPath,
  url,
  rawFile,
  outFile,
  frameWidth,
  frameHeight,
  maxAttempts = 2
) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} downloading ${url}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(rawFile, buf);
      await runProcess(
        ffmpegPath,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          rawFile,
          "-frames:v",
          "1",
          "-vf",
          `scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=decrease,setsar=1,pad=${frameWidth}:${frameHeight}:(ow-iw)/2:(oh-ih)/2:black`,
          "-q:v",
          "3",
          "-update",
          "1",
          outFile,
        ],
        { timeoutMs: 15000 }
      );
      if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
        throw new Error(`Empty normalized frame from ${url}`);
      }
      return true;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 400));
      }
    }
  }
  console.warn(`  [warn] Frame URL failed after ${maxAttempts} tries: ${lastErr?.message}`);
  return false;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function next() {
    while (true) {
      const i = nextIndex++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function readJsonArray(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  return JSON.parse(raw);
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function nextOpaqueId(puzzles) {
  let maxNum = 0;
  for (const p of puzzles) {
    const m = /^p-(\d+)$/.exec(p.id);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `p-${String(maxNum + 1).padStart(3, "0")}`;
}

function nextPuzzleNumber(puzzles) {
  let maxNum = 0;
  for (const p of puzzles) {
    if (typeof p.puzzleNumber === "number") {
      maxNum = Math.max(maxNum, p.puzzleNumber);
    }
  }
  return maxNum + 1;
}

export function puzzleSpriteExists(id) {
  const spritePath = path.join(PUBLIC_PUZZLES_DIR, id, "sprite.webp");
  return fs.existsSync(spritePath) && fs.statSync(spritePath).size > 1024;
}

export function listPuzzles() {
  return readJsonArray(PUZZLES_JSON_PATH).sort(
    (a, b) => a.puzzleNumber - b.puzzleNumber
  );
}

export function deletePuzzle(id) {
  const puzzles = readJsonArray(PUZZLES_JSON_PATH);
  const exists = puzzles.some((p) => p.id === id);
  if (!exists) return false;

  const nextPuzzles = puzzles.filter((p) => p.id !== id);
  writeJson(PUZZLES_JSON_PATH, nextPuzzles);
  fs.rmSync(path.join(PUBLIC_PUZZLES_DIR, id), { recursive: true, force: true });
  syncPublicData();
  return true;
}

/**
 * Generates a single 10x9 WebP sprite sheet (`sprite.webp`, 90 frames @ 400x225)
 * for a movie, upserts metadata in `data/puzzles.json` & `data/catalog.json`,
 * and syncs `public/data/`.
 */
export async function generatePuzzle(options) {
  const {
    input,
    frameUrls,
    title,
    year,
    director = "Unknown",
    genres = ["Classic"],
    aliases = [],
    sourceNote = "Local Video",
    imdbId,
    runtimeMinutes: providedRuntimeMinutes,
    startPct = 0.04,
    endPct = 0.94,
    fps = 15,
    cols = 10,
    rows = 9,
    frameWidth = 384,
    frameHeight = 216,
    quality = 72,
    id: requestedId,
    force = false,
  } = options;

  const hasFrameUrls = Array.isArray(frameUrls) && frameUrls.length > 0;
  if ((!input && !hasFrameUrls) || !title || !Number.isFinite(Number(year))) {
    throw new Error("Missing required fields: (input or frameUrls), title, year");
  }
  if (!hasFrameUrls && !isRemoteInput(input) && !fs.existsSync(input)) {
    throw new Error(`Input file not found: ${input}`);
  }
  if (startPct < 0 || startPct > 0.4 || endPct < 0.6 || endPct > 1 || startPct >= endPct) {
    throw new Error(`Invalid startPct (${startPct}) / endPct (${endPct}) range`);
  }

  const ffmpegPath = resolveFfmpegBinary();
  const puzzles = readJsonArray(PUZZLES_JSON_PATH);
  const id = requestedId || nextOpaqueId(puzzles);
  const existing = puzzles.find((p) => p.id === id);

  if (existing && !force && puzzleSpriteExists(id) && existing.spriteUrl) {
    console.log(`[skip] ${id} (${title}) sprite already exists. Use --force to regenerate.`);
    return existing;
  }

  console.log(`\n[generate] ${id} -> "${title}" (${year})`);

  const frameCount = cols * rows;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `moviedle-${id}-`));
  const framesDir = path.join(tempDir, "frames");
  fs.mkdirSync(framesDir, { recursive: true });

  try {
    let runtimeMinutes = providedRuntimeMinutes || 90;
    const frameFiles = Array.from({ length: frameCount }, (_, idx) =>
      path.join(framesDir, `frame_${String(idx).padStart(4, "0")}.jpg`)
    );

    let successes;
    if (hasFrameUrls) {
      console.log(`  Downloading & normalizing ${frameCount} frames from ${frameUrls.length} storyboard URLs...`);
      const selectedUrls = Array.from({ length: frameCount }, (_, idx) => {
        const srcIdx = Math.min(
          frameUrls.length - 1,
          Math.round((idx * (frameUrls.length - 1)) / Math.max(1, frameCount - 1))
        );
        return frameUrls[srcIdx];
      });
      const rawDir = path.join(tempDir, "raw");
      fs.mkdirSync(rawDir, { recursive: true });

      successes = await runPool(selectedUrls, 6, async (url, idx) => {
        const rawFile = path.join(rawDir, `raw_${String(idx).padStart(4, "0")}.jpg`);
        return downloadAndNormalizeFrame(
          ffmpegPath,
          url,
          rawFile,
          frameFiles[idx],
          frameWidth,
          frameHeight,
          2
        );
      });
    } else {
      const resolvedInput = isRemoteInput(input) ? await resolveFinalUrl(input) : input;
      const duration = await probeDuration(ffmpegPath, resolvedInput);
      runtimeMinutes = providedRuntimeMinutes || Math.max(1, Math.round(duration / 60));
      console.log(`  Duration: ${duration.toFixed(1)}s (~${runtimeMinutes} min)`);

      const startTime = duration * startPct;
      const endTime = duration * endPct;
      const span = Math.max(0.2, endTime - startTime);

      const timestamps = Array.from({ length: frameCount }, (_, idx) => {
        if (frameCount === 1) return startTime;
        return startTime + (span * idx) / (frameCount - 1);
      });

      const concurrency = isRemoteInput(resolvedInput) ? 4 : 6;
      console.log(`  Extracting ${frameCount} frames across ${startTime.toFixed(1)}s..${endTime.toFixed(1)}s...`);
      successes = await runPool(timestamps, concurrency, async (ts, idx) => {
        return extractWithRetry(
          ffmpegPath,
          resolvedInput,
          ts,
          frameFiles[idx],
          frameWidth,
          frameHeight,
          2
        );
      });
    }

    const okCount = successes.filter(Boolean).length;
    if (okCount === 0) {
      throw new Error(`Failed to extract any frames for ${title}`);
    }

    if (okCount < frameCount) {
      for (let i = 0; i < frameCount; i++) {
        if (successes[i]) continue;
        let nearest = -1;
        for (let offset = 1; offset < frameCount; offset++) {
          if (i - offset >= 0 && successes[i - offset]) {
            nearest = i - offset;
            break;
          }
          if (i + offset < frameCount && successes[i + offset]) {
            nearest = i + offset;
            break;
          }
        }
        if (nearest !== -1) {
          fs.copyFileSync(frameFiles[nearest], frameFiles[i]);
        }
      }
      console.log(`  Filled ${frameCount - okCount} failed frame(s) from nearest neighbor.`);
    }

    const outDir = path.join(PUBLIC_PUZZLES_DIR, id);
    fs.mkdirSync(outDir, { recursive: true });
    const outSprite = path.join(outDir, "sprite.webp");

    await runProcess(
      ffmpegPath,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-framerate",
        String(fps),
        "-start_number",
        "0",
        "-i",
        path.join(framesDir, "frame_%04d.jpg"),
        "-vf",
        `tile=${cols}x${rows}`,
        "-frames:v",
        "1",
        "-c:v",
        "libwebp",
        "-quality",
        String(quality),
        "-compression_level",
        "6",
        outSprite,
      ],
      { timeoutMs: 60000 }
    );

    const spriteKb = Math.round(fs.statSync(outSprite).size / 1024);
    const puzzleNumber = existing?.puzzleNumber ?? nextPuzzleNumber(puzzles);
    const record = {
      id,
      puzzleNumber,
      title: String(title).trim(),
      ...(aliases.length > 0 ? { aliases } : {}),
      year: Number(year),
      director: String(director).trim(),
      genres: genres.map((g) => g.trim()).filter(Boolean),
      runtimeMinutes,
      sourceNote: String(sourceNote).trim(),
      ...(typeof imdbId === "string" && /^tt\d+$/.test(imdbId.trim())
        ? { imdbId: imdbId.trim() }
        : {}),
      spriteUrl: `/puzzles/${id}/sprite.webp`,
      cols,
      rows,
      frameCount,
      frameWidth,
      frameHeight,
      fps,
    };

    const nextPuzzles = puzzles.filter((p) => p.id !== id);
    nextPuzzles.push(record);
    nextPuzzles.sort((a, b) => a.puzzleNumber - b.puzzleNumber);
    writeJson(PUZZLES_JSON_PATH, nextPuzzles);

    const catalog = readJsonArray(CATALOG_JSON_PATH);
    const alreadyInCatalog = catalog.some(
      (c) =>
        c.title.toLowerCase() === record.title.toLowerCase() &&
        Number(c.year) === record.year
    );
    if (!alreadyInCatalog) {
      catalog.push({ title: record.title, year: record.year });
      catalog.sort((a, b) => a.title.localeCompare(b.title));
      writeJson(CATALOG_JSON_PATH, catalog);
    }

    syncPublicData();
    console.log(
      `  Done! Saved ${id} (Puzzle #${puzzleNumber}) -> public/puzzles/${id}/sprite.webp (${spriteKb} KB)`
    );
    return record;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    if (key === "force") {
      args.force = true;
      continue;
    }
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw new Error(`Missing value for flag --${key}`);
    }
    args[key] = val;
    i++;
  }
  return args;
}

function printUsage() {
  console.log(`Usage:
  npm run generate-puzzle -- \\
    --input "/path/to/movie.mp4" \\
    --title "Movie Title" \\
    --year 1999 \\
    [--director "Director Name"] \\
    [--genres "Sci-Fi,Action"] \\
    [--aliases "Alt Title 1,Alt Title 2"] \\
    [--source "Local Video"] \\
    [--start-pct 0.04] \\
    [--end-pct 0.94] \\
    [--quality 72] \\
    [--id p-009] \\
    [--force]`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    if (cli.help || !cli.input || !cli.title || !cli.year) {
      printUsage();
      process.exit(cli.help ? 0 : 1);
    }
    await generatePuzzle({
      input: cli.input,
      title: cli.title,
      year: Number(cli.year),
      director: cli.director || "Unknown",
      genres: cli.genres ? cli.genres.split(",") : ["Classic"],
      aliases: cli.aliases ? cli.aliases.split(",").map((a) => a.trim()).filter(Boolean) : [],
      sourceNote: cli.source || "Local Video",
      startPct: cli["start-pct"] !== undefined ? Number(cli["start-pct"]) : 0.04,
      endPct: cli["end-pct"] !== undefined ? Number(cli["end-pct"]) : 0.94,
      quality: cli.quality !== undefined ? Number(cli.quality) : 72,
      id: cli.id,
      force: Boolean(cli.force),
    });
  } catch (err) {
    console.error("Error:", err.message);
    process.exit(1);
  }
}

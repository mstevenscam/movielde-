import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import {
  deletePuzzle,
  generatePuzzle,
  listPuzzles,
} from "./generate-puzzle.mjs";
import {
  lookupMovieMetadata,
  parseMovieFilename,
  probeVideoMetadata,
} from "./metadata-lookup.mjs";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC_PUZZLES_DIR = path.join(PROJECT_ROOT, "public", "puzzles");
const SCHEDULE_CONFIG_PATH = path.join(
  PROJECT_ROOT,
  "data",
  "studio-schedule.local.json"
);
const UI_HTML_PATH = path.join(import.meta.dirname, "importer-ui.html");
const PORT = Number(process.env.IMPORTER_PORT || 4000);
const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "moviedle-uploads-"));

const uploadedFiles = new Map();
let isPublishing = false;

function runGit(args) {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      {
        cwd: PROJECT_ROOT,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        timeout: 60000,
        maxBuffer: 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = (stderr || stdout || err.message || "Git error").trim();
          reject(new Error(msg));
          return;
        }
        resolve(String(stdout || "").trim());
      }
    );
  });
}

async function getPublishStatus() {
  const raw = await runGit([
    "status",
    "--porcelain",
    "--",
    "data/",
    "public/puzzles/",
    "public/data/",
  ]);
  const pendingFiles = raw
    ? raw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  let aheadCount = 0;
  try {
    const aheadRaw = await runGit(["rev-list", "--count", "@{u}..HEAD"]);
    aheadCount = Number(aheadRaw) || 0;
  } catch {
    aheadCount = 0;
  }
  return {
    pendingFiles,
    pendingCount: pendingFiles.length,
    aheadCount,
    totalPuzzles: listPuzzles().length,
    publishing: isPublishing,
  };
}

const DEFAULT_SCHEDULE_CONFIG = {
  enabled: false,
  folderPath: "",
  scheduleMode: "daily",
  dailyTime: "03:00",
  intervalMinutes: 60,
  recursive: true,
  skipJunk: true,
  skipShort: true,
  deleteAfterImport: true,
  deleteDuplicates: true,
  sourceNote: "Personal Collection",
  startPct: 0.04,
  endPct: 0.94,
  quality: 72,
  lastRunAt: null,
  lastDailyDate: null,
  lastSummary: null,
  recentLogs: [],
};

function loadScheduleConfig() {
  try {
    if (!fs.existsSync(SCHEDULE_CONFIG_PATH)) {
      return { ...DEFAULT_SCHEDULE_CONFIG };
    }
    const raw = JSON.parse(fs.readFileSync(SCHEDULE_CONFIG_PATH, "utf8"));
    return {
      ...DEFAULT_SCHEDULE_CONFIG,
      ...raw,
      recentLogs: Array.isArray(raw?.recentLogs) ? raw.recentLogs.slice(0, 50) : [],
    };
  } catch {
    return { ...DEFAULT_SCHEDULE_CONFIG };
  }
}

let scheduleConfig = loadScheduleConfig();

function saveScheduleConfig(next) {
  scheduleConfig = {
    ...DEFAULT_SCHEDULE_CONFIG,
    ...next,
    recentLogs: Array.isArray(next?.recentLogs) ? next.recentLogs.slice(0, 50) : [],
  };
  fs.mkdirSync(path.dirname(SCHEDULE_CONFIG_PATH), { recursive: true });
  fs.writeFileSync(
    SCHEDULE_CONFIG_PATH,
    JSON.stringify(scheduleConfig, null, 2),
    "utf8"
  );
  return scheduleConfig;
}

const autoImportState = {
  running: false,
  stopRequested: false,
  trigger: null,
  phase: "idle",
  currentFile: "",
  processed: 0,
  total: 0,
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1024 * 1024) {
      throw new Error("JSON payload too large");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

function getSpriteSizeBytes(id) {
  const sp = path.join(PUBLIC_PUZZLES_DIR, id, "sprite.webp");
  if (!fs.existsSync(sp)) return 0;
  return fs.statSync(sp).size;
}

function cleanupUploads() {
  try {
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on exit
  }
}

const VIDEO_EXTS = new Set([".mp4", ".mkv", ".mov", ".m4v", ".webm", ".avi"]);
const JUNK_FILE_RE =
  /(^|[\s._\-\[\(])(sample|trailer|teaser|featurette|behind[\s._-]*the[\s._-]*scenes|deleted[\s._-]*scenes|extras?|bonus|making[\s._-]*of|preview)([\s._\-\]\)]|$)/i;
const TV_EPISODE_RE = /\bS\d{1,2}E\d{1,2}\b|\b\d{1,2}x\d{2}\b/i;
const GENERIC_STEM_RE = /^(movie|film|video|feature|main|disc\d*|cd\d*)$/i;

function normalizeTitleKey(title) {
  return String(title || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findDuplicatePuzzle(puzzles, title, year, aliases = []) {
  const candidates = [title, ...(Array.isArray(aliases) ? aliases : [])]
    .map(normalizeTitleKey)
    .filter(Boolean);
  if (candidates.length === 0) return null;

  const targetYear = Number(year);
  const hasTargetYear = Number.isFinite(targetYear) && targetYear >= 1888;

  for (const p of puzzles) {
    const existingKeys = [p.title, ...(Array.isArray(p.aliases) ? p.aliases : [])]
      .map(normalizeTitleKey)
      .filter(Boolean);

    const titleMatches = candidates.some((c) => existingKeys.includes(c));
    if (!titleMatches) continue;

    const existingYear = Number(p.year);
    const hasExistingYear = Number.isFinite(existingYear) && existingYear >= 1888;
    if (!hasTargetYear || !hasExistingYear || targetYear === existingYear) {
      return {
        id: p.id,
        puzzleNumber: p.puzzleNumber,
        title: p.title,
        year: p.year,
      };
    }
  }
  return null;
}

function expandFolderPath(rawPath) {
  const trimmed = String(rawPath || "").trim();
  if (!trimmed) return "";
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

function scanVideoFolder(rawFolderPath, { recursive = true, skipJunk = true } = {}) {
  const expanded = expandFolderPath(rawFolderPath);
  if (!expanded) {
    throw new Error("Folder path is required");
  }
  const resolved = path.resolve(expanded);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Folder does not exist: ${resolved}`);
  }
  if (!fs.statSync(resolved).isDirectory()) {
    throw new Error(`Path is not a folder: ${resolved}`);
  }

  const existingPuzzles = listPuzzles();
  const files = [];
  let skippedJunkCount = 0;

  function walk(dirPath) {
    let entries;
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.startsWith("._")) continue;
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        if (recursive) walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (!VIDEO_EXTS.has(ext)) continue;

      const relPath = path.relative(resolved, fullPath);
      const baseNoExt = entry.name.slice(0, -ext.length);

      if (skipJunk && (JUNK_FILE_RE.test(baseNoExt) || TV_EPISODE_RE.test(baseNoExt))) {
        skippedJunkCount++;
        continue;
      }

      let parsed = parseMovieFilename(entry.name);
      const parentDirName = path.basename(path.dirname(fullPath));
      if (dirPath !== resolved) {
        const parentParsed = parseMovieFilename(`${parentDirName}${ext}`);
        const stem = baseNoExt.replace(/[^a-z0-9]/gi, "");
        if (
          GENERIC_STEM_RE.test(stem) ||
          stem.length < 3 ||
          (!parsed.year && parentParsed.year && parentParsed.title)
        ) {
          parsed = parentParsed;
        }
      }

      let sizeBytes = 0;
      try {
        sizeBytes = fs.statSync(fullPath).size;
      } catch {
        sizeBytes = 0;
      }

      const initialDuplicate = findDuplicatePuzzle(
        existingPuzzles,
        parsed.title,
        parsed.year
      );

      files.push({
        filePath: fullPath,
        relPath,
        filename: entry.name,
        sizeBytes,
        parsed,
        initialDuplicate,
      });
    }
  }

  walk(resolved);
  files.sort((a, b) => a.relPath.localeCompare(b.relPath));

  return {
    folderPath: resolved,
    totalFound: files.length,
    skippedJunkCount,
    files,
  };
}

function safeDeleteInsideWatchFolder(filePath, watchFolderResolved) {
  const realRoot = fs.realpathSync(watchFolderResolved);
  const lstat = fs.lstatSync(filePath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new Error("Refused delete: target is not a regular file");
  }
  const realFile = fs.realpathSync(filePath);
  if (!realFile.startsWith(realRoot + path.sep)) {
    throw new Error("Refused delete: target is outside watch folder");
  }
  fs.unlinkSync(realFile);
}

async function isFileStable(filePath, delayMs = 1500) {
  try {
    const s1 = fs.statSync(filePath);
    if (!s1.isFile() || s1.size <= 0) return false;
    await new Promise((r) => setTimeout(r, delayMs));
    const s2 = fs.statSync(filePath);
    return s2.isFile() && s2.size === s1.size && s2.mtimeMs === s1.mtimeMs;
  } catch {
    return false;
  }
}

async function lookupWithRetry({ title, year }) {
  try {
    return await lookupMovieMetadata({ title, year });
  } catch (err) {
    const msg = String(err?.message || "");
    if (/HTTP (429|5\d\d)|timed out|abort/i.test(msg)) {
      await new Promise((r) => setTimeout(r, 1200));
      return await lookupMovieMetadata({ title, year });
    }
    throw err;
  }
}

async function resolveVideoForBatch({ filePath, parsedTitle, parsedYear }) {
  const fallbackParsed = parseMovieFilename(path.basename(filePath));
  const queryTitle = String(parsedTitle || fallbackParsed.title || "").trim();
  const queryYear =
    parsedYear !== undefined && parsedYear !== null && parsedYear !== ""
      ? Number(parsedYear)
      : fallbackParsed.year;

  let probe = { durationSeconds: null, runtimeMinutes: null, embeddedTags: {} };
  try {
    probe = await probeVideoMetadata(filePath);
  } catch {
    // Non-fatal; corrupt files will fail clearly during generatePuzzle if attempted
  }

  let matches = [];
  let lookupError = null;
  if (queryTitle) {
    try {
      matches = await lookupWithRetry({
        title: queryTitle,
        year: Number.isFinite(queryYear) ? queryYear : null,
      });
    } catch (err) {
      lookupError = err?.message || "Lookup failed";
    }
  }

  const best = matches[0] || null;
  const resolvedTitle = best?.title || queryTitle;
  const resolvedYear =
    best?.year ?? (Number.isFinite(queryYear) ? queryYear : null);
  const resolvedDirector =
    best?.director || probe.embeddedTags?.director || "";
  const resolvedGenres =
    best?.genres?.length
      ? best.genres
      : probe.embeddedTags?.genre
        ? [probe.embeddedTags.genre]
        : [];
  const resolvedAliases = best?.aliases || [];
  const resolvedRuntime =
    probe.runtimeMinutes ?? best?.runtimeMinutes ?? null;

  let confidence = "needs_review";
  if (best && resolvedYear) {
    const normQuery = normalizeTitleKey(queryTitle);
    const normBest = normalizeTitleKey(best.title);
    const titleSimilar =
      normQuery &&
      normBest &&
      (normQuery === normBest ||
        normBest.includes(normQuery) ||
        normQuery.includes(normBest));
    const yearClose =
      Number.isFinite(queryYear) &&
      Math.abs(Number(best.year) - Number(queryYear)) <= 1;

    if (
      (yearClose && titleSimilar) ||
      (normQuery === normBest && Boolean(resolvedDirector))
    ) {
      confidence = "high";
    }
  }

  const duplicate = findDuplicatePuzzle(
    listPuzzles(),
    resolvedTitle,
    resolvedYear,
    resolvedAliases
  );

  return {
    resolved: {
      title: resolvedTitle,
      year: resolvedYear,
      director: resolvedDirector,
      genres: resolvedGenres,
      aliases: resolvedAliases,
      runtimeMinutes: resolvedRuntime,
      ...(best?.imdbId ? { imdbId: best.imdbId } : {}),
    },
    durationSeconds: probe.durationSeconds,
    confidence,
    matches,
    duplicate,
    lookupError,
  };
}

function getLocalDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getLocalTimeStr(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function pushAutoLog(logs, entry) {
  logs.unshift({
    at: new Date().toISOString(),
    ...entry,
  });
  if (logs.length > 50) logs.length = 50;
}

async function runScheduledAutoImport(trigger = "manual") {
  if (autoImportState.running) return;

  autoImportState.running = true;
  autoImportState.stopRequested = false;
  autoImportState.trigger = trigger;
  autoImportState.phase = "scanning";
  autoImportState.currentFile = "";
  autoImportState.processed = 0;
  autoImportState.total = 0;

  const cfg = { ...scheduleConfig };
  const logs = [...(cfg.recentLogs || [])];
  const counts = {
    imported: 0,
    deleted: 0,
    duplicates: 0,
    leftAlone: 0,
    junkLeftAlone: 0,
  };

  try {
    const scanResult = scanVideoFolder(cfg.folderPath, {
      recursive: cfg.recursive !== false,
      skipJunk: cfg.skipJunk !== false,
    });
    counts.junkLeftAlone = scanResult.skippedJunkCount || 0;
    autoImportState.total = scanResult.files.length;

    if (counts.junkLeftAlone > 0) {
      pushAutoLog(logs, {
        file: "(watch folder)",
        outcome: "left_alone",
        detail: `${counts.junkLeftAlone} sample/trailer/TV file(s) skipped & left alone`,
      });
    }

    for (let i = 0; i < scanResult.files.length; i++) {
      if (autoImportState.stopRequested) break;

      const f = scanResult.files[i];
      autoImportState.currentFile = f.relPath;
      autoImportState.processed = i;
      autoImportState.phase = "checking";

      const stable = await isFileStable(f.filePath);
      if (!stable) {
        counts.leftAlone++;
        pushAutoLog(logs, {
          file: f.relPath,
          outcome: "left_alone",
          detail: "Left alone (empty or still copying)",
        });
        continue;
      }

      if (f.initialDuplicate) {
        counts.duplicates++;
        if (cfg.deleteDuplicates) {
          try {
            safeDeleteInsideWatchFolder(f.filePath, scanResult.folderPath);
            counts.deleted++;
            pushAutoLog(logs, {
              file: f.relPath,
              outcome: "duplicate_deleted",
              detail: `Duplicate (#${f.initialDuplicate.puzzleNumber} ${f.initialDuplicate.title}) — deleted`,
            });
          } catch (err) {
            counts.leftAlone++;
            pushAutoLog(logs, {
              file: f.relPath,
              outcome: "left_alone",
              detail: `Duplicate delete failed: ${err?.message || "error"}`,
            });
          }
        } else {
          counts.leftAlone++;
          pushAutoLog(logs, {
            file: f.relPath,
            outcome: "left_alone",
            detail: `Duplicate (#${f.initialDuplicate.puzzleNumber}) — left alone`,
          });
        }
        continue;
      }

      autoImportState.phase = "resolving";
      const resolvedData = await resolveVideoForBatch({
        filePath: f.filePath,
        parsedTitle: f.parsed?.title,
        parsedYear: f.parsed?.year,
      });

      const dup = resolvedData.duplicate;
      if (dup) {
        counts.duplicates++;
        if (cfg.deleteDuplicates) {
          try {
            safeDeleteInsideWatchFolder(f.filePath, scanResult.folderPath);
            counts.deleted++;
            pushAutoLog(logs, {
              file: f.relPath,
              outcome: "duplicate_deleted",
              detail: `Duplicate (#${dup.puzzleNumber} ${dup.title}) — deleted`,
            });
          } catch (err) {
            counts.leftAlone++;
            pushAutoLog(logs, {
              file: f.relPath,
              outcome: "left_alone",
              detail: `Duplicate delete failed: ${err?.message || "error"}`,
            });
          }
        } else {
          counts.leftAlone++;
          pushAutoLog(logs, {
            file: f.relPath,
            outcome: "left_alone",
            detail: `Duplicate (#${dup.puzzleNumber}) — left alone`,
          });
        }
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }

      const r = resolvedData.resolved;
      if (cfg.skipShort && r.runtimeMinutes && r.runtimeMinutes < 10) {
        counts.leftAlone++;
        pushAutoLog(logs, {
          file: f.relPath,
          outcome: "left_alone",
          detail: `Left alone (short clip: ${r.runtimeMinutes}m)`,
        });
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }

      if (resolvedData.confidence !== "high" || !r.title || !r.year) {
        counts.leftAlone++;
        pushAutoLog(logs, {
          file: f.relPath,
          outcome: "left_alone",
          detail: resolvedData.lookupError
            ? `Left alone (lookup error: ${resolvedData.lookupError})`
            : "Left alone (uncertain match — needs review)",
        });
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }

      autoImportState.phase = "encoding";
      try {
        const puzzle = await generatePuzzle({
          input: f.filePath,
          title: r.title,
          year: Number(r.year),
          director: r.director || "Unknown",
          genres: r.genres?.length ? r.genres : ["Classic"],
          aliases: r.aliases || [],
          sourceNote: cfg.sourceNote || "Personal Collection",
          ...(r.imdbId ? { imdbId: r.imdbId } : {}),
          ...(r.runtimeMinutes ? { runtimeMinutes: Number(r.runtimeMinutes) } : {}),
          startPct: Number.isFinite(Number(cfg.startPct)) ? Number(cfg.startPct) : 0.04,
          endPct: Number.isFinite(Number(cfg.endPct)) ? Number(cfg.endPct) : 0.94,
          quality: Number.isFinite(Number(cfg.quality)) ? Number(cfg.quality) : 72,
          force: false,
        });

        const spriteSize = getSpriteSizeBytes(puzzle.id);
        const saved = listPuzzles().some((p) => p.id === puzzle.id);
        if (!saved || spriteSize < 15000) {
          throw new Error("Generated sprite verification failed");
        }

        counts.imported++;
        if (cfg.deleteAfterImport) {
          safeDeleteInsideWatchFolder(f.filePath, scanResult.folderPath);
          counts.deleted++;
          pushAutoLog(logs, {
            file: f.relPath,
            outcome: "imported_deleted",
            detail: `Imported #${puzzle.puzzleNumber} ${puzzle.title} (${puzzle.year}) & deleted source`,
          });
        } else {
          pushAutoLog(logs, {
            file: f.relPath,
            outcome: "imported",
            detail: `Imported #${puzzle.puzzleNumber} ${puzzle.title} (${puzzle.year}) — source kept`,
          });
        }
      } catch (err) {
        counts.leftAlone++;
        pushAutoLog(logs, {
          file: f.relPath,
          outcome: "left_alone",
          detail: `Left alone (import failed: ${err?.message || "error"})`,
        });
      }

      autoImportState.processed = i + 1;
      if (i < scanResult.files.length - 1 && !autoImportState.stopRequested) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    autoImportState.processed = autoImportState.total;
    saveScheduleConfig({
      ...scheduleConfig,
      lastRunAt: new Date().toISOString(),
      ...(trigger === "daily" ? { lastDailyDate: getLocalDateStr() } : {}),
      lastSummary: `${autoImportState.stopRequested ? "Stopped: " : ""}Imported ${counts.imported}, duplicates ${counts.duplicates}, deleted ${counts.deleted}, left alone ${counts.leftAlone + counts.junkLeftAlone}`,
      recentLogs: logs,
    });
  } catch (err) {
    pushAutoLog(logs, {
      file: "(watch folder)",
      outcome: "error",
      detail: err?.message || "Scheduled scan failed",
    });
    saveScheduleConfig({
      ...scheduleConfig,
      lastRunAt: new Date().toISOString(),
      lastSummary: `Error: ${err?.message || "Scheduled scan failed"}`,
      recentLogs: logs,
    });
  } finally {
    autoImportState.running = false;
    autoImportState.stopRequested = false;
    autoImportState.phase = "idle";
    autoImportState.currentFile = "";
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    const pathname = url.pathname;

    // 1. Serve Importer HTML UI
    if (req.method === "GET" && pathname === "/") {
      const html = fs.readFileSync(UI_HTML_PATH, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(html);
      return;
    }

    // 2. Serve sprite.webp files locally for instant preview
    if (req.method === "GET" && pathname.startsWith("/puzzles/")) {
      const rel = pathname.replace(/^\/puzzles\//, "");
      const resolved = path.resolve(PUBLIC_PUZZLES_DIR, rel);
      if (
        !resolved.startsWith(PUBLIC_PUZZLES_DIR + path.sep) ||
        !fs.existsSync(resolved) ||
        fs.statSync(resolved).isDirectory()
      ) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      const mime =
        ext === ".webp"
          ? "image/webp"
          : ext === ".jpg" || ext === ".jpeg"
            ? "image/jpeg"
            : "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": mime,
        "Cache-Control": "no-store",
      });
      fs.createReadStream(resolved).pipe(res);
      return;
    }

    // 3. List current puzzles + storage stats
    if (req.method === "GET" && pathname === "/api/puzzles") {
      const raw = listPuzzles();
      let totalBytes = 0;
      const puzzles = raw.map((p) => {
        const sizeBytes = getSpriteSizeBytes(p.id);
        totalBytes += sizeBytes;
        return { ...p, sizeBytes };
      });
      const avgBytes = puzzles.length > 0 ? totalBytes / puzzles.length : 0;
      sendJson(res, 200, {
        puzzles,
        totalBytes,
        projected365Bytes: Math.round(avgBytes * 365),
      });
      return;
    }

    // 4. Metadata lookup (filename parsing + Wikipedia/Wikidata auto-fill)
    if (req.method === "GET" && pathname === "/api/lookup") {
      const filename = url.searchParams.get("filename") || "";
      const explicitTitle = url.searchParams.get("title") || "";
      const explicitYear = url.searchParams.get("year") || "";

      const parsed = filename
        ? parseMovieFilename(filename)
        : {
            title: explicitTitle.trim(),
            year: explicitYear ? Number(explicitYear) : null,
          };

      const lookupTitle = explicitTitle.trim() || parsed.title;
      const lookupYear = explicitYear ? Number(explicitYear) : parsed.year;

      let matches = [];
      let lookupError = null;
      if (lookupTitle) {
        try {
          matches = await lookupMovieMetadata({
            title: lookupTitle,
            year: lookupYear,
          });
        } catch (err) {
          lookupError = err.message;
        }
      }

      sendJson(res, 200, { parsed, matches, lookupError });
      return;
    }

    // 5. Stream-upload a dropped video file to $TMPDIR (zero RAM buffering)
    if (req.method === "PUT" && pathname === "/api/upload") {
      const filename = url.searchParams.get("filename") || "movie.mp4";
      const ext = path.extname(filename).toLowerCase() || ".mp4";
      const uploadId = crypto.randomUUID();
      const destPath = path.join(UPLOAD_DIR, `${uploadId}${ext}`);

      await pipeline(req, fs.createWriteStream(destPath));
      const sizeBytes = fs.statSync(destPath).size;
      if (sizeBytes === 0) {
        fs.rmSync(destPath, { force: true });
        sendJson(res, 400, { error: "Uploaded file is empty" });
        return;
      }

      uploadedFiles.set(uploadId, { path: destPath, filename });

      let probe = { durationSeconds: null, runtimeMinutes: null, embeddedTags: {} };
      try {
        probe = await probeVideoMetadata(destPath);
      } catch {
        // Non-fatal if container probe fails; generatePuzzle will catch invalid videos
      }

      sendJson(res, 200, {
        uploadId,
        filename,
        sizeBytes,
        ...probe,
      });
      return;
    }

    // 6. Probe a local file path or remote video URL
    if (req.method === "POST" && pathname === "/api/probe") {
      const body = await readJsonBody(req);
      const input = String(body.input || "").trim();
      if (!input) {
        sendJson(res, 400, { error: "Input path or URL is required" });
        return;
      }
      const parsed = parseMovieFilename(input);
      const probe = await probeVideoMetadata(input);
      sendJson(res, 200, { parsed, ...probe });
      return;
    }

    // 6b. Batch scan a local folder for movie files
    if (req.method === "POST" && pathname === "/api/batch/scan") {
      const body = await readJsonBody(req);
      try {
        const result = scanVideoFolder(body.folderPath, {
          recursive: body.recursive !== false,
          skipJunk: body.skipJunk !== false,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 400, { error: err?.message || "Could not scan folder" });
      }
      return;
    }

    // 6c. Probe & auto-fill metadata for one scanned file
    if (req.method === "POST" && pathname === "/api/batch/resolve") {
      const body = await readJsonBody(req);
      const filePath = String(body.filePath || "").trim();
      if (!filePath || !fs.existsSync(filePath)) {
        sendJson(res, 400, { error: "Video file not found on disk" });
        return;
      }

      const resolvedData = await resolveVideoForBatch({
        filePath,
        parsedTitle: body.parsedTitle,
        parsedYear: body.parsedYear,
      });
      sendJson(res, 200, resolvedData);
      return;
    }

function computeNextRunAt(cfg) {
  if (!cfg?.enabled || !cfg?.folderPath) return null;
  const now = new Date();
  if (cfg.scheduleMode === "interval") {
    const intervalMs = Math.max(1, Number(cfg.intervalMinutes) || 60) * 60_000;
    const lastTs = cfg.lastRunAt ? Date.parse(cfg.lastRunAt) : 0;
    if (!lastTs) return now.toISOString();
    const target = Math.max(now.getTime(), lastTs + intervalMs);
    return new Date(target).toISOString();
  }

  const [hh, mm] = String(cfg.dailyTime || "03:00")
    .split(":")
    .map((n) => Number(n));
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    Number.isFinite(hh) ? hh : 3,
    Number.isFinite(mm) ? mm : 0,
    0,
    0
  );
  const today = getLocalDateStr(now);
  if (cfg.lastDailyDate === today || target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target.toISOString();
}

    // 6d. Auto-Schedule configuration & status
    if (req.method === "GET" && pathname === "/api/schedule") {
      sendJson(res, 200, {
        config: scheduleConfig,
        status: autoImportState,
        nextRunAt: computeNextRunAt(scheduleConfig),
      });
      return;
    }

    if (req.method === "PUT" && pathname === "/api/schedule") {
      const body = await readJsonBody(req);
      const rawFolder =
        body.folderPath !== undefined
          ? String(body.folderPath).trim()
          : scheduleConfig.folderPath;

      if (body.enabled && !rawFolder) {
        sendJson(res, 400, {
          error: "Enter a watch folder path before enabling the schedule.",
        });
        return;
      }

      if (rawFolder) {
        const expanded = expandFolderPath(rawFolder);
        const resolved = path.resolve(expanded);
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
          sendJson(res, 400, {
            error: `Watch folder does not exist or is not a folder: ${resolved}`,
          });
          return;
        }
      }

      const intervalMin = Math.max(
        1,
        Math.min(1440, Number(body.intervalMinutes ?? scheduleConfig.intervalMinutes) || 60)
      );
      const dailyTime = /^\d{2}:\d{2}$/.test(String(body.dailyTime || ""))
        ? String(body.dailyTime)
        : scheduleConfig.dailyTime;
      const nextMode = body.scheduleMode === "interval" ? "interval" : "daily";
      const nextEnabled =
        body.enabled !== undefined ? Boolean(body.enabled) : scheduleConfig.enabled;
      const shouldResetDailyGate =
        dailyTime !== scheduleConfig.dailyTime ||
        (nextMode === "daily" && scheduleConfig.scheduleMode !== "daily") ||
        (nextEnabled && !scheduleConfig.enabled);

      const updated = saveScheduleConfig({
        ...scheduleConfig,
        enabled: nextEnabled,
        folderPath: rawFolder,
        scheduleMode: nextMode,
        dailyTime,
        intervalMinutes: intervalMin,
        ...(shouldResetDailyGate ? { lastDailyDate: null } : {}),
        recursive:
          body.recursive !== undefined
            ? Boolean(body.recursive)
            : scheduleConfig.recursive,
        skipJunk:
          body.skipJunk !== undefined
            ? Boolean(body.skipJunk)
            : scheduleConfig.skipJunk,
        skipShort:
          body.skipShort !== undefined
            ? Boolean(body.skipShort)
            : scheduleConfig.skipShort,
        deleteAfterImport:
          body.deleteAfterImport !== undefined
            ? Boolean(body.deleteAfterImport)
            : scheduleConfig.deleteAfterImport,
        deleteDuplicates:
          body.deleteDuplicates !== undefined
            ? Boolean(body.deleteDuplicates)
            : scheduleConfig.deleteDuplicates,
        sourceNote:
          body.sourceNote !== undefined
            ? String(body.sourceNote).trim() || "Personal Collection"
            : scheduleConfig.sourceNote,
        startPct:
          body.startPct !== undefined
            ? Number(body.startPct)
            : scheduleConfig.startPct,
        endPct:
          body.endPct !== undefined ? Number(body.endPct) : scheduleConfig.endPct,
        quality:
          body.quality !== undefined ? Number(body.quality) : scheduleConfig.quality,
      });

      sendJson(res, 200, {
        config: updated,
        status: autoImportState,
        nextRunAt: computeNextRunAt(updated),
      });
      return;
    }

    if (req.method === "POST" && pathname === "/api/schedule/run") {
      if (autoImportState.running) {
        sendJson(res, 409, { error: "Auto-import is already running." });
        return;
      }
      if (!scheduleConfig.folderPath) {
        sendJson(res, 400, {
          error: "Set and save a watch folder path first.",
        });
        return;
      }
      void runScheduledAutoImport("manual");
      sendJson(res, 202, { ok: true, status: autoImportState });
      return;
    }

    if (req.method === "POST" && pathname === "/api/schedule/stop") {
      autoImportState.stopRequested = true;
      sendJson(res, 200, { ok: true, status: autoImportState });
      return;
    }

    if (req.method === "POST" && pathname === "/api/schedule/clear-logs") {
      const updated = saveScheduleConfig({
        ...scheduleConfig,
        recentLogs: [],
        lastSummary: null,
      });
      sendJson(res, 200, {
        config: updated,
        status: autoImportState,
        nextRunAt: computeNextRunAt(updated),
      });
      return;
    }

    // 6e. One-click GitHub + Cloudflare Publish
    if (req.method === "GET" && pathname === "/api/publish/status") {
      const status = await getPublishStatus();
      sendJson(res, 200, status);
      return;
    }

    if (req.method === "POST" && pathname === "/api/publish") {
      if (isPublishing) {
        sendJson(res, 409, { error: "Already publishing to GitHub..." });
        return;
      }
      if (autoImportState.running) {
        sendJson(res, 409, {
          error: "Wait for active auto-import to finish before publishing.",
        });
        return;
      }

      isPublishing = true;
      try {
        const before = await getPublishStatus();
        if (before.pendingCount === 0 && before.aheadCount === 0) {
          sendJson(res, 200, {
            ok: true,
            alreadyUpToDate: true,
            status: await getPublishStatus(),
            message: "Live site is already up to date.",
          });
          return;
        }

        if (before.pendingCount > 0) {
          await runGit(["add", "--", "data/", "public/puzzles/", "public/data/"]);
          await runGit([
            "commit",
            "-m",
            `Update movie library (${before.totalPuzzles} films via Moviedle Studio)`,
          ]);
        }

        await runGit(["push"]);
        const commitHash = await runGit(["rev-parse", "--short", "HEAD"]);
        const after = await getPublishStatus();

        sendJson(res, 200, {
          ok: true,
          commitHash,
          totalPuzzles: after.totalPuzzles,
          status: after,
          message: `Pushed to GitHub (${commitHash})! Cloudflare is deploying your updated library now.`,
        });
      } catch (err) {
        sendJson(res, 500, {
          error: err?.message || "Failed to publish to GitHub",
        });
      } finally {
        isPublishing = false;
      }
      return;
    }

    // 7. Generate sprite.webp & add puzzle to Moviedle
    if (req.method === "POST" && pathname === "/api/import") {
      const body = await readJsonBody(req);
      const uploadId = body.uploadId ? String(body.uploadId) : null;
      const uploadInfo = uploadId ? uploadedFiles.get(uploadId) : null;

      const input = uploadInfo ? uploadInfo.path : String(body.input || "").trim();
      if (!input) {
        sendJson(res, 400, {
          error: "Provide a dropped video file (uploadId) or a local path/URL.",
        });
        return;
      }

      const title = String(body.title || "").trim();
      const year = Number(body.year);
      if (!title || !Number.isFinite(year)) {
        sendJson(res, 400, { error: "Movie title and valid year are required." });
        return;
      }

      const genres = Array.isArray(body.genres)
        ? body.genres
        : String(body.genres || "Classic")
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean);

      const aliases = Array.isArray(body.aliases)
        ? body.aliases
        : String(body.aliases || "")
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean);

      if (body.skipDuplicates && !body.force) {
        const dup = findDuplicatePuzzle(listPuzzles(), title, year, aliases);
        if (dup) {
          if (uploadId && uploadInfo) {
            uploadedFiles.delete(uploadId);
            fs.rmSync(uploadInfo.path, { force: true });
          }
          sendJson(res, 200, {
            skipped: true,
            reason: "duplicate",
            existing: dup,
          });
          return;
        }
      }

      try {
        const puzzle = await generatePuzzle({
          input,
          title,
          year,
          director: String(body.director || "Unknown").trim() || "Unknown",
          genres: genres.length > 0 ? genres : ["Classic"],
          aliases,
          sourceNote: String(body.sourceNote || "Personal Collection").trim(),
          ...(body.imdbId ? { imdbId: String(body.imdbId).trim() } : {}),
          ...(body.runtimeMinutes ? { runtimeMinutes: Number(body.runtimeMinutes) } : {}),
          startPct:
            body.startPct !== undefined ? Number(body.startPct) : 0.04,
          endPct: body.endPct !== undefined ? Number(body.endPct) : 0.94,
          quality: body.quality !== undefined ? Number(body.quality) : 72,
          ...(body.id ? { id: String(body.id) } : {}),
          force: Boolean(body.force),
        });

        sendJson(res, 200, {
          puzzle,
          sizeBytes: getSpriteSizeBytes(puzzle.id),
        });
      } finally {
        // Delete temporary uploaded copy immediately after encoding
        if (uploadId && uploadInfo) {
          uploadedFiles.delete(uploadId);
          fs.rmSync(uploadInfo.path, { force: true });
        }
      }
      return;
    }

    // 8. Delete puzzle by ID
    if (req.method === "DELETE" && pathname.startsWith("/api/puzzles/")) {
      const id = decodeURIComponent(pathname.replace("/api/puzzles/", "")).trim();
      if (!id || id.includes("/") || id.includes("..")) {
        sendJson(res, 400, { error: "Invalid puzzle ID" });
        return;
      }
      const deleted = deletePuzzle(id);
      if (!deleted) {
        sendJson(res, 404, { error: "Puzzle not found" });
        return;
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    console.error("[importer-server]", err);
    sendJson(res, 500, { error: err?.message || "Internal server error" });
  }
});

const schedulerTimer = setInterval(() => {
  if (!scheduleConfig.enabled || !scheduleConfig.folderPath || autoImportState.running) {
    return;
  }
  const now = new Date();
  if (scheduleConfig.scheduleMode === "interval") {
    const intervalMs = Math.max(1, Number(scheduleConfig.intervalMinutes) || 60) * 60_000;
    const lastTs = scheduleConfig.lastRunAt ? Date.parse(scheduleConfig.lastRunAt) : 0;
    if (!lastTs || now.getTime() - lastTs >= intervalMs) {
      console.log(`[auto-schedule] Triggering interval watch-folder run (${scheduleConfig.intervalMinutes}m)...`);
      void runScheduledAutoImport("interval");
    }
    return;
  }

  const today = getLocalDateStr(now);
  const currentHHMM = getLocalTimeStr(now);
  if (
    scheduleConfig.lastDailyDate !== today &&
    currentHHMM >= (scheduleConfig.dailyTime || "03:00")
  ) {
    console.log(`[auto-schedule] Triggering daily watch-folder run (${scheduleConfig.dailyTime})...`);
    void runScheduledAutoImport("daily");
  }
}, 10_000);

process.on("SIGINT", () => {
  clearInterval(schedulerTimer);
  cleanupUploads();
  process.exit(0);
});
process.on("SIGTERM", () => {
  clearInterval(schedulerTimer);
  cleanupUploads();
  process.exit(0);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\nMoviedle Studio (Local Importer) running at http://127.0.0.1:${PORT}`);
  console.log(`Live game URL: http://localhost:3000\n`);
});

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const USER_AGENT = "MoviedleImporter/1.0 (https://github.com/local/moviedle)";

function resolveFfmpegBinary() {
  const ffmpegPath = process.env.FFMPEG_PATH || require("ffmpeg-static");
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
    throw new Error(`ffmpeg binary not found at: ${ffmpegPath}`);
  }
  return ffmpegPath;
}

/**
 * Parses a messy movie filename (e.g. "Inception.2010.1080p.BluRay.x264.mkv")
 * into a clean `{ title, year }`.
 */
export function parseMovieFilename(filename) {
  const base = path.basename(String(filename || ""));
  let stem = base.replace(/\.(mp4|mkv|mov|avi|webm|m4v|ts|flv)$/i, "");

  // 1. Prefer an explicit bracketed release year like "(2012)" or "[2026]"
  // so numbers inside titles (e.g. "Blade Runner 2049 (2017)") aren't split.
  let year = null;
  const bracketYearMatches = [
    ...stem.matchAll(/[\(\[]\s*(189\d|19\d\d|20[0-3]\d)\s*[\)\]]/g),
  ];
  if (bracketYearMatches.length > 0) {
    for (const m of bracketYearMatches) {
      const candidate = Number(m[1]);
      if (candidate >= 1895 && candidate <= 2035) {
        year = candidate;
      }
    }
    const lastMatch = bracketYearMatches[bracketYearMatches.length - 1];
    if (lastMatch.index !== undefined && lastMatch.index > 1) {
      stem = stem.slice(0, lastMatch.index);
    }
  } else {
    // Fallback for release filenames without brackets (e.g. "Inception.2010.1080p.mkv")
    const yearMatches = [
      ...stem.matchAll(
        /(?:^|[\s._(\[-])(189\d|19\d\d|20[0-2]\d|2030)(?=$|[\s._)\]-])/g
      ),
    ];
    if (yearMatches.length > 0) {
      for (const m of yearMatches) {
        const candidate = Number(m[1]);
        if (candidate >= 1895 && candidate <= 2030) {
          year = candidate;
        }
      }
      const lastMatch = yearMatches[yearMatches.length - 1];
      if (lastMatch.index !== undefined && lastMatch.index > 1) {
        stem = stem.slice(0, lastMatch.index);
      }
    }
  }

  // 2. Strip leading prefix before "-" (e.g. "EN - Silver Linings Playbook", "EN-TOP - 179. Million Dollar Baby")
  const spacedPrefixMatch = stem.match(/^.+?\s+[-–—]\s+(.+)$/);
  if (spacedPrefixMatch) {
    stem = spacedPrefixMatch[1];
  } else {
    const compactPrefixMatch = stem.match(/^(?:[A-Z]{2,6}|\d{1,4})-(?=\S)(.+)$/);
    if (compactPrefixMatch) {
      stem = compactPrefixMatch[1];
    }
  }

  // Strip optional leading chart/rank index like "179. " or "237) "
  stem = stem.replace(/^\d{1,4}[.)]\s+/, "");

  // 3. Strip common release / quality / codec tokens
  stem = stem
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[._]+/g, " ")
    .replace(
      /\b(2160p|1080p|720p|480p|4k|uhd|hdr|hdr10|dv|bluray|blu-ray|bdrip|brrip|web-dl|webdl|webrip|web|hdtv|dvdrip|remastered|extended|unrated|theatrical|directors?\s*cut|special\s*edition|criterion|x264|x265|h264|h265|hevc|av1|aac|ac3|dts|dd5\.?1|512kb|ia|yify|rarbg|yts)\b.*$/i,
      ""
    )
    .replace(/\s+-\s*[A-Za-z0-9]{2,15}$/, "")
    .replace(/\s+/g, " ")
    .trim();

  const title = stem.replace(/[-]+$/g, "").trim();
  return { title, year };
}

function normalizeGenreLabel(raw) {
  const lower = raw.trim().toLowerCase();
  if (!lower) return "";
  if (lower.includes("science fiction") || lower === "sci-fi") return "Sci-Fi";
  if (lower.includes("animated") || lower === "animation") return "Animation";
  if (lower === "film noir" || lower === "neo-noir") return "Noir";
  if (lower.includes("silent")) return "Silent";
  if (lower.includes("documentary")) return "Documentary";
  if (lower.includes("musical")) return "Musical";
  if (lower.includes("western")) return "Western";
  if (lower.includes("horror")) return "Horror";
  if (lower.includes("thriller") || lower.includes("suspense")) return "Thriller";
  if (lower.includes("mystery")) return "Mystery";
  if (lower.includes("comedy")) return "Comedy";
  if (lower.includes("romance") || lower.includes("romantic")) return "Romance";
  if (lower.includes("fantasy")) return "Fantasy";
  if (lower.includes("adventure")) return "Adventure";
  if (lower.includes("action")) return "Action";
  if (lower.includes("drama")) return "Drama";
  if (lower.includes("crime") || lower.includes("heist") || lower.includes("gangster")) return "Crime";
  if (lower.includes("war")) return "War";
  if (lower.includes("biographical") || lower === "biography") return "Biography";
  if (lower.includes("historical") || lower === "history") return "History";
  if (lower.includes("family")) return "Family";

  const stripped = lower.replace(/\s+films?$/i, "").trim();
  if (!stripped || stripped.length > 22) return "";
  return stripped.replace(/\b\w/g, (c) => c.toUpperCase());
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  }
  return res.json();
}

/**
 * Queries Wikipedia + Wikidata (zero API keys required) to auto-populate
 * title, year, director, genres, runtimeMinutes, and aliases.
 */
export async function lookupMovieMetadata({ title, year }) {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) return [];

  const searchTerms = year ? `${cleanTitle} ${year} film` : `${cleanTitle} film`;
  const wpParams = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: searchTerms,
    gsrlimit: "6",
    prop: "pageprops",
    ppprop: "wikibase_item",
    format: "json",
  });

  const wpData = await fetchJson(
    `https://en.wikipedia.org/w/api.php?${wpParams.toString()}`
  );
  const pages = Object.values(wpData?.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99)
  );

  const qids = [];
  const wpTitleByQid = new Map();
  for (const page of pages) {
    const qid = page?.pageprops?.wikibase_item;
    if (!qid || wpTitleByQid.has(qid)) continue;
    qids.push(qid);
    const strippedWpTitle = String(page.title || "")
      .replace(/\s*\(\d{4}\s+film\)\s*$/i, "")
      .replace(/\s*\(film\)\s*$/i, "")
      .trim();
    wpTitleByQid.set(qid, strippedWpTitle);
  }

  if (qids.length === 0) return [];

  const wdParams = new URLSearchParams({
    action: "wbgetentities",
    ids: qids.slice(0, 6).join("|"),
    props: "labels|aliases|descriptions|claims",
    languages: "en|mul",
    format: "json",
  });
  const wdData = await fetchJson(
    `https://www.wikidata.org/w/api.php?${wdParams.toString()}`
  );
  const entities = wdData?.entities ?? {};

  const allDirectorIds = new Set();
  const allGenreIds = new Set();
  const rawCandidates = [];

  for (const qid of qids.slice(0, 6)) {
    const ent = entities[qid];
    if (!ent) continue;
    const claims = ent.claims ?? {};

    const dirIds = (claims.P57 ?? [])
      .map((c) => c?.mainsnak?.datavalue?.value?.id)
      .filter(Boolean);
    const genIds = (claims.P136 ?? [])
      .map((c) => c?.mainsnak?.datavalue?.value?.id)
      .filter(Boolean)
      .slice(0, 6);

    const years = (claims.P577 ?? [])
      .map((c) => c?.mainsnak?.datavalue?.value?.time)
      .filter((t) => typeof t === "string" && t.length >= 5)
      .map((t) => Number(t.slice(1, 5)))
      .filter((y) => Number.isFinite(y) && y >= 1888 && y <= 2035)
      .sort((a, b) => a - b);

    const runtimes = (claims.P2047 ?? [])
      .map((c) => Number(c?.mainsnak?.datavalue?.value?.amount))
      .filter((n) => Number.isFinite(n) && n > 0);

    const rawImdb = claims.P345?.[0]?.mainsnak?.datavalue?.value;
    const imdbId =
      typeof rawImdb === "string" && /^tt\d+$/.test(rawImdb) ? rawImdb : null;

    // Filter out non-film entities that have neither director nor release year
    if (dirIds.length === 0 && years.length === 0) continue;

    for (const id of dirIds) allDirectorIds.add(id);
    for (const id of genIds) allGenreIds.add(id);

    const enLabel =
      ent.labels?.en?.value ||
      ent.labels?.mul?.value ||
      wpTitleByQid.get(qid) ||
      "";
    const enAliases = (ent.aliases?.en ?? [])
      .map((a) => a?.value)
      .filter((a) => typeof a === "string" && a.toLowerCase() !== enLabel.toLowerCase())
      .slice(0, 3);

    rawCandidates.push({
      qid,
      title: enLabel,
      description: ent.descriptions?.en?.value ?? "",
      year: years[0] ?? null,
      dirIds,
      genIds,
      runtimeMinutes: runtimes[0] ? Math.round(runtimes[0]) : null,
      imdbId,
      aliases: enAliases,
    });
  }

  // Always include ALL director IDs first, then fill up to 50 total IDs with genre IDs
  const refIds = [...allDirectorIds];
  for (const gid of allGenreIds) {
    if (refIds.length >= 50) break;
    if (!allDirectorIds.has(gid)) refIds.push(gid);
  }

  const labelMap = new Map();
  if (refIds.length > 0) {
    const refParams = new URLSearchParams({
      action: "wbgetentities",
      ids: refIds.join("|"),
      props: "labels",
      languages: "en|mul",
      format: "json",
    });
    const refData = await fetchJson(
      `https://www.wikidata.org/w/api.php?${refParams.toString()}`
    );
    for (const [id, val] of Object.entries(refData?.entities ?? {})) {
      const lbl = val?.labels?.en?.value || val?.labels?.mul?.value || "";
      if (lbl) labelMap.set(id, lbl);
    }
  }

  const normalizedQuery = cleanTitle.toLowerCase();
  const targetYear = year ? Number(year) : null;

  const formatted = rawCandidates.map((c) => {
    const director = c.dirIds
      .map((id) => labelMap.get(id))
      .filter(Boolean)
      .join(", ");

    const genres = [];
    const seenGenres = new Set();
    for (const gid of c.genIds) {
      const rawGenre = labelMap.get(gid);
      if (!rawGenre) continue;
      const cleanGenre = normalizeGenreLabel(rawGenre);
      if (cleanGenre && !seenGenres.has(cleanGenre)) {
        seenGenres.add(cleanGenre);
        genres.push(cleanGenre);
      }
      if (genres.length >= 4) break;
    }

    let score = 0;
    const tLower = c.title.toLowerCase();
    if (tLower === normalizedQuery) score += 50;
    else if (tLower.includes(normalizedQuery)) score += 20;
    if (targetYear && c.year) {
      const diff = Math.abs(c.year - targetYear);
      if (diff === 0) score += 40;
      else if (diff <= 1) score += 20;
      else score -= Math.min(20, diff);
    }
    if (director) score += 10;

    return {
      title: c.title,
      year: c.year,
      director: director || "",
      genres,
      runtimeMinutes: c.runtimeMinutes,
      ...(c.imdbId ? { imdbId: c.imdbId } : {}),
      aliases: c.aliases,
      description: c.description,
      _score: score,
    };
  });

  formatted.sort((a, b) => b._score - a._score);
  return formatted.slice(0, 5).map(({ _score, ...rest }) => rest);
}

/**
 * Probes video duration and any embedded container tags (title/artist/date/genre)
 * using bundled `ffmpeg-static`.
 */
export async function probeVideoMetadata(input) {
  const ffmpegPath = resolveFfmpegBinary();
  const args = ["-hide_banner"];
  if (/^https?:\/\//i.test(input)) {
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
      reject(new Error("ffmpeg probe timed out after 30000ms"));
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

  const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const durationSeconds = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : null;
  const runtimeMinutes =
    durationSeconds && Number.isFinite(durationSeconds)
      ? Math.max(1, Math.round(durationSeconds / 60))
      : null;

  const embeddedTags = {};
  const metaSection = /Metadata:\s*\n([\s\S]*?)(?:\n\s*Duration:|\n\s*Stream\s+#)/i.exec(
    stderr
  );
  if (metaSection) {
    for (const line of metaSection[1].split("\n")) {
      const kv = /^\s*([a-zA-Z0-9_ -]+?)\s*:\s*(.+)$/.exec(line);
      if (!kv) continue;
      const k = kv[1].trim().toLowerCase();
      const v = kv[2].trim();
      if (!v) continue;
      if (k === "title" && !embeddedTags.title) embeddedTags.title = v;
      if ((k === "artist" || k === "director") && !embeddedTags.director) {
        embeddedTags.director = v;
      }
      if ((k === "date" || k === "year") && !embeddedTags.year) {
        const ym = /(189\d|19\d\d|20[0-3]\d)/.exec(v);
        if (ym) embeddedTags.year = Number(ym[1]);
      }
      if (k === "genre" && !embeddedTags.genre) embeddedTags.genre = v;
    }
  }

  return {
    durationSeconds,
    runtimeMinutes,
    embeddedTags,
  };
}

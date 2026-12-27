import fs from "node:fs";
import path from "node:path";
import { syncPublicData } from "./sync-public-data.mjs";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "..");
const CATALOG_PATH = path.join(PROJECT_ROOT, "data", "catalog.json");
const PUZZLES_PATH = path.join(PROJECT_ROOT, "data", "puzzles.json");
const TARGET_COUNT = 5000;
const USER_AGENT =
  "MoviedleCatalogBuilder/1.0 (https://github.com/mstevenscam/movielde-)";
const SPARQL_URL = "https://query.wikidata.org/sparql";
const WIKIDATA_API_URL = "https://www.wikidata.org/w/api.php";

function cleanTitle(raw) {
  return String(raw || "")
    .replace(/\s*\(\d{4}\s+film\)\s*$/i, "")
    .replace(/\s*\(film\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function makeKey(title, year) {
  return `${cleanTitle(title).toLowerCase()}::${Number(year)}`;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJsonWithRetry(url, headers = {}, attempt = 1) {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        ...headers,
      },
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return await res.json();
  } catch (err) {
    if (attempt < 3) {
      const waitMs = attempt * 1800;
      console.warn(`[expand-catalog] Retry ${attempt} after ${waitMs}ms: ${err.message}`);
      await sleep(waitMs);
      return fetchJsonWithRetry(url, headers, attempt + 1);
    }
    throw err;
  }
}

async function fetchTopFilmQids() {
  const query = `
SELECT DISTINCT ?item ?sitelinks WHERE {
  ?item wdt:P31 wd:Q11424;
        wdt:P345 ?imdb;
        wikibase:sitelinks ?sitelinks.
  FILTER(?sitelinks >= 18)
}
ORDER BY DESC(?sitelinks)
LIMIT 6500
`;
  const url = `${SPARQL_URL}?format=json&query=${encodeURIComponent(query)}`;
  const json = await fetchJsonWithRetry(url, {
    Accept: "application/sparql-results+json",
  });
  const bindings = json?.results?.bindings ?? [];
  const seen = new Set();
  const qids = [];
  for (const row of bindings) {
    const raw = row?.item?.value || "";
    const m = raw.match(/(Q\d+)$/);
    if (!m) continue;
    const qid = m[1];
    if (seen.has(qid)) continue;
    seen.add(qid);
    qids.push(qid);
  }
  return qids;
}

async function fetchEntityBatch(batch) {
  const params = new URLSearchParams({
    action: "wbgetentities",
    ids: batch.join("|"),
    props: "labels|claims",
    languages: "en|mul",
    format: "json",
  });
  const json = await fetchJsonWithRetry(`${WIKIDATA_API_URL}?${params.toString()}`);
  const entities = json?.entities ?? {};
  const results = [];

  for (const qid of batch) {
    const ent = entities[qid];
    if (!ent) continue;

    const rawTitle = ent.labels?.en?.value || ent.labels?.mul?.value || "";
    const title = cleanTitle(rawTitle);
    if (!title || /^Q\d+$/.test(title) || title.length > 120) continue;

    const years = (ent.claims?.P577 ?? [])
      .map((c) => c?.mainsnak?.datavalue?.value?.time)
      .filter((t) => typeof t === "string" && t.length >= 5)
      .map((t) => Number(t.slice(1, 5)))
      .filter((y) => Number.isFinite(y) && y >= 1895 && y <= 2027)
      .sort((a, b) => a - b);

    if (years.length === 0) continue;
    results.push({ title, year: years[0] });
  }

  return results;
}

async function main() {
  const existingCatalog = fs.existsSync(CATALOG_PATH)
    ? JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"))
    : [];
  const existingPuzzles = fs.existsSync(PUZZLES_PATH)
    ? JSON.parse(fs.readFileSync(PUZZLES_PATH, "utf8"))
    : [];

  const merged = [];
  const seenKeys = new Set();

  for (const item of [...existingCatalog, ...existingPuzzles]) {
    const title = cleanTitle(item?.title);
    const year = Number(item?.year);
    if (!title || !Number.isFinite(year) || year < 1888 || year > 2030) continue;
    const key = makeKey(title, year);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push({ title, year });
  }

  console.log(`[expand-catalog] Preserving ${merged.length} existing catalog/puzzle titles.`);
  console.log("[expand-catalog] Fetching top film QIDs from Wikidata SPARQL...");
  const qids = await fetchTopFilmQids();
  console.log(`[expand-catalog] Got ${qids.length} unique film QIDs (sorted by sitelinks DESC).`);

  const batchSize = 50;
  let fetchedBatches = 0;

  for (let i = 0; i < qids.length && merged.length < TARGET_COUNT; i += batchSize * 2) {
    const b1 = qids.slice(i, i + batchSize);
    const b2 = qids.slice(i + batchSize, i + batchSize * 2);
    const promises = [fetchEntityBatch(b1)];
    if (b2.length > 0) promises.push(fetchEntityBatch(b2));

    const batchResults = await Promise.all(promises);
    fetchedBatches += promises.length;

    for (const list of batchResults) {
      for (const film of list) {
        if (merged.length >= TARGET_COUNT) break;
        const key = makeKey(film.title, film.year);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        merged.push(film);
      }
    }

    if (fetchedBatches % 10 === 0 || merged.length >= TARGET_COUNT) {
      console.log(
        `[expand-catalog] Processed ${fetchedBatches} batches -> ${merged.length}/${TARGET_COUNT} unique titles`
      );
    }
    await sleep(150);
  }

  if (merged.length < TARGET_COUNT) {
    throw new Error(
      `Only collected ${merged.length} unique titles (target: ${TARGET_COUNT}).`
    );
  }

  merged.sort((a, b) => {
    const cmp = a.title.localeCompare(b.title);
    if (cmp !== 0) return cmp;
    return a.year - b.year;
  });

  fs.writeFileSync(CATALOG_PATH, JSON.stringify(merged, null, 2) + "\n", "utf8");
  console.log(`[expand-catalog] Wrote ${merged.length} titles to data/catalog.json.`);

  syncPublicData();
}

main().catch((err) => {
  console.error("[expand-catalog] Failed:", err);
  process.exit(1);
});

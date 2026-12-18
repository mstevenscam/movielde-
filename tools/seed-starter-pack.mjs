import fs from "node:fs";
import path from "node:path";
import { generatePuzzle, puzzleSpriteExists } from "./generate-puzzle.mjs";

const PUZZLES_JSON_PATH = path.resolve(import.meta.dirname, "..", "data", "puzzles.json");
const CHARADE_IA_ID =
  "charade-1963-cary-grant-audrey-hepburn-comedy-mystery-romance-thriller-full-movie";

async function fetchInternetArchiveThumbs(iaId) {
  const res = await fetch(`https://archive.org/metadata/${iaId}`, {
    headers: { "User-Agent": "MoviedleGenerator/1.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch IA metadata for ${iaId}: HTTP ${res.status}`);
  }
  const meta = await res.json();
  const thumbs = (meta.files || [])
    .map((f) => f.name)
    .filter((name) => name && name.includes(".thumbs/") && name.endsWith(".jpg"))
    .sort();

  const start = Math.floor(thumbs.length * 0.04);
  const end = Math.ceil(thumbs.length * 0.94);
  return thumbs
    .slice(start, end)
    .map((name) => `https://archive.org/download/${iaId}/${name}`);
}

const STARTER_FILMS = [
  {
    id: "p-001",
    title: "Night of the Living Dead",
    aliases: ["The Night of the Living Dead"],
    year: 1968,
    director: "George A. Romero",
    genres: ["Horror"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/Night.Of.The.Living.Dead_1080p/NightOfTheLivingDead.mp4",
  },
  {
    id: "p-002",
    title: "Charade",
    year: 1963,
    director: "Stanley Donen",
    genres: ["Mystery", "Thriller", "Romance"],
    sourceNote: "Public Domain — Internet Archive",
    runtimeMinutes: 113,
    getFrameUrls: () => fetchInternetArchiveThumbs(CHARADE_IA_ID),
  },
  {
    id: "p-003",
    title: "Nosferatu",
    aliases: ["Nosferatu: A Symphony of Horror"],
    year: 1922,
    director: "F.W. Murnau",
    genres: ["Horror", "Silent"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/Nosferatu_most_complete_version_93_mins./Nosferatu_1922_Symphony_of_Horror_512kb.mp4",
  },
  {
    id: "p-004",
    title: "House on Haunted Hill",
    year: 1959,
    director: "William Castle",
    genres: ["Horror", "Mystery"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/house_on_haunted_hill_ipod/house_on_haunted_hill_512kb.mp4",
  },
  {
    id: "p-005",
    title: "The General",
    year: 1926,
    director: "Buster Keaton",
    genres: ["Comedy", "Action", "Silent"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/TheGeneral/The_General_512kb.mp4",
  },
  {
    id: "p-006",
    title: "A Trip to the Moon",
    aliases: ["Le Voyage dans la Lune"],
    year: 1902,
    director: "Georges Méliès",
    genres: ["Sci-Fi", "Fantasy", "Silent"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/ATripToTheMoon20Fps/TripToTheMoon20Fps_512kb.mp4",
    startPct: 0.06,
    endPct: 0.95,
  },
  {
    id: "p-007",
    title: "His Girl Friday",
    year: 1940,
    director: "Howard Hawks",
    genres: ["Comedy", "Romance"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/his_girl_friday/his_girl_friday_512kb.mp4",
  },
  {
    id: "p-008",
    title: "Carnival of Souls",
    year: 1962,
    director: "Herk Harvey",
    genres: ["Horror", "Psychological"],
    sourceNote: "Public Domain — Internet Archive",
    input: "https://archive.org/download/CarnivalofSouls/CarnivalOfSouls_512kb.mp4",
  },
];

const existing = fs.existsSync(PUZZLES_JSON_PATH)
  ? JSON.parse(fs.readFileSync(PUZZLES_JSON_PATH, "utf8") || "[]")
  : [];

let succeeded = 0;
const failures = [];

for (const film of STARTER_FILMS) {
  const rec = existing.find((p) => p.id === film.id);
  if (rec?.spriteUrl && puzzleSpriteExists(film.id)) {
    console.log(`[skip] ${film.id} (${film.title}) sprite already seeded.`);
    succeeded++;
    continue;
  }

  try {
    const { getFrameUrls, ...rest } = film;
    const options = getFrameUrls
      ? { ...rest, frameUrls: await getFrameUrls() }
      : rest;
    await generatePuzzle(options);
    succeeded++;
  } catch (err) {
    console.error(`[error] Failed ${film.id} (${film.title}): ${err.message}`);
    failures.push({ id: film.id, title: film.title, error: err.message });
  }
}

console.log(`\nStarter pack summary: ${succeeded}/${STARTER_FILMS.length} WebP sprite sheets ready.`);
if (failures.length > 0) {
  console.warn("Failures:", failures);
  if (failures.length > 2) {
    process.exit(1);
  }
}

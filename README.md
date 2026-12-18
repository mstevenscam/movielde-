# MOVIEDLE

An ultra-lightweight, 100% static Next.js recreation of the classic 2022 **Moviedle** daily movie-guessing game: watch an entire feature film compressed into **1 second**, and get **6 attempts** to name it—with each miss or skip adding **+1 second** (2s → 3s → 4s → 5s → 6s).

Designed specifically for **Cloudflare Workers Static Assets** (Free plan):
- **0 Worker requests/day:** Static assets on Cloudflare Workers are free and unlimited, leaving 100% of your account's 100,000/day Worker quota untouched for your other apps.
- **~5.4× smaller movies:** Each film is packed into **1 single WebP sprite sheet** (`sprite.webp`, `90` frames @ `384×216`) and played smoothly on an HTML `<canvas>` (~210–568 KB per film).
- **Local-only FFmpeg tooling:** `ffmpeg-static` lives inside `tools/` so Cloudflare GitHub builds stay fast and clean.

## Local Development

1. **Install app dependencies:**
   ```bash
   npm install
   ```

2. **Start the dev server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Adding Movies (Drag-and-Drop Studio or CLI)

Install the local-only generator dependency once:
```bash
cd tools && npm install && cd ..
```

### Option A: Visual Drag-and-Drop Importer (Recommended)
Launch the local-only studio on `http://localhost:4000`:
```bash
npm run importer
```
Drop any `.mp4`, `.mkv`, `.mov`, or `.webm` file to auto-populate Title, Year, Director, Genres, and Runtime from Wikipedia/Wikidata, preview the generated `1s` / `6s` clip, and manage your library.

### Option B: CLI Generator
Compress any local movie file (or direct MP4 URL) into a `sprite.webp` puzzle from Terminal:
```bash
npm run generate-puzzle -- \
  --input "/path/to/your/movie.mp4" \
  --title "Your Movie Title" \
  --year 1999 \
  --director "Director Name" \
  --genres "Sci-Fi,Thriller"
```

This writes `public/puzzles/<id>/sprite.webp`, updates `data/puzzles.json` and `data/catalog.json`, and regenerates the spoiler-safe static bundles in `public/data/`.

### Optional CLI Flags
- `--aliases "Alt Title 1,Alt Title 2"` — Alternative accepted answers.
- `--source "Personal Collection"` — Attribution label shown on the reveal card.
- `--start-pct 0.04` / `--end-pct 0.94` — Trim opening title cards and end credits.
- `--quality 72` — WebP quality (`1–100`, default `72`).
- `--id p-009` — Explicit opaque puzzle ID (auto-increments `p-XXX` by default).
- `--force` — Regenerate `sprite.webp` if the ID already exists.

## Community Guesses ("What Everyone Else Picked") & Cloudflare D1

Static game assets (`/` and `/puzzles/*`) serve directly from Cloudflare Workers Static Assets with **0 Worker invocations**. Only `POST /api/community` (called **once** at the end of a round) and `GET /api/community/:puzzleId` hit [worker/index.ts](worker/index.ts) + Cloudflare D1.

### Test Full Worker + Local D1 Locally
```bash
npm run cf:dev
```
This builds `./out`, applies [migrations/0001_community.sql](migrations/0001_community.sql) to your local D1 SQLite database, and starts Wrangler on `http://localhost:8787`.

## Deploying to Cloudflare (GitHub Auto-Deploys)

1. **One-time D1 database setup:**
   ```bash
   npx wrangler d1 create moviedle-community
   ```
   Copy the returned `database_id` into [wrangler.jsonc](wrangler.jsonc), then apply the migration remotely:
   ```bash
   npx wrangler d1 migrations apply moviedle-community --remote
   ```
2. Push this repository to GitHub (make sure `tools/node_modules` stays ignored via `.gitignore`).
3. In the **Cloudflare Dashboard → Workers & Pages → Create → Workers → Connect to Git**, select your GitHub repo.
4. Use these build settings:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
5. Every time you add a new movie locally and `git push`, Cloudflare automatically rebuilds `./out` and deploys both the static assets and community Worker.

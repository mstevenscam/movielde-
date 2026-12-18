import fs from "node:fs";
import path from "node:path";
import { MoviedleGame } from "@/components/MoviedleGame";
import type { CatalogMovie, StaticPublicPuzzle } from "@/lib/types";

function readPublicJson<T>(filename: string): T {
  const filePath = path.join(process.cwd(), "public", "data", filename);
  if (!fs.existsSync(filePath)) {
    return [] as unknown as T;
  }
  const raw = fs.readFileSync(filePath, "utf8").trim();
  return raw ? (JSON.parse(raw) as T) : ([] as unknown as T);
}

export default function HomePage() {
  const initialPuzzles = readPublicJson<StaticPublicPuzzle[]>(
    "puzzles.public.json"
  );
  const catalog = readPublicJson<CatalogMovie[]>("catalog.json");

  return (
    <MoviedleGame initialPuzzles={initialPuzzles} catalog={catalog} />
  );
}

CREATE TABLE IF NOT EXISTS puzzle_totals (
  puzzle_id TEXT PRIMARY KEY,
  plays INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  win_1 INTEGER NOT NULL DEFAULT 0,
  win_2 INTEGER NOT NULL DEFAULT 0,
  win_3 INTEGER NOT NULL DEFAULT 0,
  win_4 INTEGER NOT NULL DEFAULT 0,
  win_5 INTEGER NOT NULL DEFAULT 0,
  win_6 INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stage_guesses (
  puzzle_id TEXT NOT NULL,
  stage INTEGER NOT NULL CHECK (stage >= 1 AND stage <= 6),
  guess_label TEXT NOT NULL,
  is_correct INTEGER NOT NULL DEFAULT 0,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (puzzle_id, stage, guess_label)
);

CREATE INDEX IF NOT EXISTS idx_stage_guesses_lookup
  ON stage_guesses (puzzle_id, stage, count DESC);

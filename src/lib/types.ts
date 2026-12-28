export interface PuzzleRecord {
  id: string;
  puzzleNumber: number;
  title: string;
  aliases?: string[];
  year: number;
  director: string;
  genres: string[];
  runtimeMinutes: number;
  sourceNote: string;
  imdbId?: string;
  spriteUrl: string;
  cols: number;
  rows: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
}

export interface StaticPublicPuzzle {
  id: string;
  puzzleNumber: number;
  spriteUrl: string;
  cols: number;
  rows: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
  answerHashes: string[];
  revealEncoded: string;
}

export interface CatalogMovie {
  title: string;
  year: number;
}

export interface RevealData {
  title: string;
  year: number;
  director: string;
  genres: string[];
  runtimeMinutes: number;
  sourceNote: string;
  imdbId?: string;
  spriteUrl: string;
  cols: number;
  rows: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
}

export interface GuessRequest {
  guess?: string;
  skip?: boolean;
  attempt: number;
}

export interface GuessResponse {
  correct: boolean;
  gameOver: boolean;
  clue?: string;
  reveal?: RevealData;
}

export interface DailyPuzzleInfo {
  date: string;
  dailyNumber: number;
  totalPuzzles: number;
  puzzle: StaticPublicPuzzle;
}

export interface AttemptRecord {
  attempt: number;
  type: "guess" | "skip";
  guess?: string;
  correct: boolean;
  clue?: string;
}

export type GameStatus = "playing" | "won" | "lost";

export interface PuzzleProgress {
  puzzleId: string;
  attempts: AttemptRecord[];
  status: GameStatus;
  reveal?: RevealData;
}

export interface PlayerStats {
  dailyPlayed: number;
  dailyWon: number;
  currentStreak: number;
  maxStreak: number;
  lastCompletedDailyDate: string | null;
  distribution: [number, number, number, number, number, number];
  archivePlayed: number;
  archiveWon: number;
  archiveCurrentStreak?: number;
  archiveMaxStreak?: number;
}

export interface PlayerPreferences {
  epilepsyAcknowledged: boolean;
  reducedFlash: boolean;
  soundEnabled: boolean;
  autoPlayNext?: boolean;
}

export interface StageGuessStat {
  label: string;
  count: number;
  pct: number;
  isCorrect: boolean;
}

export interface StageBreakdown {
  totalResponses: number;
  topPicks: StageGuessStat[];
}

export interface CommunityStatsResponse {
  source: "cloudflare" | "local";
  puzzleId: string;
  plays: number;
  wins: number;
  winRate: number;
  solveDistribution: [number, number, number, number, number, number];
  stages: Record<"1" | "2" | "3" | "4" | "5" | "6", StageBreakdown>;
}

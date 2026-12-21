/**
 * Milestones — the small celebrations between day one and qualification.
 *
 * The result page used to acknowledge exactly one thing: a perfect 100, with
 * confetti. Everything else a player achieved (their first game, a streak
 * worth naming, beating their own record) passed in silence. These are cheap
 * to say and they are the moments a player screenshots.
 *
 * Pure so the wording is testable. The caller decides whether this result is
 * the player's most recent game — milestones only make sense on the game that
 * just happened, not on an archive page from July.
 */
import { SCORE_WEIGHTS, SCORING_V2_START_DATE } from "./const";

export interface MilestoneInput {
  /** games on the player's record after this one */
  totalGames: number;
  currentStreak: number;
  longestStreak: number;
  currentWinStreak: number;
  /** this game's total score */
  score: number;
  /** games needed for the all-time board */
  qualificationGames: number;
  /** perfect games on the record after this one */
  perfectGames: number;
}

export interface Milestone {
  emoji: string;
  title: string;
  body: string;
}

const STREAK_MARKS = new Set([5, 10, 20, 30, 50, 100, 200]);
const WIN_MARKS = new Set([3, 5, 7, 10]);

export function computeMilestones(m: MilestoneInput): Milestone[] {
  const out: Milestone[] = [];

  if (m.totalGames === 1) {
    out.push({
      emoji: "🎬",
      title: "First game on the record",
      body: "Every game from here builds the history your ranking and MunyIQ are made of.",
    });
  }

  if (m.score === 100) {
    out.push({
      emoji: "💯",
      title: m.perfectGames === 1 ? "Your first perfect game" : `Perfect game number ${m.perfectGames}`,
      body: "Right call, right reason, the right confidence and a correct reading check. That is the whole loop done cleanly.",
    });
  }

  if (m.totalGames === m.qualificationGames) {
    out.push({
      emoji: "🏁",
      title: "You've qualified for the all-time board",
      body: `${m.qualificationGames} games is enough for an average that means something. You're ranked.`,
    });
  }

  if (STREAK_MARKS.has(m.currentStreak)) {
    out.push({
      emoji: "🔥",
      title: `${m.currentStreak}-day streak`,
      body:
        m.currentStreak >= 20
          ? "Showing up is the skill. This is what it looks like."
          : "One decision a day, every trading day. Keep the chain going.",
    });
  } else if (m.currentStreak >= 3 && m.currentStreak === m.longestStreak && m.totalGames > 1) {
    out.push({
      emoji: "📈",
      title: `New longest streak: ${m.currentStreak} days`,
      body: "Your best run yet. Tomorrow makes it one longer.",
    });
  }

  if (WIN_MARKS.has(m.currentWinStreak)) {
    out.push({
      emoji: "🎯",
      title: `${m.currentWinStreak} correct in a row`,
      body:
        m.currentWinStreak >= 7
          ? "On a coin flip that would be rare. Whatever you're reading, keep reading it."
          : "Three or more takes more than luck. Notice what you did.",
    });
  }

  // Two at most: a card with five badges reads as noise, not recognition.
  return out.slice(0, 2);
}

// ─── Games-played milestones (references/milestones-spec-2026-12-21.md) ──────
//
// A record of what the player's own history says at 10, 25, 50, 100, 250 and
// 500 scored games. Separate from the one-off lines above. Everything is
// derived from daily_scores; nothing is stored.

export const MILESTONES = [10, 25, 50, 100, 250, 500] as const;

/** Leaderboard chips start here: below it nearly every ranked player has one. */
export const LEADERBOARD_CHIP_MIN = 50;

export function isMilestone(n: number): boolean {
  return (MILESTONES as readonly number[]).includes(n);
}

export function highestMilestoneReached(gamesPlayed: number): number | null {
  return [...MILESTONES].reverse().find((m) => gamesPlayed >= m) ?? null;
}

export function nextMilestone(gamesPlayed: number): number | null {
  return MILESTONES.find((m) => gamesPlayed < m) ?? null;
}

/** The shape getPlayerScoreHistory already returns. */
export interface ScoreRow {
  gameId: number;
  gameDate: string | null;
  calculatedAt: Date | string;
  predictionScore: number;
  validationScore: number;
  reasonScore: number;
  confidenceScore: number;
  totalScore: number;
}

export type ScorePart = "call" | "reason" | "conf" | "check";

export const SCORE_PART_NAMES: Record<ScorePart, string> = {
  call: "the call",
  reason: "your reason",
  conf: "confidence",
  check: "the reading check",
};

export interface MilestoneRecord {
  milestone: number;
  /** the milestone game */
  gameId: number;
  /** date reached */
  gameDate: string | null;
  /** rows 1..N with predictionScore > 0 */
  callsRight: number;
  /** longest run of consecutive right calls within rows 1..N */
  bestRun: number;
  /** min(20, floor(N / 2)) */
  window: number;
  /** mean totalScore of the first `window` rows, rounded */
  avgEarly: number;
  /** mean totalScore of rows N-window+1..N, rounded */
  avgLate: number;
  strongest: ScorePart | null;
  weakest: ScorePart | null;
}

/** Fewer v2 games than this and the part-by-part line says nothing. */
const MIN_V2_ROWS = 10;

const PART_FIELDS = {
  call: "predictionScore",
  reason: "reasonScore",
  conf: "confidenceScore",
  check: "validationScore",
} as const satisfies Record<ScorePart, keyof ScoreRow>;

function meanTotal(rows: ScoreRow[]): number {
  return Math.round(rows.reduce((sum, r) => sum + r.totalScore, 0) / rows.length);
}

function strongestAndWeakest(rows: ScoreRow[]): Pick<MilestoneRecord, "strongest" | "weakest"> {
  const none = { strongest: null, weakest: null };
  const v2 = rows.filter((r) => r.gameDate !== null && r.gameDate >= SCORING_V2_START_DATE);
  if (v2.length < MIN_V2_ROWS) return none;
  const shares = (Object.keys(PART_FIELDS) as ScorePart[]).map((part) => ({
    part,
    share: v2.reduce((sum, r) => sum + r[PART_FIELDS[part]], 0) / (v2.length * SCORE_WEIGHTS[part]),
  }));
  const strongest = shares.reduce((best, s) => (s.share > best.share ? s : best));
  const weakest = shares.reduce((worst, s) => (s.share < worst.share ? s : worst));
  if (strongest.share === weakest.share) return none;
  return { strongest: strongest.part, weakest: weakest.part };
}

/** Sorts a copy ascending, then returns one record per milestone reached. */
export function milestoneRecords(history: ScoreRow[]): MilestoneRecord[] {
  const sorted = [...history].sort(
    (a, b) =>
      (a.gameDate ?? "").localeCompare(b.gameDate ?? "") ||
      new Date(a.calculatedAt).getTime() - new Date(b.calculatedAt).getTime()
  );
  return MILESTONES.filter((n) => sorted.length >= n).map((n) => {
    const rows = sorted.slice(0, n);
    let callsRight = 0;
    let run = 0;
    let bestRun = 0;
    for (const r of rows) {
      if (r.predictionScore > 0) {
        callsRight++;
        run++;
        bestRun = Math.max(bestRun, run);
      } else {
        run = 0;
      }
    }
    const window = Math.min(20, Math.floor(n / 2));
    return {
      milestone: n,
      gameId: rows[n - 1].gameId,
      gameDate: rows[n - 1].gameDate,
      callsRight,
      bestRun,
      window,
      avgEarly: meanTotal(rows.slice(0, window)),
      avgLate: meanTotal(rows.slice(n - window)),
      ...strongestAndWeakest(rows),
    };
  });
}

/**
 * Splits a push audience: players whose games played (plus `offset`, 1 for a
 * game not yet scored) is a milestone get their own payload, everyone else gets
 * the generic one. Nobody appears in both.
 */
export function splitByMilestone(
  userIds: number[],
  gamesPlayed: ReadonlyMap<number, number>,
  offset = 0
): { generic: number[]; milestones: Map<number, number[]> } {
  const generic: number[] = [];
  const milestones = new Map<number, number[]>();
  for (const id of userIds) {
    const n = (gamesPlayed.get(id) ?? 0) + offset;
    if (!isMilestone(n)) {
      generic.push(id);
      continue;
    }
    const group = milestones.get(n);
    if (group) group.push(id);
    else milestones.set(n, [id]);
  }
  return { generic, milestones };
}

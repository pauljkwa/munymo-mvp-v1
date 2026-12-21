import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  adminAuditLog,
  aiUsageLog,
  dailyGames,
  dailyScores,
  gameCommunityStats,
  gameResearch,
  leaderboardStats,
  lessonProgress,
  marketVotes,
  metricExplanations,
  outboundClicks,
  playerPicks,
  practicePicks,
  pushSubscriptions,
  referralCodes,
  referralEvents,
  guestFunnelEvents,
  streakRecords,
  users,
  validationQuestions,
  vendorCosts,
  type InsertMarketVote,
  type InsertOutboundClick,
  type InsertPracticePick,
  type ChartSnapshot,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { CHANNEL_BATCH_ID } from "@shared/ownerDashboard";
import { BENCHMARK_BOT_ID, HIDDEN_BOT_IDS, LEADERBOARD_QUALIFICATION_GAMES, TESTER_BOT_IDS } from "@shared/const";
import { rankSeasonStandings, type SeasonRow } from "@shared/leaderboard";
import type { PickOutcome } from "@shared/insight";
import { tallyMarketVotes, type MarketVoteTally } from "@shared/markets";
import { archiveSlug, archiveSlugDate } from "@shared/slugs";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db) {
    const url = ENV.databaseUrl; // prefers MUNYMO_DATABASE_URL over platform DATABASE_URL
    if (url) {
      try {
        _db = drizzle(url);
      } catch (error) {
        console.warn("[Database] Failed to connect:", error);
        _db = null;
      }
    }
  }
  return _db;
}

// ─── Users ────────────────────────────────────────────────────────────────────

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};

  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) {
    const value = user[field];
    if (value === undefined) continue;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  }

  values.lastSignedIn = user.lastSignedIn ?? new Date();
  updateSet.lastSignedIn = values.lastSignedIn;

  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  if (Object.keys(updateSet).length === 0) {
    updateSet.lastSignedIn = new Date();
  }

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function getUserByClerkId(clerkId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.clerkId, clerkId)).limit(1);
  return result[0];
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0];
}

export async function upsertUserByClerkId(user: {
  clerkId: string;
  name?: string | null;
  email?: string | null;
  loginMethod?: string | null;
  lastSignedIn?: Date;
  role?: "user" | "admin";
}): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { clerkId: user.clerkId };
  const updateSet: Record<string, unknown> = {};

  if (user.name !== undefined) { values.name = user.name; updateSet.name = user.name; }
  if (user.email !== undefined) { values.email = user.email; updateSet.email = user.email; }
  if (user.loginMethod !== undefined) { values.loginMethod = user.loginMethod; updateSet.loginMethod = user.loginMethod; }

  values.lastSignedIn = user.lastSignedIn ?? new Date();
  updateSet.lastSignedIn = values.lastSignedIn;

  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  }

  if (Object.keys(updateSet).length === 0) {
    updateSet.lastSignedIn = new Date();
  }

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function updateUserProfile(userId: number, data: {
  displayName?: string | null;
  awayStatus?: boolean;
  awayStatusUntil?: Date | null;
  deactivated?: boolean;
  tier?: "free" | "premium";
  emailOptIn?: boolean;
  pushOptIn?: boolean;
}): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set(data).where(eq(users.id, userId));
}

/**
 * Every personal-data column on `users`, and the value erasure resets it to.
 *
 * Named rather than inlined so the test suite can assert it covers every
 * personal column on the table — add a personal field to `users` and forget it
 * here, and that test fails rather than the field silently surviving erasure.
 *
 * Columns absent from this list carry no identity once these are cleared:
 * `id` is an opaque integer, and role/tier/streak timestamps say nothing about
 * who the person was.
 */
export const ERASED_USER_FIELDS = {
  clerkId: null,
  openId: null,
  name: null,
  displayName: null,
  email: null,
  loginMethod: null,
  // Nothing left to send to, and no lawful basis to keep the opt-in.
  emailOptIn: false,
  pushOptIn: false,
  // Blocks sign-in via the legacy openId path even if a row is somehow matched.
  deactivated: true,
} as const;

/**
 * Irreversibly strip personal data from a user row and drop their push
 * subscriptions (an endpoint URL identifies a device, so it is personal data).
 *
 * The row itself is deliberately kept. Picks, scores, streaks and leaderboard
 * stats reference the user only by integer id, so leaving the scrubbed row in
 * place keeps game history intact but anonymous — which is what the privacy
 * policy reserves the right to retain — without cascading deletes across half
 * the schema.
 *
 * Idempotent: running it again on an already-erased row is a no-op.
 *
 * Throws if the database is unreachable. Callers must not report success when
 * nothing was erased, so this deliberately does not follow the `if (!db) return`
 * convention used by the read helpers above.
 */
export async function eraseUserPersonalData(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable — erasure aborted");
  await db.update(users).set(ERASED_USER_FIELDS).where(eq(users.id, userId));
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  // A signed-in vote is keyed "user:<id>", which would keep pointing at the
  // erased account. Losing one survey answer is harmless; keeping the link is not.
  await db.delete(marketVotes).where(eq(marketVotes.userId, userId));
  // A deleted member's printed QR must stop recording scans against them. The
  // row is kept (suspended) so the code is never re-issued to anyone else.
  await db.update(referralCodes).set({ status: "suspended" }).where(eq(referralCodes.ownerId, userId));
}

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(users).orderBy(users.name);
}

// ─── Daily Games ──────────────────────────────────────────────────────────────

export async function getTodayGame(gameDate: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(dailyGames)
    .where(eq(dailyGames.gameDate, gameDate))
    .limit(1);
  return result[0];
}

/**
 * Earliest queued game strictly after `afterDate` (YYYY-MM-DD) — a draft or
 * active game waiting to be played. Locked games are excluded: locked means
 * in-play past lockout, not queued. Used by the endOfDay cadence guard.
 */
export async function getQueuedGameAfter(afterDate: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(dailyGames)
    .where(
      and(
        or(eq(dailyGames.status, "draft"), eq(dailyGames.status, "active")),
        gt(dailyGames.gameDate, afterDate)
      )
    )
    .orderBy(asc(dailyGames.gameDate))
    .limit(1);
  return result[0];
}

/**
 * Earliest STAGED (draft-only) game strictly after `afterDate` — the game
 * Phase A (afternoon staging) created ahead of close, still hidden from
 * players. Narrower than getQueuedGameAfter (which also matches "active"):
 * an "active" game ahead is the current cadence's already-live queued game,
 * not something staged waiting to be activated. Used by runDailyCuration's
 * Phase B pre-check to decide between the results-only and legacy conversation.
 */
/**
 * The game whose session has just concluded: the EARLIEST active/locked game
 * dated `todayEt` or earlier — the same query dailyCurationHandler uses to
 * pick the game to close (earliest, never latest; see its step-3 comment).
 * Used to pre-fetch that game's session prices for the curation agent.
 */
export async function getEarliestConcludedGame(todayEt: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select({
      id: dailyGames.id,
      gameDate: dailyGames.gameDate,
      companyATicker: dailyGames.companyATicker,
      companyBTicker: dailyGames.companyBTicker,
      highlightedMetrics: dailyGames.highlightedMetrics,
      highlightedMetricNotes: dailyGames.highlightedMetricNotes,
    })
    .from(dailyGames)
    .where(and(or(eq(dailyGames.status, "active"), eq(dailyGames.status, "locked")), lte(dailyGames.gameDate, todayEt)))
    .orderBy(asc(dailyGames.gameDate))
    .limit(1);
  return result[0];
}

/** Published games dated `sinceDate` or later — the nightly settlement audit's input. */
export async function getPublishedGamesSince(sinceDate: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(dailyGames)
    .where(and(eq(dailyGames.status, "result_published"), gte(dailyGames.gameDate, sinceDate)))
    .orderBy(asc(dailyGames.gameDate));
}

export async function getStagedDraftGameAfter(afterDate: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(dailyGames)
    .where(and(eq(dailyGames.status, "draft"), gt(dailyGames.gameDate, afterDate)))
    .orderBy(asc(dailyGames.gameDate))
    .limit(1);
  return result[0];
}

/**
 * Any draft/active/locked game dated after `afterDate` — broader than
 * getQueuedGameAfter, which deliberately excludes "locked" (queued means
 * "not yet played" for the cadence guard's purposes). The staging watchdog
 * needs the wider check: a game of ANY in-play status already existing for a
 * future date means there is nothing left for Phase A to stage.
 */
export async function getAnyGameAfter(afterDate: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(dailyGames)
    .where(
      and(
        or(eq(dailyGames.status, "draft"), eq(dailyGames.status, "active"), eq(dailyGames.status, "locked")),
        gt(dailyGames.gameDate, afterDate)
      )
    )
    .orderBy(asc(dailyGames.gameDate))
    .limit(1);
  return result[0];
}

/**
 * Returns the current playable game:
 * - Any active/locked game whose gameDate is today OR in the future (up to next trading day)
 * - This allows a game to become visible the afternoon before its trading date
 * - Returns the soonest upcoming game so players can start picking early
 */
export async function getActiveOrUpcomingGame() {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(dailyGames)
    .where(
      and(
        or(
          eq(dailyGames.status, "active"),
          eq(dailyGames.status, "locked")
        )
      )
    )
    .orderBy(asc(dailyGames.gameDate))
    .limit(1);
  return result[0];
}

export async function getGameById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(dailyGames).where(eq(dailyGames.id, id)).limit(1);
  return result[0];
}

/**
 * A published archive game by its descriptive URL slug
 * (fcx-vs-scco-2026-07-28). Game dates are unique, so the date finds the row
 * and the full slug must then match — a wrong ticker pair is a 404, not a
 * silent alias. Unpublished games never resolve: tomorrow's matchup stays private.
 */
export async function getPublishedGameBySlug(slug: string) {
  const date = archiveSlugDate(slug);
  if (!date) return undefined;
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(dailyGames).where(eq(dailyGames.gameDate, date)).limit(1);
  const game = result[0];
  if (!game || game.status !== "result_published" || archiveSlug(game) !== slug) return undefined;
  return game;
}

/**
 * Other published matchups to suggest under an archive page: same sector
 * first (a reader of CEG vs VST wants more utilities), then the newest.
 */
export async function listRelatedPublishedGames(gameId: number, sector: string | null, limit = 4) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: dailyGames.id,
      gameDate: dailyGames.gameDate,
      companyATicker: dailyGames.companyATicker,
      companyBTicker: dailyGames.companyBTicker,
      companyAName: dailyGames.companyAName,
      companyBName: dailyGames.companyBName,
      sector: dailyGames.sector,
    })
    .from(dailyGames)
    .where(and(eq(dailyGames.status, "result_published"), sql`${dailyGames.id} <> ${gameId}`))
    .orderBy(
      sector ? sql`(${dailyGames.sector} = ${sector}) desc` : desc(dailyGames.gameDate),
      desc(dailyGames.gameDate)
    )
    .limit(limit);
}

export async function listGames(limit = 20, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(dailyGames)
    .orderBy(desc(dailyGames.gameDate))
    .limit(limit)
    .offset(offset);
}

export async function listPublishedGames(limit = 20, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(dailyGames)
    .where(eq(dailyGames.status, "result_published"))
    .orderBy(desc(dailyGames.gameDate))
    .limit(limit)
    .offset(offset);
}

/** Published games still missing highlightedMetrics or dayKind (practice-v2 backfill). Oldest first. */
export async function listPublishedGamesForBackfill() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(dailyGames)
    .where(and(eq(dailyGames.status, "result_published"), or(isNull(dailyGames.highlightedMetrics), isNull(dailyGames.dayKind))))
    .orderBy(asc(dailyGames.gameDate));
}

export async function createGame(data: Omit<typeof dailyGames.$inferInsert, "id" | "createdAt" | "updatedAt">): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [result] = await db.insert(dailyGames).values(data);
  return (result as unknown as { insertId: number }).insertId;
}

export async function updateGame(id: number, data: Partial<typeof dailyGames.$inferInsert>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(dailyGames).set(data).where(eq(dailyGames.id, id));
}

/**
 * Creates a new game row, or — if a CANCELLED game already occupies that
 * date — revives it in place instead. gameDate is UNIQUE, so a plain
 * createGame() at a cancelled row's date would throw ER_DUP_ENTRY forever
 * (audit finding C3). Shared by admin.endOfDay (creating tomorrow's game the
 * legacy way) and the Phase A staging handler (creating a draft), so both
 * "create tomorrow's game" paths revive a cancelled row the same way.
 */
export async function createOrReviveGame(
  fields: Omit<typeof dailyGames.$inferInsert, "id" | "createdAt" | "updatedAt">,
  cancelledRow?: { id: number }
): Promise<number> {
  if (cancelledRow) {
    await updateGame(cancelledRow.id, { ...fields, winner: null, resultSummary: null, dayKind: null });
    return cancelledRow.id;
  }
  return createGame(fields);
}

// ─── Game Research ─────────────────────────────────────────────────────────────

export async function getResearchByGameId(gameId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(gameResearch).where(eq(gameResearch.gameId, gameId)).limit(1);
  return result[0];
}

export async function upsertResearch(gameId: number, content: string, researchSummary?: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // researchSummary only when provided — existing content-only callers must not null out the summary
  const summaryPatch = researchSummary !== undefined ? { researchSummary } : {};
  await db
    .insert(gameResearch)
    .values({ gameId, content, ...summaryPatch })
    .onDuplicateKeyUpdate({ set: { content, ...summaryPatch } });
}

export async function upsertResearchWithMetrics(
  gameId: number,
  content: string,
  researchMetrics: Array<{ label: string; value: string }>,
  researchSummary?: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .insert(gameResearch)
    .values({ gameId, content, researchMetrics, researchSummary })
    .onDuplicateKeyUpdate({ set: { content, researchMetrics, researchSummary } });
}

export async function snapshotResearch(gameId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const research = await getResearchByGameId(gameId);
  if (!research) return;
  await db
    .update(gameResearch)
    .set({
      researchSnapshot: research.content,
      metricsSnapshot: research.researchMetrics ?? null,
      snapshotTakenAt: new Date(),
    })
    .where(eq(gameResearch.gameId, gameId));
}

// ─── Validation Questions ─────────────────────────────────────────────────────

export async function getValidationQuestion(gameId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(validationQuestions)
    .where(eq(validationQuestions.gameId, gameId))
    .limit(1);
  return result[0];
}

export async function upsertValidationQuestion(
  gameId: number,
  data: Omit<typeof validationQuestions.$inferInsert, "id" | "gameId" | "createdAt" | "updatedAt">
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .insert(validationQuestions)
    .values({ gameId, ...data })
    .onDuplicateKeyUpdate({ set: data });
}

// ─── Player Picks ─────────────────────────────────────────────────────────────

export async function getPlayerPick(userId: number, gameId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(playerPicks)
    .where(and(eq(playerPicks.userId, userId), eq(playerPicks.gameId, gameId)))
    .limit(1);
  return result[0];
}

export async function upsertGutSelection(userId: number, gameId: number, selection: "A" | "B") {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .insert(playerPicks)
    .values({ userId, gameId, gutSelection: selection, gutSubmittedAt: new Date() })
    .onDuplicateKeyUpdate({ set: { gutSelection: selection, gutSubmittedAt: new Date() } });
}

export async function upsertFinalSelection(
  userId: number,
  gameId: number,
  selection: "A" | "B",
  v2?: {
    reasonMetric?: string | null;
    reasonSide?: "A" | "B" | null;
    confidence?: "tossup" | "leaning" | "confident" | null;
  }
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const now = new Date();
  // Scoring v2 fields only written when supplied (legacy games / guest replay omit them)
  const v2Fields = v2
    ? {
        reasonMetric: v2.reasonMetric ?? null,
        reasonSide: v2.reasonSide ?? null,
        confidence: v2.confidence ?? null,
      }
    : {};
  await db
    .insert(playerPicks)
    .values({
      userId,
      gameId,
      finalSelection: selection,
      finalSubmittedAt: now,
      ...v2Fields,
    })
    .onDuplicateKeyUpdate({
      set: {
        finalSelection: selection,
        finalSubmittedAt: now,
        ...v2Fields,
      },
    });
}

/** Submit validation answer separately (post-final-pick flow) with timing data */
export async function submitValidationAnswer(
  userId: number,
  gameId: number,
  validationAnswer: string,
  validationAnswerTimeMs: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const now = new Date();
  await db
    .update(playerPicks)
    .set({ validationAnswer, validationAnswerTimeMs, validationSubmittedAt: now })
    .where(and(eq(playerPicks.userId, userId), eq(playerPicks.gameId, gameId)));
}

export async function lockPicksForGame(gameId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(playerPicks).set({ isLocked: true }).where(eq(playerPicks.gameId, gameId));
}

export async function getPicksForGame(gameId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(playerPicks).where(eq(playerPicks.gameId, gameId));
}

// ─── Daily Scores ─────────────────────────────────────────────────────────────

export async function getPlayerScoreForGame(userId: number, gameId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(dailyScores)
    .where(and(eq(dailyScores.userId, userId), eq(dailyScores.gameId, gameId)))
    .limit(1);
  return result[0];
}

export async function insertDailyScore(
  userId: number,
  gameId: number,
  predictionScore: number,
  validationScore: number,
  reasonScore = 0,
  confidenceScore = 0
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const totalScore = predictionScore + validationScore + reasonScore + confidenceScore;
  await db
    .insert(dailyScores)
    .values({ userId, gameId, predictionScore, validationScore, reasonScore, confidenceScore, totalScore })
    .onDuplicateKeyUpdate({
      set: { predictionScore, validationScore, reasonScore, confidenceScore, totalScore, calculatedAt: new Date() },
    });
}

export async function getPlayerScoreHistory(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: dailyScores.id,
      userId: dailyScores.userId,
      gameId: dailyScores.gameId,
      predictionScore: dailyScores.predictionScore,
      validationScore: dailyScores.validationScore,
      reasonScore: dailyScores.reasonScore,
      confidenceScore: dailyScores.confidenceScore,
      totalScore: dailyScores.totalScore,
      calculatedAt: dailyScores.calculatedAt,
      gameDate: dailyGames.gameDate,
    })
    .from(dailyScores)
    .leftJoin(dailyGames, eq(dailyScores.gameId, dailyGames.id))
    .where(eq(dailyScores.userId, userId))
    .orderBy(desc(dailyScores.calculatedAt));
}

// ─── Leaderboard Stats ────────────────────────────────────────────────────────

/**
 * Trailing tokens that are honorifics or generational suffixes rather than a
 * surname. Without this, "Paul Kennedy Jr" would abbreviate to "Paul J".
 * Compared lowercased and stripped of punctuation, so "Jr." and "Ph.D." match.
 */
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "md", "phd", "esq"]);

/**
 * Shortens a real name to a first name plus last initial — "Paul Kennedy"
 * becomes "Paul K".
 *
 * Used only when a player never chose a display name, so the public
 * leaderboard identifies them without publishing their full legal name.
 *
 * The leading character is capitalized so a name typed in lowercase at sign-up
 * doesn't read as sloppy in the rankings; the rest is left exactly as entered.
 *
 * A name with nothing to shorten keeps its remaining token: single-token names (many
 * cultures use one, and Clerk accepts one) have no surname to reduce, so
 * "Prince" stays "Prince" rather than becoming something meaningless.
 * Returns null for a name that is absent or only whitespace, which the client
 * renders as "Anonymous".
 */
export function abbreviatePlayerName(name: string | null): string | null {
  if (!name) return null;

  const tokens = name.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  // Drop trailing suffixes so the last remaining token is the real surname.
  while (
    tokens.length > 1 &&
    NAME_SUFFIXES.has(tokens[tokens.length - 1].replace(/[.,]/g, "").toLowerCase())
  ) {
    tokens.pop();
  }

  // Only ever uppercases the leading character, so internal capitals survive
  // ("McDonald" stays "McDonald", not "Mcdonald").
  const first = tokens[0][0].toUpperCase() + tokens[0].slice(1);
  if (tokens.length === 1) return first;

  // Middle names are skipped entirely: the initial comes from the surname.
  const surname = tokens[tokens.length - 1];
  const initial = surname[0].toUpperCase();

  return `${first} ${initial}`;
}

/**
 * The name a player is shown under in public rankings.
 *
 * `users.name` comes from Clerk and is the player's real full name;
 * `users.displayName` is the handle they chose on /profile. Public surfaces
 * prefer the chosen handle, and otherwise fall back to an ABBREVIATED form of
 * the real name ("Paul K") — never the full name, which the leaderboard used
 * to publish. `null` (both cleared) means an erased account and the client
 * renders "Anonymous" — see ERASED_USER_FIELDS.
 *
 * This is for public surfaces only. A player's own name shown back to them
 * (the header, /dashboard, /profile) is deliberately NOT abbreviated.
 */
export function publicPlayerName(row: { displayName: string | null; name: string | null }) {
  if (row.displayName) return row.displayName;
  // Accounts created before 2026-10-05 could have their email address stored
  // as `name` (the old first-sign-in fallback). Never publish it.
  if (row.name?.includes("@")) return "Player";
  return abbreviatePlayerName(row.name);
}

export async function getLeaderboard() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      userId: leaderboardStats.userId,
      displayName: users.displayName,
      name: users.name,
      gamesPlayed: leaderboardStats.gamesPlayed,
      averageDailyScore: leaderboardStats.averageDailyScore,
      qualificationStatus: leaderboardStats.qualificationStatus,
    })
    .from(leaderboardStats)
    .innerJoin(users, eq(leaderboardStats.userId, users.id))
    .where(
      and(
        eq(leaderboardStats.qualificationStatus, "qualified"),
        notInArray(leaderboardStats.userId, HIDDEN_BOT_IDS)
      )
    )
    // Score decides RANK; games played only decides who is listed first among
    // players who tie, and userId keeps that order stable. Without the
    // secondary sorts, tied players came back in whatever order MySQL chose
    // and could swap places between page loads.
    .orderBy(
      desc(leaderboardStats.averageDailyScore),
      desc(leaderboardStats.gamesPlayed),
      asc(leaderboardStats.userId)
    );

  const available = await availableGamesByUser(rows.map((r) => r.userId));
  return rows.map(({ displayName, name, ...rest }) => ({
    ...rest,
    userName: publicPlayerName({ displayName, name }),
    isBenchmark: rest.userId === BENCHMARK_BOT_ID,
    availableGames: available.get(rest.userId) ?? rest.gamesPlayed,
  }));
}

/**
 * "Played X of Y available": Y is the number of published games since the
 * player's first scored game. An average ignores the days a player skipped,
 * so this is the number that makes a selective player's average read
 * honestly. Skipping is allowed (Away Status is unlimited by design); it just
 * shouldn't be invisible.
 */
async function availableGamesByUser(userIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const db = await getDb();
  if (!db || userIds.length === 0) return out;
  const [firstDates, publishedDates] = await Promise.all([
    db
      .select({ userId: dailyScores.userId, first: sql<string>`MIN(${dailyGames.gameDate})` })
      .from(dailyScores)
      .innerJoin(dailyGames, eq(dailyScores.gameId, dailyGames.id))
      .where(and(eq(dailyGames.status, "result_published"), inArray(dailyScores.userId, userIds)))
      .groupBy(dailyScores.userId),
    db
      .select({ gameDate: dailyGames.gameDate })
      .from(dailyGames)
      .where(eq(dailyGames.status, "result_published"))
      .orderBy(asc(dailyGames.gameDate)),
  ]);
  const dates = publishedDates.map((r) => r.gameDate);
  for (const r of firstDates) {
    if (!r.first) continue;
    out.set(r.userId, dates.filter((d) => d >= r.first).length);
  }
  return out;
}

// ─── Seasons (the competition engine, first instance) ────────────────────────
/**
 * Standings for any window of game dates, optionally restricted to a member
 * list. This is the whole competition engine: a season is a month, a league is
 * a member list, a head-to-head is a two-member list. Every per-game score is
 * already in daily_scores, so every competition is this one query.
 *
 * Hidden bots never appear. The benchmark bot does, flagged, so the UI can
 * mark it. Ranking (ties, percentiles) is the pure helper in @shared/leaderboard
 * so the client and tests can reason about it without a database.
 */
export async function getSeasonStandings(from: string, to: string, memberIds?: number[]) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [
    eq(dailyGames.status, "result_published"),
    gte(dailyGames.gameDate, from),
    lte(dailyGames.gameDate, to),
    notInArray(dailyScores.userId, HIDDEN_BOT_IDS),
  ];
  if (memberIds) conditions.push(inArray(dailyScores.userId, memberIds));

  const rows = await db
    .select({
      userId: dailyScores.userId,
      displayName: users.displayName,
      name: users.name,
      points: sql<string | number>`SUM(${dailyScores.totalScore})`,
      games: sql<string | number>`COUNT(*)`,
      // All-time, for the milestone chip; `games` above is this window only.
      // One stats row per user, so MAX just satisfies the GROUP BY.
      allTimeGames: sql<string | number | null>`MAX(${leaderboardStats.gamesPlayed})`,
    })
    .from(dailyScores)
    .innerJoin(dailyGames, eq(dailyScores.gameId, dailyGames.id))
    .innerJoin(users, eq(dailyScores.userId, users.id))
    .leftJoin(leaderboardStats, eq(leaderboardStats.userId, dailyScores.userId))
    .where(and(...conditions))
    .groupBy(dailyScores.userId, users.displayName, users.name);

  const names = new Map(rows.map((r) => [r.userId, publicPlayerName({ displayName: r.displayName, name: r.name })]));
  const seasonRows: SeasonRow[] = rows.map((r) => {
    const points = Number(r.points);
    const games = Number(r.games);
    return { userId: r.userId, points, games, average: games > 0 ? Math.round((points / games) * 100) / 100 : 0 };
  });
  const allTime = new Map(rows.map((r) => [r.userId, Number(r.allTimeGames ?? 0)]));
  return rankSeasonStandings(seasonRows).map((r) => ({
    ...r,
    allTimeGames: allTime.get(r.userId) ?? 0,
    userName: names.get(r.userId) ?? null,
    isBenchmark: r.userId === BENCHMARK_BOT_ID,
  }));
}

/** Every season (YYYY-MM) that has at least one published game, newest first. */
export async function getSeasonKeys(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .selectDistinct({ season: sql<string>`SUBSTRING(${dailyGames.gameDate}, 1, 7)` })
    .from(dailyGames)
    .where(eq(dailyGames.status, "result_published"))
    .orderBy(desc(sql`SUBSTRING(${dailyGames.gameDate}, 1, 7)`));
  return rows.map((r) => r.season);
}

export async function getProvisionalLeaderboard() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      userId: leaderboardStats.userId,
      displayName: users.displayName,
      name: users.name,
      gamesPlayed: leaderboardStats.gamesPlayed,
      averageDailyScore: leaderboardStats.averageDailyScore,
    })
    .from(leaderboardStats)
    .innerJoin(users, eq(leaderboardStats.userId, users.id))
    .where(
      and(
        eq(leaderboardStats.qualificationStatus, "pending"),
        notInArray(leaderboardStats.userId, HIDDEN_BOT_IDS)
      )
    )
    .orderBy(
      desc(leaderboardStats.averageDailyScore),
      desc(leaderboardStats.gamesPlayed),
      asc(leaderboardStats.userId)
    )
    .limit(20);

  const available = await availableGamesByUser(rows.map((r) => r.userId));
  return rows.map(({ displayName, name, ...rest }) => ({
    ...rest,
    userName: publicPlayerName({ displayName, name }),
    isBenchmark: rest.userId === BENCHMARK_BOT_ID,
    availableGames: available.get(rest.userId) ?? rest.gamesPlayed,
  }));
}

export async function getLeaderboardStatForUser(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(leaderboardStats)
    .where(eq(leaderboardStats.userId, userId))
    .limit(1);
  return result[0];
}

/**
 * All-time games played for many players in one query. Missing = none yet.
 * With `scoredSince`, players whose last scored game is older are left out
 * (lastUpdatedAt moves only when a pick of theirs is scored).
 */
export async function getGamesPlayedByUsers(userIds: number[], scoredSince?: Date): Promise<Map<number, number>> {
  const db = await getDb();
  if (!db || userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: leaderboardStats.userId, gamesPlayed: leaderboardStats.gamesPlayed })
    .from(leaderboardStats)
    .where(
      scoredSince
        ? and(inArray(leaderboardStats.userId, userIds), gte(leaderboardStats.lastUpdatedAt, scoredSince))
        : inArray(leaderboardStats.userId, userIds)
    );
  return new Map(rows.map((r) => [r.userId, r.gamesPlayed]));
}

export async function upsertLeaderboardStat(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  // Recalculate from daily_scores
  const scores = await getPlayerScoreHistory(userId);
  const gamesPlayed = scores.length;
  const totalScore = scores.reduce((sum, s) => sum + s.totalScore, 0);
  const averageDailyScore = gamesPlayed > 0 ? (totalScore / gamesPlayed).toFixed(2) : "0.00";
  // Shared constant, not a literal: this line still said 20 for a day after the
  // threshold moved to 10, so anyone qualifying at 10 was stored as "pending".
  const qualificationStatus = gamesPlayed >= LEADERBOARD_QUALIFICATION_GAMES ? "qualified" : "pending";

  await db
    .insert(leaderboardStats)
    .values({
      userId,
      gamesPlayed,
      totalScore,
      averageDailyScore,
      qualificationStatus,
      lastUpdatedAt: new Date(),
    })
    .onDuplicateKeyUpdate({
      set: {
        gamesPlayed,
        totalScore,
        averageDailyScore,
        qualificationStatus,
        lastUpdatedAt: new Date(),
      },
    });
}

// ─── Streak Records ───────────────────────────────────────────────────────────

export async function getStreakForUser(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(streakRecords)
    .where(eq(streakRecords.userId, userId))
    .limit(1);
  return result[0];
}

export async function initStreakForUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .insert(streakRecords)
    .values({ userId })
    .onDuplicateKeyUpdate({ set: { userId } }); // no-op if exists
}

export async function updateStreak(
  userId: number,
  currentStreak: number,
  longestStreak: number,
  lastParticipationDate: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(streakRecords)
    .set({ currentStreak, longestStreak, lastParticipationDate })
    .where(eq(streakRecords.userId, userId));
}

export async function updateWinLoseStreak(
  userId: number,
  currentWinStreak: number,
  longestWinStreak: number,
  currentLoseStreak: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(streakRecords)
    .set({ currentWinStreak, longestWinStreak, currentLoseStreak })
    .where(eq(streakRecords.userId, userId));
}

export async function setAwayStatus(
  userId: number,
  status: "active" | "away" | "missing",
  adminId: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(streakRecords)
    .set({ awayStatus: status, awayStatusSetAt: new Date(), awayStatusSetBy: adminId })
    .where(eq(streakRecords.userId, userId));

  // Mirror to users.awayStatus, exactly as the player's own /profile toggle
  // does. Without this the admin path set only the canonical streak field and
  // the two drifted: the streak engine treated the player as away while their
  // own profile page — which reads this mirror — still showed "Active".
  await db
    .update(users)
    .set({ awayStatus: status === "away" })
    .where(eq(users.id, userId));
}

/**
 * Players for the admin table, with the fields an admin actually needs to see
 * before acting: the CANONICAL away status (streak_records, not the users
 * mirror), the current streak, and how many push devices are registered.
 *
 * Push device count matters because users.pushOptIn defaults to true at
 * signup, so it says nothing about reachability — only a registered
 * subscription means a notification can actually be delivered.
 */
export async function getPlayersForAdmin() {
  const db = await getDb();
  if (!db) return [];

  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      displayName: users.displayName,
      email: users.email,
      role: users.role,
      tier: users.tier,
      deactivated: users.deactivated,
      emailOptIn: users.emailOptIn,
      pushOptIn: users.pushOptIn,
      createdAt: users.createdAt,
      lastSignedIn: users.lastSignedIn,
      awayStatus: streakRecords.awayStatus,
      currentStreak: streakRecords.currentStreak,
    })
    .from(users)
    .leftJoin(streakRecords, eq(streakRecords.userId, users.id))
    .orderBy(users.name);

  // Counted in one pass rather than per-player: the table is small and this
  // avoids N queries for N players.
  const subs = await db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions);
  const deviceCounts = new Map<number, number>();
  for (const s of subs) {
    deviceCounts.set(s.userId, (deviceCounts.get(s.userId) ?? 0) + 1);
  }

  return rows.map((r) => ({
    ...r,
    // A player with no streak row yet has never been made away.
    awayStatus: r.awayStatus ?? ("active" as const),
    currentStreak: r.currentStreak ?? 0,
    pushDevices: deviceCounts.get(r.id) ?? 0,
  }));
}

/**
 * Count the number of result_published game days strictly between two dates
 * (exclusive of both ends). Used by the streak engine to determine whether a
 * player missed any trading days — a gap containing 0 published game days
 * (e.g. Friday → Monday) should NOT reset the streak.
 *
 * @param lastDate - YYYY-MM-DD of the player's last participation
 * @param currentDate - YYYY-MM-DD of the current game being scored
 * @returns count of published game days strictly between the two dates
 */
export async function countPublishedGameDaysBetween(
  lastDate: string,
  currentDate: string
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(dailyGames)
    .where(
      and(
        eq(dailyGames.status, "result_published"),
        gt(dailyGames.gameDate, lastDate),
        lt(dailyGames.gameDate, currentDate)
      )
    );
  return Number(result[0]?.count ?? 0);
}

// ─── Outbound Article Clicks ────────────────────────────────────────────────────

/**
 * Records one outbound source-article click. Fire-and-forget: if the DB is
 * unavailable we silently skip rather than break the user's click-through.
 */
export async function recordOutboundClick(
  data: Omit<InsertOutboundClick, "id" | "createdAt">
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.insert(outboundClicks).values(data);
}

// ─── Market Votes ─────────────────────────────────────────────────────────────

/**
 * Records (or replaces) one voter's market survey answer. Unlike the click
 * logger above this THROWS when the database is unreachable: the visitor is
 * told their vote "has been recorded", so it must not be silently dropped.
 */
export async function recordMarketVote(
  data: Omit<InsertMarketVote, "id" | "createdAt" | "updatedAt">
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable — vote not recorded");
  await db
    .insert(marketVotes)
    .values(data)
    .onDuplicateKeyUpdate({
      set: {
        userId: data.userId ?? null,
        firstChoice: data.firstChoice,
        secondChoice: data.secondChoice ?? null,
        thirdChoice: data.thirdChoice ?? null,
        otherText: data.otherText ?? null,
        visitorCountry: data.visitorCountry ?? null,
      },
    });
}

/** Survey tally for the admin dashboard. Aggregated in shared/markets.ts. */
export async function getMarketVoteStats(): Promise<MarketVoteTally> {
  const db = await getDb();
  if (!db) return tallyMarketVotes([]);
  const rows = await db
    .select({
      firstChoice: marketVotes.firstChoice,
      secondChoice: marketVotes.secondChoice,
      thirdChoice: marketVotes.thirdChoice,
      visitorCountry: marketVotes.visitorCountry,
      otherText: marketVotes.otherText,
    })
    .from(marketVotes);
  return tallyMarketVotes(rows);
}

/**
 * Aggregate outbound-click stats for the admin dashboard: overall total plus a
 * per-publisher breakdown (highest first) — the numbers you'd take to a
 * publisher to show how much traffic Munymo has sent them.
 */
export async function getOutboundClickStats(): Promise<{
  total: number;
  byPublisher: Array<{ publisher: string; clicks: number }>;
}> {
  const db = await getDb();
  if (!db) return { total: 0, byPublisher: [] };

  const totalRes = await db
    .select({ count: sql<number>`count(*)` })
    .from(outboundClicks);
  const total = Number(totalRes[0]?.count ?? 0);

  const rows = await db
    .select({
      publisher: outboundClicks.publisher,
      clicks: sql<number>`count(*)`,
    })
    .from(outboundClicks)
    .groupBy(outboundClicks.publisher)
    .orderBy(desc(sql`count(*)`));

  const byPublisher = rows.map((r) => ({
    publisher: r.publisher ?? "Unknown",
    clicks: Number(r.clicks),
  }));

  return { total, byPublisher };
}

// ─── Community Stats ──────────────────────────────────────────────────────────

export async function computeAndStoreCommunityStats(gameId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  // "How the crowd voted" is humans only. With six random bots and one
  // founder, the crowd split was the bots' coin flips.
  const botIds = new Set<number>(TESTER_BOT_IDS);
  const picks = (await getPicksForGame(gameId)).filter((p) => !botIds.has(p.userId));
  const question = await getValidationQuestion(gameId);
  const game = await getGameById(gameId);
  if (!game) throw new Error("Game not found");

  const total = picks.length;
  if (total === 0) {
    // Reset the splits too: a row first computed while bots still counted
    // kept its old percentages, so the archive showed "0 participants" next
    // to a 20% / 80% split (found 2026-10-12).
    const zero = {
      totalParticipants: 0,
      gutPctA: "0.00",
      gutPctB: "0.00",
      finalPctA: "0.00",
      finalPctB: "0.00",
      validationCorrectPct: "0.00",
      computedAt: new Date(),
    };
    await db
      .insert(gameCommunityStats)
      .values({ gameId, ...zero })
      .onDuplicateKeyUpdate({ set: zero });
    return;
  }

  const gutA = picks.filter((p) => p.gutSelection === "A").length;
  const gutB = picks.filter((p) => p.gutSelection === "B").length;
  const finalA = picks.filter((p) => p.finalSelection === "A").length;
  const finalB = picks.filter((p) => p.finalSelection === "B").length;
  const validCorrect = question
    ? picks.filter((p) => p.validationAnswer === question.correctAnswer).length
    : 0;

  const pct = (n: number) => ((n / total) * 100).toFixed(2);

  await db
    .insert(gameCommunityStats)
    .values({
      gameId,
      totalParticipants: total,
      gutPctA: pct(gutA),
      gutPctB: pct(gutB),
      finalPctA: pct(finalA),
      finalPctB: pct(finalB),
      validationCorrectPct: pct(validCorrect),
      computedAt: new Date(),
    })
    .onDuplicateKeyUpdate({
      set: {
        totalParticipants: total,
        gutPctA: pct(gutA),
        gutPctB: pct(gutB),
        finalPctA: pct(finalA),
        finalPctB: pct(finalB),
        validationCorrectPct: pct(validCorrect),
        computedAt: new Date(),
      },
    });
}

export async function getCommunityStats(gameId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(gameCommunityStats)
    .where(eq(gameCommunityStats.gameId, gameId))
    .limit(1);
  return result[0];
}

// ─── Admin Audit Log ──────────────────────────────────────────────────────────

export async function writeAuditLog(
  adminId: number,
  action: string,
  targetType?: string,
  targetId?: number,
  detail?: string
) {
  const db = await getDb();
  if (!db) return;
  await db.insert(adminAuditLog).values({ adminId, action, targetType, targetId, detail });
}

export async function getAuditLog(limit = 50, offset = 0) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(adminAuditLog)
    .orderBy(desc(adminAuditLog.createdAt))
    .limit(limit)
    .offset(offset);
}

// ─── Running costs (AI usage log + vendor ledger) ─────────────────────────────
// Spec: references/running-costs-ledger-spec.md. Aggregation maths lives in
// shared/aiUsage.ts; these helpers only fetch and store rows.

/** ai_usage_log rows created at or after `since` (both turn and run rows). */
export async function getAiUsageRowsSince(since: Date) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(aiUsageLog).where(gte(aiUsageLog.createdAt, since)).orderBy(desc(aiUsageLog.createdAt));
}

/** Vendor ledger rows for the given months (YYYY-MM, inclusive range). */
export async function getVendorCostRows(fromMonth: string, toMonth: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(vendorCosts)
    .where(and(gte(vendorCosts.month, fromMonth), lte(vendorCosts.month, toMonth)))
    .orderBy(desc(vendorCosts.month), asc(vendorCosts.vendor));
}

/** Insert-or-replace one (month, vendor) ledger entry. Throws if the database is unavailable. */
export async function upsertVendorCost(
  data: Omit<typeof vendorCosts.$inferInsert, "id" | "createdAt" | "updatedAt">
): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable — entry not saved");
  await db
    .insert(vendorCosts)
    .values(data)
    .onDuplicateKeyUpdate({
      set: {
        category: data.category,
        amount: data.amount,
        currency: data.currency,
        note: data.note ?? null,
        enteredBy: data.enteredBy,
      },
    });
  const [row] = await db
    .select({ id: vendorCosts.id })
    .from(vendorCosts)
    .where(and(eq(vendorCosts.month, data.month), eq(vendorCosts.vendor, data.vendor)))
    .limit(1);
  return row?.id ?? 0;
}

export async function deleteVendorCost(id: number): Promise<{ month: string; vendor: string } | null> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable — nothing deleted");
  const [row] = await db
    .select({ month: vendorCosts.month, vendor: vendorCosts.vendor })
    .from(vendorCosts)
    .where(eq(vendorCosts.id, id))
    .limit(1);
  if (!row) return null;
  await db.delete(vendorCosts).where(eq(vendorCosts.id, id));
  return row;
}

// ─── Owner dashboard (read-only) ──────────────────────────────────────────────
//
// Feeds owner.dashboard (references/owner-dashboard-spec.md §6). Every helper
// here is a single SELECT: the dashboard must never write. Counts that take a
// user id leave the tester bots out in the query; the per-player row sets are
// returned whole and filtered by shared/ownerDashboard.ts.

const BOT_IDS_LIST: number[] = [...TESTER_BOT_IDS];

/** Every user with the columns the player tiles read, plus their streak row if any. */
export async function getOwnerPlayerRows() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      displayName: users.displayName,
      createdAt: users.createdAt,
      lastSignedIn: users.lastSignedIn,
      emailOptIn: users.emailOptIn,
      pushOptIn: users.pushOptIn,
      awayStatus: streakRecords.awayStatus,
      currentStreak: streakRecords.currentStreak,
    })
    .from(users)
    .leftJoin(streakRecords, eq(streakRecords.userId, users.id));
}

/** One row per player who has ever picked: the time of their newest live pick. */
export async function getPickActivityByUser() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    // mapWith: decode the aggregate with the timestamp column's own decoder (UTC), not as a raw string.
    .select({ userId: playerPicks.userId, lastPickAt: sql<Date>`max(${playerPicks.createdAt})`.mapWith(playerPicks.createdAt) })
    .from(playerPicks)
    .groupBy(playerPicks.userId);
  return rows;
}

/** The user id of every registered push device (one entry per device). */
export async function getPushSubscriptionUserIds(): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions);
  return rows.map((r) => r.userId);
}

/**
 * Ids of players who have at least one push device whose saved user agent is
 * an iPhone or iPad. Used for the results email's "open Munymo from your home
 * screen icon" line: email links open Safari, which has a separate sign-in
 * from the home screen app. No schema change: userAgent is already stored.
 */
export async function getIosPushUserIds(): Promise<Set<number>> {
  const db = await getDb();
  if (!db) return new Set();
  const rows = await db
    .select({ userId: pushSubscriptions.userId, userAgent: pushSubscriptions.userAgent })
    .from(pushSubscriptions);
  const ids = new Set<number>();
  for (const r of rows) {
    if (r.userAgent && /iPhone|iPad/i.test(r.userAgent)) ids.add(r.userId);
  }
  return ids;
}

/** Live picks made on one game, tester bots excluded. */
export async function countPicksForGame(gameId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(playerPicks)
    .where(and(eq(playerPicks.gameId, gameId), notInArray(playerPicks.userId, BOT_IDS_LIST)));
  return Number(row?.count ?? 0);
}

/** Referral codes that have been enrolled by an owner (printed-but-unclaimed codes are not counted). */
export async function countEnrolledReferralCodes(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(referralCodes)
    .where(and(eq(referralCodes.status, "active"), or(isNull(referralCodes.batchId), ne(referralCodes.batchId, CHANNEL_BATCH_ID))));
  return Number(row?.count ?? 0);
}

// ─── Guest funnel (anonymous step counts) ────────────────────────────────────

/** Rows a single visitor may add in total; a real visitor needs a few dozen at most. */
const GUEST_FUNNEL_VISITOR_CAP = 300;

/** Records one guest step, at most once per (visitor, step, game). */
export async function insertGuestFunnelEvent(e: {
  visitorId: string;
  step: string;
  gameId: number | null;
  refCode: string | null;
}): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const existing = await db
    .select({ step: guestFunnelEvents.step, gameId: guestFunnelEvents.gameId })
    .from(guestFunnelEvents)
    .where(eq(guestFunnelEvents.visitorId, e.visitorId))
    .limit(GUEST_FUNNEL_VISITOR_CAP);
  if (existing.length >= GUEST_FUNNEL_VISITOR_CAP) return;
  if (existing.some((r) => r.step === e.step && (r.gameId ?? null) === e.gameId)) return;
  await db.insert(guestFunnelEvents).values(e);
}

/**
 * Guest steps since a date. Returns [] when the table is missing (code deployed
 * before migration 0024 was applied) so the dashboard still loads.
 */
export async function getGuestFunnelRows(since: Date) {
  const db = await getDb();
  if (!db) return [];
  try {
    return await db
      .select({
        visitorId: guestFunnelEvents.visitorId,
        step: guestFunnelEvents.step,
        refCode: guestFunnelEvents.refCode,
      })
      .from(guestFunnelEvents)
      .where(gte(guestFunnelEvents.createdAt, since))
      .limit(50000);
  } catch (err) {
    console.warn("[guest-funnel] read failed:", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Display labels for invite and channel codes: channel name, or the member's name. */
export async function getReferralCodeLabels(codes: string[]): Promise<Record<string, string>> {
  const db = await getDb();
  if (!db || codes.length === 0) return {};
  const rows = await db
    .select({
      code: referralCodes.code,
      batchId: referralCodes.batchId,
      notes: referralCodes.notes,
      memberUserId: referralCodes.memberUserId,
      displayName: users.displayName,
      name: users.name,
    })
    .from(referralCodes)
    .leftJoin(users, eq(users.id, referralCodes.memberUserId))
    .where(inArray(referralCodes.code, codes));
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (r.batchId === CHANNEL_BATCH_ID) out[r.code] = r.notes?.trim() || r.code;
    else if (r.memberUserId != null) out[r.code] = `Personal link: ${r.displayName ?? r.name ?? `member ${r.memberUserId}`}`;
    else out[r.code] = `Merch code ${r.code}`;
  }
  return out;
}

/** Recruitment channel links, newest first. */
export async function getChannelCodeRows() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: referralCodes.id,
      code: referralCodes.code,
      label: referralCodes.notes,
      createdAt: referralCodes.createdAt,
      totalScans: referralCodes.totalScans,
    })
    .from(referralCodes)
    .where(eq(referralCodes.batchId, CHANNEL_BATCH_ID))
    .orderBy(desc(referralCodes.createdAt), desc(referralCodes.id));
}

/** Attributed sign-ups for a set of referral code ids. */
export async function getChannelSignups(codeIds: number[]) {
  const db = await getDb();
  if (!db || codeIds.length === 0) return [];
  const rows = await db
    .select({ codeId: referralEvents.referralCodeId, userId: referralEvents.referredUserId })
    .from(referralEvents)
    .where(and(eq(referralEvents.eventType, "signup"), inArray(referralEvents.referralCodeId, codeIds), isNotNull(referralEvents.referredUserId)));
  return rows.flatMap((r) => (r.userId === null ? [] : [{ codeId: r.codeId, userId: r.userId }]));
}

/** One row per (user, game) for the given users: the newest pick time on that game. */
export async function getPickGamesForUsers(userIds: number[]) {
  const db = await getDb();
  if (!db || userIds.length === 0) return [];
  return db
    .select({
      userId: playerPicks.userId,
      gameId: playerPicks.gameId,
      createdAt: sql<Date>`max(${playerPicks.createdAt})`.mapWith(playerPicks.createdAt),
    })
    .from(playerPicks)
    .where(inArray(playerPicks.userId, userIds))
    .groupBy(playerPicks.userId, playerPicks.gameId);
}

/** Referral scans and sign-ups since a moment. */
export async function countReferralEventsSince(since: Date): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(referralEvents)
    .where(gte(referralEvents.createdAt, since));
  return Number(row?.count ?? 0);
}

/** Lessons completed since a moment, tester bots excluded. */
export async function countLessonsCompletedSince(since: Date): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(and(gte(lessonProgress.completedAt, since), notInArray(lessonProgress.userId, BOT_IDS_LIST)));
  return Number(row?.count ?? 0);
}

/** Practice plays started since a moment, tester bots excluded. */
export async function countPracticePicksSince(since: Date): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(practicePicks)
    .where(and(gte(practicePicks.createdAt, since), notInArray(practicePicks.userId, BOT_IDS_LIST)));
  return Number(row?.count ?? 0);
}

// ─── Metric Explanations ────────────────────────────────────────────────────────

/** Normalise a metric label into a stable cache key */
export function normaliseMetricKey(label: string): string {
  return label.toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Returns true if the label matches a metric label used in any game_research row.
 * Used to gate LLM calls — unknown labels get a static fallback, no LLM invoked.
 */
export async function isKnownMetricLabel(metricLabel: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const key = normaliseMetricKey(metricLabel);
  const rows = await db.select({ metrics: gameResearch.researchMetrics }).from(gameResearch);
  for (const row of rows) {
    const metrics = row.metrics as Array<{ label: string }> | null;
    if (!metrics) continue;
    for (const m of metrics) {
      if (normaliseMetricKey(m.label) === key) return true;
    }
  }
  return false;
}

export async function getMetricExplanation(metricLabel: string) {
  const db = await getDb();
  if (!db) return undefined;
  const key = normaliseMetricKey(metricLabel);
  const result = await db
    .select()
    .from(metricExplanations)
    .where(eq(metricExplanations.metricKey, key))
    .limit(1);
  return result[0];
}

export async function upsertMetricExplanation(
  metricLabel: string,
  explanation: string,
  aiGenerated = true
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const key = normaliseMetricKey(metricLabel);
  await db
    .insert(metricExplanations)
    .values({ metricKey: key, metricLabel, explanation, aiGenerated })
    .onDuplicateKeyUpdate({ set: { explanation, aiGenerated, updatedAt: new Date() } });
}

// ─── Learning Hub — Lesson Progress ────────────────────────────────────────────

export async function getLessonProgressForUser(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ lessonId: lessonProgress.lessonId, quizCorrect: lessonProgress.quizCorrect })
    .from(lessonProgress)
    .where(eq(lessonProgress.userId, userId));
}

/** Upsert a lesson completion. First write wins for quizCorrect — a later
 * retake never overwrites the original attempt's result. */
export async function markLessonComplete(
  userId: number,
  lessonId: string,
  quizCorrect: boolean
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // No-op update on duplicate: atomic first-write-wins without a
  // select-then-insert race against the (userId, lessonId) unique index.
  await db
    .insert(lessonProgress)
    .values({ userId, lessonId, quizCorrect })
    .onDuplicateKeyUpdate({ set: { lessonId: sql`lessonId` } });
}

// ─── Practice Picks (archived games) ──────────────────────────────────────────

/**
 * Archived games this player can still practise: result_published, and not
 * already practised by them.
 *
 * Deliberately returns NO outcome data — no winner, no percentage moves, no
 * game date. The player is predicting something that already happened, so any
 * of those would hand them the answer. The date is withheld because knowing it
 * makes the result searchable.
 *
 * Honest limitation: the research prose itself names dated news events, so a
 * determined player can still date a matchup and look up the outcome. That is
 * unavoidable without gutting the research, which IS the product. It is
 * tolerable precisely because practice never touches the leaderboard — the
 * only person a cheat misleads is themselves.
 */
export async function getAvailablePracticeGames(userId: number, limit = 50) {
  const db = await getDb();
  if (!db) return [];

  const played = await db
    .select({ gameId: practicePicks.gameId })
    .from(practicePicks)
    .where(eq(practicePicks.userId, userId));
  const playedIds = new Set(played.map((p) => p.gameId));

  const rows = await db
    .select({
      id: dailyGames.id,
      companyAName: dailyGames.companyAName,
      companyATicker: dailyGames.companyATicker,
      companyBName: dailyGames.companyBName,
      companyBTicker: dailyGames.companyBTicker,
      sector: dailyGames.sector,
    })
    .from(dailyGames)
    .where(eq(dailyGames.status, "result_published"))
    .orderBy(desc(dailyGames.gameDate))
    .limit(5000);

  return rows.filter((r) => !playedIds.has(r.id)).slice(0, limit);
}

export async function getPracticePick(userId: number, gameId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(practicePicks)
    .where(and(eq(practicePicks.userId, userId), eq(practicePicks.gameId, gameId)))
    .limit(1);
  return rows[0];
}

export async function upsertPracticePick(
  userId: number,
  gameId: number,
  data: Partial<InsertPracticePick>
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getPracticePick(userId, gameId);
  if (existing) {
    await db
      .update(practicePicks)
      .set(data)
      .where(and(eq(practicePicks.userId, userId), eq(practicePicks.gameId, gameId)));
  } else {
    await db.insert(practicePicks).values({ userId, gameId, ...data });
  }
  return getPracticePick(userId, gameId);
}

/**
 * A player's practice record. Averaged over COMPLETED plays only — a started
 * and abandoned game has no score and must not drag the average down.
 */
export async function getPracticeStats(userId: number) {
  const db = await getDb();
  if (!db) return { gamesPlayed: 0, totalScore: 0, averageScore: 0 };

  const rows = await db
    .select({ totalScore: practicePicks.totalScore })
    .from(practicePicks)
    .where(and(eq(practicePicks.userId, userId), isNotNull(practicePicks.completedAt)));

  const gamesPlayed = rows.length;
  const totalScore = rows.reduce((sum, r) => sum + (r.totalScore ?? 0), 0);
  return {
    gamesPlayed,
    totalScore,
    averageScore: gamesPlayed === 0 ? 0 : Math.round((totalScore / gamesPlayed) * 100) / 100,
  };
}

/** How many published archive games exist in total (for "x of y practised"). */
export async function countPublishedGames(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db
    .select({ id: dailyGames.id })
    .from(dailyGames)
    .where(eq(dailyGames.status, "result_published"));
  return rows.length;
}

// ─── Chart Snapshots ──────────────────────────────────────────────────────────

/**
 * Truncates daily candles to end at the last trading day STRICTLY BEFORE
 * `gameDate`, and caps the history length.
 *
 * This is the safety property of the whole feature, so it lives in a pure
 * function with tests rather than inside the fetch path. A candle dated on the
 * game day is the result — its close versus its open is exactly what the player
 * is being asked to predict. Anything at or after `gameDate` must never reach a
 * practice player.
 *
 * Exported for testing.
 */
export function truncateCandlesBeforeGameDate<T extends { time: number }>(
  candles: T[],
  gameDate: string,
  maxCandles = 400
): T[] {
  // Midnight UTC on the game date; candle times are unix seconds.
  const cutoff = Math.floor(Date.parse(`${gameDate}T00:00:00Z`) / 1000);
  if (!Number.isFinite(cutoff)) return [];
  const kept = candles
    .filter((c) => Number.isFinite(c.time) && c.time < cutoff)
    .sort((a, b) => a.time - b.time);
  return kept.slice(-maxCandles);
}

/** YYYY-MM-DD of the last candle, or null when there are none. */
export function candlesAsOf(candles: { time: number }[]): string | null {
  if (candles.length === 0) return null;
  return new Date(candles[candles.length - 1].time * 1000).toISOString().slice(0, 10);
}

export async function saveChartSnapshot(gameId: number, snapshot: ChartSnapshot) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(gameResearch)
    .set({ chartSnapshot: snapshot })
    .where(eq(gameResearch.gameId, gameId));
}

export async function getChartSnapshot(gameId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ chartSnapshot: gameResearch.chartSnapshot })
    .from(gameResearch)
    .where(eq(gameResearch.gameId, gameId))
    .limit(1);
  return rows[0]?.chartSnapshot ?? null;
}

// ─── Gut vs Research ─────────────────────────────────────────────────────────
/**
 * Every published game this player made a final pick in, with what they
 * picked and what won. Feeds computeGutVsResearch (shared/insight.ts).
 */
export async function getPlayerPickOutcomes(userId: number): Promise<PickOutcome[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      gameDate: dailyGames.gameDate,
      sector: dailyGames.sector,
      gut: playerPicks.gutSelection,
      final: playerPicks.finalSelection,
      winner: dailyGames.winner,
    })
    .from(playerPicks)
    .innerJoin(dailyGames, eq(playerPicks.gameId, dailyGames.id))
    .where(and(eq(playerPicks.userId, userId), eq(dailyGames.status, "result_published")))
    .orderBy(asc(dailyGames.gameDate));
  return rows.map((r) => ({
    gameDate: r.gameDate,
    sector: r.sector ?? null,
    gut: (r.gut as "A" | "B" | null) ?? null,
    final: (r.final as "A" | "B" | null) ?? null,
    winner: (r.winner as "A" | "B" | null) ?? null,
  }));
}

// ─── Magic link supersession ─────────────────────────────────────────────────
/**
 * The newest game date a magic link of this purpose could have been issued
 * for. A "play" link invites to a game that has been activated (active, then
 * locked, then published); a "result" link points at a published result. A
 * link whose own date is older than this has been replaced by a newer email.
 * Drafts and cancelled games never had emails, so they don't count.
 */
export async function getLatestGameDateForPurpose(purpose: "play" | "result"): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const statuses =
    purpose === "play"
      ? (["active", "locked", "result_published"] as const)
      : (["result_published"] as const);
  const rows = await db
    .select({ gameDate: dailyGames.gameDate })
    .from(dailyGames)
    .where(inArray(dailyGames.status, [...statuses]))
    .orderBy(desc(dailyGames.gameDate))
    .limit(1);
  return rows[0]?.gameDate ?? null;
}

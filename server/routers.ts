import { sanitizeAiStrings } from "./aiText";
import { TRPCError } from "@trpc/server";
import type Anthropic from "@anthropic-ai/sdk";
import {
  calculateScore,
  calculateScoreV2,
  objectiveSideForMetric,
  classifyDay,
  checkLockout,
  computeNewStreak,
  isQualified,
  shuffleOptionsForGame,
  computeProjectedRank,
  settleFromPrices,
} from "./scoring";
import { hashEndpoint, type PushPayload } from "./push";
import { isMilestone, milestoneRecords, nextMilestone, splitByMilestone } from "@shared/milestones";
import { claimPushTest } from "./pushTestLimit";
import { buildUnsubscribeUrl } from "./unsubscribe";
import {
  broadcastEmail,
  buildFeedbackEmail,
  buildGameAvailableEmail,
  buildMissedGameEmail,
  buildResultPublishedEmail,
  FEEDBACK_ADDRESS,
  sendEmail,
} from "./email";
import { z } from "zod";
import { COOKIE_NAME, PRICE_TREND_LABEL } from "@shared/const";
import { valuesForMetric, validateHighlightedMetrics, resolveMetricNotes, scorePracticeV2, type MetricRow } from "./highlightedMetrics";
import { chooseHighlightsForGame, usableMetricLabels } from "./_core/backfillHighlights";
import { newRunId, recordAiRun, recordAiTurn, type AiRunContext } from "./_core/aiUsage";
import { currentSeasonKey, seasonLabel, seasonWindow } from "@shared/leaderboard";
import { computeGutVsResearch, describeGutVsResearch } from "@shared/insight";
import type { Candle } from "../drizzle/schema";
import { createMagicLink as createMagicLinkShared } from "./_core/magicLink";
import { ENV } from "./_core/env";
import { getSessionCookieOptions } from "./_core/cookies";
import { getClerkClient } from "./_core/context";
import { systemRouter } from "./_core/systemRouter";
import { referralRouter } from "./referralRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { isCurationRunInFlight, runDailyCuration } from "./_core/curationAgent";
import {
  computeAndStoreCommunityStats,
  createGame,
  createOrReviveGame,
  eraseUserPersonalData,
  getAllUsers,
  getAvailablePracticeGames,
  getPlayersForAdmin,
  getPracticePick,
  getPracticeStats,
  countPublishedGames,
  upsertPracticePick,
  getAuditLog,
  getCommunityStats,
  getGameById,
  getPublishedGameBySlug,
  listRelatedPublishedGames,
  listPublishedGamesForBackfill,
  getLeaderboard,
  getLeaderboardStatForUser,
  getProvisionalLeaderboard,
  getUserById,
  getPicksForGame,
  getPlayerPick,
  getPlayerScoreForGame,
  getPlayerScoreHistory,
  getResearchByGameId,
  getActiveOrUpcomingGame,
  getStreakForUser,
  getTodayGame,
  getQueuedGameAfter,
  getValidationQuestion,
  initStreakForUser,
  insertDailyScore,
  listGames,
  listPublishedGames,
  lockPicksForGame,
  setAwayStatus,
  snapshotResearch,
  saveChartSnapshot,
  getChartSnapshot,
  truncateCandlesBeforeGameDate,
  candlesAsOf,
  submitValidationAnswer,
  updateGame,
  updateStreak,
  updateWinLoseStreak,
  upsertFinalSelection,
  upsertGutSelection,
  upsertLeaderboardStat,
  getGamesPlayedByUsers,
  updateUserProfile,
  upsertResearch,
  upsertResearchWithMetrics,
  upsertValidationQuestion,
  writeAuditLog,
  getMetricExplanation,
  upsertMetricExplanation,
  isKnownMetricLabel,
  countPublishedGameDaysBetween,
  recordOutboundClick,
  getOutboundClickStats,
  recordMarketVote,
  getMarketVoteStats,
  getAiUsageRowsSince,
  getVendorCostRows,
  upsertVendorCost,
  deleteVendorCost,
  getStagedDraftGameAfter,
  getOwnerPlayerRows,
  getPickActivityByUser,
  getPushSubscriptionUserIds,
  getIosPushUserIds,
  countPicksForGame,
  countEnrolledReferralCodes,
  getChannelCodeRows,
  getGuestFunnelRows,
  getReferralCodeLabels,
  getChannelSignups,
  getPickGamesForUsers,
  countReferralEventsSince,
  countLessonsCompletedSince,
  countPracticePicksSince,
  getLessonProgressForUser,
  markLessonComplete,
  getSeasonStandings,
  getSeasonKeys,
  getPlayerPickOutcomes,
  publicPlayerName,
} from "./db";
import { ALL_LESSON_IDS } from "@shared/lessonIds";
import { aiCostByMonth, groupVendorCosts, monthKey, summarizeTurns } from "@shared/aiUsage";
import { vendorCostInputSchema } from "@shared/vendorCostSchema";
import {
  CHANNEL_LABEL_MAX,
  CHANNEL_LABEL_MIN,
  etDateString,
  nextCronOccurrences,
  normalizeChannelLabel,
  summarizeChannels,
  summarizePipeline,
  summarizePlayers,
} from "@shared/ownerDashboard";
import { buildReferralUrl, createChannelCode } from "./referral";
import { summarizeGuestFunnel } from "@shared/guestFunnel";
import { pingIndexNow } from "./_core/indexNow";
import { archivePath } from "@shared/slugs";
import { closeCallText, isDeadHeat, marginText } from "@shared/settlement";
import {
  MARKET_CODES,
  MAX_MARKET_PICKS,
  normalizeMarketPicks,
  resolveVoterKey,
} from "@shared/markets";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Returns today's date string in YYYY-MM-DD (UTC). */
function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Admin guard middleware */
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Admin access required" });
  }
  return next({ ctx });
});

/**
 * Owner guard (references/owner-dashboard-spec.md §4). The gate is the owner's
 * ACCOUNT (OWNER_USER_ID, a users.id), never the admin role: an admin who is not
 * the owner is refused like anyone else. Unset means nobody is the owner, never
 * "everyone is". ENV is read on every call so a test can set it.
 */
const ownerProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!ENV.ownerUserId || ctx.user.id !== ENV.ownerUserId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Owner access required" });
  }
  return next({ ctx });
});

/** Server-side lockout check: throws if the game is locked or past deadline */
async function assertNotLocked(gameId: number) {
  const game = await getGameById(gameId);
  if (!game) throw new TRPCError({ code: "NOT_FOUND", message: "Game not found" });
  const lockoutDate = game.lockoutAt ? new Date(game.lockoutAt) : null;
  const check = checkLockout(game.status, lockoutDate, new Date());
  if (!check.allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: check.reason ?? "Game is locked" });
  }
  return game;
}

// calculateScore, checkLockout, computeNewStreak imported from ./scoring
let backfillInFlight = false; // admin.backfillHighlights guard
const backfillFailedGameIds = new Set<number>(); // games Mo failed on this process; sent to the back of the queue

// ─── Games Router ─────────────────────────────────────────────────────────────

/**
 * Mo's Four Metrics explainer: the pre-game notes and the post-game debrief are
 * players' to see only once the result is published. Before that both come back
 * null (like dayKind and the perfs), so nothing about Mo's reasoning is in the
 * network tab on the game page.
 */
export function withholdMetricReasons<T extends { status: string; highlightedMetricNotes?: unknown; highlightedMetricDebrief?: unknown }>(game: T): T {
  if (game.status === "result_published") return game;
  return { ...game, highlightedMetricNotes: null, highlightedMetricDebrief: null };
}

const gamesRouter = router({
  getToday: publicProcedure.query(async () => {
    // Returns the nearest active/locked game — allows game to be visible
    // from the afternoon before trading day through to lockout
    const game = await getActiveOrUpcomingGame();
    if (!game) return null;
    return withholdMetricReasons(game);
  }),

  getById: publicProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.id);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      return withholdMetricReasons(game);
    }),

  // Archive pages are addressed by descriptive slug (shared/slugs.ts).
  getBySlug: publicProcedure
    .input(z.object({ slug: z.string().max(120) }))
    .query(async ({ input }) => {
      const game = await getPublishedGameBySlug(input.slug);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      return withholdMetricReasons(game);
    }),

  // "More matchups" under an archive page. Published games only.
  getRelated: publicProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published") return [];
      return listRelatedPublishedGames(game.id, game.sector ?? null, 4);
    }),

  getResearch: publicProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      // For archived games, return the immutable snapshot
      const research = await getResearchByGameId(input.gameId);
      if (!research) return null;
      // researchMetrics is stored as an array of {label, value} objects; convert to a plain record
      const rawMetrics = (research.researchMetrics ?? []) as Array<{ label: string; value: string }>;
      const metrics: Record<string, string> = Object.fromEntries(rawMetrics.map((m) => [m.label, m.value]));
      if (game.status === "result_published" && research.researchSnapshot) {
        return {
          content: research.researchSnapshot,
          researchSummary: research.researchSummary ?? null,
          isSnapshot: true,
          metrics,
          hindsightSpotlight: game.hindsightSpotlight ?? null,
          winner: game.winner ?? null,
          winnerName: game.winner === "A" ? game.companyAName : game.winner === "B" ? game.companyBName : null,
          // The candles a live player saw on game day, so the archive page can
          // show the same chart the game did. Published games only: the
          // snapshot is taken at close, and there is no outcome left to leak.
          chartSnapshot: research.chartSnapshot ?? null,
        };
      }
      return { content: research.content, researchSummary: research.researchSummary ?? null, isSnapshot: false, metrics, hindsightSpotlight: null, winner: null, winnerName: null, chartSnapshot: null };
    }),

  getValidationQuestion: publicProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      // Only expose question when game is active; hide correct answer until published
      const q = await getValidationQuestion(input.gameId);
      if (!q) return null;
      const isPublished = game.status === "result_published";
      return {
        id: q.id,
        questionType: q.questionType,
        questionText: q.questionText,
        // Shuffled per game: the agent reliably writes the correct answer
        // first, which let a player score the validation component without
        // reading anything. Scoring compares text, not index, so reordering is
        // safe; the seed is the game id so the order never changes mid-answer.
        options: Array.isArray(q.options)
          ? shuffleOptionsForGame(q.options, input.gameId)
          : q.options,
        // Only reveal correct answer after result is published
        correctAnswer: isPublished ? q.correctAnswer : undefined,
      };
    }),

  /**
   * Guest play: right/wrong for a signed-out visitor's quiz answer, straight
   * away (Paul, 2026-10-05: the guest game should be complete). Returns only
   * isCorrect, never the correct answer, and only while the game is open.
   * Known trade-off: anyone can probe it, so a determined player could learn
   * the answer before answering on an account. Accepted for a free game with
   * no prizes; the answer-time component still rewards answering first-hand.
   */
  checkGuestAnswer: publicProcedure
    .input(z.object({ gameId: z.number(), answer: z.string().min(1).max(256) }))
    .mutation(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game || (game.status !== "active" && game.status !== "locked")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "This game is closed" });
      }
      const q = await getValidationQuestion(input.gameId);
      if (!q) throw new TRPCError({ code: "NOT_FOUND", message: "No question for this game" });
      return { isCorrect: q.correctAnswer === input.answer };
    }),

  list: publicProcedure
    .input(z.object({ limit: z.number().min(1).max(50).default(20), offset: z.number().default(0) }))
    .query(async ({ input }) => {
      return listGames(input.limit, input.offset);
    }),

  listArchive: publicProcedure
    .input(z.object({ limit: z.number().min(1).max(50).default(20), offset: z.number().default(0) }))
    .query(async ({ input }) => {
      return listPublishedGames(input.limit, input.offset);
    }),

  getCommunityStats: publicProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published") return null;
      const stats = await getCommunityStats(input.gameId);
      return stats ?? null;
    }),

  // Fire-and-forget analytics: records a click on a daily-matchup source-article
  // link so we can report how much traffic Munymo sends publishers. Public so
  // logged-out visitors count too; attributes to ctx.user when signed in.
  recordOutboundClick: publicProcedure
    .input(
      z.object({
        gameId: z.number().optional(),
        publisher: z.string().max(128).optional(),
        sourceUrl: z.string().max(2048).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await recordOutboundClick({
        gameId: input.gameId ?? null,
        userId: ctx.user?.id ?? null,
        publisher: input.publisher ?? null,
        sourceUrl: input.sourceUrl ?? null,
      });
      return { ok: true };
    }),
});

// ─── Picks Router ─────────────────────────────────────────────────────────────

const picksRouter = router({
  getMyPick: protectedProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ ctx, input }) => {
      const pick = await getPlayerPick(ctx.user.id, input.gameId);
      return pick ?? null;
    }),

  submitGut: protectedProcedure
    .input(z.object({ gameId: z.number(), selection: z.enum(["A", "B"]) }))
    .mutation(async ({ ctx, input }) => {
      const game = await assertNotLocked(input.gameId);
      if (game.status !== "active") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Game is not active" });
      }
      // Cannot change Gut Selection once Final Selection is submitted
      const existing = await getPlayerPick(ctx.user.id, input.gameId);
      if (existing?.finalSelection) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Gut Selection cannot be changed after Final Selection is submitted",
        });
      }
      await upsertGutSelection(ctx.user.id, input.gameId, input.selection);
      await initStreakForUser(ctx.user.id);
      return { success: true };
    }),

  submitFinal: protectedProcedure
    .input(
      z.object({
        gameId: z.number(),
        selection: z.enum(["A", "B"]),
        // Scoring v2 — optional in the schema (legacy games, guest replay),
        // required below when the game has highlightedMetrics.
        reasonMetric: z.string().max(64).optional(),
        reasonSide: z.enum(["A", "B"]).optional(),
        confidence: z.enum(["tossup", "leaning", "confident"]).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const game = await assertNotLocked(input.gameId);
      if (game.status !== "active") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Game is not active" });
      }
      // Scoring v2 validation applies only when the game has highlighted metrics.
      const highlighted = game.highlightedMetrics;
      let v2: { reasonMetric: string; reasonSide: "A" | "B"; confidence: "tossup" | "leaning" | "confident" } | undefined;
      if (highlighted && highlighted.length > 0) {
        if (!input.reasonMetric || !input.reasonSide || !input.confidence) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Pick your reason (a highlighted metric and the company it favors) and your confidence before locking in",
          });
        }
        const chosen = highlighted.find((m) => m.toLowerCase() === input.reasonMetric!.trim().toLowerCase());
        if (!chosen) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Your reason must be one of today's highlighted metrics" });
        }
        v2 = { reasonMetric: chosen, reasonSide: input.reasonSide, confidence: input.confidence };
      }
      // Must have submitted a Gut Selection first
      const existing = await getPlayerPick(ctx.user.id, input.gameId);
      if (!existing?.gutSelection) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You must submit a Gut Selection before your Final Selection",
        });
      }
      // Store final selection without validation answer (submitted separately via timed modal)
      await upsertFinalSelection(ctx.user.id, input.gameId, input.selection, v2);
      return { success: true };
    }),

  /** Submit validation answer separately after the timed modal flow */
  submitValidation: protectedProcedure
    .input(
      z.object({
        gameId: z.number(),
        answer: z.string().min(1),
        answerTimeMs: z.number().int().min(0),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND", message: "Game not found" });
      if (game.status === "result_published" || game.status === "cancelled") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Game is already closed" });
      }
      const existing = await getPlayerPick(ctx.user.id, input.gameId);
      if (!existing?.finalSelection) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You must submit your Final Selection before answering the validation question",
        });
      }
      if (existing.validationAnswer && existing.validationAnswer !== "") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Validation question already answered — no second chances",
        });
      }
      // Clamp implausible timing — no human answers in under 300ms (code-only guard)
      const sanitisedTimeMs = input.answerTimeMs < 300 ? 0 : input.answerTimeMs;
      await submitValidationAnswer(ctx.user.id, input.gameId, input.answer, sanitisedTimeMs);
      // Return isCorrect only — correctAnswer is not revealed until result_published
      const question = await getValidationQuestion(input.gameId);
      const isCorrect = question?.correctAnswer === input.answer;
      return { success: true, isCorrect };
    }),
});

// ─── Scores Router ────────────────────────────────────────────────────────────

const scoresRouter = router({
  getMyScoreForGame: protectedProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ ctx, input }) => {
      const score = await getPlayerScoreForGame(ctx.user.id, input.gameId);
      return score ?? null;
    }),

  getMyHistory: protectedProcedure.query(async ({ ctx }) => {
    return getPlayerScoreHistory(ctx.user.id);
  }),

  getMyLeaderboardStat: protectedProcedure.query(async ({ ctx }) => {
    const stat = await getLeaderboardStatForUser(ctx.user.id);
    return stat ?? null;
  }),
});

// ─── Leaderboard Router ───────────────────────────────────────────────────────

// ─── Practice Router (archived games) ─────────────────────────────────────────

/**
 * Scores one finished practice play. Shared by the signed-in flow (which stores
 * the result on the practice row) and guest practice (which stores nothing).
 */
async function scorePracticePlay(
  game: NonNullable<Awaited<ReturnType<typeof getGameById>>>,
  pick: {
    finalSelection: "A" | "B";
    reasonMetric?: string | null;
    reasonSide?: "A" | "B" | null;
    confidence?: "tossup" | "leaning" | "confident" | null;
  },
  answer: string,
  answerTimeMs: number | null
) {
  const question = await getValidationQuestion(game.id);
  const isV2 = !!(game.highlightedMetrics && game.highlightedMetrics.length > 0);
  // A dead heat credits every pick, in practice as in the live game.
  const practiceWinner = isDeadHeat(game) ? pick.finalSelection : game.winner!;
  const dayKind =
    game.dayKind ??
    (game.companyAPerf != null && game.companyBPerf != null
      ? classifyDay(Number(game.companyAPerf), Number(game.companyBPerf))
      : null);
  const margin =
    game.companyAPerf != null && game.companyBPerf != null
      ? Math.abs(Number(game.companyAPerf) - Number(game.companyBPerf))
      : null;

  let breakdown: {
    predictionScore: number;
    reasonScore: number | null;
    confidenceScore: number | null;
    validationScore: number;
    totalScore: number;
  };
  if (isV2) {
    // v2 plays always carry reason/confidence (submitFinal enforces it).
    const research = await getResearchByGameId(game.id);
    const rows = (research?.metricsSnapshot ?? research?.researchMetrics ?? []) as MetricRow[];
    breakdown = scorePracticeV2({
      finalSelection: pick.finalSelection,
      winner: practiceWinner,
      reasonMetric: pick.reasonMetric ?? null,
      reasonSide: pick.reasonSide ?? null,
      confidence: pick.confidence ?? null,
      validationAnswer: answer,
      correctAnswer: question?.correctAnswer ?? "",
      metricRows: rows,
      tickerA: game.companyATicker,
      tickerB: game.companyBTicker,
    });
  } else {
    const scored = calculateScore(
      pick.finalSelection,
      practiceWinner,
      answer,
      question?.correctAnswer ?? "",
      answerTimeMs
    );
    breakdown = {
      predictionScore: scored.predictionScore,
      reasonScore: null,
      confidenceScore: null,
      validationScore: scored.validationScore,
      totalScore: scored.dailyScore,
    };
  }
  return { breakdown, isV2, dayKind, margin, question };
}

/** What a finished practice play reveals, signed in or not. */
function practiceReveal(
  game: NonNullable<Awaited<ReturnType<typeof getGameById>>>,
  scored: Awaited<ReturnType<typeof scorePracticePlay>>
) {
  return {
    ...scored.breakdown,
    isV2: scored.isV2,
    // legacy field kept for the old client result card
    dailyScore: scored.breakdown.totalScore,
    dayKind: scored.dayKind,
    margin: scored.margin,
    winner: game.winner!,
    correctAnswer: scored.question?.correctAnswer ?? null,
    companyAPerf: game.companyAPerf,
    companyBPerf: game.companyBPerf,
    closeCallNote: closeCallText(game),
    marginText: marginText(game),
    gameDate: game.gameDate,
  };
}

/**
 * How many of the newest archived games guest practice leaves out. The /game
 * page shows a signed-out visitor "Yesterday's result", so the most recent
 * matchups are ones whose answer they may have just seen.
 */
const GUEST_PRACTICE_SKIP_NEWEST = 2;
const GUEST_PRACTICE_LIST_SIZE = 6;

/**
 * One archived game for practice, with everything that gives away the result
 * withheld until `finished`.
 */
async function blindPracticePayload(
  game: NonNullable<Awaited<ReturnType<typeof getGameById>>>,
  finished: boolean
) {
  const research = await getResearchByGameId(game.id);
  return {
    id: game.id,
    companyAName: game.companyAName,
    companyATicker: game.companyATicker,
    companyBName: game.companyBName,
    companyBTicker: game.companyBTicker,
    sector: game.sector,
    pairingRationale: game.pairingRationale,
    // Summary AND full analysis, as separate fields — practice has to give
    // the player the same basis for a decision as the live game does, or
    // it isn't rehearsing the real thing. Snapshot is preferred over the
    // live row: it's the copy frozen at publish time, so an archived game
    // shows the research as it stood on the day.
    researchSummary: research?.researchSummary ?? null,
    researchContent: research?.researchSnapshot ?? research?.content ?? null,
    researchMetrics: research?.metricsSnapshot ?? research?.researchMetrics ?? null,
    // Scoring v2: non-null means this practice play uses the v2 flow.
    highlightedMetrics: game.highlightedMetrics ?? null,
    // Day kind derives from the perfs but is only a label ("coin_toss" /
    // "clear" / "decisive"); withheld until finished like the perfs.
    dayKind: finished
      ? game.dayKind ??
        (game.companyAPerf != null && game.companyBPerf != null
          ? classifyDay(Number(game.companyAPerf), Number(game.companyBPerf))
          : null)
      : null,
    // Frozen daily candles ending the day BEFORE the game — see
    // truncateCandlesBeforeGameDate. Null for games published before chart
    // snapshotting existed, or where capture failed; the UI hides the chart
    // buttons rather than falling back to LIVE prices, which would show
    // today's market and give away the result.
    chartSnapshot: research?.chartSnapshot ?? null,

    // Withheld until finished — each of these gives away the result, and
    // the date makes it searchable.
    gameDate: finished ? game.gameDate : null,
    winner: finished ? game.winner : null,
    companyAPerf: finished ? game.companyAPerf : null,
    companyBPerf: finished ? game.companyBPerf : null,
    sourceUrl: finished ? game.sourceUrl : null,
    sourceTitle: finished ? game.sourceTitle : null,
    sourcePublisher: finished ? game.sourcePublisher : null,

  };
}

/**
 * Practising archived games. Completely separate from the live game routers,
 * and from `player_picks`, so practice can never reach the ranked leaderboard,
 * streaks, or daily_scores.
 *
 * Blind-play rules enforced here, not in the client: the outcome of an archived
 * matchup already exists, so winner, both percentage moves, the game DATE and
 * the dated source article are all withheld until the player finishes. Hiding
 * them client-side would be no protection at all — the payload would still
 * carry the answer.
 */
const practiceRouter = router({
  /** Archived games this player hasn't practised yet. No outcome data. */
  available: protectedProcedure.query(async ({ ctx }) => {
    const [games, total, stats] = await Promise.all([
      getAvailablePracticeGames(ctx.user.id),
      countPublishedGames(),
      getPracticeStats(ctx.user.id),
    ]);
    return { games, totalArchive: total, practised: stats.gamesPlayed };
  }),

  /**
   * One archived game, with the answer stripped out unless this player has
   * already completed it.
   */
  getGame: protectedProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published") {
        throw new TRPCError({ code: "NOT_FOUND", message: "Not an archived game" });
      }

      const pick = await getPracticePick(ctx.user.id, input.gameId);
      return { ...(await blindPracticePayload(game, Boolean(pick?.completedAt))), pick: pick ?? null };
    }),

  /**
   * Guest practice (2026-12-08): a signed-out visitor plays a past matchup end
   * to end and is scored at once. Nothing is stored. The same blind payload as
   * the signed-in game; the outcome only comes back from guestScore.
   */
  guestAvailable: publicProcedure.query(async () => {
    const games = await getAvailablePracticeGames(0, GUEST_PRACTICE_SKIP_NEWEST + GUEST_PRACTICE_LIST_SIZE);
    return { games: games.slice(GUEST_PRACTICE_SKIP_NEWEST) };
  }),

  guestGame: publicProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published") {
        throw new TRPCError({ code: "NOT_FOUND", message: "Not an archived game" });
      }
      return { ...(await blindPracticePayload(game, false)), pick: null };
    }),

  guestScore: publicProcedure
    .input(
      z.object({
        gameId: z.number(),
        selection: z.enum(["A", "B"]),
        reasonMetric: z.string().max(64).optional(),
        reasonSide: z.enum(["A", "B"]).optional(),
        confidence: z.enum(["tossup", "leaning", "confident"]).optional(),
        answer: z.string().max(256),
      })
    )
    .mutation(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published" || !game.winner) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Not a scoreable archived game" });
      }
      const highlighted = game.highlightedMetrics;
      let reasonMetric: string | null = null;
      if (highlighted && highlighted.length > 0) {
        if (!input.reasonMetric || !input.reasonSide || !input.confidence) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Pick your reason and your confidence first" });
        }
        reasonMetric = highlighted.find((m) => m.toLowerCase() === input.reasonMetric!.trim().toLowerCase()) ?? null;
        if (!reasonMetric) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Your reason must be one of the highlighted metrics" });
        }
      }
      const scored = await scorePracticePlay(
        game,
        {
          finalSelection: input.selection,
          reasonMetric,
          reasonSide: input.reasonSide ?? null,
          confidence: input.confidence ?? null,
        },
        input.answer,
        null
      );
      return practiceReveal(game, scored);
    }),

  submitGut: protectedProcedure
    .input(z.object({ gameId: z.number(), selection: z.enum(["A", "B"]) }))
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published") {
        throw new TRPCError({ code: "NOT_FOUND", message: "Not an archived game" });
      }
      const existing = await getPracticePick(ctx.user.id, input.gameId);
      if (existing?.completedAt) {
        throw new TRPCError({ code: "CONFLICT", message: "Already practised this game" });
      }
      if (existing?.gutSelection) {
        throw new TRPCError({ code: "CONFLICT", message: "Gut selection already made" });
      }
      await upsertPracticePick(ctx.user.id, input.gameId, {
        gutSelection: input.selection,
        gutSubmittedAt: new Date(),
      });
      return { success: true };
    }),

  submitFinal: protectedProcedure
    .input(
      z.object({
        gameId: z.number(),
        selection: z.enum(["A", "B"]),
        // Scoring v2 — required below when the game has highlightedMetrics.
        reasonMetric: z.string().max(64).optional(),
        reasonSide: z.enum(["A", "B"]).optional(),
        confidence: z.enum(["tossup", "leaning", "confident"]).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published") {
        throw new TRPCError({ code: "NOT_FOUND", message: "Not an archived game" });
      }
      const pick = await getPracticePick(ctx.user.id, input.gameId);
      if (!pick?.gutSelection) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Make a gut selection first" });
      }
      if (pick.completedAt) {
        throw new TRPCError({ code: "CONFLICT", message: "Already practised this game" });
      }
      const highlighted = game.highlightedMetrics;
      let v2: { reasonMetric: string; reasonSide: "A" | "B"; confidence: "tossup" | "leaning" | "confident" } | undefined;
      if (highlighted && highlighted.length > 0) {
        if (!input.reasonMetric || !input.reasonSide || !input.confidence) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Pick your reason (a highlighted metric and the company it favors) and your confidence before locking in",
          });
        }
        const chosen = highlighted.find((m) => m.toLowerCase() === input.reasonMetric!.trim().toLowerCase());
        if (!chosen) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Your reason must be one of today's highlighted metrics" });
        }
        v2 = { reasonMetric: chosen, reasonSide: input.reasonSide, confidence: input.confidence };
      }
      await upsertPracticePick(ctx.user.id, input.gameId, {
        finalSelection: input.selection,
        finalSubmittedAt: new Date(),
        ...(v2 ?? {}),
      });
      return { success: true };
    }),

  /**
   * Answers the validation question, scores the play, and reveals the result.
   *
   * Scoring uses the same calculateScore as live play — the 80/20 model is the
   * point of practice — but the score lands on the practice row only.
   */
  submitValidation: protectedProcedure
    .input(
      z.object({
        gameId: z.number(),
        answer: z.string().max(256),
        answerTimeMs: z.number().int().min(0).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game || game.status !== "result_published" || !game.winner) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Not a scoreable archived game" });
      }
      const pick = await getPracticePick(ctx.user.id, input.gameId);
      if (!pick?.finalSelection) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Make a final selection first" });
      }
      if (pick.completedAt) {
        throw new TRPCError({ code: "CONFLICT", message: "Already practised this game" });
      }

      const { breakdown, isV2, dayKind, margin, question } = await scorePracticePlay(
        game,
        {
          finalSelection: pick.finalSelection,
          reasonMetric: pick.reasonMetric,
          reasonSide: pick.reasonSide,
          confidence: pick.confidence,
        },
        input.answer,
        input.answerTimeMs ?? null
      );

      await upsertPracticePick(ctx.user.id, input.gameId, {
        validationAnswer: input.answer,
        validationAnswerTimeMs: input.answerTimeMs ?? null,
        validationSubmittedAt: new Date(),
        predictionScore: breakdown.predictionScore,
        validationScore: breakdown.validationScore,
        ...(isV2 ? { reasonScore: breakdown.reasonScore, confidenceScore: breakdown.confidenceScore } : {}),
        totalScore: breakdown.totalScore,
        completedAt: new Date(),
      });

      return practiceReveal(game, { breakdown, isV2, dayKind, margin, question });
    }),

  /**
   * The player's practice record, plus where that average WOULD sit on the live
   * leaderboard.
   *
   * Reported as a hypothetical and never written anywhere: practice averages
   * run higher than live ones because the outcome already exists and the
   * research can be re-read at leisure. The client states that alongside the
   * number so a player isn't set up to be deflated by their first real ranking.
   */
  stats: protectedProcedure.query(async ({ ctx }) => {
    const stats = await getPracticeStats(ctx.user.id);
    const leaderboard = await getLeaderboard();

    const projectedRank = computeProjectedRank(
      stats.averageScore,
      leaderboard.map((e) => parseFloat(e.averageDailyScore)),
      stats.gamesPlayed
    );

    return {
      ...stats,
      projectedRank,
      liveBoardSize: leaderboard.length,
    };
  }),
});

// ─── Milestone pushes (references/milestones-spec-2026-12-21.md) ─────────────

/** Never lets a stats lookup cost anyone their notification. */
async function gamesPlayedOrNone(userIds: number[], scoredSince?: Date): Promise<Map<number, number>> {
  try {
    return await getGamesPlayedByUsers(userIds, scoredSince);
  } catch (err) {
    console.warn("[Milestones] games-played lookup failed; sending generic notifications:", err);
    return new Map();
  }
}

/**
 * The "Today is your Nth game" wording goes only to players scored in the last
 * week. Without this, someone who stopped at 9, 24 or 99 games would get it
 * every morning for good.
 */
const recentlyActive = () => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

/**
 * One push audience, sent as the generic payload plus one payload per milestone
 * so nobody receives two. Everyone reached is added to `reached` as it goes,
 * which is what keeps the push-first, email-fallback rule intact.
 */
async function sendPushWithMilestones({ userIds, gamesPlayed, offset, generic, forMilestone, reached }: {
  userIds: number[];
  gamesPlayed: ReadonlyMap<number, number>;
  /** 1 when the game being announced is not scored yet. */
  offset: 0 | 1;
  generic: PushPayload;
  forMilestone: (n: number) => Pick<PushPayload, "title" | "body" | "url">;
  reached: Set<number>;
}) {
  const { sendPushToUsers } = await import("./push");
  const split = splitByMilestone(userIds, gamesPlayed, offset);
  const totals = { sent: 0, expired: 0, errors: 0 };
  const send = async (ids: number[], payload: PushPayload) => {
    const result = await sendPushToUsers(ids, payload);
    totals.sent += result.sent;
    totals.expired += result.expired;
    totals.errors += result.errors;
    for (const id of result.reachedUserIds) reached.add(id);
  };
  await send(split.generic, generic);
  for (const [n, ids] of Array.from(split.milestones)) {
    try {
      // Same tag as the generic push, so the two can never stack on a device.
      await send(ids, { ...generic, ...forMilestone(n) });
    } catch (err) {
      console.warn(`[Push] Milestone ${n} notification failed:`, err);
    }
  }
  return totals;
}

const leaderboardRouter = router({
  get: publicProcedure.query(async () => {
    return getLeaderboard();
  }),
  getProvisional: publicProcedure.query(async () => {
    return getProvisionalLeaderboard();
  }),
  /**
   * The season board: one calendar month of game dates, ranked by total
   * points. See references/leaderboard-seasons-spec.md. Defaults to the
   * season in progress; any past season with published games can be asked for.
   */
  season: publicProcedure
    .input(z.object({ season: z.string().regex(/^\d{4}-\d{2}$/).optional() }).optional())
    .query(async ({ input }) => {
      const current = currentSeasonKey();
      const keys = await getSeasonKeys();
      const seasons = keys.includes(current) ? keys : [current, ...keys];
      const season = input?.season ?? current;
      const { from, to } = seasonWindow(season);
      const standings = await getSeasonStandings(from, to);
      const benchmark = standings.find((s) => s.isBenchmark) ?? null;

      // Past winners, newest first. A handful of months, one query each.
      const pastSeasons: Array<{ season: string; label: string; winnerName: string | null; winnerPoints: number; players: number }> = [];
      for (const key of seasons.filter((k) => k < current)) {
        const w = seasonWindow(key);
        const rows = await getSeasonStandings(w.from, w.to);
        const top = rows.find((r) => !r.isBenchmark) ?? rows[0];
        if (!top) continue;
        pastSeasons.push({ season: key, label: seasonLabel(key), winnerName: top.userName, winnerPoints: top.points, players: rows.length });
      }

      return {
        season,
        label: seasonLabel(season),
        from,
        to,
        isCurrent: season === current,
        seasons,
        playerCount: standings.length,
        standings,
        benchmark: benchmark ? { points: benchmark.points, games: benchmark.games, average: benchmark.average } : null,
        pastSeasons,
      };
    }),
});

// ─── Streaks Router ───────────────────────────────────────────────────────────

const streaksRouter = router({
  getMyStreak: protectedProcedure.query(async ({ ctx }) => {
    const streak = await getStreakForUser(ctx.user.id);
    return streak ?? null;
  }),

  getStockChart: publicProcedure
    .input(
      z.object({
        ticker: z.string().min(1),
        range: z.enum(["1d", "5d", "1mo", "3mo", "6mo", "1y"]).default("1mo"),
      })
    )
    .query(async ({ input }) => {
      const intervalMap: Record<string, string> = {
        "1d": "5m",
        "5d": "1h",
        "1mo": "1d",
        "3mo": "1d",
        "6mo": "1wk",
        "1y": "1wk",
      };
      const interval = intervalMap[input.range] ?? "1d";
      try {
        return await fetchYahooOHLCV(input.ticker, input.range, interval);
      } catch (err) {
        throw new TRPCError({ code: "BAD_REQUEST", message: String(err) });
      }
    }),
});

// ─── Stock Chart Proxy ───────────────────────────────────────────────────────
// Fetches OHLCV candlestick data server-side to avoid CORS. Yahoo Finance is
// tried first on both its query hosts with a real browser identity, but Yahoo
// hard-blocks datacenter egress IPs like Railway's, so Twelve Data (keyed via
// TWELVE_DATA_SECRET_KEY) is the fallback that actually serves production.
// (Stooq was evaluated as a keyless fallback and rejected: its CSV endpoint
// sits behind a JavaScript proof-of-work challenge, so server-side fetches get
// HTML, never data.)
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

async function fetchYahooOHLCV(
  ticker: string,
  range: string, // "1d" | "5d" | "1mo" | "3mo" | "6mo" | "1y"
  interval: string, // "5m" | "1h" | "1d" | "1wk"
  /** Passed to the Twelve Data fallback; Yahoo derives its own bar count. */
  barsOverride?: number
) {
  const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
  let res: Response | null = null;
  let lastErr: unknown = null;
  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}&includePrePost=false`;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) break;
      lastErr = new Error(`Yahoo Finance (${host}) returned ${res.status}`);
      res = null;
    } catch (err) {
      lastErr = err;
      res = null;
    }
  }
  if (!res) {
    try {
      return await fetchTwelveDataOHLCV(ticker, range, interval, barsOverride);
    } catch (tdErr) {
      const yahooMsg = lastErr instanceof Error ? lastErr.message : String(lastErr);
      const tdMsg = tdErr instanceof Error ? tdErr.message : String(tdErr);
      throw new Error(`Yahoo: ${yahooMsg}; Twelve Data: ${tdMsg}`);
    }
  }
  const json = (await res.json()) as {
    chart: {
      result: Array<{
        timestamp: number[];
        indicators: {
          quote: Array<{
            open: (number | null)[];
            high: (number | null)[];
            low: (number | null)[];
            close: (number | null)[];
            volume: (number | null)[];
          }>;
        };
        meta: { currency: string; regularMarketPrice: number };
      }> | null;
      error: unknown;
    };
  };
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error("No data returned from Yahoo Finance");
  const { timestamp, indicators } = result;
  const q = indicators.quote[0];
  const candles = timestamp
    .map((t, i) => ({
      time: t,
      open: q.open[i],
      high: q.high[i],
      low: q.low[i],
      close: q.close[i],
      volume: q.volume[i],
    }))
    .filter((c) => c.open !== null && c.close !== null);
  return { candles, meta: result.meta };
}

// Twelve Data fallback — keyed API, friendly to datacenter IPs. Free tier is
// 800 credits/day (1 per call); the client caches responses for 5 minutes.
async function fetchTwelveDataOHLCV(
  ticker: string,
  range: string, // "1d" | "5d" | "1mo" | "3mo" | "6mo" | "1y"
  interval: string, // "5m" | "1h" | "1d" | "1wk"
  /**
   * Explicit bar count, overriding the range→size table below.
   *
   * That table assumes each range implies its usual interval — "1y" means 53
   * WEEKLY bars. The chart snapshot needs a year of DAILY bars instead, and
   * without this it silently received 53 daily bars (~2.5 months), leaving the
   * 6M and 1Y views with nothing to draw.
   */
  barsOverride?: number
) {
  if (!ENV.twelveDataApiKey) {
    throw new Error("TWELVE_DATA_SECRET_KEY not configured");
  }
  const intervalMap: Record<string, string> = { "5m": "5min", "1h": "1h", "1d": "1day", "1wk": "1week" };
  // Bars to request per range at its resolution (one session ≈ 78 five-minute
  // bars; 5d ≈ 35 hourly; the rest are daily/weekly counts + 1 for headroom)
  const sizeMap: Record<string, number> = { "1d": 78, "5d": 35, "1mo": 23, "3mo": 66, "6mo": 27, "1y": 53 };
  const tdInterval = intervalMap[interval] ?? "1day";
  const outputsize = barsOverride ?? sizeMap[range] ?? 66;
  const url =
    `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(ticker)}` +
    `&interval=${tdInterval}&outputsize=${outputsize}&timezone=UTC&order=ASC` +
    `&apikey=${encodeURIComponent(ENV.twelveDataApiKey)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Twelve Data returned ${res.status}`);
  const json = (await res.json()) as {
    status?: string;
    message?: string;
    meta?: { currency?: string };
    values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
  };
  if (json.status === "error" || !Array.isArray(json.values) || json.values.length === 0) {
    throw new Error(json.message ?? `no data for ${ticker}`);
  }
  const candles = json.values
    .map((v) => ({
      // Intraday datetimes are "YYYY-MM-DD HH:mm:ss" (UTC, per &timezone=UTC);
      // daily/weekly are bare "YYYY-MM-DD"
      time: Math.floor(
        Date.parse(v.datetime.includes(" ") ? `${v.datetime.replace(" ", "T")}Z` : `${v.datetime}T00:00:00Z`) / 1000
      ),
      open: parseFloat(v.open),
      high: parseFloat(v.high),
      low: parseFloat(v.low),
      close: parseFloat(v.close),
      volume: v.volume != null ? parseFloat(v.volume) : null,
    }))
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.open) && Number.isFinite(c.close))
    .sort((a, b) => a.time - b.time); // lightweight-charts requires ascending time
  if (candles.length === 0) throw new Error(`no usable rows for ${ticker}`);
  const lastClose = candles[candles.length - 1].close;
  return { candles, meta: { currency: json.meta?.currency ?? "USD", regularMarketPrice: lastClose } };
}

/**
 * Fetches ~1 year of DAILY candles for both tickers and stores them against the
 * game, truncated to end before the game date.
 *
 * Daily only, and never including the game day itself — see
 * truncateCandlesBeforeGameDate. A 5-minute chart of the game day would show
 * the player the answer.
 */
export async function captureChartSnapshot(gameId: number): Promise<{
  ok: boolean;
  reason?: string;
  counts?: Record<string, number>;
}> {
  const game = await getGameById(gameId);
  if (!game) return { ok: false, reason: "game not found" };

  const tickers = [game.companyATicker, game.companyBTicker].filter(Boolean) as string[];
  const series: Record<string, Candle[]> = {};
  const counts: Record<string, number> = {};

  for (const ticker of tickers) {
    // "1y" + "1d" gives roughly 250 trading days — enough to back every range
    // the practice chart offers (1mo/3mo/6mo/1y) from a single stored series.
    // ~260 trading days. Explicit, because the range→size table would give 53
    // daily bars for "1y" (it assumes 1y means weekly), which is ~2.5 months
    // and leaves the 6M/1Y practice views empty.
    const data = await fetchYahooOHLCV(ticker, "1y", "1d", 260);
    // Yahoo returns nulls for gaps (halts, missing bars). A candle missing any
    // of OHLC can't be drawn, so drop it rather than storing an unusable point.
    const clean: Candle[] = data.candles
      .filter(
        (c): c is typeof c & { open: number; high: number; low: number; close: number } =>
          Number.isFinite(c.open) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close)
      )
      .map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        ...(c.volume != null && Number.isFinite(c.volume) ? { volume: c.volume } : {}),
      }));
    const truncated = truncateCandlesBeforeGameDate(clean, game.gameDate);
    series[ticker] = truncated;
    counts[ticker] = truncated.length;
  }

  const allCandles = Object.values(series).flat();
  const asOf = candlesAsOf(allCandles.sort((a, b) => a.time - b.time));
  if (!asOf) return { ok: false, reason: "no candles before game date" };

  await saveChartSnapshot(gameId, {
    capturedAt: new Date().toISOString(),
    asOf,
    series,
  });
  return { ok: true, counts };
}

// ─── Staged-game activation validation (Phase B) ──────────────────────────────
/**
 * Validates a game referenced by endOfDay's `activateStagedGameId` before
 * it's flipped live in place of creating a new one: must exist, be `draft`,
 * and be dated after the game just closed (or after today, when nothing was
 * closed). Pure — DB access (getGameById) sits above this at the call site,
 * so this logic is directly testable without a database. Exported for tests.
 */
export function validateStagedGameActivation(
  staged: { id: number; status: string; gameDate: string } | undefined,
  queueRefDate: string
): { ok: true } | { ok: false; message: string } {
  if (!staged) {
    return { ok: false, message: "game not found." };
  }
  if (staged.status !== "draft") {
    return { ok: false, message: `game #${staged.id} is '${staged.status}', not 'draft'.` };
  }
  if (staged.gameDate <= queueRefDate) {
    return { ok: false, message: `game #${staged.id} is dated ${staged.gameDate}, not after ${queueRefDate}.` };
  }
  return { ok: true };
}

// ─── Shared close-game logic (T5) ─────────────────────────────────────────────
/**
 * Single source of truth for closing and scoring a game.
 * Called by both publishResult (admin manual) and endOfDay (cron automated).
 * Returns the scored picks so callers can send notifications.
 */
async function closeAndScoreGame(
  gameId: number,
  opts: {
    winner: "A" | "B";
    companyAPerf?: number;
    companyBPerf?: number;
    companyAStartPrice?: number;
    companyAEndPrice?: number;
    companyBStartPrice?: number;
    companyBEndPrice?: number;
    resultSummary?: string;
    hindsightSpotlight?: string;
    resultCommentary?: string;
    /** Mo's per-metric "how it played out" sentences, keyed by highlighted label. */
    highlightedMetricDebrief?: Record<string, string>;
  }
): Promise<{
  scoredPicks: Array<{ userId: number; predictionScore: number; validationScore: number; reasonScore?: number; confidenceScore?: number; totalScore: number }>;
  winner: "A" | "B";
  settlementWarnings: string[];
  /** Exact dead heat: every pick was scored as correct. */
  deadHeat: boolean;
  /** Player-facing sentence for a result whose two percentages display the same; null on ordinary days. */
  closeCallNote: string | null;
}> {
  const game = await getGameById(gameId);
  if (!game) throw new TRPCError({ code: "NOT_FOUND", message: "Game not found" });
  if (game.status === "result_published") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Result already published" });
  }
  if (game.status === "cancelled") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Cannot publish result for cancelled game" });
  }

  // 0. Settle. This is the single choke point every publish path goes through
  //    (admin.publishResult, admin.endOfDay, both curation handlers), so the
  //    open-to-close rule is applied here regardless of what the caller passed.
  //    When prices are present they win; the caller's winner/perf are only a
  //    cross-check. See settleFromPrices for why.
  const settlement = settleFromPrices({
    tickerA: game.companyATicker,
    tickerB: game.companyBTicker,
    winnerTicker: opts.winner === "A" ? game.companyATicker : game.companyBTicker,
    companyAPerf: opts.companyAPerf,
    companyBPerf: opts.companyBPerf,
    companyAStartPrice: opts.companyAStartPrice,
    companyAEndPrice: opts.companyAEndPrice,
    companyBStartPrice: opts.companyBStartPrice,
    companyBEndPrice: opts.companyBEndPrice,
  });
  if ("error" in settlement) {
    throw new TRPCError({ code: "BAD_REQUEST", message: settlement.error });
  }
  for (const w of settlement.warnings) console.warn(`[settlement] game ${gameId}: ${w}`);
  const winner = settlement.winner;
  // Dead heat (exactly equal moves): no winner, so each pick is scored against
  // itself and counts as correct. See shared/settlement.ts.
  const deadHeat = settlement.deadHeat;
  const winnerFor = (selection: "A" | "B"): "A" | "B" => (deadHeat ? selection : winner);
  const companyAPerf = settlement.companyAPerf;
  const companyBPerf = settlement.companyBPerf;

  // 1. Auto-submit: players who made a Gut Selection but no Final Selection
  //    have their gut copied to final at lockout — per founder Decision 1.
  const db = await import("./db").then((m) => m.getDb());
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  const { playerPicks: playerPicksTable } = await import("../drizzle/schema.js");
  const { sql: drizzleSql, and: drizzleAnd, eq: drizzleEq, isNull, isNotNull } = await import("drizzle-orm");
  await db.update(playerPicksTable)
    .set({ finalSelection: drizzleSql`${playerPicksTable.gutSelection}`, finalSubmittedAt: new Date() })
    .where(
      drizzleAnd(
        drizzleEq(playerPicksTable.gameId, gameId),
        isNotNull(playerPicksTable.gutSelection),
        isNull(playerPicksTable.finalSelection)
      )
    );

  // 2. Lock all picks
  await lockPicksForGame(gameId);

  // 3. Snapshot research
  await snapshotResearch(gameId);

  // 3b. Snapshot the price charts so this game can later be practised with the
  //     chart a live player would have seen. Deliberately NON-FATAL: an
  //     external market-data API must never be able to block scoring, which is
  //     the thing players are actually waiting on.
  try {
    await captureChartSnapshot(gameId);
  } catch (err) {
    console.error(`[chartSnapshot] capture failed for game ${gameId}:`, err);
  }

  // 4. Score all participants
  const question = await getValidationQuestion(gameId);
  const picks = await getPicksForGame(gameId);
  // Scoring v2 applies only to games staged with highlighted metrics; the rest
  // settle under the legacy 80/20 path exactly as before.
  const isV2 = !!(game.highlightedMetrics && game.highlightedMetrics.length > 0);
  const researchForV2 = isV2 ? await getResearchByGameId(gameId) : undefined;
  const v2MetricRows = (researchForV2?.metricsSnapshot ?? researchForV2?.researchMetrics ?? []) as MetricRow[];
  const scoredPicks: Array<{ userId: number; predictionScore: number; validationScore: number; reasonScore?: number; confidenceScore?: number; totalScore: number }> = [];

  for (const pick of picks) {
    if (!pick.finalSelection) continue;
    // Retry-safety: if this player already has a score row for this game (a
    // prior run got partway through before failing), still refresh the score
    // but skip the streak update — it already ran once and would otherwise
    // double-increment on retry.
    const alreadyScored = await getPlayerScoreForGame(pick.userId, gameId);
    let predictionScore: number;
    let validationScore: number;
    let reasonScore: number | undefined; // stays undefined for legacy games (email branches on presence)
    let confidenceScore: number | undefined;
    if (isV2) {
      let objectiveSide: "A" | "B" | null = null;
      if (pick.reasonMetric && pick.reasonMetric.toLowerCase() !== PRICE_TREND_LABEL.toLowerCase()) {
        const { valueA, valueB } = valuesForMetric(v2MetricRows, pick.reasonMetric, game.companyATicker, game.companyBTicker);
        objectiveSide = objectiveSideForMetric(pick.reasonMetric, valueA, valueB);
      }
      ({ predictionScore, validationScore, reasonScore, confidenceScore } = calculateScoreV2({
        finalSelection: pick.finalSelection,
        winner: winnerFor(pick.finalSelection),
        reasonMetric: pick.reasonMetric,
        reasonSide: pick.reasonSide,
        objectiveSide,
        confidence: pick.confidence,
        validationAnswer: pick.validationAnswer,
        correctAnswer: question?.correctAnswer ?? "",
      }));
    } else {
      ({ predictionScore, validationScore } = calculateScore(
        pick.finalSelection,
        winnerFor(pick.finalSelection),
        pick.validationAnswer,
        question?.correctAnswer ?? "",
        pick.validationAnswerTimeMs
      ));
    }
    await insertDailyScore(pick.userId, gameId, predictionScore, validationScore, reasonScore ?? 0, confidenceScore ?? 0);
    scoredPicks.push({
      userId: pick.userId,
      predictionScore,
      validationScore,
      reasonScore,
      confidenceScore,
      totalScore: predictionScore + validationScore + (reasonScore ?? 0) + (confidenceScore ?? 0),
    });

    // 5. Update leaderboard and streaks
    await upsertLeaderboardStat(pick.userId);
    if (!alreadyScored) {
      await updateStreakForPlayer(pick.userId, game.gameDate, deadHeat || pick.finalSelection === winner);
    }
  }

  // 6. Compute community stats
  await computeAndStoreCommunityStats(gameId);

  // 7. Mark game as result_published
  await updateGame(gameId, {
    status: "result_published",
    winner,
    dayKind: companyAPerf !== undefined && companyBPerf !== undefined ? classifyDay(companyAPerf, companyBPerf) : undefined,
    companyAPerf: companyAPerf !== undefined ? String(companyAPerf) : undefined,
    companyBPerf: companyBPerf !== undefined ? String(companyBPerf) : undefined,
    companyAStartPrice: opts.companyAStartPrice !== undefined ? String(opts.companyAStartPrice) : undefined,
    companyAEndPrice: opts.companyAEndPrice !== undefined ? String(opts.companyAEndPrice) : undefined,
    companyBStartPrice: opts.companyBStartPrice !== undefined ? String(opts.companyBStartPrice) : undefined,
    companyBEndPrice: opts.companyBEndPrice !== undefined ? String(opts.companyBEndPrice) : undefined,
    resultSummary: opts.resultSummary,
    hindsightSpotlight: opts.hindsightSpotlight,
    resultCommentary: opts.resultCommentary,
    // Never throws and never blocks settlement: a bad debrief just stores null.
    highlightedMetricDebrief: resolveMetricNotes(opts.highlightedMetricDebrief, game.highlightedMetrics ?? null, "settlement"),
    publishedAt: new Date(),
  });

  // 8. Announce the new archive page to Bing (IndexNow). Fire-and-forget.
  // Looked up after the write so the URL uses the published row; never awaited,
  // so a lookup failure can't fail a settlement that already succeeded.
  void getGameById(gameId)
    .then((g) => g && pingIndexNow([`https://munymo.com${archivePath(g)}`]))
    .catch(() => {});

  const closeCallNote = closeCallText({
    companyATicker: game.companyATicker,
    companyBTicker: game.companyBTicker,
    companyAStartPrice: opts.companyAStartPrice,
    companyAEndPrice: opts.companyAEndPrice,
    companyBStartPrice: opts.companyBStartPrice,
    companyBEndPrice: opts.companyBEndPrice,
  });
  return { scoredPicks, winner, settlementWarnings: settlement.warnings, deadHeat, closeCallNote };
}

// ─── Admin Router ─────────────────────────────────────────────────────────────

/**
 * Running-costs ledger (references/running-costs-ledger-spec.md §6), moved from
 * admin.costs to the owner by references/owner-dashboard-spec.md §4. Audit log
 * action names are unchanged.
 */
const ownerCostsRouter = router({
  aiSummary: ownerProcedure
    .input(z.object({ days: z.number().int().min(1).max(365).default(30) }).default({ days: 30 }))
    .query(async ({ input }) => {
      const now = new Date();
      // Cover the longest of: the requested window, the last 30 days, and the calendar month so far (UTC).
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const windowStart = new Date(now.getTime() - Math.max(input.days, 30) * 24 * 60 * 60 * 1000);
      const since = monthStart < windowStart ? monthStart : windowStart;
      const rows = await getAiUsageRowsSince(since);
      return summarizeTurns(rows, { now, days: input.days });
    }),

  vendorList: ownerProcedure
    .input(z.object({ months: z.number().int().min(1).max(36).default(12) }).default({ months: 12 }))
    .query(async ({ input }) => {
      const now = new Date();
      const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (input.months - 1), 1));
      const [vendorRows, usageRows] = await Promise.all([
        getVendorCostRows(monthKey(first), monthKey(now)),
        getAiUsageRowsSince(first),
      ]);
      return { months: groupVendorCosts(vendorRows, aiCostByMonth(usageRows)) };
    }),

  vendorUpsert: ownerProcedure.input(vendorCostInputSchema).mutation(async ({ ctx, input }) => {
    const id = await upsertVendorCost({
      month: input.month,
      vendor: input.vendor,
      category: input.category,
      amount: input.amount.toFixed(2),
      currency: input.currency,
      note: input.note ? input.note : null,
      enteredBy: ctx.user.id,
    });
    await writeAuditLog(
      ctx.user.id,
      "vendor_cost_upsert",
      "vendor_cost",
      id || undefined,
      `${input.month} ${input.vendor} ${input.amount.toFixed(2)} ${input.currency} (${input.category})`
    );
    return { ok: true as const };
  }),

  vendorDelete: ownerProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const removed = await deleteVendorCost(input.id);
    if (!removed) throw new TRPCError({ code: "NOT_FOUND", message: "That entry no longer exists" });
    await writeAuditLog(ctx.user.id, "vendor_cost_delete", "vendor_cost", input.id, `${removed.month} ${removed.vendor}`);
    return { ok: true as const };
  }),
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** Recruitment channel links with their funnel numbers, newest first. */
async function listChannelEntries() {
  const channels = await getChannelCodeRows();
  const signups = await getChannelSignups(channels.map((c) => c.id));
  const picks = await getPickGamesForUsers(Array.from(new Set(signups.map((s) => s.userId))));
  return summarizeChannels({ channels, signups, picks, now: new Date() }).map((c) => ({
    ...c,
    url: buildReferralUrl(c.code),
  }));
}

/** Beta recruitment: one tracked link per place the owner posts. */
const ownerChannelsRouter = router({
  list: ownerProcedure.query(() => listChannelEntries()),

  create: ownerProcedure
    .input(z.object({ label: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const label = normalizeChannelLabel(input.label);
      if (!label) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Name must be ${CHANNEL_LABEL_MIN} to ${CHANNEL_LABEL_MAX} characters`,
        });
      }
      const existing = await getChannelCodeRows();
      if (existing.some((c) => (c.label ?? "").trim().toLowerCase() === label.toLowerCase())) {
        throw new TRPCError({ code: "CONFLICT", message: "A link with that name already exists" });
      }
      const row = await createChannelCode(label);
      await writeAuditLog(ctx.user.id, "channel_link_create", "referral_code", row.id, label);
      const entry = (await listChannelEntries()).find((c) => c.code === row.code);
      if (!entry) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Link created but could not be read back" });
      return entry;
    }),
});

/**
 * Owner dashboard (references/owner-dashboard-spec.md §4 and §6). `whoami` is a
 * plain protectedProcedure on purpose: the dash app shows a signed-in non-owner
 * their own account id so the owner can read it off the screen the first time.
 * `dashboard` only reads; nothing in it writes to the database.
 */
const ownerRouter = router({
  whoami: protectedProcedure.query(({ ctx }) => ({
    userId: ctx.user.id,
    isOwner: Boolean(ENV.ownerUserId) && ctx.user.id === ENV.ownerUserId,
  })),

  dashboard: ownerProcedure.query(async () => {
    const now = new Date();
    const todayEt = etDateString(now);
    const since30 = new Date(now.getTime() - 30 * DAY_MS);
    // Twelve calendar months of ledger, which also covers month-to-date and the last 30 days of AI usage.
    const ledgerFirst = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

    const [
      liveGame,
      staged,
      usageRows,
      vendorRows,
      playerRows,
      pickActivity,
      pushUserIds,
      survey,
      outbound,
      referralCodes,
      referralEvents30d,
      lessons30d,
      practice30d,
    ] = await Promise.all([
      getActiveOrUpcomingGame().then(async (game) => ({ game, picks: game ? await countPicksForGame(game.id) : 0 })),
      getStagedDraftGameAfter(todayEt),
      getAiUsageRowsSince(ledgerFirst),
      getVendorCostRows(monthKey(ledgerFirst), monthKey(now)),
      getOwnerPlayerRows(),
      getPickActivityByUser(),
      getPushSubscriptionUserIds(),
      getMarketVoteStats(),
      getOutboundClickStats(),
      countEnrolledReferralCodes(),
      countReferralEventsSince(since30),
      countLessonsCompletedSince(since30),
      countPracticePicksSince(since30),
    ]);

    const money = summarizeTurns(usageRows, { now, days: 30 });
    const { game, picks: picksToday } = liveGame;

    return {
      generatedAt: now.toISOString(),
      today: {
        game: game
          ? {
              id: game.id,
              companyATicker: game.companyATicker,
              companyBTicker: game.companyBTicker,
              gameDate: game.gameDate,
              status: game.status,
              lockoutAt: game.lockoutAt ? game.lockoutAt.toISOString() : null,
            }
          : null,
        picksToday,
        stagedDraft: staged
          ? { tickers: [staged.companyATicker, staged.companyBTicker] as [string, string], gameDate: staged.gameDate }
          : null,
        curationInFlight: isCurationRunInFlight(),
        lastRun: money.runs[0] ?? null,
        nextRuns: nextCronOccurrences(now),
      },
      money,
      ledger: groupVendorCosts(vendorRows, aiCostByMonth(usageRows)),
      pipeline: summarizePipeline(usageRows, { now, days: 30 }),
      players: summarizePlayers({
        users: playerRows,
        picks: pickActivity,
        pushSubscriptionUserIds: pushUserIds,
        now,
        nameOf: publicPlayerName,
      }),
      growth: {
        survey,
        outbound: { total: outbound.total, byPublisher: outbound.byPublisher.slice(0, 8) },
        referrals: { codes: referralCodes, events30d: referralEvents30d },
        lessonsCompleted30d: lessons30d,
        practicePicks30d: practice30d,
        // Guest picks live in the visitor's browser (client/src/lib/guestPick.ts); nothing server-side to count.
        guestPicks30d: null as number | null,
      },
    };
  }),

  costs: ownerCostsRouter,

  channels: ownerChannelsRouter,

  /**
   * Signed-out visitors by step over the last 30 days, overall and per invite
   * or channel link. Read-only; empty until migration 0024 is applied.
   */
  guestFunnel: ownerProcedure.query(async () => {
    const rows = await getGuestFunnelRows(new Date(Date.now() - 30 * DAY_MS));
    const codes = Array.from(new Set(rows.flatMap((r) => (r.refCode ? [r.refCode] : []))));
    return summarizeGuestFunnel(rows, await getReferralCodeLabels(codes));
  }),
});

const adminRouter = router({
  // Outbound-referral reporting: total clicks sent to publishers + per-publisher
  // breakdown. Ammunition for "we sent you N thousand readers" partnership pitches.
  outboundClickStats: adminProcedure.query(async () => {
    return getOutboundClickStats();
  }),

  marketVoteStats: adminProcedure.query(async () => {
    return getMarketVoteStats();
  }),

  // Fire-and-forget trigger for the full Claude curation agent — the identical
  // run the nightly cron performs (score the earliest concluded game, curate the
  // next one; the cadence guard keeps any already-queued future game). Recovery
  // path for a failed overnight run that needs no Railway secret: the admin
  // session is the auth. Completion is reported by the usual curation email.
  runCuration: adminProcedure.mutation(async ({ ctx }) => {
    if (isCurationRunInFlight()) {
      return { started: false as const, alreadyRunning: true as const };
    }
    await writeAuditLog(ctx.user.id, "run_curation_manual", "game");
    void runDailyCuration({ trigger: "admin-button" });
    return { started: true as const, alreadyRunning: false as const };
  }),

  // Practice-v2 archive backfill (spec 2026-10-12). Click repeatedly until
  // `remaining` is 0. Batch of 10 Mo calls per click; dayKind is filled for
  // every published game with both perfs, no Mo call.
  backfillHighlights: adminProcedure.mutation(async ({ ctx }) => {
    if (backfillInFlight) {
      return { alreadyRunning: true as const, processed: 0, filled: 0, skipped: 0, failed: 0, remaining: 0, dayKindsSet: 0 };
    }
    backfillInFlight = true;
    try {
      await writeAuditLog(ctx.user.id, "backfill_highlights", "game");
      const games = await listPublishedGamesForBackfill();
      let dayKindsSet = 0;
      for (const g of games) {
        if (g.dayKind == null && g.companyAPerf != null && g.companyBPerf != null) {
          try {
            await updateGame(g.id, { dayKind: classifyDay(Number(g.companyAPerf), Number(g.companyBPerf)) });
            dayKindsSet++;
          } catch (err) {
            console.error(`[backfill-highlights] dayKind failed for game ${g.id}:`, err);
          }
        }
      }

      // Classify candidates (null highlights) as eligible or skipped (<4 usable metrics).
      const eligible: Array<{ game: (typeof games)[number]; rows: MetricRow[] }> = [];
      let skipped = 0;
      for (const g of games) {
        if (g.highlightedMetrics && g.highlightedMetrics.length > 0) continue;
        const research = await getResearchByGameId(g.id);
        const rows = (research?.metricsSnapshot ?? research?.researchMetrics ?? []) as MetricRow[];
        if (usableMetricLabels(rows, g.companyATicker, g.companyBTicker).length < 4) {
          skipped++;
          console.log(`[backfill-highlights] game ${g.id} skipped: fewer than 4 usable metrics (stays legacy)`);
        } else {
          eligible.push({ game: g, rows });
        }
      }

      // Games that failed on an earlier click in this process go to the back of
      // the queue, so a stubborn one cannot occupy the front of every batch.
      const batch = [
        ...eligible.filter((e) => !backfillFailedGameIds.has(e.game.id)),
        ...eligible.filter((e) => backfillFailedGameIds.has(e.game.id)),
      ].slice(0, 10);
      let filled = 0;
      let failed = 0;
      // Running-costs ledger: one runId per button press; each game's call is
      // one turn, with the cost landing on that game's date.
      const batchStartedAt = Date.now();
      const usageRunId = newRunId("backfill_highlights");
      let usageTurn = 0;
      for (const { game, rows } of batch) {
        try {
          const usageCtx: AiRunContext = {
            runId: usageRunId,
            runKind: "backfill_highlights",
            trigger: "admin-backfill",
            gameDate: game.gameDate ?? undefined,
          };
          const chosen = await chooseHighlightsForGame(game, rows, { ctx: usageCtx, turnIndex: ++usageTurn });
          if (!chosen) {
            failed++;
            backfillFailedGameIds.add(game.id);
            console.warn(`[backfill-highlights] game ${game.id}: Mo's answer failed validation`);
            continue;
          }
          backfillFailedGameIds.delete(game.id);
          await updateGame(game.id, { highlightedMetrics: chosen });
          filled++;
          console.log(`[backfill-highlights] game ${game.id} filled: ${JSON.stringify(chosen)}`);
        } catch (err) {
          failed++;
          backfillFailedGameIds.add(game.id);
          console.error(`[backfill-highlights] game ${game.id} failed:`, err);
        }
      }
      if (batch.length > 0) {
        await recordAiRun(
          { runId: usageRunId, runKind: "backfill_highlights", trigger: "admin-backfill" },
          { outcome: "success", durationMs: Date.now() - batchStartedAt }
        );
      }
      return {
        alreadyRunning: false as const,
        processed: batch.length,
        filled,
        skipped,
        failed,
        remaining: eligible.length - filled,
        dayKindsSet,
      };
    } finally {
      backfillInFlight = false;
    }
  }),

  createGame: adminProcedure
    .input(
      z.object({
        gameDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        exchange: z.string().default("NASDAQ"),
        companyAName: z.string().min(1),
        companyATicker: z.string().min(1),
        companyBName: z.string().min(1),
        companyBTicker: z.string().min(1),
        sector: z.string().optional(),
        pairingRationale: z.string().optional(),
        lockoutAt: z.string().datetime().optional(),
        // Source article
        sourceUrl: z.string().optional(),
        sourceTitle: z.string().max(256).optional(),
        sourcePublisher: z.string().max(128).optional(),
        // Research + panel (keys ticker-prefixed, e.g. "VST Market Cap")
        researchContent: z.string().optional(),
        researchSummary: z.string().optional(),
        researchMetrics: z.record(z.string(), z.string()).optional(),
        // Scoring v2: exactly four labels, validated against the metrics below
        highlightedMetrics: z.array(z.string()).length(4).optional(),
        // Reading check question
        questionType: z.enum(["multiple_choice", "yes_no", "true_false"]).optional(),
        questionText: z.string().optional(),
        options: z.array(z.string()).optional(),
        correctAnswer: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const {
        lockoutAt: lockoutAtStr,
        researchContent, researchSummary, researchMetrics, highlightedMetrics,
        questionType, questionText, options, correctAnswer,
        ...rest
      } = input;
      if ((researchMetrics && Object.keys(researchMetrics).length > 0) || researchSummary) {
        if (!researchContent) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Research metrics and summary need the full analysis text too." });
        }
      }
      const hasQuestion = !!(questionText || correctAnswer);
      if (hasQuestion && !(questionType && questionText && correctAnswer)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The reading check needs a type, question text and correct answer." });
      }
      const metricsArray = researchMetrics
        ? Object.entries(researchMetrics).map(([label, value]) => ({ label, value: String(value) }))
        : [];
      const validatedHighlights = highlightedMetrics
        ? validateHighlightedMetrics(highlightedMetrics, metricsArray, rest.companyATicker, rest.companyBTicker, "admin-create-game")
        : null;
      const gameId = await createGame({
        ...rest,
        lockoutAt: lockoutAtStr ? new Date(lockoutAtStr) : undefined,
        highlightedMetrics: validatedHighlights,
        createdBy: ctx.user.id,
        status: "draft",
      });
      if (researchContent) {
        await upsertResearchWithMetrics(gameId, researchContent, metricsArray, researchSummary);
      }
      if (hasQuestion && questionType && questionText && correctAnswer) {
        await upsertValidationQuestion(gameId, {
          questionType,
          questionText,
          options: options && options.length > 0 ? options : undefined,
          correctAnswer,
        });
      }
      await writeAuditLog(ctx.user.id, "create_game", "game", gameId, JSON.stringify(input));
      return {
        success: true,
        gameId,
        // True when four highlights were sent but failed validation (game runs legacy scoring)
        highlightedMetricsDropped: !!highlightedMetrics && validatedHighlights === null,
      };
    }),

  activateGame: adminProcedure
    .input(z.object({ gameId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      if (game.status !== "draft") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Only draft games can be activated" });
      }
      await updateGame(input.gameId, { status: "active" });
      await writeAuditLog(ctx.user.id, "activate_game", "game", input.gameId);

      // Notify all registered players that today's game is live
      try {
        const allUsers = await getAllUsers();
        // Push first, email only whoever push did not reach (see endOfDay).
        const reachedByPush = new Set<number>();
        try {
          const pushIds = allUsers.filter((u) => u.pushOptIn !== false && !u.deactivated).map((u) => u.id);
          await sendPushWithMilestones({
            userIds: pushIds,
            gamesPlayed: await gamesPlayedOrNone(pushIds, recentlyActive()),
            offset: 1,
            reached: reachedByPush,
            generic: {
              title: `Today's game is live: ${game.companyATicker} vs ${game.companyBTicker}`,
              body: `${game.companyAName} vs ${game.companyBName}. Make your pick before lockout!`,
              url: `/game`,
              tag: `munymo-game-${game.id}`,
            },
            forMilestone: (n) => ({
              title: `Today is your ${n}th game`,
              body: `${game.companyATicker} vs ${game.companyBTicker} is live. Make it count.`,
              url: `/game`,
            }),
          });
        } catch (err) {
          console.warn("[Push] Game-available push failed — falling back to email:", err);
        }
        const players = allUsers.filter(
          (u) => u.role !== "admin" && u.emailOptIn !== false && !reachedByPush.has(u.id)
        );
        const { subject, html } = buildGameAvailableEmail({
          companyAName: game.companyAName,
          companyATicker: game.companyATicker,
          companyBName: game.companyBName,
          companyBTicker: game.companyBTicker,
          sector: game.sector,
          gameDate: game.gameDate,
          lockoutAt: game.lockoutAt ? new Date(game.lockoutAt) : null,
        });
        const { sent, failed } = await broadcastEmail({ recipients: players, subject, html });
        console.log(`[Email] Game available notifications: ${sent} sent, ${failed} failed`);
      } catch (err) {
        console.warn("[Email] Failed to send game available notifications:", err);
      }

      return { success: true };
    }),

  updateGame: adminProcedure
    .input(
      z.object({
        gameId: z.number(),
        companyAName: z.string().min(1).optional(),
        companyATicker: z.string().min(1).optional(),
        companyBName: z.string().min(1).optional(),
        companyBTicker: z.string().min(1).optional(),
        sector: z.string().optional(),
        pairingRationale: z.string().optional(),
        sourceUrl: z.string().optional(),
        sourceTitle: z.string().max(256).optional(),
        sourcePublisher: z.string().max(128).optional(),
        lockoutAt: z.string().datetime().optional(),
        // Scoring v2: exactly four labels, or null to clear (game then runs legacy scoring)
        highlightedMetrics: z.array(z.string()).length(4).nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { gameId, lockoutAt: lockoutAtStr, highlightedMetrics, ...rest } = input;
      const game = await getGameById(gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      if (game.status === "result_published" || game.status === "cancelled") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Cannot edit a closed game" });
      }
      let highlightPatch: { highlightedMetrics: string[] | null } | Record<string, never> = {};
      if (highlightedMetrics !== undefined) {
        // Players pick reasons against the four on show, so they are frozen once the game is live.
        if (game.status !== "draft") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Highlighted metrics can only change while the game is a draft" });
        }
        if (highlightedMetrics === null) {
          highlightPatch = { highlightedMetrics: null };
        } else {
          const research = await getResearchByGameId(gameId);
          const rows = ((research?.researchMetrics ?? []) as MetricRow[]);
          const valid = validateHighlightedMetrics(highlightedMetrics, rows, game.companyATicker, game.companyBTicker, "admin-update-game");
          if (!valid) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Highlighted metrics must be four different labels that exist in the saved metrics panel (or Price trend). Save the metrics first.",
            });
          }
          highlightPatch = { highlightedMetrics: valid };
        }
      }
      const data = { ...rest, ...highlightPatch, ...(lockoutAtStr !== undefined ? { lockoutAt: new Date(lockoutAtStr) } : {}) };
      await updateGame(gameId, data);
      await writeAuditLog(ctx.user.id, "update_game", "game", gameId, JSON.stringify(data));
      return { success: true };
    }),

  updateResearch: adminProcedure
    .input(
      z.object({
        gameId: z.number(),
        content: z.string().min(1),
        summary: z.string().optional(),
        // Ticker-prefixed panel metrics, e.g. "VST Market Cap". Omit to leave the saved panel untouched.
        researchMetrics: z.record(z.string(), z.string()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      if (game.status === "result_published" || game.status === "cancelled") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Cannot edit research for a closed game" });
      }
      let highlightsStillValid = true;
      if (input.researchMetrics) {
        const metricsArray = Object.entries(input.researchMetrics).map(([label, value]) => ({ label, value: String(value) }));
        const existing = await getResearchByGameId(input.gameId);
        await upsertResearchWithMetrics(input.gameId, input.content, metricsArray, input.summary ?? existing?.researchSummary ?? undefined);
        if (game.highlightedMetrics) {
          highlightsStillValid =
            validateHighlightedMetrics(game.highlightedMetrics, metricsArray, game.companyATicker, game.companyBTicker, "admin-update-research") !== null;
        }
      } else {
        await upsertResearch(input.gameId, input.content, input.summary);
      }
      await writeAuditLog(ctx.user.id, "update_research", "game", input.gameId);
      // False when the saved highlights no longer match the new panel — the editor should re-pick them
      return { success: true, highlightsStillValid };
    }),

  setValidationQuestion: adminProcedure
    .input(
      z.object({
        gameId: z.number(),
        questionType: z.enum(["multiple_choice", "yes_no", "true_false"]),
        questionText: z.string().min(1),
        options: z.array(z.string()).optional(),
        correctAnswer: z.string().min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { gameId, ...data } = input;
      const game = await getGameById(gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      if (game.status === "result_published" || game.status === "cancelled") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Cannot edit a closed game" });
      }
      await upsertValidationQuestion(gameId, data);
      await writeAuditLog(ctx.user.id, "set_validation_question", "game", gameId);
      return { success: true };
    }),

  publishResult: adminProcedure
    .input(
      z.object({
        gameId: z.number(),
        winner: z.enum(["A", "B"]),
        companyAPerf: z.number().optional(),
        companyBPerf: z.number().optional(),
        companyAStartPrice: z.number().optional(),
        companyAEndPrice: z.number().optional(),
        companyBStartPrice: z.number().optional(),
        companyBEndPrice: z.number().optional(),
        resultSummary: z.string().optional(),
        hindsightSpotlight: z.string().optional(),
        resultCommentary: z.string().optional(),
        highlightedMetricDebrief: z.record(z.string(), z.string()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Agent-written text may carry Claude citation markup (server/aiText.ts).
      input = sanitizeAiStrings(input);
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });

      const { scoredPicks, winner: settledWinner, closeCallNote } = await closeAndScoreGame(input.gameId, {
        winner: input.winner,
        companyAPerf: input.companyAPerf,
        companyBPerf: input.companyBPerf,
        companyAStartPrice: input.companyAStartPrice,
        companyAEndPrice: input.companyAEndPrice,
        companyBStartPrice: input.companyBStartPrice,
        companyBEndPrice: input.companyBEndPrice,
        resultSummary: input.resultSummary,
        hindsightSpotlight: input.hindsightSpotlight,
        resultCommentary: input.resultCommentary,
        highlightedMetricDebrief: input.highlightedMetricDebrief,
      });

      await writeAuditLog(
        ctx.user.id,
        "publish_result",
        "game",
        input.gameId,
        JSON.stringify({ winner: settledWinner, requestedWinner: input.winner })
      );

      // Send personalised result emails to each participant
      try {
        const allUsers = await getAllUsers();
        const userMap = new Map(allUsers.map((u) => [u.id, u]));
        const iosPushIds = await getIosPushUserIds();
        let emailsSent = 0;
        let emailsFailed = 0;
        for (const scored of scoredPicks) {
          const user = userMap.get(scored.userId);
          if (!user?.email) { emailsFailed++; continue; }
          if (user.emailOptIn === false) { continue; }
          const { subject, html } = buildResultPublishedEmail({
            playerName: user.name,
            companyAName: game.companyAName,
            companyATicker: game.companyATicker,
            companyBName: game.companyBName,
            companyBTicker: game.companyBTicker,
            winner: settledWinner,
            predictionScore: scored.predictionScore,
            validationScore: scored.validationScore,
            reasonScore: scored.reasonScore,
            confidenceScore: scored.confidenceScore,
            totalScore: scored.totalScore,
            resultCommentary: input.resultCommentary,
            closeCallNote,
            gameDate: game.gameDate,
            onIphone: iosPushIds.has(user.id),
          });
          const result = await import("./email").then((m) =>
            m.sendEmail({ to: user.email!, subject, html, unsubscribeUrl: buildUnsubscribeUrl(user.id) })
          );
          if (result.success) emailsSent++; else emailsFailed++;
        }
        console.log(`[Email] Result notifications: ${emailsSent} sent, ${emailsFailed} failed`);
      } catch (err) {
        console.warn("[Email] Failed to send result notifications:", err);
      }

      return { success: true };
    }),

  cancelGame: adminProcedure
    .input(z.object({ gameId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      if (game.status === "result_published") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Cannot cancel a published game" });
      }
      await updateGame(input.gameId, { status: "cancelled", cancelledAt: new Date() });
      await writeAuditLog(
        ctx.user.id,
        "cancel_game",
        "game",
        input.gameId,
        input.reason
      );
      return { success: true };
    }),

  setPlayerAwayStatus: adminProcedure
    .input(
      z.object({
        userId: z.number(),
        status: z.enum(["active", "away", "missing"]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await setAwayStatus(input.userId, input.status, ctx.user.id);
      // If missing, break the streak immediately
      if (input.status === "missing") {
        const streak = await getStreakForUser(input.userId);
        if (streak) {
          await updateStreak(
            input.userId,
            0,
            streak.longestStreak,
            streak.lastParticipationDate ?? todayUTC()
          );
        }
      }
      await writeAuditLog(
        ctx.user.id,
        "set_away_status",
        "player",
        input.userId,
        JSON.stringify({ status: input.status })
      );
      return { success: true };
    }),

  getAuditLog: adminProcedure
    .input(z.object({ limit: z.number().default(50), offset: z.number().default(0) }))
    .query(async ({ input }) => {
      return getAuditLog(input.limit, input.offset);
    }),

  // Unified end-of-day procedure: atomically close today's game and pre-load tomorrow's
  endOfDay: adminProcedure
    .input(
      z.object({
        // ── Close today's game (optional — omit for Game 1 / first game) ──
        closeGameId: z.number().optional(),
        winner: z.enum(["A", "B"]).optional(),
        companyAPerf: z.number().optional(),
        companyBPerf: z.number().optional(),
        companyAStartPrice: z.number().optional(),
        companyAEndPrice: z.number().optional(),
        companyBStartPrice: z.number().optional(),
        companyBEndPrice: z.number().optional(),
        resultSummary: z.string().optional(),
        hindsightSpotlight: z.string().optional(),
        // Mo's Four Metrics: one "how it played out" sentence per highlighted label.
        highlightedMetricDebrief: z.record(z.string(), z.string()).optional(),
        // ── Tomorrow's game — via fresh creation OR activating a game Phase A
        // already staged as a draft earlier in the afternoon ──
        activateStagedGameId: z.number().optional(),
        nextGameDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        nextExchange: z.string().default("NASDAQ"),
        nextCompanyAName: z.string().min(1).optional(),
        nextCompanyATicker: z.string().min(1).optional(),
        nextCompanyBName: z.string().min(1).optional(),
        nextCompanyBTicker: z.string().min(1).optional(),
        nextSector: z.string().optional(),
        nextPairingRationale: z.string().optional(),
        // The article that supplied the "buzz" signal for this matchup.
        nextSourceUrl: z.string().optional(),
        nextSourceTitle: z.string().optional(),
        nextSourcePublisher: z.string().optional(),
        nextLockoutAt: z.string().datetime().optional(),
        // ── Tomorrow's research ──
        nextResearchContent: z.string().optional(),
        nextResearchSummary: z.string().optional(),
        nextResearchMetrics: z.record(z.string(), z.string()).optional(),
        // Scoring v2: Mo's four highlighted metrics (validated against the panel labels below).
        nextHighlightedMetrics: z.array(z.string()).length(4).optional(),
        // Mo's one-sentence reason per highlighted label (shown only after the result is published).
        nextHighlightedMetricNotes: z.record(z.string(), z.string()).optional(),
        // ── Tomorrow's validation question ──
        nextQuestionType: z.enum(["multiple_choice", "yes_no", "true_false"]).optional(),
        nextQuestionText: z.string().optional(),
        nextQuestionOptions: z.array(z.string()).optional(),
        nextCorrectAnswer: z.string().optional(),
      })
      .refine((d) => !d.closeGameId || d.winner !== undefined, {
        message: "winner is required when closeGameId is set",
        path: ["winner"],
      })
      // Exactly one way to get tomorrow's game: activate an already-staged
      // draft, or supply the full next* creation fields (legacy path).
      .refine((d) => !!d.activateStagedGameId || !!d.nextGameDate, {
        message: "Either activateStagedGameId or nextGameDate is required",
        path: ["nextGameDate"],
      })
      .refine(
        (d) =>
          !!d.activateStagedGameId ||
          (!!d.nextCompanyAName && !!d.nextCompanyATicker && !!d.nextCompanyBName && !!d.nextCompanyBTicker),
        {
          message: "nextCompanyAName/ATicker/BName/BTicker are required unless activateStagedGameId is set",
          path: ["nextCompanyAName"],
        }
      )
    )
    .mutation(async ({ ctx, input }) => {
      // Agent-written text may carry Claude citation markup (server/aiText.ts).
      input = sanitizeAiStrings(input);
      // ── 1. Close today's game (skipped if no closeGameId — Game 1 / first game) ──
      let game: Awaited<ReturnType<typeof getGameById>> | null = null;
      let winner: "A" | "B" | undefined;
      let closeCallNote: string | null = null;
      const scoredPicks: Array<{ userId: number; predictionScore: number; validationScore: number; reasonScore?: number; confidenceScore?: number; totalScore: number }> = [];

      if (input.closeGameId) {
        if (input.winner === undefined) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "winner is required when closeGameId is set" });
        }
        winner = input.winner;
        game = await getGameById(input.closeGameId);
        if (!game) throw new TRPCError({ code: "NOT_FOUND", message: "Game not found" });

        const closed = await closeAndScoreGame(input.closeGameId, {
          winner,
          companyAPerf: input.companyAPerf,
          companyBPerf: input.companyBPerf,
          companyAStartPrice: input.companyAStartPrice,
          companyAEndPrice: input.companyAEndPrice,
          companyBStartPrice: input.companyBStartPrice,
          companyBEndPrice: input.companyBEndPrice,
          resultSummary: input.resultSummary,
          hindsightSpotlight: input.hindsightSpotlight,
          highlightedMetricDebrief: input.highlightedMetricDebrief,
        });
        // The settled winner is what was scored and stored; everything below
        // (audit log, result emails, push) must describe that, not the input.
        winner = closed.winner;
        closeCallNote = closed.closeCallNote;
        scoredPicks.push(...closed.scoredPicks);
      }

      // ── 2. Resolve tomorrow's game — activate a game Phase A already staged,
      // create fresh, or keep an already-queued game (cadence guard) ──
      // "Today" in the market's timezone — UTC rolls to tomorrow at 8 PM ET,
      // right in the evening recovery window (audit finding M6).
      const queueRefDate =
        game?.gameDate ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

      // Unified shape for "the game that is now tomorrow's game", regardless
      // of which of the three paths below produced it — every downstream
      // consumer (notifications, the response) reads from here instead of
      // branching on input.next* vs a locally-scoped existing-game variable.
      let resolvedNextGame: {
        id: number;
        gameDate: string;
        companyAName: string;
        companyATicker: string;
        companyBName: string;
        companyBTicker: string;
        sector: string | null;
      };
      // Did a game just become newly visible/live this call (freshly created
      // OR freshly activated from a staged draft)? False only when the
      // cadence guard kept an already-live queued game untouched.
      let nextGameCreated: boolean;

      if (input.activateStagedGameId) {
        // ── Phase B fast path: Phase A staged this game as a draft earlier
        // in the afternoon — flip it live instead of creating a new row.
        // Validation is loud (CONFLICT), not silent, because a missing or
        // wrong-status reference means the staging split's assumptions broke. ──
        const staged = await getGameById(input.activateStagedGameId);
        const validation = validateStagedGameActivation(staged, queueRefDate);
        if (!validation.ok) {
          throw new TRPCError({ code: "CONFLICT", message: `activateStagedGameId ${input.activateStagedGameId}: ${validation.message}` });
        }
        // validation.ok === true guarantees `staged` is defined (see
        // validateStagedGameActivation) — TS can't see across the two
        // variables, so the non-null assertions below are safe by construction.
        await updateGame(staged!.id, { status: "active" });
        resolvedNextGame = {
          id: staged!.id,
          gameDate: staged!.gameDate,
          companyAName: staged!.companyAName,
          companyATicker: staged!.companyATicker,
          companyBName: staged!.companyBName,
          companyBTicker: staged!.companyBTicker,
          sector: staged!.sector,
        };
        nextGameCreated = true;
      } else {
        // ── Legacy path: create fresh, unless a queued game already exists ──
        // Cadence guard (canonical spec: each close publishes exactly ONE next
        // game). The old exact-date check let a payload proposing a LATER date
        // slip through — the agent picks "the next free trading day", so a game
        // queued ahead pushed every new one a day further out and the schedule
        // ran permanently ahead of the spec. Now ANY queued (draft/active) game
        // dated after the game just closed — or after today, when nothing was
        // closed — IS "tomorrow's game": keep it, create nothing, and the close
        // still applies. The exact-date lookup remains as a fallback so a
        // same-date re-submission still reuses rather than CONFLICTs.
        const queuedNext = await getQueuedGameAfter(queueRefDate);
        const sameDateGame = queuedNext ? undefined : await getTodayGame(input.nextGameDate!);

        // A played/playing game at the proposed date means the proposal is
        // misdated (agent timezone slip) — creating would dup-key on the unique
        // gameDate index, and silently "keeping" a finished game would leave
        // players with no game tomorrow and nobody alerted (audit finding M1).
        if (sameDateGame && (sameDateGame.status === "result_published" || sameDateGame.status === "locked")) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `Proposed next game date ${input.nextGameDate} already has a ${sameDateGame.status} game (#${sameDateGame.id}) — the proposal is misdated; no next game was created.`,
          });
        }

        // A cancelled row still owns its unique gameDate, so createGame at the
        // same date would throw ER_DUP_ENTRY every night until manual DB surgery
        // (audit finding C3). Revive the row in place instead.
        const cancelledAtDate = sameDateGame?.status === "cancelled" ? sameDateGame : undefined;
        const existingNextGame = queuedNext ?? (cancelledAtDate ? undefined : sameDateGame);

        if (existingNextGame) {
          console.warn(
            `[endOfDay] Queued game already exists (id ${existingNextGame.id}, ${existingNextGame.gameDate}, ${existingNextGame.status}) — cadence guard kept it and skipped creating the proposed ${input.nextGameDate} game; the close was still applied.`
          );
          resolvedNextGame = {
            id: existingNextGame.id,
            gameDate: existingNextGame.gameDate,
            companyAName: existingNextGame.companyAName,
            companyATicker: existingNextGame.companyATicker,
            companyBName: existingNextGame.companyBName,
            companyBTicker: existingNextGame.companyBTicker,
            sector: existingNextGame.sector,
          };
          nextGameCreated = false;
        } else {
          const nextMetricRows: MetricRow[] = input.nextResearchMetrics
            ? Object.entries(input.nextResearchMetrics).map(([label, value]) => ({ label, value: String(value) }))
            : [];
          const nextHighlightedMetrics = validateHighlightedMetrics(
            input.nextHighlightedMetrics,
            nextMetricRows,
            input.nextCompanyATicker!,
            input.nextCompanyBTicker!,
            "endOfDay"
          );
          const nextGameFields = {
            gameDate: input.nextGameDate!,
            exchange: input.nextExchange,
            companyAName: input.nextCompanyAName!,
            companyATicker: input.nextCompanyATicker!,
            companyBName: input.nextCompanyBName!,
            companyBTicker: input.nextCompanyBTicker!,
            sector: input.nextSector,
            pairingRationale: input.nextPairingRationale,
            sourceUrl: input.nextSourceUrl,
            sourceTitle: input.nextSourceTitle,
            sourcePublisher: input.nextSourcePublisher,
            lockoutAt: input.nextLockoutAt ? new Date(input.nextLockoutAt) : undefined,
            highlightedMetrics: nextHighlightedMetrics,
            // No highlights means no notes.
            highlightedMetricNotes: resolveMetricNotes(input.nextHighlightedMetricNotes, nextHighlightedMetrics, "endOfDay"),
            createdBy: ctx.user.id,
            status: "active" as const,
          };
          if (cancelledAtDate) {
            console.warn(`[endOfDay] Reviving cancelled game #${cancelledAtDate.id} at ${input.nextGameDate} with the new matchup (gameDate is unique — inserting would dup-key).`);
          }
          const nextGameId = await createOrReviveGame(nextGameFields, cancelledAtDate);

          if (input.nextResearchContent) {
            const metricsArray = input.nextResearchMetrics
              ? Object.entries(input.nextResearchMetrics).map(([label, value]) => ({ label, value: String(value) }))
              : [];
            await upsertResearchWithMetrics(nextGameId, input.nextResearchContent, metricsArray, input.nextResearchSummary);
          }
          if (input.nextQuestionType && input.nextQuestionText && input.nextCorrectAnswer) {
            await upsertValidationQuestion(nextGameId, {
              questionType: input.nextQuestionType,
              questionText: input.nextQuestionText,
              options: input.nextQuestionOptions,
              correctAnswer: input.nextCorrectAnswer,
            });
          }
          resolvedNextGame = {
            id: nextGameId,
            gameDate: input.nextGameDate!,
            companyAName: input.nextCompanyAName!,
            companyATicker: input.nextCompanyATicker!,
            companyBName: input.nextCompanyBName!,
            companyBTicker: input.nextCompanyBTicker!,
            sector: input.nextSector ?? null,
          };
          nextGameCreated = true;
        }
      }

      await writeAuditLog(
        ctx.user.id,
        "end_of_day",
        "game",
        input.closeGameId ?? 0,
        JSON.stringify({ winner, requestedWinner: input.winner, nextGameDate: resolvedNextGame.gameDate, activatedStaged: !!input.activateStagedGameId })
      );

      // ── 3–5. Notification fan-out — detached from the response (audit M5) ──
      // The per-user loop makes two Clerk calls + one Resend call sequentially;
      // holding the HTTP response open through it grows linearly with the user
      // base and was guaranteeing agent-side timeouts → retries → false
      // failures. All DB state is final above, so the caller gets its response
      // now and the fan-out runs in the background. Known accepted gap: if the
      // process dies mid-fan-out the notifications are lost (fixing that needs
      // a sent-marker column — schema change, awaiting Paul's approval; M4).
      void (async () => {
      // ── 3. Send result emails to ALL registered users (only if a game was closed) ──
      // Players who participated get a score summary; non-players get a re-engagement email.
      if (game) {
        // `game` and `winner` are always set together above, so this is safe.
        const closedWinner = winner as "A" | "B";
        const allUsers = await getAllUsers();

        // ── 3a. PUSH FIRST. Push is the primary channel: a tap opens the
        // installed app, already signed in, on the right page. Email is the
        // fallback for whoever push did not reach today — never both, which
        // was sending an app user a second copy that opens in Safari, signed
        // out, and looked like a different Munymo (2026-09-20).
        // Already includes the game just closed: upsertLeaderboardStat ran
        // for every scored player during scoring.
        const scoredGamesPlayed = await gamesPlayedOrNone(scoredPicks.map((s) => s.userId));

        const reachedByPush = new Set<number>();
        try {
          const optedInUserIds = allUsers.filter((u) => u.pushOptIn !== false && !u.deactivated).map((u) => u.id);
          const winnerTicker = winner === "A" ? game.companyATicker : game.companyBTicker;
          const loserTicker = winner === "A" ? game.companyBTicker : game.companyATicker;
          const pushResult = await sendPushWithMilestones({
            userIds: optedInUserIds,
            gamesPlayed: scoredGamesPlayed,
            offset: 0,
            reached: reachedByPush,
            generic: {
              title: `Results are in: ${winnerTicker} beats ${loserTicker}`,
              body: input.resultSummary
                ? input.resultSummary.slice(0, 120) + (input.resultSummary.length > 120 ? "…" : "")
                : `See how the community voted and check your score.`,
              url: `/game/${game.id}/result`,
              tag: `munymo-result-${game.id}`,
            },
            forMilestone: (n) => ({
              title: `${n} games played`,
              body: `Your result is in, and so is your first-${n} record.`,
              url: `/game/${game.id}/result#milestone`,
            }),
          });
          console.log(`[Push] Result notifications: ${pushResult.sent} sent, ${pushResult.expired} expired, ${pushResult.errors} errors, ${reachedByPush.size} players reached`);
        } catch (err) {
          console.warn("[Push] End-of-day push notifications failed — everyone falls back to email:", err);
        }

        try {
          const scoredMap = new Map(scoredPicks.map((s) => [s.userId, s]));
          const iosPushIds = await getIosPushUserIds();
          // Build next-game teaser data from the resolved game — whichever of
          // the three paths above produced it (activated staged / freshly
          // created / kept pre-existing), never a discarded proposal.
          const nextTicker = {
            a: resolvedNextGame.companyATicker,
            b: resolvedNextGame.companyBTicker,
            aName: resolvedNextGame.companyAName,
            bName: resolvedNextGame.companyBName,
          };
          let emailsSent = 0;
          let emailsFailed = 0;

          // Shared with the streak/reminder emails — see server/_core/magicLink.ts.
          // It keeps Clerk's sign-in `url` (only returned at creation) rather
          // than the token id, which is what made every link report "expired".
          const createMagicLink = (
            clerkId: string | null,
            destination: string,
            issue: { purpose: "play" | "result"; date: string }
          ) => createMagicLinkShared(clerkId, destination, ENV.clerkSecretKey, issue);

          let emailsSkippedForPush = 0;
          for (const user of allUsers) {
            if (!user.email) continue;
            if (user.emailOptIn === false) continue;
            // Reached by push a moment ago — no email. Checked before minting
            // magic links, so no sign-in tokens are created for nothing.
            if (reachedByPush.has(user.id)) { emailsSkippedForPush++; continue; }
            const scored = scoredMap.get(user.id);
            let subject: string;
            let html: string;

            // Milestone wording for a fallback email. A failure here costs the
            // block, never the email.
            let milestone: Parameters<typeof buildResultPublishedEmail>[0]["milestone"];
            const played = scoredGamesPlayed.get(user.id) ?? 0;
            if (scored && isMilestone(played)) {
              try {
                const record = milestoneRecords(await getPlayerScoreHistory(user.id)).find((r) => r.gameId === game.id);
                if (record) {
                  milestone = {
                    n: record.milestone,
                    callsRight: record.callsRight,
                    bestRun: record.bestRun,
                    avgEarly: record.avgEarly,
                    avgLate: record.avgLate,
                    next: nextMilestone(record.milestone),
                  };
                }
              } catch (err) {
                console.warn("[Milestones] email record failed for user", user.id, err);
              }
            }

            // Generate two separate magic links — one per CTA
            const resultDest = `/game/${game.id}/result${milestone ? "#milestone" : ""}`;
            const playDest   = `/game`;
            const [resultMagicLink, playMagicLink] = await Promise.all([
              // Each link names what it is for and which game, so it stays
              // good until the NEXT result / next game's email replaces it —
              // not for a flat 24 hours, which killed Friday's links by Sunday.
              createMagicLink(user.clerkId, resultDest, { purpose: "result", date: game.gameDate }),
              createMagicLink(user.clerkId, playDest, { purpose: "play", date: resolvedNextGame.gameDate }),
            ]);

            if (scored) {
              // User played — send score result
              ({ subject, html } = buildResultPublishedEmail({
                playerName: user.name,
                companyAName: game.companyAName,
                companyATicker: game.companyATicker,
                companyBName: game.companyBName,
                companyBTicker: game.companyBTicker,
                winner: closedWinner,
                predictionScore: scored.predictionScore,
                validationScore: scored.validationScore,
                reasonScore: scored.reasonScore,
                confidenceScore: scored.confidenceScore,
                totalScore: scored.totalScore,
                resultCommentary: input.resultSummary ?? "",
                closeCallNote,
                gameDate: game.gameDate,
                resultMagicLink,
                magicLink: playMagicLink,
                onIphone: iosPushIds.has(user.id),
                milestone,
              }));
            } else {
              // User didn't play — send re-engagement email with result + next game teaser
              ({ subject, html } = buildMissedGameEmail({
                playerName: user.name,
                companyAName: game.companyAName,
                companyATicker: game.companyATicker,
                companyBName: game.companyBName,
                companyBTicker: game.companyBTicker,
                winner: closedWinner,
                gameDate: game.gameDate,
                nextCompanyAName: nextTicker?.aName ?? null,
                nextCompanyATicker: nextTicker?.a ?? null,
                nextCompanyBName: nextTicker?.bName ?? null,
                nextCompanyBTicker: nextTicker?.b ?? null,
                resultMagicLink,
                magicLink: playMagicLink,
              }));
            }
            const result = await import("./email").then((m) =>
              m.sendEmail({ to: user.email!, subject, html, unsubscribeUrl: buildUnsubscribeUrl(user.id) })
            );
            if (result.success) emailsSent++; else emailsFailed++;
          }
          console.log(`[Email] End-of-day notifications: ${emailsSent} sent, ${emailsFailed} failed, ${emailsSkippedForPush} skipped (reached by push) (${scoredPicks.length} players, ${allUsers.length - scoredPicks.length} non-players)`);
        } catch (err) {
          console.warn("[Email] End-of-day result notifications failed:", err);
        }
      }

      // ── 5. Send push notification for new game availability (respecting pushOptIn) ──
      // Only when we actually created a new game — if we reused a pre-existing one
      // it was already announced when it was first created; re-announcing it (and
      // with the discarded proposal's tickers) would be wrong.
      if (nextGameCreated) {
        try {
          const optedInIds = (await getAllUsers()).filter((u) => u.pushOptIn !== false).map((u) => u.id);
          await sendPushWithMilestones({
            userIds: optedInIds,
            gamesPlayed: await gamesPlayedOrNone(optedInIds, recentlyActive()),
            offset: 1,
            reached: new Set(),
            generic: {
              title: `Today's game is live: ${resolvedNextGame.companyATicker} vs ${resolvedNextGame.companyBTicker}`,
              body: resolvedNextGame.sector
                ? `${resolvedNextGame.companyAName} vs ${resolvedNextGame.companyBName} — ${resolvedNextGame.sector}. Make your pick before lockout!`
                : `${resolvedNextGame.companyAName} vs ${resolvedNextGame.companyBName}. Make your pick before lockout!`,
              url: `/game`,
              tag: `munymo-game-${resolvedNextGame.id}`,
            },
            forMilestone: (n) => ({
              title: `Today is your ${n}th game`,
              body: `${resolvedNextGame.companyATicker} vs ${resolvedNextGame.companyBTicker} is live. Make it count.`,
              url: `/game`,
            }),
          });
        } catch (err) {
          console.warn("[Push] New game push notification failed:", err);
        }
      }
      })().catch((err) => console.error("[endOfDay] Detached notification fan-out crashed:", err));

      return {
        success: true,
        nextGameId: resolvedNextGame.id,
        nextGameCreated,
        // The ACTUAL next game — activated staged / kept queued / freshly
        // created. Callers report this, not a discarded proposal.
        nextGameDate: resolvedNextGame.gameDate,
        nextGameTickers: `${resolvedNextGame.companyATicker} vs ${resolvedNextGame.companyBTicker}`,
      };
    }),

  listPlayers: adminProcedure.query(async () => {
    // getPlayersForAdmin, not getAllUsers: the admin table needs the canonical
    // away status from streak_records plus real push-device counts, neither of
    // which lives on the users row.
    return getPlayersForAdmin();
  }),

  resetPlayerPick: adminProcedure
    .input(z.object({ userId: z.number(), gameId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await import("./db").then((m) => m.getDb());
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const { playerPicks } = await import("../drizzle/schema.js");
      const { and, eq } = await import("drizzle-orm");
      await db.delete(playerPicks).where(
        and(eq(playerPicks.userId, input.userId), eq(playerPicks.gameId, input.gameId))
      );
      await writeAuditLog(ctx.user.id, "reset_player_pick", "game", input.gameId, JSON.stringify({ targetUserId: input.userId }));
      return { success: true };
    }),

  listAllGames: adminProcedure
    .input(z.object({ limit: z.number().default(50), offset: z.number().default(0) }))
    .query(async ({ input }) => {
      return listGames(input.limit, input.offset);
    }),

  getGameDetail: adminProcedure
    .input(z.object({ gameId: z.number() }))
    .query(async ({ input }) => {
      const game = await getGameById(input.gameId);
      if (!game) throw new TRPCError({ code: "NOT_FOUND" });
      const research = await getResearchByGameId(input.gameId);
      const question = await getValidationQuestion(input.gameId);
      const picks = await getPicksForGame(input.gameId);
      const stats = await getCommunityStats(input.gameId);
      return { game, research, question, picks, stats };
    }),

  // Send a test push notification to the calling admin's own devices.
  // Used to verify VAPID keys and subscriptions end-to-end without waiting
  // for a real end-of-day run.
  sendTestPush: adminProcedure.mutation(async ({ ctx }) => {
    const { sendPushToUsers } = await import("./push");
    const result = await sendPushToUsers([ctx.user.id], {
      title: "Munymo test notification",
      body: "If you can see this, push notifications are working. 🎉",
      url: "/",
      tag: "munymo-test-push",
    });
    return result;
  }),
});

// ─── Streak Helper ────────────────────────────────────────────────────────────

async function updateStreakForPlayer(userId: number, gameDate: string, isCorrect: boolean) {
  const streak = await getStreakForUser(userId);
  if (!streak) {
    await initStreakForUser(userId);
    await updateStreak(userId, 1, 1, gameDate);
    // New user: set win/lose streaks from first result
    const newWinStreak = isCorrect ? 1 : 0;
    const newLoseStreak = isCorrect ? 0 : 1;
    await updateWinLoseStreak(userId, newWinStreak, newWinStreak, newLoseStreak);
    return;
  }
  const awayStatus = streak.awayStatus as "active" | "away" | "missing";
  // Count published game days strictly between last participation and today.
  // A gap of 0 means only non-trading days (weekends/holidays) were skipped
  // and the streak should increment, not reset (T1 fix).
  const missedTradingDays = streak.lastParticipationDate
    ? await countPublishedGameDaysBetween(streak.lastParticipationDate, gameDate)
    : 0;
  const { newCurrent, newLongest } = computeNewStreak(
    awayStatus,
    streak.lastParticipationDate,
    streak.currentStreak,
    streak.longestStreak,
    gameDate,
    missedTradingDays
  );
  await updateStreak(userId, newCurrent, newLongest, gameDate);
  // Update win/lose streaks
  const freshStreak = await getStreakForUser(userId);
  if (freshStreak) {
    const newWinStreak = isCorrect ? (freshStreak.currentWinStreak ?? 0) + 1 : 0;
    const newLoseStreak = isCorrect ? 0 : (freshStreak.currentLoseStreak ?? 0) + 1;
    const newLongestWin = Math.max(newWinStreak, freshStreak.longestWinStreak ?? 0);
    await updateWinLoseStreak(userId, newWinStreak, newLongestWin, newLoseStreak);
  }
}

// ─── Dashboard Router ───────────────────────────────────────────────────────────

const dashboardRouter = router({
  /** Get the current user's full profile including dashboard fields */
  getProfile: protectedProcedure.query(async ({ ctx }) => {
    const profile = await getUserById(ctx.user.id);
    if (!profile) return null;
    // publicName: what other players see on the leaderboard, so the "your
    // name on the leaderboard" prompt can show it before they choose one.
    return { ...profile, publicName: publicPlayerName(profile) };
  }),

  /** Update the user's custom display name (max 64 chars) */
  updateDisplayName: protectedProcedure
    .input(z.object({ displayName: z.string().min(1).max(64).nullable() }))
    .mutation(async ({ ctx, input }) => {
      await updateUserProfile(ctx.user.id, { displayName: input.displayName });
      return { success: true };
    }),

  /** Toggle Away Status on/off */
  setAwayStatus: protectedProcedure
    .input(z.object({ active: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      // Write to streak_records.awayStatus — the canonical field the streak engine reads
      const streakStatus = input.active ? "away" : "active";
      await setAwayStatus(ctx.user.id, streakStatus, ctx.user.id);
      // Keep users.awayStatus in sync for display purposes
      await updateUserProfile(ctx.user.id, { awayStatus: input.active });
      return { success: true };
    }),

  /** Update email/push notification opt-in preferences */
  setNotificationPrefs: protectedProcedure
    .input(z.object({
      emailOptIn: z.boolean().optional(),
      pushOptIn: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const data: { emailOptIn?: boolean; pushOptIn?: boolean } = {};
      if (input.emailOptIn !== undefined) data.emailOptIn = input.emailOptIn;
      if (input.pushOptIn !== undefined) data.pushOptIn = input.pushOptIn;
      await updateUserProfile(ctx.user.id, data);
      return { success: true };
    }),

  /** Soft-delete the account — sets deactivated=true and signs the user out */
  deactivateAccount: protectedProcedure
    .input(z.object({ confirm: z.literal(true) }))
    .mutation(async ({ ctx }) => {
      await updateUserProfile(ctx.user.id, { deactivated: true });
      return { success: true };
    }),

  /**
   * Permanently erase the account — the right-to-erasure path promised by the
   * privacy policy ("if you delete your account, we will remove your personal
   * data"). Distinct from deactivateAccount, which is reversible and keeps
   * everything.
   *
   * Clerk is deleted FIRST and our row scrubbed second, because Clerk holds the
   * authoritative copy of the email, name and credentials. If Clerk deletion
   * fails we abort having changed nothing, so the user can simply retry. The
   * reverse order would risk scrubbing our row — including the clerkId needed to
   * find them again — while their identity lived on in Clerk, unreachable.
   *
   * Game history is intentionally retained: it references the user only by
   * integer id, so it survives as anonymous data.
   */
  deleteAccount: protectedProcedure
    .input(z.object({ confirm: z.literal(true) }))
    .mutation(async ({ ctx }) => {
      const userId = ctx.user.id;
      const { clerkId } = ctx.user;

      if (clerkId) {
        const clerk = getClerkClient();
        if (!clerk) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Account deletion is unavailable right now. Nothing has been changed — please contact us.",
          });
        }
        try {
          await clerk.users.deleteUser(clerkId);
        } catch (err) {
          console.error("[deleteAccount] Clerk deletion failed; aborting before local erasure. userId:", userId, err);
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "We couldn't delete your account just now. Nothing has been changed — please try again.",
          });
        }
      }

      try {
        await eraseUserPersonalData(userId);
      } catch (err) {
        // Clerk identity is already gone, so the account is inaccessible, but
        // personal data is still in our database. This needs manual completion —
        // log loudly rather than reporting a success we didn't achieve.
        console.error(
          "[deleteAccount] ERASURE INCOMPLETE — Clerk user deleted but database scrub failed. Personal data remains for userId:",
          userId,
          err
        );
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            "Your sign-in was removed, but we hit an error clearing your data. Please contact us so we can finish it.",
        });
      }

      return { success: true };
    }),

  /** Get a summary of the user's stats for the dashboard */
  getStats: protectedProcedure.query(async ({ ctx }) => {
    console.log("[dashboard.getStats] userId:", ctx.user.id);

    // Fetch history and leaderboard stat together; fetch streak separately so a
    // schema-migration lag (missing win/lose columns) cannot kill the whole query.
    const [stat, history] = await Promise.all([
      getLeaderboardStatForUser(ctx.user.id),
      getPlayerScoreHistory(ctx.user.id),
    ]);

    console.log("[dashboard.getStats] history.length:", history.length);

    // Streak is fetched in isolation — if the DB columns don't exist yet (e.g.
    // pnpm db:push hasn't been run after a schema change) this won't crash stats.
    let streak: Awaited<ReturnType<typeof getStreakForUser>> | null = null;
    try {
      streak = (await getStreakForUser(ctx.user.id)) ?? null;
    } catch (err) {
      console.warn("[dashboard.getStats] streak fetch failed (schema migration pending?):", err);
    }

    const totalGames = history.length;
    const correctPredictions = history.filter((h) => h.predictionScore > 0).length;
    const accuracy = totalGames > 0 ? Math.round((correctPredictions / totalGames) * 100) : 0;
    const totalScore = history.reduce((sum, h) => sum + (h.totalScore ?? 0), 0);
    const validationCorrect = history.filter((h) => (h.validationScore ?? 0) > 0).length;
    const validationAccuracy = totalGames > 0 ? Math.round((validationCorrect / totalGames) * 100) : 0;

    // Compute leaderboard rank from the full leaderboard
    const leaderboard = await getLeaderboard();
    const rankIndex = leaderboard.findIndex((entry) => entry.userId === ctx.user.id);
    const leaderboardRank = rankIndex >= 0 ? rankIndex + 1 : null;

    // This month's season standing — the board players actually compete on.
    const seasonKey = currentSeasonKey();
    const window = seasonWindow(seasonKey);
    const seasonStandings = await getSeasonStandings(window.from, window.to);
    const mine = seasonStandings.find((s) => s.userId === ctx.user.id);
    const season = {
      key: seasonKey,
      label: seasonLabel(seasonKey),
      players: seasonStandings.length,
      points: mine?.points ?? 0,
      games: mine?.games ?? 0,
      rank: mine?.rank ?? null,
    };

    // Gut vs Research — the insight the two-pick mechanic exists to produce.
    const insight = computeGutVsResearch(await getPlayerPickOutcomes(ctx.user.id));
    const perfectGames = history.filter((h) => (h.totalScore ?? 0) === 100).length;

    return {
      season,
      insight,
      insightSummary: describeGutVsResearch(insight),
      perfectGames,
      totalGames,
      accuracy,
      totalScore,
      validationAccuracy,
      currentStreak: streak?.currentStreak ?? 0,
      longestStreak: streak?.longestStreak ?? 0,
      currentWinStreak: streak?.currentWinStreak ?? 0,
      longestWinStreak: streak?.longestWinStreak ?? 0,
      currentLoseStreak: streak?.currentLoseStreak ?? 0,
      awayStatus: streak?.awayStatus ?? "active",
      leaderboardRank,
      isQualified: stat ? isQualified(stat.gamesPlayed) : false,
      gamesPlayed: stat?.gamesPlayed ?? 0,
    };
  }),
});

// ─── Metrics Router ───────────────────────────────────────────────────────────

/**
 * Provides AI-generated plain-English explanations for research metrics.
 * Explanations are generated by LLM on first request and cached in the DB.
 */
const metricsRouter = router({
  /** Get (or generate) an explanation for a named metric */
  getExplanation: publicProcedure
    .input(z.object({ metricLabel: z.string().min(1).max(256) }))
    .query(async ({ input }) => {
      // 1. Static, hand-written explanation for the standard metrics — instant,
      // no DB round trip, no LLM call. Covers every metric the curation agent
      // produces (labels are ticker-prefixed, matched by suffix).
      const { getStaticMetricExplanation } = await import("./_core/metricExplanations");
      const staticExplanation = getStaticMetricExplanation(input.metricLabel);
      if (staticExplanation) return { explanation: staticExplanation, aiGenerated: false };

      // 2. Check cache (for any previously-generated one-off/custom labels)
      const cached = await getMetricExplanation(input.metricLabel);
      if (cached) return { explanation: cached.explanation, aiGenerated: cached.aiGenerated };

      // 3. Reject unknown labels — only generate for metrics that exist in game research
      const known = await isKnownMetricLabel(input.metricLabel);
      if (!known) return { explanation: "No explanation available.", aiGenerated: false };

      // 4. Generate via Claude (rare — only reached for custom/admin-entered labels)
      if (!ENV.anthropicApiKey) {
        console.error("[metrics.getExplanation] ANTHROPIC_API_KEY is not configured");
        return { explanation: "No explanation available.", aiGenerated: false };
      }

      let explanation: string;
      try {
        const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
        const client = new AnthropicClient({ apiKey: ENV.anthropicApiKey });
        const explanationStartedAt = Date.now();
        const response = await client.messages.create({
          model: "claude-opus-4-8",
          max_tokens: 400,
          system:
            "You are a financial educator writing for beginner investors. " +
            "Explain financial metrics clearly, concisely, and without jargon. " +
            "Always include: what the metric measures, what a high vs low value typically signals, " +
            "and why it might matter when comparing two companies. " +
            "Write in a friendly, conversational tone. Keep it under 120 words.",
          messages: [
            { role: "user", content: `Please explain the financial metric: "${input.metricLabel}"` },
          ],
        });
        // Running-costs ledger: one turn, its own runId, no user id (never throws).
        await recordAiTurn(
          { runId: newRunId("metric_explanation"), runKind: "metric_explanation", trigger: "player-request" },
          {
            model: "claude-opus-4-8",
            turnIndex: 1,
            usage: response.usage,
            stopReason: response.stop_reason,
            retries: 0,
            failedOver: false,
            durationMs: Date.now() - explanationStartedAt,
          }
        );
        const textBlock = response.content.find(
          (b): b is Anthropic.TextBlock => b.type === "text"
        );
        explanation = textBlock?.text?.trim() || "No explanation available.";
      } catch (err) {
        console.error("[metrics.getExplanation] Claude call failed:", err);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not generate explanation" });
      }

      // 5. Cache for future use
      await upsertMetricExplanation(input.metricLabel, explanation, true);

      return { explanation, aiGenerated: true };
    }),
});

// ─── Learning Hub Router ──────────────────────────────────────────────────────

const KNOWN_LESSON_IDS = new Set(ALL_LESSON_IDS);

const learnRouter = router({
  /** The caller's lesson completions */
  getProgress: protectedProcedure.query(async ({ ctx }) => {
    return getLessonProgressForUser(ctx.user.id);
  }),

  /** Record a lesson completion. First write wins for quizCorrect. */
  markComplete: protectedProcedure
    .input(z.object({ lessonId: z.string().min(1).max(32), quizCorrect: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      if (!KNOWN_LESSON_IDS.has(input.lessonId)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown lesson id" });
      }
      await markLessonComplete(ctx.user.id, input.lessonId, input.quizCorrect);
      return { ok: true } as const;
    }),
});

// ─── Push Notifications Router ──────────────────────────────────────────────

const pushRouter = router({
  /** Subscribe this device to push notifications */
  subscribe: protectedProcedure
    .input(
      z.object({
        endpoint: z.string().url(),
        p256dh: z.string(),
        auth: z.string(),
        userAgent: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await import("./db").then((m) => m.getDb());
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB unavailable" });
      const { pushSubscriptions } = await import("../drizzle/schema");
      const { eq, and } = await import("drizzle-orm");
      const endpointHash = hashEndpoint(input.endpoint);
      // Upsert: update if same device re-subscribes (keys may rotate)
      const existing = await db
        .select({ id: pushSubscriptions.id })
        .from(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, ctx.user.id),
            eq(pushSubscriptions.endpointHash, endpointHash)
          )
        )
        .limit(1);
      if (existing.length > 0) {
        await db
          .update(pushSubscriptions)
          .set({ p256dh: input.p256dh, auth: input.auth, userAgent: input.userAgent })
          .where(eq(pushSubscriptions.id, existing[0].id));
      } else {
        await db.insert(pushSubscriptions).values({
          userId: ctx.user.id,
          endpoint: input.endpoint,
          endpointHash,
          p256dh: input.p256dh,
          auth: input.auth,
          userAgent: input.userAgent,
        });
      }
      // Registering a device is an explicit opt-in — clear any stale
      // pushOptIn=false so end-of-day broadcasts actually reach this user.
      const { users } = await import("../drizzle/schema");
      await db.update(users).set({ pushOptIn: true }).where(eq(users.id, ctx.user.id));
      return { ok: true };
    }),

  /** Unsubscribe this device */
  unsubscribe: protectedProcedure
    .input(z.object({ endpoint: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const db = await import("./db").then((m) => m.getDb());
      if (!db) return { ok: true };
      const { pushSubscriptions } = await import("../drizzle/schema");
      const { eq, and } = await import("drizzle-orm");
      const endpointHash = hashEndpoint(input.endpoint);
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, ctx.user.id),
            eq(pushSubscriptions.endpointHash, endpointHash)
          )
        );
      // Switching push off is a decision about the account, not just this
      // device — record it, so the self-healing re-subscribe on the next
      // launch does not quietly turn notifications back on.
      const { users } = await import("../drizzle/schema");
      await db.update(users).set({ pushOptIn: false }).where(eq(users.id, ctx.user.id));
      return { ok: true };
    }),

  /** Check if this user has any active push subscriptions */
  status: protectedProcedure.query(async ({ ctx }) => {
    const db = await import("./db").then((m) => m.getDb());
    if (!db) return { subscribed: false, count: 0, optIn: ctx.user.pushOptIn !== false };
    const { pushSubscriptions } = await import("../drizzle/schema");
    const { eq } = await import("drizzle-orm");
    const subs = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, ctx.user.id));
    // `optIn` is the ACCOUNT's preference and the source of truth; a device
    // subscription is plumbing that browsers lose on their own. The client
    // uses this to quietly re-create a subscription that has gone missing.
    return { subscribed: subs.length > 0, count: subs.length, optIn: ctx.user.pushOptIn !== false };
  }),

  /**
   * The "Notifications are on" test, sent right after a player turns push on so
   * they see what it will look like. Goes only to the caller; one per minute,
   * and when limited it returns quietly rather than erroring (the client fires
   * it without waiting).
   */
  sendTest: protectedProcedure.mutation(async ({ ctx }) => {
    if (!claimPushTest(ctx.user.id)) return { sent: false as const, limited: true as const };
    const { sendPushToUsers } = await import("./push");
    const result = await sendPushToUsers([ctx.user.id], {
      title: "Notifications are on",
      body: "Your result will arrive like this.",
      url: "/game",
      tag: "munymo-test",
    });
    return { sent: result.sent > 0, limited: false as const };
  }),

  /** VAPID public key — needed by the browser to subscribe */
  vapidPublicKey: publicProcedure.query(() => {
    return { key: process.env.VAPID_PUBLIC_KEY ?? "" };
  }),
});

// ─── Feedback Router ──────────────────────────────────────────────────────────

// Per-user cooldown so a stuck retry loop (or mischief) can't flood the
// feedback inbox. In-memory is fine: single Railway instance, and losing the
// cooldown on restart is harmless.
const FEEDBACK_COOLDOWN_MS = 60_000;
const lastFeedbackAt = new Map<number, number>();

const feedbackRouter = router({
  submit: protectedProcedure
    .input(z.object({ message: z.string().trim().min(3).max(5000) }))
    .mutation(async ({ ctx, input }) => {
      const prev = lastFeedbackAt.get(ctx.user.id);
      if (prev && Date.now() - prev < FEEDBACK_COOLDOWN_MS) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Please wait a minute before sending more feedback.",
        });
      }

      const { subject, html } = buildFeedbackEmail({
        playerName: ctx.user.displayName ?? ctx.user.name,
        email: ctx.user.email,
        userId: ctx.user.id,
        message: input.message,
      });
      const result = await sendEmail({ to: FEEDBACK_ADDRESS, subject, html });
      if (!result.success) {
        // Be honest with the player rather than swallowing a lost message.
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Your feedback couldn't be sent right now — please try again shortly.",
        });
      }
      lastFeedbackAt.set(ctx.user.id, Date.now());
      return { ok: true } as const;
    }),
});

// ─── Markets Router ───────────────────────────────────────────────────────────

// The survey is open to anonymous visitors, so cap how often one address can
// write. In-memory is fine for the same reason as the feedback cooldown: a
// single Railway instance, and losing the window on restart is harmless.
const VOTE_WINDOW_MS = 60 * 60_000;
const VOTE_MAX_PER_WINDOW = 10;
const voteHits = new Map<string, number[]>();

function voteAllowed(address: string, now = Date.now()): boolean {
  const recent = (voteHits.get(address) ?? []).filter((t) => now - t < VOTE_WINDOW_MS);
  if (recent.length >= VOTE_MAX_PER_WINDOW) {
    voteHits.set(address, recent);
    return false;
  }
  recent.push(now);
  voteHits.set(address, recent);
  // Keep the map from growing without bound on a long-lived process.
  if (voteHits.size > 5000) {
    voteHits.forEach((times, key) => {
      if (times.every((t) => now - t >= VOTE_WINDOW_MS)) voteHits.delete(key);
    });
  }
  return true;
}

function headerValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

const marketsRouter = router({
  // Landing page "which market would you play?" survey. Public: the visitors
  // most worth hearing from have not signed up because their market is missing.
  vote: publicProcedure
    .input(
      z.object({
        markets: z.array(z.enum(MARKET_CODES)).min(1).max(MAX_MARKET_PICKS),
        otherText: z.string().trim().max(120).optional(),
        anonKey: z.string().max(64).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const voterKey = resolveVoterKey(ctx.user?.id, input.anonKey);
      if (!voterKey) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Your vote couldn't be recorded — please try again." });
      }

      const address =
        headerValue(ctx.req.headers["cf-connecting-ip"]) ?? ctx.req.ip ?? "unknown";
      if (!voteAllowed(address)) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "That's a lot of votes from one place — please try again later.",
        });
      }

      // Cloudflare's country for the request. "XX" (unknown) and "T1" (Tor)
      // are not countries; store null rather than a misleading code.
      const cfCountry = headerValue(ctx.req.headers["cf-ipcountry"])?.toUpperCase();
      const visitorCountry =
        cfCountry && /^[A-Z]{2}$/.test(cfCountry) && cfCountry !== "XX" && cfCountry !== "T1"
          ? cfCountry
          : null;

      const picks = normalizeMarketPicks(input.markets);
      try {
        await recordMarketVote({
          voterKey,
          userId: ctx.user?.id ?? null,
          firstChoice: picks[0],
          secondChoice: picks[1] ?? null,
          thirdChoice: picks[2] ?? null,
          otherText: picks.includes("OTHER") ? input.otherText || null : null,
          visitorCountry,
        });
      } catch (err) {
        console.error("[markets.vote] failed to record vote:", err);
        // Be honest rather than show a "recorded" pop-up for a lost vote.
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Your vote couldn't be recorded right now — please try again shortly.",
        });
      }
      return { ok: true, markets: picks } as const;
    }),
});

// ─── App Router ───────────────────────────────────────────────────────────────
export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    // Logout is handled client-side by Clerk; this endpoint exists for compatibility
    logout: publicProcedure.mutation(() => {
      return { success: true } as const;
    }),
  }),
  games: gamesRouter,
  picks: picksRouter,
  scores: scoresRouter,
  leaderboard: leaderboardRouter,
  practice: practiceRouter,
  streaks: streaksRouter,
  admin: adminRouter,
  owner: ownerRouter,
  dashboard: dashboardRouter,
    metrics: metricsRouter,
  push: pushRouter,
  referral: referralRouter,
  feedback: feedbackRouter,
  markets: marketsRouter,
  learn: learnRouter,
});
export type AppRouter = typeof appRouter;

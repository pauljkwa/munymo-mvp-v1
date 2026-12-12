import {
  bigint,
  boolean,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

// ─── Users ────────────────────────────────────────────────────────────────────

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  // Clerk user ID — primary identity key going forward
  clerkId: varchar("clerkId", { length: 64 }).unique(),
  // Legacy Manus openId — kept for backward compatibility, nullable
  openId: varchar("openId", { length: 64 }).unique(),
  name: text("name"),
  // Custom display name set by the user (overrides name from OAuth)
  displayName: varchar("displayName", { length: 64 }),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  // Membership tier
  tier: mysqlEnum("tier", ["free", "premium"]).default("free").notNull(),
  // Away Status — when true, streak is protected
  awayStatus: boolean("awayStatus").default(false).notNull(),
  awayStatusUntil: timestamp("awayStatusUntil"),
  // Soft delete — deactivated users cannot sign in
  deactivated: boolean("deactivated").default(false).notNull(),
  // Notification preferences
  emailOptIn: boolean("emailOptIn").default(true).notNull(),
  pushOptIn: boolean("pushOptIn").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Daily Games ──────────────────────────────────────────────────────────────

/**
 * Status lifecycle:
 *   draft → active → locked → result_published | cancelled
 *
 * draft:             Admin has created the game; not yet visible to players.
 * active:            Game is live; players can submit Gut and Final Selections.
 * locked:            Lockout deadline has passed; no more picks accepted.
 * result_published:  Admin has published the outcome; scores calculated.
 * cancelled:         Game was cancelled; neutral for all players.
 */
export const dailyGames = mysqlTable(
  "daily_games",
  {
    id: int("id").autoincrement().primaryKey(),
    gameDate: varchar("gameDate", { length: 10 }).notNull(), // YYYY-MM-DD
    exchange: varchar("exchange", { length: 16 }).default("NASDAQ").notNull(), // e.g. NASDAQ, NYSE, ASX
    companyAName: varchar("companyAName", { length: 128 }).notNull(),
    companyATicker: varchar("companyATicker", { length: 16 }).notNull(),
    companyBName: varchar("companyBName", { length: 128 }).notNull(),
    companyBTicker: varchar("companyBTicker", { length: 16 }).notNull(),
    sector: varchar("sector", { length: 128 }),
    pairingRationale: text("pairingRationale"),
    // The specific news article that supplied the "buzz" signal for this
    // matchup — attributed on the game page with a link back to the source.
    sourceUrl: text("sourceUrl"),
    sourceTitle: varchar("sourceTitle", { length: 256 }),
    sourcePublisher: varchar("sourcePublisher", { length: 128 }),
    status: mysqlEnum("status", [
      "draft",
      "active",
      "locked",
      "result_published",
      "cancelled",
    ])
      .default("draft")
      .notNull(),
    winner: mysqlEnum("winner", ["A", "B"]), // null until result_published
    companyAPerf: decimal("companyAPerf", { precision: 7, scale: 3 }), // % change e.g. +2.450
    companyBPerf: decimal("companyBPerf", { precision: 7, scale: 3 }), // % change e.g. -1.230
    companyAStartPrice: decimal("companyAStartPrice", { precision: 12, scale: 4 }), // $ price at session open
    companyAEndPrice: decimal("companyAEndPrice", { precision: 12, scale: 4 }), // $ price at session close
    companyBStartPrice: decimal("companyBStartPrice", { precision: 12, scale: 4 }),
    companyBEndPrice: decimal("companyBEndPrice", { precision: 12, scale: 4 }),
    resultSummary: text("resultSummary"), // short paragraph summary of the matchup outcome
    hindsightSpotlight: text("hindsightSpotlight"), // educational debrief with 20/20 hindsight
    resultCommentary: text("resultCommentary"), // legacy field kept for compatibility
    /**
     * Scoring v2 (approved by Paul 2026-10-07). Mo's four metrics for the day —
     * the ones where the two companies differ most — by panel label (e.g.
     * "P/E Ratio"), with "Price trend" allowed for the chart. The player's
     * "your reason" step is chosen from these four.
     */
    highlightedMetrics: json("highlightedMetrics").$type<string[] | null>(),
    // Mo's one-sentence reason for each highlighted metric, written when the game is staged.
    // Keys are the exact labels stored in highlightedMetrics. Null for games staged before 2026-11.
    highlightedMetricNotes: json("highlightedMetricNotes").$type<Record<string, string> | null>(),
    // Mo's one-sentence "how it played out" per highlighted metric, written at settlement.
    highlightedMetricDebrief: json("highlightedMetricDebrief").$type<Record<string, string> | null>(),
    /**
     * Set at settlement from the open-to-close margin: "coin_toss" below
     * DAY_KIND_COIN_TOSS_MARGIN_PCT_POINTS, "clear" below 1 point, else
     * "decisive". The Hindsight Spotlight opens by naming it.
     */
    dayKind: mysqlEnum("dayKind", ["coin_toss", "clear", "decisive"]),
    lockoutAt: timestamp("lockoutAt"), // server-enforced deadline
    publishedAt: timestamp("publishedAt"),
    cancelledAt: timestamp("cancelledAt"),
    createdBy: int("createdBy").notNull(), // admin user id
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    gameDateUnique: uniqueIndex("daily_games_game_date_unique").on(table.gameDate),
  })
);

export type DailyGame = typeof dailyGames.$inferSelect;
export type InsertDailyGame = typeof dailyGames.$inferInsert;

// ─── Game Research ─────────────────────────────────────────────────────────────

/**
 * Active-game research is displayed on the game page while the game is live.
 * On result_published, a snapshot is taken and stored in researchSnapshot
 * for the Research Hub archive. The snapshot is immutable after that point.
 */
/**
 * ResearchMetric shape stored in the researchMetrics JSON column:
 * Array of { label: string, value: string } — admin-editable, up to 12 items.
 */
export type ResearchMetric = { label: string; value: string };

/** One OHLC bar. `time` is a unix timestamp in SECONDS (lightweight-charts). */
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type ChartSnapshot = {
  /** When the snapshot was taken. */
  capturedAt: string;
  /** Date of the last candle (YYYY-MM-DD) — the trading day before the game. */
  asOf: string;
  /** Daily candles keyed by ticker. */
  series: Record<string, Candle[]>;
};

export const gameResearch = mysqlTable("game_research", {
  id: int("id").autoincrement().primaryKey(),
  gameId: int("gameId").notNull().unique(),
  content: text("content").notNull(), // Markdown/rich text narrative
  researchSummary: text("researchSummary"), // plain-English beginner summary — default view for ALL tiers; full analysis is one tap away (research is fully free per tiers decision 2026-07-11)
  researchMetrics: json("researchMetrics").$type<ResearchMetric[]>(), // flexible key-value metrics
  researchSnapshot: text("researchSnapshot"), // immutable copy taken at publish
  /**
   * Frozen OHLC price history for both tickers, captured at publish time so an
   * archived game can be practised with the chart a live player would have
   * seen. Shape: { capturedAt, asOf, series: { [ticker]: Candle[] } }.
   *
   * Deliberately DAILY candles ending the day BEFORE the game date. The live
   * chart also offers 1d (5-minute) and 5d (hourly) ranges, and both are
   * unusable here: an intraday chart of the game day IS the result, and the
   * 5-day window contains it. Storing only daily candles up to the prior close
   * makes leaking the outcome impossible by construction rather than by a UI
   * rule someone could later loosen.
   */
  chartSnapshot: json("chartSnapshot").$type<ChartSnapshot | null>(),
  metricsSnapshot: json("metricsSnapshot").$type<ResearchMetric[]>(), // immutable metrics copy
  snapshotTakenAt: timestamp("snapshotTakenAt"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type GameResearch = typeof gameResearch.$inferSelect;
export type InsertGameResearch = typeof gameResearch.$inferInsert;

// ─── Validation Questions ─────────────────────────────────────────────────────

export const validationQuestions = mysqlTable("validation_questions", {
  id: int("id").autoincrement().primaryKey(),
  gameId: int("gameId").notNull().unique(), // one question per game
  questionType: mysqlEnum("questionType", [
    "multiple_choice",
    "yes_no",
    "true_false",
  ]).notNull(),
  questionText: text("questionText").notNull(),
  /**
   * For multiple_choice: JSON array of option strings e.g. ["A","B","C","D"]
   * For yes_no / true_false: null (options are implicit)
   */
  options: json("options").$type<string[]>(),
  correctAnswer: varchar("correctAnswer", { length: 256 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ValidationQuestion = typeof validationQuestions.$inferSelect;
export type InsertValidationQuestion =
  typeof validationQuestions.$inferInsert;

// ─── Player Picks ─────────────────────────────────────────────────────────────

export const playerPicks = mysqlTable(
  "player_picks",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    gameId: int("gameId").notNull(),
    gutSelection: mysqlEnum("gutSelection", ["A", "B"]), // null until submitted
    gutSubmittedAt: timestamp("gutSubmittedAt"),
    finalSelection: mysqlEnum("finalSelection", ["A", "B"]), // null until submitted
    finalSubmittedAt: timestamp("finalSubmittedAt"),
    /**
     * Scoring v2 "your reason": one of the game's highlightedMetrics and the
     * company the player says it favors. Marked on consistency with
     * finalSelection (and, where the metric has an objective direction, on
     * reading it the right way round). Never marked against the market result.
     */
    reasonMetric: varchar("reasonMetric", { length: 64 }),
    reasonSide: mysqlEnum("reasonSide", ["A", "B"]),
    /** Scoring v2 confidence on the final pick; Coin Flip always declares tossup. */
    confidence: mysqlEnum("confidence", ["tossup", "leaning", "confident"]),
    validationAnswer: varchar("validationAnswer", { length: 256 }),
    validationAnswerTimeMs: int("validationAnswerTimeMs"), // ms from question display to answer submit
    validationSubmittedAt: timestamp("validationSubmittedAt"),
    isLocked: boolean("isLocked").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    userGameUnique: uniqueIndex("player_picks_user_game_unique").on(table.userId, table.gameId),
  })
);

export type PlayerPick = typeof playerPicks.$inferSelect;
export type InsertPlayerPick = typeof playerPicks.$inferInsert;

// ─── Daily Scores ─────────────────────────────────────────────────────────────

/**
 * Calculated server-side only, never accepted from client.
 *
 * Scoring v2 (from 2026-10-08; weights in shared/const SCORE_WEIGHTS):
 *   predictionScore: the call (0 or SCORE_WEIGHTS.call)
 *   reasonScore:     "your reason" (0 or SCORE_WEIGHTS.reason)
 *   confidenceScore: from the published confidence table
 *   validationScore: reading check (0 or SCORE_WEIGHTS.check; no time decay)
 *   totalScore:      the sum (0–100)
 * Rows scored before v2 keep their 80/20 numbers; reasonScore and
 * confidenceScore are 0 there (Discussion 8: the past is left as it was).
 */
export const dailyScores = mysqlTable(
  "daily_scores",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    gameId: int("gameId").notNull(),
    predictionScore: int("predictionScore").notNull().default(0),
    validationScore: int("validationScore").notNull().default(0),
    reasonScore: int("reasonScore").notNull().default(0),
    confidenceScore: int("confidenceScore").notNull().default(0),
    totalScore: int("totalScore").notNull().default(0), // 0–100
    calculatedAt: timestamp("calculatedAt").defaultNow().notNull(),
  },
  (table) => ({
    userGameUnique: uniqueIndex("daily_scores_user_game_unique").on(table.userId, table.gameId),
  })
);

export type DailyScore = typeof dailyScores.$inferSelect;
export type InsertDailyScore = typeof dailyScores.$inferInsert;

// ─── Leaderboard Stats ────────────────────────────────────────────────────────

/**
 * Materialised per-player leaderboard data, recalculated on each result publish.
 * qualificationStatus: 'qualified' when gamesPlayed >= 20, else 'pending'
 */
export const leaderboardStats = mysqlTable("leaderboard_stats", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  gamesPlayed: int("gamesPlayed").notNull().default(0),
  totalScore: bigint("totalScore", { mode: "number" }).notNull().default(0),
  averageDailyScore: decimal("averageDailyScore", {
    precision: 6,
    scale: 2,
  })
    .notNull()
    .default("0.00"),
  qualificationStatus: mysqlEnum("qualificationStatus", [
    "pending",
    "qualified",
  ])
    .notNull()
    .default("pending"),
  lastUpdatedAt: timestamp("lastUpdatedAt").defaultNow().notNull(),
});

export type LeaderboardStat = typeof leaderboardStats.$inferSelect;
export type InsertLeaderboardStat = typeof leaderboardStats.$inferInsert;

// ─── Streak Records ───────────────────────────────────────────────────────────

/**
 * awayStatus:
 *   null / 'active'  — normal participation
 *   'away'           — streak preserved, game not counted as missed
 *   'missing'        — streak broken
 */
export const streakRecords = mysqlTable("streak_records", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  currentStreak: int("currentStreak").notNull().default(0),
  longestStreak: int("longestStreak").notNull().default(0),
  currentWinStreak: int("currentWinStreak").notNull().default(0),
  longestWinStreak: int("longestWinStreak").notNull().default(0),
  currentLoseStreak: int("currentLoseStreak").notNull().default(0),
  lastParticipationDate: varchar("lastParticipationDate", { length: 10 }), // YYYY-MM-DD
  awayStatus: mysqlEnum("awayStatus", ["active", "away", "missing"])
    .notNull()
    .default("active"),
  awayStatusSetAt: timestamp("awayStatusSetAt"),
  awayStatusSetBy: int("awayStatusSetBy"), // admin user id
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type StreakRecord = typeof streakRecords.$inferSelect;
export type InsertStreakRecord = typeof streakRecords.$inferInsert;

// ─── Community Stats ──────────────────────────────────────────────────────────

/**
 * Computed after result_published. Shows what percentage of players picked
 * each company in both Gut and Final Selections.
 */
export const gameCommunityStats = mysqlTable("game_community_stats", {
  id: int("id").autoincrement().primaryKey(),
  gameId: int("gameId").notNull().unique(),
  totalParticipants: int("totalParticipants").notNull().default(0),
  gutPctA: decimal("gutPctA", { precision: 5, scale: 2 }).notNull().default("0.00"),
  gutPctB: decimal("gutPctB", { precision: 5, scale: 2 }).notNull().default("0.00"),
  finalPctA: decimal("finalPctA", { precision: 5, scale: 2 }).notNull().default("0.00"),
  finalPctB: decimal("finalPctB", { precision: 5, scale: 2 }).notNull().default("0.00"),
  validationCorrectPct: decimal("validationCorrectPct", {
    precision: 5,
    scale: 2,
  })
    .notNull()
    .default("0.00"),
  computedAt: timestamp("computedAt").defaultNow().notNull(),
});

export type GameCommunityStats = typeof gameCommunityStats.$inferSelect;
export type InsertGameCommunityStats = typeof gameCommunityStats.$inferInsert;

// ─── Metric Explanations ────────────────────────────────────────────────────────

/**
 * AI-generated plain-English explanations for research metrics.
 * Keyed by a normalised metric name (lowercase, trimmed).
 * Generated by LLM on first use and cached indefinitely.
 * Admin can override the explanation text at any time.
 */
export const metricExplanations = mysqlTable("metric_explanations", {
  id: int("id").autoincrement().primaryKey(),
  // Normalised key: lowercase, trimmed, e.g. "p/e ratio", "revenue growth"
  metricKey: varchar("metricKey", { length: 256 }).notNull().unique(),
  // The original label as first submitted (for display reference)
  metricLabel: varchar("metricLabel", { length: 256 }).notNull(),
  // Plain-English explanation generated by LLM (or overridden by admin)
  explanation: text("explanation").notNull(),
  // Whether this was AI-generated (true) or manually written/overridden (false)
  aiGenerated: boolean("aiGenerated").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type MetricExplanation = typeof metricExplanations.$inferSelect;
export type InsertMetricExplanation = typeof metricExplanations.$inferInsert;

// ─── Push Subscriptions ─────────────────────────────────────────────────────

/**
 * Web Push API subscriptions stored per user per device.
 * Each device has a unique endpoint URL. A user may have multiple devices.
 * endpoint is the unique identifier — used to deduplicate and clean up expired subs.
 */
export const pushSubscriptions = mysqlTable(
  "push_subscriptions",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    // The push service endpoint URL (unique per device/browser)
    // Stored as text but we use endpointHash for deduplication
    endpoint: text("endpoint").notNull(),
    // SHA-256 hash of endpoint for unique index (text can't be indexed directly)
    endpointHash: varchar("endpointHash", { length: 64 }).notNull(),
    // Encryption keys from the browser's PushSubscription object
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    // User agent hint for display purposes
    userAgent: varchar("userAgent", { length: 512 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    userEndpointUnique: uniqueIndex("push_subscriptions_user_endpoint_unique").on(
      table.userId,
      table.endpointHash
    ),
  })
);

export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type InsertPushSubscription = typeof pushSubscriptions.$inferInsert;

// ─── Referral Codes ──────────────────────────────────────────────────────────

/**
 * One row per physical merch item OR one per member (personal code).
 * Each carries a unique QR code pointing to munymo.com/r/[code].
 *
 * Lifecycle:
 *   unassigned  — code generated, item not yet shipped / claimed
 *   active      — owner has scanned and enrolled the code; referrals are live
 *   suspended   — admin has suspended this code (abuse, lost item, etc.)
 *
 * When status = 'active', every subsequent scan by a non-owner opens the
 * landing page with a referral cookie. If that visitor signs up within the
 * attribution window, a referral_event row is created and the owner is credited.
 */
export const referralCodes = mysqlTable("referral_codes", {
  id: int("id").autoincrement().primaryKey(),
  // 8-character alphanumeric code, e.g. "X7K2M9PQ" — embedded in the QR URL
  code: varchar("code", { length: 16 }).notNull().unique(),
  // Merch item type for display / analytics
  merchType: mysqlEnum("merchType", ["mug", "tshirt", "other"])
    .default("other")
    .notNull(),
  // Batch identifier — links a code to a production/fulfilment run
  batchId: varchar("batchId", { length: 64 }),
  // The Munymo user who owns this code (null until enrolled)
  ownerId: int("ownerId"),
  // Set only on a member's PERSONAL referral code (one per member, never
  // changes once issued). NULL for merch-batch codes. Unique, so the database
  // itself guarantees one personal code per member.
  memberUserId: int("memberUserId").unique(),
  // Lifecycle status
  status: mysqlEnum("status", ["unassigned", "active", "suspended"])
    .default("unassigned")
    .notNull(),
  // Timestamp when the owner enrolled (claimed) this code
  enrolledAt: timestamp("enrolledAt"),
  // Running totals — denormalised for fast dashboard queries
  totalScans: int("totalScans").notNull().default(0),
  totalSignups: int("totalSignups").notNull().default(0),
  // Admin notes
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ReferralCode = typeof referralCodes.$inferSelect;
export type InsertReferralCode = typeof referralCodes.$inferInsert;

// ─── Referral Events ──────────────────────────────────────────────────────────

/**
 * One row per meaningful referral interaction.
 *
 * eventType:
 *   scan    — someone scanned the QR code (may or may not sign up)
 *   signup  — a scan led to a new user registration within the attribution window
 *
 * For 'signup' events, referredUserId is populated once the new user is created.
 * The attribution window is 30 days from the scan timestamp.
 */
export const referralEvents = mysqlTable("referral_events", {
  id: int("id").autoincrement().primaryKey(),
  referralCodeId: int("referralCodeId").notNull(),
  eventType: mysqlEnum("eventType", ["scan", "signup"]).notNull(),
  // The new user who signed up (null for scan events)
  referredUserId: int("referredUserId"),
  // The owner of the code at the time of this event (denormalised for history)
  ownerIdAtEvent: int("ownerIdAtEvent"),
  // Anonymous fingerprint for deduplicating repeat scans from the same device
  // SHA-256 of (IP + User-Agent) — never stored raw
  deviceFingerprint: varchar("deviceFingerprint", { length: 64 }),
  // UTM / referral cookie value set on the visitor's browser
  referralCookie: varchar("referralCookie", { length: 64 }),
  // Attribution: was this scan within the 30-day window of a prior scan?
  attributed: boolean("attributed").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ReferralEvent = typeof referralEvents.$inferSelect;
export type InsertReferralEvent = typeof referralEvents.$inferInsert;

// ─── Guest Funnel Events ────────────────────────────────────────────────────────

/**
 * Anonymous step counts for signed-out visitors (2026-12-08). Guest picks live
 * only in the visitor's browser, so without this there is no way to tell
 * whether someone who clicked an invite link played at all. One row per
 * (visitor, step, game) at most, written by POST /api/guest-step.
 *
 * visitorId is a random id made in the visitor's browser. It is not tied to an
 * account, an IP address or a device fingerprint, and no pick content is stored.
 * step is free text validated against GUEST_FUNNEL_STEPS (shared/guestFunnel.ts)
 * so a new step never needs a schema change.
 */
export const guestFunnelEvents = mysqlTable(
  "guest_funnel_events",
  {
    id: int("id").autoincrement().primaryKey(),
    visitorId: varchar("visitorId", { length: 36 }).notNull(),
    step: varchar("step", { length: 32 }).notNull(),
    gameId: int("gameId"),
    // Referral or channel code from the munymo_ref cookie, when present
    refCode: varchar("refCode", { length: 16 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => ({
    createdAtIdx: index("guest_funnel_events_createdAt_idx").on(table.createdAt),
    visitorIdx: index("guest_funnel_events_visitorId_idx").on(table.visitorId),
  })
);

export type GuestFunnelEvent = typeof guestFunnelEvents.$inferSelect;
export type InsertGuestFunnelEvent = typeof guestFunnelEvents.$inferInsert;

// ─── Outbound Article Clicks ────────────────────────────────────────────────────

/**
 * One row per click on a daily-matchup source-article link. Powers the
 * "how much traffic are we sending publishers" reporting used to prove the
 * outbound-referral / guerrilla-marketing strategy (see the game source links
 * in DailyGame.tsx / ArchiveGame.tsx). Every column except id/createdAt is
 * nullable so a click is never lost to a missing field.
 */
export const outboundClicks = mysqlTable("outbound_clicks", {
  id: int("id").autoincrement().primaryKey(),
  // Which game's source article was clicked (null if unknown)
  gameId: int("gameId"),
  // The logged-in user who clicked, or null for anonymous/logged-out visitors
  userId: int("userId"),
  // Denormalised publisher name (e.g. "Reuters") for easy aggregation
  publisher: varchar("publisher", { length: 128 }),
  // The article URL that was opened
  sourceUrl: text("sourceUrl"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type OutboundClick = typeof outboundClicks.$inferSelect;
export type InsertOutboundClick = typeof outboundClicks.$inferInsert;

// ─── Admin Audit Log ──────────────────────────────────────────────────────────

export const adminAuditLog = mysqlTable("admin_audit_log", {
  id: int("id").autoincrement().primaryKey(),
  adminId: int("adminId").notNull(),
  action: varchar("action", { length: 64 }).notNull(),
  targetType: varchar("targetType", { length: 64 }), // e.g. 'game', 'player'
  targetId: int("targetId"),
  detail: text("detail"), // JSON or human-readable description
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AdminAuditLog = typeof adminAuditLog.$inferSelect;
export type InsertAdminAuditLog = typeof adminAuditLog.$inferInsert;

// ─── Learning Hub — Lesson Progress ───────────────────────────────────────────

/**
 * One row per (user, lesson) completion. Lessons themselves are static
 * content shipped in the client bundle (client/src/content/lessons/) — this
 * table only tracks who has completed what, for the Hub's completion rings
 * and the future MunyIQ/review-card work.
 */
export const lessonProgress = mysqlTable(
  "lesson_progress",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    lessonId: varchar("lessonId", { length: 32 }).notNull(), // e.g. "l100-1"
    completedAt: timestamp("completedAt").defaultNow().notNull(),
    // Whether the player's first quiz attempt on this lesson was correct —
    // captured now for future MunyIQ/review-card work, not yet used.
    quizCorrect: boolean("quizCorrect").notNull(),
  },
  (table) => ({
    userLessonUnique: uniqueIndex("lesson_progress_user_lesson_unique").on(
      table.userId,
      table.lessonId
    ),
  })
);

export type LessonProgress = typeof lessonProgress.$inferSelect;
export type InsertLessonProgress = typeof lessonProgress.$inferInsert;

// ─── Practice Picks ───────────────────────────────────────────────────────────

/**
 * Plays of ARCHIVED games, kept deliberately separate from `player_picks`.
 *
 * A separate table rather than an `isPractice` flag on player_picks: that table
 * feeds getPlayerScoreHistory → upsertLeaderboardStat → the ranked leaderboard,
 * and every one of those queries would have needed a filter. One forgotten
 * WHERE clause and practice results silently pollute the competitive board —
 * exactly the failure this feature must never have. Separation makes that
 * impossible by construction rather than by vigilance.
 *
 * Practice results never touch the leaderboard, streaks, or daily_scores. They
 * score into the player's own stats only. The reason is integrity: an archived
 * matchup's outcome already happened and is lookup-able — the research prose
 * names dated news events — so ranking a practice score alongside a real
 * prediction would compare predicting an unknown future with predicting a
 * knowable past.
 *
 * Scores are stored on the row itself (rather than in daily_scores) so practice
 * can never be mistaken for live play by anything reading that table.
 */
export const practicePicks = mysqlTable(
  "practice_picks",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    gameId: int("gameId").notNull(),

    gutSelection: mysqlEnum("gutSelection", ["A", "B"]),
    gutSubmittedAt: timestamp("gutSubmittedAt"),
    finalSelection: mysqlEnum("finalSelection", ["A", "B"]),
    finalSubmittedAt: timestamp("finalSubmittedAt"),

    validationAnswer: varchar("validationAnswer", { length: 256 }),
    validationAnswerTimeMs: int("validationAnswerTimeMs"),
    validationSubmittedAt: timestamp("validationSubmittedAt"),

    // Scoring v2 for practice (approved by Paul 2026-10-12): same "your reason"
    // and confidence as live play, scored at the moment the check is answered
    // because the result is already known. Null on plays made before v2.
    reasonMetric: varchar("reasonMetric", { length: 64 }),
    reasonSide: mysqlEnum("reasonSide", ["A", "B"]),
    confidence: mysqlEnum("confidence", ["tossup", "leaning", "confident"]),

    // Computed server-side at completion. v2 when the game has
    // highlightedMetrics (SCORE_WEIGHTS), otherwise the legacy 80/20 model.
    predictionScore: int("predictionScore"),
    validationScore: int("validationScore"),
    reasonScore: int("reasonScore"),
    confidenceScore: int("confidenceScore"),
    totalScore: int("totalScore"),
    // Set once the play is finished and the result revealed. Null means the
    // player started this archived game but hasn't finished it.
    completedAt: timestamp("completedAt"),

    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    // One practice play per game per player — an archived game can't be
    // replayed for a better score.
    userGameUnique: uniqueIndex("practice_picks_user_game_unique").on(
      table.userId,
      table.gameId
    ),
  })
);

export type PracticePick = typeof practicePicks.$inferSelect;
export type InsertPracticePick = typeof practicePicks.$inferInsert;

// ─── Market Votes ─────────────────────────────────────────────────────────────

/**
 * The landing page's "which market would you play?" survey (Road Ahead card).
 * One row per voter; voting again replaces the row.
 *
 * Voters rank up to three markets. `firstChoice` decides which country's game
 * to launch next; second/third choices measure appetite for playing several
 * markets at once. Market codes are country codes from shared/markets.ts
 * (plus "OTHER"), stored as plain strings so adding an option never needs a
 * migration.
 *
 * Open to anonymous visitors on purpose: the people most worth hearing from
 * are the ones who have NOT joined because their market is missing.
 * `voterKey` is "user:<id>" for a signed-in player or "anon:<random id from
 * the visitor's browser>". `visitorCountry` is Cloudflare's two-letter country
 * for the request — the "where our players are" number — never an IP address.
 */
export const marketVotes = mysqlTable(
  "market_votes",
  {
    id: int("id").autoincrement().primaryKey(),
    voterKey: varchar("voterKey", { length: 80 }).notNull(),
    userId: int("userId"),
    firstChoice: varchar("firstChoice", { length: 16 }).notNull(),
    secondChoice: varchar("secondChoice", { length: 16 }),
    thirdChoice: varchar("thirdChoice", { length: 16 }),
    // Free text when "OTHER" is among the picks
    otherText: varchar("otherText", { length: 120 }),
    visitorCountry: varchar("visitorCountry", { length: 2 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    voterUnique: uniqueIndex("market_votes_voter_unique").on(table.voterKey),
  })
);

export type MarketVote = typeof marketVotes.$inferSelect;
export type InsertMarketVote = typeof marketVotes.$inferInsert;

// ─── Running costs: AI usage log + vendor bills ───────────────────────────────
// Spec: references/running-costs-ledger-spec.md. Both tables are additive.

/**
 * One row per Anthropic API call made by the app (`rowKind = 'turn'`) plus one
 * summary row per run (`rowKind = 'run'`), with token counts and an estimated
 * dollar cost computed at write time (shared/aiPricing.ts). Aggregations must
 * filter on rowKind: a run row's cost is the sum of its turns, so summing both
 * kinds double-counts. No user id on purpose — a metric explanation is
 * triggered by a player but we record only that the call happened.
 */
export const aiUsageLog = mysqlTable(
  "ai_usage_log",
  {
    id: int("id").autoincrement().primaryKey(),
    // 'turn' (one API call) or 'run' (one summary row written when a run ends)
    rowKind: varchar("rowKind", { length: 8 }).notNull(),
    // Groups the turns of one run with its summary row:
    // `<runKind>-<epoch ms>-<4 random hex>`
    runId: varchar("runId", { length: 40 }).notNull(),
    // daily_combined | daily_results_only | staging | backfill_highlights | metric_explanation
    runKind: varchar("runKind", { length: 32 }).notNull(),
    // What started it: cron-1445, cron-1530-watchdog, cron-1615, watchdog-1715ET,
    // boot-sweep, admin-button, api-endpoint, admin-backfill, player-request, ...
    trigger: varchar("trigger", { length: 32 }).notNull(),
    // US-Eastern trading date the run was told (todayEt); null for one-off calls.
    // The key for "cost per game day".
    gameDate: varchar("gameDate", { length: 10 }),
    // The model that actually served the call, after any failover. Null on run rows.
    model: varchar("model", { length: 40 }),
    // 1-based position within the run. Null on run rows.
    turnIndex: int("turnIndex"),
    inputTokens: int("inputTokens"),
    cacheReadTokens: int("cacheReadTokens"),
    cacheWrite5mTokens: int("cacheWrite5mTokens"),
    cacheWrite1hTokens: int("cacheWrite1hTokens"),
    outputTokens: int("outputTokens"),
    webSearchRequests: int("webSearchRequests"),
    // end_turn | pause_turn | tool_use | max_tokens | refusal
    stopReason: varchar("stopReason", { length: 24 }),
    // Transient-error retries that preceded this successful turn
    retries: int("retries"),
    // True when the turn ran on the fallback model
    failedOver: boolean("failedOver").default(false).notNull(),
    // Null when the model was not in the rate table ("unpriced"). On run rows:
    // the sum of the run's turns.
    estimatedCostUsd: decimal("estimatedCostUsd", { precision: 10, scale: 6 }),
    // effectiveDate of the rate table used, so rows can be re-priced later
    pricingVersion: varchar("pricingVersion", { length: 10 }),
    // Run rows only: success | failed | skipped
    outcome: varchar("outcome", { length: 16 }),
    // Run rows only: the final error's message when failed
    errorMessage: text("errorMessage"),
    // Run rows only: how many payload submissions it took (freshness retries)
    submitAttempts: int("submitAttempts"),
    // Turn rows: wall time of the API call. Run rows: the whole run.
    durationMs: int("durationMs"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => ({
    createdAtIdx: index("ai_usage_log_createdAt_idx").on(table.createdAt),
    runIdIdx: index("ai_usage_log_runId_idx").on(table.runId),
    gameDateIdx: index("ai_usage_log_gameDate_idx").on(table.gameDate),
  })
);

export type AiUsageLog = typeof aiUsageLog.$inferSelect;
export type InsertAiUsageLog = typeof aiUsageLog.$inferInsert;

/**
 * Monthly ledger Paul fills in by hand from each vendor invoice. `category`
 * separates what Munymo costs to operate ('run') from what Paul pays to build
 * it ('build', e.g. the Claude Max plan). One row per (month, vendor): entering
 * the same vendor for the same month again replaces the figure.
 */
export const vendorCosts = mysqlTable(
  "vendor_costs",
  {
    id: int("id").autoincrement().primaryKey(),
    // Billing month on the invoice, YYYY-MM
    month: varchar("month", { length: 7 }).notNull(),
    vendor: varchar("vendor", { length: 40 }).notNull(),
    // 'run' or 'build'
    category: varchar("category", { length: 8 }).notNull(),
    // As printed on the invoice
    amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
    // Totals are shown per currency; no conversion is attempted
    currency: varchar("currency", { length: 3 }).default("USD").notNull(),
    note: varchar("note", { length: 200 }),
    // users.id of the admin who entered it
    enteredBy: int("enteredBy").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    monthVendorUnique: uniqueIndex("vendor_costs_month_vendor_unique").on(table.month, table.vendor),
  })
);

export type VendorCost = typeof vendorCosts.$inferSelect;
export type InsertVendorCost = typeof vendorCosts.$inferInsert;

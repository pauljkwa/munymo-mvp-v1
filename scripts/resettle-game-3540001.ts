/**
 * One-off: re-settle game 3540001 (FTNT vs NET, 2026-12-04) from FTNT to NET.
 *
 * WHY: the prices were right, the rule was wrong. Fortinet moved +4.1362%
 * open to close and Cloudflare +4.1383%. Settlement compared the two-decimal
 * figures (+4.14% each), called it a tie, and gave it to company A (FTNT) for
 * being listed first. Since 2026-12-05 the winner is decided on the exact
 * move (shared/settlement.ts), which makes NET the winner. Paul's decision,
 * 2026-12-05: fix the rule and re-settle this game.
 *
 * WHAT IT DOES (dry run by default; --apply to write):
 *   1. Re-settle from the prices ALREADY STORED on the row (they are not
 *      changed): winner B. Percentages and dayKind stay as they are.
 *   2. Replace resultSummary / hindsightSpotlight / highlightedMetricDebrief,
 *      which all described a tie decided by a tie-break rule. The new
 *      spotlight ends with a dated correction note.
 *   3. Re-score every final pick through the same scoring-v2 path
 *      closeAndScoreGame uses, refresh leaderboard stats, and rebuild the
 *      affected players' win/lose streaks from their full history.
 *   Community stats (pick percentages) are untouched — picks did not change.
 *   No emails or pushes are sent.
 *
 * Usage:
 *   npx tsx scripts/resettle-game-3540001.ts          # dry run
 *   npx tsx scripts/resettle-game-3540001.ts --apply
 */
import "dotenv/config";
import { and, asc, eq } from "drizzle-orm";
import {
  getDb,
  getGameById,
  getPicksForGame,
  getResearchByGameId,
  getValidationQuestion,
  insertDailyScore,
  updateGame,
  updateWinLoseStreak,
  upsertLeaderboardStat,
} from "../server/db";
import { dailyGames, dailyScores, streakRecords } from "../drizzle/schema";
import { calculateScoreV2, objectiveSideForMetric, settleFromPrices } from "../server/scoring";
import { valuesForMetric, type MetricRow } from "../server/highlightedMetrics";
import { PRICE_TREND_LABEL } from "../shared/const";
import { closeCallText } from "../shared/settlement";

const GAME_ID = 3540001;
const APPLY = process.argv.includes("--apply");

const RESULT_SUMMARY =
  "Fortinet opened at $171.17 and closed at $178.25, an open-to-close gain of 4.136%, while Cloudflare opened at $368.75 and " +
  "closed at $384.01, a gain of 4.138%. Both round to 4.14%, but Cloudflare moved a fraction more and takes the win by about " +
  "0.002 percentage points, the narrowest margin Munymo has recorded.";

const HINDSIGHT_SPOTLIGHT =
  "Today was a coin toss in the truest sense: both stocks show a 4.14% gain, and they are separated only in the third decimal. " +
  "Cloudflare rose 4.138% from open to close and Fortinet 4.136%, so Cloudflare won by about 0.002 percentage points. With a gap " +
  "this small, the result is too close to carry any real lesson about which company is fundamentally stronger right now; it " +
  "mostly reflects two stocks swept up together in the same news cycle.\n\n" +
  "The driver behind both moves was the same story: U.S. agencies, including the NSA, pushed organizations to accelerate " +
  "adoption of post-quantum encryption after reports of cryptography breakthroughs, and both Fortinet and Cloudflare were named " +
  "as beneficiaries. Fortinet got an extra kicker when Scotiabank upgraded the stock to Sector Outperform and lifted its price " +
  "target, citing the same post-quantum cybersecurity spending opportunity. Cloudflare, meanwhile, was highlighted for sitting in " +
  "the traffic path where post-quantum upgrades get deployed, and joined other major tech names in backing faster migration to " +
  "quantum-safe standards.\n\n" +
  "Because the catalyst applied to the whole cybersecurity group rather than to one company's execution, it is not surprising " +
  "that both stocks moved by almost the same amount. Players who picked either side based on company-specific strengths were " +
  "essentially riding the same wave, and a few cents on either closing price would have flipped the result.\n\n" +
  "The takeaway for future picks is to watch for sector-wide news events like regulatory warnings or industry-wide upgrade " +
  "cycles, which can compress the gap between two normally differentiated stocks into a true coin flip. On days like this, the " +
  "usual fundamentals-based debate between two companies takes a back seat to the shared news catalyst.\n\n" +
  "[Correction, 2026-12-05: this result was first published as a tie awarded to Fortinet, because the two moves were compared " +
  "after rounding to two decimals. Munymo now settles on the exact open-to-close move, which makes Cloudflare the winner. The " +
  "prices are unchanged. Scores for this game were recalculated.]";

const METRIC_DEBRIEF: Record<string, string> = {
  "P/E Ratio":
    "Fortinet's steadier GAAP profitability at a 48 P/E produced almost exactly the same move as unprofitable Cloudflare today, so this metric gets no credit for the outcome.",
  "Revenue Growth":
    "Cloudflare's faster 36% revenue growth pointed to the eventual winner, but a 0.002-point margin on a shared news catalyst is far too thin to credit growth rates for it.",
  "Analyst Consensus":
    "Cloudflare's Buy rating and higher target sat on the winning side, yet Fortinet got the same-day upgrade and finished a hair behind; consensus wasn't the deciding factor in a near dead heat.",
  "vs 52-Week High":
    "Cloudflare's smaller distance from its 52-week high gave it no real edge; both stocks surged together on the same news and finished a fraction apart.",
};

async function rebuildWinLoseStreaks(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, userId: number) {
  const rows = await db
    .select({ predictionScore: dailyScores.predictionScore, gameDate: dailyGames.gameDate })
    .from(dailyScores)
    .innerJoin(dailyGames, eq(dailyScores.gameId, dailyGames.id))
    .where(and(eq(dailyScores.userId, userId), eq(dailyGames.status, "result_published")))
    .orderBy(asc(dailyGames.gameDate), asc(dailyScores.gameId));
  let win = 0, lose = 0, longestWin = 0;
  for (const r of rows) {
    if (r.predictionScore > 0) { win += 1; lose = 0; longestWin = Math.max(longestWin, win); }
    else { lose += 1; win = 0; }
  }
  const [before] = await db.select().from(streakRecords).where(eq(streakRecords.userId, userId)).limit(1);
  return { before, after: { win, longestWin, lose } };
}

async function main() {
  const db = await getDb();
  if (!db) throw new Error("No DB connection — is DATABASE_URL set?");
  const game = await getGameById(GAME_ID);
  if (!game) throw new Error(`Game ${GAME_ID} not found`);
  if (game.companyATicker !== "FTNT" || game.companyBTicker !== "NET" || game.gameDate !== "2026-12-04") {
    throw new Error(`Game ${GAME_ID} is not FTNT vs NET on 2026-12-04 — refusing`);
  }
  if (game.status !== "result_published") throw new Error(`Game ${GAME_ID} is ${game.status}, not result_published — refusing`);
  console.log(`Game ${GAME_ID} ${game.companyATicker}/${game.companyBTicker} ${game.gameDate}: winner=${game.winner} ` +
    `A ${game.companyAStartPrice}→${game.companyAEndPrice} (${game.companyAPerf}%)  B ${game.companyBStartPrice}→${game.companyBEndPrice} (${game.companyBPerf}%) dayKind=${game.dayKind}`);

  const settled = settleFromPrices({
    tickerA: "FTNT", tickerB: "NET",
    companyAStartPrice: Number(game.companyAStartPrice), companyAEndPrice: Number(game.companyAEndPrice),
    companyBStartPrice: Number(game.companyBStartPrice), companyBEndPrice: Number(game.companyBEndPrice),
  });
  if ("error" in settled) throw new Error(settled.error);
  console.log(`→ exact settlement: winner ${settled.winner}, deadHeat=${settled.deadHeat}`);
  console.log(`→ note players will see: ${closeCallText(game)}`);
  if (settled.winner !== "B" || settled.deadHeat) throw new Error("Expected NET (B) to win on the stored prices");
  if (game.winner === "B") console.log("(winner is already B — re-running is safe; text and scores are simply rewritten)");

  const labels = game.highlightedMetrics ?? [];
  const missing = labels.filter((l) => !(l in METRIC_DEBRIEF));
  if (missing.length) throw new Error(`No rewritten debrief for highlighted metric(s): ${missing.join(", ")}`);

  // Re-score through the same v2 path closeAndScoreGame uses.
  const question = await getValidationQuestion(GAME_ID);
  const research = await getResearchByGameId(GAME_ID);
  const metricRows = (research?.metricsSnapshot ?? research?.researchMetrics ?? []) as MetricRow[];
  const picks = await getPicksForGame(GAME_ID);
  const plan: Array<{ userId: number; predictionScore: number; validationScore: number; reasonScore: number; confidenceScore: number }> = [];
  for (const pick of picks) {
    if (!pick.finalSelection) continue;
    let objectiveSide: "A" | "B" | null = null;
    if (pick.reasonMetric && pick.reasonMetric.toLowerCase() !== PRICE_TREND_LABEL.toLowerCase()) {
      const { valueA, valueB } = valuesForMetric(metricRows, pick.reasonMetric, game.companyATicker, game.companyBTicker);
      objectiveSide = objectiveSideForMetric(pick.reasonMetric, valueA, valueB);
    }
    const s = calculateScoreV2({
      finalSelection: pick.finalSelection,
      winner: settled.winner,
      reasonMetric: pick.reasonMetric,
      reasonSide: pick.reasonSide,
      objectiveSide,
      confidence: pick.confidence,
      validationAnswer: pick.validationAnswer,
      correctAnswer: question?.correctAnswer ?? "",
    });
    const [old] = await db.select().from(dailyScores)
      .where(and(eq(dailyScores.userId, pick.userId), eq(dailyScores.gameId, GAME_ID))).limit(1);
    plan.push({ userId: pick.userId, ...s });
    console.log(`  user ${pick.userId}: pick ${pick.finalSelection}, reason ${pick.reasonMetric}/${pick.reasonSide}, confidence ${pick.confidence} → ` +
      `call ${s.predictionScore} + reason ${s.reasonScore} + confidence ${s.confidenceScore} + check ${s.validationScore} = ${s.totalScore}` +
      (old ? `  (was call ${old.predictionScore} + reason ${old.reasonScore} + confidence ${old.confidenceScore} + check ${old.validationScore})` : "  (no score row before)"));
  }

  if (!APPLY) {
    console.log("\nDRY RUN — nothing written. Re-run with --apply.");
    process.exit(0);
  }

  await updateGame(GAME_ID, {
    winner: settled.winner,
    resultSummary: RESULT_SUMMARY,
    hindsightSpotlight: HINDSIGHT_SPOTLIGHT,
    highlightedMetricDebrief: METRIC_DEBRIEF,
  });
  console.log("Game row corrected.");
  for (const p of plan) {
    await insertDailyScore(p.userId, GAME_ID, p.predictionScore, p.validationScore, p.reasonScore, p.confidenceScore);
    await upsertLeaderboardStat(p.userId);
    const { before, after } = await rebuildWinLoseStreaks(db, p.userId);
    await updateWinLoseStreak(p.userId, after.win, after.longestWin, after.lose);
    console.log(`  user ${p.userId}: score re-written; streaks win ${before?.currentWinStreak}→${after.win}, longestWin ${before?.longestWinStreak}→${after.longestWin}, lose ${before?.currentLoseStreak}→${after.lose}`);
  }
  console.log("\nAPPLIED.");
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });

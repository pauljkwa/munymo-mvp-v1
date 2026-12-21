# Games-played milestones — build spec (2026-12-21)

**Decision:** Paul, 2026-12-21, on reaching 99 games: mark milestones with a record of what the player's own history says, not with decoration. He reviewed phone mockups of four surfaces (results page card, dashboard row, two pushes, email) and approved them "as drawn". Spec written by Fable for a cheaper model to build; Fable reviews the diff.

**Schema:** none. Everything is derived from `daily_scores` joined to `daily_games`. Do not add tables or columns. If you find you need one, stop and report back.

**Not in scope:** confetti or any animation (`PerfectScoreConfetti` stays for perfect scores only), named badges, trophies, gemstone names, MunyIQ, practice games counting toward milestones, any change to the five game steps, any change to scoring, a separate standalone milestone email.

**Copy rules:** US English. Sentence case. No exclamation marks. No emoji.

---

## Definitions

- **Games played** = the player's count of `daily_scores` rows, the same number `leaderboard_stats.gamesPlayed` already stores. A game counts when its result is published, not when the pick is made.
- **Milestones:** `10, 25, 50, 100, 250, 500`.
- **Milestone game** for milestone N = the player's Nth scored game, ordering their scores by `gameDate` ascending (tie-break `calculatedAt` ascending). The date reached is that game's `gameDate`.
- Milestones are retroactive. A player already past 10, 25 and 50 sees those as reached, and the record card appears on those old results pages too.

## New shared module: `shared/milestones.ts`

Pure functions, no DB or React imports, so client and server use the same arithmetic.

```ts
export const MILESTONES = [10, 25, 50, 100, 250, 500] as const;

export function isMilestone(n: number): boolean;
export function highestMilestoneReached(gamesPlayed: number): number | null;
export function nextMilestone(gamesPlayed: number): number | null; // null past 500

export interface ScoreRow {            // the shape getPlayerScoreHistory already returns
  gameId: number;
  gameDate: string | null;
  calculatedAt: Date | string;
  predictionScore: number;
  validationScore: number;
  reasonScore: number;
  confidenceScore: number;
  totalScore: number;
}

export interface MilestoneRecord {
  milestone: number;
  gameId: number;          // the milestone game
  gameDate: string | null; // date reached
  callsRight: number;      // rows 1..N with predictionScore > 0
  bestRun: number;         // longest run of consecutive right calls within rows 1..N
  window: number;          // min(20, floor(N / 2))
  avgEarly: number;        // mean totalScore of the first `window` rows, rounded to integer
  avgLate: number;         // mean totalScore of rows N-window+1..N, rounded to integer
  strongest: ScorePart | null;
  weakest: ScorePart | null;
}
export type ScorePart = "call" | "reason" | "conf" | "check";

/** Sorts a copy ascending, then returns one record per milestone reached. */
export function milestoneRecords(history: ScoreRow[]): MilestoneRecord[];
```

**Strongest and weakest part.** Use only scoring-v2 rows within rows 1..N (games dated 2026-10-08 or later; reuse the existing v2 cut-over constant if one exists in `shared/const.ts` or `server/scoring.ts`, otherwise add one next to `SCORE_WEIGHTS`). For each part, share earned = points earned ÷ points available, where available per game is `SCORE_WEIGHTS[part]`. Field mapping: call → `predictionScore`, reason → `reasonScore`, conf → `confidenceScore`, check → `validationScore`. Strongest is the highest share, weakest the lowest. If there are fewer than 10 v2 rows, or the two shares are equal, both are `null` and the line is not shown.

Note for the reviewer: the mockup said "Strongest read: valuation". Metric labels are free text chosen per game, so they cannot be grouped reliably. The four score parts are the honest equivalent.

Display names for the parts: `call` → "the call", `reason` → "your reason", `conf` → "confidence", `check` → "the reading check".

**Accepted caveat:** for long-standing players `avgEarly` comes from pre-v2 (80/20) games and `avgLate` from v2 games. Both are 0–100, shown as they are.

## Surface 1: results page (`client/src/pages/GameResult.tsx`)

The page already loads `trpc.scores.getMyHistory`. Compute `milestoneRecords(history)` on the client and find the record whose `gameId` equals this page's game. If there is one, render a new component `client/src/components/MilestoneCard.tsx` directly under the result header and score, above everything else that follows. Signed-in owner only. Never on `ArchiveGame.tsx`.

Card contents, top to bottom:

1. Label (same small uppercase brand-color style as the page's other labels): `Your first {N} games`
2. Line: `Here's what your record says.`
3. Three figures in a row, mono font, brand color, each with a small caption:
   - `{callsRight}` · "calls right"
   - `{bestRun}` · "best run"
   - `{avgEarly}→{avgLate}` · "avg score, first {window} vs last {window}"
4. If `strongest` and `weakest` are set: `Strongest part: {strongest}. Most points lost on: {weakest}.`
5. Outline button: `Share your {N}` (see Sharing).

Style: existing card styling with a 1.5px `var(--color-brand)` border and `var(--color-brand-muted)` background so it reads as distinct without new CSS variables. Three figures stay on one row at 375px wide. Give the card `id="milestone"` so the dashboard can link to it.

Also change the page's small result label to include the game number on a milestone game only: `Result · game {N}`.

## Surface 2: dashboard (`client/src/pages/MyDashboard.tsx`)

The page already loads `getMyHistory` and `dashboard.getStats`.

- **Name mark:** beside the player's name in the `h1`, a small outlined mono chip showing `highestMilestoneReached(gamesPlayed)`. Render nothing when it is `null`.
- **Milestones card:** new card under the stats tiles. Label `Milestones`. One circle per entry in `MILESTONES`: reached ones filled brand color with white number; unreached ones dashed grey outline. Under the row: `Reached {N} on {date}. Tap a milestone to reopen its record card.` using the highest reached milestone and its `gameDate` formatted like other dates on the page. If none reached: `{k} games to your first milestone.` where k = 10 − gamesPlayed.
- A reached circle is a link to `/game/{gameId}/result#milestone` for that milestone's game. Unreached circles are not interactive. Circles need a minimum 44px touch target and an `aria-label` such as "100 games, reached Dec 22, 2026".

## Surface 3: leaderboard (`client/src/pages/Leaderboard.tsx`)

Show the same small chip after a player's name, using their all-time games played, **only for milestones of 50 and above** (at 10 and 25 nearly every ranked player would carry one). The all-time leaderboard rows already carry `gamesPlayed`. Check the season standings rows: if they only carry the month's games, add the all-time `leaderboard_stats.gamesPlayed` to that query as a separate field (for example `allTimeGames`); do not reuse the season count. `PlayerProfile.tsx` gets the same chip beside the name if it has the number available without a new query; otherwise leave it.

## Surface 4: push notifications

Pushes today are sent as one payload to a list of user ids (`sendPushToUsers`). Milestone players get their own payload and must be removed from the generic batch so nobody receives two. Keep the same `tag` as the generic push so the two can never stack on a device. Merge the milestone sends' `reachedUserIds` into the existing `reachedByPush` set so the push-first, email-fallback rule is unchanged.

**A. Morning of the milestone game.** At both places the "Today's game is live" push is sent (`activateGame`, and end-of-day step 5 in `server/routers.ts`): for each opted-in player whose current `leaderboard_stats.gamesPlayed + 1` is a milestone N:

- title: `Today is your {N}th game`
- body: `{companyATicker} vs {companyBTicker} is live. Make it count.`
- url and tag: unchanged from the generic push.

Every milestone number takes "th". A player who skips that game gets the same push for the next game, which is still true.

**B. Result of the milestone game.** In the end-of-day fan-out (step 3a), for each player scored in this game whose games played is now a milestone N:

- title: `{N} games played`
- body: `Your result is in, and so is your first-{N} record.`
- url: `/game/{id}/result#milestone`, tag unchanged.

Read games played after `upsertLeaderboardStat` has run for the closed game. Fetch the stats for all scored players in one query, not one per player.

## Surface 5: email (`server/email.ts`)

No new email. Players reached by push get no email, as today. For a player who falls back to email on their milestone game, `buildResultPublishedEmail` takes a new optional `milestone` field (`{ n, callsRight, bestRun, avgEarly, avgLate, next }`), built server-side with `milestoneRecords` from that player's history.

When `milestone` is present:

- subject: `{N} games. Here's what your record says.`
- New block above the score section: `You've made {N} calls on Munymo. {callsRight} were right, your best run was {bestRun} in a row, and your average score has moved from {avgEarly} to {avgLate}.` If `avgLate > avgEarly` use "climbed from" instead of "moved from".
- The result button label becomes `See your first {N}`; it keeps the existing result magic link, with `#milestone` appended to the destination.
- Closing small line: `Next milestone: {next} games.` Omit when `next` is null.

When `milestone` is absent the email is byte-for-byte what it is today.

## Sharing

`Share your {N}` reuses `ShareActions` / `ShareResultButton` and the server card in `server/_core/shareCard.ts`. Read `shared/shareParams.ts` first and extend `ShareParams` with optional milestone fields (milestone number, calls right, best run), parsed and validated the same way the existing fields are (integers, clamped to sane ranges). When they are present the card renders a milestone variant: `{N} games on Munymo`, then `{callsRight} calls right · best run {bestRun}`, with the existing logo and layout. The link target stays the public archive page for the milestone game. Share text: `{N} games on Munymo. {callsRight} calls right, best run {bestRun}.`

If the card renderer turns out to be hard to extend cleanly, ship the share button with the text and plain link and report back; do not block the rest on it.

## Tests (`server/munymo.test.ts` or a new `shared/milestones.test.ts`)

- `isMilestone`, `highestMilestoneReached`, `nextMilestone` at 0, 9, 10, 99, 100, 500, 501.
- `milestoneRecords`: unsorted input is sorted; 100 synthetic rows give records for 10, 25, 50, 100 with the right `gameId`s; `callsRight`, `bestRun`, `window`, `avgEarly`, `avgLate` on a hand-checkable fixture; strongest and weakest are null with fewer than 10 v2 rows.
- `buildResultPublishedEmail` with and without `milestone`: subject and block present or absent.

`npx tsc --noEmit` and `pnpm test` must pass. Never run tests in a shell that has sourced `.env`.

## Done when

- A player on their Nth scored game sees the record card on that results page, and it is still there on every later visit.
- The dashboard shows the name chip and Milestones row, and each reached circle opens the right results page at the card.
- Milestone players get exactly one push in the morning and one at the result, each with milestone wording, and no duplicate generic push.
- An email-fallback player gets the milestone subject and block; every other email is unchanged.
- No migration files are generated.
- `references/munymo-handover-v2.md` Section 4 has a row for this feature in the same commit.

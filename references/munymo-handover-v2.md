# Munymo MVP — Complete Project Handover (v2)

**Date:** June 2026  
**Prepared by:** Claude Code (architect review) — corrected and extended from original Manus handover  
**Project:** Munymo MVP — daily stock-picking game  
**Active Manus project:** Munymo-Game (`SLgzupJDuKY6wiWMJF6c7P`)  
**GitHub repo:** `pauljkwa/munymo-mvp-v1`  
**Live site:** `munymo.com`

> **ACTIVE WORK (July 2026):** Remediation of Fable 5's code review is tracked in
> `references/munymo-fable5-remediation-plan.md` — 17 prioritized tasks (T1–T17), one change at a time.
> After each task, Manus writes a Deploy Prompt (into the Deploy Task) and a Completion Report under
> `references/task-reports/`. Claude Code verifies each report against the diff and keeps **this doc's
> Section 4 table accurate**. If you change a feature's status, update Section 4 in the same commit.

---

## CRITICAL RULES — READ BEFORE TOUCHING ANYTHING

These rules apply to every task without exception.

| Rule | Detail |
|------|--------|
| **Rule 1** | Read every file before modifying it — no exceptions, no assumptions |
| **Rule 2** | Working code is sacred — never touch confirmed-working features |
| **Rule 3** | GitHub is push-only — never clone `pauljkwa/munymo-mvp-v1` and rewrite |
| **Rule 4** | No speculative rewrites — diagnose first via logs/console, then make the smallest fix |
| **Rule 5** | One change at a time — verify it works before making the next change |
| **Rule 6** | Read this handover fully before taking any action |
| **Rule 7** | `lightweight-charts` only accepts hex/rgb/hsl colours — never oklch or CSS variables |
| **Rule 8** | The 7 founder decisions in Section 3 are binding product requirements — never contradict them |

The active project lives at `/home/ubuntu/munymo-mvp-fresh`. All work happens there. Push to GitHub after each confirmed-working checkpoint.

---

## 1. What Munymo Is

Munymo is a daily financial decision-making game designed to help players become better thinkers about markets. Each trading day, two NASDAQ-listed companies are paired head-to-head (e.g. AAPL vs MSFT).

**The core daily loop:**

1. Player makes a **Gut Selection** — instinct only, no research yet
2. Player reviews **active-game research** on the game page (metrics, charts, pairing rationale)
3. Player makes a **Final Selection** — their official prediction
4. Player names **their reason** (one of Mo's four highlighted metrics plus the company it favors), makes a **Final Selection** with a **confidence** (Toss-up / Leaning / Confident), and answers one untimed **Reading Check** — a comparative question that needs both columns of the research panel (Scoring v2, from 2026-10-08; games staged before it keep the old timed question, see Section 9)
5. After market close, admin publishes the result — winner is the company with the higher percentage move from opening to closing price
6. Player receives a **Daily Score** and sees community statistics

**Positioning:** Munymo is a learning and decision-making product. It must never be presented as a gambling platform, stock-tipping service, or investment-advice engine.

**MVP thesis:** Validate whether players will return daily because the loop is simple, fair, educational, and satisfying enough to become a habit.

---

## 2. Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, Tailwind CSS 4, shadcn/ui |
| Backend | Node.js, Express 4, tRPC 11 |
| Database | MySQL (TiDB) via Drizzle ORM |
| Auth | Clerk (migrated from Manus OAuth in Phase 19) |
| Charts | `lightweight-charts` (TradingView) — **hex colours only, never oklch** |
| Email | Resend SDK — sender: `notifications@munymo.com` |
| Push | Web Push API with VAPID keys |
| Routing | Wouter |
| Testing | Vitest |
| Hosting | Manus Autoscale (serverless) |
| GitHub | `pauljkwa/munymo-mvp-v1` |

---

## 3. The 7 Founder Decisions (June 2026) — BINDING REQUIREMENTS

These decisions were made by the founder after the PRD was drafted. They override any earlier notes or PRD assumptions that conflict with them. Every future build task must be checked against this list.

**Decision 1 — Auto-submission at lockout**
If a player made a Gut Selection but never submitted a Final Selection, the system must automatically copy the Gut Selection as the Final Selection at lockout time. This auto-submission is the only way that game counts toward scoring. The validation question must remain available to the player after lockout, with timed scoring still active.

**Decision 2 — Three streak types and losing streak intervention**
Three streak types are tracked per player:
- **Playing streak** — consecutive trading days on which the player participated (made at least a Gut Selection)
- **Correct-prediction streak** — consecutive games where the Final Selection was correct
- **Losing streak** — consecutive games where the Final Selection was wrong

A losing streak of 5 triggers a remedial learning intervention (exact UX to be designed — flag before building).

**Decision 3 — No-show rules**
Auto-submission only triggers if a Gut Selection was made. If no Gut Selection was made, the game is unplayed. An unplayed game breaks the playing streak. There is no auto-submission from nothing.

**Decision 4 — NASDAQ only in MVP**
Only NASDAQ-listed companies are used for matchups. The `exchange` field in `daily_games` defaults to `"NASDAQ"`. Do not add other exchanges without a new founder decision.

**Decision 5 — Away Status is unlimited in MVP**
Players may hold Away Status for any number of days in MVP. No cap is enforced. This will be revisited after observing real behaviour.

**Decision 6 — Result calculation**
The winner is determined by relative percentage movement from the company's opening price to its closing price on the game date. The company with the higher percentage movement wins, regardless of direction (i.e. a company down 1% beats a company down 3%). **Automated and made canonical 2026-09-17:** `settleFromPrices()` in `server/scoring.ts` recomputes both percentages from the four stored open/close prices inside `closeAndScoreGame` (the single choke point every publish path uses) and overrides the agent's `companyAPerf`/`companyBPerf`/`winnerTicker` if they disagree, logging warnings into the curation summary email. Ties go to Company A. A move over 40% from the supplied prices is treated as a wrong price and the run is refused rather than settled.

**Decision 7 — Community stats format**
Community statistics must always display the raw player count alongside the percentage. Format: `"67% picked Microsoft (3 players)."` The current Results page shows percentages only — this is an outstanding bug to fix.

---

## 4. What Is and Is NOT Complete

The handover from the previous session said "all phases 1–24 are functionally complete." This is not accurate. The following are outstanding:

| Item | Status |
|------|--------|
| Games-played milestones (2026-12-21) | **Shipped 2026-12-21; no schema change. Not yet seen on screen signed in (local dev cannot sign in): check the season leaderboard and dashboard first after deploy, since the season standings query now joins `leaderboard_stats`.** The morning "Today is your Nth game" push goes only to players scored in the last 7 days (`recentlyActive` in `server/routers.ts`), so lapsed players are not sent it daily. Spec in `references/milestones-spec-2026-12-21.md`. At 10, 25, 50, 100, 250 and 500 scored games: a record card on that game's results page (`MilestoneCard.tsx`), a name chip and Milestones row on the dashboard, a chip on the leaderboard from 50, milestone-worded pushes (morning and result) in place of the generic ones, a record block in the fallback result email, and a share card variant (`?m=&cr=&br=`). Arithmetic is in `shared/milestones.ts`, derived from `daily_scores`. `PlayerProfile.tsx` has no chip (it does not load games played). |
| Sign-up funnel overhaul (2026-12-08) | **Built 2026-12-08, awaiting deploy (not committed yet). Migration 0024 (new table `guest_funnel_events`, nothing altered) is generated but NOT applied: Paul runs `scripts/apply-migration.sh`. The code is safe to deploy before or after it (writes are swallowed, the dash tile reads empty).** Why: six friends clicked Paul's personal invite link between 11-26 and 12-05 and none signed up, and nothing server-side could say whether they played. A phone walk-through found: personal links landed on the home page (about 11 phone screens, three different asks); the account ask appeared only after the whole game and sat below the fold; a guest arriving while the game was locked hit a dead end. **(1) Personal links go to the game:** `referralRedirectTarget` (`server/referral.ts`) now sends active personal codes (`memberUserId` set) to `/game`, as channel links already were; merch codes still go to `/`. **(2) Earlier, lighter ask:** `GuestEarlyAsk` at the top of the research step (Paul's approved line, no skip control); signing up there replays the gut pick and the player carries on. On the final `GuestAskCard` the account button now comes first and "Remind me at the close" moved below it. **(3) Guest practice:** `/practice` and `/practice/:id` work signed out. Public `practice.guestAvailable` (6 past matchups, skipping the 2 newest because /game shows a guest yesterday's result), `practice.guestGame` (same blind payload as the member game, via `blindPracticePayload`) and `practice.guestScore` (stateless, stores nothing; shares `scorePracticePlay` / `practiceReveal` with the member flow). Guest choices live in page state only, so a reload restarts the matchup. The result card carries the account ask. The locked-game card on `/game` now leads guests to "Play a past matchup now". **(4) Guest funnel:** `POST /api/guest-step` (`server/guestFunnel.ts`, always 204) records at most one row per (visitor, step, game) in `guest_funnel_events`: a random browser-made id (`client/src/lib/funnel.ts`, localStorage `munymo-visitor-id`), the step, the game id and the invite code from the `munymo_ref` cookie. No IP, user agent or pick content. Steps and the summary maths are in `shared/guestFunnel.ts` (adding a step needs no schema change). Dash: "Visitors without an account, last 30 days" (`owner.guestFunnel`), overall and per invite or channel link. Privacy policy section 5 gained a paragraph describing it. Tests: `server/guestFunnel.test.ts`, `server/referral.test.ts`. Verified in a local phone-sized preview as a guest (early ask, guest practice end to end with a score, endpoint failing quietly without the table). NOT verified: anything after sign-in (local dev cannot sign in), and the dash tile with real rows. Not done, Paul's side: trim the Clerk sign-up form (it asks for first name, last name, username, email and password) to Google or email only, in the Clerk dashboard. |
| First visit and sign-up rebuild (2026-12-12) | **Game-play rollback 2026-12-15 (Paul, after playing it on his iPhone: the brief was onboarding, not how the game is played).** Each step's button is back inside the step, at the point of need, not pinned to the foot of the screen; the fixed bar is the lockout countdown only and shows on every step whatever the time left; the final pick is the two company cards again (gut pick marked, neither preselected), not Stay/Switch rows; yesterday's result shows on the gut step and the finished screen only, not on research, reason or final; every step now opens at the top (the research step was opening two thirds down on iPhone). Sentences below that say otherwise are superseded. Kept from 12-12: one-line header after the gut step, "Step n of 5" in words, stacked confidence rows, reading check opening directly, and all landing, guest-finish, sign-up and home-screen work. **Rule going forward: onboarding work does not change game play without Paul asking.** **Built 2026-12-12 on top of the 12-08 funnel work, awaiting deploy (not committed). tsc clean, 551 tests pass. No schema change.** Spec `references/first-visit-onboarding-spec-2026-12-12.md`; review and mockups `references/first-visit-review-2026-12-12.html`. **Landing (`Home.tsx`):** signed-out first screen is the matchup; each company links to `/game?pick=a|b`, which preselects only (`client/src/lib/pickParam.ts`); beta banner hidden until a guest pick or sign-in; one `<h1>` kept for SEO; funnel step `landing_pick`. **Game (`DailyGame.tsx`):** one-line header after the gut step, "Step n of 5" in words, the step's button in the fixed bottom bar (countdown only on step 1 or in the last hour), Stay/Switch on the final pick, stacked confidence rows from `CONFIDENCE_TABLE`, reading check opens directly, "Gut pick"/"Final pick" naming, bottom toasts, text size and theme moved into the menu on phones. **Guest finish:** "You're done" then the ask first; result time in the visitor's own zone (`resultTimeFor` in `client/src/lib/calendar.ts`); "Monday's Matchup"/OPEN when the game is not today; guests see points as theirs to keep; everything else under one "While you wait" row. **Platform (`client/src/lib/platform.ts`):** ios-safari, ios-other-browser, ios-standalone, android-chrome, android-other, android-standalone, in-app, desktop. **After sign-up:** `PostSignupSetup` (iPhone: link to the sheet; Android/desktop: notifications card; in-app: open in Safari/Chrome). **Home screen:** `InstallCard` on the first result a signed-in player views in a browser and on /profile; Android Chrome uses the captured `beforeinstallprompt` (`client/src/lib/installPrompt.ts`, started in `main.tsx`); dismissal rule in `client/src/lib/installAsk.ts` (returns once after 30 days); `IosInstallSheet` cut to two steps with a Chrome-on-iPhone variant; `StandaloneWelcome` greets a signed-out iPhone home screen app with sign-in. **Notifications:** `push.sendTest` (protected, one per user per minute, `server/pushTestLimit.ts`) fires from `usePushNotifications.subscribe()`, which now returns a boolean; blocked state gives real steps; one-color `badge-96.png`. **Other:** Clerk form retitled "Create your free account"; Google button hidden inside in-app browsers (`clerkAppearance` in `main.tsx`); `fallbackPlayerName()` never returns an email; `LeaderboardNamePrompt` asks outright when the name is "Player"; results email adds an iPhone home-screen line (`getIosPushUserIds`); manifest `id`; `theme-color` meta. Verified locally at phone size as a guest: landing, preselect, all five steps, guest finish with the account button on the first screen. **NOT verified (local dev cannot sign in):** everything after sign-in, including pick replay, `PostSignupSetup`, `InstallCard`, `StandaloneWelcome`, the test notification, the in-app Google hiding, and all on-device behavior; use the phone checklist in the spec. **Not built:** Back-button history per step (spec Phase 2 item 10: needs read-only earlier steps first, or a guest could redo a saved gut pick); manifest `screenshots` (images not made); the practice game still shows the old amber "Important" screen before its question. Run the Googlebot render audit after deploy. |
| Channel links (beta recruitment tracking) | **Built 2026-11-24, awaiting deploy (not committed yet); no schema change.** Owner creates one tracked link per recruitment channel in the "Beta recruitment" section of dash.munymo.com (`owner.channels.list` / `owner.channels.create`). A channel link is a `referral_codes` row with `batchId = "channel"` (`CHANNEL_BATCH_ID`, `shared/ownerDashboard.ts`), the label in `notes`, `ownerId` null, status active. `GET /r/:code` sends active channel links (and, since 2026-12-08, personal invite links) to `/game` (guest play) instead of `/` (`referralRedirectTarget`, `server/referral.ts`); scan, cookie and attribution are unchanged. Per channel the dash shows clicks, accounts, played, came back (2+ distinct games), 3+ games and active in 7 days (`summarizeChannels`, pure, tester bots excluded). Channel rows are left out of the "Referral codes" tile. |
| Mo's Four Metrics explainer (pre-open reasons + post-close debrief) | **Complete (2026-11-02)** — built on branch `claude/four-metrics-explainer-15a163`, reviewed by Fable, merged to `main`; migration `drizzle/0022_conscious_molly_hayes.sql` applied by Paul 2026-11-02 and the columns verified live. Spec: `references/mo-four-metrics-explainer-spec.md`. **Columns (ADD only):** `daily_games.highlightedMetricNotes` (Mo's one-sentence pre-open reason per highlighted label, written at staging) and `daily_games.highlightedMetricDebrief` (one sentence per label on how it played out, written at settlement); keys are the stored labels. **Payload:** `tomorrow.highlightedMetricNotes` (stage-game, legacy combined path via `nextHighlightedMetricNotes`, and the `upsertProposalContent` re-apply while the game is a draft) and `today.highlightedMetricDebrief` (both settlement paths and admin `publishResult`/`endOfDay`, into `closeAndScoreGame`); both go through `resolveMetricNotes` (`server/highlightedMetrics.ts`: re-keys to stored labels, trims, caps 400 chars, never throws, null when nothing matches). **Withheld until `result_published`:** `games.getToday/getById/getBySlug` return both fields null before then (`withholdMetricReasons`), so the game page and network tab show nothing new. **Prompt:** Mo is told to write the notes, to weave the four metrics unlabelled into `researchContent`/`researchSummary`, and to write the debrief; settlement runs get a HIGHLIGHTED METRICS block (`describeHighlightedMetricsForAgent`) from the same concluded-game lookup as the session-prices block; the backfill prompt still gets only the choosing rules. **Client:** "Mo's Four Metrics" card (`MoFourMetricsCard.tsx`) on `GameResult.tsx` and `ArchiveGame.tsx` and the demo results screen, between "What Happened" and the Hindsight Spotlight on the result page. **Fallback rules:** the card renders only when `highlightedMetrics` is set and at least one notes object exists; notes-only shows "Before the open" lines and no "How it played out"; a single missing sentence omits only that line. **Games staged before the ship date have no notes and show no card** (no backfill by design). Owner emails gain a "Metric notes: 4/4" (staging) and "Metric debrief: 4/4" (settlement) line; `/admin` End of Day importer carries both objects. Tests: `server/metricNotes.test.ts`. |
| Curation: server-fetched settlement prices (2026-10-19 EIX/DUK orphan) | **Complete (2026-10-19)** — Monday 2026-10-19 was a normal trading day, but the agent's only price source was `web_search`, which had no same-day EIX/DUK quotes indexed; obeying "never invent a result" it reported `marketClosed: true` on every attempt, the server rejected each one ("concluded game not scored", 422) and game 2550001 sat `locked` with the staged MMM vs HON draft unactivated. Fix: new `server/_core/sessionPrices.ts` fetches both tickers' regular-session open/close for the game date from Yahoo Finance's public chart API (`/v8/finance/chart/{symbol}?range=5d&interval=1d`, 10 s timeout, never throws); `curationAgent.ts` appends a "SERVER-FETCHED SESSION PRICES" block to the opening message of both the results-only and combined runs (only once `isGameSessionConcluded`, so a partial bar is never offered), the system prompt declares those prices canonical and says a missing quote is never evidence of a closure, and the 422 feedback message now addresses whatever the rejection actually was instead of always saying "choose a different matchup". `scheduledCuration.ts`'s two "concluded game not scored" rejections do the same Yahoo check server-side and quote the prices in the 422 detail so the agent's retry turn can score. If Yahoo is unreachable everything degrades to the pre-fix behaviour. Unit tests in `server/sessionPrices.test.ts`. Postscript: 28 s before this deploy the original run's third turn finally submitted — but with the wrong EIX prices ($55.90 → $54.85, -1.88%), making DUK the winner; Yahoo's minute bars show $55.38 → $55.68 (+0.54%), so EIX won decisively (1.96 pts). `scripts/correct-game-2550001.ts` re-settles the game, rewrites the summary/spotlight with a dated correction note, and re-scores the only participant (Coin Flip bot: 94 → 54) through the v2 path; dry run by default, `--apply` to write (Paul runs it — the agent harness blocks production writes). Contingencies added the same morning: (4) submit-time cross-check of the agent's four prices against Yahoo's bars — >0.5% off or a different winner → 422 "Settlement mismatch" quoting the server prices; (5) nightly settlement audit, 20:30 ET weekdays (`server/_core/settlementAudit.ts`), re-verifies the last 3 days' published games and emails only on mismatch/unverifiable; (6) the ✅ email carries a "Price cross-check vs Yahoo: OK / UNAVAILABLE" line. Full write-up and Paul's per-email playbook: `references/incident-2026-10-19-curation-settlement.md`. **2026-10-27 maintenance:** the 20:30 ET audit had flagged the same-day game UNAVAILABLE every night (Yahoo's daily chart has no bar for the day just traded between ~20:00 and ~00:15 ET); `fetchSessionBar` now falls back to the day's 5-minute bars and the audit runs at 06:30 ET Tue–Sat instead. Game 2550001's correction was applied by Paul on 2026-10-27 (verified live: EIX 55.38→55.68, winner A, dayKind decisive, correction note in the Spotlight). |
| Curation: citation markup in player-facing text | **Complete (2026-11-02)** — Paul spotted raw `<cite index="1-10">…</cite>` tags in the Hindsight Spotlight for GOOGL vs TTD (game 2820001). Cause: the agent researches with `web_search`, and when it writes a sentence grounded in a result it sometimes wraps it in the citation tags it uses internally; the client renders every agent string verbatim (no markdown/HTML), so the tags showed. A scan of every AI-written column (`daily_games` rationale/summary/spotlight/commentary/source fields, `game_research` content/summary/snapshot/metrics, `validation_questions`, `metric_explanations`) found the tags in five spotlights only — games 1170001, 2370001, 2400001, 2730001, 2820001 — all cleaned in place on 2026-11-02 by `scripts/strip-ai-markup.ts` (dry run by default, `--apply` writes; keeps the quoted text, drops the tags, tidies spacing). Prevention: `server/aiText.ts` (`stripAiMarkup` / `sanitizeAiStrings`) deep-cleans every string in a payload, and runs on receipt at all four write paths — `/api/scheduled/daily-curation`, `/api/scheduled/stage-game`, and the admin `publishResult` and `endOfDay` mutations (the paste-the-agent's-JSON path) — plus a system-prompt rule telling the agent never to emit cite/HTML/XML tags. Tests in `server/aiText.test.ts`. |
| Demo video pipeline + clip 1 "Play today's game" (2026-10-17) | **Clip 1 rendered 2026-10-17 (92 s, vertical + landscape + .srt), sent to Paul for review; pipeline committed in `~/WorkSpace/tools/munymo-demo-videos` (5edfe28), `pnpm all play` re-renders in one step while a game is open** — spec with an as-built Section 11: `references/demo-video-pipeline-spec.md`. The recorder found and we fixed a real phone bug: the metric sheet's X stacked under the title and swallowed taps (139e6e5). Phone-sized tutorial clips made by a scripted screen recording (Playwright iPhone emulation + tap-indicator overlay + Kokoro TTS + ffmpeg), not generated footage. Code lives OUTSIDE this repo in `~/WorkSpace/tools/munymo-demo-videos/` so Playwright/ffmpeg never reach the Railway build; videos are never committed. Clip 1 is guest-only (no sign-in, no DB writes). Settled: voice Kokoro Heart at 0.92, "Munymo" spoken as "Money-mo" via a pronounce map (subtitles keep the real spelling), vertical + landscape exports, 17 beats incl. the "Show full analysis" tap. Later clips: past-game review, learn, notifications + install (iOS Simulator), profile + dashboard, and sign-up LAST (part-manual: Paul types on a throwaway email). |
| Running-costs ledger: AI usage log + vendor bills (2026-10-17) | **Complete (2026-10-17); its page moved to the owner dashboard the same day (see the next row): `/admin/costs`, `AdminCosts.tsx` and `admin.costs.*` no longer exist, and the same sections now live on dash.munymo.com behind `owner.costs.*`.** Migration 0021 applied by Paul the same day via `scripts/apply-migration.sh` (ran clean; the script needed its executable bit, fixed in the following commit). Not yet verified with a live run: the first rows are expected from Monday 2026-10-19's 14:45 and 16:15 ET runs. Original notes follow. — spec in `references/running-costs-ledger-spec.md`, approved by Paul the same day (both tables; the Claude Max plan counts as a build cost). Data capture only; the dashboard comes later. Every Anthropic call the app makes is logged to the new `ai_usage_log` table (one `turn` row per call with tokens, serving model, retries, failover flag and an estimated dollar cost priced at write time from `shared/aiPricing.ts`, plus one `run` row per run with outcome, submit attempts and total cost): the curation agent (`daily_combined`, `daily_results_only`, `staging`), the admin archive backfill (`backfill_highlights`) and `metrics.getExplanation` (`metric_explanation`). All writes go through `server/_core/aiUsage.ts`, which swallows its own errors, so a logging failure can never cost a game day; until the table exists in production every write fails quietly with a `console.error` (designed behavior). The existing per-turn `console.log` of token counts in `curationAgent.ts` is unchanged. `trigger` strings: `cron-1445`, `cron-1530-watchdog`, `cron-1615`, `watchdog-1715ET`/`1815ET`/`1915ET`, `boot-sweep`, `admin-button`, `api-endpoint`, `admin-backfill`, `player-request`. A second table, `vendor_costs`, is the monthly ledger Paul fills in by hand from each invoice (unique on month + vendor, so re-entering replaces; `category` run vs build). New admin page `/admin/costs` (`AdminCosts.tsx`, linked from the admin nav and dashboard): month-to-date and 30-day AI spend, cache hit rate (the number to watch: a fall means a prompt invalidator crept in), per-game-day table with failed days in amber, recent runs, vendor ledger with computed-vs-entered Anthropic figures and an entry form. No charts yet. Aggregation maths is in `shared/aiUsage.ts`; tests in `server/aiPricing.test.ts` and `server/aiUsage.test.ts` (no database). Rates (checked on Anthropic's pricing page 2026-10-17, `effectiveDate` 2026-10-17): Sonnet 5 $2/$10 per MTok, Opus 5 and Opus 4.8 $5/$25, web search $10 per 1,000. **Migration `drizzle/0021_classy_meggan.sql` (two new tables, nothing existing touched) is generated but NOT yet applied: Paul runs `scripts/apply-migration.sh` by hand, after the code is on `main` and outside 14:30-20:00 New York on a weekday.** First check after deploy: `/admin/costs` shows the staging run and the post-close run with non-zero cache reads. |
| Owner dashboard at dash.munymo.com (2026-10-17) | **Shipped 2026-10-17 (reviewed by Fable, tsc + 428 tests green); awaiting Paul's three dashboard steps (Railway domain, Cloudflare records, OWNER_USER_ID) and live verification (spec section 12).** Spec `references/owner-dashboard-spec.md`, approach approved by Paul in chat 2026-10-17. A private page at `https://dash.munymo.com` for the owner only: Today (game, picks so far, staged game, last run, next scheduled runs), Money, Pipeline, Players, Growth, cost per game day, and the vendor ledger and entry form (moved from `/admin/costs`). One scroll, no tabs, phone-first, dark by default, refetches every 5 minutes and on focus. Same codebase, service and database: `server/_core/dashHost.ts` recognises the host (`dash.munymo.com`, `dash.localhost` for dev), sends `X-Robots-Tag: noindex, nofollow` on every response, serves a deny-all `robots.txt` and a 404 sitemap, and serves the same single-page shell with the public metadata, social tags, JSON-LD, canonical and analytics stripped and its own title, manifest, icons and theme colour swapped in (`buildDashShell`; any path serves it with status 200; no legacy redirects, no crawl content). The client (`App.tsx`) renders `client/src/dash/DashApp.tsx` instead of the game when the shell carries `<meta name="munymo-app" content="dash">` (hostname `dash.*` is the fallback); no game router, tab bar, push hook, analytics or service worker. **The gate is the owner's account, not the admin role:** `ownerProcedure` in `routers.ts` requires `ctx.user.id === OWNER_USER_ID`; an unset variable means nobody is the owner; other admins are refused like anyone. `owner.whoami` (any signed-in user) tells a non-owner their own account id, which is how Paul finds his the first time. `owner.dashboard` is one read-only query (no writes; helpers in `db.ts` under "Owner dashboard (read-only)"; maths in `shared/ownerDashboard.ts`; all user counts exclude `TESTER_BOT_IDS`). No schema change, no migration. Home-screen tile "Dash" uses `client/public/dash/manifest.webmanifest` and icons made by `scripts/make-dash-icons.mjs` from the Mo avatar on navy `#0b1f3a` with a three-bar glyph. Known gaps: guest picks themselves are not stored (they live in the browser; since 2026-12-08 anonymous step counts are, see "Sign-up funnel overhaul"); no Search Console, email-bounce or chart tiles; opening the dash goes through the normal tRPC context, which (as for every request) refreshes the caller's `lastSignedIn`. Tests: `server/dashHost.test.ts`, `server/ownerGate.test.ts`, `server/ownerDashboard.test.ts`. |
| Guest play + timed setup asks + home screen icon (2026-10-05) | **Shipped and verified on Paul's iPhone (2026-10-05). Later the same day the guest game was made COMPLETE:** quiz verdict at once via the public `games.checkGuestAnswer` (isCorrect only), a "Remind me at the close" calendar file (`client/src/lib/calendar.ts`, 5pm New York), a 2-minute refresh while the tab is open, and a `LastGuestPickCard` on /game for a returning guest's previous result (/game moves on once a result publishes). The account pitch lists real benefits under "Make it count with a free account". See the revision note at the top of `references/guest-play-spec.md`. Original notes follow. Spec: `references/guest-play-spec.md` (approved by Paul in chat 2026-10-05). (1) **Guest play:** a signed-out visitor plays today's game end to end. Picks are held in localStorage (`client/src/lib/guestPick.ts`, key `munymo-guest-pick-<gameId>`). The quiz answer and time are kept, but the verdict is withheld until sign-up, and there is deliberately no public answer-check endpoint. The ask card (`GuestAskCard` in `DailyGame.tsx`) uses Paul's approved wording: "Create a free account to lock in your pick, and we'll let you know at the close if you were right", plus no-trap small print. Never present skipping the account as an option. On sign-in, the picks replay through the existing protected `submitGut` → `submitFinal` → `submitValidation`, so lockout and scoring stay server-enforced. The account's existing pick always wins (`planReplay`, tested in `server/guestPick.test.ts`). A lockout during the replay shows a message, and the missed-game redirect takes over. Guest mode keys off `likelyAuthenticated`, so a visitor whose browser blocks Clerk can still play. No schema change; guests never touch the DB, so they can't reach community stats or leaderboards. (2) **Setup asks, not a setup screen:** Paul's "housekeeping" screen was dropped on 2026-10-05 for asks timed to when each matters. Leaderboard name: `LeaderboardNamePrompt` on the first scored result (/game result panel and /game/:id/result). "Keep it" or "Change name" both save `displayName`. `dashboard.getProfile` now returns `publicName`. Notifications: a converted guest gets `ResultReminderPrompt` under "Picks Submitted". In installed-app mode the prompt shows at the top of /game at any step. The prompt gained "No thanks". (3) **iPhone home screen sheet** (`IosInstallSheet.tsx`): on iPhone Safari, the profile shows the normal Enable button (it used to show an amber "Add to Home Screen first" paragraph with no button), and the game-page prompt shows "Show me how". Both open one sheet that gives the reason first (Apple only allows notifications from home-screen apps), then 4 steps, including "sign in once more" (confirmed on Paul's iPhone 2026-10-05: Safari and the home-screen app don't share sign-ins). Android and computers never see it. (4) **No email addresses as names:** `context.ts` no longer falls back to the email address for `users.name`, and `publicPlayerName` returns "Player" for any legacy name containing "@". (5) **Icons:** the home screen icon, favicon and new manifest icons are cut from the Mo avatar (the old icon read "no"); `client/public/manifest.webmanifest` added (standalone, start `/game`); icon links carry `?v=2` because iOS cached the old icon. **To verify in production:** create a test account through the guest flow and confirm the replay, the quiz verdict and the "Picks Submitted" card. Local dev can't sign in (production Clerk key). |
| Market survey — "Which market would you play?" vote on the Road Ahead card | **Complete (2026-10-02)** — migration 0018 (`market_votes`) applied by Paul from his own terminal the same day (the session would not let the agent lift the `db:push` guardrail itself, so Paul runs approved migrations by hand). Verified locally end to end: vote, re-vote replacing the same row, three-pick cap, phone layout. `visitorCountry` confirmed working in production by Paul's own first vote ("Voters came from: AU"). **Revised the same day:** the first version ranked picks by tap order, and Paul's vote exposed the flaw (he tapped the first country listed without meaning it as his preference). The dialog now asks two explicit questions: step 1 "Which market would you play first?" (one answer), step 2 "Any others you would also play?" (optional, up to two, unranked). Never infer preference from tap order. Paul approved the new table in writing on 2026-10-02. `MarketVote.tsx` renders a "Vote for your market" button inside the More Markets card; a dialog lets a visitor rank up to three countries (US included at Paul's request, plus Other with free text); a toast confirms "recorded and passed to the Munymo team". Ranked picks were Paul's idea of multiple picks, refined: first choice decides launch order, extra picks measure appetite for multiple play. Public and anonymous (one vote per browser via a random localStorage id, or per account when signed in; re-voting replaces). Server: `markets.vote` (public, 10 votes/hour per address, stores Cloudflare `cf-ipcountry` as `visitorCountry`, never the IP) and `admin.marketVoteStats`; tally logic and option list live in `shared/markets.ts` with tests in `server/markets.test.ts`. Admin dashboard shows voters, multi-pick count, first-choice and any-choice counts per market, visitor countries and "Other" answers. Totals are deliberately not shown publicly. Account erasure deletes the player's vote. Privacy policy section 1 describes the survey. **Test-safety fix in the same commit:** during this work the suite was once run in a shell that had sourced `.env`, so it connected to production; `dashboard.deleteAccount`'s test runs real erasure for user id 1 when a database is reachable. Paul checked `/admin/players` afterwards: no account was harmed. `vitest.config.ts` now blanks `DATABASE_URL`/`MUNYMO_DATABASE_URL` for every test run and `server/testIsolation.test.ts` fails if that guard is removed. Never run tests in a command that has sourced `.env`. |
| Landing page: MunyIQ carousel removed, honest pricing promise (2026-10-02) | **Complete (2026-10-02)** — Paul: the gemstone cards looked like "running away with my own imagination" about a wishlist feature. Removed SECTION 4 (card carousel, score bands, percentile claims) and all Gemstone Series names from public copy (`Home.tsx`, `Demo.tsx`, `EvolutionOfMunymo.tsx`). MunyIQ is now a modest first card in The Road Ahead (grid is 2x2). **Monetization decisions recorded the same day:** (1) no public pricing chart yet; (2) no ads stage: research showed ads only pay at scale and subscriptions carry ~80% of Duolingo revenue, so the path is free now, optional low-cost membership later, built only on NEW features; (3) public promise in the "What does it cost?" FAQ: the daily game, research, **archive** and every lesson available today stay free forever, nothing free today is taken away; (4) **archive stays free** (reverses the 2026-07-11 "archive = paid only" decision; it is also the SEO footprint); (5) future ADVANCED lesson modules, not yet drafted, are INCLUDED in paid membership and sold one at a time to non-members; the existing 32 lessons stay free; (6) **founding members get their first year of membership free at launch** (beta section + FAQ). `/profile` premium blurb no longer lists "extended game history". There is NO founding badge and no plan for one (Paul 2026-10-02): the badge promise was removed from the landing page and the welcome email (`server/email.ts`), both now state the first-year-free reward instead. |
| Afternoon curation split (Phase A staging / Phase B results-only) | **Complete (2026-08-01)** — spec in `references/afternoon-curation-split-spec.md`. Splits the single post-close curation run into two: a new **Phase A** afternoon cron at 14:45 `America/New_York` (`runStagingCuration()`, `curationAgent.ts`) researches and stages the NEXT trading day's matchup as a hidden `draft` game ("in the trolley") — a smaller research-only Claude conversation with ~75 min of retry runway before close, instead of racing the 16:15 ET post-close deadline. New `POST /api/scheduled/stage-game` handler (`stageGameHandler`, `scheduledCuration.ts`) mirrors `dailyCurationHandler`'s guards: the SAME `applyInFlight` mutex, a C1-style idempotency check (`findMatchingProposal`, now shared by both handlers), the cadence "never two queued games" no-op, freshness validation, and a C3-style cancelled-row revival (extracted to `createOrReviveGame()` in `db.ts`, now shared by `stageGameHandler` and `admin.endOfDay`). A 15:30 ET watchdog (`stagingOutstanding()` + pure time-gate `isStagingWindowOpen()`, unit-tested) re-runs Phase A only if nothing got staged; NOT wired into the boot sweep or evening watchdogs (staging is afternoon-only). **Phase B** (`runDailyCuration()` at 16:15 ET, unchanged cron) gains a pre-check (`getStagedDraftGameAfter()`): if a staged draft exists, it runs a small (~2-4 turn) **results-only** conversation (`attemptResultsOnlyCuration`, its own derived system prompt `RESULTS_ONLY_SYSTEM_PROMPT`) that only scores today and POSTs a `stagedGameId` payload back to the SAME `/api/scheduled/daily-curation` endpoint — `dailyCurationHandler` routes on payload shape via new exported `classifyCurationPayload()` (results-only skips freshness/tomorrow entirely). `admin.endOfDay` gained `activateStagedGameId` as an alternative to the `next*` creation fields: validates the referenced game is a `draft` dated after the closed game (else loud `CONFLICT`, via new exported pure `validateStagedGameActivation()`), flips it to `active` with one `updateGame`, and the existing notification fan-out/audit log read from a unified `resolvedNextGame` regardless of which of the three paths (activate staged / create fresh / cadence-guard-kept) produced it. **Golden safety property, by construction, not a flag:** if Phase A never runs or fails outright, no draft exists, so Phase B's pre-check falls through to the original combined flow (`attemptDailyCuration`'s legacy path) unchanged — the worst case is exactly today's pre-split behavior. `STAGING_SYSTEM_PROMPT` and `RESULTS_ONLY_SYSTEM_PROMPT` are DERIVED from the single `SYSTEM_PROMPT` by slicing at its section headings (not hand-copied), so freshness rules/content rules/US-English/the Dates section can only ever say one thing across all three prompts. Staging failures always send the calm ⚠️ "no action needed, post-close will fall back to combined curation" email — never the ❌ manual-recovery alarm (that's exclusively a Phase B/legacy-path email). No schema change. Tests: `isStagingWindowOpen` window-edge + DST cases, `validateStagedGameActivation` (missing/non-draft/mis-dated/ok), `classifyCurationPayload` routing, plus a `createCaller` CONFLICT test for `admin.endOfDay`'s `activateStagedGameId` path — all in `server/munymo.test.ts`. Not yet verified live (ships pending the next US trading day's 14:45 ET run). |
| Settlement rule enforced server-side (open-to-close, Decision 6) | **Complete (2026-09-17)** — found by the product audit (`references/product-review-2026-09-17.md`): 17 of the last 50 archived games carried a `companyAPerf`/`companyBPerf` that did not match the open→close move computable from the start/end prices printed beside them, and on three days (2026-07-06 NVDA/AVGO, 2026-08-07 NEM/B, 2026-08-11 SPCX/RKLB) the published winner was wrong under the stated rule. Cause: the agent prompt said "opening and closing price and % change" and the reference prompt literally said "from the previous close", so the agent often reported the quote-page daily change (prior-close based, includes the overnight gap that players can see before the 9:30 ET lockout). Fix: (1) `settleFromPrices()` in `server/scoring.ts` derives perf and winner from the four prices whenever all are present, with the agent's figures reduced to warnings; applied inside `closeAndScoreGame` and in both curation handlers' pre-checks, warnings surfaced in the run summary email; (2) both prompts rewritten to state the rule explicitly; (3) `upsertLeaderboardStat` fixed to read the shared threshold (it still hard-coded 20); (4) result card now says "open to close" with the rule stated under the margin, FAQ wording aligned; (5) `scripts/resettle-open-to-close.ts` re-settled history per Paul's decision (re-score, don't annotate): percentages corrected on the mismatched games, the three flipped games re-scored with a settlement note prepended to their result summary, affected players' win/lose streaks rebuilt from history. Tests cover derivation, override, tolerance, tie, implausible-price refusal and the no-prices fallback. |
| Exact settlement, no rounding ties; dead heat credits every pick | **Complete (2026-12-05)** — on 2026-12-04 FTNT (+4.1362%) and NET (+4.1383%) both rounded to +4.14%; `settleFromPrices` compared the two-decimal figures, called it a tie and gave it to company A (FTNT), a rule stated nowhere on the site. Paul, who had picked NET, asked for the tie-break terms; his decision: fix the rule and re-settle. **Rule now (`shared/settlement.ts`, used by server and client):** the winner is the company with the larger EXACT open-to-close move, compared by integer cross-multiplication of the four stored prices (`compareExactMoves`), so rounding can never create a tie. The two-decimal `companyAPerf`/`companyBPerf` are display only. If the moves are exactly equal it is a dead heat: `Settlement.deadHeat` is true, every pick is scored as correct (live and practice) and streaks count it as a win; the `winner` column stores "A" only because it needs a value (no schema change). Use `pickIsCorrect(game, selection)`, never `selection === game.winner`. **Disclosure:** `closeCallText` produces one sentence whenever the two displayed percentages match (rounding case with the extra decimals, or dead heat); shown by `SettlementNote` on `/game/:id/result`, the game page result card, yesterday's-result card and the archive page, returned as `closeCallNote` by practice submit, and included in the result email. New landing-page FAQ entry "How is the winner decided, and what happens in a tie?" (also in FAQPage JSON-LD). The curation agent prompt no longer says "tie → company A", and the server-fetched price briefing adds a SETTLEMENT NOTE line on such days so Mo's write-up does not describe a tie-break. `winnerFromBars` (settlement audit) uses the same exact comparison. **Known gaps for a dead heat (vanishingly rare):** push title, missed-game email, share card and SEO description still name company A as winner. Game 3540001 re-settled to NET with `scripts/resettle-game-3540001.ts` (rewrites summary, spotlight with a dated correction note, metric debrief; re-scores picks; rebuilds streaks). All 119 archived games were checked: this was the only tie and the only game where exact comparison changes the winner. Tests: `server/settlement.test.ts`, plus the FTNT/NET case in `server/munymo.test.ts`. |
| AI-curation disclosure + copy-drift fixes from the product audit | **Complete (2026-09-17)** — the landing page called the brief "expert-curated" while it is written by the Claude research agent with no human review, and nothing on the site said so. Now: landing step 2 says "researched fresh each day by Munymo's AI research agent from live, credited sources"; new FAQ entry "Who writes the research?" (also emitted in the FAQPage JSON-LD); a new Disclaimer paragraph states the automated authorship, the credited-source rule, that results settle from prices independently of the text, and where to report errors. Same commit fixes copy the audit found untrue or stale: the landing pill and the leaderboard provisional caption still said 20 games (now read the shared constant); the FAQ said the validation question stays open "even after the next trading day has begun" (it closes when the result publishes after the close); the FAQ said Away Status was "for a defined period" (it is an open-ended toggle, by Decision 5); all four legal pages said "June 2025". |
| Leaderboard seasons + competition engine + bot policy | **Complete (2026-09-17)** — spec in `references/leaderboard-seasons-spec.md`, approved by Paul the same day. The all-time average board was five human-named test bots plus the founder, ranked on a metric whose luck band (±13 points at 10 games) was wider than the gaps between ranks, and it never reset. Now: (1) **season board** (default tab on `/leaderboard`): calendar month of game dates, ranked by TOTAL points via `getSeasonStandings(from, to, memberIds?)` in `server/db.ts` (the competition engine — a league or head-to-head is the same query with a member list) and the pure `rankSeasonStandings` in `shared/leaderboard.ts` (golf ties, percentiles); no qualification gate; past seasons listed with winners; `leaderboard.season` tRPC procedure; (2) **percentiles** in the payload, shown only at ≥ `PERCENTILE_MIN_PLAYERS` (20); (3) **bot policy** in `shared/const.ts`: bot 870002 renamed "Coin Flip" and shown on every board as a flagged benchmark; 870004–870012 hidden from both boards; all six excluded from community stats (`computeAndStoreCommunityStats`), history recomputed by `scripts/apply-bot-policy.ts` (45 of 63 games changed — recent games now honestly show "1 player participated"); tester agent unchanged, reads `TESTER_BOT_IDS`; (4) **all-time tab** keeps the average board and provisional list, with "played X of Y available" (Y = published games since the player's first) beside each average; (5) `dashboard.getStats` returns `season {key,label,points,games,rank,players}` and the dashboard shows a season card beside the all-time one; landing pill and Practice copy updated. No schema change. Next instance (leagues, sponsor events) needs a `competitions` table — schema approval required. |
| Retention loops from the product audit: share card, Gut vs Research, milestones, losing-streak lesson, holiday state, one-click unsubscribe, polish | **Complete (2026-09-17)** — (1) **Share result** (`client/src/components/ShareResultButton.tsx`, on `/game/:id/result` for a signed-in player): one tap builds a Wordle-style block (`Munymo · Sep 16 · LEN vs DHI / 🧠✅ 🔬✅ ⏱20 → 100 pts / 🔥 7-day streak / link`), native share sheet on phones, clipboard elsewhere; no player name. (2) **Gut vs Research** (`shared/insight.ts` `computeGutVsResearch`, fed by `getPlayerPickOutcomes` in `server/db.ts`, returned as `insight` + `insightSummary` from `dashboard.getStats`): instinct-alone vs after-research accuracy, how often research changed the pick and whether it helped or hurt, accuracy by sector (3+ games) and by month — the FAQ claim that was never delivered. New dashboard section. (3) **Milestones** (`shared/milestones.ts`, result page, latest scored game only): first game, qualification day, streak landmarks (5/10/20/30/50/100/200) or a new personal best, win runs (3/5/7/10), perfect games; at most two cards. (4) **Losing-streak intervention** (Decision 2, finally): at 5 wrong in a row the result page links lesson `l500-3` "Checklists Beat Hunches" with a reason; at 3 a gentler nudge to the Hindsight Spotlight. (5) **Holiday state** on `/game` now offers the same practice/archive/lessons cards as every other nothing-live state. (6) **One-click unsubscribe** (`server/unsubscribe.ts`): HMAC-signed `/api/unsubscribe?u=&t=` link in every player email footer plus `List-Unsubscribe` / `List-Unsubscribe-Post` headers (RFC 8058, Gmail/Yahoo bulk-sender rules); GET and POST both flip `users.emailOptIn=false` and render a confirmation page; the /profile toggle turns it back on. Wired through `sendEmail`/`broadcastEmail` and every player call site (result, missed-game, streak-at-risk/first-timer, game-available, welcome). (7) Polish: result page date reads "Wednesday, September 16, 2026"; dashboard dates en-US; "Lose Streak" card hidden at zero; FAQ "morning" framing now "before the US open"; the lockout countdown bar sat 56px above the bottom for signed-out visitors (no tab bar) and now docks to the bottom for them. Demo page still shows five steps to the live game's four — deliberately left: the demo is a walkthrough and the extra granularity helps there. |
| Archive metrics uniform with the game + leaderboard phone layout | **Complete (2026-09-18)** — two issues Paul reported from his iPhone. (1) `/research/:id` stacked all sixteen metrics in one flat column while the live game and practice show them side by side; it now renders the shared `ResearchMetricsPanel` (A beside B, banded The Long Game / Game-Day Setup) plus a chart button per company, so every presentation of the metrics is the same component. `games.getResearch` now returns `chartSnapshot` for published games and the archive `ChartSheet` uses those archived candles (what players saw before they picked); games that predate snapshotting fall back to the live chart, which leaks nothing on a page that already shows the result. (2) The season table pushed Points off the card at phone width: all three leaderboard tables are now `table-fixed` with explicit `<colgroup>` widths (hidden columns hide their `<col>` too), names truncate, the benchmark pill is desktop-only, and the columns hidden on phones (games, average, played-of-available) reappear as a sub-line under the player name; past-season rows wrap. Verified at 375px: no horizontal overflow, table width equals its card. Also closes audit item 22: Paul's own iPhone screenshots show the pages render correctly on a real device. |
| Magic links v3 + self-healing push | **Complete (2026-09-20)** — Paul reported three symptoms he experienced as one: email links dumped him on an auth page, Clerk emailed "new device" every time, and push kept appearing switched off. Findings: (a) v2 links forwarded to Clerk's HOSTED ticket url, which in practice showed the sign-in/sign-up page instead of signing him in; (b) on iPhone an email link always opens in Safari, which shares no storage with the Home Screen app, so "already signed in" was never true there and every manual Google login was a genuinely new session; (c) v2 stamped a flat 24h on every link, so Friday's link for Monday's game was dead by Sunday — an UNUSED link saying "expired"; (d) the DB showed `pushOptIn=true` throughout and FOUR live iPhone subscriptions (Jun 16, Aug 15, Aug 27, Sep 20): the preference was never lost, the app kept failing to find its own subscription, and in Safari the settings card said "Add to Home Screen first", which reads as "off". Fixes: **(1)** `server/_core/magicLink.ts` + `magicLinkRedirect.ts`: the link carries the raw ticket plus purpose (`play`/`result`) and issue game date; `/api/magic` applies Paul's rules — good until used once (Clerk single-use) or until a newer link for the same purpose exists (stateless: superseded when a later game exists for that purpose via `getLatestGameDateForPurpose`), with a 7-day Clerk cap as security backstop — then redirects to OUR `/email-landing` with the ticket in the url FRAGMENT (an inline script in `client/index.html` moves it to sessionStorage and cleans the address bar before GA loads). v2 links already in inboxes still work (ticket read out of the old `u=` wrapper). **(2)** `EmailLanding.tsx`: already signed in → straight to the destination, ticket untouched (no new session, no new-device email, no countdown); otherwise redeems the ticket in place with `signIn.create({strategy:"ticket"})` + `setActive`; failures say which rule applied (used / superseded / week-old / incomplete). Redeeming needs JavaScript, so mail scanners cannot burn the single use. **(3)** Push: `push.status` returns the account-level `optIn`; `usePushNotifications` silently re-creates a missing subscription when the account wants push and permission is already granted; explicit unsubscribe now sets `pushOptIn=false` so the heal never overrides a real "off"; in Safari on iPhone with an existing subscription the settings card says push is ON and delivered to the Home Screen app. **Platform limit (cannot be coded around):** iOS never opens an email link inside an installed web app — only push notification taps do. Push payloads already carry plain paths and open in the signed-in app. |
| Push is the primary channel, email the fallback | **Complete (2026-09-20)** — Paul's call, after the magic-link investigation showed that an installed-app player got every notification twice: a push that opens the app signed in, and an email that (on iPhone, unavoidably) opens Safari signed out. Rule: for each notification, push goes first to every player with `pushOptIn !== false`; `sendPushToUsers` now returns `reachedUserIds` (players with at least one device that ACCEPTED the message — pure helper `reachedUserIds()` in `server/push.ts`, tested); email is then sent only to players push did not reach, still subject to `emailOptIn`. A player whose only subscription bounced is not "reached" and gets the email the same day, so deleting the app never means silence. Applied in all three fan-outs: `admin.endOfDay` (result push now runs BEFORE the email loop; skipped players don't get magic links minted either), `admin.activateGame` (gained a push it never had), and `streakAtRiskHandler` — the streak-at-risk and finish-your-pick reminders were EMAIL-ONLY until now, so push users never got the two nudges that do the most retention work; they now go by push (`munymo-streak-<id>` / `munymo-finish-<id>` tags, url `/game`) with email fallback, and a player with email off but push on is no longer skipped. Welcome email unchanged (sent before anyone has push). Profile copy explains the email toggle is now the backup channel. **Deliberately not built:** a "send me both" option — it needs a third preference state, i.e. a new `users` column, which requires Paul's written schema approval. Judgment calls Paul delegated (2026-09-20): result emails are not kept as an inbox record for push users; revisit with real player data. |
| Auto-submission at lockout (Decision 1) | **Complete (2026-07-06)** — new `runLockoutSweep()` in `server/autoSubmitHandler.ts` runs via an internal `node-cron` at 9:35 AM `America/New_York` (5 min after the 9:30 ET lockout, DST-safe). Finds every `active` game whose `lockoutAt` has passed (no time window — a missed run self-heals on the next sweep), copies `gutSelection → finalSelection` for picks missing a final, and flips the game to `locked`. `POST /api/scheduled/auto-submit-locked-picks` now calls the same function, authenticated via shared secret (`x-curation-secret`) instead of the retired Manus cron session — the `sdk` dependency is gone. `closeAndScoreGame`'s own gut→final copy remains as an idempotent safety net. |
| Validation question staying open after lockout (Decision 1) | **Complete** — confirmed `picks.submitValidation` (`server/routers.ts`) only blocks `result_published`/`cancelled`, so it already accepts answers on `locked` games; no code change needed. Now that games actually reach `locked` status (see row above), this behavior is live for the first time. |
| Three streak types (Decision 2) | Playing + win + lose streaks tracked. Playing-streak weekend-reset bug fixed (T1, 2026-07-03, commit 34112de). Losing-streak-of-5 intervention UX still outstanding (deferred, P5). |
| Losing streak intervention at 5 (Decision 2) | **Not implemented** |
| Community stats showing raw counts (Decision 7) | **Not implemented** — percentages only |
| `AdminSettings` page at `/admin/settings` | **Does not exist** — no file, no route |
| `app_settings` database table | **Does not exist** — not in schema.ts, no migration |
| `getSetting()` / `getAllSettings()` helpers in `server/db.ts` | **Do not exist** — scoring.ts still uses hardcoded constants |
| Streak-at-risk email trigger | **Complete** — `/api/scheduled/streak-at-risk` endpoint in `scheduledCuration.ts`; auth switched from Manus session cookie to shared secret `CURATION_AGENT_SECRET`; triggered by internal `node-cron` at 8:30 AM `America/New_York` Mon–Fri (DST-safe IANA timezone, always 60 min before the 9:30 ET lockout). Manus cron retired. |
| Scoring v2 (call 40 / reason 25 / confidence 20 / check 15, untimed) | **Complete (2026-10-07); first v2 game expected 2026-10-08.** Paul: "let's build it and push it and try it for a few days." Replaces 80/20 + time-decay, which a replay of the 77 archived games showed rewarded luck (the one-day call was a coin flip for everyone: Paul 42% right, Coin Flip bot 40%) and speed (93% of quiz answers arrive inside 15s). Design and evidence: `references/scoring-homework-findings-2026-10-07.md`; build spec: `references/scoring-v2-build-spec-2026-10-07.md`. **Components (single object `SCORE_WEIGHTS` in `shared/const.ts`, must sum to 100, adjustable for the beta-tester weighting question):** the call 40, your reason 25, confidence 20, reading check 15. Schema (approved in writing 2026-10-07, columns only added): `daily_games.highlightedMetrics`, `daily_games.dayKind`, `picks.reasonMetric/reasonSide/confidence`, `daily_scores.reasonScore/confidenceScore`. **Transition rule: a game is scored under v2 only if `daily_games.highlightedMetrics` is non-null**; earlier games settle under the legacy 80/20 path and show the legacy flow; old score rows keep their numbers (Discussion 8). No mixed day. Practice stayed on 80/20 during the four-day trial; **practice joined v2 on 2026-10-12** (spec `references/practice-v2-build-spec-2026-10-12.md`; archive highlights backfilled by Mo via the admin "Backfill highlights for the archive" button). Mo's prompt now emits `tomorrow.highlightedMetrics` (Section 12), writes comparative reading-check questions, and the Hindsight Spotlight opens by classifying the day (coin toss under 0.25 pts apart, clear under 1, else decisive). Tests: `Scoring v2 (2026-10-07)` block in `server/munymo.test.ts`. **Day-one fixes (2026-10-08, first v2 game VST vs TLN):** the four highlights never showed and the reason step printed "—" because the client expected a dash between ticker and label while Mo writes "VST Market Cap" (separator now optional, `DailyGame.tsx`); "Your day" card after the reading check (reason, confidence, check result, points banked before the open, restored from the pick on reload; `picks.getMyPick` now invalidated after submits); optional unscored "One from an earlier lesson" question with a recap link, for members and guests; company names normalized for display by `shared/companyName.ts` and Mo told to write short names ("Vistra", never "Corp."); reading-check modal heading was dark-on-dark and the modal now scrolls on short windows; admin Create/Edit/End-of-Day forms carry the full current payload (source, summary, 8+8 metrics grid, four highlights, question) and the create form's lockout ISO bug is fixed. |
| Time-decay validation scoring (12–20pts based on answer speed) | **Superseded by Scoring v2 (2026-10-07) for games with highlighted metrics; the legacy path is kept for practice and for games staged before v2.** Originally **Complete (2026-07-06)** — `calculateScore()` in `closeAndScoreGame` (`server/routers.ts`) now passes `pick.validationAnswerTimeMs` as the 5th argument, so `computeValidationScore()` in `server/scoring.ts` actually applies the decay in production instead of always awarding the full 20. Added boundary tests (15s/60s thresholds, null-timing, mid-range). |
| `/demo/autoplay` animated walkthrough | **Does not exist** — no file, no route |
| Resend DNS records (Cloudflare SPF/DKIM/DMARC) | **Done (2026-07-10)** — `munymo.com` shows **Verified** in Resend (us-east-1). DKIM + SPF + return-path MX (`send.`) all verified; outbound email fully authenticated. The earlier "Partially Failed" was only the **inbound-receiving** MX (`@ → inbound-smtp…amazonaws.com`), which Munymo doesn't use — fixed by turning **OFF** Resend's "Enable Receiving" toggle (send-only setup; root domain has no MX and receives no mail). Optional DMARC (`_dmarc` TXT `v=DMARC1; p=none;`) not yet added — nice-to-have for deliverability, not required. |
| `researchSummary` beginner research field | **Complete** — DB column added (migration 0010), wired through `server/db.ts`, `server/routers.ts`, shown by default on `/game` with toggle to full analysis (commit bf9d804) |
| Yesterday's result CTA on /game | **Complete** — full result card with % change, winner trophy, CTA (commit 31bb3ee) |
| Price movement panel on /game/:id/result | **Complete** — two-column card showing both companies' % day change (commit 31bb3ee); actual $ start→finish prices added 2026-07-07 (migration 0012, `companyA/BStartPrice`/`EndPrice` on `daily_games`) — shown when present, curation agent now captures them, historical games without this data just show % change |
| Daily curation agent freshness enforcement | **Complete (2026-07-09)** — freshness is now pre-qualified BEFORE research/writing, not checked after the fact. `scheduledCuration.ts` exposes `POST /api/scheduled/check-freshness` (deterministic, DB-backed) and `GET /api/scheduled/recent-games` now also returns pre-computed `bannedSectors`/`bannedTickers`/`bannedPairs`. The agent's system prompt instructs it to scan news, abandon any thread whose sector/companies are banned immediately (no further research on that lead), and call the new `check_freshness` tool to confirm a candidate sector+pair before writing any content. The old flow wrote the entire game first and only found out about a freshness violation at submission (422), burning a full research-and-write cycle per rejection, up to `MAX_SUBMIT_ATTEMPTS` (4) times — that retry-on-422 path is kept as a safety net but should now rarely trigger. `checkFreshness()`/`computeBannedLists()` are shared between the new endpoint and the final submit-time validation in `dailyCurationHandler`, so the two checks can't drift apart. |
| Source attribution for daily matchup | **Shipped (2026-07-09, migration 0013, commit f2250dc)** — nullable `sourceUrl`/`sourceTitle`/`sourcePublisher` columns on `dailyGames`, threaded through `admin.endOfDay`'s Zod input, `CurationPayload`, and the curation agent's system prompt/JSON output (captures the exact article that gave the "buzz" signal, credited on the game page with a link back). Wired into `AdminEndOfDay.tsx`'s manual JSON-import/form path too. Displayed on `/game/:id` and the archive page under Pairing Rationale. Outbound links use `rel="noopener"` (deliberately NOT `noreferrer`) + UTM tags so publishers see labelled munymo.com referrals (guerrilla-marketing strategy — do not re-add noreferrer, commit 0452cb3). |
| Outbound article click tracking | **Shipped (2026-07-09, migration 0014, commit e9cf163)** — `outbound_clicks` table (purely additive) records each click on a source-article link (gameId/userId/publisher/sourceUrl, all nullable). Public `games.recordOutboundClick` mutation fired fire-and-forget from `DailyGame.tsx`/`ArchiveGame.tsx` (attributes to `ctx.user` when signed in, counts anonymous). Admin `admin.outboundClickStats` query + dashboard card show total + per-publisher breakdown (card only renders once ≥1 click exists). |
| Curation pipeline audit fixes + model failover | **Complete (2026-07-30)** — from a full-pipeline reliability audit (all findings verified against code). (C1) `dailyCurationHandler` now has an idempotency guard BEFORE freshness: a retried POST of an already-applied payload returns `{ok, alreadyApplied}` and re-upserts research/question (heals half-created games) instead of 422ing as a false "freshness violation" — the first run's own created game used to poison the freshness window for every retry. (C2) a concluded-but-unscored game with no usable winner in the payload now rejects loudly (422 + owner email) instead of silently orphaning the game and wedging every later night. (C3) endOfDay revives a cancelled row at the proposed date via `updateGame` instead of dup-keying on the unique gameDate index forever. (M1) a published/locked game at the proposed date is a loud CONFLICT (misdated proposal), not silently "kept". (M2) `lockoutAt` is now always server-computed — 9:30 AM America/New_York, DST-safe `expectedLockoutIso()` (unit-tested), agent's value only logged on drift. (M3) module-level mutex on the handler: concurrent POSTs get 409 instead of racing double-scoring. (M5) endOfDay's per-user email/push fan-out is detached from the HTTP response (DB state commits, response returns, notifications run in background) — response latency no longer grows with user count, which was the main agent-timeout→retry amplifier. (M6) handler dates computed in America/New_York, not UTC (UTC rolled to "tomorrow" at 8 PM ET, mid recovery-window) — and (129e842) the AGENT's prompt date too: the 07-29 boot-sweep recovery ran at 20:05 ET, was told "today is 07-30" (UTC), and queued Friday's game skipping Thursday; the misdated game (870001 GD vs LMT) was re-dated 07-31→07-30 directly in prod (lockout corrected to 13:30Z) and the prompt now names the date as the market's trading date and pins gameDate as "next trading day strictly after the day just scored". Minor: `GET /api/scheduled/recent-games` now secret-gated (leaked the queued future matchup). Model failover: after 2 failed per-turn retries on `claude-sonnet-5`, remaining retries run on `claude-opus-5` (separate serving pool, same API surface), sticky 45 min. Deferred (needs schema change + Paul's approval): M4 sent-marker column so result emails survive a mid-fan-out crash; also deferred: admin republish-with-correction path, streak-at-risk loop hardening. |
| Curation self-healing watchdog (retry architecture v3) | **Complete (2026-07-30)** — after the 2026-07-30 failure (an Anthropic overload storm outlasted the [30s/60s/120s] per-turn budget and killed both run attempts), the single-shot 16:15 ET cron was identified as the real fragility: the run's true deadline is the next market open, hours away. Three layers now: (1) per-turn retry ladder deepened to [30s/1m/2m/5m/10m] (~18 min of patience per research turn, `curationAgent.ts`); (2) hourly watchdog crons at 17:15/18:15/19:15 ET (`index.ts`) call new `runCurationIfOutstanding()` — a no-op unless the earliest active/locked game's session has concluded (>= 16:10 ET on its own date, pure helper `isGameSessionConcluded`, DST-safe, unit-tested) but is still unscored, in which case the full agent re-runs; (3) a boot sweep 3 min after every server start self-heals deploy-killed runs (the in-flight guard is in-memory) and also auto-recovers on the next deploy after a fully failed night. Failure emails are tiered: non-final attempts send "⚠️ auto-retry scheduled — no action needed"; only the 19:15 slot (or boot sweep) escalates to the ❌ manual email, which now points at the admin Run Curation Now button. Mid-session triggering is impossible by construction (the time gate), so extra slots/holidays cost nothing. |
| Admin "Run Curation Now" button | **Complete (2026-07-25)** — new `admin.runCuration` protected tRPC mutation (`server/routers.ts`, adminProcedure + audit-logged as `run_curation_manual`) fires the same `runDailyCuration()` the nightly cron uses, surfaced as a confirm-guarded button on `/admin` (`AdminDashboard.tsx`, "Curation Agent" card). Removes the Railway-secret/Terminal step from failed-run recovery (the deferred idea from the 2026-07-07 incident, revived after the 2026-07-25 failure needed manual recovery again). A module-level in-flight guard in `curationAgent.ts` (`isCurationRunInFlight`) makes cron/endpoint/button triggers mutually exclusive — a duplicate trigger is skipped with `{started:false, alreadyRunning:true}` and the UI says so. Outcome still reported by the usual ✅/❌ curation email. |
| Curation close/create is a no-op when next game exists | **Complete (2026-07-10)** — `admin.endOfDay` previously threw `CONFLICT` if a non-cancelled game already existed for `nextGameDate`, which could error out a run that had legitimately just closed a concluded game (the close commits first — no transaction — so it wasn't lost, but the run reported failure). Now it closes the concluded game, then **skips creation and reuses the existing game** as the next game (teaser/push reflect the real existing matchup, not the discarded proposal; `endOfDay` returns `nextGameCreated`). Still no pileups (nothing new inserted). Also fixed the misleading owner-notification wording that hardcoded "(public holiday)" whenever `marketClosed` was set — `marketClosed` is overloaded (real holiday OR no completed game was due), so the email no longer asserts a holiday. Motivated by the 2026-07-10 state where a manual-recovery run left the schedule a day ahead (DAL/UAL Fri already existed, COST/WMT Mon curated early). Checked against the [[game-cadence-canonical-spec]]. |
| Railway pre-deploy migration pipeline | **Complete** — `npx drizzle-kit migrate` only; migration files committed to repo; idempotent SQL (commits a8fb449, a40450f) |
| Tester agent (synthetic players) | **Trimmed to Coin Flip only (2026-10-12)** — only bot 870002 plays now (`ACTIVE_BOT_IDS` in `shared/const.ts`); the five hidden accounts are retired but stay in `TESTER_BOT_IDS`/`HIDDEN_BOT_IDS` so history stays filtered; the daily email now fires only on an error. Originally 6 accounts (IDs 870002–870012), `node-cron` inside server at 6:00 PM `America/New_York` Mon–Fri (DST-safe, after curation), endpoint at `/api/scheduled/tester-picks` (commit ed89d50) |
| Replace Manus curation with Claude agent | **Complete** — Claude-powered agent in `server/_core/curationAgent.ts` (`claude-sonnet-5` + `web_search`; downgraded from `claude-opus-4-8` 2026-07-18 for ~60% cost saving after hitting the $50/mo API spend limit), `node-cron` inside server at 4:15 PM `America/New_York` Mon–Fri (DST-safe IANA timezone, ~15 min after NASDAQ close year-round), manual trigger at `/api/scheduled/run-curation`. Hardened 2026-07-21 after a run died on a single Anthropic `overloaded_error` (529) and Monday's game went unscored: transient API errors (429/5xx/connection drop) now retry the same research turn up to 3 times with backoff, and any other failure gets one whole-run retry after 10 min before the failure email goes out. Hardened again 2026-07-25 after both attempts of the 2026-07-24 EOD run died on undici's `TypeError: terminated` (connection severed mid-stream — after headers, while the body streamed; the SDK only wraps request-time failures as APIConnectionError, so this bypassed the transient check): `isTransientApiError` (now exported + unit-tested) also walks the error `cause` chain and classifies stream-severance signatures (`terminated`, `Premature close`, `other side closed`, `socket hang up`, `fetch failed`, `aborted`, ECONNRESET/ETIMEDOUT/EPIPE) as transient, so the per-turn retry — which preserves the whole research conversation — handles them instead of the run dying. Endpoint auth switched from Manus session cookie to shared secret `CURATION_AGENT_SECRET`. Env vars set in Railway; both Manus scheduled tasks (curation + streak-at-risk) deactivated. Live smoke-tested (403 on unauthenticated probe). |
| Validation question type rotation | **Complete** — curation agent and reference prompt now instruct varying `questionType` (multiple_choice / true_false / yes_no) using the prior game's type (returned by `/api/scheduled/recent-games`), picking randomly among the other two so the same type never repeats two days running. Previously always defaulted to multiple_choice. Under Scoring v2 (2026-10-07) the type rotation and answer-distribution rules are kept; the question itself is now a comparative reading check needing both columns of the panel, never timed. |
| Research metrics panel v2 (two-group hybrid) | **Complete (2026-07-18)** — the Manus-era 6-metric panel (all long-horizon fundamentals) replaced with 8 metrics per company in two labelled groups: **"The Long Game"** (Market Cap, P/E Ratio, Revenue Growth, Analyst Consensus) and **"Game-Day Setup"** (Next Earnings, Beta, Last Session Move, vs 52-Week High) — dropped EPS (TTM), replaced 52-Week Range with "vs 52-Week High". Rationale: single-day moves are catalyst-driven; the old panel never informed the actual daily prediction (research in `references/learning-hub-research-summary.md`, part of the Learning Hub project). Curation prompt updated in `curationAgent.ts` + `daily-curation-agent-prompt.md`; grouping rendered via new `client/src/lib/metricGroups.ts` in `DailyGame.tsx` and `ArchiveGame.tsx` (word-boundary label matching; legacy games with single-group metrics render ungrouped exactly as before); 4 new static explanations in `metricExplanations.ts`. No schema change (`researchMetrics` is free-form JSON). |
| Streak double-increment on scoring retry | **Fixed 2026-07-06.** `closeAndScoreGame` (`server/routers.ts`) now checks `getPlayerScoreForGame` before scoring each pick; if a score row already exists (a prior run got partway through before failing), the score is still refreshed but `updateStreakForPlayer` is skipped, so a retry after a mid-loop failure no longer double-increments streaks. `daily_scores` also now has a DB-level unique index on (userId, gameId) (migration 0011), so `insertDailyScore`'s `onDuplicateKeyUpdate` actually fires instead of silently no-oping. |
| Duplicate-game/pileup protection | **Fixed 2026-07-06.** `endOfDay` (`server/routers.ts`) checks for an existing non-cancelled game on `nextGameDate` before calling `createGame`, throwing `CONFLICT` if one is found. `daily_games.gameDate` also now has a strict DB-level unique index (migration 0011, D1 approved by Paul) — a historical duplicate (two different games both published for 2026-06-18, ids 30001/60001) was found during the pre-flight check and resolved by re-dating id 60001 to 2026-06-19 before the index could be added. |
| Member personal referral QR code | **BUILT 2026-11-11; migration 0023 applied 2026-11-11 (Fable-reviewed, no blocking issues)** — every member gets one permanent personal code, created lazily on first `/profile` visit (`referral.myPersonalCode` → `getOrCreateMemberCode` in `server/referral.ts`), stored as an ordinary `referral_codes` row with new nullable unique `memberUserId` (Paul approved in writing 2026-11-11; he runs `scripts/apply-migration.sh` BEFORE the push). QR rendered server-side (`qrcode`, level Q, black on white) at public `GET /api/referral/qr/CODE.svg|png` (`?download=1` attaches; PNG 2048px), encoding `https://munymo.com/r/CODE`. UI: "Invite Friends" section on `/profile` (`ReferralQrCard.tsx`). Shared-pipeline fixes: self-referral and pre-existing accounts no longer count as signups (`decideAttribution`), re-scan within the hour keeps the stored cookie, atomic counters, link-preview bots not counted, `/r/` disallowed in robots.txt, erased members' codes suspended, `claim` refuses personal codes. Privacy policy gained a referral-cookie paragraph. Spec: `references/member-referral-qr-spec.md`. Credit is a COUNT only (no reward). 10 tests in `server/referral.test.ts` (incl. QR decode round-trip). NOT verified in a browser (signed-in pages cannot run locally); see the spec's Verification section. |
| Referral signup attribution | **Fixed 2026-07-06** — replaced the dead `POST /api/referral/attribute` Express route (required a Manus cron session nothing could present) with a `referral.attributeSignup` protected tRPC mutation, called once client-side after first sign-in when the `munymo_ref` cookie is present. See Section 22. |
| Account deletion / right to erasure | **Shipped (2026-07-16)** — the privacy policy (`PrivacyPolicy.tsx` §6) promised "if you delete your account, we will remove your personal data", but **no erasure mechanism existed**: the only path was `deactivateAccount`, which sets `deactivated=true` and keeps everything (correctly labelled as deactivation in the UI — nothing was lying to users, the capability was simply absent). New `dashboard.deleteAccount` protected mutation (`server/routers.ts`) + `eraseUserPersonalData()` / `ERASED_USER_FIELDS` (`server/db.ts`), surfaced as a separate "Delete Account Permanently" option in the `/profile` Danger Zone, below and visually distinct from Deactivate, with type-`DELETE`-to-confirm. **Deletes the Clerk user first, then scrubs our row** — Clerk holds the authoritative email/name/credentials, so scrubbing locally alone would leave the real personal data in Clerk and the user still able to sign in. Clerk-first also means a Clerk failure aborts with nothing changed and the user can retry; the reverse order would destroy the `clerkId` needed to find them again. Erasure nulls clerkId/openId/name/displayName/email/loginMethod, sets deactivated=true and both opt-ins false, and deletes `push_subscriptions` rows (an endpoint URL identifies a device). **No schema change and no `db:push`** — every target column was already nullable, and MySQL permits many NULLs in a unique index so erased rows don't collide on clerkId. The user row is deliberately kept: picks/scores/streaks/leaderboard reference it only by integer id, so history survives anonymously (which §6 already reserves the right to retain) with no cascading deletes. Leaderboard already falls back to "Anonymous" on a null name, so no client change was needed. Guarded by tests that fail if a new personal column is added to `users` and not covered by `ERASED_USER_FIELDS`, and that assert the mutation throws rather than reporting a success it didn't achieve. **Not verified end-to-end in a browser** — `/profile` is auth-gated and the local Clerk key is production-only; deletion was deliberately never exercised against real data. |
| Reader text-size control (accessibility) | **Shipped (2026-07-16)** — Small/Medium/Large segmented control in the `PublicLayout` header (`client/src/components/TextSizeToggle.tsx`), backed by `TextSizeProvider` (`client/src/contexts/TextSizeContext.tsx`). Sets the **root** font-size to 100% / 112.5% / 125%, persisted to `localStorage` under `munymo-text-size`; an inline script in `client/index.html` applies the saved size before first paint to avoid a flash. Scaling the root (rather than restyling text) makes every rem-based token — text, spacing, radii — grow proportionally, so layouts keep their proportions. Percent units mean a reader's own browser default font size is respected and scaled on top. **The default is now Medium (112.5%), so the whole site reads ~12.5% larger than before** — the previous look is still available as "Small". Measured on real pages at 320/360/375/390px: zero horizontal overflow at every step. Two supporting fixes shipped with it: 8 hardcoded `text-[10px]` labels (Home/GameResult/DailyGame) converted to `text-[0.625rem]` so they actually scale, and the header wordmark pinned to a fixed 28px height (it was `h-7`, i.e. rem, so it grew with the text and crowded the controls on narrow phones). Known gaps: auth-gated pages (research/final steps, dashboard) were not driven in a browser because the local Clerk key is production-only. The lucide-icons gap is now closed (2026-07-16): `--icon-scale` (1 / 1.125 / 1.25) is set on `<html>` by `TextSizeContext` and the pre-paint script, and `svg.lucide` in `index.css` applies it as `transform: scale(...)` — a visual-only transform, so px-sized icons keep pace with the text without any layout reflow. |
| Mobile pinch-to-zoom blocked | **Fixed (2026-07-16)** — `client/index.html`'s viewport meta carried `maximum-scale=1`, which disables pinch-to-zoom on Android Chrome and fails WCAG 1.4.4 (Resize Text); iOS Safari has ignored it since iOS 10. Removed, so readers can zoom. |
| Beta signup reinforcement + welcome email | **Shipped (2026-07-16)** — the landing page's beta CTAs previously opened Clerk's generic sign-IN dialog with no beta framing, and nothing ever confirmed to a new tester that they'd joined the founding beta. Three pieces: (1) all four landing CTAs (`Home.tsx`) now use `SignUpButton` so new visitors land directly on the sign-up view; (2) `ClerkProvider` in `main.tsx` carries a `localization` override so the sign-up dialog is titled "Join the Munymo founding beta" (sign-in gets "Welcome back to Munymo"); (3) a founding-beta welcome email (`buildWelcomeEmail` in `server/email.ts`, house template style) is sent fire-and-forget on first sign-in from the new-user branch in `server/_core/context.ts` — guarded by an in-process Set against concurrent-first-request double-sends, and a send failure never blocks authentication. PublicLayout's "Sign in" menu item deliberately stays `SignInButton` (returning users). |
| Beta feedback channel (form + reply-to) | **Shipped (2026-07-16)** — the welcome email invited feedback but no channel existed (and munymo.com is send-only in Resend, so replying mailed a dead address). Three pieces: (1) every outgoing email now sets `replyTo: feedback@munymo.com` (`sendEmail` in `server/email.ts`); Paul set up Cloudflare Email Routing to forward that address to his inbox; (2) new `/feedback` page (`client/src/pages/Feedback.tsx`, "Give Feedback" in nav) → `feedback.submit` protected tRPC mutation → `buildFeedbackEmail` (HTML-escaped message + player name/email/id) sent to feedback@munymo.com; 60s per-user in-memory cooldown; a failed send throws so the player is never told "sent" when it wasn't; (3) welcome email now says reply or use the form, linking `/feedback`. |
| Learning Hub — Phases A + B (all 5 levels, 32 lessons) | **Shipped (2026-07-18)** — new `/learn` (level ladder) and `/learn/:lessonId` (lesson + quiz) public routes, both free for every tier permanently. Static, hand-authored lesson content ships in the client bundle (`client/src/content/lessons/`) — all 32 lessons across Levels 100–500 now live; the "Coming soon" state on `/learn` clears automatically per level once it has lessons (no separate flag to flip). New additive `lesson_progress` table (`userId`, `lessonId`, `completedAt`, `quizCorrect`, unique on user+lesson) tracks completion via `learn.getProgress` / `learn.markComplete` (protected tRPC, validated against `shared/lessonIds.ts`, which a unit test keeps in sync with the content files and which now lists all 32 ids). Deterministic, zero-AI-call "lesson of the day" card on `/game` (`client/src/lib/lessonOfTheDay.ts`) matches the live matchup's Beta/Next-Earnings/52-Week-High/analyst-action signals to a relevant lesson (the Level 400 Analysts lesson is tagged `analyst` so rule 4 now has a real target), falling back to a rotation over `catalyst`/`fundamentals`/`valuation`/`sector-story`/`basics`-tagged lessons; dismissable per day via localStorage. Content follows the spec's voice guide including US English spelling (rule 8, added during Phase A review) throughout. Full spec in `references/learning-hub-build-spec.md`. Content review by Fable pending before this merges to `main`; the `lesson_progress` schema addition still awaits Paul's written approval and has not been pushed via `pnpm db:push`. Out of scope for v1 (per spec Section 8): spaced-repetition review cards, the interactive pick-page Scorecard tool, MunyIQ integration, tier gating, localization. |
| App-style bottom tab bar (mobile) | **Complete (2026-07-24)** — `client/src/components/BottomNav.tsx`, rendered by `PublicLayout` on every player page. Mobile-only (`md:hidden`), **signed-in players only** (signed-out visitors keep the clean marketing site). Five tabs: Today (`/game`), Research, Learn, Ranks (`/leaderboard`), Me (`/dashboard`, also active on `/profile`); active tab in brand green with `aria-current`. Height contract: 56px + `env(safe-area-inset-bottom)` (iPhone home indicator); an in-flow spacer keeps the footer visible; z-30 sits under the header menu backdrop (z-40) and ChartSheet (z-200). DailyGame's lockout countdown bar mobile offset updated from the fossil `bottom-[56px]` to the same safe-area calc so it docks on top of the bar. Historical note: a Manus-era bottom nav existed only in Manus's working copy and never landed in this repo — only the countdown's 56px offset survived; this is a fresh rebuild. |
| Landing page FAQ section | **Complete (2026-07-24)** — new SECTION 6 on `/` (`client/src/pages/Home.tsx`), between the beta-recruitment section and the final CTA. 10 questions about Munymo itself (what it is, the gut-then-research two-step, 80/20 scoring, not-trading/not-advice/not-gambling, streaks + Away Status, matchup curation, MunyIQ, free beta), answers distilled from the Evolution of Munymo document into US English; rendered with the shadcn accordion. The same `FAQ_ITEMS` array also emits `FAQPage` JSON-LD structured data for Google + AI search (GEO). |
| SEO on-page basics (titles, meta, h1, OG, structured data) | **Complete (2026-07-24)** — before this, every page's title tag was just "Munymo", with no meta description, no Open Graph/Twitter tags, and no `<h1>` on the landing page. Now: keyword-bearing default title + meta description + static OG/Twitter card + `Organization`/`WebSite`/`WebApplication` JSON-LD in `client/index.html`; per-route `document.title`/description/canonical via new `client/src/hooks/usePageMeta.ts`, called from every routed page — including dynamic per-game titles on `/research/:id` ("LLY vs NVO — Which Stock Performed Better?") and per-lesson titles on `/learn/:lessonId`. Landing hero's "Introducing Munymo" line is now the page `<h1>` with the primary phrase "daily stock market prediction game"; 3 search-phrased FAQ items added (simulator, Wordle-for-stocks, beginner learn-by-playing → 13 total, all feeding the FAQPage JSON-LD). Keyword research + full strategy (incl. deferred P3 content ideas) in `references/seo-keyword-strategy-2026-07-24.md`. **Server-side since 2026-08-05** — GSC showed every URL pending with identical homepage HTML (per-route titles only existed after JS ran, and every path returned 200, so Google saw 40+ duplicates plus soft-404s). `resolvePageMeta`/`injectPageMeta` in `server/_core/seo.ts` now rewrite `<title>`/description/og:/twitter:/canonical in the served `index.html` for every route (mirrors every `usePageMeta` call — keep the two in sync when adding pages), inject `noindex` on auth-gated shells, and return real HTTP 404s for unknown routes/games/lessons (SPA shell still renders NotFound). Wired into both catch-alls in `server/_core/vite.ts` (dev + prod), fail-open to the plain shell on any error; covered by `server/seoMeta.test.ts`. Follow-ups: a proper 1200×630 OG share image (current one reuses the wide logo PNG). |
| sitemap.xml + robots.txt | **Complete (2026-07-24)** — `GET /sitemap.xml` served dynamically by `server/_core/seo.ts` (registered before the static/Vite middleware in `index.ts`): 9 public static routes plus every `result_published` game as `/research/:id` with `<lastmod>`, so the archive is crawlable and the sitemap grows automatically each trading day (1h cache, capped at 5000 games). `client/public/robots.txt` allows all crawlers, disallows `/admin`, `/dashboard`, `/profile`, `/api/` (**except `/api/trpc/`, which must stay allowed — see "Archive pages render for Google", 2026-10-07**), and points to the sitemap. Submit `https://munymo.com/sitemap.xml` once in Google Search Console. |
| Multiple simultaneous "active" games pileup | **Fixed 2026-07-06.** Root cause: the close-game query in `scheduledCuration.ts` (`dailyCurationHandler`) ordered candidates by `desc(gameDate)` — picking the LATEST (a future, not-yet-played) active/locked game to close instead of the earliest. The old curation-agent prompt had the same ambiguity ("find the most recent game with active/locked status" over a newest-first list). Once more than one active game existed, each night's run would close the wrong (future) game with fabricated data while the real one from that day sat forever unresolved, and a new game kept getting added — exactly the "cron timing issue" symptom seen across several days. By 2026-07-06 this had produced three unresolved rows: July 6 (AMZN/TSLA, manually cancelled by Paul), July 7 (NVDA/AVGO, `lockoutAt` wrongly `13:00 UTC` instead of `13:30 UTC` — a recurrence of the bug "fixed" once before in commit `633c3ae`), and July 8 (GOOGL/META, pre-curated ahead of time, which should never happen). **Manual cleanup performed:** July 8 (GOOGL/META) and the cancelled July 6 (AMZN/TSLA) rows deleted entirely (with their `game_research`/`validation_questions` children); NVDA/AVGO's `gameDate` moved to `2026-07-06` and `lockoutAt` corrected to `2026-07-06T13:30:00.000Z`, so it now correctly stands in as today's game. July 7 and July 8 are blank and will be freshly curated when those dates actually arrive. **Code fix:** the close-game query now orders by `asc(gameDate)`; both `curationAgent.ts`'s system prompt and `daily-curation-agent-prompt.md` now explicitly say to pick the EARLIEST-dated active/locked game, not the first one in the (newest-first) list. |
| Leaderboard showed real names instead of chosen display names | **Fixed (2026-08-25)** — `getLeaderboard()` and `getProvisionalLeaderboard()` (`server/db.ts`) selected `users.name`, which is the full legal-ish name Clerk supplies at sign-up, so the public rankings published every player's real name and the handle they set on `/profile` (`dashboard.updateDisplayName` → `users.displayName`) appeared nowhere. Every other surface already coalesced correctly (`PublicLayout.tsx`, `MyDashboard.tsx`, `PlayerProfile.tsx`, `dashboard.getStats`'s `playerName`) — the leaderboard was the only place that didn't. Both queries now select `displayName` + `name` and map through a new exported `publicPlayerName()` helper (`displayName ?? name`), still returning the same `userName` field, so `Leaderboard.tsx` is unchanged. Erased accounts have both columns nulled by `ERASED_USER_FIELDS`, so they still fall through to the client's existing "Anonymous" rendering. No schema change. Covered by 4 unit tests in `server/munymo.test.ts` including one asserting the real name can't leak once a display name exists. Note `referralRouter.ts`'s `ownerName` reads `displayName` alone, but that's an admin-only view, not a public ranking — deliberately left as is. **Extended same day:** the no-display-name fallback no longer publishes the full real name either — `abbreviatePlayerName()` reduces it to first name + surname initial ("Paul Kennedy" → "Paul K"). Middle names are skipped (the initial comes from the surname, not the middle name); generational and professional suffixes are dropped so "Paul Kennedy Jr" is "Paul K", not "Paul J"; single-token names are returned whole (many cultures use one, and Clerk accepts one) rather than reduced to nothing; only the leading character is capitalized, so "McDonald" survives intact instead of being title-cased to "Mcdonald"; whitespace-only names return null and render as "Anonymous". Abbreviation is for PUBLIC surfaces only — a player's own name shown back to them in the header, `/dashboard` and `/profile` is deliberately still shown in full. 14 further unit tests cover the edge cases. |
| PWA cold launch showed the signed-out CTA to signed-in players | **Fixed (2026-08-25)** — `useAuth()` derived `isAuthenticated` as `isLoaded && isSignedIn && Boolean(user)`, gating on two sequential waits: Clerk's script loading and refreshing the session token, and then the `auth.me` tRPC round-trip. Launching the installed PWA from the home-screen icon meant seconds of "signed out as far as the UI knows", during which the hero CTA rendered `Start Playing — It's Free` wrapped in `<SignUpButton mode="modal">` — so a quick tap threw an already-signed-in player into the sign-up modal, and the mobile `BottomNav` was absent and then popped in, shifting the page. Fix is two-layered: (1) a new `likelyAuthenticated` reads Clerk's verdict directly (`isLoaded ? isSignedIn === true : hint`), which settles one full round-trip earlier than `isAuthenticated` because it doesn't wait on `auth.me`; (2) a `munymo-auth-hint` localStorage flag records the last resolved verdict and covers the window before Clerk itself loads, kept in step by an effect on `isLoaded`/`isSignedIn` and cleared inside `logout()` **before** `signOut()` (its redirect to `/` can beat the effect). `Home.tsx`'s four CTA/section gates and `BottomNav.tsx` now use `likelyAuthenticated`; everything needing the DB record (admin gating, the header's name/avatar block) still uses `isAuthenticated`/`user`. **The hint is a rendering optimization, never authority** — it is client-side and user-writable; auth is still enforced by Clerk on the client and `protectedProcedure` on the server, and a stale hint self-corrects the moment Clerk loads (worst case: a signed-out visitor sees `Play Today's Game`, a plain `<Link href="/game">`, and gets the normal sign-in prompt on that auth-gated page). `localStorage` access is try/caught for Safari private mode. No layout or copy change to the landing page (§20 respected). |
| Crawlable internal links in the served html | **Complete (2026-09-12)** — Search Console showed every `/research/:id` archive page stuck at **"Discovered - currently not indexed"** with `last_crawl` never set: Google knew the URLs (from the sitemap) but had never fetched them. Diagnosis: the html actually served for `/research` contained **zero `<a>` tags** — 372KB of shell with every link rendered client-side by React — so the sitemap was the ONLY discovery path and there was no internal-link signal suggesting the pages mattered. (Google's second-wave JS render does find them eventually, but it is lower priority and unreliable at low authority.) The Aug 5 server-side work fixed `<title>`/description/canonical; the *link graph* was still JS-only. New `buildCrawlLinks()` + `injectCrawlLinks()` in `server/_core/seo.ts` render a real `<ul>` of links into the shell, wired into BOTH catch-alls in `vite.ts` (dev + prod) alongside `injectPageMeta`: `/research` gets all published games (capped 300), `/learn` all 32 lessons, `/` the four hubs plus the 12 newest games. Anchor text is the ticker pairing (`NEE vs CEG — 2026-09-11`) and the lesson title, not "read more" — that is the only anchor text Google gets for those pages. Placed inside `<div id="root">`; `main.tsx` uses `createRoot` (NOT `hydrateRoot`), so React replaces it wholesale on mount — verified no hydration warnings, no leftover nav in the DOM, no visual change. **Not cloaking:** the links are real, resolve to real pages, and match what the React app renders; the site is also now usable with JS disabled. The published-game list is shared with the sitemap behind a 15-min in-memory cache (`getPublishedGames`), so building the list on every shell request costs no extra query; DB failure serves the last good list, else no links — never a 500. **Also fixed in the same change:** the 32 `/learn/:lessonId` pages were missing from the sitemap entirely (only `/learn` was listed) — sitemap went 69 → 101 URLs. Covered by 9 tests in `server/seoMeta.test.ts`. Companion connector work (not in this repo): the local GSC MCP at `~/WorkSpace/tools/google-search-console-mcp` was re-authorized from `webmasters.readonly` to full `webmasters`, gaining real sitemap submission; its `submit_url_for_indexing` was a **stub returning hardcoded success without calling anything** and now refuses honestly, `check_indexing_status` read camelCase keys off a snake_case dict (every field but `verdict` reported UNKNOWN), and `get_index_coverage`/`get_mobile_usability_issues` queried an invalid `issue` dimension and always 400'd — both now say so instead. Sitemap resubmitted 2026-09-12: Google re-downloaded within minutes after 7 weeks stale (last fetch had been 2026-07-24, twelve days BEFORE the Aug 5 fix it needed to see). |
| Admin Player Management — status invisible + away-status drift | **Fixed (2026-09-16)** — found while investigating the first real signup (user 5370001), whose `streak_records.awayStatus` read `"away"` while `users.awayStatus` read `false`. **Root cause (real bug, not cosmetic):** `streak_records.awayStatus` is canonical — the streak engine and `streakAtRiskHandler` read it — and `users.awayStatus` is a display mirror that `/profile` reads (`PlayerProfile.tsx`). The PLAYER's own toggle wrote both (`routers.ts` ~1412-1416), but `admin.setPlayerAwayStatus` → `setAwayStatus()` wrote ONLY the canonical field, so an admin-set Away left the player's own profile page still showing "Active" while the streak engine treated them as away. `setAwayStatus()` now mirrors to `users.awayStatus` (`away` → true; `active`/`missing` → false), matching the player path. **UI, second cause:** `AdminPlayers.tsx` never displayed away status at all — the "Status" column showed `player.role` — and offered two same-looking buttons ("Away"/"Active") with no confirm, so a click produced a success toast with no visible change. On mobile the `<table>` squeezed its action column off-screen, leaving a single unlabelled icon as the only visible control; Paul changed a real user's status by accident this way. Replaced the table with a stacking card list (no horizontal overflow at any width), a coloured status badge (Active/Away/Missing), and ONE button naming the change it will make ("Set Away" / "Set Active") behind a confirm that spells out the consequence (streak protected, reminder emails suppressed). New `getPlayersForAdmin()` in `db.ts` backs `admin.listPlayers` (was `getAllUsers()`, users-table only): joins `streak_records` for canonical away status + current streak, and counts `push_subscriptions` per player in one pass (not N queries). **Rows now show `pushDevices`, not just `pushOptIn`** — `pushOptIn` defaults to `true` at signup (`schema.ts:38`) so it says nothing about reachability; only a registered subscription means a push can be delivered, and the first real user had `pushOptIn: true` with zero devices. No schema change. 3 tests in `server/munymo.test.ts` guard the mirror. **Not visually verified** — `/admin/*` is auth-gated and the local Clerk key is production-only, so the rendered page could not be checked locally; `tsc`, 185 tests and `pnpm build` all pass. |
| Unique server-rendered body content on leaf pages | **Complete (2026-09-16)** — follow-up to the 09-12 link-list fix, which worked: Search Console showed the archive pages moving from never-crawled to **crawled within hours** of the sitemap resubmit (`/research/1770001` crawled 09-12 09:44, `/research/870001` 10:04), and `/terms` went "URL is unknown to Google" → **Submitted and indexed**. But they still didn't index — status became **"Duplicate, Google chose different canonical than user"** with Google naming `/research/2` as the canonical for the WHOLE archive (that one page is indexed; the other ~60 are folded into it). **Cause, verified against the live site:** every `/research/:id` served a unique `<title>` AND a correct self-referential canonical, but `<div id="root">` was **empty — 0 bytes** — so all ~60 pages were byte-identical below the head. Google dedupes on body content and overrode our declared canonical. Unique metadata is not sufficient; the body needs unique words. `buildCrawlLinks`/`injectCrawlLinks` renamed to **`buildCrawlContent`/`injectCrawlContent`** (the job is no longer only links) and extended: hub routes still get link lists, and leaf routes now get their real content. `/research/:id` renders an `<article>` with the ticker-pair h1, both company names, sector, date, the result (winner + both % moves), `pairingRationale`, and the `researchSummary` prose — ~3KB of unique text per page, verified distinct by hash between two games. `/learn/:lessonId` renders the lesson title, `jargonTerm`, full `body` prose and `matchupHook` (~2.5KB). Both append hub + sibling links (never self-linking) so leaf pages carry an internal link graph rather than being crawl dead-ends. **Leak guard preserved:** only `result_published` games render, mirroring `resolveArchiveGameMeta`, so a queued future matchup can never appear in the html; a nonexistent id renders nothing (verified 0 bytes). Content is escaped via `htmlEscape`, paragraphs split on blank lines. React still replaces it on mount (`createRoot`) — verified no leftover markup, no hydration warnings, correct page renders. **The same trap was waiting for lessons**: `/learn/l100-1` had an identical empty body and sat at "Discovered - currently not indexed" (only entered the sitemap 09-12, not yet crawled) — fixed before Google reached it. Sitemap now re-read regularly (09-12, then 09-15) at 102 URLs, up from 34 stale since July. 5 new tests in `server/seoMeta.test.ts` (190 total). Search performance remains 5 impressions/28 days — noise at that volume, not a trend. |
| Manus runtime + jsxLoc plugin shipping to production | **Fixed (2026-09-16)** — found during a forward-looking audit of what else could block indexing. `vite.config.ts` line 153 ran `jsxLocPlugin()` and `vitePluginManusRuntime()` **unconditionally**, so both dev-only tools shipped in production builds. The Manus runtime injected a **366KB INLINE script into every page's html** (visible on the live site as the block beginning `window.__MANUS_HOST_DEV__ = false;`) — a leftover from the platform Munymo migrated off, doing nothing but bloating every response. Worse for SEO: it made every archive page **99.2% byte-identical boilerplate** (3,002 bytes of unique content in a 375,590-byte document), which is the opposite of what you want while Google is deciding whether those pages duplicate each other — it had already collapsed the whole archive onto `/research/2`. `jsxLocPlugin` put **2,219 `data-loc`** source-location attributes in the production bundle (dead weight plus needless disclosure of the source tree). Both are now gated behind `process.env.NODE_ENV === "production"` and kept in dev, using the SAME gate `vitePluginManusDebugCollector` already used — verified sound by the fact that the debug collector correctly emits nothing in production, which proves `vite build` sets NODE_ENV itself. **Results:** built `index.html` **375,590 → 5,640 bytes** (−98.5%); unique-content share per archive page **0.8% → 34.4%**; JS bundle 1,234,780 → 1,120,471 bytes (−114KB); `data-loc` 2,219 → 0. **Verified carefully rather than assumed:** ran the actual production build on a test port and browser-tested it — React mounts, `/`, `/learn`, `/research` and `/research/:id` all render correctly, server-rendered content still present, no leftover injected markup, `window.__MANUS_HOST_DEV__` now `undefined` with nothing depending on it, no new console errors; dev server separately confirmed unchanged (plugins still active, page still 200). Bonus finding, NOT fixed: the umami analytics tag ships with its placeholder unreplaced (`src="%VITE_ANALYTICS_ENDPOINT%/umami"`), so it 400s on every page load in production — analytics is silently dead and it is the source of the recurring console error. Needs `VITE_ANALYTICS_ENDPOINT`/`VITE_ANALYTICS_WEBSITE_ID` set in Railway, or the tag removed. **Fixed same day:** new `stripUnconfiguredAnalytics()` (`seo.ts`, wired into both `vite.ts` catch-alls) removes the tag while its placeholders are unresolved — so the failed request and console error are gone and nothing is silently pretending to collect data. Deliberately STRIPPED rather than deleted from `client/index.html`: set the two env vars and rebuild, the placeholders resolve, the function stops matching and the tag ships again. GA4 (`G-RLCKFXCSF3`) is a separate working install and is untouched — verified still present. 4 tests. |
| Archive pages render for Google + descriptive URLs | **Complete (2026-10-07)** — the real reason the archive never indexed. After the 09-16 body fix Google kept every `/research/:id` at **"Duplicate, Google chose different canonical than user"** → `/research/2`, even after re-crawling on 10-02. The served html was fine; the problem was the **rendered** page. Google indexes after running the JavaScript and obeys robots.txt for every request the page makes, and `robots.txt` had `Disallow: /api/` — so `trpc.games.getById` was blocked, `ArchiveGame` fell through to **"Game not found."**, `usePageMeta` reset the title to the site default, and all ~80 archive pages rendered identically for Google (44 words each). Lessons were unaffected because their text is bundled in the app. A normal browser never shows this; it was found by a new local tool, `~/WorkSpace/tools/googlebot-render-audit` (headless Chrome, Googlebot UA, robots.txt enforced on every sub-request, rendered-text duplicate/thin/error detection across the whole sitemap — run `node audit.mjs https://munymo.com`). **Fixes:** (1) `robots.txt` now `Allow: /api/trpc/` (longest match beats `Disallow: /api/`), and every `/api/trpc` response carries `X-Robots-Tag: noindex` so JSON URLs never list in results. (2) **Prefetched page data:** `buildPrefetch` (`seo.ts`) embeds the archive page's four public query results (`getBySlug`, `getResearch`, `getCommunityStats`, `getValidationQuestion`, via `appRouter.createCaller` as a signed-out visitor) as `window.__MUNYMO_PREFETCH__` (superjson, `<` escaped); `main.tsx` seeds the React Query cache from it before first render, so the page renders without any API call. Keys must match the `useQuery` calls in `ArchiveGame.tsx`. (3) **Descriptive URLs** (agreed 09-22): `/research/fcx-vs-scco-2026-07-28` and `/learn/what-a-share-actually-is`, defined once in `shared/slugs.ts` (`archivePath`, frozen `LESSON_SLUGS` map — a lesson title edit never changes its URL; a new lesson needs an entry or the test fails). Game dates are unique, so the slug resolves by date and must match exactly (`getPublishedGameBySlug`, new public `games.getBySlug`); only published games ever get a slug, so tomorrow's tickers never appear in a URL. Old URLs **301** server-side (`resolveLegacyRedirect`, query string kept) and are swapped client-side via `replaceState` for in-app links that only know an id. Sitemap, canonical, crawl links, IndexNow ping, ResearchHub/LearningHub/lesson nav/admin links all use slugs. Dev + prod shell decoration consolidated into `decorateShell()` in `seo.ts`. Numeric ids remain the internal keys (DB, lesson progress). New tests in `server/seoMeta.test.ts` (317 total). |
| Search snippets: lesson descriptions, archive hub intro, site icon, brand profiles | **Complete (2026-12-12)** — from the 10-14 review of real Google results. (1) Each lesson's meta description is now its own opening sentences, 110–160 chars (`shared/lessonMeta.ts`, used by `server/_core/seo.ts` and `LessonPage.tsx`); all 32 used to share one boilerplate line, so Google wrote its own mangled snippets. (2) The `/research` hub intro is rewritten ("Every past Munymo matchup in one place…") and also served in the html (`RESEARCH_HUB_INTRO` in seo.ts, keep in step with `ResearchHub.tsx`). (3) The Organization JSON-LD in `client/index.html` gained `sameAs` for facebook.com/munymo_game and instagram.com/munymo_game, to tie the brand together against Google autocorrecting "munymo" to "minymo". (4) Site icon (ff95981, live since Oct): 48/96/144px "mo" favicons plus a real `/favicon.ico`, because Google only uses square icons in multiples of 48px and kept the old "no" icon. Tests in `server/seoMeta.test.ts`. |
| Archive landing CTAs + shareable result cards | **Complete (2026-10-12)** — archive pages were getting search traffic (15+ showing in results after the 10-07 fix) but never said what Munymo is or asked the reader to do anything. **Archive page (`ArchiveGame.tsx`):** an intro strip under the header ("This is a past Munymo matchup… Free, no sign-up" + **Play today's matchup** → `/game`, which guests can play), and a closing card ("Think you'd have called it?") with Play, **Share this matchup** (native share sheet / clipboard), and **More matchups** — 4 related games, same sector first then newest (new public `games.getRelated`, `listRelatedPublishedGames` in `db.ts`; prefetched in the html like the rest of the page). Server crawl links on leaf pages now also list same-sector siblings first. **Community stats bug:** a game re-scored after bots were excluded from the crowd split kept its old percentages, so pages showed "0 participants" beside a 20%/80% split — `computeAndStoreCommunityStats` now zeroes the splits too, and the panel is hidden entirely until a real player took part. **Share cards:** the result Share button used to send an emoji grid ("🧠❌ 🔬✅ → 100/100") plus a link to the sign-in-only `/game/:id/result`, which unfurled as the generic site logo card — meaningless to anyone outside the game (Paul's feedback). Now: a plain-English line ("I called PEP vs KDP on Munymo and scored 100/100. 🔥 4-day streak. Can you beat me? …") and a link to the public archive page carrying the result as `?s=100&r=1&st=4&c=c` (`shared/shareParams.ts`, strictly parsed — small integers and fixed codes only). That link unfurls into a **1200×630 card** rendered at `GET /og/:slug.png` (`server/_core/shareCard.ts`: satori + @resvg/resvg-js, Plus Jakarta Sans from @fontsource, brand greens): both tickers, short company names, each stock's % move, a WINNER badge, the sharer's "I called it · 100/100 · Confident · 4-day streak" banner, and a footer explaining the game with a "Can you beat me?" button. Without params it's the plain matchup card ("Which stock would you have picked?"), which every archive page now uses as its og:image (`twitter:card` → `summary_large_image`, og:title/description per page via new `PageMeta.image/socialTitle/socialDescription`). Canonical ignores the query, so shared links never create duplicate pages. Published games only; PNGs cached in memory (300) and `Cache-Control: public, max-age=86400`. Pre-v2 scores are left off the card (not out of 100). Tests: `server/shareCard.test.ts` (param parsing incl. junk input, company-name shortening, a real PNG render so a missing font/binary fails CI, meta injection). **Follow-up same day:** shared `client/src/components/ShareActions.tsx` now powers both the result Share button and the archive page — Share (phone share sheet / clipboard), **Save image** (fetches the card; on phones opens the share sheet with the image file so it can go to Instagram Stories or Photos, elsewhere downloads it — Instagram can't take links), and **Post to X / Facebook / WhatsApp** intent links shown only where there is no share sheet (desktop). Archive winner box gained a **"Why VST won ↓"** jump to the Hindsight Spotlight (`id="hindsight"`), which sits a long scroll down on phones. "Add your socials" on profiles was considered and declined (Paul agreed): the share sheet already reaches every installed app, and public handles add privacy/spam-moderation work for no benefit pre-launch. |
| Retention: first-timer reminder, push prompt, threshold 20→10 | **Complete (2026-09-16)** — three changes from the retention analysis prompted by the first real signup churning after one session. **(1) First-timer reminder email.** `streakAtRiskHandler` skipped anyone with `currentStreak <= 0`, and a streak is only written at scoring time — HOURS after lockout — so by construction the reminder could never reach a player on their first game. That is exactly how user 5370001 was lost (gut pick 02:54Z, lockout 13:30Z, no push device, no streak, no contact). The handler now routes on whether a streak exists: streak > 0 keeps the existing `buildStreakAtRiskEmail`; no streak gets a new `buildFinishYourPickEmail` that reflects back the gut pick they made and points at the research, and **deliberately never mentions streaks** (leading with something unearned reads as noise). Guarded so it only emails players who actually STARTED — a gut pick with no final — because emailing everyone who hasn't played would be daily spam. Away players still skipped. 5 tests. **(2) Push prompt at the right moment.** New `ResultReminderPrompt` (`client/src/components/`) renders in `DailyGame`'s research step, i.e. immediately after the gut pick when the player has something riding on the outcome — not on `/profile`, which a new player may never open. `users.pushOptIn` defaults to `true` so every new player LOOKS reachable while having no `push_subscriptions` row at all; this is the only thing that creates one. Dismissal persists in localStorage (one "no" is remembered); hidden entirely for already-subscribed, blocked, or unsupported browsers; iOS pre-install shows the Add-to-Home-Screen instruction instead of a dead button. **(3) Threshold 20 → 10.** At one game per trading day, 20 games is four calendar weeks — surviving that long puts a player in roughly the top 5–10% of a typical cohort, so the threshold meant most signups would never reach the leaderboard. Ten games is two weeks and still a defensible sample. The constant moved to `shared/const.ts` as `LEADERBOARD_QUALIFICATION_GAMES`, imported by BOTH `server/scoring.ts` and the client — the client previously hardcoded the literal `20` in **five** places (`Leaderboard.tsx` ×4, `MyDashboard.tsx` ×1) which would have silently disagreed with the server. A test asserts server and shared constant match. Verified in-browser: "Qualification requires 10 completed games", "< 10 games". **Deliberately NOT built:** projected leaderboard placement — at a threshold of 10 the player qualifies at game 10, so there is nothing left to predict; countdown from game 1 then real rank on qualifying. **Outstanding:** `qualificationStatus` is STORED on `leaderboard_stats` and only recalculated when a player next plays, so dormant players who now qualify at 10 will not appear on the leaderboard until they play again — needs a one-off recompute across existing rows. |
| Magic links always "expired" + validation-answer bias + qualification rationale | **Fixed (2026-09-16)** — three unrelated issues Paul reported together. **(1) Magic links never worked**, including links opened seconds after arrival. Cause: the link carried Clerk's sign-in token *id*, and `/api/magic` pre-checked it with `GET /v1/sign_in_tokens/{id}` — **an endpoint Clerk does not provide** (their Backend API documents only CREATE and REVOKE for sign-in tokens). That request failed every time, so the handler always took its invalid-token branch and redirected to the expired page; age was irrelevant, which is why "just received" links failed too. Rewritten around new `server/_core/magicLink.ts`: Clerk returns the ready-to-use sign-in `url` **at creation** (the old code kept `id` and discarded `url`), so we carry that and let Clerk be the authority — it is single-use by design (status pending→accepted) and enforces its own expiry. TTL standardised at **86400s everywhere** (was 24h in `routers.ts` but **2h** in `scheduledCuration.ts`, so an evening result email could expire before morning). The friendly expired-page fallback is kept by stamping our own `exp` into the link, answered without any Clerk call; that stamp is a courtesy, not a security control — a tampered `exp` only skips our page and hands the user to Clerk. **Open-redirect guard added** (`isAllowedMagicTarget`): the target arrives via query param, so it is host-allowlisted (munymo.com / clerk.com / accounts.dev, https only, rejecting lookalikes like `munymo.com.evil.net`). Pre-rewrite links carrying `token=` degrade to the fallback. 12 tests in new `server/magicLink.test.ts`. **(2) Validation answers were predictable** — correct option almost always first, True/Yes almost always correct. Root cause is structural, not prompt carelessness: a model writing a question thinks of the answer then invents distractors, so it lands first. Fixed server-side by `shuffleOptionsForGame()` (`scoring.ts`), applied in `games.getValidationQuestion` — **safe because scoring compares answer TEXT, never index** (`calculateScore`), and **seeded by gameId so the order is stable**, since the question is timed and a reshuffle on reload would move options under the player's finger. true_false/yes_no have no position to shuffle, so both the agent system prompt and `references/daily-curation-agent-prompt.md` gained answer-distribution guidance (aim ~half FALSE/"No", false by one checkable detail, no tell-tale hedges/absolutes). 6 tests. **(3) Qualification rationale** — the leaderboard stated the threshold with no reasoning, reading as an arbitrary gamified gate. Now explains it as the sample-size rule it is ("an average over one or two games is mostly luck…"), using the shared constant so the number can't drift. Verified in-browser. |
| Leaderboard golf-style ranking (1-2-2-4) | **Complete (2026-09-16)** — the board numbered rows (`rank = i + 1`), so players on the SAME average got different positions purely from the order MySQL happened to return — and neither query had a secondary sort, so that order could change between page loads. Now standard competition ranking: equal averages share a position and the next distinct score resumes at however many are above it plus one (two tied for 2nd are both 2nd; next is 4th). Logic lives in new `shared/leaderboard.ts` (`assignCompetitionRanks`, `sortForLeaderboard`, `formatAverageScore`) imported by BOTH server and client so they cannot diverge. **Games played orders ties but never outranks** — Paul's rule: a longer record behind the same average is listed first as recognition of sustained play, but volume cannot buy a better position; `userId` is a final tiebreak so rows matching on both score and games played stop swapping between loads. Both `getLeaderboard()` and `getProvisionalLeaderboard()` gained `desc(averageDailyScore), desc(gamesPlayed), asc(userId)`. **Scores now render 2dp, not 1dp** (Paul's decision): ties are decided on the STORED 2dp value, so 88.75 and 88.84 rank 2nd and 3rd — at 1dp both displayed "88.8" and the ranking looked broken. Medals follow RANK not row, so two tied for 1st get two golds, no silver, and the next player takes bronze at 3rd. Applies to the provisional table too. The page now explains both the qualification threshold (a sample-size rule, not a gamified gate) and the tie behaviour — verified rendering. 10 tests. |
| Practice mode — archived games (server) | **Server complete (2026-09-16), migration 0016 applied.** New `practice_picks` table — deliberately a SEPARATE TABLE, not an `isPractice` flag on `player_picks`: that table feeds `getPlayerScoreHistory` → `upsertLeaderboardStat` → the ranked leaderboard, and every one of those queries would have needed a filter. One forgotten WHERE clause and practice silently pollutes the competitive board, which is the one thing this feature must never do; separation makes it impossible by construction rather than by vigilance. Scores are stored ON the practice row, never in `daily_scores`, so nothing reading that table can mistake practice for live play. Practice never touches the leaderboard, streaks, or qualification. **Blind play enforced SERVER-side** (`practice.getGame`), not in the client — hiding fields in the UI would be no protection since the payload would still carry the answer: `winner`, both `%` moves, the **gameDate** and the dated source article are withheld until that player completes the game. The date is withheld specifically because it makes the outcome searchable. **Known, accepted limitation:** the research prose itself names dated news events (verified: "a September 9, 2026 market wrap…"), so a determined player can still date a matchup and look up the result. Unavoidable without gutting the research, which IS the product, and tolerable only because practice cannot reach the leaderboard — the only person a cheat misleads is themselves. This must be stated in the UI. Guards: one play per game per player (DB unique index), `result_published` games only, gut → final → validate order enforced, completed games cannot be replayed for a better score. `computeProjectedRank()` (`scoring.ts`) reports where a practice average WOULD sit on the live board using competition ranking — a hypothetical, never stored, and the UI must carry the caveat that practice averages run high because the outcome already happened and the research can be re-read without time pressure. 6 tests. **Client shipped same day:** `/practice` (hub: available games, practice record, projected rank) and `/practice/:id` (the full loop — gut → research → final → timed question → reveal), registered in `App.tsx`, linked from the nav menu for signed-in players. Both routes are `noindex` and excluded from the sitemap (auth-gated, no unique public content) — verified. The hub carries the honest caveat in plain sight: practice doesn't affect leaderboard/streak/qualification, AND that the research still names news from that week so a determined player can find the answer and would only be fooling themselves. The list shows tickers, company names and sector but **never the game date** — the server withholds it. Play resumes where the player left off rather than restarting. Both pages gate on `likelyAuthenticated`, NOT `loading`: gating on `loading` left the page on a spinner forever whenever Clerk failed to resolve, with no escape (reproduced locally, since the local Clerk key is production-only). **Recompute run 2026-09-16 — no-op, by inspection not assumption.** `scripts/recompute-qualification.ts` (dry run by default, `--apply` to write; only ever touches `qualificationStatus`, never scores or games played, and reads the threshold from the shared constant so it can't drift). All 12 `leaderboard_stats` rows already agreed with `isQualified()`: 6 players on 39–43 games (5 bots + Paul) were already `qualified` under the old threshold of 20, and the other 6 sit on 1–5 games so are `pending` either way. **Nobody occupies the 10–19 band**, which is the only band the 20→10 change could have affected — so the stale-status hazard was real in principle but had no victims. Verified row-by-row rather than trusting the "0 rows to change" result, since a broken script looks identical to a clean one. Self-corrects from here: `upsertLeaderboardStat` recalculates on every result publish using the current threshold, so the gap only ever existed for players dormant ACROSS the change. Script kept for any future threshold change. |
| Practice mode: metrics + full analysis missing | **Fixed (2026-09-16)** — Paul played two practice games and reported that only the basic research was shown, with no metrics or advanced analysis to qualify a decision. Correct: `practice.getGame` was already SENDING `researchMetrics` and the full narrative, and `PracticeGame.tsx` rendered neither — it showed `pairingRationale` plus `researchSummary` only, falling back to the full content just when no summary existed. Practice is meant to rehearse the real loop, so a thinner decision basis defeats the point. Now renders the **Key Metrics** table grouped exactly as the live game and archive page group it (The Long Game → Game-Day Setup via `metricGroupInfo`, group headers suppressed for legacy single-group games, `MetricExplanationSheet` per row), plus the same **summary-by-default with a "Show full analysis" toggle** the live game uses. Verified against real data: archived games carry **16 metrics each** and a ~3.5k-char snapshot alongside a ~1.5k-char summary, so both views have real substance. **Caught a bug while wiring it:** `researchMetrics` is stored as an ARRAY of `{label, value}` (see `ResearchMetric`), not a keyed object — the first implementation used `Object.entries()`, which would have rendered array indices ("0", "1", "2") as metric labels. Now uses the same conversion `games.getResearch` does, with a shape guard for older rows. Snapshot is preferred over the live row so an archived game shows the research as it stood on the day. **Corrected again same day** after Paul tested on mobile: the first attempt copied the ARCHIVE page's flat single-column table, which stacks every metric vertically — labels wrapped over three lines, the value column collapsed to nothing, and `whitespace-nowrap` made long values like "Well below 2026 high" overflow the card. The LIVE game uses a two-column comparison (company A beside company B, rows paired by metric, banded by group), which is what practice must mirror. Extracted into new `client/src/components/ResearchMetricsPanel.tsx`, reproducing DailyGame's layout exactly including the ticker-prefix stripping and the split-in-half fallback for older games whose labels lack a ticker. **DailyGame deliberately keeps its own copy:** handover §27 records that this layout "was rebuilt multiple times and is correct and stable", and `/game` is auth-gated behind a production-only Clerk key so it cannot be verified locally after a refactor — the risk of silently breaking the live game outweighed the duplication. Worth extracting there when it can actually be checked. |
| Archived price charts for practice (migration 0017) | **Built 2026-09-16, pending migration.** Practice showed research and metrics but no candlestick chart, because the live chart fetches CURRENT prices — for a past game that shows today's market and, worse, reveals the outcome. Paul suggested archiving chart screenshots; **archiving the DATA is strictly better** — a few KB of JSON instead of images, no headless-browser pipeline, and it renders the real interactive chart through the existing component rather than a flat picture. New nullable `game_research.chartSnapshot` JSON column (migration 0017, one additive `ALTER TABLE ... ADD`), shaped `{capturedAt, asOf, series: {[ticker]: Candle[]}}`, following the established `researchSnapshot`/`metricsSnapshot` pattern. **THE safety property:** candles are DAILY and truncated to end the trading day STRICTLY BEFORE the game date, by pure tested `truncateCandlesBeforeGameDate()` in `db.ts` — a candle dated on the game day IS the result, since its open-versus-close is precisely what the player is asked to predict. Enforced in a tested function rather than a UI rule someone could later loosen; 9 tests cover it including after-the-game-day candles, ordering, the length cap and a malformed date. **Intraday ranges are deliberately unavailable for archived charts** (`ARCHIVED_RANGES` = 1mo/3mo/6mo/1y): the stored series is daily, and a 5-minute or hourly view of the game day would hand over the answer. One stored ~1y daily series backs every offered range by client-side slicing, so no extra fetches. `CandlestickChart` gained an optional `archivedCandles` prop that **skips the live query entirely** when supplied (`enabled: !isArchived`) — there is deliberately NO live fallback, since falling back would show today's prices; games without a snapshot simply hide the chart buttons. Capture runs in `closeAndScoreGame` right after `snapshotResearch`, wrapped in try/catch and **explicitly non-fatal**: an external market-data API must never block scoring, which is what players are actually waiting on. Null OHLC values (halts, gaps) are filtered — an incomplete candle can't be drawn. `scripts/backfill-chart-snapshots.ts` fills historical games (dry run by default, `--apply`, `--limit`, `--force`; 2s between games because the free data tier rate-limits hard; skips games that already have one so failures are safe to retry). Practice shows "Prices up to {asOf} — the day before this matchup, exactly what a live player could see." |
| Practice flow now matches the live game + homepage practice section | **Complete (2026-09-17)** — Paul: practice diverged from the live game in ways that "confuse or annoy the player". Live flow is: gut selection ALONE (instinct only, no information) → research → an explanation of what's next plus an explicit "I've Read the Research" declaration → a DEDICATED final-pick screen → submitting opens a confirmation modal stating the validation rules (one attempt, timed, 20% of score, don't navigate away) → only then the TIMED question. Practice had put the final selection directly beneath the research with no declaration step, and opened the question with no preamble and **no timer**. **`ValidationModal` extracted verbatim from `DailyGame.tsx` (lines 42–287) into `client/src/components/ValidationModal.tsx`, now imported by BOTH pages.** This deliberately differs from the `ResearchMetricsPanel` decision to duplicate: the modal carries scoring consequences (single attempt, timed, worth 20%), so two copies would guarantee exactly the behavioural drift Paul just reported. The move is verbatim — only the `export` keywords and an `ArrowRight` import added — and `XCircle` was dropped from DailyGame's imports as it became unused. **DailyGame was touched, so the live game needs a play-through to confirm.** Practice now also owns none of the answer/option state (the modal does), and `submitFinal` opens the confirm phase rather than jumping to a question screen. **Homepage (new SECTION 6b, between the beta-recruitment section and the final CTA — §20's section list updated):** practice was only reachable from the nav menu. The section leads on the lockout — "The daily game locks when the US market opens — same as backing a horse, once they're out of the gates the odds are settled" (Paul's analogy) — then offers the archive as the thing you CAN play right now, with three cards (no waiting / the full brief / practice only, doesn't touch leaderboard or streak). CTA routes signed-in players to `/practice` and signed-out to the sign-up modal. Gated on `likelyAuthenticated`, consistent with the rest of the page. **Copy rewritten 2026-09-17** after Paul noted a first-time visitor needs more depth: the original said the game "locks when the US market opens", which assumes the reader already knows what that means FOR THEM. Now two short paragraphs — state the situation plainly ("New here, and the trading day has already started? Today's game is locked — once the US market opens, picks close for everyone"), keep the horse-race analogy, then reassure and offer the archive. Paul's draft was longer; compressed at his invitation while keeping every beat: who it's addressed to, that it's locked for the day, the analogy, the reassurance, and where to go. Verified rendering. **Note (2026-10-07): practice stayed on the legacy 80/20 scoring and timed question during the Scoring v2 trial. 2026-10-12: practice now runs Scoring v2 for every archived game that has `highlightedMetrics` (reason step, confidence, untimed reading check, instant four-line result with the day-kind pill); games without highlights keep the legacy flow until the admin "Backfill highlights for the archive" button has filled them. Spec: `references/practice-v2-build-spec-2026-10-12.md`.** |
| Perfect-score confetti | **Complete (2026-09-17)** — Paul asked whether a confetti burst on a 100-point game would "scratch that little retention itch" or read as naff. Shipped, on the view that it is fine PROVIDED it stays rare: a perfect game needs a correct prediction AND a correct validation answer inside the 15-second window, so it is genuinely uncommon and reads as earned rather than as participation. Confetti on every result would be naff; this fires only on exactly 100. New `client/src/components/PerfectScoreConfetti.tsx`, wired into BOTH `GameResult.tsx` (live, `myScore.totalScore === 100`) and `PracticeGame.tsx` (`result.dailyScore === 100`) — practice rehearses the real thing, so it earns the same moment. **No dependency:** ~60 lines of canvas rather than a confetti library, since 366KB of dead weight was only just stripped from the bundle. **Honours `prefers-reduced-motion`** — checked inside the effect (so it is correct if the OS setting changes between visits) and returns before any canvas work; verified empirically by forcing the media query and re-mounting, painted pixels 0 vs 19,701 normally. The canvas is `aria-hidden`, `pointer-events-none`, and sits at z-40 — above the page, below `ValidationModal` at z-50. **Retuned 2026-09-17** after Paul reported it covered only the bottom third and vanished quickly — "anticlimactic". Two real bugs, not just tuning. **(1) The physics were per-FRAME, not per-second**, so on a 120Hz ProMotion iPhone every piece got twice the gravity per second: half the height and half the duration. It would have looked correct on a 60Hz screen, which is why it passed local review. Now delta-time based (px/s), with `dt` clamped at 50ms so a backgrounded tab can't resume with one giant step. **(2) The launch angle sign was inverted** in that rewrite, so both launchers fired OUTWARD off the sides — a thin strip of confetti down each edge, which is what the verification screenshots showed. Launch speed is now derived from viewport height (`v = √(2·g·rise)`, rise 0.8–1.25× the screen) so it fills a phone and a desktop alike rather than being tuned to one size, and downward speed is capped at a terminal velocity so pieces flutter down instead of plummeting — that cap is what makes the burst last rather than clearing in two seconds. 150 pieces, 5s, horizontal sway, fade over the final quarter. **Measured, not eyeballed:** sampling the canvas showed the burst reaches 0% from the top (the very top of the screen) at ~2.3s, peaks at ~1,262 painted sample points, and is gone at 4.85s. **Note (2026-10-07): under Scoring v2 a 100-point game needs the right call, a consistent reason, Confident, and the reading check right — still exactly 100, still rare; the 15-second condition no longer applies to live games (no timer), it still does in practice.** |
| Locked-game → practice redirect (replaces the homepage practice section) | **Changed (2026-09-17)** — the homepage practice section shipped earlier the same day sat at the bottom of a long scroll, so it only reached visitors who had already scrolled past everything else — the opposite of the newcomer it was written for. Paul: better to hang it off the "Play Today's Game" / "Make Your Pick" CTAs so a locked game opens practice instead. **Implemented one level deeper than asked, at `/game` rather than in each CTA**, which achieves the same capture at the same moment but also covers the bottom-nav tab, direct links and emails, and — importantly — avoids hijacking a player who already picked and is returning to see their own game. `DailyGame` redirects to `/practice?missed=1` when the player is authenticated, `myPick` has resolved, the game is `locked`/`result_published`, AND they have **no gut selection**. A player with a pick is never redirected; signed-out visitors are left alone since `/practice` would only bounce them to the same sign-in prompt. Uses `replace: true` so Back doesn't trap them in a redirect loop. The explanation moved from the homepage onto the practice page as a banner shown only for `?missed=1` — someone who picked Practice from the menu already knows why they're there. SECTION 6b removed from `Home.tsx` (§20 outline updated) along with the icons only it used. Verified both branches: banner present with `?missed=1`, absent without. |
| "While you wait" — alternatives when there's no live game | **Complete (2026-09-17)** — Paul, on the locked-game redirect: what's wrong with offering a returning player who HAS already played the same alternatives, plus the research archive and lessons? Right — they were a dead end too. A player who had submitted saw "Your final selection is locked in. Results will be published after the game closes" and nothing else, for the **seven hours between the 9:30 ET lockout and results after the close**. New `client/src/components/MoreToPlay.tsx`: three cards — practise a past matchup, read the archive, take a lesson — shown on `/game` whenever `step === "submitted" || isLocked` (a locked player with no pick never reaches it, having been redirected to practice already), and again at the foot of `/game/:id/result`, which is the other dead end: result read, tomorrow's game hours away. Deliberately NOT an attempt to extend a session indefinitely — the once-a-day scarcity is doing real work and shouldn't be diluted; the point is only that a player who has finished and wants more shouldn't have to hunt through a menu to discover the archive and learning hub exist. Complements rather than replaces the existing lesson-of-the-day card, which is matchup-specific. |

---

## 5. Repository and Deployment

**Active working directory:** `/home/ubuntu/munymo-mvp-fresh`

**GitHub remote:** `pauljkwa/munymo-mvp-v1`

The GitHub connector must be enabled in the Manus config before pushing:

```bash
manus-config config load --search github
# If enabled: false, edit /home/ubuntu/.manus/config/config.json and set "enabled": true
manus-config config save
```

To push after a checkpoint:

```bash
cd /home/ubuntu/munymo-mvp-fresh
git push --force-with-lease github main
```

The remote is named `github`. The Manus internal remote is `origin`. Never push to `origin` for GitHub — it goes to Manus's internal S3 store.

**Latest commit:** `b1508f84` on branch `main`.

**Custom domains (2026-10-17):** the Railway web service has two custom domains on the same service, `munymo.com` (the game) and `dash.munymo.com` (the owner dashboard, `server/_core/dashHost.ts`). `dash` is one CNAME record in Cloudflare pointing at the target Railway shows; nothing else in Cloudflare changes and the www redirect rule is untouched. The dashboard needs the Railway variable `OWNER_USER_ID` (section 24). No separate deploy: the host is recognised by the one server.

**Deployment:** The live site at `munymo.com` is served by Manus Autoscale. Deployment is automatic on push to the Manus internal remote (not GitHub). GitHub is the backup/handover copy, not the deployment trigger.

---

## 6. Full Database Schema

Schema lives in `drizzle/schema.ts`. Migrations are in `drizzle/`. Thirteen migrations have been applied (0000–0012). Run `pnpm db:push` to apply schema changes.

### `users`
Players and admins.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | Auto-increment |
| `clerkId` | varchar(64) unique | Clerk user ID — primary identity |
| `openId` | varchar(64) unique | Legacy Manus OAuth ID — kept for backward compat |
| `name` | text | Name from OAuth provider |
| `displayName` | varchar(64) | Custom display name set by player |
| `email` | varchar(320) | |
| `loginMethod` | varchar(64) | |
| `role` | enum('user','admin') | Default: 'user'. Promote via direct DB update |
| `tier` | enum('free','premium') | Default: 'free' |
| `awayStatus` | boolean | When true, streak is protected |
| `awayStatusUntil` | timestamp | Optional expiry for away status |
| `deactivated` | boolean | Soft delete — blocks sign-in |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | Auto-updated |
| `lastSignedIn` | timestamp | |

### `daily_games`

Scoring v2 (2026-10-07) added `highlightedMetrics` (json, four panel labels; null = legacy game) and `dayKind` (enum coin_toss/clear/decisive, set at settlement).
Mo's Four Metrics explainer (2026-11-02, pending migration) added `highlightedMetricNotes` and `highlightedMetricDebrief` (json, label → one sentence, both nullable; withheld by the game queries until `result_published`).
One row per game day. Status lifecycle: `draft → active → locked → result_published | cancelled`.
Unique index on `gameDate` (migration 0011, 2026-07-06).

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `gameDate` | varchar(10) | YYYY-MM-DD format |
| `exchange` | varchar(16) | Default: 'NASDAQ' |
| `companyAName` | varchar(128) | |
| `companyATicker` | varchar(16) | |
| `companyBName` | varchar(128) | |
| `companyBTicker` | varchar(16) | |
| `sector` | varchar(128) | |
| `pairingRationale` | text | Why these two companies are matched |
| `status` | enum | draft / active / locked / result_published / cancelled |
| `winner` | enum('A','B') | Null until result_published |
| `companyAPerf` | decimal(7,3) | % movement e.g. +2.450 |
| `companyBPerf` | decimal(7,3) | % movement e.g. -1.230 |
| `resultSummary` | text | Short paragraph on what happened |
| `hindsightSpotlight` | text | Educational debrief with hindsight analysis |
| `resultCommentary` | text | Legacy field — kept for compatibility |
| `lockoutAt` | timestamp | Server-enforced deadline |
| `publishedAt` | timestamp | When result was published |
| `cancelledAt` | timestamp | |
| `createdBy` | int | Admin user ID |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

### `game_research`
Research content attached to each game. One row per game.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `gameId` | int unique | FK to daily_games |
| `content` | text | Markdown narrative research |
| `researchMetrics` | json | Array of `{ label: string, value: string }` — see Section 14 |
| `researchSnapshot` | text | Immutable copy taken at result_published |
| `metricsSnapshot` | json | Immutable metrics copy taken at result_published |
| `snapshotTakenAt` | timestamp | |
| `updatedAt` | timestamp | |

### `validation_questions`
One question per game.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `gameId` | int unique | FK to daily_games |
| `questionType` | enum | multiple_choice / yes_no / true_false |
| `questionText` | text | |
| `options` | json | Array of strings for multiple_choice; null for yes_no/true_false |
| `correctAnswer` | varchar(256) | Hidden from players until result_published |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

### `player_picks`
One row per user per game. Unique index on (userId, gameId).

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `userId` | int | FK to users |
| `gameId` | int | FK to daily_games |
| `gutSelection` | enum('A','B') | Null until submitted |
| `gutSubmittedAt` | timestamp | |
| `finalSelection` | enum('A','B') | Null until submitted |
| `finalSubmittedAt` | timestamp | |
| `validationAnswer` | varchar(256) | |
| `validationAnswerTimeMs` | int | Ms from question display to answer — kept for analytics only since Scoring v2; legacy games used it for time-decay |
| `reasonMetric` | varchar(64) | Scoring v2: one of the game's `highlightedMetrics` (or "Price trend"). Null on legacy picks and auto-submits |
| `reasonSide` | enum('A','B') | Scoring v2: company the player says the metric favors |
| `confidence` | enum('tossup','leaning','confident') | Scoring v2 confidence on the final pick; Coin Flip always declares tossup |
| `validationSubmittedAt` | timestamp | |
| `isLocked` | boolean | Set to true at lockout |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

### `daily_scores`
Server-side only. Never accepted from client. Unique index on (userId, gameId)
(migration 0011, 2026-07-06) — `insertDailyScore`'s `onDuplicateKeyUpdate` now
actually fires on a repeat write instead of silently no-oping.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `userId` | int | |
| `gameId` | int | |
| `predictionScore` | int | v2: 0 or 40 (the call). Legacy: 0 or 80 |
| `validationScore` | int | v2: 0 or 15 (reading check, untimed). Legacy: 0–20 time-decayed |
| `reasonScore` | int | v2: 0 or 25. 0 on legacy rows (added 2026-10-07) |
| `confidenceScore` | int | v2: 0–20 from the confidence table. 0 on legacy rows (added 2026-10-07) |
| `totalScore` | int | 0–100 |
| `calculatedAt` | timestamp | |

### `leaderboard_stats`
Materialised per-player. Recalculated on each result publish.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `userId` | int unique | |
| `gamesPlayed` | int | |
| `totalScore` | bigint | Running total |
| `averageDailyScore` | decimal(6,2) | totalScore / gamesPlayed |
| `qualificationStatus` | enum | pending / qualified (qualified when gamesPlayed >= 20) |
| `lastUpdatedAt` | timestamp | |

### `streak_records`
Per-player streak tracking. Currently only tracks playing streak (current + longest). Three-streak-type tracking is an outstanding build item.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `userId` | int unique | |
| `currentStreak` | int | Consecutive days participated |
| `longestStreak` | int | All-time best |
| `lastParticipationDate` | varchar(10) | YYYY-MM-DD |
| `awayStatus` | enum | active / away / missing |
| `awayStatusSetAt` | timestamp | |
| `awayStatusSetBy` | int | Admin user ID |
| `updatedAt` | timestamp | |

### `game_community_stats`
Computed after result_published. Hidden from players while game is open.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `gameId` | int unique | |
| `totalParticipants` | int | Raw count — must be shown to players per Decision 7 |
| `gutPctA` | decimal(5,2) | % who picked Company A as gut |
| `gutPctB` | decimal(5,2) | |
| `finalPctA` | decimal(5,2) | % who picked Company A as final |
| `finalPctB` | decimal(5,2) | |
| `validationCorrectPct` | decimal(5,2) | |
| `computedAt` | timestamp | |

### `metric_explanations`
LLM-generated plain-English explanations for research metric labels. Cached indefinitely.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `metricKey` | varchar(256) unique | Normalised (lowercase, trimmed) |
| `metricLabel` | varchar(256) | Original label as submitted |
| `explanation` | text | Plain English explanation |
| `aiGenerated` | boolean | True if LLM-generated; false if manually overridden |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

### `push_subscriptions`
Web Push subscriptions. One row per user per device/browser.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `userId` | int | |
| `endpoint` | text | Push service URL (unique per device) |
| `endpointHash` | varchar(64) | SHA-256 of endpoint — used for unique index |
| `p256dh` | text | Encryption key from browser PushSubscription |
| `auth` | text | Auth key from browser PushSubscription |
| `userAgent` | varchar(512) | Hint for display purposes |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

Unique index on (userId, endpointHash). Expired subscriptions (410 response from push service) are automatically cleaned up.

### `referral_codes`
One row per physical merch item (mug, t-shirt, etc.) OR per member (personal code, `memberUserId` set). QR code points to `munymo.com/r/[code]`.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `code` | varchar(16) unique | 8-char alphanumeric |
| `merchType` | enum | mug / tshirt / other |
| `batchId` | varchar(64) | Production/fulfilment run ID |
| `memberUserId` | int unique, nullable | Set only on a member's personal code (one per member, never changes). NULL for merch codes. Added 2026-11-11 (migration 0023) |
| `ownerId` | int | FK to users — null until enrolled |
| `status` | enum | unassigned / active / suspended |
| `enrolledAt` | timestamp | When owner claimed this code |
| `totalScans` | int | Denormalised running total |
| `totalSignups` | int | Denormalised running total |
| `notes` | text | Admin notes |
| `createdAt` | timestamp | |
| `updatedAt` | timestamp | |

### `referral_events`
One row per scan or signup event.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `referralCodeId` | int | FK to referral_codes |
| `eventType` | enum | scan / signup |
| `referredUserId` | int | FK to users — null for scan events |
| `ownerIdAtEvent` | int | Denormalised owner at time of event |
| `deviceFingerprint` | varchar(64) | SHA-256 of IP+UA — never stored raw |
| `referralCookie` | varchar(64) | Attribution cookie value |
| `attributed` | boolean | Whether within 30-day attribution window |
| `createdAt` | timestamp | |

### `guest_funnel_events`
Anonymous step counts for signed-out visitors (migration 0024, 2026-12-08). At most one row per (visitor, step, game).

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `visitorId` | varchar(36) | Random id made in the visitor's browser; not tied to an account, IP or fingerprint |
| `step` | varchar(32) | One of `GUEST_FUNNEL_STEPS` (`shared/guestFunnel.ts`) |
| `gameId` | int | Null for steps not tied to a game |
| `refCode` | varchar(16) | Invite or channel code from the `munymo_ref` cookie, when present |
| `createdAt` | timestamp | |

### `admin_audit_log`
Sensitive admin actions.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `adminId` | int | |
| `action` | varchar(64) | e.g. 'publishResult', 'cancelGame' |
| `targetType` | varchar(64) | e.g. 'game', 'player' |
| `targetId` | int | |
| `detail` | text | JSON or human-readable description |
| `createdAt` | timestamp | |

### `ai_usage_log`
Running-costs ledger (migration 0021). One row per Anthropic API call (`rowKind = 'turn'`) plus one summary row per run (`rowKind = 'run'`). Sum TURN rows only: a run row's cost is the sum of its turns. No user id on purpose.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `rowKind` | varchar(8) | `turn` or `run` |
| `runId` | varchar(40) | `<runKind>-<epoch ms>-<4 hex>`; groups a run's turns with its summary row |
| `runKind` | varchar(32) | `daily_combined`, `daily_results_only`, `staging`, `backfill_highlights`, `metric_explanation` |
| `trigger` | varchar(32) | `cron-1445`, `cron-1530-watchdog`, `cron-1615`, `watchdog-1715ET`/`1815ET`/`1915ET`, `boot-sweep`, `admin-button`, `api-endpoint`, `admin-backfill`, `player-request` |
| `gameDate` | varchar(10) null | US-Eastern trading date the run was told; the "cost per game day" key. Null for one-off calls |
| `model` | varchar(40) null | Model that actually served the call, after any failover. Null on run rows |
| `turnIndex` | int null | 1-based position within the run |
| `inputTokens`, `cacheReadTokens`, `cacheWrite5mTokens`, `cacheWrite1hTokens`, `outputTokens`, `webSearchRequests` | int null | From the API `usage` object; a missing cache TTL breakdown is booked as 1h writes |
| `stopReason` | varchar(24) null | |
| `retries` | int null | Transient-error retries before this successful turn |
| `failedOver` | boolean | True when the turn ran on `MODEL_FALLBACK` |
| `estimatedCostUsd` | decimal(10,6) null | Priced at write time; null = model not in the rate table ("unpriced") |
| `pricingVersion` | varchar(10) null | `effectiveDate` of `shared/aiPricing.ts` used, so rows can be re-priced |
| `outcome` | varchar(16) null | Run rows: `success`, `failed`, `skipped` |
| `errorMessage` | text null | Run rows: the final error when failed |
| `submitAttempts` | int null | Run rows: payload submissions it took (freshness retries) |
| `durationMs` | int null | Turn: the API call. Run: the whole run |
| `createdAt` | timestamp | Indexes on `createdAt`, `runId`, `gameDate` |

### `vendor_costs`
Monthly ledger entered by hand from each invoice (migration 0021). Unique on `(month, vendor)`: saving the same vendor and month again replaces the figure.

| Column | Type | Notes |
|--------|------|-------|
| `id` | int PK | |
| `month` | varchar(7) | `YYYY-MM`, the billing month on the invoice |
| `vendor` | varchar(40) | Railway, TiDB Cloud, Clerk, Resend, Cloudflare, Domain, Anthropic API, Claude Max plan, or free text |
| `category` | varchar(8) | `run` (cost to operate Munymo) or `build` (cost to build it, e.g. the Claude Max plan) |
| `amount` | decimal(10,2) | As printed on the invoice |
| `currency` | varchar(3) | Default `USD`; totals are per currency, no conversion |
| `note` | varchar(200) null | |
| `enteredBy` | int | `users.id` of the admin |
| `createdAt`, `updatedAt` | timestamp | |

---

## 7. All Frontend Routes

| Path | Component | Access |
|------|-----------|--------|
| `/` | `Home.tsx` | Public |
| `/game` | `DailyGame.tsx` | Public (picks require auth) |
| `/game/:id/result` | `GameResult.tsx` | Public |
| `/leaderboard` | `Leaderboard.tsx` | Public |
| `/research` | `ResearchHub.tsx` | Public |
| `/research/:id` | `ArchiveGame.tsx` | Public — `:id` is the slug `fcx-vs-scco-2026-07-28`; legacy numeric ids 301 (server) / replaceState (client) |
| `/profile` | `PlayerProfile.tsx` | Public |
| `/dashboard` | `MyDashboard.tsx` | Protected (Clerk) |
| `/evolution` | `EvolutionOfMunymo.tsx` | Public |
| `/demo` | `Demo.tsx` | Public |
| `/email-landing` | `EmailLanding.tsx` | Public |
| `/terms` | `TermsOfUse.tsx` | Public |
| `/privacy` | `PrivacyPolicy.tsx` | Public |
| `/disclaimer` | `Disclaimer.tsx` | Public |
| `/responsible-gaming` | `ResponsibleGaming.tsx` | Public |
| `/r/:code` | Server-side redirect | Public — records scan event, sets attribution cookie, redirects to `/` |
| `/admin` | `AdminDashboard.tsx` | Admin only |
| `/admin/games/new` | `AdminCreateGame.tsx` | Admin only |
| `/admin/games/:id/edit` | `AdminEditGame.tsx` | Admin only |
| `/admin/games/:id/result` | `AdminPublishResult.tsx` | Admin only |
| `/admin/players` | `AdminPlayers.tsx` | Admin only |
| `/admin/audit` | `AdminAuditLog.tsx` | Admin only |
| `/admin/end-of-day` | `AdminEndOfDay.tsx` | Admin only |

**Owner dashboard host (`dash.munymo.com`, not a route of the game):** the same bundle renders `client/src/dash/DashApp.tsx` instead of the game. It has one route, `/` (signed out: Clerk sign-in; signed in but not the owner: the refusal screen with the account id; owner: `Dashboard.tsx`). Every other path redirects to `/`. `/admin/costs` was removed on 2026-10-17; its sections are on the dashboard.

**Known nav bug:** `PublicLayout.tsx` footer hardcodes `/profile` for the "My Dashboard" link. The actual dashboard route is `/dashboard`. Fix when convenient.

**Not yet built:** `/demo/autoplay` (animated walkthrough with ghost cursor) — no file, no route exists yet.

---

## 8. All tRPC Procedures

All procedures are defined in `server/routers.ts`. The `appRouter` composes these sub-routers.

### `auth`
- `auth.me` — public query; returns current user from Clerk session or null
- `auth.logout` — public mutation; no-op (Clerk handles logout client-side)

### `games`
- `games.getToday` — public; returns nearest active or locked game regardless of date
- `games.getById` — public; returns single game by ID
- `games.getResearch` — public; returns live research for active games; returns the immutable snapshot for published games
- `games.getValidationQuestion` — public; hides `correctAnswer` until status is `result_published`
- `games.list` — public; paginated list of all games
- `games.listArchive` — public; paginated list of `result_published` games only
- `games.getCommunityStats` — public; only returns data for `result_published` games

### `picks`
- `picks.getMyPick` — protected; returns current user's pick for a game
- `picks.submitGut` — protected; stores Gut Selection; cannot change after Final submitted
- `picks.submitFinal` — protected; stores Final Selection; requires Gut first; blocked after lockout
- `picks.submitValidation` — protected; stores validation answer + time; returns `isCorrect` immediately. **Per Decision 1, this must remain available after lockout — it must NOT be blocked by the lockout middleware. This is currently an outstanding bug.**

### `scores`
- `scores.getMyScoreForGame` — protected
- `scores.getMyHistory` — protected; all-time score history
- `scores.getMyLeaderboardStat` — protected

### `leaderboard`
- `leaderboard.get` — public; returns qualified players (gamesPlayed >= 20) sorted by averageDailyScore

### `streaks`
- `streaks.getMyStreak` — protected; returns streak record for current user
- `streaks.getStockChart` — public; proxies Yahoo Finance OHLCV data for a given ticker and range (1d / 5d / 1mo / 3mo / 6mo / 1y)

### `admin` (all require `role === "admin"`)
- `admin.createGame` — create a new game (status: draft)
- `admin.activateGame` — set status to active; sends game-available email to all users
- `admin.updateGame` — update game fields
- `admin.cancelGame` — cancel with reason; neutral for all players; logs to audit
- `admin.updateResearch` — set or update active-game research content and metrics
- `admin.setValidationQuestion` — attach validation question to game
- `admin.publishResult` — publish outcome; scores all picks; updates leaderboard; computes community stats; takes research snapshot; sends emails and push notifications
- `admin.endOfDay` — atomic operation: close today's game + create tomorrow's game in one call; sends all emails and push notifications
- `admin.setPlayerAwayStatus` — set a player's away/missing/active status
- `admin.listPlayers` — list all players
- `admin.resetPlayerPick` — delete a player's pick row for the active game (for testing)
- `admin.listAllGames`, `admin.getGameDetail`, `admin.getAuditLog`

### `owner` (owner dashboard; the gate is `OWNER_USER_ID`, never the admin role)
- `owner.whoami` — **protected, not owner-only.** Returns `{ userId, isOwner }` for the caller; lets a signed-in non-owner read their own account id off the dash refusal screen
- `owner.dashboard` — `ownerProcedure` query, no input, **read-only**. One payload for every dashboard section: `today` (game, picks so far, staged draft, curation in flight, last run, next scheduled runs), `money` (`summarizeTurns`, 30 days), `ledger` (`groupVendorCosts`, 12 months), `pipeline` (30-day run counts), `players`, `growth`. Maths in `shared/ownerDashboard.ts`
- `owner.costs.aiSummary` — `ownerProcedure` query, input `{ days?: number }` (default 30). Month-to-date and last-30-day AI spend, unpriced turn count, per-game-day table (`byGameDate`), last 40 runs, `cacheHitRate` (0..1). Moved from `admin.costs.aiSummary`; maths in `shared/aiUsage.ts` `summarizeTurns`
- `owner.costs.vendorList` — `ownerProcedure` query, input `{ months?: number }` (default 12). Vendor ledger rows grouped by month with run/build totals per currency, plus the computed AI spend beside the entered "Anthropic API" figure
- `owner.costs.vendorUpsert` — `ownerProcedure` mutation `{ month, vendor, category, amount, currency, note? }` (zod in `shared/vendorCostSchema.ts`); upserts on `(month, vendor)`, audit action `vendor_cost_upsert`
- `owner.costs.vendorDelete` — `ownerProcedure` mutation `{ id }`; deletes one ledger row, audit action `vendor_cost_delete`

### `dashboard` (all protected)
- `dashboard.getProfile` — returns user profile data
- `dashboard.updateDisplayName` — update custom display name
- `dashboard.setAwayStatus` — toggle away status
- `dashboard.deactivateAccount` — soft delete; sets `deactivated=true`; signs out
- `dashboard.getHistory` — paginated game history
- `dashboard.getStats` — comprehensive stats: accuracy, streak, leaderboard rank, validation accuracy, gut-vs-final agreement rate

### `metrics`
- `metrics.getExplanation` — public. Checks `server/_core/metricExplanations.ts` FIRST: a static, hand-written explanation for each of the ten standard research metrics (Market Cap, P/E Ratio, Revenue Growth, Analyst Consensus, Next Earnings, Beta, Last Session Move, vs 52-Week High, plus legacy EPS (TTM) and 52-Week Range for pre-2026-07-18 games), matched by suffix since labels are always ticker-prefixed (e.g. "NVDA Market Cap"). Instant, no DB, no LLM. Only a genuinely custom/admin-entered label (not one of the six) falls through to the DB cache, then to a live Claude call (`claude-opus-4-8` via `ANTHROPIC_API_KEY`) which caches its result for next time. **History (2026-07-06): originally called `server/_core/llm.ts` (Manus "Forge" proxy via `BUILT_IN_FORGE_API_KEY`), which was never set in Railway — every call 500'd instantly with no server-side log (tRPC has no `onError` handler, so uncaught errors are silent). First fixed by calling Anthropic directly per-request (worked, but ~5s latency per tap since every metric has a unique ticker-prefixed label and none of it was actually company-specific). Replaced same day with the static-lookup approach above, since the content never varied by ticker anyway.** `server/_core/llm.ts` is unused dead code, left in place. If other unexplained silent 500s show up, add an `onError` to `createExpressMiddleware` in `server/_core/index.ts` — there currently is none.

### `push`
- `push.subscribe` — store a push subscription for the current user
- `push.unsubscribe` — remove a push subscription
- `push.status` — check whether the current user has push enabled on this device
- `push.vapidPublicKey` — return the VAPID public key for client-side subscription setup

### `referral`
- `referral.claim` — protected; enrol a merch QR code to the current user's account
- `referral.myPersonalCode` — protected; the member's permanent personal code (created on first call), URL, status and totals. `referral.attributeSignup` rejects self-referral and accounts that predate the scan
- `referral.myStats` — protected; aggregate stats for codes owned by current user
- `referral.generate`, `referral.listAll`, `referral.suspend`, `referral.unsuspend` — admin only

### `practice` (guest additions, 2026-12-08)
- `practice.guestAvailable`, `practice.guestGame`, `practice.guestScore` — public; a signed-out visitor plays a past matchup and is scored at once, nothing stored

### `owner.guestFunnel`
- owner only; distinct signed-out visitors per step over 30 days, overall and per invite or channel link

---

## 9. Scoring System

Scoring is implemented in `server/scoring.ts`, with the weights and the confidence table in `shared/const.ts`. All scoring is **server-side only** — values are never accepted from the client. Replaced the 80/20 model on 2026-10-07 (first v2 game expected 2026-10-08); reasoning in `references/scoring-homework-findings-2026-10-07.md`, build spec in `references/scoring-v2-build-spec-2026-10-07.md`.

**Scoring v2 — 0–100 per game, four parts (`SCORE_WEIGHTS`, must sum to 100, asserted at load):**

| Part | Points | Rule |
|------|--------|------|
| The call | 40 | Final pick matches the open-to-close winner |
| Your reason | 25 | Player names one of Mo's four highlighted metrics and the company it favors. Scored on consistency, never on the market result: full points if the final pick agrees with the named company and, where the metric has an objective direction, they read it the right way round. Today only Revenue Growth has one (faster is stronger); every other metric, including "Price trend", has none. |
| Confidence | 20 | Toss-up, Leaning or Confident, from the published table `CONFIDENCE_TABLE` (fractions of 20, right / wrong): Toss-up 14 / 14, Leaning 18 / 10, Confident 20 / 4. Toss-up never loses. |
| Reading check | 15 | The validation question, right or wrong, **untimed** (`answerTimeMs` is still recorded for analytics only) |

Functions: `calculateScoreV2`, `computeReasonScore`, `computeConfidenceScore`, `computeCheckScore`, `objectiveSideForMetric`, `classifyDay`. A pick with no reason or confidence (legacy pick, or a gut copied at lockout) scores 0 on those two parts, and still earns the call and the check; that is the whole auto-submit penalty.

**Numbers favored chip:** the "Numbers favored {ticker}" chip on Mo's Four Metrics card on the result pages calls the very same `objectiveSideForMetric` that settlement uses (now in `shared/metricValues.ts`, re-exported from `server/scoring.ts`), so the chip and the reason score can never disagree.

**Day kind:** at settlement `classifyDay(perfA, perfB)` stores `daily_games.dayKind` from the absolute gap between the two open-to-close moves: under 0.25 points `coin_toss`, under 1.0 `clear`, else `decisive`. The result page shows it as a pill above the Hindsight Spotlight, and Mo's Spotlight must open by naming it.

**Transition rule:** a game is scored under v2 **only if `daily_games.highlightedMetrics` is non-null**. Games staged before the deploy have none and settle under the legacy 80/20 path (below) unchanged, and the client shows the legacy flow for them. Old `daily_scores` rows keep their numbers (Discussion 8). If Mo's highlights fail validation the game stores null and runs legacy for that day, which is safe.

**Practice mode (from 2026-10-12):** same v2 rules, scored instantly in `practice.submitValidation` because the result is known; `practice_picks` carries `reasonMetric/reasonSide/confidence/reasonScore/confidenceScore` (approved 2026-10-12). An archived game plays v2 iff it has `highlightedMetrics`; Mo fills those for the archive through the admin "Backfill highlights for the archive" button (batches of 10, idempotent; `dayKind` backfilled at the same time). Practice still never touches `daily_scores`, leaderboards or streaks.

**Legacy 80/20 (pre-v2 games, and archived games not yet backfilled):**
- Prediction: 80 for a correct Final Selection, 0 otherwise.
- Validation: 0–20, time-decayed. Correct under 15,000ms → 20; between 15,000ms and 60,000ms linear decay to 12; over 60,000ms → 12; wrong → 0.

```typescript
VALIDATION_FAST_THRESHOLD_MS = 15_000
VALIDATION_SLOW_THRESHOLD_MS = 60_000
VALIDATION_MAX_SCORE = 20
VALIDATION_MIN_SCORE = 12
LEADERBOARD_QUALIFICATION_THRESHOLD = 10
```

**Outstanding:** An `AdminSettings` page was intended to let the admin configure the weights via an `app_settings` DB table. That table, the page, and the `getSetting()` DB helper do not exist. Until they are built, the weights live in `SCORE_WEIGHTS` in `shared/const.ts`; the app never lets anyone edit them. Do not wire scoring to the DB until the table and helpers are built and tested.

---

## 10. Game Lifecycle

```
draft → active → locked → result_published
                        ↘ cancelled
```

1. **draft** — admin created the game; not visible to players
2. **active** — game is live; players can submit; game-available email sent to all users
3. **locked** — lockout deadline has passed; pick mutations blocked by `assertNotLocked()`; **validation answers must remain accepted per Decision 1**
4. **result_published** — outcome published; scores calculated; research snapshot taken (immutable); community stats computed; emails and push sent
5. **cancelled** — neutral for all players; no streak penalty; logged to audit

---

## 11. Admin End-of-Day Flow

The primary daily operation is the **End of Day** page at `/admin/end-of-day`.

**Step by step:**
1. Admin pastes the curation JSON into the Import JSON textarea
2. Clicks **Populate Fields** — parses JSON and fills all form fields
3. A green "Ready to publish" summary card appears showing today's closing game and tomorrow's matchup
4. Admin clicks **Publish & Create Next Game** — calls `admin.endOfDay` tRPC mutation
5. A full-screen loading overlay with animated progress steps appears
6. On success, overlay shows completion state

**What `admin.endOfDay` does atomically:**
- Closes today's game (marks result_published, records winner + performance %)
- Scores all picks server-side
- Updates leaderboard stats
- Computes community stats
- Takes immutable research snapshot
- Sends personalised result emails (participants get score; non-participants get re-engagement email with next-game teaser)
- Sends push notifications: result notification + new game notification
- Creates tomorrow's game (with research, metrics, validation question)

**Magic links in emails:** The procedure generates Clerk sign-in tokens per user, wrapped in `https://munymo.com/api/magic?token=...&to=...` URLs. The `/api/magic` endpoint validates the token server-side before forwarding — expired tokens show a custom fallback page instead of Clerk's error screen.

---

## 12. Curation JSON Payload Format

This is the format posted to `POST /api/scheduled/daily-curation` and pasted into the End of Day form. Defined as `CurationPayload` in `server/_core/scheduledCuration.ts`.

```json
{
  "today": {
    "winnerTicker": "AAPL",
    "companyAPerf": 2.45,
    "companyBPerf": -1.23,
    "resultSummary": "Short paragraph describing what happened in the market today.",
    "hindsightSpotlight": "Educational debrief with analyst consensus and 20/20 hindsight."
  },
  "tomorrow": {
    "gameDate": "2026-06-25",
    "companyAName": "Apple Inc.",
    "companyATicker": "AAPL",
    "companyBName": "Microsoft Corporation",
    "companyBTicker": "MSFT",
    "sector": "Technology",
    "lockoutAt": "2026-06-25T13:00:00.000Z",
    "researchContent": "Markdown narrative research for the game page.",
    "researchMetrics": {
      "AAPL Market Cap": "$3.1T",
      "AAPL P/E Ratio": "32.4x (TTM)",
      "AAPL Revenue Growth": "+5.1% (YoY, FY2025)",
      "AAPL EPS (TTM)": "$6.42",
      "AAPL 52-Week Range": "$164.08 – $260.10",
      "MSFT Market Cap": "$3.3T",
      "MSFT P/E Ratio": "35.2x (TTM)",
      "MSFT Revenue Growth": "+17.6% (YoY, FY2025)",
      "MSFT EPS (TTM)": "$12.85",
      "MSFT 52-Week Range": "$344.79 – $505.48"
    },
    "highlightedMetrics": ["P/E Ratio", "Revenue Growth", "52-Week Range", "Price trend"],
    "validationQuestion": {
      "questionType": "multiple_choice",
      "questionText": "What does P/E ratio measure?",
      "options": ["A) Price per employee", "B) Price relative to earnings", "C) Profit efficiency", "D) Price per exchange"],
      "correctAnswer": "B) Price relative to earnings"
    },
    "pairingRationale": "Why this specific matchup matters today."
  }
}
```

**`tomorrow.highlightedMetrics` (added 2026-10-07, Scoring v2):** exactly four labels, chosen by Mo from the eight panel labels (written WITHOUT the ticker prefix, e.g. "P/E Ratio") plus the special label `"Price trend"` (the chart). They are the four where the two companies differ most meaningfully today; Price trend qualifies only when the 20-session moves differ by more than 10 percentage points or one chart shows an event the other lacks. Never a metric where both values are the same or "No confirmed date". Parsed in `scheduledCuration.ts` (staging and legacy paths) and the End of Day form (`nextHighlightedMetrics`), validated against the labels present plus Price trend, and stored on `daily_games.highlightedMetrics`. On validation failure a warning is logged and null is stored, so the game runs the legacy 80/20 flow for that day.

**Critical — two formats for `researchMetrics`:**
- **In the curation JSON payload** (above): flat object with ticker-prefixed keys (`"AAPL Market Cap": "$3.1T"`)
- **In the database** (`game_research.researchMetrics`): array of objects (`[{ label: "AAPL Market Cap", value: "$3.1T" }]`)

The conversion from flat object to array happens in `server/_core/scheduledCuration.ts`. Do not change one format without updating the other and the conversion step.

**Ticker prefix convention:** Each metric key must be prefixed with the company ticker followed by a space. The game page uses this prefix to split metrics into the two-column layout. If keys are not prefixed, a fallback splits the list in half — the layout will still render but company attribution will be wrong.

---

## 13. Automated Daily Curation (CRON Agent)

The daily curation is a **Manus Agent scheduled task** — not a server-side cron. A separate AI agent runs on a schedule and calls the server's HTTP endpoints. The server listens; it does not schedule itself.

**Cron task details:**
- Task UID: `VKTf81x4Muj5Sx9c3JcCvi`
- Schedule: Monday–Friday, 4:15 AM Perth time (AWST = UTC+8) = 20:15 UTC
- Project UID: `SLgzupJDuKY6wiWMJF6c7P`

**To check cron status:**
```bash
manus-config schedule status
```

**To re-enable if paused:**
```bash
manus-config schedule update --uid VKTf81x4Muj5Sx9c3JcCvi --status active
```

**What the agent does when it fires:**
1. GETs `https://munymo.com/api/scheduled/recent-games` — public; returns last 365 days of games + freshness rule constants
2. Checks freshness rules: no same sector within 7 days, no same company within 30 days, no same pair within 365 days
3. Looks up closing prices on Yahoo Finance for today's active game
4. Selects tomorrow's matchup, researches both companies, writes research content, metrics, validation question, and Hindsight Spotlight
5. POSTs the complete `CurationPayload` JSON to `POST https://munymo.com/api/scheduled/daily-curation`
6. Server closes today's game, scores all picks, sends all emails and push notifications, creates tomorrow's game

If the market was closed (public holiday), the agent sets `marketClosed: true` — the server skips scoring and only creates tomorrow's game.

If the cron fails, the owner receives a push notification: "❌ Daily curation FAILED — Please run End of Day manually before 9:00 PM Perth time."

**Agent prompt location:** `references/daily-curation-agent-prompt.md` — do not modify unless specifically asked.

**Manual fallback if cron misses a run:**
1. Open `references/daily-curation-agent-prompt.md`
2. Start a new Manus chat, paste the prompt, replace `{RECENT_GAMES_JSON}` with the output of `GET https://munymo.com/api/scheduled/recent-games`
3. Agent generates the JSON payload
4. Go to `/admin/end-of-day` → Import JSON → Populate Fields → Publish & Create Next Game

---

## 14. Research Metrics Layout

The two-column side-by-side comparison table is in `client/src/pages/DailyGame.tsx` around lines 640–784. The same layout is in `client/src/pages/ArchiveGame.tsx`.

**Structure:**
- Single rounded card with `border` and `background: var(--color-surface)`
- **Header row:** `grid grid-cols-2` — Company A (green `#009050`) left, Company B (blue `#1d4ed8`) right
- **Metric rows:** `grid grid-cols-2` — alternating shading; label in small uppercase, value in bold; "What does this mean?" link below each value triggers `MetricExplanationSheet`
- **Chart CTAs row:** `grid grid-cols-2` at the bottom — "View Chart" button per company, opens `ChartSheet`

**Do not rewrite this layout.** It was rebuilt multiple times before settling on this approach.

---

## 15. ChartSheet Component

`client/src/components/ChartSheet.tsx` is a custom full-screen bottom sheet for displaying candlestick charts.

**Behaviour:**
- Animates in from the bottom with a slide-up transition
- Locks page scroll by adding the `sheet-open` class to `document.documentElement` — this is handled via CSS (`.sheet-open { overflow: hidden; }` in `index.css`), NOT via inline styles. This was a critical iOS Safari bug fix — do not change it to inline styles.
- Supports swipe-down dismissal (100px threshold)
- Restores scroll position on close

---

## 16. Candlestick Charts

Charts use **TradingView `lightweight-charts`** v4. Component: `client/src/components/CandlestickChart.tsx`.

**Critical constraint:** `lightweight-charts` has its own colour parser that only accepts hex, rgb, rgba, hsl, hsla, and named CSS colours. **Never pass oklch() values or CSS variable references** (e.g. `var(--color-brand)`) as chart colours — the library throws a silent error and renders a blank canvas with no console warning. This caused a multi-session debugging disaster.

**Correct colours:**
- Company A: `#009050` (brand green)
- Company B: `#1d4ed8` (blue)

The chart creates itself with explicit `clientWidth` (not `autoSize`) and uses a `ResizeObserver` for future resizes. On mobile, `ResizeObserver` does not reliably fire when a parent transitions from `display:none` to `display:block` (known Safari/Chrome mobile behaviour). The current implementation uses a 50ms polling loop (up to 1 second / 20 attempts) checking `clientWidth` directly — this is immune to `ResizeObserver` firing issues. Do not replace this with a single `ResizeObserver` approach.

---

## 17. Email System

Email sent via **Resend** (`RESEND_API_KEY` env var). Sender: `Munymo <notifications@munymo.com>`.

| Template | Subject | Trigger |
|----------|---------|---------|
| `buildGameAvailableEmail` | "Today's Munymo matchup is live — {A} vs {B}" | `admin.activateGame` — sent to all registered users |
| `buildResultPublishedEmail` | "Munymo result: {winner} wins — your score is {score}" | `admin.endOfDay` — sent to players who participated |
| `buildMissedGameEmail` | "You missed it — {winner} beat {loser} on {date}" | `admin.endOfDay` — sent to registered users who did NOT participate |
| `buildStreakAtRiskEmail` | "Your {N}-day streak is at risk — play before lockout" | **Not yet wired** — template exists, no automated trigger |

All result/game emails include Clerk magic links for one-tap sign-in.

**Resolved (2026-07-10):** `munymo.com` is **Verified** in Resend — DKIM + SPF + return-path MX all in place, outbound email fully authenticated. The domain sat at "Partially Failed" only because Resend's **Enable Receiving** feature (inbound MX) was on with no MX record; Munymo is send-only, so receiving was turned **off** to clear it. Optional DMARC (`_dmarc` TXT `v=DMARC1; p=none;`) is the one remaining nice-to-have, not required.

---

## 18. Push Notifications

Web Push via `web-push` npm package. VAPID keys in env vars.

**Service worker:** `client/public/sw.js`

**Key components:**
- `usePushNotifications` hook — manages SW registration, permission, subscribe/unsubscribe
- `NotificationSettings` component — handles iOS limitations, denied permissions, unsupported browsers; shown on player profile page

**Automatic push events (sent by `admin.endOfDay`):**
1. Result notification: "Results are in: [WINNER] beats [LOSER]"
2. New game notification: "Today's game is live: [TICKER_A] vs [TICKER_B]"

---

## 19. Authentication

Auth is **Clerk** — not Manus OAuth. Manus OAuth references anywhere are stale.

Both `clerkId` and `openId` (legacy) are stored on `users` for backward compatibility.

**Client:** `VITE_CLERK_PUBLISHABLE_KEY` env var. `ClerkProvider` wraps the app. `useAuth()` hook wraps Clerk's `useUser()`.

**Server:** `CLERK_SECRET_KEY` env var. Clerk Express middleware extracts the user from the session on every request. `server/_core/context.ts` builds the tRPC context.

- `publicProcedure` — no auth required
- `protectedProcedure` — requires valid Clerk session
- `adminProcedure` — additionally checks `ctx.user.role === "admin"`

To promote a user to admin, update the `role` field directly in the database.

Deactivated users (`deactivated: true`) are blocked from signing in at the middleware level.

---

## 20. Landing Page (Home.tsx) — Do Not Revert

The landing page was rebuilt in Phase 12 and is working exactly as intended. Do not revert it. Sections in order:

1. **Beta announcement bar** — dismissible (sessionStorage), shown to all users including admins
2. **Hero section** — asymmetric layout with live game teaser card or interactive mock card if no active game; CTAs to `/game` and `/demo`
3. **How It Works** — four-step process
4. **Scoring explainer (v2 from 2026-10-08: the call 40, your reason 25, confidence 20, reading check 15; no timer)** — with streak, leaderboard, and integrity sub-cards
5. ~~MunyIQ teaser carousel~~ — **removed 2026-10-02** (overclaimed a wishlist feature; do not restore gemstone cards or score bands to public copy)
6. **Road Ahead teaser cards** — More Markets first and double-width because it carries the vote button, then MunyIQ (text only, modest). More Markets (added 2026-10-02; **naming rule (Paul): parallel games are named by COUNTRY, not by exchange, since some countries have several exchanges**; US market first to prove the concept in beta, next exchanges chosen by player country numbers + surveys; never "soon"; says "US stock market" NOT "NASDAQ" because games routinely use NYSE-listed companies), Certificates of Achievement, Head-to-Head Challenges, Native Mobile Apps
7. **Founding Beta recruitment section** — personal invitation tone
8. **Final CTA** — unauthenticated users see sign-up prompt

---

## 21. Demo Page

`/demo` — `client/src/pages/Demo.tsx` — a fully interactive demo of the game flow using hardcoded AAPL vs MSFT data. No auth required, no DB writes. Shows the full experience: Gut Selection → Research (with real candlestick charts) → Validation Question → Result.

**`/demo/autoplay`** — does not exist yet. Intended to be an animated walkthrough with a ghost cursor and tap-to-advance beats. No file, no route.

---

## 22. Referral / QR System

Physical merch items ship with unique QR codes pointing to `munymo.com/r/[code]`. Since 2026-11-11 every member also has one personal code (`memberUserId` set), shown as a QR on `/profile`; it never changes (abuse = suspend, never regenerate) and is suspended automatically when the account is erased. QR images: `GET /api/referral/qr/CODE.svg|png`. Credit is a count only; there is no reward. Signups count only for accounts created after the scan; self-referral is rejected. Known gap: no unique guard on signup events, so two simultaneous `attributeSignup` calls could double-count (needs a schema change; deferred).

1. **Scan:** `GET /r/:code` server-side route — records a `scan` event, sets a 30-day attribution cookie (`munymo_ref`), redirects to landing page
2. **Attribution:** `referral.attributeSignup` protected tRPC mutation (fixed 2026-07-06) — client-side `ReferralAttribution` component (`client/src/components/ReferralAttribution.tsx`, mounted once in `App.tsx`) calls it once after first sign-in when the `munymo_ref` cookie is present, then clears the cookie. Looks for a matching scan within 30 days; creates a `signup` event; increments `totalSignups`. Replaces the old `POST /api/referral/attribute` Express route, which required a Manus cron session nothing could present — signup attribution was dead until this fix.
3. **Owner stats:** `referral.myStats` tRPC procedure
4. **Admin:** `referral.generate`, `referral.listAll`, `referral.suspend`, `referral.unsuspend`

---

## 23. Design System

**Theme:** Light-first. `ThemeProvider defaultTheme="light"` with dark mode toggle in nav. CSS variables in `client/src/index.css`.

**Colours:**
- `#002000` — dark green (wordmark, nav active, headings)
- `#009050` — brand accent green (Company A, CTAs, logo icon mark)
- `#1d4ed8` — blue (Company B, secondary accents)

**Typography:**
- Headings: Syne (Google Fonts)
- Body: Plus Jakarta Sans (Google Fonts)
- Monospace: JetBrains Mono

**Logo:** `MunymoLogo` React component in `client/src/components/MunymoLogo.tsx`. Adapts to dark mode via CSS filter.

**Layout shells:**
- `PublicLayout.tsx` — hamburger header (all screen sizes), overlay nav panel, footer with all internal links
- `AdminLayout.tsx` — sidebar on desktop, hamburger drawer on mobile

---

## 24. Environment Variables

All secrets managed via `webdev_request_secrets`.

| Variable | Purpose | Side |
|----------|---------|------|
| `DATABASE_URL` / `MUNYMO_DATABASE_URL` | MySQL/TiDB connection string | Server |
| `JWT_SECRET` | Session signing (legacy — kept for compatibility) | Server |
| `CLERK_SECRET_KEY` | Clerk server-side auth | Server |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk frontend key | Client |
| `RESEND_API_KEY` | Transactional email via Resend | Server |
| `VAPID_PUBLIC_KEY` | Web Push VAPID public key (server-side send) | Server |
| `VAPID_PRIVATE_KEY` | Web Push VAPID private key | Server |
| `VITE_VAPID_PUBLIC_KEY` | Web Push VAPID public key (client-side subscription setup) | Client |
| `BUILT_IN_FORGE_API_KEY` | Manus built-in LLM and storage APIs | Server |
| `BUILT_IN_FORGE_API_URL` | Manus built-in LLM and storage APIs | Server |
| `VITE_FRONTEND_FORGE_API_KEY` | Manus built-in APIs (frontend) | Client |
| `VITE_FRONTEND_FORGE_API_URL` | Manus built-in APIs (frontend) | Client |
| `VITE_APP_ID` | Manus OAuth app ID (legacy — kept for compatibility) | Client |
| `OWNER_OPEN_ID` | Owner identity for cron failure notifications | Server |
| `OWNER_NAME` | Owner display name for notifications | Server |
| `OWNER_USER_ID` | The site owner's numeric `users.id`; the only account that can open the owner dashboard (`dash.munymo.com`). Unset means nobody can. Paul reads his id off the dash refusal screen, then sets this in Railway | Server |

If a new Manus chat has zero connections, the first priority before any code work must be re-establishing every secret above via `webdev_request_secrets`. Do not attempt to run or build the project until all secrets are in place.

---

## 25. Key File Index

### Client — pages
| File | Purpose |
|------|---------|
| `client/src/pages/Home.tsx` | Landing page — do not revert |
| `client/src/pages/DailyGame.tsx` | Main game page — research metrics layout lines ~640–784 |
| `client/src/pages/GameResult.tsx` | Results page — shows scores, community stats, Hindsight Spotlight |
| `client/src/pages/ArchiveGame.tsx` | Single archived game — same metrics layout as DailyGame |
| `client/src/pages/ResearchHub.tsx` | Archive browser |
| `client/src/pages/Leaderboard.tsx` | Ranked leaderboard |
| `client/src/pages/MyDashboard.tsx` | Player dashboard at `/dashboard` |
| `client/src/pages/PlayerProfile.tsx` | Player profile + push notification settings |
| `client/src/pages/Demo.tsx` | Static demo at `/demo` — no auth, no DB |
| `client/src/pages/EmailLanding.tsx` | Magic link landing page |
| `client/src/pages/EvolutionOfMunymo.tsx` | Brand story page |
| `client/src/pages/admin/AdminDashboard.tsx` | Admin overview |
| `client/src/pages/admin/AdminEndOfDay.tsx` | Daily publish form |
| `client/src/pages/admin/AdminCreateGame.tsx` | New game form |
| `client/src/pages/admin/AdminEditGame.tsx` | Edit game + research |
| `client/src/pages/admin/AdminPublishResult.tsx` | Publish result form |
| `client/src/pages/admin/AdminPlayers.tsx` | Player management + away status |
| `client/src/pages/admin/AdminAuditLog.tsx` | Paginated audit log |
| `client/src/dash/DashApp.tsx` | Owner dashboard app (dash.munymo.com): sign-in, owner gate, refusal screen; rendered by `App.tsx` on the dash host |
| `client/src/dash/Dashboard.tsx` | The one-scroll owner dashboard: Today, Money, Pipeline, Players, Growth, cost per game day |
| `client/src/dash/VendorLedger.tsx` | Vendor ledger and entry form (moved from the old `/admin/costs` page) |
| `client/src/dash/format.ts`, `client/src/dash/ui.tsx` | Dashboard formatting helpers and the section/tile building blocks |
| `client/public/dash/` | Dashboard manifest and icons (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-touch-icon`) |
| `client/src/pages/legal/` | Terms, Privacy, Disclaimer, Responsible Gaming |

### Client — components
| File | Purpose |
|------|---------|
| `client/src/components/ChartSheet.tsx` | Full-screen bottom sheet for charts — iOS scroll-lock safe |
| `client/src/components/CandlestickChart.tsx` | TradingView Lightweight Charts wrapper — hex colours only |
| `client/src/components/MunymoLogo.tsx` | Logo component with dark mode adaptation |
| `client/src/components/NotificationSettings.tsx` | Push notification opt-in UI |

### Server
| File | Purpose |
|------|---------|
| `server/routers.ts` | All tRPC procedures |
| `server/db.ts` | All DB query helpers |
| `server/scoring.ts` | Score calculation — hardcoded constants, server-side only |
| `server/email.ts` | Email templates and send helpers |
| `server/push.ts` | Web Push helpers — sendPushToUsers, sendPushToAll |
| `server/referral.ts` | Referral attribution helpers |
| `server/referralRouter.ts` | Referral tRPC router |
| `server/_core/scheduledCuration.ts` | /api/scheduled/* endpoints + CurationPayload interface |
| `server/_core/context.ts` | tRPC context — Clerk session extraction |
| `server/_core/env.ts` | Environment variable validation |
| `server/_core/llm.ts` | LLM helper for metric explanations |
| `server/_core/dashHost.ts` | Owner dashboard host: `isDashHost`/`isDashRequest`, `buildDashShell` (shell with public metadata and analytics stripped), `registerDashHost` (noindex header, deny-all robots, no sitemap) |
| `server/_core/aiUsage.ts` | Running-costs logging: `newRunId`, `recordAiTurn`, `recordAiRun` (never throw; no-op without a database) |

### Shared
| File | Purpose |
|------|---------|
| `shared/types.ts` | Shared TypeScript types |
| `shared/const.ts` | Shared constants |
| `shared/aiPricing.ts` | Anthropic rate table (`AI_PRICING`, `effectiveDate`) and `estimateCostUsd` — edit the rates here when Anthropic changes them |
| `shared/aiUsage.ts` | Pure aggregation for the costs sections: `summarizeTurns`, `groupVendorCosts`, vendor list |
| `shared/ownerDashboard.ts` | Pure aggregation for the owner dashboard: `nextCronOccurrences` (weekday crons in New York time, DST-safe), `summarizePipeline`, `summarizePlayers` |
| `shared/vendorCostSchema.ts` | zod input schema for `owner.costs.vendorUpsert` |

### Drizzle
| File | Purpose |
|------|---------|
| `drizzle/schema.ts` | Full database schema — single source of truth |
| `drizzle/0000–0007_*.sql` | Applied migrations |

### References
| File | Purpose |
|------|---------|
| `references/daily-curation-agent-prompt.md` | Cron agent prompt — do not modify unless asked |
| `references/periodic-updates.md` | How scheduled jobs work |
| `references/munymo-new-chat-briefing.md` | Prior session handover notes |

### Scripts (one-shot operational tools — do not delete)
| File | Purpose |
|------|---------|
| `scripts/insert-monday-game.mjs` | Manually insert a game for a specific Monday |
| `scripts/close-xom-cvx-game.mjs` | Manually close the XOM vs CVX game |
| `scripts/cleanup-premature-run.mjs` | Clean up a game that ran prematurely |
| `scripts/make-dash-icons.mjs` | Regenerates the owner-dashboard icons into `client/public/dash/` from `references/social/munymo-avatar-1080.png` (uses `@resvg/resvg-js`; run from the repo root with `node scripts/make-dash-icons.mjs`) |

---

## 26. What to Build Next (Priority Order)

### Open to-do list (kept current — last updated 2026-11-02, Mo's Four Metrics explainer shipped)

The numbered list below this block is historical (mid-2026) and mostly shipped. These are the live open items:

| To-do | Notes |
|-------|-------|
| **First visit and sign-up rebuild** (added 2026-12-12) | **Built 2026-12-12, awaiting deploy and Paul's phone checklist (see the Section 4 row).** Left to do: Back-button step history, manifest screenshots, practice-game interstitial. `references/first-visit-onboarding-spec-2026-12-12.md`; review with phone mockups in `references/first-visit-review-2026-12-12.html`. Paul delegated the five open decisions to best practice on 2026-12-12 (settled in the spec): landing page opens on the matchup; sign-up is Google or an emailed code only; guests see their points framed as theirs to keep; the home screen invitation comes at the first result on both iPhone and Android (Android gets a real Install button, which it has never had); visitors inside Facebook or Instagram's browser get email-only sign-up. Builds on the 2026-12-08 funnel overhaul, which must be committed and deployed first. **Phase 0 done 2026-12-12** (Clerk dashboard, Production): "Sign-up with password", "Sign-up with username" and "First and last name" switched off; email verification code was already on. Left on: sign-in with username, "Add password to account", email-link sign-in, so existing accounts are unaffected. Verified on the live site: the sign-up form now shows Google, one email box and Continue. Not yet verified: a real email-code sign-up end to end, and whether Google sign-ups still pass a name through now that the name setting is off (if not, they start as "Player" and pick a name at their first result). No schema change. |
| Beta recruitment campaign (added 2026-11-24) | Plan in `references/beta-recruitment-plan-2026-11-24.md`. Channel links for tracking are built (Section 4). |
| Before any referral reward: tighten what counts as a signup (added 2026-11-11) | Scan counts can be inflated (fingerprint = IP + browser). Fine while credit is only a count; before attaching any reward, require e.g. the referred player to finish a first game. |
| ~~Mo's Four Metrics explainer~~ (added 2026-11-02) | **Done 2026-11-02.** Shipped the same day (Section 4 row); first game with the card is the first one staged after the deploy. Original brief: Paul, 2026-11-02: the results page should explain why Mo chose the four highlighted metrics *before the open* and how each played out, so novices see the pre-open analytics, not only hindsight. Nothing explains them today: the game page shows one fixed sentence, Mo's reasoning is never recorded, and the results page shows "Your reason" only as a score. Revised the same day: **no new pre-open UI** (players use their own nous; the Highlighted chips are enough), Mo weaves the four metrics unlabelled into the research prose, and the explicit reasoning appears only on the results page. Spec: `references/mo-four-metrics-explainer-spec.md`. **BUILT 2026-11-02, pending migration (not live):** code is on branch `claude/four-metrics-explainer-15a163` awaiting Fable's review; Paul approved the two nullable JSON columns (`highlightedMetricNotes`, `highlightedMetricDebrief`) in writing, and must run `scripts/apply-migration.sh` BEFORE the branch is merged and pushed to `main`. Then watch the next staging email for "Metric notes: 4/4", check the game page on a phone shows nothing new, and open the results page after the settlement email. |
| **DISCUSSIONS, not tasks: fixing "the poor third" of the learning design** (opened 2026-10-05) | The mechanics review (`references/wsj-critic-article-2026-10-05.md`) found Munymo well made as a habit product but only two-thirds of a learning product: the score rewards luck, the debrief explains noise, the decision is one bit deep, and nothing learned is asked again. **Nothing below is approved and nothing gets built until its discussion is closed.** Full agenda, options, Fable's lean and the counter-argument for each, and a decisions log: `references/scoring-and-learning-discussions-2026-10-05.md`. Paul asked for these to be conversations that end in agreement, not a list of what Fable says goes. |
| Discussion 1: what should the score reward? | **Decided 2026-10-07: the score rewards deciding well as well as being right (Scoring v2); trial running.** Built as Scoring v2 (Section 4, Section 9); spec `references/scoring-v2-build-spec-2026-10-07.md`. Trial of a few days from the first v2 game (expected 2026-10-08), then review with real results. |
| Discussion 2: confidence on the final pick | **Decided 2026-10-07: confidence on the final pick, published table, Toss-up never loses; trial running.** Built as Scoring v2 (Section 4, Section 9); spec `references/scoring-v2-build-spec-2026-10-07.md`. Trial of a few days from the first v2 game (expected 2026-10-08), then review with real results. |
| Discussion 3: what the quiz tests, and the timer | **Decided 2026-10-07: reading check is comparative, untimed, right/wrong; speed bonus removed; trial running.** Built as Scoring v2 (Section 4, Section 9); spec `references/scoring-v2-build-spec-2026-10-07.md`. Trial of a few days from the first v2 game (expected 2026-10-08), then review with real results. |
| Discussion 4: results too close to call | **Decided 2026-10-07: day-kind pill and a Spotlight that names coin-toss days; Decision 6 untouched; trial running.** Built as Scoring v2 (Section 4, Section 9); spec `references/scoring-v2-build-spec-2026-10-07.md`. Trial of a few days from the first v2 game (expected 2026-10-08), then review with real results. |
| Discussion 5: lessons inside the game | Concept of the day, spaced review, a concept record on the dashboard. Tension with the five-minute promise. |
| Discussion 6: what makes a player feel they are improving | Waits on 2 and 5. Includes whether an expert track belongs in the product. |
| Discussion 7: a faster first payoff for newcomers | Offer a practice game while a guest waits for the close? |
| Discussion 8: judging changes without players; what happens to history | Replay the archive and simulate players under each candidate rule. **Fable can start this prep now; it informs 1 and 2.** **Done 2026-10-07:** the archive replay (`references/scoring-homework-findings-2026-10-07.md`) informed Scoring v2; history is left as it was (old score rows keep their 80/20 numbers). |
| **Weekly Search Console health report** (added 2026-10-02) | **Done 2026-10-27.** `scripts/gsc-weekly-report.py`, run with `pnpm gsc:report` (or `scripts/gsc-weekly-report.sh`), takes ~2 minutes and is read-only: it borrows the local `gsc` connector's Python env and OAuth token at `~/WorkSpace/tools/google-search-console-mcp` (override with `GSC_MCP_DIR`). Reports (1) when Google last downloaded `sitemap.xml` and its URL count against the live sitemap; (2) URL-inspection status of 12 pages: `/`, `/game`, `/demo`, `/learn`, three lessons, four archive pages picked from the live sitemap (newest, second newest, middle, oldest) and `/leaderboard`, with changes since the previous run (snapshots in `~/.munymo/gsc-weekly/<week-end>.json`); (3) last week's clicks, impressions, average position and top-10 queries and pages against the week before, with a note that under 50 impressions a week the percentages are noise. A BOTTOM LINE flags a sitemap unread for over 7 days, sitemap errors, or any sampled page Google tried and failed to fetch; "unknown"/"discovered" on a page published in the last 7 days or not in the sitemap is labelled expected. It never submits the sitemap, never requests indexing, never touches the Indexing API. **Schedule:** intended as a Claude Code desktop scheduled task `gsc-weekly-report` (Mondays 07:00 Mac local time; runs while the desktop app is open, else on next launch; runs the command above and ends with the summary). Cloud routines cannot be used: they cannot reach the connector on the Mac. Creating the desktop task was refused by the harness permission classifier on 2026-10-27 and awaits Paul's approval; until it exists, `pnpm gsc:report` is the one command. First report 2026-10-27 (week to 10-26): sitemap read 2 days earlier, 131 URLs on Google's copy vs 132 live; 9/12 sampled pages indexed (`/game` not in the sitemap; the two newest archive pages not yet crawled, normal); 109 impressions (prior week 87), 0 clicks, average position 46; top query "market cap" via `/learn/market-cap`. |
| ~~IndexNow ping for Bing on each new game~~ | **Done 2026-10-05.** `server/_core/indexNow.ts`: `publishGameResult` POSTs the new `/research/:id` URL to api.indexnow.org (fire-and-forget, production only). Key file `client/public/4569fbf8fd2541c3d44bcd2274b3dea8.txt` (public by design). A one-off backfill of all 116 sitemap URLs was accepted (HTTP 202) on 2026-10-05. Bing Webmaster Tools is set up in Paul's account (munymo.com verified, sitemap submitted 2026-10-05); check its IndexNow report after a few days. Never use Google's Indexing API. |
| ~~Links 1: footer link on Paul's own sites~~ | **Done 2026-10-02.** newremotes.com.au and healthhertz.com both link to https://munymo.com in their footers; verified in the raw page HTML. newremotes also links to healthhertz. Munymo links back to neither, on purpose. |
| ~~Links 2: LinkedIn~~ | **Done 2026-10-02.** Munymo is listed as a role (Founder) in Paul's Experience with the site link, and munymo.com is a second website under Contact info. Deliberately low-key: his headline and displayed company stay as Owner at NewRemotes.com.au, and there is no Featured link. Paul wants Munymo shown as a side project, not his public identity. |
| **Links 3: daily-game directories** — Dle Hunt LIVE 2026-10-05 | **Dle Hunt: live** at https://dlehunt.com/game/munymo (category Higher/Lower). Paul paid the US$6.99 Featured plan (the free queue was ~167 days with a nofollow link): instant listing, 14 days on their homepage, one AI-written blog post on dlehunt.com/blog. **The link to munymo.com/game?utm_source=dlehunt.com is DOFOLLOW** (verified in the raw HTML, rel="noopener noreferrer"); traffic shows in GA under utm_source=dlehunt.com. Dle Hunt AI-writes the listing body (fictional "editor takes", tips); one tip wrongly implies the two companies can be in different sectors, which is harmless. **The Dles:** their form bans "content produced by Generative AI", and Mo writes our research, so recommend NOT submitting (Paul to decide). |
| ~~Guest play for today's game~~ | **Shipped 2026-10-05**, see Section 4. Verify the signed-in replay in production. |
| **Links 4: launch listings** (AlternativeTo LIVE 2026-10-05) | **AlternativeTo: approved and live 2026-10-05** at alternativeto.net/software/munymo, with 10 linked alternatives; links to munymo.com are nofollow. Phone screenshots submitted the same day to replace the desktop ones (pending their admin). Earlier history: submitted 2026-10-02 from Paul's account `pauljkwa`, awaiting review. Listed as Free / Proprietary / Online with tags stock-market, educational-game, financial-literacy, investing; four screenshots; square "eeny meeny + logo" icon (`references/munymo-listing-icon-square.png`); 11 existing stock-market games suggested as alternatives. Their free queue can take months and games are held to a higher standard; **Paul paid the one-time US$5 priority review on 2026-10-02**, so a verdict is due within 1-2 business days (up to a week in busy periods), with feedback by email if the listing needs strengthening. Check the outcome under "My submissions" in the profile menu. **BetaList: draft saved, NOT submitted.** It is paid-only now (Lite US$39 / Standard US$99 / Premium US$299); Paul chose on 2026-10-02 to park it and try free directories first. **Launching Next: submitted 2026-10-02 (free), estimated wait about four months**, they email if published. Still free and not yet done: SaaSHub, Uneed (weak). Avoid Fazier and TinyLaunch free tiers, which require a link back. Details in `references/link-building-kit-2026-10-02.md`. Hold Product Hunt for when a burst of attention is wanted. |
| **Links 5: finance-education resource lists** (added 2026-10-02) | Short personal emails to a handful of teacher/college resource pages, starting with Next Gen Personal Finance. Pitch: free, no real money, 32 free lessons. Claude to draft the email. |
| **Links 6: journalist request services** (added 2026-10-02) | Qwoted, Featured and similar: answer financial-literacy questions as Munymo's founder. |
| **Links 7: a linkable data page** (later, needs players) | Public "does research beat gut instinct?" page from real predictions. |
| **Links: what NOT to do** | No paid links, link swaps or bulk directory submissions. Paul is NOT running a Reddit/marketing campaign yet; the items above are listings and introductions, not a campaign. Update 2026-11-24: Paul decided to start planning a beta recruitment drive (see the Beta recruitment campaign row above); still no paid links or bulk submissions. Context: the archive is not indexing because nothing links to the site (authority, not markup). |
| **Daily social posts, automated** (raised 2026-10-02, spec first) | Paul wants the Hindsight Spotlight posted after each game to Facebook and Instagram (both `/munymo_game`, created but empty), automated, and visually presentable rather than plain text. Proposed shape: a server-rendered branded result card (tickers, winner, moves, one-line takeaway) per game, posted with the Spotlight as the caption and a link to that game's `/research/:id` page; Instagram gets the same card with "link in bio". Rules: never post a game before its result is public; say the research is AI-written; one post per trading day; no hype. Before building: verify what the Meta Graph API needs for posting to your own Page and Instagram business account, and write a spec in `references/`. Also needed: page build-out (avatar, cover, bio). **The AI research agent is named "Mo"** (Paul, 2026-10-02: completes "eeny meeny miny mo"). Describe Mo as Munymo's AI research agent; never "market-trained" or "our own AI" (it is a Claude model with a prompt and web search). Build-out material is ready: `references/social-page-kit.md` plus avatar and cover in `references/social/`. **Mo on the site (2026-10-02):** named in the "Who writes the research?" FAQ answer, the How It Works research card and the Disclaimer, and a small byline "Written by Mo, Munymo's AI research agent" (`client/src/components/MoByline.tsx`) sits on the research brief and the Hindsight Spotlight on the game, result and archive pages. Wherever Mo is named, the copy also says Mo is an AI. |
| **Recheck the four stuck archive pages** | 810001, 870001, 1770001, 1620001: Request Indexing clicked by Paul 2026-10-02. Check from 2026-10-06 that last crawl is after 10-02 and the "Duplicate" label has cleared. |
| ~~Descriptive URLs for archive + lessons~~ | **Done 2026-10-07** with the robots.txt render fix — see Section 4 "Archive pages render for Google + descriptive URLs". |
| **Founding member reward plumbing** | Public promise since 2026-10-02: first year of membership free at launch. Nothing to build until membership exists, but the join date must stay intact on every founding account. |

1. **Auto-submission at lockout + validation stays open post-lockout** (Decisions 1 and 3) — most important missing game mechanic
2. **Community stats with raw player count** (Decision 7) — small change; `totalParticipants` already in DB
3. **Three streak types + losing streak of 5 intervention** (Decision 2) — discuss UX with Paul before building
4. **`AdminSettings` page + `app_settings` table + `getSetting()` helper** — then wire into `scoring.ts`
5. **`/demo/autoplay`** animated walkthrough
6. **Streak-at-risk email trigger** — template ready, just needs wiring

---

## 27. What NOT to Do

| Do not | Why |
|--------|-----|
| Pass oklch() or CSS variable values to `lightweight-charts` | Library silently fails and renders a blank canvas. Always use hex: `#009050` for Company A, `#1d4ed8` for Company B. |
| Use `display:none` and expect `ResizeObserver` to fire reliably on mobile | Safari and Chrome mobile do not reliably fire `ResizeObserver` when a parent transitions from `display:none` to `display:block`. The current polling approach is intentional — do not replace it. |
| Replace `html.sheet-open` CSS class with inline `overflow:hidden` style | The CSS class approach was a deliberate iOS Safari fix. Inline styles on `document.documentElement` interact badly with iOS Safari scroll behaviour. |
| Rewrite the research metrics layout | It was rebuilt multiple times. The current two-column `grid grid-cols-2` layout is correct and stable. |
| Push to the `origin` remote for GitHub | `origin` is Manus's internal S3 remote. Use `github` remote: `git push --force-with-lease github main`. |
| Clone `pauljkwa/munymo-mvp-v1` and start fresh | The working directory is `/home/ubuntu/munymo-mvp-fresh`. Cloning creates a second copy and causes sync confusion. |
| Accept scoring values from the client | All scoring is server-side only in `server/scoring.ts`. |
| Show community stats before a game is closed | Stats must only be visible for `result_published` games. |
| Block `picks.submitValidation` after lockout | Per Decision 1, validation must remain available after lockout (untimed under Scoring v2 from 2026-10-08; timed on legacy games). |

---

*End of handover document. If anything is unclear, the code is the truth — read the source file directly.*

## Session Updates — June 25 2026

The following corrections and discoveries were made during the June 25 2026 session. All items below supersede or extend earlier sections where relevant.

---

### S1 — Cron timing corrected

The daily curation Agent cron (Task UID: `VKTf81x4Muj5Sx9c3JcCvi`) was confirmed active. The next execution is 2026-06-26 at 04:15 AM Perth (AWST), which is `20:15 UTC` — 15 minutes after NASDAQ closes at 20:00 UTC during US Eastern Daylight Time (EDT, current period).

**Summer schedule (current — valid until first Sunday of November 2026):** cron fires at `20:15 UTC` = 04:15 AM Perth next day.

**Winter schedule (from first Sunday of November 2026):** cron must be updated to `21:15 UTC` = 05:15 AM Perth next day. See S9 for the DST reminder.

---

### S2 — Lockout time corrected in agent prompt

`references/daily-curation-agent-prompt.md` was updated (commit `633c3ae`). The lockout time was wrong — it specified 9:00 AM ET (market pre-open) instead of 9:30 AM ET (NASDAQ market open).

**Corrected values:**
- Summer/EDT (current): `{YYYY-MM-DD}T13:30:00.000Z` (9:30 AM New York time)
- Winter/EST: `{YYYY-MM-DD}T14:30:00.000Z` (9:30 AM New York time)

All games created by the curation agent from tonight onwards will use the correct lockout time. The June 25 2026 game (id: 150002) was created before this fix and has `lockoutAt: 2026-06-25T13:00:00.000Z` — accepted as a one-night anomaly since only one player was active.

---

### S3 — Deployment mechanism gap

The Manus internal `origin` remote (the deployment trigger for `munymo.com`) is **not present** in a fresh clone from GitHub. After cloning `pauljkwa/munymo-mvp-v1`, only the `github` remote exists.

**The Manus autoscale deployment URL is:** `munymogame-utnkpetr.manus.space` (see S8).

The Manus internal remote URL needs to be documented and added to any fresh sandbox before deployment pushes can work. Until this is resolved, code changes pushed to `github` will update the GitHub backup but will **not** deploy to `munymo.com`.

**Action required:** Document the Manus internal remote URL and add it to the sandbox setup steps in Section 5.

---

### S4 — Admin console cannot edit game mechanics

The admin edit form at `/admin/games/:id/edit` does not expose `lockoutAt` or any other game timing fields. Any correction to a game's lockout time requires either:
- A one-shot Node.js script run from the deployed environment (where DB credentials are injected), or
- Direct database access

**To-do (added to priority list):** Add lockout time editing to the admin edit form. This is a gap in the admin console that will matter more as player count grows.

---

### S5 — Agent crons and `manus-heartbeat` are different systems

`manus-heartbeat` is the CLI for **Heartbeat crons** — a different cron type from **Agent crons**. They cannot manage each other.

The daily curation task (`VKTf81x4Muj5Sx9c3JcCvi`) is an **Agent cron**. It is managed exclusively through the **Manus UI** (the scheduled tasks panel in the Munymo-Game project). Do not attempt to use `manus-heartbeat` to update it — the command will fail with an environment variable error.

`manus-config schedule update` only manages the schedule attached to the **current task session** — it cannot target other tasks by UID unless used in Coordinator mode.

---

### S6 — DB credentials not available in a fresh sandbox

`MUNYMO_DATABASE_URL` and `DATABASE_URL` are **not injected** in a plain cloned sandbox. They are only available in the deployed Manus webdev runtime (the live `munymo.com` server process).

Any script that requires database access (e.g. the scripts in `scripts/`) must be run from the deployed environment, not from a local sandbox clone. This includes `pnpm db:push` for schema migrations.

---

### S7 — Database safety rule

Before making any change to `drizzle/schema.ts`:

1. Show Paul the exact proposed change and wait for explicit written approval
2. Never run `pnpm db:push` without that approval
3. Only use `pnpm db:push` to **add** new columns or tables — never to drop or rename existing ones without a documented migration plan
4. Never change `DATABASE_URL` or `MUNYMO_DATABASE_URL`

The live database contains real player data. Thirteen migrations (0000–0012) have been applied. Any destructive schema change is irreversible without a backup restore.

---

### S8 — Underlying deployment URL

The Manus Autoscale deployment URL is:

```
https://munymogame-utnkpetr.manus.space
```

`munymo.com` points to this via DNS (Cloudflare). This URL is the actual server — `munymo.com` is a DNS alias. Useful to know if DNS propagation is delayed or if you need to test the server directly.

---

### S9 — DST reminder: November 2026 and March 2027

**First Sunday of November 2026 (US clocks fall back — EDT → EST):**

1. Open the Manus UI → Munymo-Game project → Scheduled Tasks
2. Find the daily curation Agent cron (Task UID: `VKTf81x4Muj5Sx9c3JcCvi`)
3. Update the schedule from 04:15 Perth to **05:15 Perth** (i.e. `21:15 UTC`)
4. Update `references/daily-curation-agent-prompt.md` Step 6 to use `14:30:00 UTC` for `lockoutAt`

**Second Sunday of March 2027 (US clocks spring forward — EST → EDT):**

1. Reverse the above: update cron back to `20:15 UTC` (04:15 Perth)
2. Update agent prompt Step 6 back to `13:30:00 UTC` for `lockoutAt`

Add a calendar reminder for both dates. Missing this change means the curation agent fires 1 hour late and games are created with the wrong lockout time.

---

## Session Update — July 10 2026

### S10 — Web Push restored after Manus migration

Push notifications had been dead since the move from Manus to Railway. Root cause was **not** a missing vendor — push is self-hosted Web Push (VAPID) via the `web-push` library (`server/push.ts`), no third party. Two problems:

1. **Stale VAPID keys.** `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` were copy-pasted from the Manus secrets file into Railway and were stale/mismatched. A fresh VAPID pair was generated (`npx web-push generate-vapid-keys`) and both variables updated in the Railway dashboard on 2026-07-10. There is no `VITE_VAPID_PUBLIC_KEY` in Railway and none is needed — the client fetches the public key from the server via the `push.vapidPublicKey` tRPC query (`server/routers.ts`), which reads `process.env.VAPID_PUBLIC_KEY`.
2. **Dead icon URL.** `client/public/sw.js` fallback icon pointed at `https://munymo.com/manus-storage/munymo-logo-cropped_75fe3c86.png`. The `/manus-storage/*` path is a proxy to Manus's Forge storage API (`server/_core/storageProxy.ts`), which 500s now that the Forge env vars are gone. Changed to the self-hosted `https://munymo.com/munymo-logo-cropped_e625fcf7.png` (exists in `client/public/`). `server/push.ts`'s icon/badge URLs already used the valid self-hosted asset — no change needed there.

**Consequence:** rotating the VAPID pair invalidates every existing `push_subscriptions` row (they are cryptographically bound to the old key pair). All users must re-enable notifications once; the stale rows are auto-pruned on the next send (push gateways return 410, handled by `sendToSubscription`).

**Verification tool added:** new `admin.sendTestPush` tRPC mutation (`server/routers.ts`) sends a push to the calling admin's own devices; wired to a "Send Test Push To Me" button in a Notifications card on the Admin Dashboard (`client/src/pages/admin/AdminDashboard.tsx`). Previously push only fired inside `admin.endOfDay`, so there was no way to test it without a full run. The button reports sent/expired/none via toast.

**Fixed the two-toggle trap.** `/dashboard` (`MyDashboard.tsx`) previously had a "Push notifications" toggle that only flipped the `pushOptIn` preference flag — it never called `pushManager.subscribe()` or wrote a `push_subscriptions` row, so users who toggled it saw no notifications and "No devices subscribed" on the test. The real subscription control (`NotificationSettings` via `usePushNotifications`) lived only on `/profile`, which **is not reachable from the nav menu** (no menu/footer link; unusable in an installed PWA with no address bar). Fix: the fake dashboard toggle was replaced with the real `<NotificationSettings />` component, so the reachable dashboard now performs the actual browser subscription (with proper iOS "add to Home Screen" / permission-denied messaging). `push.subscribe` (`server/routers.ts`) now also sets `users.pushOptIn = true` on subscribe, so registering a device is treated as the explicit opt-in and can't be silently suppressed by a stale `pushOptIn=false`. The separate `pushOptIn`-only UI toggle is gone; subscription presence + that flag now move together. (The unrelated footer "My Dashboard → /profile" mislink noted in Section 7 still stands.)

**Still Manus-coupled (dead code, cleanup candidates):** `server/_core/storageProxy.ts` and `server/storage.ts` (`/manus-storage/*` upload/download) depend on the retired Forge API and no longer function. Not removed yet.

---

## Session Update — July 10 2026 (cont.)

### S11 — Dashboard vs Profile responsibility split

`/dashboard` (`MyDashboard.tsx`) and `/profile` (`PlayerProfile.tsx`) had become muddled: the dashboard carried gameplay **and** nearly all account admin (Away Status, Notifications, Account Settings, Membership Tier, Danger Zone), while the profile duplicated gameplay (a stats row + a recent-games table already shown on the dashboard) and only held Notifications. Split cleanly, one purpose each:

- **`/dashboard` = gameplay only:** My Stats, Game History, MunyIQ score. (MunyIQ stays here — it's a gameplay-derived score. Header links to `/profile` via "Manage account".)
- **`/profile` = personal / account admin:** Away Status, Notifications (email + push), Account Settings (display name, password, email, sign out), Membership Tier / Upgrade, Danger Zone (deactivate). Header links to `/dashboard` via "View stats".

Away Status moved to Profile (decision: it's a personal control, confirmed by Paul 2026-07-10). The duplicated stats row + recent-games table were removed from Profile. All mutations moved with their sections (`setAwayStatus`, `setNotificationPrefs`, `updateDisplayName`, `deactivateAccount` now live in `PlayerProfile.tsx`; `MyDashboard.tsx` is now query-only). This lines up with `/profile`'s intended future as the member's self-serve billing/membership hub. "My Profile" is now linked in the nav menu (`PublicLayout.tsx`).

---

### S12 — Native in-app password management (Clerk made invisible)

The Account Settings → Password row on `/profile` used to link out to `https://accounts.clerk.com` — a generic Clerk domain that 404s (not the instance's actual Account Portal), and off-brand regardless (exposes the user to "Clerk"). Replaced with a native, brand-styled Change/Set Password form in `PlayerProfile.tsx` that calls Clerk's SDK **under the hood** via `useUser()` → `clerkUser.updatePassword({ newPassword, currentPassword?, signOutOfOtherSessions:false })`. The user never sees the word "Clerk".

Two states, driven by `clerkUser.passwordEnabled`:
- **Has a password:** shows masked `••••••••` + a "Change" button → reveals current / new / confirm fields → "Update Password".
- **Social sign-up, no password** (e.g. Google; detected via `passwordEnabled === false`, provider name derived from `externalAccounts[0].provider`): shows a greyed explanation that they signed up with `{Provider}` and have no password yet, plus a "Set a Password" button → reveals new / confirm fields (no current-password field) with copy explaining this enables email+password sign-in while their social login keeps working. Calls `updatePassword({ newPassword })` (no currentPassword).

Client-side guards: min 8 chars, new/confirm match, current-password required when changing. Clerk API errors surfaced to the user via toast (`err.errors[0].longMessage`). No server/schema change — password lives entirely in Clerk. (The old Clerk portal link is gone; nothing else references `accounts.clerk.com`.)

---

### S13 — Production DB migrated to Paul's own cluster (2026-07-10)

The live database was moved off the Manus-era TiDB cluster (`gateway02...`, which Paul had no console access to) onto his own **`munymo-prod`** cluster (`gateway01.us-east-1.prod.aws.tidbcloud.com`, us-east-1). Same database name (`eKLqbcXcmD3p6GhwsMA3tE`) and same `ssl={"rejectUnauthorized":true}` connection query preserved — the cutover changed **only** Railway's `MUNYMO_DATABASE_URL` (host/user/password). All 17 tables / 183 rows copied and verified row-by-row identical; the `__drizzle_migrations` journal came across too, so the predeploy `drizzle-kit migrate` remained a no-op. Confirmed live by a write landing on the new cluster while the old stayed frozen.

**Tooling note for any future prod dump:** Oracle `mysqldump` does **not** work against TiDB Serverless — it tries to read `column_masking_policy` (permission denied, no flag to disable). Use a driver-level dump instead (a `pymysql` script doing `SHOW CREATE TABLE` + `SELECT *` with proper escaping worked cleanly). `mysql-client` and `pymysql` were installed on Paul's Mac for this.

**Rollback window open:** old cluster untouched; revert by pointing `MUNYMO_DATABASE_URL` back to the old string (saved in `~/munymo-migration.env`). Full backup at `~/munymo-backups/munymo_old_backup_20260710_174327.sql`. Old cluster + local secret files to be deleted later once confidence is high.

---

### S14 — Google Analytics (GA4) added

GA4 tag `G-RLCKFXCSF3` (gtag.js) installed **once** in `client/index.html` `<head>`. Munymo is a Vite SPA, so this single install covers every route — current and future. **Do NOT add gtag to individual page components** (it would double-count). New pages/routes are tracked automatically; GA4's default enhanced measurement fires `page_view` on History API navigations, which Wouter uses. Runs alongside the existing Umami tag (both kept). Measurement ID is a public client-side value, hardcoded (not a secret). Consideration for later: EEA consent mode + a mention of Google Analytics in the privacy policy if EEA users are in scope.

---

*End of session updates.*

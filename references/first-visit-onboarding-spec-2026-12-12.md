# First Visit and Sign-Up: Build Spec

**Date:** 2026-12-12. **Status: built 2026-12-12, awaiting deploy and the phone checklist. Not built: Phase 2 item 10 (Back button), manifest screenshots. See the handover Section 4 row.** Original status: ready to build. Paul delegated the five open decisions to industry best practice on 2026-12-12; they are settled below.** Written by Fable as the spec for an implementer model; Fable reviews the diff.

**Read first:** the review with mockups, `references/first-visit-review-2026-12-12.html` (open it in a browser; the mockup numbers below refer to it), then `references/guest-play-spec.md`, then the "Sign-up funnel overhaul (2026-12-08)" row in `references/munymo-handover-v2.md` Section 4.

**Starting point:** the 2026-12-08 funnel overhaul is in the working tree but not committed or deployed. This spec builds on top of it. Commit and deploy that work first (its own commit), then start Phase 1.

## Why

Six friends clicked a personal invite link between 11-26 and 12-05 and none signed up. A phone walk-through of the live site on 2026-12-12 found a first-time visitor is asked to read, choose and commit several times before they understand the one thing Munymo wants: tap the company you think will do better. The account button is off-screen and opens a five-field form with a different name on it, and the result is promised in New York time with no day attached. Munymo is a PWA, and what a new player should be shown about the home screen, notifications and staying signed in is different on iPhone and Android; today Android has no install path at all and the iPhone path assumes Safari.

## The five decisions

| # | Decision | Answer | Basis |
|---|---|---|---|
| 1 | Landing page opens on the matchup | **Yes.** The first phone screen is the two companies. Tapping one opens `/game` with that company preselected; the visitor still taps Confirm. Marketing and FAQ sections stay below. | Shortest time to first value: show the product, not a description of it. Daily games open on the puzzle. The tap preselects and does not commit, because a gut pick can't be changed and a one-tap irreversible action from a landing page is a known source of regret and distrust. |
| 2 | Sign-up is Google or an emailed code, nothing else | **Yes.** No first name, last name, username or password at sign-up. | Each removed field raises completion. Passwordless sign-in is current guidance from the major platforms and standards bodies, and it removes the "forgot the password I made five minutes ago" failure at the iPhone second sign-in. The display name is collected later, when it first matters (already built: `LeaderboardNamePrompt`). |
| 3 | Guests and points | **Show the points, framed as theirs to keep.** The page is right and the older line in the guest-play spec ("Showing guests a points score. Deliberately withheld") is superseded. | "Save your progress" is the standard conversion pattern for play-before-sign-up: people act to keep something they already hold. It also matches Paul's 2026-10-05 revision (stop holding things back from guests). The contradiction to remove is wording that says points are "banked" for someone with no account. |
| 4 | Home screen invitation at the first result, both platforms | **Yes.** Never on first load, never at sign-up. An explicit request for notifications on iPhone still opens the sheet at once. | Platform guidance for both Chrome and Safari is to offer install after the person has shown they value the site, at a moment of success, from a visible button they tap. Prompts on arrival are dismissed and, on Android, the browser stops offering them. |
| 5 | Visitors inside Facebook, Instagram and similar in-app browsers | **Detect them, offer email-code sign-up only, and afterwards tell them to open munymo.com in Safari or Chrome.** | Google refuses sign-in inside embedded browsers, and neither platform can add to the home screen or deliver web notifications from them. Email code works there and saves the pick to the account before they leave. |

**One departure from the mockups.** Mockup 3 shows the Google and email buttons directly on the ask card. Phase 1 keeps the existing Clerk sign-up modal instead, trimmed to those two choices. Reason: an in-page custom sign-up flow can't be tested in local dev (no sign-in locally), and the trimmed modal gets the same result with no new auth code. Inline buttons can follow once the funnel numbers show the modal step still loses people.

## Rules that still hold

- No schema change. Nothing here needs `pnpm db:push`. If the implementer finds one is needed, stop and ask Paul.
- Player-facing copy says "Create a free account", never "Sign up". US spelling.
- Skipping the account is never offered as a button or a choice.
- The ask line is Paul's approved wording and does not change: "Create a free account to lock in your pick, and we'll let you know at the close if you were right." It names no channel.
- Signed-in players' game flow and scoring are unchanged except where a phase says so.
- `npx tsc --noEmit` and `pnpm test` pass before each push. Never run tests in a shell that has sourced `.env`.
- Each phase's commit updates the handover Section 4 row in the same commit.
- Local dev can't sign in. Everything after sign-in is verified by Paul on a real phone using the checklist at the end; say so plainly in the handover row.

## Phase 0: the Clerk dashboard (no code) — DONE 2026-12-12

Done by Fable in Paul's Chrome at his request, and verified on the live sign-up form (Google, one email box, Continue). Switched off: "Sign-up with password", "Sign-up with username", "First and last name". Left on for existing accounts: sign-in with username, "Add password to account", email-link sign-in. Still to confirm on a real sign-up: whether Google passes a name through with the name setting off. The three code items below are still to build. Target state, on the **Production** instance:

- Sign-up with **Google**: on (already on).
- Sign-up and sign-in with **email verification code**: on.
- **Password**: not asked at sign-up. Existing accounts keep working; anyone who had a password can sign in with an emailed code.
- **Username**: off. **First and last name**: off.

Code that must be ready before he flips it (ship in Phase 1, safe either way):

- `client/src/main.tsx` `clerkLocalization.signUp.start`: title "Create your free account", subtitle "Free, with no card and no catch." (The founding-beta message moves to the confirmation in Phase 5.)
- `server/_core/context.ts` (name fallback near line 73): with names and usernames off, an email-code player has neither. Confirm the fallback is "Player" and can never be the email address (the related fix in the guest-play spec). Add a test.
- `LeaderboardNamePrompt`: when the stored name is the "Player" fallback, the prompt has no [Keep it] button; it asks for a name with the box open.

## Phase 1: Landing page first screen (mockup 1)

File: `client/src/pages/Home.tsx`. Signed-out visitors only; signed-in players keep "Play Today's Game".

- First phone screen (375 × 812), top to bottom: small label with the game day and sector ("MONDAY'S MATCHUP · ENERGY"); the question "Which will do better on Monday?"; one line "Go with your gut. You'll see the research next."; the two companies as two large buttons (data from the existing `trpc.games.getToday` query at line 171); one line "Tap one to start. Free, 5 minutes, no account needed."; a text link "Watch the 90-second demo" (`/demo`).
- Each company button links to `/game?pick=a` or `/game?pick=b`. `DailyGame.tsx` reads the parameter once on load, preselects that card on the gut step if the game is open and no gut pick exists, then removes the parameter from the address. It never confirms the pick.
- The day name comes from the game's lockout date in the visitor's time zone, the same way the header already does it (`DailyGame.tsx` lines 569 to 571). On the game day itself say "today".
- Remove from the first screen: the "eeny meeny..." line, the "Start Playing" and "See How It Works" buttons. Hide the "Beta testers wanted · Join now" banner (lines 196 to 222) for anyone who has not yet made a guest pick or signed in; it can return for people who have.
- **SEO guard:** the page keeps exactly one `<h1>` containing "daily stock market prediction game" (the 2026-07-24 keyword work). Make it the small label line above the question, or keep the existing sentence directly under the buttons. The FAQ block and its JSON-LD stay as they are. Run the Googlebot render audit tool after deploy.
- No game available, or game locked: fall back to one button, "Play a past matchup now" (`/practice`), which the 12-08 work already supports for guests.
- Funnel: add step `landing_pick` to `GUEST_FUNNEL_STEPS` in `shared/guestFunnel.ts`, placed before `game_seen`, with label "Tapped a company on the home page". No schema change is needed for a new step.

## Phase 2: Game page clarity

File: `client/src/pages/DailyGame.tsx` unless noted. Applies to guests and members.

1. **One-line header after the gut step (mockup 2).** On steps 2 to 5 replace the title, lock times, sector, step dots and the two large company cards with a single strip: "COP vs OXY" on the left, "Your gut: COP" on the right. The full header stays on step 1.
2. **Step in words.** Replace the numbered dots with "Step 2 of 5 · Read the research" (labels: Gut pick, Read the research, Your reason, Final pick, Reading check). Change the landing page's "Four steps" heading to match.
3. **Next action fixed at the foot of the screen.** On the research, reason and final-pick steps the fixed bottom bar (the "Locks in" bar near line 1690) shows the step's main button instead of the countdown. Show the countdown in that bar only on step 1, or on any step when less than 60 minutes remain. Respect `env(safe-area-inset-bottom)`.
4. **Final pick keeps the gut pick in view.** Above the confidence choice show "Your gut pick was ConocoPhillips" and two buttons: "Stay with ConocoPhillips" and "Switch to Occidental Petroleum". One must be tapped; neither is preselected.
5. **Confidence choices stacked,** one per row, each reading like "Leaning · +18 if right, +10 if wrong". Numbers come from the existing scoring table, not typed in.
6. **Reading check opens directly.** Remove the amber "IMPORTANT — READ BEFORE CONTINUING" screen. Submitting the final pick opens the question with one line above it: "One question, one try, no timer." Keep a single "your answer is lost if you close this" line, in the question modal only.
7. **Names.** "Gut pick" and "Final pick" everywhere a player can read them ("Gut Selection", "Final Selection", "Confirm Gut Selection", "Submit Final Selection" all change).
8. **Confirmation messages** appear at the bottom, above the fixed bar, so they don't cover the header.
9. **Top bar** (`PublicLayout.tsx`): move the text-size control and the dark-mode switch into the menu on screens narrower than 640 px. Any control left in the bar is at least 44 × 44 px.
10. **Back button.** Each step change adds a browser history entry, so Android Back and the iPhone edge swipe go back one step instead of leaving the game. Going back never undoes a saved pick: a step whose pick is saved shows read-only. Inside the reading-check modal, Back asks "Leave the question? Your one try will be used." This item is last because it can only be confirmed on a real phone.

## Phase 3: The guest finish and the wait (mockup 3)

1. **Order on the final step for guests:** one-line header; "You're done." with the pick, confidence and reading-check result on two lines; the result time; then `GuestAskCard`. Nothing else above the ask.
2. **Result time in the visitor's own time.** New pure helper in `client/src/lib/calendar.ts` built on the existing New York conversion: results land about an hour after the 4pm New York close, so show 5pm New York on the game date, converted to the device's time zone and rounded to the hour: "Result: Tuesday about 6 AM your time, after the US market closes." Say "today" or "tomorrow" when that's true. Use it in the guest finish, the member "Picks Submitted" card, the finishing confirmation message (replace "Come back after the close") and `GuestAskCard` (replace the "4pm New York time" sentence). Unit-test it across a DST change and for a Friday game seen from Australia.
3. **Game day, not "today".** When the game date isn't today in the visitor's time zone, the header reads "Monday's Matchup", the gut prompt reads "outperform on Monday", and the LIVE badge reads "OPEN".
4. **Points (decision 3).** For guests, `YourDayCard` (near line 1910) drops "Banked before the open: 40 of 40" and the "How today is scored" line and shows one sentence: "You've earned 40 of a possible 40 points so far. Create a free account to keep them." The number is the same sum the card computes today. Members' card is unchanged. The card sits below the ask, not above it.
5. **Ask card.** Three benefits instead of four: "Your result sent to you when it lands", "Your score, streak and place on the monthly leaderboard", "Your gut against your research over time". The button, the no-catch line, "Already have an account? Sign in" and "Remind me at the close" stay, in the 12-08 order.
6. **While you wait.** The lesson question, the three "More to play" cards and yesterday's result collapse into one closed row titled "While you wait", below the ask.

Also add a revision note at the top of `references/guest-play-spec.md` recording that decision 3 supersedes its "Not in this change" line about withholding points. (Done with this spec.)

## Phase 4: Know the platform

New file `client/src/lib/platform.ts`: pure functions taking the user-agent string and two booleans (standalone, has-touch), fully unit-tested. `isIOS()` and `isStandalone()` move here from `usePushNotifications.ts`.

| Value | How it's recognized | Why it matters |
|---|---|---|
| `ios-safari` | iPhone, iPad or iPod, or a Mac user agent with touch (an iPad on its desktop setting), and none of the markers below | Share menu is under ••• or on the bottom bar |
| `ios-other-browser` | iOS plus `CriOS`, `FxiOS` or `EdgiOS` | Share is in the address bar |
| `ios-standalone` | iOS and standalone | The home screen app |
| `android-chrome` | Android, Chrome, not a webview | One-tap install is possible |
| `android-other` | Samsung Internet (`SamsungBrowser`), Firefox | Manual menu instructions |
| `android-standalone` | Android and standalone | Installed app |
| `in-app` | `FBAN`, `FBAV`, `Instagram`, `Line/`, `LinkedInApp`, `Snapchat`, `Twitter`, `BytedanceWebview` or `musical_ly`, or Android with `; wv)` | No Google sign-in, no install, no notifications |
| `desktop` | everything else | Browser permission box, no install ask |

`in-app` is checked first and carries the underlying system (iOS or Android) so wording can say Safari or Chrome.

## Phase 5: Straight after the account is created (mockups 5a, 5b, 5c)

Replaces the content of the "Picks Submitted" card when `justConverted` is true (near lines 1275 to 1325). One confirmation, same for everyone:

> **✓ Saved to your account**
> ConocoPhillips · Leaning · reading check correct.
> **Result: Tuesday about 6 AM.** We'll email you when it's in.

Under it, exactly one optional block chosen by platform:

- **`ios-safari`, `ios-other-browser`:** a text link, "Get it as a notification instead". Opens the home screen sheet (Phase 6). No card, no button.
- **`android-chrome`, `android-other`, `desktop`:** a card: "Rather get it on your lock screen?" / "One notification when the result lands, one before a pick locks." / [Turn on notifications] / "Not now". This is `ResultReminderPrompt` with new wording; its remembered dismissal is unchanged.
- **`in-app`:** a card: "Next time, open munymo.com in Safari" (or "in Chrome"). "You're inside Facebook's browser, which can't keep you signed in or send notifications." / [Copy link]. On Android also offer [Open in Chrome] using an `intent://munymo.com/game#Intent;scheme=https;package=com.android.chrome;end` link; if it does nothing within a second, leave the copy button as the fallback.
- **Standalone:** nothing here; Phase 6 handles it.

Last line for everyone: "Day 1. Your join date is recorded as a founding member." (The message that used to head the sign-up form.)

**Sign-up inside an in-app browser:** when the platform is `in-app`, pass Clerk's `appearance` so the Google button is hidden on `SignUpButton` and `SignInButton` (confirm the installed Clerk version accepts `appearance` on those; if not, open the modal with `clerk.openSignUp({ appearance })`). Nothing else changes: the email code is entered in the same page, so the guest pick replays as normal.

**Turning notifications on, any platform:**

- Success sends a test notification at once. New protected mutation in the push router, `push.sendTest`, which calls `sendPushToUsers([ctx.user.id], …)` with title "Notifications are on" and body "Your result will arrive like this." Limit it to one per user per minute in memory. The on-page message becomes "Notifications are on. We just sent you a test."
- Blocked state (`NotificationSettings.tsx` near line 72) gets real steps instead of "go to your browser or device settings". Android Chrome: "Tap the icon to the left of the address, then Permissions, then Notifications, then Allow." iPhone home screen app: "Open the Settings app, then Notifications, then Munymo, then Allow Notifications." Desktop: "Click the icon to the left of the address and allow notifications."

## Phase 6: The home screen invitation (mockups 6a, 6b, 6c)

**When.** On the result panel of the first published result a signed-in player views in a browser (not standalone). One card under the score and the leaderboard-name prompt. If dismissed, it returns once more after 30 days, then never. It is always available from `/profile`. Dismissal is stored in localStorage (`munymo-install-ask`), so no schema change. This replaces the spec's "second visit, iPhone only" card.

**iPhone (`ios-safari`, `ios-other-browser`): revise `IosInstallSheet.tsx`.**

- Title: "Put Munymo on your home screen".
- Reason: "It opens like an app, stays signed in, and can send your result as a notification. It's a shortcut, not an App Store download."
- Two steps only. Safari: "1 Tap ••• at the bottom right, then Share" with the existing small line about the bottom bar, "2 Tap Add to Home Screen, then Add" with the existing scroll hint. Other browsers: step 1 is "Tap Share in the address bar".
- Then one sentence: "Then open Munymo from the new icon. It will ask you to sign in once more and take it from there."
- [Got it], and a text link "Keep using email".
- When opened from "Get it as a notification instead" the sheet is the same.

**iPhone home screen app, first open (`ios-standalone`).**

- Signed out: instead of the guest game, `/game` shows a welcome card first: "Welcome back" / "Sign in once here and you'll stay signed in." / the sign-in button / "Apple keeps this app's sign-in separate from Safari. Use the same Google account or email as before." A small link underneath, "Just let me play", shows the guest game.
- Signed in with no push subscription: the existing standalone `ResultReminderPrompt` (line 593) shows on every step including research, worded "Turn on notifications" / "No thanks". Its tap brings up Apple's permission box; success sends the test notification.

**Android Chrome (`android-chrome`).**

- In `client/src/main.tsx`, before React renders, listen for `beforeinstallprompt`: call `preventDefault()`, keep the event in a small module (`client/src/lib/installPrompt.ts`) with a subscribe function. Also listen for `appinstalled`.
- The card: "Add Munymo to your home screen" / "One tap. Opens like an app, no download from the Play Store." / [Install] / "Not now". [Install] calls the saved event's `prompt()`. Show the card only when an event has been captured.
- On `appinstalled`: message "Munymo is on your home screen." Never mention signing in again.

**`android-other`:** same card without the button: "Open your browser's menu, then tap Add to Home screen."

**`in-app` and `desktop`:** no install card.

**Supporting fixes.**

- `client/public/manifest.webmanifest`: add `"id": "/game"` and a `screenshots` array with two phone-sized PNGs (1080 × 1920, `form_factor: "narrow"`) so Chrome shows its fuller install sheet. Take them from the phone-sized game and result screens.
- `client/public/sw.js`: `badge` must be a one-color white-on-transparent PNG (96 × 96), or Android shows a white square. Add `client/public/badge-96.png` cut from the existing mark and point `badge` at it. `icon` stays the color logo.
- `client/index.html`: add `<meta name="theme-color" content="#002000">` if absent.
- Results email (`server/email.ts`): for a player who has a push subscription whose saved user agent is an iPhone, add one line: "On your iPhone, open Munymo from your home screen icon to see it in the app." (Email links open Safari, which has a separate sign-in.)

## Measuring it

- Guest steps: the existing `guest_funnel_events` table and dash tile, plus `landing_pick`. The number that decides whether this worked is the share of visitors who saw an open game and created an account.
- Setup steps for signed-in players go to Google Analytics through the existing `trackEvent`: `push_prompt_shown`, `push_enabled`, `push_blocked`, `install_card_shown`, `install_accepted`, `install_dismissed`, `ios_sheet_opened`, `standalone_first_open`. Each carries the platform value and nothing personal.

## Tests

- `platform.ts`: a table of real user-agent strings for every row above, including an iPad on its desktop setting, Chrome on iPhone, Samsung Internet, Facebook and Instagram on both systems.
- Result-time helper: DST change, weekend, Australia and US west coast.
- `/game?pick=` handling: preselects only, ignored when a gut pick exists or the game is locked.
- Name fallback never returns an email address.
- `push.sendTest`: sends only to the caller, rate limited.
- Guest funnel: `landing_pick` accepted and ordered first.

## Paul's phone checklist (after deploy; local dev can't sign in)

On an iPhone in Safari, then again on an Android phone in Chrome, each time in a private window:

1. Home page: the two companies are on the first screen. Tap one. The game opens with it highlighted and nothing saved until Confirm.
2. Play to the end. The account button is visible without scrolling on the final step, and the result time names a day and your local time.
3. Create an account with an emailed code. The form asks for an email and a code only. Afterwards the page says "Saved to your account".
4. iPhone: tap "Get it as a notification instead", follow the two steps, open the icon, sign in, turn on notifications. A test notification arrives.
5. Android: tap "Turn on notifications". A test notification arrives. No home screen ask appears yet.
6. Next day, open the result. The home screen card appears once. Android: [Install] opens Chrome's box and the icon appears. Open it: you're already signed in.
7. Mid-game, press Back (Android) or swipe from the left edge (iPhone): you go back one step and stay in the game.
8. Post an invite link in a private Facebook or Instagram message to yourself, open it there, play and create an account: no Google button is shown, and the confirmation tells you to open Safari or Chrome.

## Not in this change

- An in-page sign-up form with Google and email buttons on the ask card (see "One departure from the mockups").
- Offline play or caching in the service worker.
- Carrying an iPhone guest pick from Safari into the home screen app without an account (the two don't share storage; the account is what carries it).
- Any change to scoring, lockout, or the server's pick rules.
- A 13+ age route, pricing, or MunyIQ wording.

## Suggested order and size

Phase 0 and the three code items listed under it ship first, alone, since they remove the largest blocker with the least code. Then Phases 1 and 3 (what a guest sees), then 2, then 4 to 6 together (they share `platform.ts`). Each is its own commit and deploy; never deploy while a curation run is in progress.

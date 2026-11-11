# Member referral QR code — build spec (2026-11-11)

**Goal (Paul, 2026-11-11):** every member gets a personal referral QR code. Scanning it opens the Munymo landing page and credits the member as the referrer. It lives on My Profile (`/profile`) with a short explanation. Later it becomes part of the MunyIQ digital card and can be printed on merchandise the member orders. So the code must **never change once issued**, and the QR must be a **stable, downloadable, print-quality asset**.

Spec written by Fable for a cheaper model (Sonnet 5.5) to build; Fable reviews the diff.

**Schema:** one new nullable column plus one unique index on `referral_codes` (ADD only, nothing dropped or renamed). **Paul must approve in writing before the migration runs**, and Paul runs `scripts/apply-migration.sh` himself (the agent harness blocks `db:push`). Apply the migration *before* pushing code that reads the column, otherwise the live `/r/:code` route breaks.

**New dependency:** `qrcode` (server only) and `@types/qrcode` (dev). No QR library is installed today (checked `package.json`).

**Not in scope:** any reward for referring (today credit is a count, nothing more), the MunyIQ card itself, the merch order page and its "attach your QR" field, a public "invited by ..." banner on the landing page, leaderboards of referrers, a way to regenerate or change a code (deliberately impossible), admin UI for personal codes.

---

## What exists today (read from source, not from memory)

| Piece | File | What it does |
|---|---|---|
| Tables | `drizzle/schema.ts` (`referralCodes`, `referralEvents`) | One row per code. `ownerId` is the member who gets credit. `status` is `unassigned` / `active` / `suspended`. Running totals `totalScans`, `totalSignups`. |
| Scan route | `server/referral.ts` `GET /r/:code` | Active code: records a `scan` event (one per device per hour), sets the `munymo_ref` cookie (`CODE:timestamp`, 30 days), redirects to `/`. Unknown or suspended code: redirects to `/` with no cookie. |
| Attribution | `server/referralRouter.ts` `referral.attributeSignup` + `client/src/components/ReferralAttribution.tsx` | After sign-in, if the cookie is present, the client calls the mutation once and clears the cookie. Server finds the matching scan inside 30 days, writes a `signup` event, bumps `totalSignups`. One signup attribution per referred user, ever. |
| Merch claim | `referral.claim` | A buyer types the code from their mug to become its owner. |
| Admin | `referral.generate`, `listAll`, `suspend`, `unsuspend` | Batch creation and suspension. |
| Stats | `referral.myStats`; `countEnrolledReferralCodes` / `countReferralEventsSince` in `server/db.ts` (owner dashboard tiles) | Totals. |

**What referrer credit means today:** counting only. There is no reward, badge, discount or payout anywhere in the code. The profile copy must not imply one.

### Gaps found in the existing pipeline (fix in this build, all in the shared pipeline so merch codes benefit too)

1. **No self-referral check.** A member who scans their own code and is signed out, then signs in, is not blocked by anything except the "one attribution per user" rule. With personal codes this becomes the obvious way to inflate a count.
2. **Existing members count as "signups".** `attributeSignup` never checks that the account is new. Any existing member who scans a friend's code and later signs in is recorded as that friend's signup. This is the bigger hole: with QR codes passed around among members, counts would be wrong from day one.
3. **Re-scan inside an hour breaks attribution.** A repeat scan from the same device within the 1-hour dedup window writes no new scan row but still overwrites the cookie with a new timestamp. `attributeSignup` matches on the exact cookie value, finds no scan row, and attribution silently fails. A real person who scans twice then signs up is lost.
4. **Scan counter is read-then-write** (`totalScans: referral.totalScans + 1`), so two scans at the same moment lose one. Same for `totalSignups`.
5. **Link-preview bots count as scans.** When a member pastes their link into WhatsApp, iMessage, Facebook or Slack, the preview fetcher hits `/r/CODE`. Search crawlers can too.
6. **Erased accounts keep a live code.** `eraseUserPersonalData` (`server/db.ts`) does not touch `referral_codes`, so a deleted member's printed QR would keep recording scans against their old id.
7. **Privacy policy does not mention the referral cookie.** `client/src/pages/legal/PrivacyPolicy.tsx` section 5 says Munymo uses "a session cookie" only. `munymo_ref` has existed since the merch system was built. Needs one honest sentence (wording below, **Paul to approve the legal copy**).
8. **No tests** cover any referral code.

---

## Decisions

### D1. When is the code created? Lazily, the first time it is needed. No button, no signup hook.

A server helper `getOrCreateMemberCode(userId)` returns the member's code, creating it if it does not exist. The `/profile` referral section calls it when it loads.

Why not at signup: users are created inside `server/_core/context.ts` on the first authenticated request, a hot path that already sends the welcome email; adding a write there adds risk for no benefit, and it would still need a separate backfill for existing members. Why not a "Generate your QR code" button: it is a step with no decision in it; the member cannot choose anything, so the click is pure friction and some will never press it. Lazy creation needs no backfill script (existing members get theirs on their next `/profile` visit), creates nothing for accounts that never look, and the same helper serves the future MunyIQ card and merch page: whichever surface asks first creates the code, every later one gets the same code.

### D2. Schema: reuse `referral_codes`, add one nullable column `memberUserId` with a unique index.

A personal code is an ordinary `referral_codes` row with `ownerId = memberUserId = the member`, `status = 'active'`, `enrolledAt = now`, `merchType = 'other'`, `batchId = null`.

- **One pipeline.** `/r/:code`, the cookie, the 30-day window, `attributeSignup`, suspension, `myStats` and the owner dashboard tiles all work on personal codes with no branching.
- **One code per member, enforced by the database.** `memberUserId` is unique; MySQL/TiDB allow many NULLs in a unique index, so every merch row stays NULL and unaffected. Two tabs opening `/profile` at once cannot create two codes: the second insert fails and the helper reads back the first.
- **Why not add `'member'` to the `merchType` enum.** Appending an enum value is safe in MySQL and TiDB, but it is a `MODIFY COLUMN` on an existing column rather than an ADD, which is outside the letter of the house rule, and it is also the wrong meaning: `merchType` says what object a code is printed on. A member's personal code will later be printed on a mug, a shirt and a card all at once. "Is this a personal code" and "what is it printed on" are different questions; a separate column keeps both answerable. It also gives nothing to hang a uniqueness rule on.
- **Why not a `referralCode` column on `users`.** The scan route would have to look in two tables, and scan/signup totals and suspension would need duplicating.
- **Merch printing with the member's own code** then needs no new codes at all: print the member's existing personal QR. The batch `generate` + `claim` flow stays for generic stock sold without a known buyer.

### D3. QR generation: on the server, with the `qrcode` package, served as SVG and PNG from a public URL.

- **Server, not browser.** One canonical rendering that the profile page, the future MunyIQ card (rendered with satori/resvg, which are already installed and can embed an SVG) and the merch page all reuse. Nothing added to the client bundle. Downloads are plain links, which behave on iPhone Safari and inside the installed PWA, where saving a canvas from JavaScript is unreliable.
- **Library:** `qrcode` (node-qrcode). Mature, MIT, produces an SVG string and a PNG buffer directly. `pnpm add qrcode` and `pnpm add -D @types/qrcode`.
- **URL encoded in the QR:** `https://munymo.com/r/CODE`, the existing route. Always the apex domain, hard-coded, never derived from the request host (the server also answers on `dash.munymo.com`, and `www` is a redirect). Short URL = fewer, larger squares = easier to scan off a curved mug.
- **Error correction: level Q (25%).** The 29-character URL fits the small 29x29 grid at Q. Q tolerates glaze glare, curvature and wear. Level H would force a denser grid for little gain; only move to H if a logo is ever placed in the middle of the code.
- **Quiet zone:** 4 modules (the standard). Pure black `#000000` on pure white `#ffffff`, always, including in dark mode. On the page the QR sits on its own white tile.
- **Formats:** SVG (vector, any print size, what a printer wants) and PNG at 2048x2048 px (about 17 cm at 300 dpi, more than any mug or card needs).
- **Endpoints** (in `server/referral.ts`): `GET /api/referral/qr/:code.svg` and `GET /api/referral/qr/:code.png`. Public, no sign-in, no database lookup. Safe because the code is not a secret (it is going to be printed on mugs), the endpoint only accepts a strictly validated code and can only ever encode `https://munymo.com/r/<code>`, so it cannot be used as a general QR generator or to learn whether a code exists. `?download=1` adds a `Content-Disposition: attachment; filename="munymo-qr-CODE.svg|png"` header. `robots.txt` already disallows `/api/`.
- **Stability:** same code in, same image out, for ever. Responses are `Cache-Control: public, max-age=31536000, immutable`.

### D4. The code never changes

- No regenerate procedure is built. `getOrCreateMemberCode` only ever inserts when no row exists.
- If a code is abused, the admin **suspends** it (existing `referral.suspend`); scans then land on the home page with no credit. It is never replaced automatically. A suspended member sees a short "paused" message instead of the QR.
- Code format stays the existing one: 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I), produced by the existing `generateReferralCode()` with `crypto.randomBytes`. About a trillion combinations; random, so it reveals nothing about the member (no email, no user id, no sequence).

### D5. Rate limiting: no new limiter

There is no rate-limit middleware in the app today and this feature does not need one: the get-or-create call is idempotent and signed-in only, the QR images are static and cached for a year (Cloudflare absorbs repeats), and scans are already deduplicated per device per hour. Honest caveat for Paul: scan counts are a vanity number and can be inflated by someone determined (the device fingerprint is IP + browser). That is acceptable **only while credit is just a count**. Before any reward is ever attached to referrals, the rule must tighten (for example a signup only counts once the referred player finishes a first game). Recorded here so it is not forgotten.

---

## Schema change — REQUIRES PAUL'S WRITTEN APPROVAL

`drizzle/schema.ts`, `referralCodes`, add after `ownerId`:

```ts
  // Set only on a member's PERSONAL referral code (one per member, never
  // changes once issued). NULL for merch-batch codes. Unique, so the database
  // itself guarantees one personal code per member.
  memberUserId: int("memberUserId").unique(),
```

Also update the table's doc comment: a row is now "one per physical merch item **or** one per member (personal code)".

Expected generated migration (`drizzle/0023_*.sql`, file name is auto-generated):

```sql
ALTER TABLE `referral_codes` ADD `memberUserId` int;
ALTER TABLE `referral_codes` ADD CONSTRAINT `referral_codes_memberUserId_unique` UNIQUE(`memberUserId`);
```

Plain language for Paul: this adds one empty slot to each existing referral-code row and a rule that no two rows may hold the same member number in that slot. Existing rows are untouched (their slot stays empty), no data is moved or removed.

**How it is applied:** after Paul approves, the implementer commits the `schema.ts` edit locally (not pushed). Paul runs `scripts/apply-migration.sh` in Terminal from the repo folder and waits for `MIGRATION DONE`. The implementer checks the generated SQL matches the two lines above **exactly** (if drizzle generates anything else, such as a MODIFY, DROP or a change to another table, stop and tell Paul), commits the generated `drizzle/0023_*.sql` and `drizzle/meta/*` files, and only then pushes the code.

No other table changes. `referral_events` is unchanged.

---

## What the member sees (`/profile`)

New section **"Invite Friends"** in `client/src/pages/PlayerProfile.tsx`, placed between "Account Settings" and "Membership Tier", using the page's existing `Section` wrapper and card styling (`rounded-2xl p-5`, `var(--color-surface)`, `var(--color-border)`).

Build it as a new component `client/src/components/ReferralQrCard.tsx` and render it inside the section, so the MunyIQ card and merch page can reuse the pieces later.

Contents, top to bottom (mobile-first, one column; on `md` and up the QR sits left and the text right):

1. **QR image** on a white tile with 12px padding and rounded corners: `<img src="/api/referral/qr/CODE.svg" width="200" height="200" alt="Your personal Munymo QR code">`.
2. **Explanation** (US English, exact copy):
   > **Your personal QR code**
   > This code is yours and never changes. When a friend scans it, they land on Munymo, and if they join within 30 days they count as your invite. Save it, share it, or show it on your phone.
3. **The link in text** with a copy button: `munymo.com/r/CODE` (copies the full `https://munymo.com/r/CODE`; show "Copied" for 2 seconds; use the same toast/inline pattern the page already uses).
4. **Buttons:** "Download PNG" (`/api/referral/qr/CODE.png?download=1`) and "Download SVG (for print)" (`/api/referral/qr/CODE.svg?download=1`), plain `<a download>` links styled as the page's secondary buttons. On devices where `navigator.share` exists, also a "Share link" button that shares the URL with the text "Play Munymo with me".
5. **Counts:** two small figures, "Scans" and "Friends joined", from `totalScans` and `totalSignups`. When both are zero show the figures as 0 with no extra message.
6. **Footnote** (small, muted): "We only show you totals. We never show who scanned or joined."

States:
- Loading: a 200x200 neutral placeholder block, no layout jump.
- Error: "Could not load your QR code. Refresh to try again." No broken image.
- Suspended code: no QR, no buttons; text "Your invite code is paused. Contact us if you think this is a mistake." linking to `/feedback`.

Copy rules: no mention of MunyIQ, cards, merchandise, rewards, prizes or points (public copy rule 2026-10-02; nothing is promised until it exists). No member name, email or id appears in the URL, the file name or the image.

---

## Server changes

### `server/referral.ts`

1. Export pure helpers (unit tested):
   - `REFERRAL_BASE_URL = "https://munymo.com"`.
   - `isValidReferralCode(code: string): boolean` — `/^[A-HJ-NP-Z2-9]{8}$/` after upper-casing. (Used by the QR endpoints only; the scan route keeps accepting whatever is in the table, since admin-made codes are the same format anyway.)
   - `buildReferralUrl(code)` — `${REFERRAL_BASE_URL}/r/${code.toUpperCase()}`.
   - `isLinkPreviewBot(userAgent: string | undefined): boolean` — true for a missing user agent or one matching (case-insensitive) `bot|crawler|spider|facebookexternalhit|whatsapp|slack|telegram|discord|twitter|linkedin|skype|preview|embedly|curl|wget|headless`.
   - `renderReferralQrSvg(code): Promise<string>` — `QRCode.toString(buildReferralUrl(code), { type: "svg", errorCorrectionLevel: "Q", margin: 4, color: { dark: "#000000", light: "#ffffff" } })`.
   - `renderReferralQrPng(code): Promise<Buffer>` — `QRCode.toBuffer(buildReferralUrl(code), { type: "png", errorCorrectionLevel: "Q", margin: 4, width: 2048, color: {...same} })`.
   - `decideAttribution(input): { ok: true } | { ok: false; reason: string }` — the pure decision used by `attributeSignup` (see below), so the rules are testable without a database (tests run with DB env blanked).
2. `getOrCreateMemberCode(userId: number)`:
   - Select from `referralCodes` where `memberUserId = userId`. If found, return it.
   - Otherwise up to 5 attempts: `generateReferralCode()`, insert `{ code, merchType: "other", ownerId: userId, memberUserId: userId, status: "active", enrolledAt: new Date() }`.
   - On an insert error, re-select by `memberUserId`. If a row is now there (another tab won the race), return it. If not (the random code collided with an existing code), try again with a new code.
   - After 5 failures throw. Never update or delete an existing personal row.
3. `GET /r/:code` changes:
   - If `isLinkPreviewBot(req.headers["user-agent"])`: redirect to `/` with no scan row and no cookie.
   - When a recent scan from this device exists (the dedup branch), select its `referralCookie` too and set the cookie to **that stored value** instead of a new one, so attribution can still find the scan row (gap 3). If the stored value is null, fall back to the new value.
   - Counter: `.set({ totalScans: sql\`${referralCodes.totalScans} + 1\` })` (gap 4).
   - Add `res.setHeader("Cache-Control", "no-store")` before every redirect in this route so no proxy caches a redirect that carries a cookie.
4. New routes inside `registerReferralRoutes` (it is already registered in `server/_core/index.ts` before the tRPC and static handlers, so no change there):
   - `GET /api/referral/qr/:file` where `:file` is `CODE.svg` or `CODE.png`. Split on the last dot; if the extension is not `svg`/`png` or `isValidReferralCode` fails, respond 404 plain text. Otherwise render, set `Content-Type` (`image/svg+xml; charset=utf-8` or `image/png`), `Cache-Control: public, max-age=31536000, immutable`, `X-Robots-Tag: noindex`, and when `req.query.download === "1"` set `Content-Disposition: attachment; filename="munymo-qr-CODE.ext"`. Wrap in try/catch and return 500 plain text on failure.

### `server/referralRouter.ts`

1. New `myPersonalCode: protectedProcedure.query` — calls `getOrCreateMemberCode(ctx.user.id)` and returns `{ code, url: buildReferralUrl(code), status, totalScans, totalSignups }`. (A query, not a mutation: it is idempotent, and a query avoids the double-fire a mount-time mutation gets under React strict mode.) Returns nothing that identifies anyone else.
2. `attributeSignup` — replace the inline checks with `decideAttribution`, keeping the existing order and return shape (`{ ok: false, reason }`), and add:
   - **Self-referral:** `referral.ownerId === ctx.user.id` → `{ ok: false, reason: "Self-referral" }` (gap 1).
   - **New accounts only:** `ctx.user.createdAt < scanEvent.createdAt` → `{ ok: false, reason: "Account predates scan" }` (gap 2). Both timestamps are written by the database clock, so no skew allowance is needed.
   - Counter: `totalSignups: sql\`${referralCodes.totalSignups} + 1\``.
   `decideAttribution` input: `{ alreadyAttributed: boolean; code: { status; ownerId } | null; scan: { createdAt: Date } | null; user: { id: number; createdAt: Date } }`. Order of checks: already attributed, code missing or not active, self-referral, no scan in window, account predates scan.
   The client already clears the cookie whatever the answer (`onSettled`), so no client change is needed in `ReferralAttribution.tsx`.
3. `claim` — if `referral.memberUserId !== null`, reject with `FORBIDDEN` "This is a member's personal code and cannot be enrolled." (It already has an owner so the existing CONFLICT path would catch it; this makes the reason explicit and protects against a future bug.)
4. `myStats` and `listAll` — add `memberUserId` to the selected fields so later UI can label a code "Personal". No behavior change.
5. `unsuspend` — unchanged, but see erasure below.

### `server/db.ts`

In `eraseUserPersonalData(userId)`, after the existing deletes, add: set `status = "suspended"` and append nothing else on every `referral_codes` row where `ownerId = userId` (gap 6). The row and its `memberUserId` are kept: the id is a bare number that points at an already-scrubbed row, and keeping it stops the code ever being issued to anyone else. Printed copies of that QR then simply open the home page. Deactivation (reversible) does **not** suspend the code.

### `client/public/robots.txt`

Add `Disallow: /r/` under the existing disallows, so search crawlers do not follow referral links and inflate scans. (`/r/` only ever redirects to `/`, so nothing indexable is lost.)

### `client/src/pages/legal/PrivacyPolicy.tsx` — section 5, **wording needs Paul's approval**

Add one paragraph after the session-cookie paragraph:

> If you arrive through a member's invite link or QR code, we set one further first-party cookie that remembers which invite brought you, for up to 30 days, so that member can be credited if you join. It holds only the invite code and the time of your visit. The inviting member sees a total count, never who you are.

Update the policy's "last updated" date if the page shows one.

---

## Files touched (complete list)

| File | Change |
|---|---|
| `drizzle/schema.ts` | `memberUserId` column + comment (approval required) |
| `drizzle/0023_*.sql`, `drizzle/meta/*` | generated by Paul's run of `scripts/apply-migration.sh`, committed |
| `package.json`, `pnpm-lock.yaml` | `qrcode`, `@types/qrcode` |
| `server/referral.ts` | helpers, `getOrCreateMemberCode`, scan-route fixes, QR image routes |
| `server/referralRouter.ts` | `myPersonalCode`, hardened `attributeSignup`, `claim` guard, extra select fields |
| `server/db.ts` | erasure suspends the member's codes |
| `server/referral.test.ts` (new) | tests below |
| `client/src/components/ReferralQrCard.tsx` (new) | the card |
| `client/src/pages/PlayerProfile.tsx` | "Invite Friends" section |
| `client/public/robots.txt` | `Disallow: /r/` |
| `client/src/pages/legal/PrivacyPolicy.tsx` | referral cookie sentence |
| `client/src/dash/Dashboard.tsx` | tile hint "enrolled by an owner" becomes "active, personal and merch" |
| `references/munymo-handover-v2.md` | see Handover |

Not touched: `server/_core/index.ts`, `server/_core/context.ts`, `client/src/components/ReferralAttribution.tsx`, `client/src/App.tsx`.

---

## Tests (`server/referral.test.ts`, new, no database needed)

1. `generateReferralCode` returns 8 characters, all from the allowed alphabet; 1,000 calls give no `0`, `O`, `1` or `I`.
2. `isValidReferralCode`: accepts `X7K2M9PQ`; rejects lower-length, 9 characters, `X7K2M9P0`, `../../etc`, empty string, a code with a dot or slash.
3. `buildReferralUrl("x7k2m9pq")` is exactly `https://munymo.com/r/X7K2M9PQ`, and contains no `@`, no digits-only id segment, no query string.
4. `renderReferralQrSvg`: starts with `<svg`, contains `#000000` and `#ffffff`; two calls with the same code return identical strings (stability); different codes differ.
5. `renderReferralQrPng`: first 8 bytes are the PNG signature; width and height read from the IHDR chunk are both 2048; two calls with the same code return identical buffers.
6. Round trip (guards the whole point of the feature): decode the PNG and confirm it reads back as `https://munymo.com/r/X7K2M9PQ`. Use `jsqr` + `pngjs` as dev dependencies for this one test; if adding them proves awkward, drop this test and rely on the phone scan in Verification, but say so in the commit message.
7. `isLinkPreviewBot`: true for `WhatsApp/2.23`, `facebookexternalhit/1.1`, `Slackbot-LinkExpanding 1.0`, `Googlebot/2.1`, `undefined`; false for a current iPhone Safari and an Android Chrome user-agent string.
8. `decideAttribution`, one case each: already attributed; code null; code suspended; self-referral (owner id equals user id); no scan; account created one second before the scan (rejected); account created one second after the scan (accepted); account created at the same second (accepted).
9. Erasure guard: extend the existing erasure tests in `server/munymo.test.ts` only if they can assert the new suspension step without a database; otherwise leave them and cover it by code review.

`npx tsc --noEmit` and `pnpm test` must pass before pushing. Never run tests in a shell that has sourced `.env` (2026-10-02 incident).

---

## Acceptance criteria

1. A signed-in member opening `/profile` sees the Invite Friends section with a QR code, without pressing anything. Reloading, signing out and in, or opening it on another device shows the **same** code.
2. Opening `/profile` in two tabs at once for a brand-new member yields one `referral_codes` row for that member, not two.
3. Scanning the QR with a phone camera opens `https://munymo.com/r/CODE` and lands on the landing page.
4. A new visitor who scans and then signs up within 30 days raises the member's "Friends joined" by exactly one, once.
5. The member scanning their own code and signing in raises nothing under "Friends joined".
6. An existing member scanning another member's code and signing in raises nothing under "Friends joined".
7. A visitor who scans twice within an hour and then signs up is still attributed.
8. "Download PNG" saves a 2048x2048 PNG; "Download SVG" saves an SVG; both scan correctly; file names are `munymo-qr-CODE.png` / `.svg`.
9. Nothing in the URL, the image or the file name contains an email address, a name or a user id.
10. `/api/referral/qr/anything-invalid.png` returns 404. The endpoint cannot be made to encode any URL other than `https://munymo.com/r/<valid code>`.
11. A suspended personal code shows the "paused" message, and its scans land on the home page with no cookie.
12. Existing merch codes still scan, claim and attribute exactly as before.
13. No procedure or route exists that changes a personal code.
14. The QR is black on white in both light and dark themes, and the section fits a 375px-wide phone with no horizontal scroll.

---

## Order of operations

1. Paul approves the schema change and the privacy-policy sentence in writing.
2. Implementer: `pnpm add qrcode`, `pnpm add -D @types/qrcode` (+ `jsqr`, `pngjs` dev if doing test 6). Edit `drizzle/schema.ts`. Commit locally, do not push.
3. Paul runs `scripts/apply-migration.sh`. Implementer checks the generated SQL is exactly the two expected statements and commits the generated files.
4. Server: helpers and tests first (`server/referral.ts`, `server/referral.test.ts`), then scan-route fixes, QR routes, router changes, erasure change.
5. Client: `ReferralQrCard.tsx`, the `/profile` section, robots.txt, privacy sentence, dashboard tile hint.
6. `npx tsc --noEmit`, `pnpm test`, `pnpm build`.
7. Handover update in the same commit as the feature (below).
8. Fable reviews the diff. Then pull-merge and push to `main` (Railway deploys automatically). Do not push while a curation run is in flight.

---

## Verification after deploy

Signed-in pages cannot be checked locally (the local Clerk key is production-only), so these are done on the live site.

1. Paul opens `munymo.com/profile` on his phone: the section appears, QR visible on a white tile, counts show 0 / 0.
2. Paul scans the QR from a second device (or a friend's phone) in a private window: lands on the landing page. Back on `/profile`, after a refresh, Scans shows 1.
3. Scan again from the same second device straight away: Scans stays at 1 (one per device per hour).
4. Paste the link into a WhatsApp or iMessage chat and wait for the preview: Scans does not rise.
5. Download PNG and SVG on the phone and on the Mac; open both; scan each off the screen.
6. Open `https://munymo.com/api/referral/qr/NOTACODE.png`: 404.
7. Self-referral: Paul signs out, scans his own code, signs back in: "Friends joined" stays 0.
8. Full signup attribution needs a genuinely new account; verify with the next real tester signup, or by Paul creating one throwaway account through the QR and then deleting it from `/profile` (which also proves the erasure path still works).
9. Print test before any merch order: print the SVG at mug size (about 3 cm) and scan it from arm's length.

---

## Handover (`references/munymo-handover-v2.md`, same commit)

- **Section 4 table:** new row "Member personal referral QR code" with status, date, files, the gaps fixed in the shared pipeline, the migration number, and what was and was not verified in a browser.
- **Section 6** (`referral_codes`): add `memberUserId`.
- **Section 8** (`referral`): add `referral.myPersonalCode`; note `attributeSignup` now rejects self-referral and pre-existing accounts.
- **Section 22:** retitle "Referral / QR System"; describe personal codes, the QR image endpoints, the never-changes rule, suspension on erasure, and that credit is a count only.
- **Section 26 to-do table:** add "Before any referral reward: tighten what counts as a signup (first completed game)".

---

## Not built now, and why the design does not block it

- **MunyIQ digital card:** the card renderer calls `getOrCreateMemberCode(userId)` and embeds `renderReferralQrSvg(code)`. Same code, same image.
- **Merch order page:** because the server can produce any member's QR from their account, the order page should **attach the member's QR automatically** rather than ask them to upload a file; an upload field is only needed if ordering happens on a third-party print site, and for that case the downloadable SVG/PNG from `/profile` is exactly the file they would upload. Nothing extra is required either way. If a merch type ever needs its own scan count (mug versus card), that is a later additive change (for example a `?s=mug` marker on the URL recorded on the scan event); the member's code itself still never changes.
- **Rewards:** `referral_events` already holds one `signup` row per referred user with the referrer's id, so a reward can be computed later from history. Tighten the rules first (D5).
- **"Invited by" banner on the landing page:** deliberately left out; showing a member's display name to strangers is a privacy choice the member has not been asked to make.

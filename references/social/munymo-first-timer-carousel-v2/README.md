# Munymo: A First-Timer's Guide — Portrait Carousel v2

An 11-page, 4:5 portrait social carousel that explains Munymo to someone who has never played and shows them how to get the most from the daily game. It uses the real Munymo logo and real product screenshots, and it is sized for Instagram and Reddit.

This is the second portrait version. The screenshots now run full-bleed, and the commentary sits in a solid cream annotation panel at the bottom, so the product UI stays readable at feed size instead of being reduced to a thumbnail. The same content is also available as an animated MP4 in which the annotation rows appear one point at a time. v2 supersedes the earlier `munymo-first-timer-carousel` export; v1 remains in the repo for history.

The carousel is a December 2026 snapshot. Product details can change; check the app or the repo before reposting a later version.

## Files

| File | What it is |
| --- | --- |
| `01-cover.png` … `11-start-today.png` | The 11 pages, in posting order. 1080 × 1350 px (4:5). |
| `munymo-first-timer-guide-carousel-v2.pdf` | All 11 pages in one 11-page PDF, 7.2 × 9 in pages. |
| `contact-sheet.png` | A single overview of all 11 pages. |
| `munymo-first-timer-guide-portrait-v2.mp4` | The animated version: 71.8 seconds, 1080 × 1350, H.264, 30 fps, no audio. |

## The 11 pages

1. **Cover — Your first five minutes on Munymo.** The hook: a first-time player's guide to the daily market game.
2. **What is Munymo?** Two NASDAQ companies, one pick, about five minutes a day. Free, no money at risk, built to teach.
3. **The five-minute game.** The five steps: gut pick, read the research, name your reason, final pick and confidence, reading check.
4. **How you're scored.** The 40/25/20/15 split and the confidence table (Toss-up 14/14, Leaning 18/10, Confident 20/4).
5. **What happens after the close.** Results after the 4 PM New York close, with a real VZ vs TMUS example and the four things a result shows.
6. **Learn while you play.** 32 free lessons across Levels 100–500, plus Lesson of the Day, spaced review and the Hindsight Spotlight.
7. **Play with everyone.** Monthly seasons, the all-time average and the Coin Flip bot, with the December 2026 leaderboard.
8. **Five habits of good players.** Gut first, name a real reason, be honest about confidence, do the reading check properly, read the debrief.
9. **Your first week.** One small action a day for the first five days.
10. **Join the founding beta.** Create an account, install the app, turn on notifications, share your QR and send feedback. Founding members get their first year of membership free at launch.
11. **Start today.** Play at munymo.com; free, five minutes, no account needed to start.

## Design

Each content page is built around a full-width, full-bleed app screenshot. The commentary is kept in a solid cream panel at the bottom with a 4 px emerald top border, a small Munymo logo and a numbered list. The panel is deliberately below the part of the screenshot the page is talking about, so it never covers the focus of the screen. On pages where the app header is cropped out, a branded cream top band carries the logo and the page number.

The static PNGs are the final holds: every annotation is visible at once. The MP4 is the animated version: the panel slides up solidly, then the numbered rows appear one at a time, with a final hold long enough to read them. The animated version is useful as a Reddit video post or an Instagram feed video; the PNG carousel remains the crisp, swipeable format.

The pages use the Munymo palette — deep green `#002000`, emerald `#009050` and warm off-white `#F4F5F2` — with Syne headings and Plus Jakarta Sans body text. The logo and screenshots are the real product assets, not reconstructions.

## Posting notes

**Instagram.** Upload the 11 PNGs in numeric order as a carousel. 4:5 is Instagram's tallest portrait post format, so the pages fill more of the feed than a square post. Keep the cover first and the "Start today" page last. The MP4 can be posted separately as a 4:5 feed video, but the PNG carousel is the primary format because it stays sharp when someone zooms in.

Suggested caption:

> Your first five minutes on Munymo. Two companies, one pick, about five minutes a day. Swipe through the five-step game, the scoring, the first-week plan and how to join the founding beta. Free to play at munymo.com. Not investment advice.

**Reddit.** Upload the images as a gallery, share the PDF for a single-file version, or use the MP4 as a video post. The contact sheet works as a preview. Suggested title:

> A first-timer's guide to Munymo — the free daily stock-prediction game (11-page carousel)

Check the subreddit's self-promotion and image-post rules before posting; the game is free and there is no money at risk, but the post should still be framed as a guide, not investment advice.

## Code version

The `code/` folder is a standalone HTML/CSS/JS version for editing in code view. Open `code/index.html` directly in a browser, or run `python3 -m http.server` in that folder; there is no build step. It includes all 11 pages, the real assets, navigation, and a "Play annotations" control. See `code/README.md` for the file map and editing guide; `code/build_v2.py` is an optional generator for the PNG, PDF and MP4 exports.

![Code view preview](code/preview-desktop.png)

## Editable version

This folder holds the final social exports. The editable 16:9 presentation version is maintained separately as a Manus Slides deck; these portrait pages and the MP4 are the social export of the same content and brand system. The earlier v1 portrait carousel is kept in `../munymo-first-timer-carousel/` for history, but v2 is the recommended social version.

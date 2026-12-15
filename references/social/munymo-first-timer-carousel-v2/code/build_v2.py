#!/usr/bin/env python3
"""Munymo first-timer portrait v2: full-bleed screenshots + annotation panels."""
import argparse
import os
import re
import shutil
import subprocess
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
OUT = ROOT / "out"
SCENES = ROOT / "scenes"
VIDEO = ROOT / "video"
CHROMIUM = os.environ.get("CHROMIUM", "/usr/bin/chromium")
for d in (OUT, SCENES, VIDEO):
    d.mkdir(exist_ok=True)

# ---------------------------------------------------------------- helpers

def icon(name: str) -> str:
    svg = (ASSETS / "icons" / f"{name}.svg").read_text()
    svg = re.sub(r"<!--.*?-->", "", svg, flags=re.S)
    svg = svg.replace('width="24"', 'width="100%"').replace('height="24"', 'height="100%"')
    return f'<div class="icon">{svg.strip()}</div>'


def ann(n: int, label: str, body: str) -> str:
    return (
        f'<div class="ann" style="--i:{n-1}">'
        f'<div class="num">{n}</div>'
        f'<div class="ann-text"><div class="ann-label">{label}</div>'
        f'<div class="ann-body">{body}</div></div></div>'
    )


def marker(n, x: float, y: float) -> str:
    return (
        f'<div class="marker" style="left:{x}%;top:{y}%;--i:{n-1}">{n}</div>'
    )


def panel(kicker: str, title: str, body: str, h: int = 560, cls: str = "", logo: bool = True) -> str:
    logo_html = '<img class="panel-logo" src="../assets/munymo-logo.png" alt="Munymo">' if logo else ''
    return (
        f'<div class="panel {cls}" style="--panel-h:{h}px;">'
        f'{logo_html}'
        f'<div class="kicker">{kicker}</div>'
        f'<div class="title">{title}</div>'
        f'{body}</div>'
    )


def score_strip() -> str:
    items = [
        ("40", "The call", "Did your company beat the other?"),
        ("25", "Your reason", "One of Mo's four metrics, correctly applied."),
        ("20", "Confidence", "Toss-up, Leaning or Confident."),
        ("15", "Reading check", "One comparative question. No timer."),
    ]
    cells = "".join(
        f'<div class="score-chip" style="--i:{i}"><div class="score-num">{n}</div>'
        f'<div class="score-label">{label}</div><div class="score-body">{body}</div></div>'
        for i, (n, label, body) in enumerate(items)
    )
    return f'<div class="score-strip">{cells}</div>'


def confidence_table() -> str:
    return '''
    <table class="mini-table">
      <thead><tr><th>Confidence</th><th>If right</th><th>If wrong</th><th>What it means</th></tr></thead>
      <tbody>
        <tr class="highlight" style="--i:0"><td><strong>Toss-up</strong></td><td><strong>14</strong></td><td><strong>14</strong></td><td>No penalty for honesty</td></tr>
        <tr style="--i:1"><td><strong>Leaning</strong></td><td>18</td><td>10</td><td>A modest edge</td></tr>
        <tr style="--i:2"><td><strong>Confident</strong></td><td>20</td><td>4</td><td>Big reward, big penalty</td></tr>
      </tbody>
    </table>'''


def result_cards() -> str:
    items = [
        ("gauge", "Your score", "Out of 100, with all four parts broken down."),
        ("flame", "Your streaks", "Playing, correct-prediction and losing streaks."),
        ("users", "The community", "How the crowd split, with raw player counts."),
        ("lightbulb", "The debrief", "Mo's Four Metrics and the Hindsight Spotlight."),
    ]
    cards = "".join(
        f'<div class="result-card" style="--i:{i}"><div class="result-head">{icon(ic)}'
        f'<div class="result-title">{title}</div></div>'
        f'<div class="result-body">{body}</div></div>'
        for i, (ic, title, body) in enumerate(items)
    )
    return f'<div class="result-grid">{cards}</div>'


def level_list() -> str:
    items = [
        ("100", "How the market works", "6 lessons"),
        ("200", "Today's setup: what moves a stock in one day", "7 lessons"),
        ("300", "The company underneath", "7 lessons"),
        ("400", "The street: who else is in this trade", "6 lessons"),
        ("500", "The combined picture", "6 lessons"),
    ]
    rows = "".join(
        f'<div class="level-row" style="--i:{i}"><div class="level-badge">{n}</div>'
        f'<div class="level-title">{title}</div><div class="level-count">{count}</div></div>'
        for i, (n, title, count) in enumerate(items)
    )
    features = "".join(
        f'<div class="feature-chip" style="--i:{i}">{icon(ic)}<span>{label}</span></div>'
        for i, (ic, label) in enumerate([
            ("calendar-check", "Lesson of the day"),
            ("repeat", "Spaced review"),
            ("sparkles", "Hindsight Spotlight"),
        ])
    )
    return (
        f'<div class="level-intro">32 free lessons · Levels 100–500</div>'
        f'<div class="level-list">{rows}</div><div class="feature-row">{features}</div>'
    )


def leaderboard_panel() -> str:
    facts = [
        ("calendar-days", "Monthly seasons", "Ranked by total points. Resets on the 1st."),
        ("chart-line", "All-time average", "Your average score after 10 games."),
        ("dices", "Coin Flip bot", "Picks at random. Always Toss-up."),
    ]
    rows = "".join(
        f'<div class="fact-row" style="--i:{i}"><div class="fact-icon">{icon(ic)}</div>'
        f'<div><div class="fact-title">{title}</div><div class="fact-body">{body}</div></div></div>'
        for i, (ic, title, body) in enumerate(facts)
    )
    snapshot = (
        '<div class="snapshot"><span class="snapshot-label">DECEMBER 2026</span>'
        '<span><strong>Coin Flip</strong> 451</span><span><strong>pauljkwa</strong> 378</span>'
        '<span><strong>Martin T</strong> 246</span></div>'
    )
    return f'{rows}{snapshot}'


def timeline(rows, label_cls="timeline-badge") -> str:
    out = []
    for i, (badge, title, body) in enumerate(rows):
        out.append(
            f'<div class="timeline-row" style="--i:{i}"><div class="{label_cls}">{badge}</div>'
            f'<div><div class="timeline-title">{title}</div><div class="timeline-body">{body}</div></div></div>'
        )
    return "".join(out)


def actions() -> str:
    items = [
        ("user-plus", "Create a free account", "Locks in your picks, score, streaks and leaderboard place."),
        ("smartphone", "Install the app", "Add Munymo to your home screen on iPhone or Android."),
        ("bell", "Turn on notifications", "Get a nudge before the lock and a ping when results land."),
        ("qr-code", "Share your QR", "Your personal code is on your profile. Send it to a friend."),
        ("message-square", "Send feedback", "Tell us what confused you at feedback@munymo.com."),
    ]
    out = []
    for i, (ic, title, body) in enumerate(items):
        out.append(
            f'<div class="timeline-row" style="--i:{i}"><div class="action-icon">{icon(ic)}</div>'
            f'<div><div class="timeline-title">{title}</div><div class="timeline-body">{body}</div></div></div>'
        )
    return "".join(out)


def banner(text: str) -> str:
    return f'<div class="banner">{text}</div>'


# ---------------------------------------------------------------- scene data

PAGES = []

# 1 — cover
PAGES.append(dict(
    num=1, slug="cover", layout="cover", screen="home", pos="50% 0%",
    duration=5.2, panel_h=0,
    markers=[], panel="",
    kicker="A FIRST-TIME PLAYER'S GUIDE",
    title="Your first five<br>minutes on Munymo",
    subtitle="Two companies. One pick. About five minutes a day.",
    meta="11 pages · December 2026 · munymo.com",
    swipe="Swipe for more →",
))

# 2 — what is
PAGES.append(dict(
    num=2, slug="what-is", layout="content", screen="home", pos="50% 10%", top_fade=True, fade_h=170,
    duration=5.4, panel_h=560,
    markers=[],
    panel=panel(
        "02 · WHAT IS MUNYMO?",
        "Two companies.<br>One pick.",
        ann(1, "Two NASDAQ companies", "Each US trading day pairs two companies. Pick the one you think will do better.")
        + ann(2, "Free, no money at risk", "It's a game, not investing. No stakes, no tips, no investment advice.")
        + ann(3, "Built to teach", "Every round asks you to read, reason and decide — the skill behind better decisions."),
        h=560,
    ) + '<div class="panel-note">Free to play · No account needed to start</div>',
))

# 3 — five-minute game
PAGES.append(dict(
    num=3, slug="five-minute-game", layout="content", screen="step2", pos="50% 86%", top_fade=True, fade_h=180,
    duration=7.2, panel_h=560,
    markers=[],
    panel=panel(
        "03 · THE FIVE-MINUTE GAME",
        "One round,<br>five steps.",
        ann(1, "Gut pick", "Pick before you read anything.")
        + ann(2, "Read the research", "Mo lays out the long game and the game-day setup.")
        + ann(3, "Name your reason", "Choose one of Mo's four metrics.")
        + ann(4, "Final pick + confidence", "Stay or switch, then say Toss-up, Leaning or Confident.")
        + ann(5, "Reading check", "One comparative question. No timer, one try."),
        h=560, cls="compact",
    ),
))

# 4 — scoring
PAGES.append(dict(
    num=4, slug="scoring", layout="content", screen="step4", pos="50% 20%",
    duration=6.8, panel_h=620,
    markers=[],
    panel=panel(
        "04 · HOW YOU'RE SCORED",
        "Every round is<br>100 points.",
        score_strip()
        + '<div class="table-caption">How confidence changes the call</div>'
        + confidence_table(),
        h=620,
    ),
))

# 5 — after the close
PAGES.append(dict(
    num=5, slug="after-the-close", layout="content", screen="result", pos="50% 45%",
    duration=6.4, panel_h=600,
    markers=[],
    panel=panel(
        "05 · AFTER THE CLOSE",
        "The result,<br>explained.",
        '<div class="example-strip"><span>VZ BEAT TMUS · 2.10% MARGIN</span><span>COMMUNICATION SERVICES</span></div>'
        + result_cards(),
        h=600,
    ),
))

# 6 — learn
PAGES.append(dict(
    num=6, slug="learn", layout="content", screen="learning", pos="50% 10%", top_fade=True,
    duration=7.6, panel_h=560,
    markers=[],
    panel=panel(
        "06 · LEARN WHILE YOU PLAY",
        "Every round<br>is a lesson.",
        level_list(),
        h=560, cls="learn-panel",
    ),
))

# 7 — leaderboard
PAGES.append(dict(
    num=7, slug="leaderboard", layout="content", screen="leaderboard", pos="50% 90%", top_fade=True, fade_h=380,
    duration=6.2, panel_h=560,
    markers=[],
    panel=panel(
        "07 · PLAY WITH EVERYONE",
        "Monthly seasons.<br>One bot to beat.",
        leaderboard_panel(),
        h=560,
    ),
))

# 8 — habits
PAGES.append(dict(
    num=8, slug="habits", layout="content", screen="step5", pos="50% 18%", top_fade=True,
    duration=7.4, panel_h=600,
    markers=[],
    panel=panel(
        "08 · FIVE HABITS",
        "Five habits that matter<br>more than a hot streak.",
        ann(1, "Gut first, research second.", "Your instinct is the starting point, not the answer.")
        + ann(2, "Name a real reason.", "Pick one of Mo's four metrics and the company it favors.")
        + ann(3, "Be honest about confidence.", "Toss-up never loses points. Only claim an edge you can defend.")
        + ann(4, "Do the reading check properly.", "It's untimed and worth 15 points. Read both columns.")
        + ann(5, "Read the debrief.", "The Hindsight Spotlight shows what you missed while it's fresh."),
        h=600, cls="compact",
    ),
))

# 9 — first week
PAGES.append(dict(
    num=9, slug="first-week", layout="content", screen="practice", pos="50% 35%", top_fade=True, fade_h=230,
    duration=7.2, panel_h=560,
    markers=[],
    panel=panel(
        "09 · YOUR FIRST WEEK",
        "One small<br>action a day.",
        timeline([
            ("DAY 1", "Play today's matchup", "No account needed. Finish all five steps."),
            ("DAY 2", "Install Munymo", "Add it to your home screen and turn on result notifications."),
            ("DAY 3", "Try a past matchup", "Practice is scored instantly and never touches your streak."),
            ("DAY 4", "Read one lesson", "Start with Level 100 or the lesson of the day."),
            ("DAY 5", "Invite a friend", "Share your personal QR from your profile and compare notes."),
        ])
        + banner("The goal of week one is not a high score. It's a habit."),
        h=560, cls="timeline-panel",
    ),
))

# 10 — join
PAGES.append(dict(
    num=10, slug="join", layout="content", screen="done", pos="50% 50%", top_fade=True,
    duration=7.2, panel_h=560,
    markers=[],
    panel=panel(
        "10 · JOIN THE FOUNDING BETA",
        "Get the most<br>from the beta.",
        actions() + banner("Founding members get their first year of membership free at launch."),
        h=560, cls="timeline-panel",
    ),
))

# 11 — closing
PAGES.append(dict(
    num=11, slug="start-today", layout="closing", screen="home", pos="50% 0%",
    duration=5.2, panel_h=0,
    markers=[], panel="",
    kicker="READY WHEN YOU ARE",
    title="Start today",
    subtitle="Play today's matchup at munymo.com.",
    body="Free, five minutes, and no account needed to start.",
    footer="munymo.com · © 2026 Munymo",
))

# ---------------------------------------------------------------- html

CSS = r'''
@font-face { font-family: 'Syne'; src: url('../assets/fonts/Syne.ttf') format('truetype'); font-weight: 400 800; }
@font-face { font-family: 'Plus Jakarta Sans'; src: url('../assets/fonts/PlusJakartaSans.ttf') format('truetype'); font-weight: 200 800; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1080px; height: 1350px; background: #F4F5F2; }
body { font-family: 'Plus Jakarta Sans', sans-serif; color: #1A1C1A; -webkit-font-smoothing: antialiased; }
.page { position: relative; width: 1080px; height: 1350px; overflow: hidden; background: #F4F5F2; }
.screen { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(244,245,242,0) 0%, rgba(244,245,242,0) 42%, rgba(244,245,242,.78) 52%, #F4F5F2 62%, #F4F5F2 100%); }
.brand { position: absolute; left: 54px; top: 44px; z-index: 10; background: rgba(244,245,242,.95); border: 1px solid rgba(0,32,0,.08); border-radius: 999px; padding: 9px 17px; box-shadow: 0 8px 24px rgba(0,32,0,.08); }
.brand img { display: block; width: 150px; height: auto; }
.panel-logo { position: absolute; top: 56px; right: 64px; width: 112px; height: auto; opacity: .92; }
.top-fade { position: absolute; top: 0; left: 0; right: 0; height: var(--fade-h, 190px); z-index: 7; background: #F4F5F2; }
.top-logo { position: absolute; left: 54px; top: 44px; z-index: 10; width: 160px; height: auto; }
.page-pill { position: absolute; right: 54px; top: 44px; z-index: 10; background: #002000; color: #F4F5F2; border-radius: 999px; padding: 11px 17px; font-size: 15px; font-weight: 700; letter-spacing: 1.2px; }
.panel { position: absolute; left: 0; right: 0; bottom: 0; height: var(--panel-h); padding: 58px 64px 40px; background: #F4F5F2; border-top: 4px solid #009050; box-shadow: 0 -18px 40px rgba(0,32,0,.10); }
.kicker { font-size: 17px; font-weight: 800; letter-spacing: 2.6px; color: #007E46; text-transform: uppercase; margin-bottom: 12px; }
.title { font-family: 'Syne', sans-serif; font-size: 56px; line-height: 1.03; font-weight: 700; color: #002000; letter-spacing: -1.6px; }
.annotations { margin-top: 44px; display: flex; flex-direction: column; gap: 24px; }
.ann { display: flex; gap: 16px; align-items: flex-start; }
.num { flex: none; width: 38px; height: 38px; border-radius: 50%; background: #009050; color: white; font-weight: 800; font-size: 19px; display: flex; align-items: center; justify-content: center; box-shadow: 0 5px 14px rgba(0,95,52,.18); }
.ann-label { font-size: 25px; font-weight: 800; color: #002000; line-height: 1.15; }
.ann-body { font-size: 19px; line-height: 1.3; color: #4A4C4A; margin-top: 2px; }
.compact .title { font-size: 48px; }
.compact .annotations { gap: 15px; margin-top: 38px; }
.compact .ann { gap: 12px; }
.compact .num { width: 33px; height: 33px; font-size: 17px; }
.compact .ann-label { font-size: 22px; }
.compact .ann-body { font-size: 16px; }
.marker { position: absolute; z-index: 8; width: 46px; height: 46px; border-radius: 50%; background: #009050; color: white; border: 4px solid #F4F5F2; box-shadow: 0 7px 20px rgba(0,32,0,.30); display: flex; align-items: center; justify-content: center; font-size: 21px; font-weight: 800; transform: translate(-50%,-50%); }
.marker::after { content: ''; position: absolute; inset: -8px; border-radius: 50%; border: 2px solid rgba(0,144,80,.55); opacity: 0; }
.score-strip { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 20px; }
.score-chip { background: #FFFFFF; border: 1px solid rgba(0,32,0,.08); border-radius: 16px; padding: 12px 14px; box-shadow: 0 6px 18px rgba(0,32,0,.05); }
.score-num { font-family: 'Syne', sans-serif; font-size: 36px; line-height: 1; font-weight: 800; color: #007E46; margin-bottom: 4px; }
.score-label { font-size: 17px; font-weight: 800; color: #002000; }
.score-body { font-size: 13px; line-height: 1.25; color: #4A4C4A; margin-top: 2px; }
.table-caption { margin-top: 14px; font-size: 13px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: #4A4C4A; }
.mini-table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 15px; }
.mini-table th { text-align: left; color: #4A4C4A; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; padding: 5px 7px; border-bottom: 1px solid rgba(0,32,0,.12); }
.mini-table td { padding: 6px 7px; border-bottom: 1px solid rgba(0,32,0,.07); }
.mini-table tr.highlight td { background: rgba(0,144,80,.08); font-weight: 700; }
.example-strip { background: #002000; color: #F4F5F2; border-radius: 13px; padding: 10px 14px; display: flex; justify-content: space-between; gap: 10px; margin-top: 14px; font-size: 12px; font-weight: 700; letter-spacing: 1.2px; }
.result-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
.result-card { background: #FFFFFF; border-radius: 15px; padding: 12px 14px; border-top: 4px solid #009050; box-shadow: 0 6px 18px rgba(0,32,0,.05); }
.result-head { display: flex; align-items: center; gap: 9px; }
.result-title { font-size: 18px; font-weight: 800; color: #002000; }
.result-body { font-size: 14px; line-height: 1.25; color: #4A4C4A; margin-top: 3px; }
.icon { width: 26px; height: 26px; color: #009050; flex: none; }
.icon svg { width: 100%; height: 100%; display: block; }
.level-intro { font-size: 13px; font-weight: 700; letter-spacing: 1px; color: #4A4C4A; margin-top: 10px; text-transform: uppercase; }
.level-list { margin-top: 4px; }
.level-row { display: flex; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid rgba(0,32,0,.08); }
.level-badge { flex: none; width: 52px; height: 30px; border-radius: 7px; background: rgba(0,144,80,.10); color: #007E46; font-size: 13px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.level-title { flex: 1; font-size: 17px; font-weight: 800; color: #002000; line-height: 1.1; }
.level-count { font-size: 14px; color: #4A4C4A; }
.feature-row { display: flex; gap: 8px; margin-top: 10px; }
.feature-chip { flex: 1; display: flex; align-items: center; gap: 7px; background: #FFFFFF; border: 1px solid rgba(0,32,0,.08); border-radius: 10px; padding: 8px 9px; font-size: 12px; font-weight: 700; color: #002000; }
.feature-chip .icon { width: 17px; height: 17px; }
.fact-row { display: flex; gap: 12px; align-items: flex-start; padding: 7px 0; border-bottom: 1px solid rgba(0,32,0,.08); }
.fact-icon { flex: none; width: 30px; height: 30px; }
.fact-icon .icon { width: 30px; height: 30px; }
.fact-title { font-size: 19px; font-weight: 800; color: #002000; }
.fact-body { font-size: 14px; color: #4A4C4A; margin-top: 1px; }
.snapshot { margin-top: 10px; background: #FFFFFF; border-radius: 12px; padding: 9px 12px; display: flex; justify-content: space-between; gap: 8px; font-size: 13px; color: #4A4C4A; }
.snapshot strong { color: #002000; }
.snapshot-label { font-size: 10px; font-weight: 800; letter-spacing: 1px; color: #007E46; }
.timeline-row { display: flex; gap: 11px; align-items: flex-start; padding: 6px 0; border-bottom: 1px solid rgba(0,32,0,.08); }
.timeline-badge { flex: none; width: 58px; height: 28px; border-radius: 7px; background: rgba(0,144,80,.10); color: #007E46; font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.timeline-title { font-size: 18px; font-weight: 800; color: #002000; line-height: 1.1; }
.timeline-body { font-size: 14px; line-height: 1.22; color: #4A4C4A; margin-top: 1px; }
.action-icon { flex: none; width: 30px; height: 30px; border-radius: 50%; background: rgba(0,144,80,.10); display: flex; align-items: center; justify-content: center; }
.action-icon .icon { width: 17px; height: 17px; }
.banner { margin-top: 10px; background: #002000; color: #F4F5F2; border-radius: 12px; padding: 12px 16px; text-align: center; font-size: 15px; font-weight: 800; line-height: 1.2; }
.panel-note { position: absolute; left: 64px; bottom: 30px; font-size: 14px; font-weight: 700; color: #007E46; letter-spacing: .4px; }
.cover-scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,32,0,0) 0%, rgba(0,32,0,0) 26%, rgba(0,32,0,.30) 38%, rgba(0,32,0,.86) 50%, #002000 60%, #002000 100%); }
.cover-copy { position: absolute; left: 64px; right: 64px; bottom: 54px; z-index: 10; }
.cover-kicker { font-size: 17px; font-weight: 800; letter-spacing: 3px; color: #6EE7A8; margin-bottom: 16px; }
.cover-title { font-family: 'Syne', sans-serif; font-size: 91px; line-height: .98; font-weight: 700; letter-spacing: -3px; color: #F4F5F2; }
.cover-sub { margin-top: 20px; font-size: 24px; line-height: 1.3; color: rgba(244,245,242,.82); max-width: 760px; }
.cover-meta { margin-top: 22px; font-size: 16px; font-weight: 600; color: rgba(244,245,242,.62); letter-spacing: .5px; }
.cover-swipe { position: absolute; right: 64px; bottom: 54px; font-size: 17px; font-weight: 800; color: #6EE7A8; }
.closing-scrim { position: absolute; inset: 0; background: radial-gradient(circle at 82% 8%, rgba(0,144,80,.30) 0%, rgba(0,144,80,0) 42%), linear-gradient(180deg, #002000 0%, #002000 100%); }
.closing-copy { position: absolute; left: 64px; right: 64px; top: 150px; bottom: 54px; z-index: 10; display: flex; flex-direction: column; }
.closing-kicker { font-size: 17px; font-weight: 800; letter-spacing: 3px; color: #6EE7A8; margin-bottom: 16px; }
.closing-title { font-family: 'Syne', sans-serif; font-size: 116px; line-height: .95; font-weight: 700; letter-spacing: -4px; color: #F4F5F2; }
.closing-sub { margin-top: 22px; font-size: 27px; line-height: 1.3; color: rgba(244,245,242,.88); }
.closing-body { margin-top: 8px; font-size: 20px; color: rgba(244,245,242,.66); }
.qr-row { display: flex; align-items: center; gap: 34px; margin-top: 56px; }
.qr-card { width: 238px; height: 238px; background: #F4F5F2; border-radius: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 20px 50px rgba(0,0,0,.28); }
.qr-card img { width: 190px; height: 190px; }
.qr-caption { font-size: 13px; font-weight: 700; color: #4A4C4A; }
.closing-url { font-family: 'Syne', sans-serif; font-size: 44px; font-weight: 700; color: #F4F5F2; letter-spacing: -1px; }
.closing-free { margin-top: 10px; font-size: 18px; font-weight: 700; color: #6EE7A8; }
.closing-footer { margin-top: auto; font-size: 14px; color: rgba(244,245,242,.48); }
.progress { position: absolute; left: 0; right: 0; bottom: 0; height: 5px; background: rgba(0,32,0,.12); z-index: 30; }
.progress .fill { height: 100%; background: #009050; width: var(--w); }
.animate .panel { animation: panelIn .65s cubic-bezier(.2,.8,.2,1) both; }
.animate .kicker { animation: fadeUp .55s ease both; animation-delay: .25s; }
.animate .title { animation: fadeUp .65s ease both; animation-delay: .32s; }
.animate .ann { animation: fadeUp .55s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(1.0s + var(--i) * .95s); }
.animate .marker { animation: markerIn .55s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(1.0s + var(--i) * .95s); }
.animate .marker::after { animation: pulse 1.8s ease-out infinite; animation-delay: calc(1.15s + var(--i) * .95s); }
.animate .score-chip { animation: fadeUp .55s ease both; animation-delay: calc(1.0s + var(--i) * .95s); }
.animate .mini-table tbody tr { animation: fadeUp .45s ease both; animation-delay: calc(1.9s + var(--i) * .55s); }
.animate .result-card { animation: fadeUp .55s ease both; animation-delay: calc(1.0s + var(--i) * .95s); }
.animate .level-row { animation: fadeUp .5s ease both; animation-delay: calc(1.0s + var(--i) * .85s); }
.animate .feature-chip { animation: fadeUp .5s ease both; animation-delay: calc(1.4s + var(--i) * .45s); }
.animate .fact-row { animation: fadeUp .55s ease both; animation-delay: calc(1.0s + var(--i) * .95s); }
.animate .timeline-row { animation: fadeUp .5s ease both; animation-delay: calc(1.0s + var(--i) * .85s); }
.animate .banner { animation: fadeUp .5s ease both; animation-delay: 2.1s; }
.animate .example-strip { animation: fadeUp .5s ease both; animation-delay: .85s; }
.animate .snapshot { animation: fadeUp .5s ease both; animation-delay: 2.0s; }
.animate .cover-kicker, .animate .cover-title, .animate .cover-sub, .animate .cover-meta { animation: fadeUp .8s ease both; }
.animate .cover-kicker { animation-delay: .3s; }
.animate .cover-title { animation-delay: .4s; }
.animate .cover-sub { animation-delay: .55s; }
.animate .cover-meta { animation-delay: .7s; }
.animate .closing-kicker, .animate .closing-title, .animate .closing-sub, .animate .closing-body, .animate .qr-row, .animate .closing-footer { animation: fadeUp .8s ease both; }
.animate .closing-kicker { animation-delay: .3s; }
.animate .closing-title { animation-delay: .4s; }
.animate .closing-sub { animation-delay: .55s; }
.animate .closing-body { animation-delay: .65s; }
.animate .qr-row { animation-delay: .8s; }
.animate .closing-footer { animation-delay: 1.0s; }
.animate .progress .fill { animation: progressFill var(--dur) linear both; }
@keyframes fadeUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
@keyframes panelIn { from { opacity: 1; transform: translateY(40px); } to { opacity: 1; transform: translateY(0); } }
@keyframes markerIn { 0% { opacity: 0; transform: translate(-50%,-50%) scale(.55); } 70% { opacity: 1; transform: translate(-50%,-50%) scale(1.12); } 100% { opacity: 1; transform: translate(-50%,-50%) scale(1); } }
@keyframes pulse { 0% { opacity: .65; transform: scale(.9); } 70% { opacity: 0; transform: scale(1.55); } 100% { opacity: 0; transform: scale(1.55); } }
@keyframes progressFill { from { width: var(--w0); } to { width: var(--w); } }
'''


def build_page(p: dict, animate: bool = False) -> str:
    n = p["num"]
    w = n / 11 * 100
    w0 = (n - 1) / 11 * 100
    page_cls = "page " + p["layout"] + (" animate" if animate else "")
    parts = [f'<section class="{page_cls}" style="--dur:{p["duration"]}s;">']
    if p["layout"] != "closing":
        parts.append(f'<img class="screen" src="../assets/{p["screen"]}.png" style="object-position:{p["pos"]};">')
    if p["layout"] == "cover":
        parts.append('<div class="cover-scrim"></div>')
        parts.append(f'<div class="page-pill">{n:02d} / 11</div>')
        parts.append(
            f'<div class="cover-copy"><div class="cover-kicker">{p["kicker"]}</div>'
            f'<div class="cover-title">{p["title"]}</div>'
            f'<div class="cover-sub">{p["subtitle"]}</div>'
            f'<div class="cover-meta">{p["meta"]}</div>'
            f'<div class="cover-swipe">{p["swipe"]}</div></div>'
        )
    elif p["layout"] == "closing":
        parts.append('<div class="closing-scrim"></div>')
        parts.append('<div class="brand"><img src="../assets/munymo-logo.png" alt="Munymo"></div>')
        parts.append(f'<div class="page-pill">{n:02d} / 11</div>')
        parts.append(
            f'<div class="closing-copy"><div class="closing-kicker">{p["kicker"]}</div>'
            f'<div class="closing-title">{p["title"]}</div>'
            f'<div class="closing-sub">{p["subtitle"]}</div>'
            f'<div class="closing-body">{p["body"]}</div>'
            f'<div class="qr-row"><div class="qr-card"><img src="../assets/qr.png" alt="QR to munymo.com"><div class="qr-caption">Scan to play</div></div>'
            f'<div><div class="closing-url">munymo.com</div><div class="closing-free">Free forever for the daily game.</div></div></div>'
            f'<div class="closing-footer">{p["footer"]}</div></div>'
        )
    else:
        if p.get("top_fade"):
            parts.append(f'<div class="top-fade" style="--fade-h:{p.get("fade_h", 190)}px;"></div>')
            parts.append('<img class="top-logo" src="../assets/munymo-logo.png" alt="Munymo">')
        parts.append(f'<div class="page-pill">{n:02d} / 11</div>')
        parts.extend(p["markers"])
        parts.append(p["panel"])
    parts.append(
        f'<div class="progress"><div class="fill" style="--w:{w:.4f}%;--w0:{w0:.4f}%;"></div></div>'
    )
    parts.append('</section>')
    return "\n".join(parts)


def write_scenes(only=None):
    for p in PAGES:
        if only and p["num"] not in only:
            continue
        for animate in (False, True):
            html = f'''<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head>
<body>{build_page(p, animate=animate)}</body></html>'''
            suffix = "-anim" if animate else ""
            (SCENES / f'scene-{p["num"]:02d}{suffix}.html').write_text(html)
    print(f"wrote {len(list(SCENES.glob('*.html')))} scene files")


def render_static(only=None):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM)
        page = browser.new_page(viewport={"width": 1080, "height": 1350}, device_scale_factor=1)
        for p in PAGES:
            if only and p["num"] not in only:
                continue
            path = SCENES / f'scene-{p["num"]:02d}.html'
            page.goto(path.as_uri(), wait_until="load")
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(350)
            out = OUT / f'{p["num"]:02d}-{p["slug"]}.png'
            page.screenshot(path=str(out), type="png")
            print("saved", out.name, Image.open(out).size)
        browser.close()


def build_pdf_and_sheet():
    names = [f'{p["num"]:02d}-{p["slug"]}' for p in PAGES]
    images = [Image.open(OUT / f"{n}.png").convert("RGB") for n in names]
    images[0].save(
        OUT / "munymo-first-timer-guide-portrait-v2.pdf",
        save_all=True, append_images=images[1:], resolution=150.0, optimize=True,
    )
    print("saved PDF")

    thumb_w, thumb_h = 324, 405
    gap, margin = 24, 40
    cols, rows = 3, 4
    sheet_w = cols * thumb_w + (cols - 1) * gap + 2 * margin
    sheet_h = 120 + rows * (thumb_h + 30) + (rows - 1) * gap + 2 * margin
    sheet = Image.new("RGB", (sheet_w, sheet_h), "#F4F5F2")
    draw = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype(str(ASSETS / "fonts" / "Syne.ttf"), 40)
    label_font = ImageFont.truetype(str(ASSETS / "fonts" / "PlusJakartaSans.ttf"), 18)
    draw.text((margin, margin), "Munymo: A First-Timer's Guide — v2 full-bleed carousel", font=title_font, fill="#002000")
    for i, n in enumerate(names):
        im = Image.open(OUT / f"{n}.png").convert("RGB")
        im = im.resize((thumb_w, thumb_h), Image.LANCZOS)
        x = margin + (i % cols) * (thumb_w + gap)
        y = 120 + (i // cols) * (thumb_h + 30 + gap)
        sheet.paste(im, (x, y))
        draw.text((x, y + thumb_h + 7), f"{i+1:02d}  {n.split('-', 1)[1].replace('-', ' ')}", font=label_font, fill="#1A1C1A")
    sheet.save(OUT / "contact-sheet.png")
    print("saved contact sheet", sheet.size)


def record_video(only=None):
    """Record each animated scene with Playwright, then concat with ffmpeg."""
    clips = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM)
        for p in PAGES:
            if only and p["num"] not in only:
                continue
            vdir = VIDEO / f'scene-{p["num"]:02d}'
            if vdir.exists():
                shutil.rmtree(vdir)
            vdir.mkdir(parents=True)
            context = browser.new_context(
                viewport={"width": 1080, "height": 1350},
                record_video_dir=str(vdir),
                record_video_size={"width": 1080, "height": 1350},
            )
            page = context.new_page()
            path = SCENES / f'scene-{p["num"]:02d}-anim.html'
            page.goto(path.as_uri(), wait_until="load")
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(int(p["duration"] * 1000))
            context.close()
            webms = list(vdir.glob("*.webm"))
            if not webms:
                raise RuntimeError(f"no video for scene {p['num']}")
            clips.append((webms[0], p["duration"]))
            print("recorded", p["num"], webms[0].name)
        browser.close()

    # convert each clip to a uniform mp4
    mp4s = []
    for i, (clip, duration) in enumerate(clips):
        mp4 = VIDEO / f'clip-{i+1:02d}.mp4'
        subprocess.run([
            "ffmpeg", "-y", "-i", str(clip), "-t", str(duration), "-vf", "fps=30,format=yuv420p",
            "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-movflags", "+faststart", str(mp4),
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        mp4s.append(mp4)
        print("converted", mp4.name)

    concat = VIDEO / "concat.txt"
    concat.write_text("".join(f"file '{m}'\n" for m in mp4s))
    out = OUT / "munymo-first-timer-guide-portrait-v2.mp4"
    subprocess.run([
        "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat),
        "-c", "copy", "-movflags", "+faststart", str(out),
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("saved video", out, out.stat().st_size)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", type=str, default="")
    ap.add_argument("--video", action="store_true")
    ap.add_argument("--no-pdf", action="store_true")
    args = ap.parse_args()
    only = {int(x) for x in args.only.split(",") if x.strip()} if args.only else None
    write_scenes(only)
    if args.video:
        record_video(only)
        return
    render_static(only)
    if not only and not args.no_pdf:
        build_pdf_and_sheet()


if __name__ == "__main__":
    main()

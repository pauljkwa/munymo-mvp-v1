# Munymo: A First-Timer's Guide — Code Version

This is the editable code version of the v2 portrait carousel. It is a standalone HTML/CSS/JS carousel with all 11 pages, the real Munymo logo and screenshots, and the same full-bleed screenshot plus annotation-panel design as the exported PNGs. There is no build step: open `index.html` in a browser and edit the files directly.

The code version is for editing in code view, not a replacement for the social exports. The PNGs, PDF and MP4 in the parent folder remain the final assets for Instagram and Reddit.

## Quick start

Open `index.html` directly in a browser, or serve the folder locally:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000/`. The page uses local fonts and images, so the direct file also works.

Use the arrow keys, swipe, the dots or the Previous/Next buttons to move between pages. **Play annotations** replays the point-by-point animation on the current page. **Animate on change** replays it automatically when you navigate.

## Files

| File | What it does |
| --- | --- |
| `index.html` | All 11 pages, each a `<section class="page">` with its screenshot and annotation panel. This is the main file to edit for copy and page order. |
| `styles.css` | The page design (screenshot crops, panels, type, colors) plus the dark code-view shell. |
| `app.js` | Page navigation, responsive scaling, dots, keyboard and swipe controls, and annotation replay. |
| `assets/` | The real logo, app screenshots, QR code, fonts and inline-SVG icon sources. |
| `build_v2.py` | Optional generator for the PNG, PDF, contact-sheet and MP4 exports. |
| `requirements.txt` | Python dependencies for the optional generator. |
| `preview-desktop.png` | A desktop preview of the code view. |
| `preview-mobile.png` | A mobile preview of the code view. |

## Editing guide

Each page is a `<section class="page ...">` in `index.html`. The first page also has the `active` class, which is how the carousel shows one page at a time. The page pill (`01 / 11`), the progress bar widths (`--w` and `--w0`) and the screenshot are inside each section.

The screenshot is the `<img class="screen" src="assets/...">` element. Its `object-position` controls which part of the 780 × 1688 app screen is visible; change the percentage to reframe the crop. Replace an image in `assets/` to update the screen, keeping the same filename or updating the `src`.

The commentary lives in `<div class="panel">`. `--panel-h` sets the panel height, `.kicker` is the small section label, `.title` is the large heading, and each `.ann` row is one numbered point. Edit the text directly in those elements.

The design uses hard-coded brand colors: deep green `#002000`, emerald `#009050`, and warm off-white `#F4F5F2`. Use find-and-replace in `styles.css` if you want to adjust the palette globally.

To add a page, duplicate a `<section class="page">`, update its page pill and progress widths, and give it a unique screenshot. `app.js` discovers the `.page` elements automatically, so the counter and dots update without editing JavaScript.

## Optional generator

`build_v2.py` reproduces the exported PNGs, PDF, contact sheet and MP4. It is separate from the code view and needs its own Python environment:

```sh
python3 -m pip install -r requirements.txt
python3 -m playwright install chromium
export CHROMIUM=/usr/bin/chromium   # or the path to your Chromium
python3 build_v2.py                 # static PNGs, PDF and contact sheet
python3 build_v2.py --video         # animated MP4
```

The generator uses the `assets/` folder in this directory and writes `scenes/`, `out/` and `video/` (all ignored by Git). It does not modify `index.html`; edit the code view directly for text and layout changes. The generator's Chromium path can be changed with the `CHROMIUM` environment variable.

## Relationship to the exports

The parent folder holds the final social assets: the 11 PNG pages, the PDF, the contact sheet and the 71.8-second MP4. The 16:9 Manus Slides deck remains the editable presentation version. This code folder is the editable source for the portrait web version.

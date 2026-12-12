/**
 * Server-side page metadata (server/_core/seo.ts).
 *
 * Verifies the route → meta table stays true to what the client pages set via
 * usePageMeta, that unknown URLs get a real 404 status (no more soft-404s),
 * and that injectPageMeta's string surgery actually lands on the tags as they
 * are written in client/index.html — the injector is regex-based, so this file
 * is the guard against someone reformatting the html head and silently
 * breaking SEO output.
 *
 * No DB in the test environment (getDb → null), so /research/:id exercises the
 * fail-open path here; the published-game path is covered by shape, not data.
 */
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { ALL_LEVELS } from "@/content/lessons";
import {
  buildCrawlContent,
  injectCrawlContent,
  stripUnconfiguredAnalytics,
  injectPageMeta,
  injectPrefetch,
  resolveLegacyRedirect,
  resolvePageMeta,
  type PageMeta,
} from "./_core/seo";
import { archivePath, archiveSlugDate, lessonIdFromSegment, lessonPath, LESSON_SLUGS } from "@shared/slugs";

const DEFAULT_TITLE = "Munymo — Free Daily Stock Market Prediction Game";

describe("resolvePageMeta — route table", () => {
  it("homepage keeps the default title and gets a canonical", async () => {
    const meta = await resolvePageMeta("/");
    expect(meta.title).toBe(DEFAULT_TITLE);
    expect(meta.status).toBe(200);
    expect(meta.canonical).toBe("https://munymo.com/");
    expect(meta.noindex).toBe(false);
  });

  it("static public routes get their own title + canonical", async () => {
    const demo = await resolvePageMeta("/demo");
    expect(demo.title).toBe("How Munymo Works — Daily Stock Market Game Demo | Munymo");
    expect(demo.canonical).toBe("https://munymo.com/demo");
    expect(demo.status).toBe(200);

    const legal = await resolvePageMeta("/privacy");
    expect(legal.title).toBe("Privacy Policy | Munymo");
  });

  it("normalizes trailing slashes and query strings", async () => {
    const meta = await resolvePageMeta("/demo/?ref=abc123");
    expect(meta.title).toBe("How Munymo Works — Daily Stock Market Game Demo | Munymo");
    expect(meta.canonical).toBe("https://munymo.com/demo");
  });

  it("real lesson ids get the lesson title; unknown lesson ids 404", async () => {
    const first = ALL_LEVELS[0].lessons[0];
    const meta = await resolvePageMeta(`/learn/${first.id}`);
    expect(meta.title).toBe(`${first.title} — Learn the Stock Market | Munymo`);
    expect(meta.status).toBe(200);

    // Descriptive slug resolves to the same lesson, with the slug as canonical.
    const bySlug = await resolvePageMeta(lessonPath(first.id));
    expect(bySlug.title).toBe(meta.title);
    expect(bySlug.canonical).toBe(`https://munymo.com${lessonPath(first.id)}`);
    expect(meta.canonical).toBe(bySlug.canonical);

    const missing = await resolvePageMeta("/learn/does-not-exist");
    expect(missing.status).toBe(404);
    expect(missing.noindex).toBe(true);
  });

  it("unknown routes return 404 + noindex (kills soft-404s)", async () => {
    for (const p of ["/this-page-does-not-exist", "/research/not-a-number", "/research/fcx-vs-scco", "/404"]) {
      const meta = await resolvePageMeta(p);
      expect(meta.status, p).toBe(404);
      expect(meta.noindex, p).toBe(true);
    }
  });

  it("auth-gated routes stay 200 but are noindexed", async () => {
    for (const p of ["/game", "/dashboard", "/profile", "/admin", "/admin/players", "/game/12/result"]) {
      const meta = await resolvePageMeta(p);
      expect(meta.status, p).toBe(200);
      expect(meta.noindex, p).toBe(true);
      expect(meta.canonical, p).toBeNull();
    }
  });

  it("archive game pages fail open to defaults when the DB is unavailable", async () => {
    const meta = await resolvePageMeta("/research/150001");
    expect(meta.status).toBe(200);
    expect(meta.title).toBe(DEFAULT_TITLE);
    expect(meta.canonical).toBe("https://munymo.com/research/150001");
  });
});

describe("injectPageMeta — against the real client/index.html", () => {
  // vitest runs from the repo root.
  const template = fs.readFileSync(path.resolve(process.cwd(), "client", "index.html"), "utf-8");

  const custom: PageMeta = {
    title: 'OXY vs DVN — Which Stock Performed Better? | Munymo',
    description: 'Occidental "Oxy" & Devon <energy>, 2026-08-04: research brief.',
    status: 200,
    canonical: "https://munymo.com/research/150001",
    noindex: false,
  };

  it("replaces title, description, og:, twitter: tags and inserts a canonical", () => {
    const out = injectPageMeta(template, custom);
    expect(out).toContain("<title>OXY vs DVN — Which Stock Performed Better? | Munymo</title>");
    // Old title must be gone everywhere (og:title and twitter:title too).
    expect(out).not.toContain(DEFAULT_TITLE);
    expect(out).toContain('<link rel="canonical" href="https://munymo.com/research/150001" />');
    expect(out).toContain('property="og:url" content="https://munymo.com/research/150001"');
    // Escaping: quotes and angle brackets in company names can't break out of
    // the attribute.
    expect(out).toContain("&quot;Oxy&quot;");
    expect(out).toContain("&lt;energy&gt;");
    expect(out).not.toContain("<energy>");
  });

  it("leaves the homepage shell untouched except for the canonical", () => {
    const meta: PageMeta = {
      title: DEFAULT_TITLE,
      description:
        "Munymo is a free daily stock market game. Predict which of two companies will perform better, read the day's research, and build real market intuition in five minutes a day.",
      status: 200,
      canonical: "https://munymo.com/",
      noindex: false,
    };
    const out = injectPageMeta(template, meta);
    expect(out).toContain('<link rel="canonical" href="https://munymo.com/" />');
    // Hand-written social card survives.
    expect(out).toContain(
      'One matchup between two real companies every US trading day. Predict the winner, read the research, build real market intuition — five minutes, no real money.'
    );
    expect(out).toContain(`<title>${DEFAULT_TITLE}</title>`);
  });

  it("adds a robots noindex meta for private/404 pages", () => {
    const out = injectPageMeta(template, {
      title: DEFAULT_TITLE,
      description: "x",
      status: 404,
      canonical: null,
      noindex: true,
    });
    expect(out).toContain('<meta name="robots" content="noindex" />');
    expect(out).not.toContain('rel="canonical"');
  });
});

// ─── Crawlable link list ──────────────────────────────────────────────────────
// The served html for /research contained zero <a> tags, so the archive pages
// were reachable only via the sitemap and sat at "Discovered - currently not
// indexed" in Search Console. These guard the links actually being present.
describe("buildCrawlLinks — server-rendered internal links", () => {
  it("emits a lesson link for every lesson on /learn", async () => {
    const html = await buildCrawlContent("/learn");
    const lessons = ALL_LEVELS.flatMap((l) => l.lessons);
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) {
      expect(html).toContain(`href="${lessonPath(lesson.id)}"`);
    }
  });

  it("uses the lesson title as anchor text, not a bare url", async () => {
    const html = await buildCrawlContent("/learn");
    const first = ALL_LEVELS[0].lessons[0];
    expect(html).toContain(`>${first.title}<`);
  });

  it("links both hubs from the homepage", async () => {
    const html = await buildCrawlContent("/");
    expect(html).toContain('href="/research"');
    expect(html).toContain('href="/learn"');
  });

  it("ignores query strings and trailing slashes", async () => {
    const withCruft = await buildCrawlContent("/learn/?utm_source=x");
    expect(withCruft).toContain('href="/learn/');
  });

  it("returns nothing for routes that need no link list", async () => {
    expect(await buildCrawlContent("/privacy")).toBe("");
    expect(await buildCrawlContent("/game")).toBe("");
  });
});

describe("injectCrawlLinks — placement in the shell", () => {
  const shell = '<body><div id="root"></div><script></script></body>';

  it("puts the links inside the react mount point", () => {
    const out = injectCrawlContent(shell, "<nav><a href=\"/x\">X</a></nav>");
    expect(out).toContain('<div id="root"><nav><a href="/x">X</a></nav></div>');
  });

  it("leaves the html untouched when there are no links", () => {
    expect(injectCrawlContent(shell, "")).toBe(shell);
  });

  it("leaves the html untouched when the mount point is missing", () => {
    const odd = "<body><div id=\"app\"></div></body>";
    expect(injectCrawlContent(odd, "<nav></nav>")).toBe(odd);
  });

  it("does not disturb the head that injectPageMeta wrote", () => {
    const withHead = "<head><title>T</title></head>" + shell;
    const out = injectCrawlContent(withHead, "<nav></nav>");
    expect(out).toContain("<title>T</title>");
  });
});

// ─── Leaf-page content ────────────────────────────────────────────────────────
// Once Google crawled the archive it reported "Duplicate, Google chose
// different canonical than user" and folded every /research/:id into one URL:
// each page had a unique <title> and correct self-canonical, but an EMPTY
// <div id="root">, so all ~60 were byte-identical below the head. Unique
// metadata is not enough — the body needs unique words.
describe("buildCrawlContent — leaf pages carry unique body content", () => {
  it("renders the lesson's own prose, not just its title", async () => {
    const first = ALL_LEVELS[0].lessons[0];
    const html = await buildCrawlContent(`/learn/${first.id}`);
    expect(html).toContain(first.title);
    // A distinctive slice of the body must actually appear.
    const snippet = first.body.split(/\s+/).slice(0, 6).join(" ");
    expect(html).toContain(snippet.replace(/&/g, "&amp;"));
  });

  it("gives two different lessons genuinely different bodies", async () => {
    const [a, b] = ALL_LEVELS[0].lessons;
    const htmlA = await buildCrawlContent(`/learn/${a.id}`);
    const htmlB = await buildCrawlContent(`/learn/${b.id}`);
    expect(htmlA).not.toBe(htmlB);
    expect(htmlA.length).toBeGreaterThan(200);
    expect(htmlB.length).toBeGreaterThan(200);
  });

  it("links back to the hub and to sibling lessons", async () => {
    const first = ALL_LEVELS[0].lessons[0];
    const html = await buildCrawlContent(`/learn/${first.id}`);
    expect(html).toContain('href="/learn"');
    expect(html).toContain('href="/learn/');
    // Never links to itself.
    expect(html).not.toContain(`href="/learn/${first.id}"`);
  });

  it("returns nothing for a lesson id that does not exist", async () => {
    expect(await buildCrawlContent("/learn/not-a-real-lesson")).toBe("");
  });

  it("escapes html in content rather than emitting it raw", async () => {
    const first = ALL_LEVELS[0].lessons[0];
    const html = await buildCrawlContent(`/learn/${first.id}`);
    // Whatever the prose contains, no stray unescaped script tag can appear.
    expect(html).not.toContain("<script");
  });
});

// ─── Unconfigured analytics tag ───────────────────────────────────────────────
// The umami tag shipped with its Vite %VAR% placeholders unresolved, so every
// page load requested a literal "%VITE_ANALYTICS_ENDPOINT%/umami", got the SPA
// shell back, and logged a console error — analytics silently dead rather than
// absent. Stripped while unconfigured; ships again once the env vars are set.
describe("stripUnconfiguredAnalytics", () => {
  const tag =
    '<script\n      defer\n      src="%VITE_ANALYTICS_ENDPOINT%/umami"\n      data-website-id="%VITE_ANALYTICS_WEBSITE_ID%"></script>';

  it("removes the tag when the placeholder is unresolved", () => {
    const out = stripUnconfiguredAnalytics(`<body>${tag}</body>`);
    expect(out).not.toContain("VITE_ANALYTICS_ENDPOINT");
    expect(out).not.toContain("umami");
  });

  it("leaves a resolved tag alone, so setting the env vars re-enables it", () => {
    const resolved =
      '<script defer src="https://analytics.example.com/umami" data-website-id="abc-123"></script>';
    expect(stripUnconfiguredAnalytics(`<body>${resolved}</body>`)).toContain(resolved);
  });

  it("does not touch the working GA4 tag", () => {
    const ga =
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-RLCKFXCSF3"></script>';
    const out = stripUnconfiguredAnalytics(`<body>${ga}${tag}</body>`);
    expect(out).toContain(ga);
    expect(out).not.toContain("umami");
  });

  it("returns the html untouched when there is no placeholder at all", () => {
    const html = "<body><p>hello</p></body>";
    expect(stripUnconfiguredAnalytics(html)).toBe(html);
  });
});

import { buildIndexNowPayload, INDEXNOW_KEY } from "./_core/indexNow";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("IndexNow payload", () => {
  it("submits only munymo.com urls, once each, with the hosted key", () => {
    const p = buildIndexNowPayload([
      "https://munymo.com/research/1",
      "https://munymo.com/research/1",
      "https://evil.example/research/2",
    ]);
    expect(p.urlList).toEqual(["https://munymo.com/research/1"]);
    expect(p.keyLocation).toBe(`https://munymo.com/${INDEXNOW_KEY}.txt`);
  });

  it("the key file served from client/public matches the key", () => {
    const file = readFileSync(path.resolve(__dirname, "../client/public", `${INDEXNOW_KEY}.txt`), "utf8");
    expect(file.trim()).toBe(INDEXNOW_KEY);
  });
});

// 2026-10-07: archive and lesson pages moved to descriptive URLs.
describe("descriptive URLs (shared/slugs.ts)", () => {
  it("builds the agreed archive slug format", () => {
    const g = { companyATicker: "FCX", companyBTicker: "SCCO", gameDate: "2026-07-28" };
    expect(archivePath(g)).toBe("/research/fcx-vs-scco-2026-07-28");
    // Share-class tickers stay URL-safe and still parse.
    const brk = { companyATicker: "BRK.B", companyBTicker: "BF-B", gameDate: "2026-08-01" };
    expect(archivePath(brk)).toBe("/research/brk-b-vs-bf-b-2026-08-01");
    expect(archiveSlugDate("brk-b-vs-bf-b-2026-08-01")).toBe("2026-08-01");
    expect(archiveSlugDate("810001")).toBeNull();
    expect(archiveSlugDate("fcx-vs-scco")).toBeNull();
  });

  it("every lesson has a unique, url-safe slug", () => {
    const ids = ALL_LEVELS.flatMap((l) => l.lessons.map((x) => x.id));
    expect(Object.keys(LESSON_SLUGS).sort()).toEqual([...ids].sort());
    const slugs = Object.values(LESSON_SLUGS);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // A slug that looked like a legacy id or an archive slug would be ambiguous.
      expect(slug).not.toMatch(/^l\d{3}-\d+$/);
      expect(archiveSlugDate(slug)).toBeNull();
    }
  });

  it("resolves both the slug and the legacy id to the lesson", () => {
    expect(lessonIdFromSegment("what-a-share-actually-is")).toBe("l100-1");
    expect(lessonIdFromSegment("l100-1")).toBe("l100-1");
    expect(lessonIdFromSegment("l999-9")).toBeNull();
  });

  it("301s legacy lesson urls to their slug, keeping the query string", async () => {
    expect(await resolveLegacyRedirect("/learn/l100-1")).toBe("/learn/what-a-share-actually-is");
    expect(await resolveLegacyRedirect("/learn/l100-1?ref=email")).toBe("/learn/what-a-share-actually-is?ref=email");
    expect(await resolveLegacyRedirect("/learn/what-a-share-actually-is")).toBeNull();
    expect(await resolveLegacyRedirect("/learn")).toBeNull();
    // No DB in tests: a numeric archive url can't be looked up, so it stays put.
    expect(await resolveLegacyRedirect("/research/810001")).toBeNull();
  });

  it("emits slug links on the lesson pages themselves", async () => {
    const first = ALL_LEVELS[0].lessons[0];
    const html = await buildCrawlContent(lessonPath(first.id));
    expect(html).toContain(first.title);
    expect(html).not.toMatch(/href="\/learn\/l\d{3}-\d+"/);
  });
});

describe("injectPrefetch", () => {
  it("places the data script before </body>", () => {
    const out = injectPrefetch("<html><body><div id=\"root\"></div></body></html>", "<script>x</script>");
    expect(out).toBe("<html><body><div id=\"root\"></div><script>x</script>\n</body></html>");
  });
  it("is a no-op with no script", () => {
    expect(injectPrefetch("<body></body>", "")).toBe("<body></body>");
  });
});

describe("robots.txt — Google must be able to render pages", () => {
  const robots = fs.readFileSync(path.resolve(import.meta.dirname, "../client/public/robots.txt"), "utf-8");
  // Google obeys robots.txt for every request a page makes while rendering.
  // Blocking the API made every archive page render as "Game not found" for
  // Google and collapsed ~80 pages into one duplicate (2026-10-07).
  it("allows the tRPC API that public pages load their content from", () => {
    expect(robots).toMatch(/^Allow: \/api\/trpc\/$/m);
  });
});

describe("lesson + archive hub search snippets", () => {
  it("gives every lesson its own description from its opening, 110-160 chars", async () => {
    const { lessonDescription } = await import("@shared/lessonMeta");
    const { ALL_LEVELS } = await import("../client/src/content/lessons");
    const descs = ALL_LEVELS.flatMap((l) => l.lessons).map((l) => lessonDescription(l.body));
    expect(new Set(descs).size).toBe(descs.length);
    for (const d of descs) {
      expect(d.length).toBeGreaterThanOrEqual(110);
      expect(d.length).toBeLessThanOrEqual(160);
    }
  });

  it("whole sentences when they fit, word-boundary cut with an ellipsis otherwise", async () => {
    const { lessonDescription } = await import("@shared/lessonMeta");
    expect(lessonDescription("Short one. " + "x ".repeat(10))).toMatch(/^Short one\./);
    const long = "word ".repeat(60);
    const d = lessonDescription(long);
    expect(d.endsWith("…")).toBe(true);
    expect(d.length).toBeLessThanOrEqual(160);
  });
});

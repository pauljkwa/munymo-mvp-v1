import { SettlementNote } from "@/components/SettlementNote";
import { isDeadHeat } from "@shared/settlement";
import { trpc } from "@/lib/trpc";
import MoByline from "@/components/MoByline";
import MoFourMetricsCard from "@/components/MoFourMetricsCard";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePageMeta } from "@/hooks/usePageMeta";
import { withReferralParams } from "@/lib/utils";
import { useParams } from "wouter";
import PublicLayout from "@/components/PublicLayout";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, ArrowDown, Trophy, BookOpen, Users, Loader2, HelpCircle, Lightbulb, ExternalLink, BarChart2 } from "lucide-react";
import ShareActions from "@/components/ShareActions";
import ResearchMetricsPanel from "@/components/ResearchMetricsPanel";
import { ChartSheet } from "@/components/ChartSheet";
import { useEffect, useState } from "react";
import { archivePath, archiveSlug } from "@shared/slugs";

export default function ArchiveGame() {
  // Either a descriptive slug (/research/fcx-vs-scco-2026-07-28) or a legacy
  // numeric id from an old in-app link — see shared/slugs.ts.
  const { id: segment = "" } = useParams<{ id: string }>();
  const isLegacyId = /^\d+$/.test(segment);

  const byId = trpc.games.getById.useQuery(
    { id: parseInt(segment, 10) },
    { enabled: isLegacyId }
  );
  const bySlug = trpc.games.getBySlug.useQuery(
    { slug: segment },
    { enabled: !isLegacyId && !!segment, retry: false }
  );
  const game = isLegacyId ? byId.data : bySlug.data;
  const isLoading = isLegacyId ? byId.isLoading : bySlug.isLoading;
  const gameId = game?.id ?? 0;

  // Keep the address bar on the canonical slug, so shares and bookmarks
  // carry the descriptive URL. Unpublished games keep their numeric URL.
  const utils = trpc.useUtils();
  useEffect(() => {
    if (isLegacyId && game?.status === "result_published") {
      // The router re-renders on the new URL; seed the slug query so it
      // doesn't flash a spinner while re-fetching the game it already has.
      utils.games.getBySlug.setData({ slug: archiveSlug(game) }, game);
      window.history.replaceState(window.history.state, "", archivePath(game) + window.location.search);
    }
  }, [isLegacyId, game, utils]);

  const { data: research } = trpc.games.getResearch.useQuery(
    { gameId },
    { enabled: !!gameId }
  );
  const { data: communityStats } = trpc.games.getCommunityStats.useQuery({ gameId }, { enabled: !!gameId });
  // Signed-in players see which of the four they named as their reason.
  const { isAuthenticated } = useAuth();
  const { data: myPick } = trpc.picks.getMyPick.useQuery({ gameId }, { enabled: isAuthenticated && !!gameId });
  const { data: validationQ } = trpc.games.getValidationQuestion.useQuery({ gameId }, { enabled: !!gameId });
  const { data: related } = trpc.games.getRelated.useQuery({ gameId }, { enabled: !!gameId });
  // Fire-and-forget: log clicks on the source-article link for referral reporting.
  const recordOutboundClick = trpc.games.recordOutboundClick.useMutation();
  const [chartTicker, setChartTicker] = useState<string | null>(null);

  // Every archive game is a unique "TICKER vs TICKER" page in the sitemap —
  // the per-game title is what lets each one rank for comparison searches.
  usePageMeta(
    game
      ? {
          title: `${game.companyATicker} vs ${game.companyBTicker} — Which Stock Performed Better? | Munymo`,
          description: `${game.companyAName} (${game.companyATicker}) vs ${game.companyBName} (${game.companyBTicker}), ${game.gameDate}: research brief, result, and community stats from Munymo's daily stock market game.`,
        }
      : undefined
  );

  if (isLoading) {
    return (
      <PublicLayout>
        <div className="container py-24 flex justify-center">
          <Loader2 size={28} className="animate-spin" style={{ color: "var(--color-brand)" }} />
        </div>
      </PublicLayout>
    );
  }

  if (!game) {
    return (
      <PublicLayout>
        <div className="container py-24 text-center">
          <p style={{ color: "var(--color-muted)" }}>Game not found.</p>
          <Link href="/research" className="btn-ghost mt-4 inline-flex">
            <ArrowLeft size={14} /> Back to Research Hub
          </Link>
        </div>
      </PublicLayout>
    );
  }

  const winnerName = game.winner === "A" ? game.companyAName : game.companyBName;
  const winnerTicker = game.winner === "A" ? game.companyATicker : game.companyBTicker;

  return (
    <PublicLayout>
      <div className="container py-10 max-w-3xl mx-auto">
        <Link href="/research" className="btn-ghost text-sm mb-6 inline-flex">
          <ArrowLeft size={14} /> Research Hub
        </Link>

        {/* Game header */}
        <div className="mb-6 animate-fade-up">
          <div className="flex items-center gap-2 mb-3">
            <span className="ticker-chip">{game.companyATicker}</span>
            <span className="text-sm" style={{ color: "var(--color-subtle)" }}>vs</span>
            <span className="ticker-chip">{game.companyBTicker}</span>
            <span className="ml-auto text-xs" style={{ color: "var(--color-subtle)" }}>
              {game.gameDate}
            </span>
          </div>
          <h1 className="font-display text-2xl mb-1" style={{ color: "var(--color-foreground)" }}>
            {game.companyAName} vs {game.companyBName}
          </h1>
          {game.sector && (
            <p className="text-sm" style={{ color: "var(--color-subtle)" }}>
              {game.sector}
            </p>
          )}
        </div>

        {/* What this page is — most readers arrive from a search and have
            never heard of Munymo. One line, one way in. */}
        <div
          className="card-glass p-4 mb-5 flex flex-col sm:flex-row sm:items-center gap-3 animate-fade-up"
          style={{ borderColor: "var(--color-gold)" }}
        >
          <p className="text-sm flex-1" style={{ color: "var(--color-muted)" }}>
            <span className="font-semibold" style={{ color: "var(--color-foreground)" }}>
              This is a past Munymo matchup.
            </span>{" "}
            Every trading day we pick two real stocks and you call which does better. Free, no sign-up.
          </p>
          <Link href="/game" className="btn-gold text-sm px-5 py-2.5 whitespace-nowrap justify-center">
            Play today's matchup <ArrowRight size={15} />
          </Link>
        </div>

        {/* Result */}
        {game.winner && (
          <div
            className="card-glass p-5 mb-5 flex items-center gap-4 animate-fade-up delay-75"
            style={{
              borderColor: "var(--color-brand)",
              background: "var(--color-success-muted)",
            }}
          >
            <Trophy size={24} style={{ color: "var(--color-brand)" }} />
            <div>
              <p className="text-xs uppercase tracking-wider mb-0.5" style={{ color: "var(--color-brand)" }}>
                Winner
              </p>
              <p className="font-semibold" style={{ color: "var(--color-foreground)" }}>
                {isDeadHeat(game) ? "Dead heat: no winner" : `${winnerTicker} — ${winnerName}`}
              </p>
              <SettlementNote game={game} className="mt-2" />
              {/* The payoff sits a long scroll down on a phone; let the
                  reader jump straight to it. */}
              {research?.hindsightSpotlight && (
                <button
                  type="button"
                  onClick={() => document.getElementById("hindsight")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="text-sm font-semibold inline-flex items-center gap-1 mt-1.5"
                  style={{ color: "var(--color-brand)" }}
                >
                  Why {winnerTicker} won <ArrowDown size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Research snapshot */}
        {research?.content && (
          <div className="card-glass p-6 mb-5 animate-fade-up delay-100">
            <div className="flex items-center gap-2 mb-4">
              <BookOpen size={16} style={{ color: "var(--color-brand)" }} />
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-brand)" }}>
                Research Snapshot
                {research.isSnapshot && (
                  <span className="ml-2 text-xs font-normal" style={{ color: "var(--color-subtle)" }}>
                    (archived at close)
                  </span>
                )}
              </p>
            </div>
            <MoByline className="-mt-2 mb-4" />
            {game.pairingRationale && (
              <div className="mb-4">
                <p className="text-xs font-semibold mb-1" style={{ color: "var(--color-subtle)" }}>
                  Pairing Rationale
                </p>
                <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                  {game.pairingRationale}
                </p>
                {game.sourceUrl && (
                  <a
                    href={withReferralParams(game.sourceUrl)}
                    target="_blank"
                    onClick={() =>
                      recordOutboundClick.mutate({
                        gameId: game.id,
                        publisher: game.sourcePublisher ?? undefined,
                        sourceUrl: game.sourceUrl ?? undefined,
                      })
                    }
                    // Only "noopener" — deliberately NOT "noreferrer": we WANT
                    // the publisher to see munymo.com as the referrer so our
                    // outbound traffic shows up in their analytics.
                    rel="noopener"
                    className="inline-flex items-center gap-1 text-xs mt-2 hover:underline"
                    style={{ color: "var(--color-subtle)" }}
                  >
                    <ExternalLink size={12} />
                    Source: {game.sourcePublisher ?? "Read the article"}
                    {game.sourceTitle ? ` — "${game.sourceTitle}"` : ""}
                  </a>
                )}
              </div>
            )}
            <div className="prose-munymo text-sm whitespace-pre-wrap">
              {research.content}
            </div>
          </div>
        )}

        {/* Key Metrics — the SAME side-by-side panel the live game and practice
            use, so every presentation of the metrics is uniform. This page used
            to stack all sixteen in one column, which buried the comparison. */}
        {research?.metrics && Object.keys(research.metrics as Record<string, string>).length > 0 && (() => {
          const snapshot = (research.chartSnapshot ?? null) as {
            asOf?: string;
            series?: Record<string, { time: number; open: number; high: number; low: number; close: number }[]>;
          } | null;
          const hasSnapshot = Boolean(
            snapshot?.series?.[game.companyATicker] || snapshot?.series?.[game.companyBTicker]
          );
          return (
            <div className="card-glass p-6 mb-5 animate-fade-up delay-125">
              <ResearchMetricsPanel
                metrics={Object.entries(research.metrics as Record<string, string>)}
                tickerA={game.companyATicker}
                tickerB={game.companyBTicker}
                companyAName={game.companyAName}
                companyBName={game.companyBName}
              />
              <div className="grid grid-cols-2 gap-2 mt-3">
                {[
                  { ticker: game.companyATicker, color: "#009050" },
                  { ticker: game.companyBTicker, color: "#1d4ed8" },
                ].map((co) => (
                  <button
                    key={co.ticker}
                    onClick={() => setChartTicker(co.ticker)}
                    className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all active:scale-95"
                    style={{ background: co.color + "18", color: co.color, border: `1px solid ${co.color}40` }}
                  >
                    <BarChart2 size={13} />
                    {co.ticker} Chart
                  </button>
                ))}
              </div>
              <p className="text-[0.625rem] mt-2 text-center" style={{ color: "var(--color-subtle)" }}>
                {hasSnapshot && snapshot?.asOf
                  ? `Charts show prices up to ${snapshot.asOf} — what players saw before they picked.`
                  : "Charts show current market prices; this game predates archived chart data."}
              </p>
            </div>
          );
        })()}

        {/* Validation question + answer */}
        {validationQ && (
          <div className="card-glass p-5 mb-5 animate-fade-up delay-150">
            <div className="flex items-center gap-2 mb-3">
              <HelpCircle size={16} style={{ color: "var(--color-brand)" }} />
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-brand)" }}>
                Validation Question
              </p>
            </div>
            <p className="text-sm font-medium mb-2" style={{ color: "var(--color-foreground)" }}>
              {validationQ.questionText}
            </p>
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>
              Correct answer:{" "}
              <strong style={{ color: "var(--color-success)" }}>
                {validationQ.correctAnswer}
              </strong>
            </p>
          </div>
        )}

        {/* Mo's Four Metrics (after the result, before the Hindsight Spotlight) */}
        <MoFourMetricsCard
          tickerA={game.companyATicker}
          tickerB={game.companyBTicker}
          winner={game.winner}
          highlightedMetrics={game.highlightedMetrics}
          notes={game.highlightedMetricNotes}
          debrief={game.highlightedMetricDebrief}
          metrics={research?.metrics}
          myPick={isAuthenticated ? myPick : null}
          className="mb-5"
        />

        {/* Hindsight Spotlight */}
        {research?.hindsightSpotlight && (
          <div
            id="hindsight"
            className="card-glass p-6 mb-5 animate-fade-up delay-175"
            style={{ borderColor: "oklch(0.65 0.18 145)", background: "oklch(0.97 0.02 145 / 0.4)", scrollMarginTop: 80 }}
          >
            <div className="flex items-center gap-3 mb-4">
              <Lightbulb size={18} style={{ color: "oklch(0.55 0.18 145)" }} />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "oklch(0.55 0.18 145)" }}>
                  Hindsight Spotlight
                </p>
                <p className="text-xs" style={{ color: "var(--color-subtle)" }}>
                  20/20 hindsight — the full picture after the result
                </p>
              </div>
            </div>
            <div className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: "var(--color-muted)" }}>
              {research.hindsightSpotlight}
            </div>
            <MoByline className="mt-3" />
          </div>
        )}

        {/* Commentary */}
        {game.resultCommentary && (
          <div className="card-glass p-6 mb-5 animate-fade-up delay-200">
            <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: "var(--color-brand)" }}>
              Educational Commentary
            </p>
            <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: "var(--color-muted)" }}>
              {game.resultCommentary}
            </p>
          </div>
        )}

        {/* Community stats — hidden until real players took part: "0
            participants" reads as a dead site to a first-time visitor. */}
        {communityStats && communityStats.totalParticipants > 0 && (
          <div className="card-glass p-6 animate-fade-up delay-200">
            <div className="flex items-center gap-2 mb-4">
              <Users size={16} style={{ color: "var(--color-brand)" }} />
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-brand)" }}>
                Community Statistics
              </p>
              <span className="ml-auto text-xs" style={{ color: "var(--color-subtle)" }}>
                {communityStats.totalParticipants} participants
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-xs mb-2" style={{ color: "var(--color-subtle)" }}>
                  Gut picks — {game.companyATicker}
                </p>
                <div className="h-2 rounded-full overflow-hidden mb-1" style={{ background: "var(--color-surface-raised)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${parseFloat(communityStats.gutPctA)}%`, background: "var(--color-brand)" }}
                  />
                </div>
                <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                  {parseFloat(communityStats.gutPctA).toFixed(1)}% / {parseFloat(communityStats.gutPctB).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-xs mb-2" style={{ color: "var(--color-subtle)" }}>
                  Final picks — {game.companyATicker}
                </p>
                <div className="h-2 rounded-full overflow-hidden mb-1" style={{ background: "var(--color-surface-raised)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${parseFloat(communityStats.finalPctA)}%`, background: "var(--color-brand)" }}
                  />
                </div>
                <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                  {parseFloat(communityStats.finalPctA).toFixed(1)}% / {parseFloat(communityStats.finalPctB).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-xs mb-2" style={{ color: "var(--color-subtle)" }}>
                  Validation correct
                </p>
                <div className="h-2 rounded-full overflow-hidden mb-1" style={{ background: "var(--color-surface-raised)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${parseFloat(communityStats.validationCorrectPct)}%`, background: "var(--color-success)" }}
                  />
                </div>
                <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                  {parseFloat(communityStats.validationCorrectPct).toFixed(1)}%
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Where next — the reader just finished a full matchup; give them
            today's, more like this one, and a way to pass it on. */}
        <div className="card-glass p-6 mt-5 animate-fade-up delay-200" style={{ borderColor: "var(--color-gold)" }}>
          <p className="font-display text-xl mb-1" style={{ color: "var(--color-foreground)" }}>
            Think you'd have called it?
          </p>
          <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
            A new matchup goes live every US trading day. Read the research, make your call, and see how you did
            when the market closes. Free, no sign-up, about five minutes.
          </p>
          <div className="flex flex-col gap-2">
            <Link href="/game" className="btn-gold text-sm px-5 py-2.5 justify-center sm:self-start">
              Play today's matchup <ArrowRight size={15} />
            </Link>
            {/* The page itself, no personal result: unfurls into the plain
                matchup card from server/_core/shareCard.ts. */}
            <ShareActions
              text={`${game.companyATicker} vs ${game.companyBTicker}: which stock would you have picked? The research and the result on Munymo.`}
              url={`https://munymo.com${archivePath(game)}`}
              imagePath={`/og/${archiveSlug(game)}.png`}
              imageFileName={`munymo-${archiveSlug(game)}.png`}
              label="Share this matchup"
            />
          </div>

          {related && related.length > 0 && (
            <div className="mt-6">
              <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: "var(--color-brand)" }}>
                More matchups{game.sector && related.some((r) => r.sector === game.sector) ? ` · ${game.sector}` : ""}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {related.map((r) => (
                  <Link
                    key={r.id}
                    href={archivePath(r)}
                    className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm"
                    style={{ background: "var(--color-surface-raised)", color: "var(--color-foreground)" }}
                  >
                    <span className="font-semibold">{r.companyATicker} vs {r.companyBTicker}</span>
                    <span className="ml-auto text-xs" style={{ color: "var(--color-subtle)" }}>{r.gameDate}</span>
                  </Link>
                ))}
              </div>
              <Link href="/research" className="text-sm font-semibold inline-flex items-center gap-1 mt-3" style={{ color: "var(--color-brand)" }}>
                Browse all matchups <ArrowRight size={14} />
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Rendered at the top level so the sheet covers the full viewport on iOS. */}
      {chartTicker && (() => {
        const snap = (research?.chartSnapshot ?? null) as {
          series?: Record<string, { time: number; open: number; high: number; low: number; close: number }[]>;
        } | null;
        const candles = snap?.series?.[chartTicker];
        return (
          <ChartSheet
            ticker={chartTicker}
            companyName={chartTicker === game.companyATicker ? game.companyAName : game.companyBName}
            accentColor={chartTicker === game.companyATicker ? "#009050" : "#1d4ed8"}
            // Archived candles when we have them; otherwise the live chart,
            // which leaks nothing here because the result is on this page.
            archivedCandles={candles && candles.length > 0 ? candles : undefined}
            onClose={() => setChartTicker(null)}
          />
        );
      })()}
    </PublicLayout>
  );
}

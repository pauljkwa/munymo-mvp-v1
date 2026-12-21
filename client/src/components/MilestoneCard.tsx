import { useEffect, useRef } from "react";
import ShareActions from "@/components/ShareActions";
import { SCORE_PART_NAMES, type MilestoneRecord } from "@shared/milestones";
import { shareQuery } from "@shared/shareParams";
import { archivePath, archiveSlug, type SluggableGame } from "@shared/slugs";

/**
 * The record card on a player's 10th, 25th, 50th… scored game: what their own
 * history says, with no decoration (references/milestones-spec-2026-12-21.md).
 * Only ever rendered for the signed-in player whose history it is.
 */
export default function MilestoneCard({ record, game }: { record: MilestoneRecord; game: SluggableGame }) {
  const ref = useRef<HTMLDivElement>(null);
  const { milestone, callsRight, bestRun, avgEarly, avgLate, window: span, strongest, weakest } = record;

  // The card mounts after its data arrives, too late for the browser's own
  // jump to #milestone (and after the app's scroll-to-top on navigation).
  useEffect(() => {
    if (window.location.hash !== "#milestone") return;
    const frame = requestAnimationFrame(() => ref.current?.scrollIntoView({ block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, []);

  const query = shareQuery({
    score: null,
    streak: null,
    called: null,
    confidence: null,
    milestone,
    callsRight,
    bestRun,
  });
  const slug = archiveSlug(game);

  const figures = [
    { value: String(callsRight), caption: "calls right" },
    { value: String(bestRun), caption: "best run" },
    { value: `${avgEarly}→${avgLate}`, caption: `avg score, first ${span} vs last ${span}` },
  ];

  return (
    <div
      id="milestone"
      ref={ref}
      className="card-glass p-5 mb-6 text-center animate-fade-up delay-75"
      style={{ border: "1.5px solid var(--color-brand)", background: "var(--color-brand-muted)" }}
    >
      <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-brand)" }}>
        Your first {milestone} games
      </p>
      <p className="text-sm mb-4" style={{ color: "var(--color-foreground)" }}>
        Here's what your record says.
      </p>
      <div className="grid grid-cols-3 gap-2 mb-4">
        {figures.map((f) => (
          <div key={f.caption} className="min-w-0">
            <p className="text-2xl font-bold font-mono whitespace-nowrap" style={{ color: "var(--color-brand)" }}>
              {f.value}
            </p>
            <p className="text-[0.6875rem] mt-1" style={{ color: "var(--color-muted)" }}>
              {f.caption}
            </p>
          </div>
        ))}
      </div>
      {strongest && weakest && (
        <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
          Strongest part: {SCORE_PART_NAMES[strongest]}. Most points lost on: {SCORE_PART_NAMES[weakest]}.
        </p>
      )}
      <div className="flex justify-center">
        <ShareActions
          text={`${milestone} games on Munymo. ${callsRight} calls right, best run ${bestRun}.`}
          url={`https://munymo.com${archivePath(game)}${query}`}
          imagePath={`/og/${slug}.png${query}`}
          imageFileName={`munymo-${milestone}-games.png`}
          label={`Share your ${milestone}`}
        />
      </div>
    </div>
  );
}

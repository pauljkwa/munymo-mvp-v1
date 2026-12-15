import { useAuth } from "@/_core/hooks/useAuth";
import { lessonPath } from "@shared/slugs";
import { SettlementNote } from "@/components/SettlementNote";
import { isDeadHeat, pickIsCorrect } from "@shared/settlement";
import { displayCompanyName } from "@shared/companyName";
import MoByline from "@/components/MoByline";
import { SignInButton, SignUpButton } from "@clerk/clerk-react";
import { trpc } from "@/lib/trpc";
import { withReferralParams } from "@/lib/utils";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import PublicLayout from "@/components/PublicLayout";
import { usePageMeta } from "@/hooks/usePageMeta";
import { ChartSheet } from "@/components/ChartSheet";
import { MetricExplanationSheet } from "@/components/MetricExplanationSheet";
import { metricGroupInfo } from "@/lib/metricGroups";
import { selectLessonOfTheDay } from "@/lib/lessonOfTheDay";
import { ALL_LEVELS } from "@/content/lessons";
import { toast, type ExternalToast } from "sonner";
import { ValidationModal } from "@/components/ValidationModal";
import ResultReminderPrompt from "@/components/ResultReminderPrompt";
import MoreToPlay from "@/components/MoreToPlay";
import LeaderboardNamePrompt from "@/components/LeaderboardNamePrompt";
import { InstallCard } from "@/components/InstallCard";
import { PostSignupSetup } from "@/components/PostSignupSetup";
import { StandaloneWelcome } from "@/components/StandaloneWelcome";
import { currentPlatform } from "@/lib/platform";
import { isStandalone } from "@/hooks/usePushNotifications";
import { trackEvent } from "@/lib/analytics";
import { trackGuestStep } from "@/lib/funnel";
import {
  type GuestPick,
  type ReplayStep,
  clearGuestPick,
  listGuestPicks,
  planReplay,
  pruneGuestPicks,
  readGuestPick,
  writeGuestPick,
} from "@/lib/guestPick";
import {
  Brain,
  BookOpen,
  CheckCircle2,
  Lock,
  ArrowRight,
  Clock,
  AlertCircle,
  TrendingUp,
  Loader2,
  Timer,
  Lightbulb,
  Trophy,
  BarChart2,
  X as XIcon,
  ExternalLink,
  GraduationCap,
  CalendarPlus,
  ChevronDown,
} from "lucide-react";
import { downloadResultReminder, gameDayLabel, resultTimeFor } from "@/lib/calendar";
import { sideFromPickParam, withoutPickParam } from "@/lib/pickParam";
import {
  SCORE_WEIGHTS,
  CONFIDENCE_TABLE,
  CONFIDENCE_LABELS,
  PRICE_TREND_LABEL,
  type ConfidenceLevel,
} from "@shared/const";

const ALL_LESSONS_FLAT = ALL_LEVELS.flatMap((level) => level.lessons);

type GameStep = "gut" | "research" | "reason" | "final" | "submitted";

const CONFIDENCE_LEVELS: ConfidenceLevel[] = ["tossup", "leaning", "confident"];

/**
 * One confidence choice, spelled out: "Leaning · +18 if right, +10 if wrong".
 * The numbers come from CONFIDENCE_TABLE and SCORE_WEIGHTS, never typed here.
 */
const confidenceRow = (level: ConfidenceLevel) => {
  const [ifRight, ifWrong] = CONFIDENCE_TABLE[level];
  const right = Math.round(SCORE_WEIGHTS.conf * ifRight);
  const wrong = Math.round(SCORE_WEIGHTS.conf * ifWrong);
  return {
    label: CONFIDENCE_LABELS[level],
    points: right === wrong ? `+${right} either way` : `+${right} if right, +${wrong} if wrong`,
  };
};

const choiceStyle = (selected: boolean) => ({
  background: selected ? "var(--color-brand)" : "var(--color-surface-raised)",
  color: selected ? "var(--color-brand-foreground)" : "var(--color-foreground)",
  border: `1px solid ${selected ? "var(--color-brand)" : "var(--color-border)"}`,
});

/**
 * Confirmation messages sit at the bottom, above the fixed action bar (and the
 * tab bar for signed-in players), so they never cover the header or the
 * matchup the player is looking at (first-visit spec 2026-12-12).
 */
const BOTTOM_TOAST: ExternalToast = {
  position: "bottom-center",
  style: { marginBottom: "calc(env(safe-area-inset-bottom, 0px) + 140px)" },
};
const notify = {
  success: (message: string, opts?: ExternalToast) => toast.success(message, { ...BOTTOM_TOAST, ...opts }),
  error: (message: string, opts?: ExternalToast) => toast.error(message, { ...BOTTOM_TOAST, ...opts }),
};

/**
 * "Result: Tuesday about 6 AM your time, after the US market closes." in the
 * player's own time zone. Once that moment has passed and the result isn't up
 * yet, say so rather than naming a time in the past.
 */
function resultLine(gameDate: string, withReason = true): string {
  const r = resultTimeFor(gameDate);
  if (r.at.getTime() <= Date.now()) return "Result: due any time now.";
  return `Result: ${r.phrase}${withReason ? ", after the US market closes" : ""}.`;
}

const sameLabel = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Both companies' values for each highlighted metric. Research metric keys are
 * prefixed with the ticker ("NEE — Revenue Growth"); strip it to match Mo's
 * highlighted labels. "Price trend" has no values: the player reads the chart.
 */
function highlightedValues(
  metrics: Record<string, string> | null | undefined,
  highlighted: string[],
  tickerA: string,
  tickerB: string
): { label: string; valueA: string | null; valueB: string | null }[] {
  // Live labels are "VST Market Cap" (space only); older games used "AMD — Market Cap".
  // The separator is optional, or today's four never match and every value shows "—".
  const strip = (label: string, ticker: string) => {
    const m = label.match(new RegExp(`^${ticker}\\s*(?:[—\\-:]\\s*)?(.+)$`, "i"));
    return m ? m[1] : null;
  };
  const a = new Map<string, string>();
  const b = new Map<string, string>();
  for (const [key, value] of Object.entries(metrics ?? {})) {
    const sa = strip(key, tickerA);
    const sb = strip(key, tickerB);
    if (sa) a.set(sa.trim().toLowerCase(), value);
    else if (sb) b.set(sb.trim().toLowerCase(), value);
  }
  return highlighted.map((label) =>
    sameLabel(label, PRICE_TREND_LABEL)
      ? { label, valueA: null, valueB: null }
      : {
          label,
          valueA: a.get(label.trim().toLowerCase()) ?? "—",
          valueB: b.get(label.trim().toLowerCase()) ?? "—",
        }
  );
}

// ─── Timed Validation Modal ───────────────────────────────────────────────────


// ─── Main DailyGame Component ─────────────────────────────────────────────────

export default function DailyGame() {
  usePageMeta({ title: "Today's Game | Munymo" });
  const { isAuthenticated, likelyAuthenticated } = useAuth();
  // Guest play (references/guest-play-spec.md): a signed-out visitor plays
  // today's game with picks held in their browser. likelyAuthenticated uses
  // the stored sign-in hint until Clerk loads, so a returning player never
  // flashes the guest branch, and a new visitor can play at once even if
  // Clerk is slow or blocked.
  const isGuest = !isAuthenticated && !likelyAuthenticated;
  // A guest who keeps the tab open after picking gets the result without
  // reloading: once the result publishes, getToday moves on to the next game
  // and the "Your last pick" card shows how they did.
  const [guestWaiting, setGuestWaiting] = useState(false);
  const { data: game, isLoading } = trpc.games.getToday.useQuery(undefined, {
    refetchInterval: guestWaiting ? 2 * 60 * 1000 : false,
  });
  const { data: recentPublished } = trpc.games.listArchive.useQuery(
    { limit: 1, offset: 0 },
    { staleTime: 5 * 60 * 1000 }
  );
  const previousGame = recentPublished?.[0] ?? null;

  const { data: myPick, isLoading: isLoadingPick } = trpc.picks.getMyPick.useQuery(
    { gameId: game?.id ?? 0 },
    { enabled: !!game?.id && isAuthenticated }
  );

  const { data: research } = trpc.games.getResearch.useQuery(
    { gameId: game?.id ?? 0 },
    { enabled: !!game?.id }
  );

  const { data: validationQ } = trpc.games.getValidationQuestion.useQuery(
    { gameId: game?.id ?? 0 },
    { enabled: !!game?.id }
  );

  const { data: learnProgress } = trpc.learn.getProgress.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  const [lessonCardDismissed, setLessonCardDismissed] = useState(false);
  useEffect(() => {
    if (!game?.gameDate) return;
    setLessonCardDismissed(localStorage.getItem(`learn-lod-dismissed-${game.gameDate}`) === "1");
  }, [game?.gameDate]);

  const lessonOfTheDay =
    game && research
      ? selectLessonOfTheDay({
          gameId: game.id,
          gameDate: game.gameDate,
          metrics: (research.metrics as Record<string, string>) ?? {},
          pairingRationale: game.pairingRationale ?? null,
          completedLessonIds: (learnProgress ?? []).map((p) => p.lessonId),
          lessons: ALL_LESSONS_FLAT,
        })
      : null;

  const dismissLessonCard = () => {
    if (!game?.gameDate) return;
    localStorage.setItem(`learn-lod-dismissed-${game.gameDate}`, "1");
    setLessonCardDismissed(true);
  };

  // Fire-and-forget: log clicks on the source-article link for referral reporting.
  const recordOutboundClick = trpc.games.recordOutboundClick.useMutation();

  const [step, setStep] = useState<GameStep>("gut");
  // Every step opens at the top of the page. The header shrinks after the gut
  // step, and on an iPhone the old scroll position was kept, so the research
  // opened two thirds of the way down.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    const raf = requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => cancelAnimationFrame(raf);
  }, [step]);
  // Set when a signed-out player in the iPhone home screen app chooses
  // "Just let me play" over signing in (see StandaloneWelcome below).
  const [standaloneGuestOk, setStandaloneGuestOk] = useState(() => {
    try {
      return sessionStorage.getItem("munymo-standalone-guest") === "1";
    } catch {
      return false;
    }
  });
  const [showFullResearch, setShowFullResearch] = useState(false);
  const researchNotesRef = useRef<HTMLDivElement>(null);

  const toggleFullResearch = (next: boolean) => {
    setShowFullResearch(next);
    requestAnimationFrame(() =>
      researchNotesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  };

  // Scoring v2 applies only to games Mo staged with highlighted metrics.
  // Games without them run the legacy flow and copy unchanged.
  const highlightedMetrics: string[] | null = game?.highlightedMetrics ?? null;
  const isV2 = highlightedMetrics !== null;

  const goToFinalStep = () => {
    setStep(isV2 ? "reason" : "final");
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  };

  const [gutSelection, setGutSelection] = useState<"A" | "B" | null>(null);
  const [finalSelection, setFinalSelection] = useState<"A" | "B" | null>(null);
  // Scoring v2: "your reason" and confidence
  const [reasonMetric, setReasonMetric] = useState<string | null>(null);
  const [reasonSide, setReasonSide] = useState<"A" | "B" | null>(null);
  const [confidence, setConfidence] = useState<ConfidenceLevel | null>(null);

  // Chart panel state (hoisted here because hooks can't be inside IIFEs)
  const [chartTicker, setChartTicker] = useState<string | null>(null);
  const [chartName, setChartName] = useState("");
  const [chartColor, setChartColor] = useState("#009050");

  // Validation modal state
  const [modalPhase, setModalPhase] = useState<"confirm" | "question" | "reveal" | "result" | null>(null);
  const [validationResult, setValidationResult] = useState<{ isCorrect: boolean; correctAnswer?: string } | null>(null);

  // Sync step with existing pick on load
  useEffect(() => {
    if (myPick?.finalSelection) setStep("submitted");
    else if (myPick?.gutSelection) setStep("research");
  }, [myPick]);

  // Restore the scoring v2 reason and confidence after a reload.
  useEffect(() => {
    if (!myPick) return;
    if (myPick.reasonMetric) setReasonMetric(myPick.reasonMetric);
    if (myPick.reasonSide === "A" || myPick.reasonSide === "B") setReasonSide(myPick.reasonSide);
    if (myPick.confidence) setConfidence(myPick.confidence as ConfidenceLevel);
  }, [myPick]);

  // ── Guest play ──
  const [guestPick, setGuestPick] = useState<GuestPick | null>(null);
  const [lastGuestPick, setLastGuestPick] = useState<GuestPick | null>(null);
  useEffect(() => {
    setGuestWaiting(isGuest && Boolean(guestPick?.final));
  }, [isGuest, guestPick?.final]);
  const saveGuestPick = (next: GuestPick) => {
    writeGuestPick(next);
    setGuestPick(next);
  };

  // Restore a returning guest to where they left off.
  useEffect(() => {
    if (!game?.id) return;
    pruneGuestPicks(game.id);
    const stored = readGuestPick(game.id);
    setGuestPick(stored);
    setLastGuestPick(listGuestPicks().find((p) => p.gameId !== game.id && p.final) ?? null);
    if (!isGuest) return;
    if (!stored) {
      // A new game arrived while the tab was open (the old one published):
      // start the guest fresh on it.
      setStep("gut");
      setGutSelection(null);
      setFinalSelection(null);
      return;
    }
    setGutSelection(stored.gut);
    if (stored.final) {
      setFinalSelection(stored.final);
      setStep("submitted");
    } else {
      setStep("research");
    }
  }, [game?.id, isGuest]);

  // Guest funnel: did this visitor find a game they could play, or a locked one?
  useEffect(() => {
    if (!isGuest || !game?.id) return;
    if (game.status === "active") trackGuestStep("game_seen", game.id);
    else if (!readGuestPick(game.id)?.final) trackGuestStep("locked_seen", game.id);
  }, [isGuest, game?.id, game?.status]);

  // /game?pick=a|b comes from the home page's two company buttons. It only
  // PRESELECTS that card on the gut step; the visitor still taps Confirm,
  // because a gut pick can't be changed once saved. Ignored when a gut pick
  // already exists (server or this browser) or the game is locked. Read once,
  // then removed from the address so a refresh or a shared link can't re-apply it.
  const pickParamHandled = useRef(false);
  useEffect(() => {
    if (pickParamHandled.current || !game?.id) return;
    // Wait until we know whether a server-side pick exists.
    if (!isGuest && (!isAuthenticated || isLoadingPick)) return;
    pickParamHandled.current = true;
    const search = window.location.search;
    const side = sideFromPickParam({
      search,
      locked: game.status === "locked" || game.status === "result_published",
      hasGutPick: Boolean(myPick?.gutSelection) || Boolean(isGuest && readGuestPick(game.id)?.gut),
    });
    if (side) setGutSelection(side);
    if (new URLSearchParams(search).has("pick")) {
      window.history.replaceState(window.history.state, "", withoutPickParam(window.location.href));
    }
  }, [game?.id, game?.status, isGuest, isAuthenticated, isLoadingPick, myPick?.gutSelection]);

  // On sign-in, submit the guest's stored picks through the normal protected
  // mutations, so lockout and scoring stay server-enforced. The account's own
  // pick always wins (planReplay).
  const utils = trpc.useUtils();
  const replayGut = trpc.picks.submitGut.useMutation();
  const replayFinal = trpc.picks.submitFinal.useMutation();
  const replayValidation = trpc.picks.submitValidation.useMutation();
  const replayStarted = useRef(false);
  const [justConverted, setJustConverted] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || isLoadingPick || !game?.id || replayStarted.current) return;
    const stored = readGuestPick(game.id);
    if (!stored) return;
    replayStarted.current = true;
    const gameId = game.id;
    const steps = planReplay(stored, myPick);
    if (steps.length === 0) {
      clearGuestPick(gameId);
      setGuestPick(null);
      return;
    }
    (async () => {
      const done: ReplayStep[] = [];
      let quizCorrect: boolean | undefined;
      let failure: { message: string } | undefined;
      try {
        for (const stepName of steps) {
          if (stepName === "gut") await replayGut.mutateAsync({ gameId, selection: stored.gut });
          if (stepName === "final" && stored.final) {
            await replayFinal.mutateAsync({
              gameId,
              selection: stored.final,
              ...(stored.reasonMetric && stored.reasonSide && stored.confidence
                ? { reasonMetric: stored.reasonMetric, reasonSide: stored.reasonSide, confidence: stored.confidence }
                : {}),
            });
          }
          if (stepName === "validation" && stored.validationAnswer) {
            const r = await replayValidation.mutateAsync({
              gameId,
              answer: stored.validationAnswer,
              answerTimeMs: stored.answerTimeMs ?? 0,
            });
            quizCorrect = r.isCorrect;
          }
          done.push(stepName);
        }
      } catch (e) {
        failure = e as { message: string };
      }
      clearGuestPick(gameId);
      setGuestPick(null);
      await utils.picks.getMyPick.invalidate({ gameId });
      if (done.length === 0) {
        // Locked while they were deciding. A locked game with no pick sends
        // them on to /practice via the existing missed-game redirect.
        notify.error("Today's game locked before your pick could be saved. Your account is ready, so tomorrow's game counts.", { duration: 10000 });
        return;
      }
      trackEvent("guest_converted");
      trackGuestStep("converted", gameId);
      setJustConverted(true);
      if (quizCorrect !== undefined && stored.quizCorrect === undefined) {
        // Answered before guests were shown the verdict: pause, then reveal.
        setValidationResult({ isCorrect: quizCorrect });
        setModalPhase("reveal");
      } else if (failure) {
        notify.error(failure.message);
      } else {
        notify.success("You're in! Your pick is locked in and will be scored at the close.");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, isLoadingPick, game?.id, myPick]);

  /**
   * Someone who arrives after lockout with no pick can't play today at all —
   * the old dead end was a locked game and "come back tomorrow", which is how
   * the first real signup was lost. Send them to the archive instead, where
   * there is something they CAN play right now.
   *
   * Deliberately only when they have NO gut selection: a player who already
   * picked is coming back to see their own game, and must not be hijacked.
   * Signed-out visitors are left alone too — they get the sign-in prompt, and
   * /practice would only bounce them to the same place.
   */
  const [, navigate] = useLocation();
  const cannotPlayToday =
    isAuthenticated &&
    !isLoadingPick &&
    Boolean(game) &&
    (game?.status === "locked" || game?.status === "result_published") &&
    !myPick?.gutSelection;

  useEffect(() => {
    if (cannotPlayToday) navigate("/practice?missed=1", { replace: true });
  }, [cannotPlayToday, navigate]);

  const submitGut = trpc.picks.submitGut.useMutation({
    onSuccess: () => {
      setStep("research");
      notify.success("Gut pick saved. Now read the research.");
    },
    onError: (e: { message: string }) => notify.error(e.message),
  });

  const submitFinal = trpc.picks.submitFinal.useMutation({
    onSuccess: () => {
      if (game?.id) {
        utils.picks.getMyPick.invalidate({ gameId: game.id });
        utils.games.getCommunityStats.invalidate({ gameId: game.id });
      }
      // The reading check opens straight away; the old amber "read before
      // continuing" screen in between is gone (first-visit spec 2026-12-12).
      if (validationQ) {
        setModalPhase("question");
      } else {
        setStep("submitted");
        notify.success("Final pick submitted. Good luck!");
      }
    },
    onError: (e: { message: string }) => notify.error(e.message),
  });

  const submitValidation = trpc.picks.submitValidation.useMutation({
    onSuccess: (data) => {
      if (game?.id) {
        utils.picks.getMyPick.invalidate({ gameId: game.id });
        utils.games.getCommunityStats.invalidate({ gameId: game.id });
      }
      setValidationResult({ isCorrect: data.isCorrect });
      setModalPhase("result");
    },
    onError: (e: { message: string }) => {
      notify.error(e.message);
      setModalPhase(null);
      setStep("submitted");
    },
  });

  const checkGuestAnswer = trpc.games.checkGuestAnswer.useMutation();

  const handleCloseModal = () => {
    setModalPhase(null);
    setStep("submitted");
    notify.success(
      isGuest && game ? `All done! ${resultLine(game.gameDate, false)}` : "All done — your picks are locked in!"
    );
  };

  if (isLoading) {
    return (
      <PublicLayout>
        <div className="container py-24 flex justify-center">
          <Loader2 size={32} className="animate-spin" style={{ color: "var(--color-brand)" }} />
        </div>
      </PublicLayout>
    );
  }

  // Wait for myPick to resolve before rendering the game UI so the step
  // doesn't flicker from "gut" to the correct step on navigation back
  if (isAuthenticated && isLoadingPick) {
    return (
      <PublicLayout>
        <div className="container py-24 flex justify-center">
          <Loader2 size={32} className="animate-spin" style={{ color: "var(--color-brand)" }} />
        </div>
      </PublicLayout>
    );
  }

  // iPhone home screen app, signed out: Apple keeps its sign-in separate from
  // Safari, so a player who just added the icon would land on the guest game
  // and think they were starting again. Greet them with sign-in first.
  if (isGuest && !standaloneGuestOk && currentPlatform() === "ios-standalone") {
    return (
      <PublicLayout>
        <div className="container py-16">
        <StandaloneWelcome
            onPlayAsGuest={() => {
              setStandaloneGuestOk(true);
              try {
                sessionStorage.setItem("munymo-standalone-guest", "1");
              } catch {
                /* still honoured for this page view */
              }
            }}
          />
        </div>
      </PublicLayout>
    );
  }

  if (!game) {
    return (
      <PublicLayout>
        <div className="container py-24 text-center">
          <AlertCircle size={48} className="mx-auto mb-6" style={{ color: "var(--color-muted)" }} />
          <h2 className="font-display mb-3" style={{ color: "var(--color-foreground)" }}>
            No Game Today
          </h2>
          <p style={{ color: "var(--color-muted)" }}>
            There is no active game scheduled for today — usually a US market holiday. The next
            matchup goes live after the next trading session.
          </p>
          {/* Same alternatives as every other "nothing live" state; this was
              the one dead end left in the product. */}
          <div className="max-w-3xl mx-auto text-left mt-8">
            <MoreToPlay />
          </div>
        </div>
      </PublicLayout>
    );
  }

  const isLocked = game.status === "locked" || game.status === "result_published";
  const lockoutTime = game.lockoutAt ? new Date(game.lockoutAt) : null;
  // True only when the cron auto-submitted at lockout (finalSubmittedAt >= lockoutAt).
  // Using timing avoids false positives for players who rationally pick the same gut+final.
  const wasAutoSubmitted = (() => {
    if (!myPick?.finalSubmittedAt || !lockoutTime) return false;
    return new Date(myPick.finalSubmittedAt) >= lockoutTime;
  })();

  // Step in words, not dots: "Step 2 of 5 · Read the research".
  const stepLabels: GameStep[] = isV2
    ? ["gut", "research", "reason", "final", "submitted"]
    : ["gut", "research", "final", "submitted"];
  const stepNames = isV2
    ? ["Gut pick", "Read the research", "Your reason", "Final pick", "Reading check"]
    : ["Gut pick", "Read the research", "Final pick", "Reading check"];
  const currentIndex = stepLabels.indexOf(step);
  const stepLine =
    step === "submitted" ? null : `Step ${currentIndex + 1} of ${stepNames.length} · ${stepNames[currentIndex]}`;

  const day = gameDayLabel(game.lockoutAt);
  const gutSide: "A" | "B" | null = myPick?.gutSelection ?? guestPick?.gut ?? gutSelection;
  const nameOfSide = (side: "A" | "B" | null) =>
    side === "A" ? displayCompanyName(game.companyAName) : side === "B" ? displayCompanyName(game.companyBName) : "";
  const tickerOfSide = (side: "A" | "B" | null) =>
    side === "A" ? game.companyATicker : side === "B" ? game.companyBTicker : "";
  const otherSide = (side: "A" | "B") => (side === "A" ? "B" : "A");

  const finishResearch = () => {
    if (isGuest) trackGuestStep("research_done", game.id);
    goToFinalStep();
  };
  const continueFromReason = () => {
    setStep("final");
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  };
  const submitFinalPick = () => {
    if (!finalSelection || !game.id) return;
    if (isV2 && (!reasonMetric || !reasonSide || !confidence)) return;
    const v2Fields = isV2 && reasonMetric && reasonSide && confidence
      ? { reasonMetric, reasonSide, confidence }
      : {};
    if (isGuest) {
      saveGuestPick({
        ...(guestPick ?? { gameId: game.id, gut: gutSelection ?? finalSelection, savedAt: Date.now() }),
        final: finalSelection,
        ...v2Fields,
        savedAt: Date.now(),
      });
      trackEvent("guest_final_pick");
      trackGuestStep("final_pick", game.id);
      if (validationQ) setModalPhase("question");
      else setStep("submitted");
      return;
    }
    submitFinal.mutate({ gameId: game.id, selection: finalSelection, ...v2Fields });
  };

  // Each step's main button, drawn inside the step at the point it's needed.
  const barAction: BarAction | null = isLocked
    ? null
    : step === "research"
    ? {
        label: isV2 ? "I've read it. Choose my reason" : "I've read it. Make my final pick",
        onClick: finishResearch,
      }
    : step === "reason" && isV2
    ? { label: "Continue to final pick", onClick: continueFromReason, disabled: !reasonMetric || !reasonSide }
    : step === "final"
    ? {
        label: "Submit final pick",
        icon: "lock",
        onClick: submitFinalPick,
        disabled: !finalSelection || submitFinal.isPending || (isV2 && !confidence),
        pending: submitFinal.isPending,
      }
    : null;

  const stepButton = barAction ? (
    <button
      className="btn-brand w-full justify-center mt-5"
      disabled={barAction.disabled}
      onClick={barAction.onClick}
    >
      {barAction.pending ? <Loader2 size={16} className="animate-spin" /> : null}
      {barAction.label}
      {barAction.icon === "lock" ? <Lock size={16} /> : <ArrowRight size={16} />}
    </button>
  ) : null;

  // A guest who has made their picks sees one closed "While you wait" row
  // instead of the lesson question, more games and yesterday's result stacked
  // below the account ask.
  const guestFinished = isGuest && step === "submitted";

  const yesterdayCard = previousGame ? (() => {
    const perfA = previousGame.companyAPerf != null ? parseFloat(String(previousGame.companyAPerf)) : null;
    const perfB = previousGame.companyBPerf != null ? parseFloat(String(previousGame.companyBPerf)) : null;
    const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
    const winnerTicker = previousGame.winner === "A" ? previousGame.companyATicker : previousGame.companyBTicker;
    return (
      <a
        href={`/game/${previousGame.id}/result`}
        className="block mt-6 animate-fade-up"
        style={{ textDecoration: "none" }}
      >
        <div
          className="card-glass p-4 transition-all hover:shadow-md"
          style={{ borderColor: "var(--color-border)" }}
        >
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-subtle)" }}>
              Yesterday's Result
            </p>
            <span className="text-xs font-semibold" style={{ color: "var(--color-brand)" }}>
              View full result →
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["A", "B"] as const).map((side) => {
              const ticker = side === "A" ? previousGame.companyATicker : previousGame.companyBTicker;
              const perf = side === "A" ? perfA : perfB;
              const isWinner = previousGame.winner === side;
              const perfColor = perf == null ? "var(--color-subtle)" : perf >= 0 ? "var(--color-success)" : "var(--color-danger)";
              return (
                <div
                  key={side}
                  className="rounded-xl p-3 flex items-center justify-between gap-2"
                  style={{
                    background: isWinner ? "var(--color-brand)10" : "var(--color-surface-raised)",
                    border: `1px solid ${isWinner ? "var(--color-brand)40" : "var(--color-border)"}`,
                  }}
                >
                  <div className="flex items-center gap-2">
                    {isWinner && <Trophy size={12} style={{ color: "var(--color-brand)", flexShrink: 0 }} />}
                    <span className="text-sm font-bold" style={{ color: isWinner ? "var(--color-brand)" : "var(--color-foreground)" }}>
                      {ticker}
                    </span>
                  </div>
                  {perf != null && (
                    <span className="text-sm font-bold font-mono" style={{ color: perfColor }}>
                      {fmt(perf)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {winnerTicker && !isDeadHeat(previousGame) && (
            <p className="text-xs mt-2 text-center" style={{ color: "var(--color-muted)" }}>
              <span style={{ color: "var(--color-brand)", fontWeight: 600 }}>{winnerTicker}</span> outperformed
            </p>
          )}
          <SettlementNote game={previousGame} className="mt-2" />
        </div>
      </a>
    );
  })() : null;

  return (
    <PublicLayout>
      {/* Chart Sheet — rendered at top level so fixed positioning covers full viewport on iOS */}
      {chartTicker && (
        <ChartSheet
          ticker={chartTicker}
          companyName={chartName}
          accentColor={chartColor}
          onClose={() => setChartTicker(null)}
        />
      )}

      {/* Timed Validation Modal — rendered outside normal flow */}
      {modalPhase && (
        <ValidationModal
          phase={modalPhase}
          question={validationQ ?? null}
          onOpenQuestion={() => setModalPhase("question")}
          onSubmitAnswer={(answer, timeMs) => {
            if (!game.id) return;
            if (isGuest && guestPick) {
              // Guests get the verdict straight away (2026-10-05); the answer
              // and time are kept so they count if the guest creates an account.
              const withAnswer = { ...guestPick, validationAnswer: answer, answerTimeMs: timeMs };
              trackGuestStep("quiz_answered", game.id);
              checkGuestAnswer.mutate(
                { gameId: game.id, answer },
                {
                  onSuccess: ({ isCorrect }) => {
                    saveGuestPick({ ...withAnswer, quizCorrect: isCorrect });
                    setValidationResult({ isCorrect });
                    setModalPhase("result");
                  },
                  onError: () => {
                    saveGuestPick(withAnswer);
                    setModalPhase(null);
                    setStep("submitted");
                  },
                }
              );
              return;
            }
            submitValidation.mutate({ gameId: game.id, answer, answerTimeMs: timeMs });
          }}
          isSubmitting={submitValidation.isPending || checkGuestAnswer.isPending}
          result={validationResult}
          onClose={handleCloseModal}
          guest={isGuest}
          onReveal={() => setModalPhase("result")}
          untimed={isV2}
        />
      )}

      <div className="container py-10 max-w-3xl mx-auto">
        {isGuest && lastGuestPick && <LastGuestPickCard pick={lastGuestPick} />}

        {/* Header. The full version (title, lock times, sector, the two big
            company cards) is only for step 1. From step 2 on it shrinks to one
            line so the research and the choices start near the top of a phone. */}
        {step === "gut" ? (
          <>
            <div className="mb-6 animate-fade-up">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
                <h1 className="font-display text-3xl" style={{ color: "var(--color-foreground)" }}>
                  {day.possessive} Matchup
                </h1>
                {isLocked ? (
                  <span className="status-pill status-locked">
                    <Lock size={11} /> Locked
                  </span>
                ) : (
                  <span className="status-pill status-active">
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                    {/* "Live" on a Saturday for a game that opens Monday read wrong. */}
                    {day.isToday ? "Live" : "Open"}
                  </span>
                )}
              </div>
              {lockoutTime && !isLocked && (
                <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                  <Clock size={13} className="inline -mt-0.5 mr-1.5" />
                  {/* Weekend games lock days away — name the day whenever the lockout isn't today */}
                  Locks {lockoutTime.toDateString() !== new Date().toDateString()
                    ? `${lockoutTime.toLocaleDateString([], { weekday: "long" })} at`
                    : "at"}{" "}
                  {lockoutTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} your time{" "}
                  <span className="whitespace-nowrap" style={{ color: "var(--color-subtle)" }}>
                    ({lockoutTime.toLocaleString("en-US", {
                      ...(lockoutTime.toDateString() !== new Date().toDateString() ? { weekday: "short" } : {}),
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: "America/New_York",
                    })} New York)
                  </span>
                </p>
              )}
              {game.sector && (
                <p className="text-sm mt-1" style={{ color: "var(--color-subtle)" }}>
                  Sector: {game.sector}
                </p>
              )}
            </div>

            {stepLine && (
              <p className="text-sm font-semibold mb-4 animate-fade-up delay-75" style={{ color: "var(--color-brand)" }}>
                {stepLine}
              </p>
            )}

            {/* Company cards: tap one to choose your gut pick */}
            <div className="grid grid-cols-2 gap-4 mb-6 animate-fade-up delay-150">
              {(["A", "B"] as const).map((side) => {
                const name = side === "A" ? game.companyAName : game.companyBName;
                const ticker = side === "A" ? game.companyATicker : game.companyBTicker;
                const isGutSelected = gutSelection === side || myPick?.gutSelection === side;
                const canSelect = !isLocked;

                return (
                  <button
                    key={side}
                    disabled={!canSelect}
                    onClick={() => setGutSelection(side)}
                    className="card-glass p-6 text-center transition-all duration-200"
                    style={{
                      borderColor: isGutSelected ? "var(--color-brand)" : undefined,
                      boxShadow: isGutSelected
                        ? "0 0 0 2px var(--color-brand), 0 8px 32px oklch(0.78 0.14 75 / 0.2)"
                        : undefined,
                      cursor: canSelect ? "pointer" : "default",
                    }}
                  >
                    <div className="ticker-chip mx-auto mb-3">{ticker}</div>
                    <p className="font-semibold text-sm" style={{ color: "var(--color-foreground)" }}>
                      {displayCompanyName(name)}
                    </p>
                    {isGutSelected && (
                      <div
                        className="mt-3 flex items-center justify-center gap-1 text-xs font-semibold"
                        style={{ color: "var(--color-brand)" }}
                      >
                        <CheckCircle2 size={13} /> Selected
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="mb-5 animate-fade-up">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <h1 className="font-display text-xl" style={{ color: "var(--color-foreground)" }}>
                {game.companyATicker} vs {game.companyBTicker}
              </h1>
              {gutSide && (
                <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                  Your gut: <strong style={{ color: "var(--color-foreground)" }}>{tickerOfSide(gutSide)}</strong>
                </p>
              )}
            </div>
            {stepLine && (
              <p className="text-sm font-semibold mt-1" style={{ color: "var(--color-brand)" }}>
                {stepLine}
              </p>
            )}
          </div>
        )}

        {/* Installed iPhone/Android app: offer notifications on open, whatever
            the step. Someone who finished their picks in Safari and then
            installed would otherwise never be asked inside the app. */}
        {isAuthenticated && step !== "research" && isStandalone() && <ResultReminderPrompt />}

        {/* ── Step: Gut ── */}
        {step === "gut" && !isLocked && (
          <div className="card-glass p-6 animate-scale-in">
            <div className="flex items-center gap-3 mb-4">
              <Brain size={20} style={{ color: "var(--color-brand)" }} />
              <h3 style={{ color: "var(--color-foreground)" }}>Gut pick</h3>
            </div>
            <p className="text-sm mb-6" style={{ color: "var(--color-muted)" }}>
              Before reading any research, pick the company you instinctively believe will
              outperform {day.isToday ? "today" : `on ${day.word}`}. Your raw, unfiltered intuition.
            </p>
            <button
              className="btn-brand w-full justify-center"
              disabled={!gutSelection || submitGut.isPending || (!isAuthenticated && !isGuest)}
              onClick={() => {
                if (!gutSelection || !game.id) return;
                if (isGuest) {
                  saveGuestPick({ gameId: game.id, gut: gutSelection, savedAt: Date.now() });
                  trackEvent("guest_gut_pick");
                  trackGuestStep("gut_pick", game.id);
                  setStep("research");
                  notify.success("Gut pick saved. Now read the research.");
                  return;
                }
                submitGut.mutate({ gameId: game.id, selection: gutSelection });
              }}
            >
              {submitGut.isPending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <>Confirm gut pick <ArrowRight size={16} /></>
              )}
            </button>
          </div>
        )}

        {/* ── Step: Research ── */}
        {step === "research" && (
          <div className="animate-scale-in">
            {/* Asked here, right after the gut pick, because that is when the
                player has something riding on the result and is most likely to
                say yes — not on a settings page they may never open. */}
            {isAuthenticated && <ResultReminderPrompt />}
            {/* Guests used to meet the account ask only after the whole game,
                below the fold (2026-12-08: six invited friends, no sign-ups).
                This is the light version, at the moment they first have a pick
                worth keeping. Signing up here replays the gut pick and they
                carry on from this same step. */}
            {isGuest && !isLocked && <GuestEarlyAsk />}
            <div className="card-glass p-6 mb-4">
              <div className="flex items-center gap-3 mb-4">
                <BookOpen size={20} style={{ color: "var(--color-brand)" }} />
                <div>
                  <h3 style={{ color: "var(--color-foreground)" }}>Research</h3>
                  <MoByline />
                </div>
              </div>
              {game.pairingRationale && (
                <div className="mb-5">
                  <p
                    className="text-xs font-semibold uppercase tracking-wider mb-2"
                    style={{ color: "var(--color-brand)" }}
                  >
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
              {research?.content ? (
                <div ref={researchNotesRef} className="scroll-mt-20">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-brand)" }}>
                      {research.researchSummary && !showFullResearch ? "Summary" : "Research Notes"}
                    </p>
                    {research.researchSummary && (
                      <button
                        type="button"
                        onClick={() => toggleFullResearch(!showFullResearch)}
                        className="text-xs font-semibold"
                        style={{ color: "var(--color-brand)" }}
                      >
                        {showFullResearch ? "← Show summary" : "Show full analysis →"}
                      </button>
                    )}
                  </div>
                  {research.researchSummary && !showFullResearch ? (
                    <div>
                      <div className="prose-munymo text-sm whitespace-pre-wrap">
                        {research.researchSummary}
                      </div>
                      <div
                        className="mt-4 rounded-xl p-3 flex items-start gap-2"
                        style={{ background: "var(--color-brand)0d", border: "1px solid var(--color-brand)30" }}
                      >
                        <Lightbulb size={14} className="mt-0.5 shrink-0" style={{ color: "var(--color-brand)" }} />
                        <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                          This is the beginner summary. Tap{" "}
                          <button
                            type="button"
                            onClick={() => toggleFullResearch(true)}
                            className="font-semibold underline"
                            style={{ color: "var(--color-brand)" }}
                          >
                            Show full analysis
                          </button>{" "}
                          for the complete research breakdown.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="prose-munymo text-sm whitespace-pre-wrap">
                      {research.content}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm" style={{ color: "var(--color-subtle)" }}>
                  No additional research notes provided for today's game.
                </p>
              )}

              {/* Company Cards: metrics + chart side by side */}
              {research?.metrics && (() => {
                // Split flat metrics array into per-company groups by ticker prefix
                const allMetrics = Object.entries(research.metrics as Record<string, string>);
                const tickerA = (game.companyATicker ?? "").toUpperCase();
                const tickerB = (game.companyBTicker ?? "").toUpperCase();

                // Match labels that start with the ticker followed by a space, dash, or em-dash
                const matchesTicker = (label: string, ticker: string) => {
                  const upper = label.toUpperCase();
                  return (
                    upper.startsWith(ticker + " ") ||
                    upper.startsWith(ticker + "—") ||
                    upper.startsWith(ticker + "-") ||
                    upper.startsWith(ticker + ":") ||
                    upper === ticker
                  );
                };

                let metricsA = allMetrics.filter(([label]) => matchesTicker(label, tickerA));
                let metricsB = allMetrics.filter(([label]) => matchesTicker(label, tickerB));

                // Fallback: if ticker matching fails (e.g. labels don't include ticker prefix),
                // split the list in half — first half to A, second half to B
                if (metricsA.length === 0 && metricsB.length === 0 && allMetrics.length > 0) {
                  const mid = Math.ceil(allMetrics.length / 2);
                  metricsA = allMetrics.slice(0, mid);
                  metricsB = allMetrics.slice(mid);
                }

                // Order both columns by metric group (The Long Game → Game-Day Setup)
                // so the rows pair up and group header bands can be inserted
                metricsA = [...metricsA].sort((a, b) => metricGroupInfo(a[0]).rank - metricGroupInfo(b[0]).rank);
                metricsB = [...metricsB].sort((a, b) => metricGroupInfo(a[0]).rank - metricGroupInfo(b[0]).rank);

                // Normalise metric labels to strip ticker prefix for display
                // Separator optional: live labels are "VST Market Cap", older ones "AMD — Market Cap".
                const shortLabel = (label: string, ticker: string) =>
                  label.replace(new RegExp(`^${ticker}\\s*(?:[—\\-:]\\s*)?`, "i"), "");

                // Build a unified row list: [{label, valueA, valueB}]
                const metricLabelsA = metricsA.map(([l]) => shortLabel(l, tickerA));
                const metricLabelsB = metricsB.map(([l]) => shortLabel(l, tickerB));
                // Use the longer list as the row driver
                const rowCount = Math.max(metricLabelsA.length, metricLabelsB.length);
                const rows = Array.from({ length: rowCount }, (_, i) => ({
                  labelA: metricLabelsA[i] ?? "",
                  valueA: metricsA[i]?.[1] ?? "—",
                  rawLabelA: metricsA[i]?.[0] ?? "",
                  labelB: metricLabelsB[i] ?? "",
                  valueB: metricsB[i]?.[1] ?? "—",
                  rawLabelB: metricsB[i]?.[0] ?? "",
                  group: metricGroupInfo(metricsA[i]?.[0] ?? metricsB[i]?.[0] ?? ""),
                  highlighted:
                    highlightedMetrics !== null &&
                    highlightedMetrics.some((h) => sameLabel(h, metricLabelsA[i] ?? metricLabelsB[i] ?? "")),
                }));
                const priceTrendHighlighted =
                  highlightedMetrics !== null && highlightedMetrics.some((h) => sameLabel(h, PRICE_TREND_LABEL));
                const highlightChip = (
                  <span
                    className="inline-block self-start rounded-full px-1.5 py-0.5 text-[0.55rem] font-bold uppercase tracking-wider"
                    style={{ background: "oklch(0.85 0.12 80 / 0.7)", color: "oklch(0.35 0.08 70)" }}
                  >
                    Highlighted
                  </span>
                );
                // Only show group header bands when the game actually spans
                // multiple groups (legacy games render exactly as before)
                const showGroupHeaders = new Set(rows.map((r) => r.group.id)).size > 1;

                return (
                  <>
                    <div className="mt-5">
                      <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: "var(--color-brand)" }}>
                        Key Metrics
                      </p>
                      {isV2 && (
                        <p className="text-xs mb-3" style={{ color: "var(--color-muted)" }}>
                          Mo has highlighted the four metrics where these two companies differ most today.
                          You'll be asked which one is your reason.
                        </p>
                      )}

                      {/* Two-column comparison table */}
                      <div
                        className="rounded-xl overflow-hidden"
                        style={{ border: "1px solid var(--color-border)", background: "var(--color-surface)" }}
                      >
                        {/* Column headers */}
                        <div
                          className="grid grid-cols-2"
                          style={{ borderBottom: "2px solid var(--color-border)", background: "var(--color-surface-raised)" }}
                        >
                          {[{ ticker: tickerA, name: game.companyAName ?? "", color: "#009050" }, { ticker: tickerB, name: game.companyBName ?? "", color: "#1d4ed8" }].map((co) => (
                            <div
                              key={co.ticker}
                              className="px-3 py-3 flex items-center gap-2 min-w-0"
                              style={{ borderRight: co.ticker === tickerA ? "1px solid var(--color-border)" : undefined }}
                            >
                              <span
                                className="ticker-chip shrink-0"
                                style={{ fontSize: "0.6rem", background: co.color, color: "#fff", borderColor: co.color }}
                              >
                                {co.ticker}
                              </span>
                              <span className="text-xs font-semibold leading-tight break-words min-w-0" style={{ color: "var(--color-foreground)" }}>
                                {displayCompanyName(co.name)}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Metric rows, banded by group (The Long Game / Game-Day Setup) */}
                        {rows.map((row, i) => (
                          <div key={i}>
                          {showGroupHeaders && (i === 0 || rows[i - 1].group.id !== row.group.id) && (
                            <div
                              className="px-3 py-1.5 text-[0.625rem] font-bold uppercase tracking-widest"
                              style={{
                                color: "var(--color-brand)",
                                background: "var(--color-surface-raised)",
                                borderBottom: "1px solid var(--color-border)",
                                borderTop: i > 0 ? "2px solid var(--color-border)" : undefined,
                              }}
                            >
                              {row.group.title}
                            </div>
                          )}
                          <div
                            className="grid grid-cols-2"
                            style={{
                              borderBottom: i < rows.length - 1 ? "1px solid var(--color-border)" : undefined,
                              background: row.highlighted
                                ? "oklch(0.95 0.07 85 / 0.55)"
                                : i % 2 === 0 ? "var(--color-surface)" : "var(--color-surface-raised)",
                            }}
                          >
                            {/* Company A cell */}
                            <div
                              className="px-3 py-2.5 flex flex-col gap-0.5"
                              style={{ borderRight: "1px solid var(--color-border)" }}
                            >
                              {row.highlighted && highlightChip}
                              <p className="text-[0.625rem] font-semibold uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
                                {row.labelA}
                              </p>
                              <p className="text-sm font-bold font-display" style={{ color: "var(--color-foreground)" }}>
                                {row.valueA}
                              </p>
                              {row.rawLabelA && <MetricExplanationSheet metricLabel={row.rawLabelA} />}
                            </div>
                            {/* Company B cell */}
                            <div className="px-3 py-2.5 flex flex-col gap-0.5">
                              <p className="text-[0.625rem] font-semibold uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
                                {row.labelB}
                              </p>
                              <p className="text-sm font-bold font-display" style={{ color: "var(--color-foreground)" }}>
                                {row.valueB}
                              </p>
                              {row.rawLabelB && <MetricExplanationSheet metricLabel={row.rawLabelB} />}
                            </div>
                          </div>
                          </div>
                        ))}

                        {/* Chart CTAs (highlighted when Price trend is one of Mo's four) */}
                        {priceTrendHighlighted && (
                          <div className="px-3 pt-2 pb-0" style={{ borderTop: "2px solid var(--color-border)", background: "oklch(0.95 0.07 85 / 0.55)" }}>
                            {highlightChip}
                          </div>
                        )}
                        <div
                          className="grid grid-cols-2"
                          style={{
                            borderTop: "2px solid var(--color-border)",
                            background: priceTrendHighlighted ? "oklch(0.95 0.07 85 / 0.55)" : "var(--color-surface-raised)",
                          }}
                        >
                          {[{ ticker: tickerA, name: game.companyAName ?? "", color: "#009050" }, { ticker: tickerB, name: game.companyBName ?? "", color: "#1d4ed8" }].map((co) => (
                            <div
                              key={co.ticker}
                              style={{ borderRight: co.ticker === tickerA ? "1px solid var(--color-border)" : undefined }}
                              className="p-2"
                            >
                              <button
                                onClick={() => { setChartTicker(co.ticker); setChartName(co.name); setChartColor(co.color); }}
                                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all active:scale-95"
                                style={{
                                  background: co.color + "18",
                                  color: co.color,
                                  border: `1px solid ${co.color}40`,
                                }}
                              >
                                <BarChart2 size={13} />
                                View Chart
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Validation question hint */}
            {validationQ && (
              <div
                className="card-glass p-4 mb-4 flex items-start gap-3"
                style={{ borderColor: "var(--color-warning)" }}
              >
                {isV2 ? (
                  <BookOpen size={16} className="mt-0.5 shrink-0" style={{ color: "var(--color-warning)" }} />
                ) : (
                  <Timer size={16} className="mt-0.5 shrink-0" style={{ color: "var(--color-warning)" }} />
                )}
                {isV2 ? (
                  <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                    After your final pick, a{" "}
                    <strong style={{ color: "var(--color-foreground)" }}>reading check</strong>{" "}
                    will open worth <strong style={{ color: "var(--color-foreground)" }}>{SCORE_WEIGHTS.check} points</strong>.
                    No timer. Study the research carefully.
                  </p>
                ) : (
                  <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                    After your final pick, a{" "}
                    <strong style={{ color: "var(--color-foreground)" }}>timed Research Validation Question</strong>{" "}
                    will open worth <strong style={{ color: "var(--color-foreground)" }}>20% of your score</strong>.
                    Study the research carefully.
                  </p>
                )}
              </div>
            )}

            {stepButton}
          </div>
        )}

        {/* ── Step: Your reason (scoring v2 only) ── */}
        {step === "reason" && isV2 && !isLocked && (() => {
          const options = highlightedValues(
            (research?.metrics as Record<string, string> | null) ?? null,
            highlightedMetrics ?? [],
            (game.companyATicker ?? "").toUpperCase(),
            (game.companyBTicker ?? "").toUpperCase()
          );
          return (
            <div className="card-glass p-6 animate-scale-in">
              <div className="flex items-center gap-3 mb-4">
                <Lightbulb size={20} style={{ color: "var(--color-brand)" }} />
                <h3 style={{ color: "var(--color-foreground)" }}>Your reason</h3>
              </div>
              <p className="text-sm font-semibold mb-3" style={{ color: "var(--color-foreground)" }}>
                Which highlighted metric is the main reason for your pick?
              </p>
              <div className="flex flex-col gap-2 mb-6">
                {options.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    onClick={() => {
                      setReasonMetric(o.label);
                      setReasonSide(null);
                    }}
                    className="px-4 py-3 rounded-xl text-sm text-left transition-all"
                    style={choiceStyle(reasonMetric === o.label)}
                  >
                    <span className="font-semibold">{o.label}</span>
                    <span className="block text-xs mt-0.5 opacity-80">
                      {o.valueA === null
                        ? "the chart"
                        : `${game.companyATicker}: ${o.valueA} · ${game.companyBTicker}: ${o.valueB}`}
                    </span>
                  </button>
                ))}
              </div>

              {reasonMetric && (
                <div className="mb-6">
                  <p className="text-sm font-semibold mb-3" style={{ color: "var(--color-foreground)" }}>
                    Which company does {reasonMetric} favor?
                  </p>
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    {(["A", "B"] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setReasonSide(side)}
                        className="px-4 py-3 rounded-xl text-sm font-semibold transition-all"
                        style={choiceStyle(reasonSide === side)}
                      >
                        {side === "A" ? game.companyAName : game.companyBName}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                    The {SCORE_WEIGHTS.reason} reason points are yours if your final pick agrees with the company you
                    name here, and, where a metric has a plain direction, you read it the right way round. There is
                    no answer key for which metric matters most.
                  </p>
                </div>
              )}
              {stepButton}
            </div>
          );
        })()}

        {/* ── Step: Final ── */}
        {step === "final" && !isLocked && (
          <div className="card-glass p-6 animate-scale-in">
            <div className="flex items-center gap-3 mb-4">
              <TrendingUp size={20} style={{ color: "var(--color-brand)" }} />
              <h3 style={{ color: "var(--color-foreground)" }}>Final pick</h3>
            </div>
            <p className="text-sm mb-5" style={{ color: "var(--color-muted)" }}>
              Having reviewed the research, confirm your official prediction. This is the pick
              that will be scored.
            </p>

            {/* The same two cards as the gut step. Neither is preselected, so
                staying put and switching are both deliberate; the gut pick is
                marked so it isn't forgotten. */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              {(["A", "B"] as const).map((side) => {
                const isFinalSelected = finalSelection === side;
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setFinalSelection(side)}
                    className="card-glass p-5 text-center transition-all duration-200"
                    style={{
                      borderColor: isFinalSelected ? "var(--color-brand)" : undefined,
                      boxShadow: isFinalSelected
                        ? "0 0 0 2px var(--color-brand), 0 8px 32px oklch(0.78 0.14 75 / 0.2)"
                        : undefined,
                    }}
                  >
                    <div className="ticker-chip mx-auto mb-3">{tickerOfSide(side)}</div>
                    <p className="font-semibold text-sm" style={{ color: "var(--color-foreground)" }}>
                      {nameOfSide(side)}
                    </p>
                    {gutSide === side && (
                      <p className="mt-2 text-xs" style={{ color: "var(--color-muted)" }}>
                        Your gut pick
                      </p>
                    )}
                    {isFinalSelected && (
                      <div
                        className="mt-2 flex items-center justify-center gap-1 text-xs font-semibold"
                        style={{ color: "var(--color-brand)" }}
                      >
                        <CheckCircle2 size={13} /> Selected
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {isV2 && (
              <div className="mb-2">
                <p className="text-sm font-semibold mb-3" style={{ color: "var(--color-foreground)" }}>
                  How sure are you?
                </p>
                <div className="flex flex-col gap-2 mb-2">
                  {CONFIDENCE_LEVELS.map((level) => {
                    const row = confidenceRow(level);
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setConfidence(level)}
                        className="px-4 py-3 rounded-xl text-sm text-left transition-all"
                        style={choiceStyle(confidence === level)}
                      >
                        <span className="font-semibold">{row.label}</span>
                        <span className="opacity-80"> · {row.points}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                  Toss-up never loses.
                </p>
              </div>
            )}
            {stepButton}
          </div>
        )}

        {/* ── Submitted ── */}
        {/* Guest finish (first-visit spec 2026-12-12): "You're done.", the result
            time in their own time, then the account ask. Nothing else above it. */}
        {step === "submitted" && isGuest && (
          <GuestAskCard
            gameId={game.id}
            gameDate={game.gameDate}
            pickName={nameOfSide(guestPick?.final ?? finalSelection)}
            pickSide={guestPick?.final ?? finalSelection}
            confidenceLabel={guestPick?.confidence ? CONFIDENCE_LABELS[guestPick.confidence] : null}
            quizCorrect={guestPick?.quizCorrect}
            quizAnswered={Boolean(guestPick?.validationAnswer)}
            onRemind={() => downloadResultReminder(game.gameDate, `${game.companyATicker} vs ${game.companyBTicker}`)}
            canAnswerQuiz={Boolean(validationQ) && !guestPick?.validationAnswer && !isLocked}
            onAnswerQuiz={() => setModalPhase("question")}
            status={game.status}
            winner={game.winner ?? null}
          />
        )}
        {step === "submitted" && isGuest && isV2 && guestPick && (
          <div className="mt-4">
            <YourDayCard
              guest
              companyAName={game.companyAName}
              companyBName={game.companyBName}
              finalSide={guestPick.final ?? finalSelection}
              reasonMetric={guestPick.reasonMetric ?? null}
              reasonSide={guestPick.reasonSide ?? null}
              confidence={guestPick.confidence ?? null}
              quiz={
                guestPick.quizCorrect === undefined
                  ? guestPick.validationAnswer ? "answered" : "none"
                  : guestPick.quizCorrect ? "correct" : "incorrect"
              }
            />
          </div>
        )}

        {step === "submitted" && !isGuest && !wasAutoSubmitted && (
          <div
            className="card-glass p-6 text-center animate-scale-in"
            style={{
              borderColor: "var(--color-success)",
              boxShadow: "0 0 0 1px var(--color-success)",
            }}
          >
            <CheckCircle2
              size={36}
              className="mx-auto mb-3"
              style={{ color: "var(--color-success)" }}
            />
            <h3 className="mb-2" style={{ color: "var(--color-foreground)" }}>
              {justConverted ? "Saved to your account" : "Picks Submitted"}
            </h3>
            <p className="text-sm mb-5" style={{ color: "var(--color-muted)" }}>
              Your final pick is locked in. {resultLine(game.gameDate)}
              {justConverted && " We'll email you when it's in."}
            </p>
            {isV2 && (
              <YourDayCard
                companyAName={game.companyAName}
                companyBName={game.companyBName}
                finalSide={myPick?.finalSelection ?? finalSelection}
                reasonMetric={reasonMetric}
                reasonSide={reasonSide}
                confidence={confidence}
                quiz={
                  validationResult
                    ? validationResult.isCorrect ? "correct" : "incorrect"
                    : myPick?.validationAnswer ? "answered" : "none"
                }
              />
            )}
            {validationQ && !myPick?.validationAnswer && !validationResult ? (
              <button
                className="btn-brand w-full justify-center mb-3"
                onClick={() => setModalPhase("question")}
              >
                Answer Validation Question
                <ArrowRight size={16} />
              </button>
            ) : null}
            <Link href="/leaderboard" className="btn-ghost text-sm">
              View Leaderboard
            </Link>
          </div>
        )}

        {/* Nothing live left to play today. Previously this screen ended at
            "results will be published after the game closes" — accurate, and a
            dead end for the seven hours between lockout and the close. */}
        {/* Straight after the account is created: one optional setup block,
            chosen by platform (notifications on Android and desktop, a quiet
            link to the home screen sheet on iPhone, "open in Safari/Chrome"
            inside a social app's browser). Email is the default for everyone,
            so nothing here is required. */}
        {justConverted && step === "submitted" && (
          <div className="mt-4">
            <PostSignupSetup />
          </div>
        )}

        {guestFinished ? (
          <details className="card-glass mt-5 group">
            <summary
              className="cursor-pointer list-none px-5 py-4 flex items-center justify-between font-semibold text-sm"
              style={{ color: "var(--color-foreground)", minHeight: 44 }}
            >
              While you wait
              <ChevronDown size={16} className="transition-transform group-open:rotate-180" style={{ color: "var(--color-subtle)" }} />
            </summary>
            <div className="px-3 pb-4">
              {isV2 && (
                <EarlierLessonCard
                  key={game.id}
                  gameDate={game.gameDate}
                  completedLessonIds={[]}
                />
              )}
              <MoreToPlay />
              {yesterdayCard}
            </div>
          </details>
        ) : (
          <>
            {step === "submitted" && isV2 && (
              <EarlierLessonCard
                key={game.id}
                gameDate={game.gameDate}
                completedLessonIds={(learnProgress ?? []).map((p) => p.lessonId)}
              />
            )}

            {(step === "submitted" || isLocked) && <MoreToPlay />}
          </>
        )}

        {/* ── Auto-submitted (gut pick was submitted by cron at lockout) ── */}
        {(step === "submitted" && !isGuest && wasAutoSubmitted) && (
          <div
            className="card-glass p-6 animate-scale-in"
            style={{ borderColor: "var(--color-warning)", boxShadow: "0 0 0 1px var(--color-warning)" }}
          >
            <div className="flex items-center gap-3 mb-3">
              <Timer size={24} style={{ color: "var(--color-warning)", flexShrink: 0 }} />
              <div>
                <h3 style={{ color: "var(--color-foreground)" }}>Time Ran Out</h3>
                <p className="text-xs" style={{ color: "var(--color-muted)" }}>Your gut pick was automatically submitted</p>
              </div>
            </div>
            <p className="text-sm mb-5" style={{ color: "var(--color-muted)" }}>
              The submission window closed while you were away. Your gut pick —{" "}
              <strong style={{ color: "var(--color-foreground)" }}>
                {myPick?.finalSelection === "A" ? game.companyAName : game.companyBName}
              </strong>{" "}
              — was automatically locked in as your final pick.
            </p>
            {validationQ && (
              <div
                className="p-4 rounded-xl mb-4"
                style={{ background: "var(--color-warning)18", border: "1px solid var(--color-warning)40" }}
              >
                <p className="text-sm font-semibold mb-1" style={{ color: "var(--color-foreground)" }}>
                  {isV2 ? "You can still earn reading-check points" : "You can still earn bonus points"}
                </p>
                <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                  Answer the {isV2 ? "reading check" : "Research Validation Question"} to earn{" "}
                  {isV2 ? (
                    <strong style={{ color: "var(--color-foreground)" }}>{SCORE_WEIGHTS.check} points</strong>
                  ) : (
                    <strong style={{ color: "var(--color-foreground)" }}>20% of your score</strong>
                  )}{isV2 ? "." : " as a bonus."}
                </p>
              </div>
            )}
            {validationQ ? (
              <button
                className="btn-brand w-full justify-center"
                onClick={() => setModalPhase("question")}
              >
                Answer Validation Question
                <ArrowRight size={16} />
              </button>
            ) : (
              <Link href="/leaderboard" className="btn-ghost text-sm">
                View Leaderboard
              </Link>
            )}
          </div>
        )}

        {/* ── Locked without pick ── */}
        {isLocked && step !== "submitted" && !myPick?.finalSelection && (
          <div
            className="card-glass p-6 text-center"
            style={{ borderColor: "var(--color-warning)" }}
          >
            <Lock
              size={36}
              className="mx-auto mb-3"
              style={{ color: "var(--color-warning)" }}
            />
            <h3 className="mb-2" style={{ color: "var(--color-foreground)" }}>
              Game Locked
            </h3>
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>
              The submission window has closed. You did not submit a pick for today's game.
            </p>
            {isGuest && (
              <>
                {/* A locked game used to be a dead end for a visitor: sign up
                    or leave. A past matchup gives them the whole loop, with a
                    score, right now. */}
                <p className="text-sm mt-3" style={{ color: "var(--color-muted)" }}>
                  You don't have to wait for the next one. Play a past matchup now and get your score straight away.
                </p>
                <Link href="/practice?missed=1" className="btn-brand w-full justify-center mt-4">
                  Play a past matchup now
                  <ArrowRight size={16} />
                </Link>
                <SignUpButton mode="modal">
                  <button
                    className="btn-ghost text-sm w-full justify-center mt-3"
                    onClick={() => trackGuestStep("signup_opened")}
                  >
                    Create a free account so tomorrow's game counts
                  </button>
                </SignUpButton>
              </>
            )}
          </div>
        )}

        {/* ── Result + Hindsight Spotlight (shown when result_published) ── */}
        {game.status === "result_published" && (
          <div className="space-y-4 mt-4 animate-fade-up">
            <LeaderboardNamePrompt gameId={game.id} />
            {/* Winner announcement + performance */}
            {game.winner && (() => {
              const perfA = game.companyAPerf != null ? parseFloat(String(game.companyAPerf)) : null;
              const perfB = game.companyBPerf != null ? parseFloat(String(game.companyBPerf)) : null;
              const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
              return (
                <div className="card-glass p-5" style={{ borderColor: "var(--color-brand)", boxShadow: "0 0 0 1px var(--color-brand)" }}>
                  <div className="flex items-center gap-4 mb-4">
                    <Trophy size={28} style={{ color: "var(--color-brand)", flexShrink: 0 }} />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider mb-0.5" style={{ color: "var(--color-brand)" }}>
                        Result
                      </p>
                      <p className="font-semibold" style={{ color: "var(--color-foreground)" }}>
                        {isDeadHeat(game)
                          ? "Dead heat: no winner, every pick counts"
                          : `${game.winner === "A" ? game.companyAName : game.companyBName} outperformed`}
                      </p>
                      {myPick?.finalSelection && (
                        <p className="text-sm mt-0.5" style={{ color: pickIsCorrect(game, myPick.finalSelection) ? "var(--color-success)" : "var(--color-error)" }}>
                          {pickIsCorrect(game, myPick.finalSelection) ? "✓ Your prediction was correct" : "✗ Your prediction was incorrect"}
                        </p>
                      )}
                    </div>
                  </div>
                  <SettlementNote game={game} className="mb-4" />
                  {(perfA != null || perfB != null) && (
                    <div className="grid grid-cols-2 gap-2">
                      {(["A", "B"] as const).map((side) => {
                        const ticker = side === "A" ? game.companyATicker : game.companyBTicker;
                        const name = side === "A" ? game.companyAName : game.companyBName;
                        const perf = side === "A" ? perfA : perfB;
                        const isWinner = game.winner === side;
                        const perfColor = perf == null ? "var(--color-subtle)" : perf >= 0 ? "var(--color-success)" : "var(--color-danger)";
                        return (
                          <div
                            key={side}
                            className="rounded-xl p-3"
                            style={{
                              background: isWinner ? "var(--color-brand)10" : "var(--color-surface-raised)",
                              border: `1px solid ${isWinner ? "var(--color-brand)40" : "var(--color-border)"}`,
                            }}
                          >
                            <div className="flex items-center gap-1.5 mb-1">
                              {isWinner && <Trophy size={11} style={{ color: "var(--color-brand)" }} />}
                              <span className="text-xs font-bold" style={{ color: isWinner ? "var(--color-brand)" : "var(--color-foreground)" }}>
                                {ticker}
                              </span>
                            </div>
                            <p className="text-[0.625rem] mb-1" style={{ color: "var(--color-subtle)" }}>{name}</p>
                            {perf != null && (
                              <span className="text-lg font-bold font-mono" style={{ color: perfColor }}>
                                {fmt(perf)}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* The home screen invitation: offered once the player has come
                back for a result, never on arrival or at sign-up. The card
                itself decides the wording per platform and remembers a
                dismissal (returns once after 30 days, then never). */}
            {isAuthenticated && myPick?.finalSelection && !isStandalone() && <InstallCard />}

            {/* Hindsight Spotlight */}
            {research?.hindsightSpotlight && (
              <div
                className="card-glass p-6"
                style={{ borderColor: "oklch(0.65 0.18 145)", background: "oklch(0.97 0.02 145 / 0.4)" }}
              >
                <div className="flex items-center gap-3 mb-4">
                  <Lightbulb size={20} style={{ color: "oklch(0.55 0.18 145)" }} />
                  <div>
                    <h3 className="text-base font-semibold" style={{ color: "var(--color-foreground)" }}>
                      Hindsight Spotlight
                    </h3>
                    <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                      20/20 hindsight — what we know now that the result is in
                    </p>
                  </div>
                </div>
                <div
                  className="text-sm leading-relaxed whitespace-pre-wrap"
                  style={{ color: "var(--color-muted)" }}
                >
                  {research.hindsightSpotlight}
                </div>
                <MoByline className="mt-3" />
              </div>
            )}

            {/* Lesson of the day — slim, dismissable card */}
            {lessonOfTheDay && !lessonCardDismissed && (
              <div
                className="card-glass p-4 flex items-center gap-3"
                style={{ borderColor: "var(--color-brand)" }}
              >
                <GraduationCap size={20} className="shrink-0" style={{ color: "var(--color-brand)" }} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm" style={{ color: "var(--color-foreground)" }}>
                    📚 Lesson for this matchup: <strong>{lessonOfTheDay.title}</strong>
                    {" — "}
                    {ALL_LEVELS.find((lv) => lv.level === lessonOfTheDay.level)?.goal}
                  </p>
                  <Link
                    href={lessonPath(lessonOfTheDay.id)}
                    className="text-xs font-semibold inline-flex items-center gap-1 mt-1"
                    style={{ color: "var(--color-brand)" }}
                  >
                    Start (3 min) <ArrowRight size={12} />
                  </Link>
                </div>
                <button
                  type="button"
                  onClick={dismissLessonCard}
                  aria-label="Dismiss"
                  className="shrink-0 p-1 rounded-lg"
                  style={{ color: "var(--color-subtle)" }}
                >
                  <XIcon size={16} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Yesterday's result card — after today's game elements, not between them.
            A guest who has finished sees it inside "While you wait" instead. */}
        {/* Not on the research, reason or final steps: there it only adds
            scrolling and pulls attention off the task (Paul, 2026-12-15). */}
        {!guestFinished && (step === "gut" || step === "submitted" || isLocked) && yesterdayCard}
      </div>

      {/* Fixed bar at the foot of the screen: the lockout countdown only, on
          every step, whatever the time left. Each step's button sits in the
          step itself, at the point it's needed (Paul, 2026-12-15: buttons
          pinned to the bottom and a missing countdown confused even him). */}
      {!isLocked && step !== "submitted" && lockoutTime && (
        <BottomBar lockoutTime={lockoutTime} action={null} alwaysCountdown />
      )}
    </PublicLayout>
  );
}

// ─── Bottom Bar (next action + lockout countdown) ─────────────────────────────

type BarAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pending?: boolean;
  icon?: "lock";
};

const HOUR_MS = 60 * 60 * 1000;

function BottomBar({
  lockoutTime,
  action,
  alwaysCountdown,
}: {
  lockoutTime: Date | null;
  action: BarAction | null;
  /** Step 1 shows the countdown whatever the time left; later steps only under an hour. */
  alwaysCountdown: boolean;
}) {
  // The bottom tab bar only exists for signed-in players. For a visitor the
  // bar used to float 56px above the bottom of the screen over the footer,
  // with an empty strip beneath it.
  const { likelyAuthenticated } = useAuth();
  const [timeLeft, setTimeLeft] = useState(() => (lockoutTime ? lockoutTime.getTime() - Date.now() : Infinity));

  useEffect(() => {
    if (!lockoutTime) return;
    const interval = setInterval(() => {
      const remaining = lockoutTime.getTime() - Date.now();
      setTimeLeft(remaining);
      if (remaining <= 0) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [lockoutTime]);

  if (timeLeft <= 0) return null;

  const showCountdown = lockoutTime !== null && (alwaysCountdown || timeLeft < HOUR_MS);
  if (!showCountdown && !action) return null;

  const totalSeconds = Math.floor(timeLeft / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  const isUrgent = timeLeft < 30 * 60 * 1000;    // under 30 min → amber
  const isCritical = timeLeft < 5 * 60 * 1000;   // under 5 min → red
  const isFlashing = timeLeft < 60 * 1000;        // under 1 min → flash

  const bgColor = isCritical
    ? "oklch(0.45 0.2 25)"
    : isUrgent
    ? "oklch(0.45 0.15 60)"
    : "var(--color-primary)";

  const countdown = (
    <div
      className={["flex items-center justify-center gap-3 px-4 py-2.5", isFlashing ? "animate-pulse" : ""].join(" ")}
      style={{ background: bgColor, transition: "background 1s ease" }}
    >
      <Timer size={15} className="shrink-0" style={{ color: "rgba(255,255,255,0.8)" }} />
      <span className="text-white text-sm font-medium" style={{ opacity: 0.9 }}>
        Locks in
      </span>
      <span
        className="text-white font-mono font-bold text-base tabular-nums"
        style={{ letterSpacing: "0.1em" }}
      >
        {hours > 0 ? `${pad(hours)}:` : ""}{pad(minutes)}:{pad(seconds)}
      </span>
      {isCritical && (
        <span className="text-white text-xs font-semibold" style={{ opacity: 0.9 }}>
          — Make your pick now!
        </span>
      )}
    </div>
  );

  return (
    <>
      {/* Spacer so page content isn't hidden behind this bar + bottom nav */}
      <div style={{ height: action ? (showCountdown ? 132 : 88) : 48 }} />
      <div
        className={[
          "fixed left-0 right-0 z-40 shadow-[0_-2px_16px_rgba(0,0,0,0.15)]",
          // On mobile dock on top of the BottomNav tab bar (56px + iOS
          // safe-area inset — keep in sync with BottomNav.tsx); desktop has no
          // tab bar, so sit at bottom-0.
          likelyAuthenticated ? "bottom-[calc(56px+env(safe-area-inset-bottom))] md:bottom-0" : "bottom-0",
        ].join(" ")}
        style={action ? { background: "var(--color-surface)", borderTop: "1px solid var(--color-border)" } : undefined}
      >
        {showCountdown && countdown}
        {action && (
          <div
            className="px-4 pt-3 max-w-3xl mx-auto"
            // Keep the button clear of the iPhone home indicator when there is no tab bar below it.
            style={{ paddingBottom: likelyAuthenticated ? 12 : "calc(12px + env(safe-area-inset-bottom))" }}
          >
            <button
              className="btn-brand w-full justify-center"
              style={{ minHeight: 48 }}
              disabled={action.disabled}
              onClick={action.onClick}
            >
              {action.pending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <>
                  {action.label}
                  {action.icon === "lock" ? <Lock size={15} /> : <ArrowRight size={16} />}
                </>
              )}
            </button>
          </div>
        )}
        {!action && (
          // countdown-only bar keeps its old bottom inset behavior
          <div style={{ background: bgColor, height: likelyAuthenticated ? 0 : "env(safe-area-inset-bottom)" }} />
        )}
      </div>
    </>
  );
}

// ─── Guest Ask Card ───────────────────────────────────────────────────────────

/** Why a free account is worth having. Every item is live today. */
function AccountBenefits() {
  const items = [
    "Your result sent to you when it lands",
    "Your score, streak and place on the monthly leaderboard",
    "Your gut against your research over time",
  ];
  return (
    <ul className="text-sm text-left space-y-1.5 mb-5 mx-auto max-w-sm" style={{ color: "var(--color-foreground)" }}>
      {items.map((t) => (
        <li key={t} className="flex items-start gap-2">
          <CheckCircle2 size={15} className="shrink-0 mt-0.5" style={{ color: "var(--color-success)" }} />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

function CreateAccountButton({ label }: { label: string }) {
  return (
    <SignUpButton mode="modal">
      <button className="btn-brand w-full justify-center" onClick={() => trackGuestStep("signup_opened")}>
        {label}
        <ArrowRight size={16} />
      </button>
    </SignUpButton>
  );
}

/**
 * The light account ask shown to a guest right after the gut pick. Wording is
 * Paul's approved line from the guest-play spec. No "skip" control: carrying
 * on with the research is simply the rest of the page.
 */
function GuestEarlyAsk() {
  return (
    <div
      className="card-glass p-4 mb-4 flex items-center gap-3 flex-wrap animate-fade-up"
      style={{ borderColor: "var(--color-brand)" }}
    >
      <p className="text-sm flex-1 min-w-[12rem]" style={{ color: "var(--color-foreground)" }}>
        <strong>Gut pick saved on this device.</strong>{" "}
        <span style={{ color: "var(--color-muted)" }}>
          Create a free account to lock in your pick, and we'll let you know at the close if you were right.
        </span>
      </p>
      <SignUpButton mode="modal">
        <button
          className="btn-brand text-sm px-4 py-2 justify-center shrink-0"
          onClick={() => trackGuestStep("signup_opened")}
        >
          Create a free account
          <ArrowRight size={14} />
        </button>
      </SignUpButton>
    </div>
  );
}

const NO_CATCH =
  "Free, with no card and no catch. You can turn notifications off or delete the account anytime from your profile.";

/**
 * What a signed-out visitor sees once their picks are made. The guest game is
 * complete (2026-10-05): quiz verdict at once, result on return. The account
 * is pitched on what it adds, never as a gate, and skipping it is never
 * offered as an option (Paul's rule).
 */
function GuestAskCard({
  gameId,
  gameDate,
  pickName,
  pickSide,
  confidenceLabel,
  quizCorrect,
  quizAnswered,
  canAnswerQuiz,
  onAnswerQuiz,
  onRemind,
  status,
  winner,
}: {
  gameId: number;
  gameDate: string;
  pickName: string;
  pickSide: "A" | "B" | null;
  confidenceLabel: string | null;
  quizCorrect?: boolean;
  quizAnswered: boolean;
  canAnswerQuiz: boolean;
  onAnswerQuiz: () => void;
  onRemind: () => void;
  status: string;
  winner: "A" | "B" | null;
}) {
  const isOpen = status === "active" || status === "locked";
  useEffect(() => {
    trackEvent("guest_ask_shown");
    trackGuestStep("ask_shown", gameId);
  }, [gameId]);

  const published = status === "result_published" && winner && pickSide;

  return (
    <div
      className="card-glass p-6 text-center animate-scale-in"
      style={{ borderColor: "var(--color-brand)", boxShadow: "0 0 0 1px var(--color-brand)" }}
    >
      {published ? (
        <>
          <p className="text-sm mb-1" style={{ color: "var(--color-muted)" }}>Your pick</p>
          <h3 className="mb-2" style={{ color: "var(--color-foreground)" }}>{pickName}</h3>
          <p className="mb-5" style={{ color: "var(--color-foreground)" }}>
            {pickSide === winner ? `You were right: ${pickName} came out ahead.` : `Not this time: the other company came out ahead.`}
          </p>
        </>
      ) : (
        <>
          <h3 className="mb-3" style={{ color: "var(--color-foreground)" }}>You're done.</h3>
          <p className="text-sm mb-1" style={{ color: "var(--color-foreground)" }}>
            Your pick: <strong>{pickName}</strong>
            {confidenceLabel ? <> · <strong>{confidenceLabel}</strong></> : null}
          </p>
          <p
            className="text-sm mb-3"
            style={{
              color:
                quizCorrect === undefined ? "var(--color-muted)" : quizCorrect ? "var(--color-success)" : "var(--color-error)",
            }}
          >
            {quizCorrect === undefined
              ? quizAnswered ? "Reading check: answered" : "Reading check: not yet answered"
              : quizCorrect ? "Reading check: correct ✓" : "Reading check: incorrect ✗"}
          </p>
          {/* In the visitor's own time, with the day named: "4pm New York time"
              told nobody when to come back. */}
          <p className="text-sm mb-4 font-semibold" style={{ color: "var(--color-foreground)" }}>
            {resultLine(gameDate)}
          </p>
        </>
      )}

      {/* The account ask comes first: on a phone it used to sit below the
          screen, under the calendar reminder (2026-12-08). */}
      <div className="pt-5 border-t" style={{ borderColor: "var(--color-border)" }}>
        <p className="font-semibold mb-3" style={{ color: "var(--color-foreground)" }}>
          Make it count with a free account
        </p>
        <div className="mb-3">
          <CreateAccountButton label={isOpen ? "Create a free account" : "Create a free account for tomorrow's game"} />
        </div>
        <AccountBenefits />
        <p className="text-xs mb-4" style={{ color: "var(--color-subtle)" }}>{NO_CATCH}</p>
        {canAnswerQuiz && (
          <button className="btn-ghost text-sm w-full justify-center mb-2" onClick={onAnswerQuiz}>
            Answer the research question first
          </button>
        )}
        {!published && isOpen && (
          <button className="btn-ghost text-sm w-full justify-center mb-3" onClick={onRemind}>
            <CalendarPlus size={15} /> Remind me at the close
          </button>
        )}
        <p className="text-sm" style={{ color: "var(--color-muted)" }}>
          Already have an account?{" "}
          <SignInButton mode="modal">
            <button className="underline font-semibold" style={{ color: "var(--color-brand)" }}>
              Sign in
            </button>
          </SignInButton>
        </p>
      </div>
    </div>
  );
}

// ─── Last Guest Pick ──────────────────────────────────────────────────────────

/**
 * Once a result publishes, /game moves on to the next matchup, so a guest
 * returning after the close would otherwise never see how they did. This
 * card shows their most recent previous pick once that game has a result.
 */
function LastGuestPickCard({ pick }: { pick: GuestPick }) {
  const { data: game } = trpc.games.getById.useQuery({ id: pick.gameId });
  if (!game || game.status !== "result_published" || !game.winner || !pick.final) return null;
  const pickName = pick.final === "A" ? game.companyAName : game.companyBName;
  const right = pickIsCorrect(game, pick.final);
  return (
    <div
      className="card-glass p-5 mb-6 animate-fade-up"
      style={{ borderColor: right ? "var(--color-success)" : "var(--color-border)" }}
    >
      <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--color-brand)" }}>
        Your last pick: {game.companyATicker} vs {game.companyBTicker}
      </p>
      <p className="font-semibold mb-1" style={{ color: "var(--color-foreground)" }}>
        {right ? `✓ You were right: ${pickName} came out ahead.` : `✗ Not this time: you picked ${pickName}.`}
      </p>
      {pick.quizCorrect !== undefined && (
        <p className="text-sm mb-2" style={{ color: "var(--color-muted)" }}>
          Research question: {pick.quizCorrect ? "correct" : "incorrect"}.
        </p>
      )}
      <Link href={`/game/${game.id}/result`} className="text-sm font-semibold inline-flex items-center gap-1 mb-4" style={{ color: "var(--color-brand)" }}>
        See the full result and Hindsight Spotlight <ArrowRight size={13} />
      </Link>
      <p className="text-sm mb-3" style={{ color: "var(--color-muted)" }}>
        With a free account, today's game counts toward your score and streak, and we'll send you the result.
      </p>
      <CreateAccountButton label="Create a free account" />
    </div>
  );
}


/**
 * Scoring v2 "Your day" card: what the player chose, what is already banked and
 * what settles at the close. Weights come from SCORE_WEIGHTS, never typed here.
 */
function YourDayCard({
  guest = false,
  companyAName,
  companyBName,
  finalSide,
  reasonMetric,
  reasonSide,
  confidence,
  quiz,
}: {
  /** A signed-out visitor: the points are theirs to keep once they create an account. */
  guest?: boolean;
  companyAName: string;
  companyBName: string;
  finalSide: "A" | "B" | null;
  reasonMetric: string | null;
  reasonSide: "A" | "B" | null;
  confidence: ConfidenceLevel | null;
  quiz: "correct" | "incorrect" | "answered" | "none";
}) {
  const nameOf = (side: "A" | "B" | null) =>
    side === "A" ? displayCompanyName(companyAName) : side === "B" ? displayCompanyName(companyBName) : null;
  const strong = { color: "var(--color-foreground)" };
  const consistent = Boolean(reasonSide && finalSide && reasonSide === finalSide);
  const banked = (consistent ? SCORE_WEIGHTS.reason : 0) + (quiz === "correct" ? SCORE_WEIGHTS.check : 0);
  const finalName = nameOf(finalSide);
  const reasonName = nameOf(reasonSide);
  return (
    <div
      className="rounded-xl p-4 mb-5 text-left text-sm"
      style={{ background: "var(--color-surface-raised)", border: "1px solid var(--color-border)", color: "var(--color-muted)" }}
    >
      <p className="font-semibold mb-3" style={strong}>Your day</p>
      {finalName && (
        <p className="mb-2">
          Final pick: <strong style={strong}>{finalName}</strong>
          {confidence ? <> · <strong style={strong}>{CONFIDENCE_LABELS[confidence]}</strong></> : null}
        </p>
      )}
      {reasonMetric && reasonName && (
        <p className="mb-2">
          Your reason: <strong style={strong}>{reasonMetric}</strong> favors <strong style={strong}>{reasonName}</strong>{" "}
          {consistent ? (
            <span style={{ color: "var(--color-success)" }}>✓ agrees with your pick</span>
          ) : (
            <span style={{ color: "var(--color-error, #dc2626)" }}>✗ your pick disagrees with your reason, so these points are lost</span>
          )}
        </p>
      )}
      <p className="mb-2">
        Reading check:{" "}
        {quiz === "correct" ? (
          <strong style={strong}>correct ✓ ({SCORE_WEIGHTS.check} {guest ? "points" : "banked"})</strong>
        ) : quiz === "incorrect" ? (
          <strong style={strong}>incorrect ✗ (0)</strong>
        ) : quiz === "answered" ? (
          <strong style={strong}>answered</strong>
        ) : (
          <strong style={strong}>not yet answered</strong>
        )}
      </p>
      {guest ? (
        // "Banked" implies an account that holds them. For a visitor the points
        // are theirs to keep, so say that instead (decision 3, 2026-12-12).
        <>
          <p className="mb-2">
            <strong style={strong}>Settles at the close:</strong> the call ({SCORE_WEIGHTS.call}) and your confidence ({SCORE_WEIGHTS.conf})
          </p>
          <p style={{ color: "var(--color-foreground)" }}>
            You've earned {banked} of a possible {SCORE_WEIGHTS.reason + SCORE_WEIGHTS.check} points so far. Create a free account to keep them.
          </p>
        </>
      ) : (
        <>
          <p className="mb-2">
            <strong style={strong}>Banked before the open:</strong> {banked} of {SCORE_WEIGHTS.reason + SCORE_WEIGHTS.check}{" "}
            <span className="text-xs" style={{ color: "var(--color-subtle)" }}>(final marking at the close)</span>
          </p>
          <p className="mb-2">
            <strong style={strong}>Settles at the close:</strong> the call ({SCORE_WEIGHTS.call}) and your confidence ({SCORE_WEIGHTS.conf})
          </p>
          <p className="text-xs" style={{ color: "var(--color-subtle)" }}>
            How today is scored: {SCORE_WEIGHTS.call} / {SCORE_WEIGHTS.reason} / {SCORE_WEIGHTS.conf} / {SCORE_WEIGHTS.check}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Optional, unscored retrieval practice from a lesson the player already knows.
 * Deliberately never calls learn.markComplete; answer state is local only.
 */
function EarlierLessonCard({ gameDate, completedLessonIds }: { gameDate: string; completedLessonIds: string[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  // Rotate by the game DATE, not the game id: ids step by 30,000 a day, so
  // `id % n` landed on the same lesson every day for almost any pool size.
  // A player with no finished lessons draws from the whole curriculum rather
  // than seeing Lesson 1 forever.
  const done = ALL_LESSONS_FLAT.filter((l) => completedLessonIds.includes(l.id));
  const pool = done.length > 0 ? done : ALL_LESSONS_FLAT;
  const dayIndex = Math.floor(Date.parse(`${gameDate}T00:00:00Z`) / 86_400_000);
  const lesson = pool.length > 0 ? pool[((dayIndex % pool.length) + pool.length) % pool.length] : undefined;
  if (!lesson) return null;
  const { quiz } = lesson;
  const options = quiz.questionType === "multiple_choice" ? (quiz.options ?? []) : ["True", "False"];
  const answered = picked !== null;
  const correct = picked === quiz.correctAnswer;
  return (
    <div className="card-glass p-5 mt-5 text-left">
      <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--color-brand)" }}>
        While you wait
      </p>
      <h3 className="mb-1" style={{ color: "var(--color-foreground)" }}>One from an earlier lesson</h3>
      <p className="text-xs mb-4" style={{ color: "var(--color-subtle)" }}>
        Optional and unscored. It has no effect on your streak.
      </p>
      <p className="text-sm font-medium mb-3" style={{ color: "var(--color-foreground)" }}>{quiz.questionText}</p>
      <div className="grid gap-2 mb-3">
        {options.map((opt) => {
          const isPicked = picked === opt;
          const isRight = opt === quiz.correctAnswer;
          const border = answered && isRight ? "var(--color-success)" : isPicked ? "var(--color-error, #dc2626)" : "var(--color-border)";
          return (
            <button
              key={opt}
              disabled={answered}
              onClick={() => setPicked(opt)}
              className="rounded-xl px-4 py-3 text-sm text-left transition-all active:scale-[0.99]"
              style={{
                border: `1px solid ${border}`,
                background: "var(--color-surface-raised)",
                color: "var(--color-foreground)",
              }}
            >
              {opt}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="text-sm" style={{ color: "var(--color-muted)" }}>
          <p className="mb-2">
            <strong style={{ color: correct ? "var(--color-success)" : "var(--color-foreground)" }}>
              {correct ? "Correct." : "Not quite."}
            </strong>{" "}
            {quiz.explanation}
          </p>
          <Link href={lessonPath(lesson.id)} className="font-semibold" style={{ color: "var(--color-brand)" }}>
            Recap the lesson: {lesson.title} →
          </Link>
        </div>
      )}
    </div>
  );
}

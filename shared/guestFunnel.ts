/**
 * Guest funnel: anonymous step counts for signed-out visitors, so the owner
 * dashboard can show how far people who never create an account actually get.
 * Pure helpers only; the table is guest_funnel_events (drizzle/schema.ts).
 */

/** In funnel order. Adding a step here needs no schema change. */
export const GUEST_FUNNEL_STEPS = [
  "landing_pick",
  "game_seen",
  "locked_seen",
  "gut_pick",
  "research_done",
  "final_pick",
  "quiz_answered",
  "ask_shown",
  "signup_opened",
  "converted",
  "practice_started",
  "practice_finished",
] as const;

export type GuestFunnelStep = (typeof GUEST_FUNNEL_STEPS)[number];

export const GUEST_FUNNEL_LABELS: Record<GuestFunnelStep, string> = {
  landing_pick: "Tapped a company on the home page",
  game_seen: "Saw an open game",
  locked_seen: "Arrived while locked",
  gut_pick: "Made a gut pick",
  research_done: "Finished the research",
  final_pick: "Made a final pick",
  quiz_answered: "Answered the reading check",
  ask_shown: "Saw the account ask",
  signup_opened: "Opened the sign-up form",
  converted: "Created an account",
  practice_started: "Started a past matchup",
  practice_finished: "Finished a past matchup",
};

const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_CODE = /^[A-Z0-9]{4,16}$/;

export type GuestStepInput = { visitorId: string; step: GuestFunnelStep; gameId: number | null };

/** Strict parse of an untrusted request body. Null means "ignore it". */
export function parseGuestStep(body: unknown): GuestStepInput | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.visitorId !== "string" || !VISITOR_ID.test(b.visitorId)) return null;
  if (typeof b.step !== "string" || !(GUEST_FUNNEL_STEPS as readonly string[]).includes(b.step)) return null;
  let gameId: number | null = null;
  if (b.gameId !== undefined && b.gameId !== null) {
    if (typeof b.gameId !== "number" || !Number.isInteger(b.gameId) || b.gameId <= 0) return null;
    gameId = b.gameId;
  }
  return { visitorId: b.visitorId.toLowerCase(), step: b.step as GuestFunnelStep, gameId };
}

/** The code part of a munymo_ref cookie value ("CODE:timestamp"), or null. */
export function refCodeFromCookieHeader(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== "munymo_ref") continue;
    let value = rest.join("=");
    try {
      value = decodeURIComponent(value);
    } catch {
      /* keep the raw value */
    }
    const code = value.split(":")[0]?.toUpperCase() ?? "";
    return REF_CODE.test(code) ? code : null;
  }
  return null;
}

export type GuestFunnelRow = { visitorId: string; step: string; refCode: string | null };

export type GuestFunnelLine = { step: GuestFunnelStep; label: string; visitors: number };
export type GuestFunnelSummary = {
  visitors: number;
  steps: GuestFunnelLine[];
  /** One entry per invite or channel link that brought at least one visitor. */
  links: Array<{ refCode: string; label: string; visitors: number; steps: GuestFunnelLine[] }>;
};

function countSteps(byVisitor: Map<string, Set<string>>): GuestFunnelLine[] {
  return GUEST_FUNNEL_STEPS.map((step) => {
    let visitors = 0;
    byVisitor.forEach((steps) => {
      if (steps.has(step)) visitors++;
    });
    return { step, label: GUEST_FUNNEL_LABELS[step], visitors };
  });
}

/**
 * Distinct visitors per step, overall and per link. A visitor belongs to a
 * link if ANY of their events carried its code: the referral cookie is cleared
 * at sign-up, so later events from the same visitor arrive without it.
 */
export function summarizeGuestFunnel(
  rows: GuestFunnelRow[],
  linkLabels: Record<string, string> = {}
): GuestFunnelSummary {
  const all = new Map<string, Set<string>>();
  const linkOf = new Map<string, string>();
  for (const r of rows) {
    const set = all.get(r.visitorId) ?? new Set<string>();
    set.add(r.step);
    all.set(r.visitorId, set);
    if (r.refCode && !linkOf.has(r.visitorId)) linkOf.set(r.visitorId, r.refCode);
  }

  const perLink = new Map<string, Map<string, Set<string>>>();
  linkOf.forEach((code, visitorId) => {
    const m = perLink.get(code) ?? new Map<string, Set<string>>();
    m.set(visitorId, all.get(visitorId)!);
    perLink.set(code, m);
  });

  const links = Array.from(perLink.entries())
    .map(([refCode, m]) => ({
      refCode,
      label: linkLabels[refCode] ?? refCode,
      visitors: m.size,
      steps: countSteps(m),
    }))
    .sort((a, b) => b.visitors - a.visitors || a.refCode.localeCompare(b.refCode));

  return { visitors: all.size, steps: countSteps(all), links };
}

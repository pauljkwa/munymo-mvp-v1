import { describe, expect, it } from "vitest";
import {
  GUEST_FUNNEL_LABELS,
  GUEST_FUNNEL_STEPS,
  parseGuestStep,
  refCodeFromCookieHeader,
  summarizeGuestFunnel,
} from "@shared/guestFunnel";

const V1 = "11111111-1111-4111-8111-111111111111";
const V2 = "22222222-2222-4222-8222-222222222222";
const V3 = "33333333-3333-4333-8333-333333333333";

describe("parseGuestStep", () => {
  it("accepts a well-formed step", () => {
    expect(parseGuestStep({ visitorId: V1.toUpperCase(), step: "gut_pick", gameId: 42 })).toEqual({
      visitorId: V1,
      step: "gut_pick",
      gameId: 42,
    });
    expect(parseGuestStep({ visitorId: V1, step: "signup_opened" })?.gameId).toBeNull();
    expect(parseGuestStep({ visitorId: V1, step: "signup_opened", gameId: null })?.gameId).toBeNull();
  });

  it("rejects junk", () => {
    expect(parseGuestStep(null)).toBeNull();
    expect(parseGuestStep("gut_pick")).toBeNull();
    expect(parseGuestStep({ visitorId: "not-an-id", step: "gut_pick" })).toBeNull();
    expect(parseGuestStep({ visitorId: V1, step: "drop table" })).toBeNull();
    expect(parseGuestStep({ visitorId: V1, step: "gut_pick", gameId: "42" })).toBeNull();
    expect(parseGuestStep({ visitorId: V1, step: "gut_pick", gameId: -1 })).toBeNull();
    expect(parseGuestStep({ visitorId: V1, step: "gut_pick", gameId: 1.5 })).toBeNull();
  });

  it("accepts landing_pick, and it comes first in the funnel order", () => {
    expect(parseGuestStep({ visitorId: V1, step: "landing_pick", gameId: 7 })?.step).toBe("landing_pick");
    expect(GUEST_FUNNEL_STEPS[0]).toBe("landing_pick");
    expect(GUEST_FUNNEL_STEPS.indexOf("landing_pick")).toBeLessThan(GUEST_FUNNEL_STEPS.indexOf("game_seen"));
    expect(GUEST_FUNNEL_LABELS.landing_pick).toBe("Tapped a company on the home page");
  });

  it("every step fits the column and has a label", () => {
    for (const step of GUEST_FUNNEL_STEPS) {
      expect(step.length).toBeLessThanOrEqual(32);
      expect(GUEST_FUNNEL_LABELS[step]).toBeTruthy();
    }
  });
});

describe("refCodeFromCookieHeader", () => {
  it("reads the code out of the referral cookie", () => {
    expect(refCodeFromCookieHeader("a=1; munymo_ref=MW3VWUCL%3A1764179295000; b=2")).toBe("MW3VWUCL");
    expect(refCodeFromCookieHeader("munymo_ref=mw3vwucl:1764179295000")).toBe("MW3VWUCL");
  });
  it("returns null when absent or malformed", () => {
    expect(refCodeFromCookieHeader(undefined)).toBeNull();
    expect(refCodeFromCookieHeader("other=1")).toBeNull();
    expect(refCodeFromCookieHeader("munymo_ref=<script>:1")).toBeNull();
    expect(refCodeFromCookieHeader("munymo_ref=")).toBeNull();
  });
});

describe("summarizeGuestFunnel", () => {
  const rows = [
    { visitorId: V1, step: "game_seen", refCode: "MW3VWUCL" },
    { visitorId: V1, step: "gut_pick", refCode: "MW3VWUCL" },
    { visitorId: V1, step: "gut_pick", refCode: "MW3VWUCL" }, // second game: still one visitor
    // The referral cookie is cleared at sign-up, so the last event has no code.
    { visitorId: V1, step: "converted", refCode: null },
    { visitorId: V2, step: "game_seen", refCode: "MW3VWUCL" },
    { visitorId: V3, step: "locked_seen", refCode: null },
  ];

  it("counts distinct visitors per step", () => {
    const s = summarizeGuestFunnel(rows);
    const n = (step: string) => s.steps.find((l) => l.step === step)?.visitors;
    expect(s.visitors).toBe(3);
    expect(n("game_seen")).toBe(2);
    expect(n("gut_pick")).toBe(1);
    expect(n("locked_seen")).toBe(1);
    expect(n("converted")).toBe(1);
    expect(n("final_pick")).toBe(0);
    expect(s.steps.map((l) => l.step)).toEqual([...GUEST_FUNNEL_STEPS]);
  });

  it("groups by link, keeping a visitor's later code-less steps", () => {
    const s = summarizeGuestFunnel(rows, { MW3VWUCL: "Personal link: Paul" });
    expect(s.links).toHaveLength(1);
    const link = s.links[0];
    expect(link.label).toBe("Personal link: Paul");
    expect(link.visitors).toBe(2);
    expect(link.steps.find((l) => l.step === "converted")?.visitors).toBe(1);
    expect(link.steps.find((l) => l.step === "locked_seen")?.visitors).toBe(0);
  });

  it("handles no rows", () => {
    expect(summarizeGuestFunnel([])).toMatchObject({ visitors: 0, links: [] });
  });
});

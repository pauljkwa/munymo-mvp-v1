import { describe, expect, it } from "vitest";
import { resultTimeFor } from "@/lib/calendar";
import { fallbackPlayerName } from "./_core/context";

// 5pm New York on the game date, shown in the player's own time zone.
describe("resultTimeFor", () => {
  it("Monday game seen from Sydney: Tuesday morning", () => {
    // 2026-12-14 17:00 EST = 22:00 UTC = 09:00 Tuesday AEDT
    const now = new Date("2026-12-14T02:00:00Z"); // Monday afternoon in Sydney
    const r = resultTimeFor("2026-12-14", now, "Australia/Sydney");
    expect(r.hour).toBe("9 AM");
    expect(r.day).toBe("tomorrow");
    expect(r.phrase).toBe("tomorrow about 9 AM your time");
  });

  it("names the weekday when it is neither today nor tomorrow", () => {
    const r = resultTimeFor("2026-12-14", new Date("2026-12-12T00:00:00Z"), "Australia/Sydney");
    expect(r.day).toBe("Tuesday");
  });

  it("Friday game seen from Perth lands on Saturday", () => {
    // 2026-12-11 17:00 EST = 22:00 UTC = 06:00 Saturday AWST (UTC+8)
    const r = resultTimeFor("2026-12-11", new Date("2026-12-09T00:00:00Z"), "Australia/Perth");
    expect(r.day).toBe("Saturday");
    expect(r.hour).toBe("6 AM");
  });

  it("US west coast sees it the same afternoon", () => {
    // 17:00 EST = 14:00 PST
    const r = resultTimeFor("2026-12-14", new Date("2026-12-14T15:00:00Z"), "America/Los_Angeles");
    expect(r.day).toBe("today");
    expect(r.hour).toBe("2 PM");
  });

  it("follows New York's DST change, not a fixed offset", () => {
    // Before US spring-forward (2026-03-08): 17:00 EST = 22:00 UTC. After: 17:00 EDT = 21:00 UTC.
    const before = resultTimeFor("2026-03-06", new Date("2026-03-05T00:00:00Z"), "UTC");
    const after = resultTimeFor("2026-03-09", new Date("2026-03-05T00:00:00Z"), "UTC");
    expect(before.hour).toBe("10 PM");
    expect(after.hour).toBe("9 PM");
    // Sydney is on summer time throughout, so its clock moves an hour with New York's change.
    expect(resultTimeFor("2026-03-06", new Date("2026-03-05T00:00:00Z"), "Australia/Sydney").hour).toBe("9 AM");
    expect(resultTimeFor("2026-03-09", new Date("2026-03-05T00:00:00Z"), "Australia/Sydney").hour).toBe("8 AM");
  });

  it("rounds a half-hour zone to the hour", () => {
    // 22:00 UTC = 03:30 IST next day, rounds to 4 AM
    const r = resultTimeFor("2026-12-14", new Date("2026-12-14T00:00:00Z"), "Asia/Kolkata");
    expect(r.hour).toBe("4 AM");
  });
});

describe("fallbackPlayerName", () => {
  it("is Player when Clerk has no name or username (email-code sign-up)", () => {
    expect(fallbackPlayerName({ firstName: null, lastName: null, username: null })).toBe("Player");
    expect(fallbackPlayerName({})).toBe("Player");
  });
  it("uses the name or username when there is one", () => {
    expect(fallbackPlayerName({ firstName: "Ada", lastName: "Lovelace" })).toBe("Ada Lovelace");
    expect(fallbackPlayerName({ username: "ada99" })).toBe("ada99");
  });
  it("never returns an email address", () => {
    expect(fallbackPlayerName({ username: "ada@example.com" })).toBe("Player");
    expect(fallbackPlayerName({ firstName: "ada@example.com" })).toBe("Player");
  });
});

import { sideFromPickParam, withoutPickParam } from "@/lib/pickParam";

describe("/game?pick= handling", () => {
  const open = { locked: false, hasGutPick: false };
  it("preselects a side when the game is open and no gut pick exists", () => {
    expect(sideFromPickParam({ search: "?pick=a", ...open })).toBe("A");
    expect(sideFromPickParam({ search: "?pick=B", ...open })).toBe("B");
  });
  it("is ignored when a gut pick exists or the game is locked", () => {
    expect(sideFromPickParam({ search: "?pick=a", locked: false, hasGutPick: true })).toBeNull();
    expect(sideFromPickParam({ search: "?pick=a", locked: true, hasGutPick: false })).toBeNull();
  });
  it("ignores junk", () => {
    expect(sideFromPickParam({ search: "?pick=c", ...open })).toBeNull();
    expect(sideFromPickParam({ search: "", ...open })).toBeNull();
  });
  it("removes only the pick parameter from the address", () => {
    expect(withoutPickParam("/game?pick=a")).toBe("/game");
    expect(withoutPickParam("/game?ref=ABC123&pick=b#x")).toBe("/game?ref=ABC123#x");
  });
});

import { gameDayLabel } from "@/lib/calendar";

describe("gameDayLabel", () => {
  it("says today on the game day and names the weekday otherwise", () => {
    const lock = "2026-12-14T14:30:00Z"; // Monday 9:30am New York
    expect(gameDayLabel(lock, new Date("2026-12-14T15:00:00Z"), "America/New_York")).toMatchObject({
      isToday: true,
      word: "today",
      possessive: "Today's",
    });
    expect(gameDayLabel(lock, new Date("2026-12-12T15:00:00Z"), "America/New_York")).toMatchObject({
      isToday: false,
      word: "Monday",
      possessive: "Monday's",
    });
  });
  it("defaults to today without a lockout", () => {
    expect(gameDayLabel(null).isToday).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  highestMilestoneReached,
  isMilestone,
  milestoneRecords,
  nextMilestone,
  splitByMilestone,
  type ScoreRow,
} from "./milestones";
import { hasShareParams, parseShareParams, shareQuery } from "./shareParams";

const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);

function row(i: number, over: Partial<ScoreRow> = {}): ScoreRow {
  return {
    gameId: 1000 + i,
    gameDate: day(i),
    calculatedAt: `${day(i)}T21:00:00Z`,
    predictionScore: 40,
    reasonScore: 25,
    confidenceScore: 10,
    validationScore: 0,
    totalScore: 75,
    ...over,
  };
}

describe("milestone arithmetic", () => {
  it.each([
    [0, false, null, 10],
    [9, false, null, 10],
    [10, true, 10, 25],
    [99, false, 50, 100],
    [100, true, 100, 250],
    [500, true, 500, null],
    [501, false, 500, null],
  ])("at %i games", (n, is, highest, next) => {
    expect(isMilestone(n)).toBe(is);
    expect(highestMilestoneReached(n)).toBe(highest);
    expect(nextMilestone(n)).toBe(next);
  });
});

describe("milestoneRecords", () => {
  it("returns nothing before the first milestone", () => {
    expect(milestoneRecords(Array.from({ length: 9 }, (_, i) => row(i)))).toEqual([]);
  });

  it("sorts unsorted input and picks the Nth game for each milestone", () => {
    const rows = Array.from({ length: 100 }, (_, i) => row(i));
    const shuffled = [...rows.filter((_, i) => i % 2), ...rows.filter((_, i) => i % 2 === 0)].reverse();
    const before = shuffled.map((r) => r.gameId);
    const records = milestoneRecords(shuffled);
    expect(records.map((r) => [r.milestone, r.gameId])).toEqual([
      [10, 1009],
      [25, 1024],
      [50, 1049],
      [100, 1099],
    ]);
    expect(records.map((r) => r.window)).toEqual([5, 12, 20, 20]);
    expect(shuffled.map((r) => r.gameId)).toEqual(before);
  });

  it("breaks a date tie on calculatedAt", () => {
    const rows = Array.from({ length: 9 }, (_, i) => row(i));
    rows.push(row(20, { gameId: 2, calculatedAt: "2026-02-02T00:00:00Z" }));
    rows.push(row(20, { gameId: 1, calculatedAt: "2026-02-01T00:00:00Z" }));
    expect(milestoneRecords(rows)[0].gameId).toBe(1);
  });

  it("computes calls right, best run and the early and late averages", () => {
    // right W W W L W W W W L L  → first ten: 7 right, best run 4
    const calls = [1, 1, 1, 0, 1, 1, 1, 1, 0, 0];
    const totals = [10, 20, 30, 40, 50, 60, 70, 80, 90, 101];
    const rows = calls.map((c, i) => row(i, { predictionScore: c ? 40 : 0, totalScore: totals[i] }));
    const [r] = milestoneRecords(rows);
    expect(r).toMatchObject({ callsRight: 7, bestRun: 4, window: 5, avgEarly: 30, avgLate: 80, gameDate: day(9) });
  });

  // row(0) is 2026-01-01; day 280 onward is past the 2026-10-08 v2 cut-over.
  it("says nothing about parts with fewer than 10 v2 rows", () => {
    const rows = [
      ...Array.from({ length: 1 }, (_, i) => row(i)),
      ...Array.from({ length: 9 }, (_, i) => row(280 + i)),
    ];
    expect(milestoneRecords(rows)[0]).toMatchObject({ strongest: null, weakest: null });
  });

  it("names the strongest and weakest parts from v2 rows only", () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(280 + i, { reasonScore: 20 }));
    expect(milestoneRecords(rows)[0]).toMatchObject({ strongest: "call", weakest: "check" });
  });

  it("says nothing when every part has the same share", () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      row(280 + i, { confidenceScore: 20, validationScore: 15, totalScore: 100 })
    );
    expect(milestoneRecords(rows)[0]).toMatchObject({ strongest: null, weakest: null });
  });
});

describe("splitByMilestone", () => {
  const played = new Map([[1, 9], [2, 10], [3, 24], [4, 9]]);

  it("puts each player in exactly one batch for the morning push", () => {
    const { generic, milestones } = splitByMilestone([1, 2, 3, 4, 5], played, 1);
    expect(generic).toEqual([2, 5]);
    expect([...milestones]).toEqual([[10, [1, 4]], [25, [3]]]);
  });

  it("uses the count as it stands for the result push", () => {
    const { generic, milestones } = splitByMilestone([1, 2], played);
    expect(generic).toEqual([1]);
    expect([...milestones]).toEqual([[10, [2]]]);
  });
});

describe("milestone share params", () => {
  it("round-trips", () => {
    const p = parseShareParams("m=100&cr=61&br=7");
    expect(p).toMatchObject({ milestone: 100, callsRight: 61, bestRun: 7 });
    expect(hasShareParams(p)).toBe(true);
    expect(shareQuery(p)).toBe("?m=100&cr=61&br=7");
  });

  it.each(["m=99&cr=1&br=1", "m=10&cr=11&br=1", "m=10&cr=3&br=4", "m=10&cr=3", "m=1000&cr=1&br=1"])(
    "drops %s",
    (q) => {
      expect(parseShareParams(q).milestone).toBeUndefined();
      expect(hasShareParams(parseShareParams(q))).toBe(false);
    }
  );
});

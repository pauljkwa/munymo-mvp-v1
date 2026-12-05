import { describe, expect, it } from "vitest";
import {
  closeCallText,
  compareExactMoves,
  describeCloseCall,
  isDeadHeat,
  marginText,
  pickIsCorrect,
} from "@shared/settlement";

const FTNT_NET = {
  companyATicker: "FTNT",
  companyBTicker: "NET",
  companyAStartPrice: "171.1700",
  companyAEndPrice: "178.2500",
  companyBStartPrice: "368.7500",
  companyBEndPrice: "384.0100",
};
const DEAD_HEAT = {
  companyATicker: "AAA",
  companyBTicker: "BBB",
  companyAStartPrice: 100,
  companyAEndPrice: 101,
  companyBStartPrice: 200,
  companyBEndPrice: 202,
};
const ORDINARY = {
  companyATicker: "KR",
  companyBTicker: "DG",
  companyAStartPrice: 65.27,
  companyAEndPrice: 67.76,
  companyBStartPrice: 126.71,
  companyBEndPrice: 134.03,
};

describe("exact settlement (shared/settlement.ts)", () => {
  it("separates two moves that round to the same two decimals", () => {
    expect(compareExactMoves(FTNT_NET)).toBe(-1);
    expect(isDeadHeat(FTNT_NET)).toBe(false);
    expect(describeCloseCall(FTNT_NET)).toEqual({
      kind: "rounding",
      winner: "B",
      rounded: "+4.14",
      exactA: "+4.136",
      exactB: "+4.138",
    });
  });

  it("explains the FTNT/NET result in a sentence a player can check", () => {
    const text = closeCallText(FTNT_NET)!;
    expect(text).toContain("Both moves round to +4.14%");
    expect(text).toContain("NET moved +4.138% and FTNT moved +4.136%, so NET won");
  });

  it("uses as many decimals as it takes to show the difference", () => {
    const c = describeCloseCall({
      companyAStartPrice: 100, companyAEndPrice: 101,
      companyBStartPrice: 1000, companyBEndPrice: 1010.001,
    });
    expect(c?.kind).toBe("rounding");
    expect(c?.winner).toBe("B");
    expect(c?.exactA).not.toBe(c?.exactB);
  });

  it("says nothing on an ordinary day", () => {
    expect(describeCloseCall(ORDINARY)).toBeNull();
    expect(closeCallText(ORDINARY)).toBeNull();
  });

  it("says nothing when a price is missing, and never calls that a dead heat", () => {
    const g = { ...FTNT_NET, companyBEndPrice: null };
    expect(compareExactMoves(g)).toBeNull();
    expect(isDeadHeat(g)).toBe(false);
    expect(closeCallText(g)).toBeNull();
  });

  it("a dead heat has no winner and credits every pick", () => {
    expect(compareExactMoves(DEAD_HEAT)).toBe(0);
    expect(isDeadHeat(DEAD_HEAT)).toBe(true);
    expect(describeCloseCall(DEAD_HEAT)?.winner).toBeNull();
    expect(closeCallText(DEAD_HEAT)).toContain("every pick counts as correct");
    expect(pickIsCorrect({ ...DEAD_HEAT, winner: "A" }, "A")).toBe(true);
    expect(pickIsCorrect({ ...DEAD_HEAT, winner: "A" }, "B")).toBe(true);
    expect(pickIsCorrect({ ...DEAD_HEAT, winner: "A" }, null)).toBe(false);
  });

  it("otherwise a pick is correct only when it matches the winner", () => {
    expect(pickIsCorrect({ ...FTNT_NET, winner: "B" }, "B")).toBe(true);
    expect(pickIsCorrect({ ...FTNT_NET, winner: "B" }, "A")).toBe(false);
    // legacy game with no prices stored
    expect(pickIsCorrect({ winner: "A" }, "A")).toBe(true);
    expect(pickIsCorrect({ winner: "A" }, "B")).toBe(false);
  });

  it("never prints a 0.00 margin: a close call gets the decimals it needs, a dead heat gets none", () => {
    expect(marginText({ ...FTNT_NET, companyAPerf: "4.140", companyBPerf: "4.140" })).toBe("0.002");
    expect(marginText({ ...DEAD_HEAT, companyAPerf: "1.000", companyBPerf: "1.000" })).toBeNull();
    expect(marginText({ ...ORDINARY, companyAPerf: "3.810", companyBPerf: "5.780" })).toBe("1.97");
    // legacy game: percentages but no prices
    expect(marginText({ companyAPerf: "-0.780", companyBPerf: "-2.190" })).toBe("1.41");
    expect(marginText({})).toBeNull();
  });

  it("handles falling prices: the smaller fall wins", () => {
    expect(
      compareExactMoves({
        companyAStartPrice: 651.38, companyAEndPrice: 646.3,
        companyBStartPrice: 5.93, companyBEndPrice: 5.8,
      })
    ).toBe(1);
  });
});

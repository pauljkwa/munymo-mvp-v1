/**
 * Settlement on EXACT open-to-close moves (rule changed 2026-12-05).
 *
 * The percentages shown to players are rounded to two decimals. Until
 * 2026-12-05 the winner was also decided on those rounded figures, with a tie
 * going to company A. On 2026-12-04 FTNT (+4.1362%) and NET (+4.1383%) both
 * rounded to +4.14%, the game was called a tie, and FTNT won for being listed
 * first even though NET moved more.
 *
 * The rule now:
 *   1. The winner is the company with the larger exact open-to-close move.
 *      Rounding is for display only and can never create a tie.
 *   2. If the two moves are exactly equal (a dead heat), every pick counts as
 *      correct. The `winner` column still needs a value, so it stores "A", but
 *      nothing is scored against it: use `pickIsCorrect`, never `=== winner`.
 *
 * Shared by server (settlement, scoring, emails) and client (result pages) so
 * the explanation a player reads is computed the same way the game was settled.
 */

export type Side = "A" | "B";
type Price = string | number | null | undefined;

export interface SettlementPrices {
  companyAStartPrice?: Price;
  companyAEndPrice?: Price;
  companyBStartPrice?: Price;
  companyBEndPrice?: Price;
}

/** Prices are stored to four decimals; work in whole ten-thousandths so the comparison is exact. */
const SCALE = 10000;

function toUnits(p: Price): number | null {
  if (p === null || p === undefined || p === "") return null;
  const n = typeof p === "number" ? p : Number(p);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * SCALE);
}

function units(g: SettlementPrices): [number, number, number, number] | null {
  const a0 = toUnits(g.companyAStartPrice);
  const a1 = toUnits(g.companyAEndPrice);
  const b0 = toUnits(g.companyBStartPrice);
  const b1 = toUnits(g.companyBEndPrice);
  if (a0 === null || a1 === null || b0 === null || b1 === null) return null;
  return [a0, a1, b0, b1];
}

/**
 * Which company moved more, open to close, with no rounding at all.
 * 1 = A moved more, -1 = B moved more, 0 = exactly equal, null = a price is missing.
 *
 * end/start is compared by cross-multiplication in integers (BigInt, because
 * the products overflow a double), so two moves that differ in the ninth
 * decimal still produce a winner and only a true dead heat returns 0.
 */
export function compareExactMoves(g: SettlementPrices): 1 | -1 | 0 | null {
  const u = units(g);
  if (!u) return null;
  const [a0, a1, b0, b1] = u;
  const left = BigInt(a1) * BigInt(b0);
  const right = BigInt(b1) * BigInt(a0);
  return left > right ? 1 : left < right ? -1 : 0;
}

/** Unrounded open-to-close move in percent. For display of extra decimals only; decide winners with compareExactMoves. */
export function exactMovePct(start: Price, end: Price): number | null {
  const s = toUnits(start);
  const e = toUnits(end);
  if (s === null || e === null) return null;
  return ((e - s) / s) * 100;
}

/** True when all four prices exist and the two moves are exactly equal. */
export function isDeadHeat(g: SettlementPrices): boolean {
  return compareExactMoves(g) === 0;
}

/** Did this pick call the result? In a dead heat every pick did. */
export function pickIsCorrect(
  g: SettlementPrices & { winner?: Side | null },
  selection: Side | null | undefined
): boolean {
  if (!selection) return false;
  if (isDeadHeat(g)) return true;
  return g.winner != null && selection === g.winner;
}

function signed(n: number, decimals: number): string {
  const s = n.toFixed(decimals);
  return n >= 0 ? `+${s}` : s;
}

export interface CloseCall {
  /** rounding = the two-decimal figures match but one company moved more; dead_heat = exactly equal. */
  kind: "rounding" | "dead_heat";
  /** The company that moved more; null in a dead heat. */
  winner: Side | null;
  /** The shared two-decimal figure, e.g. "+4.14". */
  rounded: string;
  /** Both moves at the first precision that separates them, e.g. "+4.136" / "+4.138". Equal in a dead heat. */
  exactA: string;
  exactB: string;
}

/**
 * Non-null only when the two moves show the SAME two-decimal percentage, i.e.
 * when a player looking at the result card could not tell why one company won.
 */
export function describeCloseCall(g: SettlementPrices): CloseCall | null {
  const cmp = compareExactMoves(g);
  const a = exactMovePct(g.companyAStartPrice, g.companyAEndPrice);
  const b = exactMovePct(g.companyBStartPrice, g.companyBEndPrice);
  if (cmp === null || a === null || b === null) return null;
  if (signed(a, 2) !== signed(b, 2)) return null;
  const rounded = signed(a, 2);
  if (cmp === 0) return { kind: "dead_heat", winner: null, rounded, exactA: rounded, exactB: rounded };
  let d = 3;
  while (d < 8 && signed(a, d) === signed(b, d)) d++;
  return { kind: "rounding", winner: cmp > 0 ? "A" : "B", rounded, exactA: signed(a, d), exactB: signed(b, d) };
}

/**
 * The sentence shown under the result whenever the displayed percentages match.
 * Null on every ordinary day.
 */
export function closeCallText(
  g: SettlementPrices & { companyATicker: string; companyBTicker: string }
): string | null {
  const c = describeCloseCall(g);
  if (!c) return null;
  if (c.kind === "dead_heat") {
    return (
      `Dead heat: ${g.companyATicker} and ${g.companyBTicker} moved by exactly the same amount from open to close ` +
      `(${c.rounded}%). When that happens there is no winner, and every pick counts as correct.`
    );
  }
  const win = c.winner === "A" ? g.companyATicker : g.companyBTicker;
  const lose = c.winner === "A" ? g.companyBTicker : g.companyATicker;
  const winPct = c.winner === "A" ? c.exactA : c.exactB;
  const losePct = c.winner === "A" ? c.exactB : c.exactA;
  return (
    `Both moves round to ${c.rounded}%, but this was not a tie. Measured exactly, ${win} moved ${winPct}% and ` +
    `${lose} moved ${losePct}%, so ${win} won. Munymo settles on the exact open-to-close move, not the rounded figure.`
  );
}

/**
 * The gap between the two moves, in percentage points, as text.
 * Two decimals on an ordinary day (from the stored display figures, so it
 * matches the numbers printed beside it). When both figures display the same,
 * the exact gap with as many decimals as it takes to be non-zero ("0.002"),
 * never a misleading "0.00". Null in a dead heat (there is no margin) or when
 * nothing is known.
 */
export function marginText(
  g: SettlementPrices & { companyAPerf?: Price; companyBPerf?: Price }
): string | null {
  const c = describeCloseCall(g);
  if (c?.kind === "dead_heat") return null;
  if (c?.kind === "rounding") {
    const a = exactMovePct(g.companyAStartPrice, g.companyAEndPrice)!;
    const b = exactMovePct(g.companyBStartPrice, g.companyBEndPrice)!;
    const gap = Math.abs(a - b);
    let d = 3;
    while (d < 8 && Number(gap.toFixed(d)) === 0) d++;
    return gap.toFixed(d);
  }
  if (g.companyAPerf == null || g.companyBPerf == null || g.companyAPerf === "" || g.companyBPerf === "") return null;
  const pa = Number(g.companyAPerf);
  const pb = Number(g.companyBPerf);
  if (!Number.isFinite(pa) || !Number.isFinite(pb)) return null;
  return Math.abs(pa - pb).toFixed(2);
}

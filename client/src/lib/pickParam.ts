/**
 * The home page links each company to /game?pick=a or /game?pick=b. The game
 * page uses it to PRESELECT that company on the gut step and nothing more: a
 * gut pick can't be changed once confirmed, so a link must never confirm one.
 */
export type PickParamInput = {
  /** window.location.search, e.g. "?pick=a" */
  search: string;
  /** The game is locked or published: nothing can be picked. */
  locked: boolean;
  /** A gut pick already exists on the server or in this browser's guest store. */
  hasGutPick: boolean;
};

/** "A" or "B" when the parameter should preselect a card, otherwise null. */
export function sideFromPickParam({ search, locked, hasGutPick }: PickParamInput): "A" | "B" | null {
  if (locked || hasGutPick) return null;
  const raw = new URLSearchParams(search).get("pick")?.toLowerCase();
  return raw === "a" ? "A" : raw === "b" ? "B" : null;
}

/** The same URL with ?pick removed (other parameters, such as ref codes, kept). */
export function withoutPickParam(href: string): string {
  const url = new URL(href, "https://munymo.com");
  url.searchParams.delete("pick");
  return `${url.pathname}${url.search}${url.hash}`;
}

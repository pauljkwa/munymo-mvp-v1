/**
 * Guest funnel: tells our own server which step a signed-out visitor reached,
 * so the owner dashboard can show where people stop (Google Analytics gets the
 * same moments through trackEvent, but nothing on our side could read them).
 *
 * Anonymous by design: a random id made here, the step name and the game id.
 * No picks, no names. Each (step, game) is sent once per browser. Must never
 * throw or block the game.
 */
import type { GuestFunnelStep } from "@shared/guestFunnel";

const VISITOR_KEY = "munymo-visitor-id";
const SENT_KEY = "munymo-guest-steps-sent";

function randomId(): string {
  try {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  // RFC 4122 v4 shape for browsers without crypto.randomUUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// Fallbacks for browsers that refuse storage: one id and one sent-list per page load.
let memoryId: string | null = null;
const memorySent = new Set<string>();

function visitorId(): string {
  try {
    const stored = window.localStorage.getItem(VISITOR_KEY);
    if (stored) return stored;
    const fresh = randomId();
    window.localStorage.setItem(VISITOR_KEY, fresh);
    return fresh;
  } catch {
    memoryId ??= randomId();
    return memoryId;
  }
}

function alreadySent(key: string): boolean {
  if (memorySent.has(key)) return true;
  memorySent.add(key);
  try {
    const sent: string[] = JSON.parse(window.localStorage.getItem(SENT_KEY) ?? "[]");
    if (sent.includes(key)) return true;
    // Keep the list short: old games drop off the front.
    window.localStorage.setItem(SENT_KEY, JSON.stringify([...sent, key].slice(-200)));
  } catch {
    /* storage blocked: memorySent still covers this page load */
  }
  return false;
}

export function trackGuestStep(step: GuestFunnelStep, gameId?: number | null): void {
  try {
    if (typeof window === "undefined") return;
    const key = `${step}:${gameId ?? ""}`;
    if (alreadySent(key)) return;
    void fetch("/api/guest-step", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorId: visitorId(), step, gameId: gameId ?? null }),
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => {});
  } catch {
    /* tracking must never break the game */
  }
}

/**
 * The home screen invitation's memory: when to show it again after a "Not now".
 *
 * Rule (spec Phase 6): hidden after a dismissal, returns once after 30 days,
 * never after the second dismissal. Kept in localStorage so no schema change
 * is needed; the cost is that a new device asks afresh, which is fine because
 * the home screen is a per-device choice anyway.
 *
 * The decision functions are pure so the rule can be unit tested.
 */
export const INSTALL_ASK_KEY = "munymo-install-ask";
export const INSTALL_ASK_RETURN_MS = 30 * 24 * 60 * 60 * 1000;

export type InstallAskState = { dismissals: number; lastDismissedAt: number };

/** May the card be shown? `state` is null when the player has never dismissed it. */
export function shouldShowInstallAsk(state: InstallAskState | null, now: number): boolean {
  if (!state || state.dismissals <= 0) return true;
  if (state.dismissals >= 2) return false;
  return now - state.lastDismissedAt >= INSTALL_ASK_RETURN_MS;
}

export function recordInstallDismissal(state: InstallAskState | null, now: number): InstallAskState {
  return { dismissals: (state?.dismissals ?? 0) + 1, lastDismissedAt: now };
}

/** Tolerant parse: anything unreadable counts as "never dismissed". */
export function parseInstallAsk(raw: string | null): InstallAskState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (typeof v?.dismissals === "number" && typeof v?.lastDismissedAt === "number") {
      return { dismissals: v.dismissals, lastDismissedAt: v.lastDismissedAt };
    }
  } catch {
    /* fall through */
  }
  return null;
}

export function readInstallAsk(): InstallAskState | null {
  try {
    return parseInstallAsk(localStorage.getItem(INSTALL_ASK_KEY));
  } catch {
    return null;
  }
}

export function writeInstallDismissal(now = Date.now()): void {
  try {
    localStorage.setItem(INSTALL_ASK_KEY, JSON.stringify(recordInstallDismissal(readInstallAsk(), now)));
  } catch {
    /* a dismissal we can't persist is still honoured for this session */
  }
}

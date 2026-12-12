/**
 * Rate limit for the "Notifications are on" test push. One per player per
 * minute, so a stuck retry loop (or mischief) can't turn the push service into
 * a spam cannon. In-memory is fine for the same reason as the feedback
 * cooldown: single Railway instance, and losing the window on restart is
 * harmless.
 */
export const PUSH_TEST_WINDOW_MS = 60_000;

/** Pure decision: may a test push go out, given when the last one did? */
export function pushTestAllowed(lastSentAt: number | undefined, now: number): boolean {
  return lastSentAt === undefined || now - lastSentAt >= PUSH_TEST_WINDOW_MS;
}

const lastTestAt = new Map<number, number>();

/** Records the attempt and says whether it may proceed. */
export function claimPushTest(userId: number, now = Date.now()): boolean {
  if (!pushTestAllowed(lastTestAt.get(userId), now)) return false;
  lastTestAt.set(userId, now);
  // Keep the map from growing without bound on a long-lived process.
  if (lastTestAt.size > 5000) {
    lastTestAt.forEach((t, id) => {
      if (now - t >= PUSH_TEST_WINDOW_MS) lastTestAt.delete(id);
    });
  }
  return true;
}

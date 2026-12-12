/**
 * Guest funnel endpoint: POST /api/guest-step.
 *
 * Signed-out visitors' picks never reach the database (guest play lives in the
 * browser), so this is the only server-side trace of how far a visitor got.
 * It stores a random browser-made id, a step name, the game id and the invite
 * code from the referral cookie. Nothing else: no IP, no user agent, no picks.
 *
 * Always answers 204, including for junk input and database errors, so a
 * tracking failure can never surface in the game.
 */
import type { Express, Request, Response } from "express";
import { insertGuestFunnelEvent } from "./db";
import { isLinkPreviewBot } from "./referral";
import { parseGuestStep, refCodeFromCookieHeader } from "@shared/guestFunnel";

export function registerGuestFunnelRoute(app: Express): void {
  app.post("/api/guest-step", async (req: Request, res: Response) => {
    res.setHeader("X-Robots-Tag", "noindex");
    res.status(204).end();
    try {
      if (isLinkPreviewBot(req.headers["user-agent"])) return;
      const input = parseGuestStep(req.body);
      if (!input) return;
      await insertGuestFunnelEvent({
        ...input,
        refCode: refCodeFromCookieHeader(req.headers.cookie),
      });
    } catch (err) {
      console.warn("[guest-step] not recorded:", err instanceof Error ? err.message : err);
    }
  });
}

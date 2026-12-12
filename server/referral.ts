/**
 * Referral QR Code System
 * =======================
 * Handles the /r/[code] redirect endpoint embedded in every referral QR code
 * (merch items and members' personal codes) and the QR image endpoints.
 *
 * Flow:
 *   1. Visitor scans QR → GET /r/X7K2M9PQ
 *   2. Server looks up the code in referral_codes
 *   3. If active: records a scan event, sets a referral cookie, redirects to / (or /game for channel and personal links)
 *   4. If unassigned/suspended/not found: redirects to / with no cookie
 *
 * The referral cookie (munymo_ref) is read client-side after first sign-in
 * (ReferralAttribution -> referral.attributeSignup) to credit the code owner.
 *
 * Attribution window: 30 days from scan.
 */

import type { Express, Request, Response } from "express";
import crypto from "crypto";
import { getDb } from "./db";
import { referralCodes, referralEvents } from "../drizzle/schema";
import { eq, and, gte, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { CHANNEL_BATCH_ID } from "@shared/ownerDashboard";

// ─── Constants ────────────────────────────────────────────────────────────────

export const REFERRAL_COOKIE = "munymo_ref";
export const REFERRAL_ATTRIBUTION_DAYS = 30;
/** Always the apex domain, never derived from the request host. */
export const REFERRAL_BASE_URL = "https://munymo.com";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Anonymised device fingerprint: SHA-256(ip + userAgent). Never stored raw. */
function deviceFingerprint(req: Request): string {
  const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim()
    ?? req.socket.remoteAddress
    ?? "unknown";
  const ua = req.headers["user-agent"] ?? "unknown";
  return crypto.createHash("sha256").update(`${ip}:${ua}`).digest("hex").slice(0, 64);
}

/** Generate a cryptographically random 8-character alphanumeric code. */
export function generateReferralCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I to avoid confusion
  let code = "";
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}


/** True for the 8-character codes generateReferralCode() produces. */
export function isValidReferralCode(code: string): boolean {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(String(code).toUpperCase());
}

/** The URL a referral QR encodes. Contains nothing about the member. */
export function buildReferralUrl(code: string): string {
  return `${REFERRAL_BASE_URL}/r/${code.toUpperCase()}`;
}

/**
 * Where a scan lands. Recruitment channel links and members' personal invite
 * links go straight to the playable guest game (2026-12-08: six friends
 * clicked a personal link, landed on the long home page and none signed up).
 * Merch codes and anything inactive go to the landing page.
 */
export function referralRedirectTarget(
  code: { status: string; batchId: string | null; memberUserId?: number | null } | null
): "/" | "/game" {
  if (!code || code.status !== "active") return "/";
  return code.batchId === CHANNEL_BATCH_ID || code.memberUserId != null ? "/game" : "/";
}

/** Link-preview fetchers and crawlers must not count as scans. */
export function isLinkPreviewBot(userAgent: string | undefined): boolean {
  if (!userAgent) return true;
  return /bot\b|bot\/|crawler|spider|facebookexternalhit|whatsapp\/|slack-imgproxy|skypeuripreview|linkedinbot|embedly|curl|wget|headless|link ?preview/i.test(
    userAgent
  );
}

const QR_COLORS = { dark: "#000000", light: "#ffffff" };

/** Vector QR (print-ready). Same code in, same image out, for ever. */
export function renderReferralQrSvg(code: string): Promise<string> {
  return QRCode.toString(buildReferralUrl(code), {
    type: "svg",
    errorCorrectionLevel: "Q",
    margin: 4,
    color: QR_COLORS,
  });
}

/** 2048x2048 PNG QR (about 17 cm at 300 dpi). */
export function renderReferralQrPng(code: string): Promise<Buffer> {
  return QRCode.toBuffer(buildReferralUrl(code), {
    type: "png",
    errorCorrectionLevel: "Q",
    margin: 4,
    width: 2048,
    color: QR_COLORS,
  });
}

export type AttributionDecision = { ok: true } | { ok: false; reason: string };

/**
 * Pure decision for attributing a signup to a referral code. Order of checks:
 * already attributed, code missing/inactive, self-referral, no scan in window,
 * account predates the scan (only genuinely new accounts count as signups).
 */
export function decideAttribution(input: {
  alreadyAttributed: boolean;
  code: { status: string; ownerId: number | null } | null;
  scan: { createdAt: Date } | null;
  user: { id: number; createdAt: Date };
}): AttributionDecision {
  if (input.alreadyAttributed) return { ok: false, reason: "Already attributed" };
  if (!input.code || input.code.status !== "active") {
    return { ok: false, reason: "Code not active" };
  }
  if (input.code.ownerId !== null && input.code.ownerId === input.user.id) {
    return { ok: false, reason: "Self-referral" };
  }
  if (!input.scan) {
    return { ok: false, reason: "No matching scan within attribution window" };
  }
  if (input.user.createdAt.getTime() < input.scan.createdAt.getTime()) {
    return { ok: false, reason: "Account predates scan" };
  }
  return { ok: true };
}

/**
 * Returns the member's personal referral code, creating it on first call.
 * Never updates or deletes an existing personal row: the code never changes.
 */
export async function getOrCreateMemberCode(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");

  const find = async () => {
    const [row] = await db
      .select()
      .from(referralCodes)
      .where(eq(referralCodes.memberUserId, userId))
      .limit(1);
    return row;
  };

  const existing = await find();
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db.insert(referralCodes).values({
        code: generateReferralCode(),
        merchType: "other",
        ownerId: userId,
        memberUserId: userId,
        status: "active",
        enrolledAt: new Date(),
      });
    } catch {
      // Either another request created this member's code first, or the random
      // code collided with an existing one. Re-check, then retry if needed.
    }
    const row = await find();
    if (row) return row;
  }
  throw new Error("Could not create member referral code");
}

// ─── Route Registration ───────────────────────────────────────────────────────

export function registerReferralRoutes(app: Express): void {

  /**
   * GET /r/:code
   * The QR code URL. Records a scan event and redirects to the landing page
   * with a referral cookie set.
   */
  app.get("/r/:code", async (req: Request, res: Response) => {
    const { code } = req.params;
    res.setHeader("Cache-Control", "no-store");

    // Link-preview bots and crawlers: no scan, no cookie
    if (isLinkPreviewBot(req.headers["user-agent"])) {
      return res.redirect(302, "/");
    }

    try {
      // Look up the code
      const db = await getDb();
      if (!db) return res.redirect(302, "/");

      const [referral] = await db
        .select()
        .from(referralCodes)
        .where(eq(referralCodes.code, code.toUpperCase()))
        .limit(1);

      // Unknown or suspended code — silent redirect, no cookie
      if (!referral || referral.status !== "active") {
        return res.redirect(302, "/");
      }

      const fingerprint = deviceFingerprint(req);
      let cookieValue = `${code.toUpperCase()}:${Date.now()}`;

      // Check for a recent scan from this device to avoid duplicate scan counts
      const windowStart = new Date(Date.now() - 60 * 60 * 1000); // 1-hour dedup window
      const [recentScan] = await db
        .select({ id: referralEvents.id, referralCookie: referralEvents.referralCookie })
        .from(referralEvents)
        .where(
          and(
            eq(referralEvents.referralCodeId, referral.id),
            eq(referralEvents.eventType, "scan"),
            eq(referralEvents.deviceFingerprint, fingerprint),
            gte(referralEvents.createdAt, windowStart)
          )
        )
        .limit(1);

      if (recentScan) {
        // Re-scan inside the dedup window: keep the stored cookie value so
        // attribution can still find the original scan row.
        if (recentScan.referralCookie) cookieValue = recentScan.referralCookie;
      } else {
        // Record scan event
        await db.insert(referralEvents).values({
          referralCodeId: referral.id,
          eventType: "scan",
          ownerIdAtEvent: referral.ownerId ?? undefined,
          deviceFingerprint: fingerprint,
          referralCookie: cookieValue,
          attributed: false,
        });

        // Increment scan counter on the code
        await db
          .update(referralCodes)
          .set({ totalScans: sql`${referralCodes.totalScans} + 1` })
          .where(eq(referralCodes.id, referral.id));
      }

      // Set referral cookie — 30-day attribution window
      res.cookie(REFERRAL_COOKIE, cookieValue, {
        maxAge: REFERRAL_ATTRIBUTION_DAYS * 24 * 60 * 60 * 1000,
        httpOnly: false, // must be readable by client JS for Clerk post-signup hook
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
      });

      // Redirect: channel and personal links to the game, merch to the landing page
      return res.redirect(302, referralRedirectTarget(referral));

    } catch (err) {
      console.error("[referral] Error handling QR scan:", err);
      return res.redirect(302, "/");
    }
  });

  /**
   * GET /api/referral/qr/CODE.svg | CODE.png
   * Public, no lookup. Can only ever encode https://munymo.com/r/<valid code>.
   * ?download=1 sends it as an attachment.
   */
  app.get("/api/referral/qr/:file", async (req: Request, res: Response) => {
    const file = String(req.params.file);
    const dot = file.lastIndexOf(".");
    const code = dot > 0 ? file.slice(0, dot).toUpperCase() : "";
    const ext = dot > 0 ? file.slice(dot + 1).toLowerCase() : "";

    if ((ext !== "svg" && ext !== "png") || !isValidReferralCode(code)) {
      return res.status(404).type("text/plain").send("Not found");
    }

    try {
      const body = ext === "svg" ? await renderReferralQrSvg(code) : await renderReferralQrPng(code);
      res.setHeader("Content-Type", ext === "svg" ? "image/svg+xml; charset=utf-8" : "image/png");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Robots-Tag", "noindex");
      if (req.query.download === "1") {
        res.setHeader("Content-Disposition", `attachment; filename="munymo-qr-${code}.${ext}"`);
      }
      return res.send(body);
    } catch (err) {
      console.error("[referral] QR render failed:", err);
      return res.status(500).type("text/plain").send("Could not render QR code");
    }
  });
}

/**
 * Creates a recruitment channel link (see CHANNEL_BATCH_ID). Retries when the
 * random code collides with an existing one.
 */
export async function createChannelCode(label: string) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    try {
      await db.insert(referralCodes).values({
        code,
        merchType: "other",
        batchId: CHANNEL_BATCH_ID,
        notes: label,
        ownerId: null,
        memberUserId: null,
        status: "active",
        enrolledAt: new Date(),
      });
    } catch {
      continue; // most likely a code collision; try a fresh code
    }
    const [row] = await db.select().from(referralCodes).where(eq(referralCodes.code, code)).limit(1);
    if (row) return row;
  }
  throw new Error("Could not create channel link");
}

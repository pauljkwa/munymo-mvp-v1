import { describe, it, expect } from "vitest";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import {
  generateReferralCode,
  isValidReferralCode,
  buildReferralUrl,
  isLinkPreviewBot,
  renderReferralQrSvg,
  renderReferralQrPng,
  decideAttribution,
  referralRedirectTarget,
} from "./referral";

describe("referral codes", () => {
  it("generates 8-char codes without confusing characters", () => {
    for (let i = 0; i < 1000; i++) {
      const c = generateReferralCode();
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    }
  });

  it("validates codes strictly", () => {
    expect(isValidReferralCode("X7K2M9PQ")).toBe(true);
    for (const bad of ["X7K2M9P", "X7K2M9PQR", "X7K2M9P0", "../../etc", "", "X7K2.9PQ", "X7K/M9PQ"]) {
      expect(isValidReferralCode(bad)).toBe(false);
    }
  });

  it("builds the canonical URL with nothing personal in it", () => {
    const u = buildReferralUrl("x7k2m9pq");
    expect(u).toBe("https://munymo.com/r/X7K2M9PQ");
    expect(u).not.toMatch(/[@?]/);
  });
});

describe("referral QR rendering", () => {
  it("SVG is black on white and stable", async () => {
    const a = await renderReferralQrSvg("X7K2M9PQ");
    expect(a.startsWith("<svg") || a.includes("<svg")).toBe(true);
    expect(a).toContain("#000000");
    expect(a).toContain("#ffffff");
    expect(await renderReferralQrSvg("X7K2M9PQ")).toBe(a);
    expect(await renderReferralQrSvg("Y7K2M9PQ")).not.toBe(a);
  });

  it("PNG is 2048x2048, stable, and decodes to the referral URL", async () => {
    const a = await renderReferralQrPng("X7K2M9PQ");
    expect(a.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const png = PNG.sync.read(a);
    expect(png.width).toBe(2048);
    expect(png.height).toBe(2048);
    expect((await renderReferralQrPng("X7K2M9PQ")).equals(a)).toBe(true);
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    expect(decoded?.data).toBe("https://munymo.com/r/X7K2M9PQ");
  });
});

describe("isLinkPreviewBot", () => {
  it("flags bots and missing agents", () => {
    for (const ua of ["WhatsApp/2.23", "facebookexternalhit/1.1", "Slackbot-LinkExpanding 1.0", "Googlebot/2.1", undefined]) {
      expect(isLinkPreviewBot(ua)).toBe(true);
    }
  });
  it("lets in-app browsers through", () => {
    expect(isLinkPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 LinkedInApp/9.0")).toBe(false);
    expect(isLinkPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Twitter for iPhone")).toBe(false);
  });
  it("lets real browsers through", () => {
    expect(isLinkPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(isLinkPreviewBot("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36")).toBe(false);
  });
});

describe("decideAttribution", () => {
  const scanAt = new Date("2026-11-10T12:00:00Z");
  const base = {
    alreadyAttributed: false,
    code: { status: "active", ownerId: 5 },
    scan: { createdAt: scanAt },
    user: { id: 9, createdAt: new Date("2026-11-10T12:00:05Z") },
  };
  it("accepts a normal new signup", () => {
    expect(decideAttribution(base)).toEqual({ ok: true });
  });
  it("rejects each bad case", () => {
    expect(decideAttribution({ ...base, alreadyAttributed: true }).ok).toBe(false);
    expect(decideAttribution({ ...base, code: null }).ok).toBe(false);
    expect(decideAttribution({ ...base, code: { status: "suspended", ownerId: 5 } }).ok).toBe(false);
    expect(decideAttribution({ ...base, user: { id: 5, createdAt: base.user.createdAt } })).toEqual({ ok: false, reason: "Self-referral" });
    expect(decideAttribution({ ...base, scan: null }).ok).toBe(false);
  });
  it("only counts accounts created at or after the scan", () => {
    const before = new Date(scanAt.getTime() - 1000);
    const after = new Date(scanAt.getTime() + 1000);
    expect(decideAttribution({ ...base, user: { id: 9, createdAt: before } })).toEqual({ ok: false, reason: "Account predates scan" });
    expect(decideAttribution({ ...base, user: { id: 9, createdAt: after } }).ok).toBe(true);
    expect(decideAttribution({ ...base, user: { id: 9, createdAt: scanAt } }).ok).toBe(true);
  });
});

describe("referralRedirectTarget", () => {
  it("sends active channel links to the game", () => {
    expect(referralRedirectTarget({ status: "active", batchId: "channel" })).toBe("/game");
  });
  it("sends a member's personal link to the game", () => {
    expect(referralRedirectTarget({ status: "active", batchId: null, memberUserId: 258 })).toBe("/game");
    expect(referralRedirectTarget({ status: "suspended", batchId: null, memberUserId: 258 })).toBe("/");
  });
  it("sends every other code to the landing page", () => {
    expect(referralRedirectTarget({ status: "active", batchId: null })).toBe("/");
    expect(referralRedirectTarget({ status: "active", batchId: null, memberUserId: null })).toBe("/");
    expect(referralRedirectTarget({ status: "active", batchId: "mug-2026" })).toBe("/");
    expect(referralRedirectTarget({ status: "suspended", batchId: "channel" })).toBe("/");
    expect(referralRedirectTarget(null)).toBe("/");
  });
});

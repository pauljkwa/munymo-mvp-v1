import { describe, expect, it } from "vitest";
import { detectPlatform, inAppSystem, isIOSUserAgent } from "@/lib/platform";
import {
  INSTALL_ASK_RETURN_MS,
  parseInstallAsk,
  recordInstallDismissal,
  shouldShowInstallAsk,
} from "@/lib/installAsk";
import { PUSH_TEST_WINDOW_MS, claimPushTest, pushTestAllowed } from "./pushTestLimit";

// Real user-agent strings.
const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15",
  iphoneEdge:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/126.2592.87 Version/17.0 Mobile/15E148 Safari/604.1",
  ipadMobile:
    "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  // iPadOS 13+ default: identical to a Mac.
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  iphoneFacebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/466.0.0.40.108;FBBV/588121075;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.2.18.89 (iPhone14,5; iOS 17_5; en_US; en-US; scale=3.00; 1170x2532; 600316880)",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0",
  androidFacebook:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240605.024; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/467.0.0.37.101;]",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240605.024; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 Instagram 340.0.0.30.109 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 600316880)",
  androidGenericWebview:
    "Mozilla/5.0 (Linux; Android 13; SM-A546B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36",
  androidTikTok:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 musical_ly_2023405030 BytedanceWebview/d8a21c6",
  iphoneLinkedIn:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 LinkedInApp/9.30.1234",
  iphoneLine:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.9.0",
  iphoneTwitter:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone",
  iphoneSnapchat:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/12.90.0.38 (like Safari/8618.2.12.0.2)",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};

const browser = { standalone: false, hasTouch: false };
const phone = { standalone: false, hasTouch: true };
const installed = { standalone: true, hasTouch: true };

describe("detectPlatform", () => {
  it("iPhone Safari is ios-safari", () => {
    expect(detectPlatform(UA.iphoneSafari, phone)).toBe("ios-safari");
  });
  it("iPad (mobile UA) is ios-safari", () => {
    expect(detectPlatform(UA.ipadMobile, phone)).toBe("ios-safari");
  });
  it("an iPad on its desktop setting (Mac UA with touch) is ios-safari", () => {
    expect(detectPlatform(UA.ipadDesktopMode, phone)).toBe("ios-safari");
    expect(isIOSUserAgent(UA.ipadDesktopMode, true)).toBe(true);
  });
  it("a real Mac with no touch screen is desktop", () => {
    expect(detectPlatform(UA.macSafari, browser)).toBe("desktop");
    expect(isIOSUserAgent(UA.macSafari, false)).toBe(false);
  });
  it("Chrome, Firefox and Edge on iPhone are ios-other-browser", () => {
    expect(detectPlatform(UA.iphoneChrome, phone)).toBe("ios-other-browser");
    expect(detectPlatform(UA.iphoneFirefox, phone)).toBe("ios-other-browser");
    expect(detectPlatform(UA.iphoneEdge, phone)).toBe("ios-other-browser");
  });
  it("the iPhone home screen app is ios-standalone", () => {
    expect(detectPlatform(UA.iphoneSafari, installed)).toBe("ios-standalone");
    expect(detectPlatform(UA.ipadDesktopMode, installed)).toBe("ios-standalone");
  });
  it("Chrome on Android is android-chrome", () => {
    expect(detectPlatform(UA.androidChrome, phone)).toBe("android-chrome");
  });
  it("Samsung Internet and Firefox on Android are android-other", () => {
    expect(detectPlatform(UA.androidSamsung, phone)).toBe("android-other");
    expect(detectPlatform(UA.androidFirefox, phone)).toBe("android-other");
  });
  it("the installed Android app is android-standalone", () => {
    expect(detectPlatform(UA.androidChrome, installed)).toBe("android-standalone");
  });
  it("Facebook and Instagram are in-app on both systems", () => {
    expect(detectPlatform(UA.iphoneFacebook, phone)).toBe("in-app");
    expect(detectPlatform(UA.iphoneInstagram, phone)).toBe("in-app");
    expect(detectPlatform(UA.androidFacebook, phone)).toBe("in-app");
    expect(detectPlatform(UA.androidInstagram, phone)).toBe("in-app");
  });
  it("other in-app markers and the generic Android WebView are in-app", () => {
    expect(detectPlatform(UA.iphoneLinkedIn, phone)).toBe("in-app");
    expect(detectPlatform(UA.iphoneLine, phone)).toBe("in-app");
    expect(detectPlatform(UA.iphoneTwitter, phone)).toBe("in-app");
    expect(detectPlatform(UA.iphoneSnapchat, phone)).toBe("in-app");
    expect(detectPlatform(UA.androidTikTok, phone)).toBe("in-app");
    expect(detectPlatform(UA.androidGenericWebview, phone)).toBe("in-app");
  });
  it("in-app is checked before standalone and before iOS", () => {
    expect(detectPlatform(UA.iphoneFacebook, installed)).toBe("in-app");
  });
  it("in-app carries the underlying system", () => {
    expect(inAppSystem(UA.iphoneFacebook, true)).toBe("ios");
    expect(inAppSystem(UA.androidInstagram, true)).toBe("android");
    expect(inAppSystem(UA.windowsChrome, false)).toBe("other");
  });
  it("everything else is desktop", () => {
    expect(detectPlatform(UA.windowsChrome, browser)).toBe("desktop");
    // An installed desktop PWA still gets no install ask or phone wording.
    expect(detectPlatform(UA.windowsChrome, { standalone: true, hasTouch: false })).toBe("desktop");
  });
});

describe("install ask dismissal rule", () => {
  const day = 24 * 60 * 60 * 1000;
  const t0 = 1_800_000_000_000;

  it("shows when never dismissed", () => {
    expect(shouldShowInstallAsk(null, t0)).toBe(true);
  });
  it("hides after the first dismissal, until 30 days have passed", () => {
    const s = recordInstallDismissal(null, t0);
    expect(s).toEqual({ dismissals: 1, lastDismissedAt: t0 });
    expect(shouldShowInstallAsk(s, t0 + 1 * day)).toBe(false);
    expect(shouldShowInstallAsk(s, t0 + 29 * day)).toBe(false);
    expect(shouldShowInstallAsk(s, t0 + INSTALL_ASK_RETURN_MS)).toBe(true);
  });
  it("never returns after the second dismissal", () => {
    const first = recordInstallDismissal(null, t0);
    const second = recordInstallDismissal(first, t0 + 31 * day);
    expect(second.dismissals).toBe(2);
    expect(shouldShowInstallAsk(second, t0 + 400 * day)).toBe(false);
  });
  it("treats unreadable storage as never dismissed", () => {
    expect(parseInstallAsk(null)).toBeNull();
    expect(parseInstallAsk("nonsense")).toBeNull();
    expect(parseInstallAsk('{"dismissals":"x"}')).toBeNull();
    expect(parseInstallAsk('{"dismissals":1,"lastDismissedAt":5}')).toEqual({ dismissals: 1, lastDismissedAt: 5 });
  });
});

describe("push.sendTest rate limit", () => {
  it("allows the first send and blocks within the minute", () => {
    expect(pushTestAllowed(undefined, 1000)).toBe(true);
    expect(pushTestAllowed(1000, 1000 + PUSH_TEST_WINDOW_MS - 1)).toBe(false);
    expect(pushTestAllowed(1000, 1000 + PUSH_TEST_WINDOW_MS)).toBe(true);
  });
  it("limits per user, not globally", () => {
    const now = 5_000_000;
    expect(claimPushTest(901, now)).toBe(true);
    expect(claimPushTest(901, now + 1000)).toBe(false);
    expect(claimPushTest(902, now + 1000)).toBe(true);
    expect(claimPushTest(901, now + PUSH_TEST_WINDOW_MS)).toBe(true);
  });
});

describe("results email iPhone line", () => {
  const base = {
    playerName: "Pat", companyAName: "A Co", companyATicker: "AAA", companyBName: "B Co", companyBTicker: "BBB",
    winner: "A" as const, predictionScore: 40, validationScore: 15, totalScore: 55, gameDate: "2026-12-12",
  };
  const LINE = "On your iPhone, open Munymo from your home screen icon to see it in the app.";
  it("appears only when onIphone is set", async () => {
    const { buildResultPublishedEmail } = await import("./email");
    expect(buildResultPublishedEmail({ ...base, onIphone: true }).html).toContain(LINE);
    expect(buildResultPublishedEmail(base).html).not.toContain(LINE);
  });
});

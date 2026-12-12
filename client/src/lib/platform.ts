/**
 * Which kind of device and browser is this? Decides what the home screen and
 * notification invitations say, because the honest answer differs a lot:
 * iPhone needs the Share menu, Android Chrome can install in one tap, and a
 * Facebook or Instagram in-app browser can do neither (and can't keep a
 * sign-in or send notifications either).
 *
 * The detection functions are pure (user-agent string plus two booleans) so
 * they can be unit tested with real user-agent strings; the thin wrappers at
 * the bottom read the live browser.
 */

export type Platform =
  | "ios-safari"
  | "ios-other-browser"
  | "ios-standalone"
  | "android-chrome"
  | "android-other"
  | "android-standalone"
  | "in-app"
  | "desktop";

export type PlatformEnv = {
  /** Running as an installed home screen app. */
  standalone: boolean;
  /** The device has a touch screen (navigator.maxTouchPoints > 1). */
  hasTouch: boolean;
};

/** The system underneath an in-app browser, so wording can say Safari or Chrome. */
export type InAppSystem = "ios" | "android" | "other";

// Embedded browsers that open links from social apps. They don't share the
// phone browser's sign-ins, block Google sign-in, and can't hold push.
// "; wv)" is Android's generic WebView marker.
const IN_APP_MARKERS = /FBAN|FBAV|Instagram|Line\/|LinkedInApp|Snapchat|Twitter|BytedanceWebview|musical_ly/;
const ANDROID_WEBVIEW = /; wv\)/;

/** iPhone, iPad, iPod, or an iPad on its desktop setting (Macintosh UA that has a touch screen). */
export function isIOSUserAgent(userAgent: string, hasTouch: boolean): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  // Since iPadOS 13 Safari sends a Mac user agent by default. A real Mac has
  // no touch screen, so touch is what tells them apart.
  return /Macintosh/.test(userAgent) && hasTouch;
}

function isAndroidUserAgent(userAgent: string): boolean {
  return /Android/i.test(userAgent);
}

export function isInAppBrowser(userAgent: string): boolean {
  return IN_APP_MARKERS.test(userAgent) || (isAndroidUserAgent(userAgent) && ANDROID_WEBVIEW.test(userAgent));
}

export function inAppSystem(userAgent: string, hasTouch = false): InAppSystem {
  if (isIOSUserAgent(userAgent, hasTouch)) return "ios";
  if (isAndroidUserAgent(userAgent)) return "android";
  return "other";
}

export function detectPlatform(userAgent: string, env: PlatformEnv): Platform {
  // In-app is checked first: Facebook's iPhone browser is still iOS and its
  // Android one is still Android, but neither can do what the plain browser can.
  if (isInAppBrowser(userAgent)) return "in-app";

  if (isIOSUserAgent(userAgent, env.hasTouch)) {
    if (env.standalone) return "ios-standalone";
    return /CriOS|FxiOS|EdgiOS/.test(userAgent) ? "ios-other-browser" : "ios-safari";
  }

  if (isAndroidUserAgent(userAgent)) {
    if (env.standalone) return "android-standalone";
    // Plain Chrome only. Samsung Internet, Firefox, Opera, Edge and UC all
    // include "Chrome/" or behave differently, so they take the manual path.
    const isPlainChrome =
      /Chrome\//.test(userAgent) && !/SamsungBrowser|Firefox|OPR\/|EdgA|UCBrowser|Vivaldi/.test(userAgent);
    return isPlainChrome ? "android-chrome" : "android-other";
  }

  return "desktop";
}

/** The platforms that run inside the installed home screen app. */
export function isStandalonePlatform(p: Platform): boolean {
  return p === "ios-standalone" || p === "android-standalone";
}

export function isIOSPlatform(p: Platform): boolean {
  return p === "ios-safari" || p === "ios-other-browser" || p === "ios-standalone";
}

// ─── Live-browser wrappers ───────────────────────────────────────────────────

/** Detect if running as an installed PWA (standalone mode) */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as any).standalone === true
  );
}

function hasTouchScreen(): boolean {
  return typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 1;
}

/** Detect iOS (iPhone/iPad, including an iPad on its desktop setting) */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return isIOSUserAgent(navigator.userAgent, hasTouchScreen());
}

export function currentPlatform(): Platform {
  if (typeof navigator === "undefined") return "desktop";
  return detectPlatform(navigator.userAgent, { standalone: isStandalone(), hasTouch: hasTouchScreen() });
}

export function currentInAppSystem(): InAppSystem {
  if (typeof navigator === "undefined") return "other";
  return inAppSystem(navigator.userAgent, hasTouchScreen());
}

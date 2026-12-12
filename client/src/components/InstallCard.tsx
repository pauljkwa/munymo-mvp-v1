import { useEffect, useState, useSyncExternalStore } from "react";
import { Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { IosInstallSheet } from "@/components/IosInstallSheet";
import { trackEvent } from "@/lib/analytics";
import { canInstall, onInstalled, promptInstall, subscribe } from "@/lib/installPrompt";
import { readInstallAsk, shouldShowInstallAsk, writeInstallDismissal } from "@/lib/installAsk";
import { currentPlatform, type Platform } from "@/lib/platform";

/**
 * The home screen invitation, shown under the score on a player's first
 * published result in a browser (the caller decides WHEN; this decides WHAT).
 *
 * What it says depends on the device:
 * - Android Chrome with a captured install event: a real [Install] button.
 * - Other Android browsers: the same card with the menu instructions instead.
 * - iPhone and iPad browsers: a card whose button opens the Share-menu sheet.
 * - In-app browsers, desktop and the installed app itself: nothing at all.
 *
 * Dismissal is remembered (see lib/installAsk.ts). `ignoreDismissal` is for
 * /profile, where the card is always available and has no "Not now".
 */
export function InstallCard({
  ignoreDismissal = false,
  className = "",
  platform,
}: {
  ignoreDismissal?: boolean;
  className?: string;
  /** For tests and mockups; by default read from the browser. */
  platform?: Platform;
}) {
  const [p] = useState<Platform>(() => platform ?? currentPlatform());
  const eventCaptured = useSyncExternalStore(subscribe, canInstall, () => false);
  const [hidden, setHidden] = useState(() => !ignoreDismissal && !shouldShowInstallAsk(readInstallAsk(), Date.now()));
  const [sheetOpen, setSheetOpen] = useState(false);

  const isIos = p === "ios-safari" || p === "ios-other-browser";
  const isAndroid = p === "android-chrome" || p === "android-other";
  // Android Chrome only offers the card once Chrome has said install is possible.
  const visible = !hidden && (isIos || p === "android-other" || (p === "android-chrome" && eventCaptured));

  useEffect(() => {
    if (visible) trackEvent("install_card_shown", { platform: p });
    // Once per time the card appears, not on every re-render.
  }, [visible, p]);

  useEffect(() => {
    if (!isAndroid) return;
    return onInstalled(() => {
      trackEvent("install_accepted", { platform: p });
      toast.success("Munymo is on your home screen.");
      setHidden(true);
    });
  }, [isAndroid, p]);

  if (!visible) return null;

  function dismiss() {
    trackEvent("install_dismissed", { platform: p });
    if (!ignoreDismissal) writeInstallDismissal();
    setHidden(true);
  }

  async function install() {
    const outcome = await promptInstall();
    if (outcome === "dismissed") dismiss();
    // "accepted" is announced by the appinstalled listener above.
    if (outcome === "accepted") setHidden(true);
  }

  return (
    <div
      className={`card-glass p-4 flex items-start gap-3 ${className}`}
      style={{ borderColor: "var(--color-brand-muted)" }}
    >
      <div className="flex-shrink-0 mt-0.5" style={{ color: "var(--color-brand)" }}>
        <Smartphone size={18} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium mb-1" style={{ color: "var(--color-foreground)" }}>
          {isIos ? "Put Munymo on your home screen" : "Add Munymo to your home screen"}
        </p>
        <p className="text-xs mb-3" style={{ color: "var(--color-muted)" }}>
          {isIos
            ? "It opens like an app, stays signed in, and can send your result as a notification."
            : p === "android-chrome"
              ? "One tap. Opens like an app, no download from the Play Store."
              : "Open your browser's menu, then tap Add to Home screen."}
        </p>
        <div className="flex items-center gap-2">
          {isIos && (
            <button className="btn-gold text-xs px-3 min-h-[44px]" onClick={() => setSheetOpen(true)}>
              Show me how
            </button>
          )}
          {p === "android-chrome" && (
            <button className="btn-gold text-xs px-3 min-h-[44px]" onClick={install}>
              Install
            </button>
          )}
          {!ignoreDismissal && (
            <button
              className="text-xs underline min-h-[44px] px-2"
              style={{ color: "var(--color-subtle)" }}
              onClick={dismiss}
            >
              Not now
            </button>
          )}
        </div>
      </div>
      {!ignoreDismissal && (
        <button
          onClick={dismiss}
          aria-label="Dismiss"
          className="flex-shrink-0 p-3 -m-2 rounded hover:opacity-70"
          style={{ color: "var(--color-subtle)" }}
        >
          <X size={14} />
        </button>
      )}
      {isIos && <IosInstallSheet open={sheetOpen} onOpenChange={setSheetOpen} onKeepEmail={dismiss} platform={p} />}
    </div>
  );
}

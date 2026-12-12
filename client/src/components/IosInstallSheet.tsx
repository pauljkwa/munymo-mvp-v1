import { useEffect } from "react";
import { currentPlatform, type Platform } from "@/lib/platform";
import { trackEvent } from "@/lib/analytics";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * The one explanation an iPhone player gets when they ask for the home screen
 * app or notifications in a browser, wherever they ask (profile, game result,
 * after sign-up).
 *
 * WHY a sheet with a reason first: Apple only delivers web push to sites
 * added to the Home Screen. Without the reason, "add us to your home screen"
 * reads as an app grabbing screen space, and without the steps, an Enable
 * button that silently does nothing reads as a fault (Paul, 2026-10-05).
 *
 * The second sign-in is real, checked on Paul's iPhone 2026-10-05: Safari and
 * the Home Screen app don't share sign-ins. The sheet says so in one
 * sentence rather than as a step, so the list stays at two steps.
 *
 * `platform` is for tests and mockups; by default it is read from the browser.
 */
export function IosInstallSheet({
  open,
  onOpenChange,
  onKeepEmail,
  platform,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called when the player chooses "Keep using email" (the sheet closes either way). */
  onKeepEmail?: () => void;
  platform?: Platform;
}) {
  const p = platform ?? currentPlatform();
  // Chrome, Firefox and Edge on iPhone put Share in the address bar; Safari
  // tucks it under ••• (iOS 26) or on the bottom bar (older).
  const otherBrowser = p === "ios-other-browser";

  // One event per opening, whichever screen opened the sheet.
  useEffect(() => {
    if (open) trackEvent("ios_sheet_opened", { platform: p });
  }, [open, p]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl max-h-[90vh] overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-lg">Put Munymo on your home screen</SheetTitle>
          <SheetDescription>
            It opens like an app, stays signed in, and can send your result as a notification.
            It's a shortcut, not an App Store download.
          </SheetDescription>
        </SheetHeader>

        <ol className="px-4 space-y-3 text-sm" style={{ color: "var(--color-foreground)" }}>
          {otherBrowser ? (
            <Step n={1}>
              Tap <strong>Share</strong> <ShareIcon /> in the address bar
            </Step>
          ) : (
            // Newer Safari (iOS 26) tucks Share inside the ••• menu; older
            // versions show it on the bottom bar. Paul hit the first case on
            // 2026-10-05, so lead with it and mention the other.
            <Step n={1}>
              Tap <strong>•••</strong> at the bottom right, then tap <strong>Share</strong> <ShareIcon />
              <span className="block text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
                On some iPhones the Share button <ShareIcon /> is right on the bottom bar.
              </span>
            </Step>
          )}
          <Step n={2}>
            Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>
            <span className="block text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
              You may need to scroll down to find it.
            </span>
          </Step>
        </ol>

        <p className="px-4 mt-4 text-sm" style={{ color: "var(--color-muted)" }}>
          Then open Munymo from the new icon. It will ask you to sign in once more and take it from there.
        </p>

        <div className="px-4 mt-4 flex flex-col items-center gap-1">
          <button className="btn-brand w-full justify-center" onClick={() => onOpenChange(false)}>
            Got it
          </button>
          <button
            className="min-h-[44px] px-3 text-sm underline"
            style={{ color: "var(--color-subtle)" }}
            onClick={() => {
              onKeepEmail?.();
              onOpenChange(false);
            }}
          >
            Keep using email
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span
        className="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold"
        style={{ background: "var(--color-brand)", color: "var(--color-brand-foreground)" }}
      >
        {n}
      </span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}

/** Safari's Share glyph: a square with an arrow coming out of the top. */
function ShareIcon() {
  return (
    <svg
      aria-label="the Share button"
      role="img"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      className="inline -mt-1 mx-0.5"
      fill="none"
      stroke="#007AFF"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
      <path d="M12 15V3" />
      <path d="M8.5 6.5 12 3l3.5 3.5" />
    </svg>
  );
}

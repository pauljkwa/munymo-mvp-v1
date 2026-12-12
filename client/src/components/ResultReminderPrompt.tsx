import { useEffect, useState } from "react";
import { Bell, X, Loader2, Smartphone } from "lucide-react";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { IosInstallSheet } from "@/components/IosInstallSheet";
import { toast } from "sonner";
import { trackEvent } from "@/lib/analytics";
import { currentPlatform } from "@/lib/platform";

/**
 * Offers push notifications at the one moment a player is motivated to say yes:
 * straight after their gut pick, when they have money on the table (figuratively)
 * and the result is hours away.
 *
 * WHY here rather than only on /profile: `users.pushOptIn` defaults to true at
 * signup, so every new player LOOKS reachable while having no subscription at
 * all — a push needs a `push_subscriptions` row holding a real browser
 * endpoint. The first real signup had pushOptIn true, zero devices, made a gut
 * pick, and was never contacted again because nothing could reach them. Asking
 * on a settings page they may never open does not fix that; asking here does.
 *
 * Deliberately quiet: one dismissal is remembered forever, and the prompt never
 * appears for players who already subscribed, blocked notifications, or are on
 * a browser that can't support them.
 *
 * Works on any step of the game, including the iPhone home screen app's first
 * open (standalone is the one place iOS can hold a push subscription).
 *
 * `variant="signup"` is the wording used straight after an account is created
 * ("Rather get it on your lock screen?"); the behavior and the remembered
 * dismissal are identical.
 */
const DISMISS_KEY = "munymo-result-reminder-dismissed";

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export default function ResultReminderPrompt({ variant = "default" }: { variant?: "default" | "signup" }) {
  const { state, subscribe, isLoading, serverSubscribed } = usePushNotifications();
  const [dismissed, setDismissed] = useState(wasDismissed);
  const [sheetOpen, setSheetOpen] = useState(false);

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* a dismissal we can't persist is still honoured for this session */
    }
  }

  // Nothing useful to offer in these states, so stay out of the way entirely.
  const hidden =
    dismissed ||
    serverSubscribed ||
    state === "loading" ||
    state === "subscribed" ||
    state === "unsupported" ||
    state === "permission_denied";

  useEffect(() => {
    if (!hidden) trackEvent("push_prompt_shown", { platform: currentPlatform() });
  }, [hidden]);

  if (hidden) return null;

  // iOS can only receive push once the site is installed to the home screen,
  // so the button opens the sheet that explains why and how.
  const iosNeedsInstall = state === "needs_install";

  return (
    <div
      className="card-glass p-4 mb-6 flex items-start gap-3"
      style={{ borderColor: "var(--color-brand-muted)" }}
    >
      <div className="flex-shrink-0 mt-0.5" style={{ color: "var(--color-brand)" }}>
        {iosNeedsInstall ? <Smartphone size={18} /> : <Bell size={18} />}
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium mb-1" style={{ color: "var(--color-foreground)" }}>
          {iosNeedsInstall
            ? "Want results as a notification instead of email?"
            : variant === "signup"
              ? "Rather get it on your lock screen?"
              : "Want to know how you did?"}
        </p>
        <p className="text-xs mb-3" style={{ color: "var(--color-muted)" }}>
          {iosNeedsInstall
            ? "On iPhone this takes one quick step first."
            : variant === "signup"
              ? "One notification when the result lands, one before a pick locks."
              : "Today's result lands after the market closes. We can ping you when it does — and remind you before your pick locks."}
        </p>

        <div className="flex items-center gap-3">
        {iosNeedsInstall ? (
          <button className="btn-gold text-xs px-3 min-h-[44px]" onClick={() => setSheetOpen(true)}>
            <Smartphone size={13} />
            Show me how
          </button>
        ) : (
          <button
            className="btn-gold text-xs px-3 min-h-[44px]"
            disabled={isLoading}
            onClick={async () => {
              // subscribe() resolves false (and sets its own error state)
              // rather than throwing, and sends the test notification itself.
              const ok = await subscribe();
              if (ok) toast.success("Notifications are on. We just sent you a test.");
              else toast.error("Couldn't turn on notifications. You can try again from your profile.");
            }}
          >
            {isLoading ? <Loader2 size={13} className="animate-spin" /> : <Bell size={13} />}
            Turn on notifications
          </button>
        )}
          <button className="text-xs underline min-h-[44px] px-2" style={{ color: "var(--color-subtle)" }} onClick={dismiss}>
            {variant === "signup" ? "Not now" : "No thanks"}
          </button>
        </div>
      </div>
      <IosInstallSheet open={sheetOpen} onOpenChange={setSheetOpen} />

      <button
        onClick={dismiss}
        aria-label="Dismiss"
        className="flex-shrink-0 p-3 -m-2 rounded hover:opacity-70"
        style={{ color: "var(--color-subtle)" }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

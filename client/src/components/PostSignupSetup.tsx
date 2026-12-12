import { useState } from "react";
import { Copy, ExternalLink, Smartphone } from "lucide-react";
import { toast } from "sonner";
import ResultReminderPrompt from "@/components/ResultReminderPrompt";
import { IosInstallSheet } from "@/components/IosInstallSheet";
import { currentInAppSystem, currentPlatform, type Platform } from "@/lib/platform";

/**
 * The ONE optional block shown under "Saved to your account" straight after a
 * guest creates their account, plus the founding-member line that closes the
 * screen. Which block depends on the device:
 *
 * - iPhone/iPad browsers: just a text link that opens the home screen sheet.
 *   Email already works with no setup, so nothing louder is asked.
 * - Android and desktop: the lock screen notifications card (a ResultReminderPrompt
 *   in its "signup" wording, so subscribe logic and the remembered dismissal
 *   are shared with the rest of the game).
 * - In-app browsers (Facebook, Instagram and similar): a card telling them to
 *   open munymo.com in the real browser next time, with a Copy link button
 *   and, on Android, an Open in Chrome shortcut.
 * - The installed home screen app: nothing; the first-open flow covers it.
 */

const CHROME_INTENT = "intent://munymo.com/game#Intent;scheme=https;package=com.android.chrome;end";

export function PostSignupSetup({ platform, className = "" }: { platform?: Platform; className?: string }) {
  const p = platform ?? currentPlatform();
  return (
    <div className={className}>
      {p === "ios-safari" || p === "ios-other-browser" ? (
        <IosNotificationLink />
      ) : p === "in-app" ? (
        <InAppCard />
      ) : p === "ios-standalone" || p === "android-standalone" ? null : (
        <ResultReminderPrompt variant="signup" />
      )}
      <p className="text-xs mt-3" style={{ color: "var(--color-muted)" }}>
        Day 1. Your join date is recorded as a founding member.
      </p>
    </div>
  );
}

function IosNotificationLink() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="inline-flex items-center gap-1.5 text-sm underline min-h-[44px]"
        style={{ color: "var(--color-brand)" }}
        onClick={() => setOpen(true)}
      >
        <Smartphone size={14} />
        Get it as a notification instead
      </button>
      <IosInstallSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

function InAppCard() {
  const system = currentInAppSystem();
  const browser = system === "ios" ? "Safari" : system === "android" ? "Chrome" : "your browser";

  async function copyLink() {
    // The write must happen inside the click: browsers refuse clipboard
    // access that isn't tied to a tap, and in-app browsers are the strictest.
    try {
      await navigator.clipboard.writeText("https://munymo.com/game");
      toast.success("Link copied. Paste it into " + browser + ".");
    } catch {
      toast.error("Couldn't copy. Type munymo.com into " + browser + " instead.");
    }
  }

  return (
    <div className="card-glass p-4" style={{ borderColor: "var(--color-brand-muted)" }}>
      <p className="text-sm font-medium mb-1" style={{ color: "var(--color-foreground)" }}>
        Next time, open munymo.com in {browser}
      </p>
      <p className="text-xs mb-3" style={{ color: "var(--color-muted)" }}>
        You're inside this app's built-in browser, which can't keep you signed in or send notifications.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-gold text-xs px-3 min-h-[44px]" onClick={copyLink}>
          <Copy size={13} />
          Copy link
        </button>
        {system === "android" && (
          // If the in-app browser ignores the intent link nothing happens,
          // and the Copy link button beside it is the fallback.
          <a className="btn-ghost text-xs px-3 min-h-[44px]" href={CHROME_INTENT}>
            <ExternalLink size={13} />
            Open in Chrome
          </a>
        )}
      </div>
    </div>
  );
}

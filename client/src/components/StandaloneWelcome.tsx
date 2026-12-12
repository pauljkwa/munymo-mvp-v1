import { useEffect } from "react";
import { SignInButton } from "@clerk/clerk-react";
import { trackEvent } from "@/lib/analytics";
import { currentPlatform } from "@/lib/platform";

/**
 * First screen of the iPhone home screen app when nobody is signed in.
 *
 * WHY: Safari and the home screen app keep separate sign-ins (checked on
 * Paul's iPhone 2026-10-05), so a player who just installed from a signed-in
 * Safari lands here signed out. Dropping them into the guest game would look
 * like their account vanished; this says plainly what happened and that it's
 * a one-time step. "Just let me play" is the quiet way out for someone who
 * only wants to try the game.
 */
export function StandaloneWelcome({ onPlayAsGuest }: { onPlayAsGuest: () => void }) {
  useEffect(() => {
    trackEvent("standalone_first_open", { platform: currentPlatform() });
  }, []);

  return (
    <div className="card-glass p-6 text-center max-w-md mx-auto">
      <h1 className="font-display text-2xl mb-2" style={{ color: "var(--color-foreground)" }}>
        Welcome back
      </h1>
      <p className="text-sm mb-5" style={{ color: "var(--color-muted)" }}>
        Sign in once here and you'll stay signed in.
      </p>
      <SignInButton mode="modal">
        <button className="btn-brand w-full justify-center min-h-[44px]">Sign in</button>
      </SignInButton>
      <p className="text-xs mt-4" style={{ color: "var(--color-subtle)" }}>
        Apple keeps this app's sign-in separate from Safari. Use the same Google account or email as before.
      </p>
      <button
        className="text-xs underline mt-2 min-h-[44px] px-3"
        style={{ color: "var(--color-subtle)" }}
        onClick={onPlayAsGuest}
      >
        Just let me play
      </button>
    </div>
  );
}

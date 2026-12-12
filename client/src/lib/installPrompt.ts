/**
 * Holds Chrome's `beforeinstallprompt` event so a button can fire it later.
 *
 * WHY a module and not component state: Chrome fires the event once, early,
 * often before any React component has mounted. If nothing is listening at
 * that moment it's gone and the one-tap install card could never appear.
 * `initInstallPrompt()` is therefore called from main.tsx before React renders.
 *
 * Only Chromium browsers on Android and desktop fire the event. Safari and
 * Firefox never do, so `canInstall()` is false there and the card falls back
 * to written instructions.
 */

/** Chrome's event; not in lib.dom yet. */
export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
};

export type InstallOutcome = "accepted" | "dismissed" | "unavailable";

let deferred: BeforeInstallPromptEvent | null = null;
let initialized = false;
const changeListeners = new Set<() => void>();
const installedListeners = new Set<() => void>();

function notifyChange() {
  changeListeners.forEach((l) => l());
}

export function initInstallPrompt(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (e) => {
    // Stop Chrome's own mini-infobar; our card decides when to ask.
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notifyChange();
  });

  window.addEventListener("appinstalled", () => {
    // The event can only be used once, and an installed app needs no ask.
    deferred = null;
    notifyChange();
    installedListeners.forEach((l) => l());
  });
}

/** Called whenever the captured event appears or goes away. Returns an unsubscribe. */
export function subscribe(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

/** Called once when the app gets installed. Returns an unsubscribe. */
export function onInstalled(listener: () => void): () => void {
  installedListeners.add(listener);
  return () => {
    installedListeners.delete(listener);
  };
}

export function canInstall(): boolean {
  return deferred !== null;
}

export async function promptInstall(): Promise<InstallOutcome> {
  const event = deferred;
  if (!event) return "unavailable";
  // A saved event can only be prompted once, whatever the answer.
  deferred = null;
  notifyChange();
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  } catch {
    return "unavailable";
  }
}

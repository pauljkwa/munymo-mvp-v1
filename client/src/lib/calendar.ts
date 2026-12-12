/**
 * "Remind me at the close": a calendar file a guest can add without an
 * account, so they come back for a result that lands hours after they play.
 *
 * Results are published by the post-close run that starts at 16:15 New York
 * time (see the cadence spec), so the reminder is set for 17:00 New York time
 * on the game's trading day, comfortably after it.
 */

const REMINDER_HOUR_NY = 17;

/** UTC instant of `hour`:00 New York time on `gameDate` (YYYY-MM-DD), DST-safe. */
export function newYorkTimeToUtc(gameDate: string, hour: number): Date {
  const [y, m, d] = gameDate.split("-").map(Number);
  // Start from the same wall-clock time in UTC, then correct by New York's
  // offset on that date (EDT −4h or EST −5h).
  const guess = new Date(Date.UTC(y, m - 1, d, hour, 0, 0));
  const nyWall = new Date(guess.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const utcWall = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() + (utcWall.getTime() - nyWall.getTime()));
}

/**
 * Results land about an hour after the 4pm New York close, so the time shown to
 * a player is 5pm New York on the game date (the same instant the reminder file
 * uses), in THEIR time zone, rounded to the hour. Saying "4pm New York time"
 * with no day attached sent nobody back at the right time.
 */
export type ResultTime = {
  /** "today", "tomorrow", or the weekday name in the player's time zone. */
  day: string;
  /** "6 AM" */
  hour: string;
  /** "Tuesday about 6 AM your time" (day is "today" or "tomorrow" when true). */
  phrase: string;
  /** The result instant, rounded to the hour. */
  at: Date;
};

const dayKey = (d: Date, timeZone?: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export function resultTimeFor(gameDate: string, now: Date = new Date(), timeZone?: string): ResultTime {
  const raw = newYorkTimeToUtc(gameDate, REMINDER_HOUR_NY);
  // Round to the nearest hour in the player's zone (matters for :30 and :45 offsets).
  const minute = Number(
    new Intl.DateTimeFormat("en-US", { timeZone, minute: "numeric" }).formatToParts(raw).find((p) => p.type === "minute")
      ?.value ?? 0
  );
  const roundedMinutes = minute >= 30 ? 60 - minute : -minute;
  const at = new Date(raw.getTime() + roundedMinutes * 60_000);

  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hour12: true }).formatToParts(at);
  const h = parts.find((p) => p.type === "hour")?.value ?? "";
  const period = (parts.find((p) => p.type === "dayPeriod")?.value ?? "").toUpperCase().replace(/\./g, "");
  const hour = `${h} ${period}`.trim();

  const resultDay = dayKey(at, timeZone);
  const today = dayKey(now, timeZone);
  // Whole calendar days apart in the player's zone (immune to 23/25-hour DST days).
  const daysApart = Math.round((Date.parse(`${resultDay}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const day =
    daysApart === 0
      ? "today"
      : daysApart === 1
      ? "tomorrow"
      : new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(at);

  return { day, hour, phrase: `${day} about ${hour} your time`, at };
}

const icsStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function buildResultReminderIcs(gameDate: string, matchup: string, now = new Date()): string {
  const start = newYorkTimeToUtc(gameDate, REMINDER_HOUR_NY);
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Munymo//Result reminder//EN",
    "BEGIN:VEVENT",
    `UID:munymo-result-${gameDate}@munymo.com`,
    `DTSTAMP:${icsStamp(now)}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:Munymo: see if your pick was right`,
    `DESCRIPTION:${matchup.replace(/[,;\\]/g, (c) => `\\${c}`)}. Results are in: https://munymo.com/game`,
    "URL:https://munymo.com/game",
    "BEGIN:VALARM",
    "TRIGGER:PT0M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Your Munymo result is in",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export function downloadResultReminder(gameDate: string, matchup: string): void {
  const blob = new Blob([buildResultReminderIcs(gameDate, matchup)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "munymo-result-reminder.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * The day a game is played on, in the visitor's time zone, named from its
 * lockout instant (the same basis the game header uses). A Monday game seen on
 * Saturday is "Monday's Matchup", not "Today's". Pass timeZone only in tests.
 */
export function gameDayLabel(
  lockoutAt: Date | string | null | undefined,
  now: Date = new Date(),
  timeZone?: string
): { isToday: boolean; /** "today" or "Monday" */ word: string; /** "Today's" or "Monday's" */ possessive: string } {
  if (!lockoutAt) return { isToday: true, word: "today", possessive: "Today's" };
  const at = new Date(lockoutAt);
  if (Number.isNaN(at.getTime()) || dayKey(at, timeZone) === dayKey(now, timeZone)) {
    return { isToday: true, word: "today", possessive: "Today's" };
  }
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(at);
  return { isToday: false, word: weekday, possessive: `${weekday}'s` };
}

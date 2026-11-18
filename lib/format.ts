/**
 * Small display helpers for the owner-facing dashboard: phone numbers,
 * durations, initials and times in the business's own time zone.
 */

/** "+15125550117" -> "(512) 555-0117"; other countries stay in E.164. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "Unknown number";
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (us) return `(${us[1]}) ${us[2]}-${us[3]}`;
  return e164;
}

/** 154 -> "2:34"; null -> "—". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 154 -> "2 min 34 s"; 48 -> "48 s". */
export function formatDurationLong(seconds: number | null | undefined): string {
  if (seconds == null) return "";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes ? `${minutes} min ${rest} s` : `${rest} s`;
}

/** "Maria Lopez" -> "ML"; no name -> "#". */
export function initials(name: string | null | undefined): string {
  if (!name) return "#";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts.at(-1)?.[0] ?? "" : "")).toUpperCase() || "#";
}

/** "2:16 PM" in the business's time zone. */
export function formatTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(date);
}

/** "Wed, Nov 18" in the business's time zone. */
export function formatDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(date);
}

/** "Wed 8:00 AM" in the business's time zone. */
export function formatDayTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(date);
}

/** "Tuesday, November 17" in the business's time zone. */
export function formatLongDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" }).format(date);
}

/** "morning" | "afternoon" | "evening" for a greeting, in the business's time zone. */
export function partOfDay(date: Date, timeZone: string): "morning" | "afternoon" | "evening" {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(date));
  if (hour < 5) return "evening";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

/**
 * Small, dependency-free helpers for working with a business's local
 * wall-clock time in an IANA time zone (e.g. "America/New_York").
 *
 * Appointments are stored as UTC instants, but business hours are a
 * local concept ("9am to 5pm, Monday to Friday, in Chicago"). These
 * helpers convert between the two using the runtime's Intl time-zone
 * database, so daylight-saving transitions are handled for us.
 */

export const DEFAULT_TIMEZONE = "America/New_York";

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  /** ISO weekday: 1 = Monday ... 7 = Sunday */
  isoWeekday: number;
}

const WEEKDAYS: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export function getLocalParts(instant: Date, timeZone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    isoWeekday: WEEKDAYS[parts.weekday] ?? 1,
  };
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds. */
function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const local = getLocalParts(instant, timeZone);
  const asIfUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
  );
  const truncated = Math.floor(instant.getTime() / 60_000) * 60_000;
  return asIfUtc - truncated;
}

/**
 * The UTC instant for a local wall-clock time on a local calendar date.
 * `dateOnly` is "YYYY-MM-DD"; `minutesFromMidnight` is local minutes.
 */
export function zonedTimeToUtc(
  dateOnly: string,
  minutesFromMidnight: number,
  timeZone: string,
): Date {
  const [year, month, day] = dateOnly.split("-").map(Number);
  const wallClockAsUtc = Date.UTC(year, month - 1, day, 0, minutesFromMidnight);
  // Two passes: the first guess may land on the other side of a DST
  // transition, so re-derive the offset at the corrected instant.
  let guess = wallClockAsUtc - timeZoneOffsetMs(new Date(wallClockAsUtc), timeZone);
  guess = wallClockAsUtc - timeZoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** The local calendar date ("YYYY-MM-DD") of `instant` in `timeZone`. */
export function localDateOnly(instant: Date, timeZone: string): string {
  const { year, month, day } = getLocalParts(instant, timeZone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** ISO weekday (1 = Monday ... 7 = Sunday) of a "YYYY-MM-DD" calendar date. */
export function isoWeekdayOfDate(dateOnly: string): number {
  const [year, month, day] = dateOnly.split("-").map(Number);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/** Human-readable local time, e.g. "Tuesday, November 18, 9:00 AM EST". */
export function formatLocal(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(instant);
}

/** "HH:MM" for a minutes-from-midnight value. */
export function minutesToTimeString(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Minutes from midnight for an "HH:MM" string, or null when malformed. */
export function timeStringToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

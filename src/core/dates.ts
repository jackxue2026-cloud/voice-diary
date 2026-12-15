/**
 * Calendar-day logic. A diary "day" is a plain local calendar date string (YYYY-MM-DD)
 * taken from the wall clock where the person was when they recorded. We never derive
 * the day from a UTC timestamp later, so flying across time zones can't move or merge days.
 */

export type DayKey = string; // 'YYYY-MM-DD'

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Wall-clock parts of an instant in a given IANA zone (or the device zone if omitted). */
export function wallClock(instant: Date, timeZone?: string) {
  if (!timeZone) {
    return {
      year: instant.getFullYear(),
      month: instant.getMonth() + 1,
      day: instant.getDate(),
      hour: instant.getHours(),
      minute: instant.getMinutes(),
    };
  }
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  });
  const parts: Record<string, number> = {};
  for (const p of fmt.formatToParts(instant)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
  };
}

export function toDayKey(year: number, month: number, day: number): DayKey {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function parseDayKey(key: DayKey): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) throw new Error(`Invalid day key: ${key}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error(`Invalid day key: ${key}`);
  }
  return { year, month, day };
}

export function isValidDayKey(key: unknown): key is DayKey {
  if (typeof key !== 'string') return false;
  try {
    parseDayKey(key);
    return true;
  } catch {
    return false;
  }
}

export function dayKeyAt(instant: Date, timeZone?: string): DayKey {
  const w = wallClock(instant, timeZone);
  return toDayKey(w.year, w.month, w.day);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isLeapYear(year: number) {
  return daysInMonth(year, 2) === 29;
}

/** Add whole days to a day key using pure calendar arithmetic (no DST surprises). */
export function addDays(key: DayKey, delta: number): DayKey {
  const { year, month, day } = parseDayKey(key);
  const t = new Date(Date.UTC(year, month - 1, day + delta));
  return toDayKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Weekday 0 (Sunday) .. 6 (Saturday) for a day key. */
export function weekday(key: DayKey): number {
  const { year, month, day } = parseDayKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Late-night hours still feel like "yesterday" to most people. */
export const LATE_NIGHT_END_HOUR = 4;

export function isLateNight(instant: Date, timeZone?: string) {
  return wallClock(instant, timeZone).hour < LATE_NIGHT_END_HOUR;
}

/**
 * Which day a recording made at `instant` should belong to.
 * By default it's the wall-clock date. If the person explicitly chooses
 * "count as yesterday" during the late-night window, it's the previous day.
 */
export function recordingDay(instant: Date, timeZone: string | undefined, countAsYesterday: boolean): DayKey {
  const today = dayKeyAt(instant, timeZone);
  if (countAsYesterday && isLateNight(instant, timeZone)) return addDays(today, -1);
  return today;
}

/** Offset in minutes from UTC for a zone at an instant (e.g. +480 for Asia/Taipei). */
export function utcOffsetMinutes(instant: Date, timeZone?: string): number {
  if (!timeZone) return -instant.getTimezoneOffset();
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  const truncated = Math.floor(instant.getTime() / 60000) * 60000;
  return Math.round((asUtc - truncated) / 60000);
}

export function formatOffset(minutes: number): string {
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? ':' + pad(m) : ''}`;
}

/**
 * "On this day" in earlier years. Feb 29 maps to Feb 28 in non-leap years so
 * leap-day memories still surface once a year.
 */
export function sameDayInPastYears(today: DayKey, earliestYear: number): DayKey[] {
  const { year, month, day } = parseDayKey(today);
  const out: DayKey[] = [];
  for (let y = year - 1; y >= earliestYear; y--) {
    let d = day;
    if (month === 2 && day === 29 && !isLeapYear(y)) d = 28;
    out.push(toDayKey(y, month, d));
  }
  return out;
}

/** Keys that should be matched when looking for memories of `today` (handles Feb 28 → also Feb 29). */
export function onThisDayCandidates(today: DayKey, earliestYear: number): DayKey[] {
  const base = sameDayInPastYears(today, earliestYear);
  const { month, day } = parseDayKey(today);
  if (month === 2 && day === 28) {
    const { year } = parseDayKey(today);
    if (!isLeapYear(year)) {
      for (let y = year - 1; y >= earliestYear; y--) {
        if (isLeapYear(y)) base.push(toDayKey(y, 2, 29));
      }
    }
  }
  return base;
}

/**
 * Month grid for a calendar view: weeks as arrays of 7 cells, null for padding.
 * `firstWeekday` is 0 for Sunday-first locales, 1 for Monday-first.
 */
export function monthGrid(year: number, month: number, firstWeekday: 0 | 1 = 0): (DayKey | null)[][] {
  const first = toDayKey(year, month, 1);
  const lead = (weekday(first) - firstWeekday + 7) % 7;
  const cells: (DayKey | null)[] = Array(lead).fill(null);
  const n = daysInMonth(year, month);
  for (let d = 1; d <= n; d++) cells.push(toDayKey(year, month, d));
  while (cells.length % 7) cells.push(null);
  const weeks: (DayKey | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function compareDayKeys(a: DayKey, b: DayKey) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whole calendar years between two days (for "1 year ago", "3 years ago"). */
export function yearsBetween(earlier: DayKey, later: DayKey): number {
  const a = parseDayKey(earlier);
  const b = parseDayKey(later);
  let years = b.year - a.year;
  if (b.month < a.month || (b.month === a.month && b.day < a.day)) years--;
  return years;
}

export function monthKey(year: number, month: number) {
  return `${pad(year, 4)}-${pad(month)}`;
}

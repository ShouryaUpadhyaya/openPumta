/**
 * Timezone math for reminders, built on Intl so DST is handled by the ICU tz database.
 *
 * Dates are "YYYY-MM-DD" strings and times are "HH:MM" strings, both in the user's IANA
 * timezone. A *logical day* starts at the user's `startOfDay` (e.g. "05:00"), so 02:00 on the
 * 11th still belongs to the 10th — the same rule as next-app/lib/dateUtils.ts.
 */

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isValidHHMM = (value: unknown): value is string =>
  typeof value === 'string' && HHMM.test(value);

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
const formatterFor = (tz: string) => {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
};

/** Wall-clock parts of `at` in `tz` */
export function localParts(at: Date, tz: string) {
  const parts = formatterFor(tz).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)!.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');
const toDateStr = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

/** Calendar arithmetic on "YYYY-MM-DD", independent of any timezone */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return toDateStr(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Milliseconds `tz` is ahead of UTC at instant `at` */
function offsetMs(tz: string, at: Date): number {
  const p = localParts(at, tz);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * The instant at which the wall clock in `tz` reads `time` on `dateStr`. In a DST gap (a time
 * that never happens) this lands an hour off in either direction, which is fine for reminders.
 */
export function zonedTime(dateStr: string, time: string, tz: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const first = wall - offsetMs(tz, new Date(wall));
  // The offset at the guess can differ from the offset at the answer around a DST switch
  const second = wall - offsetMs(tz, new Date(first));
  return new Date(second);
}

/** Calendar date of `at` in `tz` */
export const localDate = (at: Date, tz: string): string => {
  const p = localParts(at, tz);
  return toDateStr(p.year, p.month, p.day);
};

/** Logical day containing `at`: before `startOfDay` it is still the previous date */
export function logicalDate(at: Date, tz: string, startOfDay: string): string {
  const p = localParts(at, tz);
  const date = toDateStr(p.year, p.month, p.day);
  return `${pad(p.hour)}:${pad(p.minute)}` < startOfDay ? addDays(date, -1) : date;
}

/** [from, to) bounds of a logical day */
export function dayWindow(dateStr: string, tz: string, startOfDay: string) {
  return {
    from: zonedTime(dateStr, startOfDay, tz),
    to: zonedTime(addDays(dateStr, 1), startOfDay, tz),
  };
}

/**
 * When a reminder set for `time` fires during logical day `dateStr`. Times earlier than
 * `startOfDay` are the small hours at the end of that day, so they fall on the next date.
 */
export function reminderInstant(
  dateStr: string,
  time: string,
  tz: string,
  startOfDay: string,
): Date {
  return zonedTime(time < startOfDay ? addDays(dateStr, 1) : dateStr, time, tz);
}

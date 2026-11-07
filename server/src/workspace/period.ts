import { addDays, logicalDate, zonedTime } from '../notifications/time.js';

/**
 * Which day, week or month of a workspace "now" falls in.
 *
 * Built on the user's logical day (`startOfDay`), like habits: with a 05:00 start, 02:00 on
 * Monday still belongs to Sunday, and so to last week. Weeks start on Monday.
 */

export type RefreshInterval = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface Clock {
  timezone: string;
  startOfDay: string;
}

/** First date ("YYYY-MM-DD") of the period containing the date `day` */
export function periodStartOf(refresh: RefreshInterval, day: string): string {
  if (refresh === 'DAILY') return day;
  if (refresh === 'MONTHLY') return `${day.slice(0, 7)}-01`;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

export const currentPeriodStart = (refresh: RefreshInterval, now: Date, clock: Clock): string =>
  periodStartOf(refresh, logicalDate(now, clock.timezone, clock.startOfDay));

/** The instant the period starting on `start` gives way to the next one */
export function periodEnd(refresh: RefreshInterval, start: string, clock: Clock): Date {
  const next =
    refresh === 'DAILY'
      ? addDays(start, 1)
      : refresh === 'WEEKLY'
        ? addDays(start, 7)
        : periodStartOf('MONTHLY', addDays(start, 31));
  return zonedTime(next, clock.startOfDay, clock.timezone);
}

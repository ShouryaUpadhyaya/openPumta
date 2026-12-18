import { prisma } from '../../prisma/prismaClient.js';
import { bumpVersion, statsVersionKey } from '../utils/cache.js';
import { withUserLock } from '../utils/userLock.js';
import { dayWindow, logicalDate } from './time.js';

/** The user fields that decide which logical day "now" is */
export interface DayOwner {
  id: number;
  timezone: string;
  startOfDay: string;
}

export const todayFor = (user: DayOwner, now = new Date()) =>
  logicalDate(now, user.timezone, user.startOfDay);

export interface HabitStatus {
  id: number;
  name: string;
  badDayPlan: string | null;
  reminderTime: string | null;
  done: boolean;
}

/** Active habits with whether each one is ticked off on logical day `date` */
export async function habitsForDay(user: DayOwner, date: string): Promise<HabitStatus[]> {
  const { from, to } = dayWindow(date, user.timezone, user.startOfDay);
  const habits = await prisma.habit.findMany({
    where: { userId: user.id, deleted: false },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      badDayPlan: true,
      reminderTime: true,
      log: { where: { deleted: false, startedAt: { gte: from, lt: to } }, select: { id: true } },
    },
  });
  return habits.map(({ log, ...h }) => ({ ...h, done: log.length > 0 }));
}

export type CompletionResult =
  | { status: 'done' | 'already-done' | 'undone' | 'not-done'; habit: { id: number; name: string } }
  | { status: 'not-found' };

/** Tick a habit off for logical day `date`; a no-op if it already is */
export async function completeHabit(
  user: DayOwner,
  habitId: number,
  date: string,
  { badDay = false, now = new Date() } = {},
): Promise<CompletionResult> {
  const habit = await prisma.habit.findFirst({
    where: { id: habitId, userId: user.id, deleted: false },
    select: { id: true, name: true },
  });
  if (!habit) return { status: 'not-found' };

  const { from, to } = dayWindow(date, user.timezone, user.startOfDay);
  // Log "now" when it falls inside that day, otherwise the middle of it (as the web toggle does)
  const at = now >= from && now < to ? now : new Date((from.getTime() + to.getTime()) / 2);
  // Locked, or a double tap on "Done" would log the habit twice
  const added = await withUserLock(user.id, async (tx) => {
    const existing = await tx.habitTimeLog.findFirst({
      where: { habitId, deleted: false, startedAt: { gte: from, lt: to } },
      select: { id: true },
    });
    if (existing) return false;
    await tx.habitTimeLog.create({
      data: { habitId, startedAt: at, endedAt: at, isBadDayPlan: badDay },
    });
    return true;
  });
  if (!added) return { status: 'already-done', habit };

  await bumpVersion(statsVersionKey(user.id));
  return { status: 'done', habit };
}

export async function uncompleteHabit(
  user: DayOwner,
  habitId: number,
  date: string,
): Promise<CompletionResult> {
  const habit = await prisma.habit.findFirst({
    where: { id: habitId, userId: user.id, deleted: false },
    select: { id: true, name: true },
  });
  if (!habit) return { status: 'not-found' };

  const { from, to } = dayWindow(date, user.timezone, user.startOfDay);
  const { count } = await prisma.habitTimeLog.updateMany({
    where: { habitId, deleted: false, startedAt: { gte: from, lt: to } },
    data: { deleted: true },
  });
  if (count === 0) return { status: 'not-done', habit };

  await bumpVersion(statsVersionKey(user.id));
  return { status: 'undone', habit };
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

/**
 * Habits matching what the user typed, best tier only: exact name, then name starts with the
 * query, then either contains the other, then a close typo. More than one result means the
 * query was ambiguous.
 */
export function matchHabits<T extends { name: string }>(habits: T[], query: string): T[] {
  const q = normalize(query);
  if (!q) return [];
  const named = habits.map((h) => ({ h, n: normalize(h.name) }));

  const tiers: ((n: string) => boolean)[] = [
    (n) => n === q,
    (n) => n.startsWith(q),
    (n) => n.split(' ').some((word) => word.startsWith(q)),
    (n) => n.includes(q) || q.includes(n),
  ];
  for (const test of tiers) {
    const hits = named.filter(({ n }) => test(n)).map(({ h }) => h);
    if (hits.length > 0) return hits;
  }

  // Allow roughly one typo per four characters
  const scored = named
    .map(({ h, n }) => ({ h, d: editDistance(q, n) }))
    .filter(({ d }) => d <= Math.max(1, Math.floor(q.length / 4)));
  if (scored.length === 0) return [];
  const best = Math.min(...scored.map((s) => s.d));
  return scored.filter((s) => s.d === best).map((s) => s.h);
}

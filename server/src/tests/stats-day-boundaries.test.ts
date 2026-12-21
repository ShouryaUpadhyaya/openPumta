import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { getDashboardStats, getFocusDays } from '../controllers/stats.controller.js';
import { addDays, dayWindow, zonedTime } from '../notifications/time.js';
import { call, createUser, removeUser } from './helpers.js';

const TZ = 'Asia/Kolkata';
const today = '2026-03-11';
const at = (time: string, date = today) => zonedTime(date, time, TZ);

let userId: number;
let subjectId: number;

const focus = (startedAt: Date, minutes: number) =>
  prisma.subjectLog.create({
    data: { subjectId, startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000) },
  });
const tick = (habitId: number, date: Date) =>
  prisma.habitTimeLog.create({ data: { habitId, startedAt: date, endedAt: date } });

// What the web app sends: the start of its current day
const stats = async (query: object = { from: dayWindow(today, TZ, '05:00').from.toISOString() }) =>
  (await call(getDashboardStats, userId, { query })).body.data;
const focusOn = (data: any, date: string) =>
  data.focusTimeArray.find((d: any) => d.date === date)?.focusTimeSecs;

beforeEach(async () => {
  vi.useFakeTimers({ now: at('10:00'), toFake: ['Date'] });
  userId = (await createUser({ timezone: TZ, startOfDay: '05:00' })).id;
  subjectId = (await prisma.subject.create({ data: { userId, name: 'Math' } })).id;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeUser(userId);
});

describe("dashboard stats follow the user's day", () => {
  it('puts sessions on the logical day they started in', async () => {
    await focus(at('05:10'), 10); // still the 10th in UTC
    await focus(at('09:00'), 20);
    await focus(at('01:00'), 30); // before 05:00, so it belongs to the 10th

    for (const data of [await stats(), await stats({})]) {
      expect(focusOn(data, today)).toBe(30 * 60);
      expect(focusOn(data, '2026-03-10')).toBe(30 * 60);
      expect(data.summary.todayFocusHrs).toBe(0.5);
    }
  });

  it('covers 21 days ending today even without any activity', async () => {
    const dates = (await stats()).focusTimeArray.map((d: any) => d.date);
    expect(dates).toHaveLength(21);
    expect(dates[0]).toBe(addDays(today, -20));
    expect(dates.at(-1)).toBe(today);
  });

  it('counts a habit ticked in the first minutes of the day for today', async () => {
    const habit = await prisma.habit.create({ data: { userId, name: 'Read' } });
    await tick(habit.id, at('05:10'));
    const data = await stats();
    expect(data.summary.todayHabitRate).toBe(100);
    expect(data.habitCompletionRateByDate.at(-1)).toMatchObject({ date: today, rate: 100 });
  });
});

describe('focus days', () => {
  it('returns every day with focus time, however long ago', async () => {
    await focus(at('09:00', '2025-06-01'), 20);
    await focus(at('10:00'), 10);
    await focus(at('01:00'), 30); // before 05:00, so it belongs to the 10th
    await prisma.subjectLog.create({ data: { subjectId, startedAt: at('09:55') } }); // running

    const { body } = await call(getFocusDays, userId);
    expect(body.data).toEqual([
      { date: '2025-06-01', focusTimeSecs: 20 * 60 },
      { date: '2026-03-10', focusTimeSecs: 30 * 60 },
      { date: today, focusTimeSecs: 10 * 60 },
    ]);
  });
});

describe('habit completion rate', () => {
  const rateOn = (data: any, date: string) =>
    data.habitCompletionRateByDate.find((d: any) => d.date === date).rate;
  const addHabit = (name: string, createdAt: Date) =>
    prisma.habit.create({ data: { userId, name, createdAt } });

  it("doesn't lower past days when a new habit is added", async () => {
    const read = await addHabit('Read', at('08:00', '2026-03-01'));
    await tick(read.id, at('08:00', '2026-03-05'));
    await addHabit('Run', at('09:00'));

    const data = await stats();
    expect(rateOn(data, '2026-03-05')).toBe(100);
    expect(rateOn(data, today)).toBe(0);
  });

  it('counts a habit from its first completion when that was back-filled', async () => {
    const read = await addHabit('Read', at('08:00', '2026-03-01'));
    const run = await addHabit('Run', at('09:00'));
    await tick(run.id, at('08:00', '2026-03-04'));
    await tick(read.id, at('08:00', '2026-03-05'));

    const data = await stats();
    expect(rateOn(data, '2026-03-04')).toBe(50);
    expect(rateOn(data, '2026-03-05')).toBe(50);
  });
});

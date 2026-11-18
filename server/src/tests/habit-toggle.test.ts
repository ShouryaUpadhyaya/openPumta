import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { getHabitDashboardData, toggleHabitCompletion } from '../controllers/habit.controller.js';
import { dayWindow } from '../notifications/time.js';
import { call, createUser, removeUser } from './helpers.js';

let userId: number;
let habitId: number;

const date = '2026-03-10';
const { from, to } = dayWindow(date, 'Asia/Kolkata', '05:00');
const day = { date, from: from.toISOString(), to: to.toISOString() };
const noon = new Date((from.getTime() + to.getTime()) / 2);

const toggle = async () =>
  (await call(toggleHabitCompletion, userId, { params: { habitId }, body: day })).body.data;
const activeLogs = () => prisma.habitTimeLog.count({ where: { habitId, deleted: false } });

beforeEach(async () => {
  userId = (await createUser({ timezone: 'Asia/Kolkata' })).id;
  habitId = (await prisma.habit.create({ data: { userId, name: 'Read' } })).id;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeUser(userId);
});

describe('toggling a habit', () => {
  it('unticks a day that holds more than one completion', async () => {
    await prisma.habitTimeLog.createMany({
      data: [1, 2].map(() => ({ habitId, startedAt: noon, endedAt: noon })),
    });
    expect(await toggle()).toEqual({ completed: false });
    expect(await activeLogs()).toBe(0);
  });

  it('handles simultaneous toggles one after the other', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, toggle));
    expect(results.filter((r) => r.completed)).toHaveLength(3);
    expect(await activeLogs()).toBe(1);
  });
});

describe('habits on a past day', () => {
  it('still shows a habit archived this morning while UTC is on the previous date', async () => {
    // 05:15 on the 11th in India, 23:45 on the 10th in UTC (where the server runs)
    const now = new Date('2026-03-10T23:45:00Z');
    vi.useFakeTimers({ now, toFake: ['Date'] });
    await prisma.habit.update({
      where: { id: habitId },
      data: { createdAt: new Date('2026-03-01T00:00:00Z'), deleted: true, deletedAt: now },
    });
    const { body } = await call(getHabitDashboardData, userId, { query: day });
    expect(body.data.habits).toMatchObject([{ id: habitId, isDeleted: true }]);
  });
});

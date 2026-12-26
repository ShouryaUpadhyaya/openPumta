import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import {
  createOrUpdateDailyRating,
  getDailyRatingByDate,
  getDailyRatingStats,
} from '../controllers/dailyRating.controller.js';
import { addDays } from '../notifications/time.js';
import { call, createUser, removeUser } from './helpers.js';

let userId: number;

const rate = (date: string, rating: number) =>
  prisma.dailyRating.create({
    data: { userId, rating, date: new Date(`${date}T00:00:00Z`) },
  });

const stats = async () => (await call(getDailyRatingStats, userId)).body.data;

beforeEach(async () => {
  userId = (await createUser({ timezone: 'Asia/Kolkata', startOfDay: '00:00' })).id;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeUser(userId);
});

describe('daily rating stats', () => {
  it("includes the user's today while UTC is still on the previous date", async () => {
    // 02:30 on the 11th in India
    vi.useFakeTimers({ now: new Date('2026-03-10T21:00:00Z'), toFake: ['Date'] });
    await rate('2026-03-10', 2);
    await rate('2026-03-11', 5);

    const data = await stats();
    expect(data.today).toBe(5);
    expect(data.yesterday).toBe(2);
    expect(data.difference).toBe(3);
    expect(data.history.map((h: any) => h.date.slice(0, 10))).toEqual(['2026-03-11', '2026-03-10']);
  });

  it('averages exactly 7 and 21 days and returns 90 days of history, today included', async () => {
    vi.useFakeTimers({ now: new Date('2026-03-10T12:00:00Z'), toFake: ['Date'] });
    const today = '2026-03-10';
    await rate(today, 5);
    await rate(addDays(today, -7), 1); // 8th day back: only in the 21-day window
    await rate(addDays(today, -21), 1); // 22nd day back
    await rate(addDays(today, -89), 1);
    await rate(addDays(today, -90), 1); // 91st day back

    const data = await stats();
    expect(data.weeklyAverage).toBe(5);
    expect(data.twentyOneDayAverage).toBe(3);
    expect(data.history).toHaveLength(4);
  });

  it('files a review sent without a date under the local date', async () => {
    vi.useFakeTimers({ now: new Date('2026-03-10T21:00:00Z'), toFake: ['Date'] });
    const { body } = await call(createOrUpdateDailyRating, userId, { body: { rating: 4 } });
    expect(body.data.date.toISOString().slice(0, 10)).toBe('2026-03-11');
  });
});

describe('before the start of the day', () => {
  it('still counts as the previous day', async () => {
    await prisma.user.update({ where: { id: userId }, data: { startOfDay: '05:00' } });
    await rate('2026-03-10', 2);
    // 02:30 on the 11th in India
    vi.useFakeTimers({ now: new Date('2026-03-10T21:00:00Z'), toFake: ['Date'] });
    expect((await stats()).today).toBe(2);
    const { body } = await call(createOrUpdateDailyRating, userId, { body: { rating: 4 } });
    expect(body.data.date.toISOString().slice(0, 10)).toBe('2026-03-10');

    vi.setSystemTime(new Date('2026-03-10T23:31:00Z')); // 05:01
    expect(await stats()).toMatchObject({ today: null, yesterday: 4 });
  });
});

describe('saving a daily rating', () => {
  const save = (body: object) => call(createOrUpdateDailyRating, userId, { body });

  it.each([3.5, '4', null, 0, 6])('rejects a rating of %j', async (rating) => {
    await expect(save({ rating, date: '2026-03-10' })).rejects.toMatchObject({ statusCode: 400 });
    expect(await prisma.dailyRating.count({ where: { userId } })).toBe(0);
  });

  it.each(['nope', '2026-02-31', '2026-13-01', 20260310])('rejects the date %j', async (date) => {
    await expect(save({ rating: 4, date })).rejects.toMatchObject({ statusCode: 400 });
    await expect(call(getDailyRatingByDate, userId, { query: { date } })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(await prisma.dailyRating.count({ where: { userId } })).toBe(0);
  });

  it('keeps fields that a later save leaves out', async () => {
    await save({ rating: 4, date: '2026-03-10', content: { journal: 'hi' } });
    const { body } = await save({ rating: 5, date: '2026-03-10' });
    expect(body.data).toMatchObject({ rating: 5, content: { journal: 'hi' } });
  });

  it('accepts simultaneous first saves for the same day', async () => {
    const saves = Array.from({ length: 5 }, () => save({ rating: 4, date: '2026-03-10' }));
    await expect(Promise.all(saves)).resolves.toHaveLength(5);
    expect(await prisma.dailyRating.count({ where: { userId } })).toBe(1);
  });
});

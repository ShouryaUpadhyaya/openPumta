import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { cleanupDemoData, seedDemoData } from '../controllers/demo.controller.js';
import { call, createUser, removeUser } from './helpers.js';

let userId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
});

afterEach(() => removeUser(userId));

describe('demo data', () => {
  it('seeds around existing data and can be removed without touching it', async () => {
    const subject = await prisma.subject.create({ data: { userId, name: 'Operating Systems' } });
    const habit = await prisma.habit.create({ data: { userId, name: 'Exercise for 30 minutes' } });
    const date = new Date(new Date().toISOString().slice(0, 10));
    const rating = await prisma.dailyRating.create({ data: { userId, rating: 2, date } });

    const { body } = await call(seedDemoData, userId);
    const ids = body.data;
    expect(ids.subjects).toHaveLength(4);
    expect(ids.habits).toHaveLength(5);
    expect(ids.subjects).not.toContain(subject.id);
    expect(ids.habits).not.toContain(habit.id);
    expect(ids.ratings).not.toContain(rating.id);

    await call(cleanupDemoData, userId, { body: { ids, keepTemplate: false } });
    expect(await prisma.subject.findMany({ where: { userId } })).toEqual([subject]);
    expect(await prisma.habit.findMany({ where: { userId } })).toEqual([habit]);
    expect(await prisma.dailyRating.findMany({ where: { userId } })).toEqual([rating]);
    expect(await prisma.space.count({ where: { userId } })).toBe(0);
  });

  it('can be seeded twice', async () => {
    await call(seedDemoData, userId);
    await expect(call(seedDemoData, userId)).resolves.toMatchObject({ status: 200 });
  });
});

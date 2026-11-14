import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import {
  deleteSubject,
  endSubjectLog,
  startSubjectLog,
  updateSubjectLog,
} from '../controllers/subject.controller.js';
import { dayWindow, logicalDate, addDays } from '../notifications/time.js';
import { call, createUser, removeUser } from './helpers.js';

const HOUR = 3_600_000;
let userId: number;
let subjectId: number;

const params = () => ({ subjectId: String(subjectId) });
const start = () => call(startSubjectLog, userId, { params: params() });
const end = (body: object = {}) => call(endSubjectLog, userId, { params: params(), body });
const openLogs = () =>
  prisma.subjectLog.count({ where: { subject: { userId }, endedAt: null, deleted: false } });

beforeEach(async () => {
  userId = (await createUser({ timezone: 'Asia/Kolkata' })).id;
  subjectId = (await prisma.subject.create({ data: { userId, name: 'Math', goalWorkSecs: 3600 } }))
    .id;
});

afterEach(() => removeUser(userId));

describe('simultaneous timer requests', () => {
  it('leaves one running timer when start is sent several times at once', async () => {
    await Promise.all(Array.from({ length: 6 }, start));
    expect(await openLogs()).toBe(1);
  });

  it('ticks a linked habit off once when stop is sent several times at once', async () => {
    await prisma.habit.create({
      data: { userId, name: 'Study', subjects: { connect: { id: subjectId } } },
    });
    await prisma.subjectLog.create({
      data: { subjectId, startedAt: new Date(Date.now() - 2 * HOUR) },
    });
    const { from, to } = dayWindow(
      logicalDate(new Date(Date.now() - 2 * HOUR), 'Asia/Kolkata', '05:00'),
      'Asia/Kolkata',
      '05:00',
    );
    await Promise.allSettled(Array.from({ length: 6 }, () => end({ from, to })));
    expect(await openLogs()).toBe(0);
    expect(await prisma.habitTimeLog.count({ where: { habit: { userId } } })).toBe(1);
  });
});

describe('deleting a subject whose timer is running', () => {
  it('ends the session at that moment', async () => {
    const other = await prisma.subject.create({ data: { userId, name: 'Physics' } });
    const { body } = await start();
    const { body: deleted } = await call(deleteSubject, userId, { params: { id: subjectId } });
    expect(deleted.success).toBe(true);

    const deletedAt = (await prisma.subject.findUniqueOrThrow({ where: { id: subjectId } }))
      .deletedAt!;
    // Starting another subject used to close it now, crediting the time since the delete
    await new Promise((r) => setTimeout(r, 20));
    await call(startSubjectLog, userId, { params: { subjectId: other.id } });
    const log = await prisma.subjectLog.findUniqueOrThrow({ where: { id: body.data.id } });
    expect(log.endedAt).toEqual(deletedAt);
  });
});

describe('session times', () => {
  const editLog = (logId: number, body: object) =>
    call(updateSubjectLog, userId, { params: { ...params(), logId }, body });

  it('never ends a session before it started or in the future', async () => {
    const { body: started } = await start();
    const early = await end({ endedAt: new Date(Date.now() - HOUR).toISOString() });
    expect(early.body.data.endedAt).toEqual(started.data.startedAt);

    await start();
    const late = await end({ endedAt: new Date(Date.now() + HOUR).toISOString() });
    expect(late.body.data.endedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('rejects an edit that would corrupt a finished session', async () => {
    const log = await prisma.subjectLog.create({
      data: {
        subjectId,
        startedAt: new Date('2026-03-10T10:00:00Z'),
        endedAt: new Date('2026-03-10T11:00:00Z'),
      },
    });
    const bad = [
      { endedAt: '2026-03-10T09:00:00Z' },
      { startedAt: '2026-03-10T12:00:00Z' },
      { startedAt: 'nope' },
      { startedAt: null },
      { endedAt: null }, // would turn it back into a running timer
    ];
    for (const body of bad) {
      await expect(editLog(log.id, body)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(await prisma.subjectLog.findUnique({ where: { id: log.id } })).toEqual(log);
  });

  it('lets the start of a running session be corrected', async () => {
    const { body } = await start();
    const startedAt = new Date(Date.now() - HOUR);
    const { status } = await editLog(body.data.id, { startedAt, endedAt: null });
    expect(status).toBe(200);
    expect(await openLogs()).toBe(1);
  });
});

describe('auto-completing linked habits', () => {
  const TZ = 'Asia/Kolkata';
  const today = () => logicalDate(new Date(), TZ, '05:00');
  const windowOf = (date: string) => dayWindow(date, TZ, '05:00');
  let habitId: number;

  beforeEach(async () => {
    const habit = await prisma.habit.create({
      data: { userId, name: 'Study', subjects: { connect: { id: subjectId } } },
    });
    habitId = habit.id;
  });

  const openSession = (startedAt: Date) =>
    prisma.subjectLog.create({ data: { subjectId, startedAt } });
  const ticks = (date: string) => {
    const { from, to } = windowOf(date);
    return prisma.habitTimeLog.count({ where: { habitId, startedAt: { gte: from, lt: to } } });
  };

  it("credits yesterday's session to yesterday when it is closed today", async () => {
    // Pomodoro finished with the tab closed; the app reports it on the next visit
    const yesterday = addDays(today(), -1);
    const startedAt = new Date(windowOf(yesterday).from.getTime() + 6 * HOUR);
    await openSession(startedAt);
    await end({ endedAt: new Date(startedAt.getTime() + HOUR), ...windowOf(today()) });

    expect(await ticks(yesterday)).toBe(1);
    expect(await ticks(today())).toBe(0);
  });

  it("uses the user's own day when the client sends no window", async () => {
    // Two half-goal sessions on the same Indian day, on either side of midnight UTC
    const day = addDays(today(), -2);
    const { from } = windowOf(day); // 05:00 IST = 23:30 UTC the day before
    await prisma.subjectLog.create({
      data: {
        subjectId,
        startedAt: from,
        endedAt: new Date(from.getTime() + HOUR / 2),
      },
    });
    const startedAt = new Date(from.getTime() + 20 * HOUR); // 01:00 IST
    await openSession(startedAt);
    await end({ endedAt: new Date(startedAt.getTime() + HOUR / 2) });

    expect(await ticks(day)).toBe(1);
  });
});

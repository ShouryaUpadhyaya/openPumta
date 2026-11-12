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

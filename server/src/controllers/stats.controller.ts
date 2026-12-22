import { Request, Response } from 'express';
import { prisma } from '../../prisma/prismaClient.js';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { cached, getVersion, statsVersionKey } from '../utils/cache.js';
import { getDaySettings } from '../utils/userDay.js';
import { addDays, dayWindow, logicalDate } from '../notifications/time.js';

const getDailyTimeline = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { date, from, to } = req.query; // Expecting YYYY-MM-DD

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const userIdNum = Number(userId);

  const targetDate = date ? new Date(date as string) : new Date();
  let startBoundary = new Date(targetDate);
  startBoundary.setHours(0, 0, 0, 0);
  let endBoundary = new Date(targetDate);
  endBoundary.setHours(23, 59, 59, 999);

  if (from && to) {
    startBoundary = new Date(from as string);
    endBoundary = new Date(to as string);
  }

  // Fetch Subject Logs — include deleted subjects so their history shows in timeline
  const subjectLogs = await prisma.subjectLog.findMany({
    where: {
      subject: { userId: userIdNum },
      startedAt: { gte: startBoundary, lte: endBoundary },
      deleted: false,
    },
    include: { subject: true },
  });

  // Fetch Habit Logs — include deleted habits so their history shows in timeline
  const habitLogs = await prisma.habitTimeLog.findMany({
    where: {
      habit: { userId: userIdNum },
      startedAt: { gte: startBoundary, lte: endBoundary },
      deleted: false,
    },
    include: { habit: true },
  });

  // Fetch ToDo Logs
  const toDoLogs = await prisma.toDoLog.findMany({
    where: {
      toDo: { userId: userIdNum, deleted: false },
      startedAt: { gte: startBoundary, lte: endBoundary },
      deleted: false,
    },
    include: { toDo: true },
  });

  // Consolidate into a single timeline
  const timeline = [
    ...subjectLogs.map((log: any) => ({
      id: `subject-${log.id}`,
      type: 'subject',
      name: log.subject.name,
      startedAt: log.startedAt,
      endedAt: log.endedAt,
      duration: log.endedAt
        ? Math.floor((new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime()) / 1000)
        : 0,
    })),
    ...habitLogs.map((log: any) => ({
      id: `habit-${log.id}`,
      type: 'habit',
      name: log.habit.name,
      startedAt: log.startedAt,
      endedAt: log.endedAt,
      duration: log.endedAt
        ? Math.floor((new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime()) / 1000)
        : 0,
    })),
    ...toDoLogs.map((log: any) => ({
      id: `todo-${log.id}`,
      type: 'todo',
      name: log.toDo?.title || 'Unknown Task',
      startedAt: log.startedAt,
      endedAt: log.endedAt,
      duration: log.endedAt
        ? Math.floor((new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime()) / 1000)
        : 0,
    })),
  ].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  return res
    .status(200)
    .json(new ApiResponse(200, timeline, 'Daily timeline fetched successfully'));
});

/**
 * Stats for the 21 logical days ending on `today`. Days are the user's (timezone and start of
 * day), not the server's: production runs in UTC, 5.5 hours behind India.
 */
const computeDashboardStats = async (
  userIdNum: number,
  today: string,
  timezone: string,
  startOfDay: string,
) => {
  const dayOf = (at: Date) => logicalDate(at, timezone, startOfDay);
  const days = Array.from({ length: 21 }, (_, i) => addDays(today, -i));
  const windowStart = dayWindow(days[20], timezone, startOfDay).from;

  // 1. Focus Time (Subject Logs)
  const recentSubjectLogs = await prisma.subjectLog.findMany({
    where: {
      subject: { userId: userIdNum },
      startedAt: { gte: windowStart },
      deleted: false,
      endedAt: { not: null },
    },
  });

  const focusTimeByDate: Record<string, number> = {};
  for (const date of days) focusTimeByDate[date] = 0;

  recentSubjectLogs.forEach((log: any) => {
    if (!log.endedAt) return;
    const dateStr = dayOf(log.startedAt);
    if (focusTimeByDate[dateStr] === undefined) {
      focusTimeByDate[dateStr] = 0;
    }
    focusTimeByDate[dateStr] += Math.floor(
      (log.endedAt.getTime() - log.startedAt.getTime()) / 1000,
    );
  });

  const focusTimeArray = Object.entries(focusTimeByDate)
    .map(([date, focusTimeSecs]) => ({
      date,
      focusTimeSecs,
      focusTimeHrs: Number((focusTimeSecs / 3600).toFixed(1)),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const todayFocus = focusTimeByDate[today] || 0;
  const weeklyFocusAverage =
    focusTimeArray.slice(-7).reduce((acc, curr) => acc + curr.focusTimeSecs, 0) / 7;

  // 2. Habit Stats
  // Include deleted habits so their historical completion logs still count
  const userHabits = await prisma.habit.findMany({
    where: { userId: userIdNum },
  });

  const habitIds = userHabits.map((h) => h.id);

  const recentHabitLogs = await prisma.habitTimeLog.findMany({
    where: {
      habitId: { in: habitIds },
      startedAt: { gte: windowStart },
      deleted: false,
    },
  });

  const habitsCompletedByDate: Record<string, Set<number>> = {};
  for (const date of days) habitsCompletedByDate[date] = new Set();

  // When each habit began: its creation, or an earlier completion filled in for a past day
  const trackedSince = new Map(userHabits.map((h) => [h.id, h.createdAt]));

  recentHabitLogs.forEach((log) => {
    if (log.startedAt < trackedSince.get(log.habitId)!) {
      trackedSince.set(log.habitId, log.startedAt);
    }
    const dateStr = dayOf(log.startedAt);
    if (habitsCompletedByDate[dateStr] === undefined) {
      habitsCompletedByDate[dateStr] = new Set();
    }
    habitsCompletedByDate[dateStr].add(log.habitId);
  });

  // A day's rate is out of the habits that were being tracked that day: archived habits only
  // count for days before they were archived, new ones don't count for days before they existed,
  // and any habit completed that day always counts.
  const completionRate = (date: string, completed: Set<number>) => {
    const { from: dayStart, to: dayEnd } = dayWindow(date, timezone, startOfDay);
    const tracked = new Set(completed);
    for (const h of userHabits) {
      const archivedBefore = h.deleted && !(h.deletedAt && h.deletedAt >= dayStart);
      if (!archivedBefore && trackedSince.get(h.id)! < dayEnd) tracked.add(h.id);
    }
    return tracked.size > 0 ? Number(((completed.size / tracked.size) * 100).toFixed(0)) : 0;
  };

  let perfectDaysLast21 = 0;
  const habitCompletionRateByDate = Object.entries(habitsCompletedByDate)
    .map(([date, habitSet]) => {
      const completedCount = habitSet.size;
      const isPerfect = completedCount >= 4;
      if (isPerfect) perfectDaysLast21++;

      return {
        date,
        completedCount,
        isPerfect,
        rate: completionRate(date, habitSet),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const todayHabitRate = completionRate(today, habitsCompletedByDate[today]);

  return {
    focusTimeArray,
    habitCompletionRateByDate,
    summary: {
      todayFocusHrs: Number((todayFocus / 3600).toFixed(1)),
      weeklyFocusHrsAvg: Number((weeklyFocusAverage / 3600).toFixed(1)),
      perfectDaysLast21,
      todayHabitRate,
    },
  };
};

const getDashboardStats = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const userIdNum = Number(userId);
  const at = typeof req.query.from === 'string' ? new Date(req.query.from) : new Date();
  if (Number.isNaN(at.getTime())) throw new ApiError(400, 'from must be a valid date');

  const { timezone, startOfDay } = await getDaySettings(userIdNum);
  const today = logicalDate(at, timezone, startOfDay);

  // The version in the key is bumped by invalidateStatsOnWrite on any mutation. The rest is
  // what the numbers depend on besides the data: the day, and the settings that define it.
  const version = await getVersion(statsVersionKey(userIdNum));
  const key = `stats:dashboard:${userIdNum}:v${version}:${today}:${timezone}:${startOfDay}`;
  const stats = await cached(key, 600, () =>
    computeDashboardStats(userIdNum, today, timezone, startOfDay),
  );

  return res.status(200).json(new ApiResponse(200, stats, 'Dashboard stats fetched successfully'));
});

/** Focus time of every day with a finished session, oldest first: for the calendar and streak */
const getFocusDays = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, 'Unauthorized');
  const userIdNum = Number(userId);

  const { timezone, startOfDay } = await getDaySettings(userIdNum);
  const version = await getVersion(statsVersionKey(userIdNum));
  const key = `stats:focus-days:${userIdNum}:v${version}:${timezone}:${startOfDay}`;
  const days = await cached(key, 600, async () => {
    const logs = await prisma.subjectLog.findMany({
      where: { subject: { userId: userIdNum }, deleted: false, endedAt: { not: null } },
      select: { startedAt: true, endedAt: true },
    });
    const secs = new Map<string, number>();
    for (const { startedAt, endedAt } of logs) {
      const date = logicalDate(startedAt, timezone, startOfDay);
      const length = Math.floor((endedAt!.getTime() - startedAt.getTime()) / 1000);
      secs.set(date, (secs.get(date) ?? 0) + length);
    }
    return [...secs]
      .map(([date, focusTimeSecs]) => ({ date, focusTimeSecs }))
      .sort((a, b) => a.date.localeCompare(b.date));
  });

  return res.status(200).json(new ApiResponse(200, days, 'Focus days fetched successfully'));
});

export { getDailyTimeline, getDashboardStats, getFocusDays };

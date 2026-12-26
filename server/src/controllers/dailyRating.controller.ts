import { prisma } from '../../prisma/prismaClient.js';
import { Request, Response } from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import { todayFor as logicalToday } from '../notifications/habits.js';
import { getDaySettings, toDbDate } from '../utils/userDay.js';
import { addDays } from '../notifications/time.js';

// Like habits and stats, reviews go by the user's day: before their start of day it is still
// yesterday
const todayFor = async (userId: number): Promise<string> =>
  logicalToday(await getDaySettings(userId));

// "YYYY-MM-DD" parses as UTC midnight; truncate in UTC too so the @db.Date column gets that
// calendar day whatever timezone the server runs in.
const parseReviewDate = (value: unknown): Date => {
  const text = String(value);
  const date = new Date(text);
  date.setUTCHours(0, 0, 0, 0);
  // Comparing with the input catches "2026-02-31", which parses as 3 March instead of failing
  const rolledOver = () => text.length === 10 && !date.toISOString().startsWith(text);
  if (typeof value !== 'string' || Number.isNaN(date.getTime()) || rolledOver()) {
    throw new ApiError(400, 'date must be a valid YYYY-MM-DD date');
  }
  return date;
};

const createOrUpdateDailyRating = asyncHandler(async (req: Request, res: Response) => {
  const { rating, description, content, date } = req.body || {};
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  // rating is optional so condion invalid on saving just rating if they just want to save journal content without rating yet
  if (rating !== undefined && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
    throw new ApiError(400, 'Rating must be a whole number between 1 and 5');
  }

  const targetDate = date ? parseReviewDate(date) : toDbDate(await todayFor(userId));

  // One atomic upsert: two saves racing to create the same day must not fail with a conflict.
  // Fields left out of the request (undefined) keep their saved value.
  const dailyRating = await prisma.dailyRating.upsert({
    where: { userId_date: { userId, date: targetDate } },
    create: { userId, date: targetDate, rating: rating ?? 0, description, content },
    update: { rating, description, content },
  });

  res.status(200).json(new ApiResponse(200, dailyRating, 'Daily review saved successfully'));
});

const getDailyRatingByDate = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const dateStr = req.query.date as string;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const targetDate = dateStr ? parseReviewDate(dateStr) : toDbDate(await todayFor(userId));

  const dailyRating = await prisma.dailyRating.findUnique({
    where: {
      userId_date: {
        userId,
        date: targetDate,
      },
    },
  });

  // Also return the user's review template so the frontend can initialize a blank day
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { reviewTemplate: true },
  });

  res.status(200).json(
    new ApiResponse(
      200,
      {
        rating: dailyRating,
        template: user?.reviewTemplate || null,
      },
      'Daily rating fetched successfully',
    ),
  );
});

const updateReviewTemplate = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { template } = req.body;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: { reviewTemplate: template },
  });
  await invalidate(userCacheKey(userId));

  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { template: updatedUser.reviewTemplate },
        'Review template updated successfully',
      ),
    );
});

const getDailyRatingStats = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const userIdNum = Number(userId);

  // Get today's rating
  const todayStr = await todayFor(userIdNum);
  const today = toDbDate(todayStr);

  const todayRating = await prisma.dailyRating.findUnique({
    where: {
      userId_date: {
        userId: userIdNum,
        date: today,
      },
    },
  });

  // Get yesterday's rating
  const yesterday = toDbDate(addDays(todayStr, -1));

  const yesterdayRating = await prisma.dailyRating.findUnique({
    where: {
      userId_date: {
        userId: userIdNum,
        date: yesterday,
      },
    },
  });

  // Get last 90 days for extended history. Today is one of the days in every window.
  const ninetyDayStart = toDbDate(addDays(todayStr, -89));

  const allRatings = await prisma.dailyRating.findMany({
    where: {
      userId: userIdNum,
      date: {
        gte: ninetyDayStart,
        lte: today,
      },
    },
    orderBy: { date: 'desc' },
  });

  // Filter out 0 ratings (unrated journal-only days) for the averages
  const ratedRatings = allRatings.filter((r: any) => r.rating > 0);

  // Get last 7 days for weekly average
  const sevenDayStart = toDbDate(addDays(todayStr, -6));

  const last7DaysRatings = ratedRatings.filter((r: any) => r.date >= sevenDayStart);

  const weeklyAverage =
    last7DaysRatings.length > 0
      ? last7DaysRatings.reduce((acc: number, curr: any) => acc + curr.rating, 0) /
        last7DaysRatings.length
      : 0;

  // Get last 21 days for 21-day average
  const twentyOneDayStart = toDbDate(addDays(todayStr, -20));

  const last21DaysRatings = ratedRatings.filter((r: any) => r.date >= twentyOneDayStart);

  const twentyOneDayAverage =
    last21DaysRatings.length > 0
      ? last21DaysRatings.reduce((acc: number, curr: any) => acc + curr.rating, 0) /
        last21DaysRatings.length
      : 0;

  const differenceFromYesterday =
    todayRating && yesterdayRating && todayRating.rating > 0 && yesterdayRating.rating > 0
      ? todayRating.rating - yesterdayRating.rating
      : null;

  const history = allRatings.map((r: any) => ({
    date: r.date.toISOString(),
    rating: r.rating,
    description: r.description || '',
    content: r.content || [],
  }));

  res.status(200).json(
    new ApiResponse(
      200,
      {
        today: todayRating?.rating || null,
        description: todayRating?.description || '',
        yesterday: yesterdayRating?.rating || null,
        difference: differenceFromYesterday,
        weeklyAverage: Number(weeklyAverage.toFixed(1)),
        twentyOneDayAverage: Number(twentyOneDayAverage.toFixed(1)),
        history,
      },
      'Daily rating stats fetched successfully',
    ),
  );
});

export {
  createOrUpdateDailyRating,
  getDailyRatingStats,
  getDailyRatingByDate,
  updateReviewTemplate,
};

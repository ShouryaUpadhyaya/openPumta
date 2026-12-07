import { randomBytes } from 'node:crypto';
import { Request, Response } from 'express';
import { prisma } from '../../prisma/prismaClient.js';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import { verifyHabitAction } from '../notifications/actionToken.js';
import {
  activeChannels,
  notifyUser,
  recipientSelect,
  type Channel,
} from '../notifications/channels.js';
import { ntfyServer } from '../notifications/config.js';
import { completeHabit } from '../notifications/habits.js';
import { getBotUsername, telegramConfigured } from '../notifications/telegramApi.js';
import { createTelegramLinkCode } from '../notifications/telegramBot.js';
import { upcomingReminders } from '../notifications/reminders.js';
import { isValidHHMM } from '../notifications/time.js';

const requireUserId = (req: Request): number => {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, 'Unauthorized');
  return userId;
};

async function loadSettings(userId: number) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      ...recipientSelect,
      timezone: true,
      reviewReminderTime: true,
      habits: {
        where: { deleted: false },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, reminderTime: true },
      },
    },
  });
  const server = ntfyServer();
  const host = server.replace(/^https?:\/\//, '');
  return {
    timezone: user.timezone,
    reviewReminderTime: user.reviewReminderTime,
    habits: user.habits,
    activeChannels: activeChannels(user),
    telegram: {
      available: telegramConfigured(),
      linked: Boolean(user.telegramChatId),
      botUsername: await getBotUsername(),
    },
    ntfy: {
      server,
      topic: user.ntfyTopic,
      // ntfy:// links open the Android app and subscribe to the topic
      subscribeUrl: user.ntfyTopic
        ? `ntfy://${host}/${user.ntfyTopic}?display=OpenPumta${server.startsWith('http://') ? '&secure=false' : ''}`
        : null,
      webUrl: user.ntfyTopic ? `${server}/${user.ntfyTopic}` : null,
    },
    push: {
      registered: Boolean(user.expoPushToken),
      enabled: user.pushRemindersEnabled,
    },
  };
}

const getSettings = asyncHandler(async (req: Request, res: Response) => {
  const settings = await loadSettings(requireUserId(req));
  res.status(200).json(new ApiResponse(200, settings, 'Notification settings fetched'));
});

const updateSettings = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const { reviewReminderTime, pushRemindersEnabled } = req.body ?? {};

  if (
    reviewReminderTime !== undefined &&
    reviewReminderTime !== null &&
    !isValidHHMM(reviewReminderTime)
  ) {
    throw new ApiError(400, 'reviewReminderTime must be HH:MM or null');
  }
  if (pushRemindersEnabled !== undefined && typeof pushRemindersEnabled !== 'boolean') {
    throw new ApiError(400, 'pushRemindersEnabled must be a boolean');
  }

  await prisma.user.update({
    where: { id: userId },
    data: { reviewReminderTime, pushRemindersEnabled },
  });
  await invalidate(userCacheKey(userId));
  res
    .status(200)
    .json(new ApiResponse(200, await loadSettings(userId), 'Notification settings saved'));
});

const linkTelegram = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const username = telegramConfigured() ? await getBotUsername() : null;
  if (!username) throw new ApiError(503, 'The Telegram bot is not set up on this server');

  const { code, expiresAt } = await createTelegramLinkCode(userId);
  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { url: `https://t.me/${username}?start=${code}`, expiresAt },
        'Link created',
      ),
    );
});

const unlinkTelegram = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  await prisma.user.update({ where: { id: userId }, data: { telegramChatId: null } });
  await invalidate(userCacheKey(userId));
  res.status(200).json(new ApiResponse(200, await loadSettings(userId), 'Telegram disconnected'));
});

/** Create (or replace) the user's ntfy topic. The topic name is the only secret, so make it long. */
const enableNtfy = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const topic = `openpumta-${randomBytes(15).toString('base64url')}`;
  await prisma.user.update({ where: { id: userId }, data: { ntfyTopic: topic } });
  await invalidate(userCacheKey(userId));
  res.status(200).json(new ApiResponse(200, await loadSettings(userId), 'ntfy topic created'));
});

const disableNtfy = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  await prisma.user.update({ where: { id: userId }, data: { ntfyTopic: null } });
  await invalidate(userCacheKey(userId));
  res.status(200).json(new ApiResponse(200, await loadSettings(userId), 'ntfy disabled'));
});

const MAX_UPCOMING_DAYS = 14;

/** Reminders for the Android app to schedule on the phone; see docs/MOBILE_APP.md */
const getUpcoming = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const days = req.query.days === undefined ? 7 : Number(req.query.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_UPCOMING_DAYS) {
    throw new ApiError(400, `days must be a whole number from 1 to ${MAX_UPCOMING_DAYS}`);
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { expoPushToken: true },
  });
  const reminders = await upcomingReminders(userId, days);
  // Holds this user's signed "Done" links
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(
    new ApiResponse(
      200,
      // With a push token the server sends reminders itself, and the app must not add its own
      { userId, pushRegistered: Boolean(user.expoPushToken), reminders },
      'Upcoming reminders fetched',
    ),
  );
});

/** Stop server push, because the app on the phone now schedules reminders itself */
const unregisterPush = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  await prisma.user.update({ where: { id: userId }, data: { expoPushToken: null } });
  await invalidate(userCacheKey(userId));
  res.status(200).json(new ApiResponse(200, null, 'Push notifications turned off'));
});

const CHANNELS: Channel[] = ['telegram', 'ntfy', 'push'];

const sendTest = asyncHandler(async (req: Request, res: Response) => {
  const userId = requireUserId(req);
  const { channel } = req.body ?? {};
  if (channel !== undefined && !CHANNELS.includes(channel)) {
    throw new ApiError(400, `channel must be one of ${CHANNELS.join(', ')}`);
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: recipientSelect,
  });
  const report = await notifyUser(
    user,
    {
      title: 'Test notification',
      body: 'Reminders from OpenPumta will show up like this.',
      path: '/habits',
    },
    channel,
  );
  if (Object.keys(report).length === 0) {
    throw new ApiError(
      400,
      channel ? `${channel} is not set up` : 'No notification channel is set up yet',
    );
  }
  res.status(200).json(new ApiResponse(200, report, 'Test sent'));
});

/**
 * Target of the "Done" buttons on ntfy and Android notifications. No cookie: the signed token
 * in the URL says which user, habit and day. POST only, so link previews can't trigger it.
 */
const performAction = asyncHandler(async (req: Request, res: Response) => {
  let action;
  try {
    action = verifyHabitAction(String(req.params.token));
  } catch {
    throw new ApiError(400, 'This button has expired. Open the app to tick the habit off.');
  }

  const user = await prisma.user.findUnique({
    where: { id: action.userId },
    select: { id: true, timezone: true, startOfDay: true, deleted: true },
  });
  if (!user || user.deleted) throw new ApiError(404, 'Account not found');

  const result = await completeHabit(user, action.habitId, action.date, { badDay: action.badDay });
  if (result.status === 'not-found') throw new ApiError(404, 'Habit not found');

  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { status: result.status, habit: result.habit.name },
        `${result.habit.name} done`,
      ),
    );
});

export {
  getSettings,
  updateSettings,
  linkTelegram,
  unlinkTelegram,
  enableNtfy,
  disableNtfy,
  getUpcoming,
  unregisterPush,
  sendTest,
  performAction,
};

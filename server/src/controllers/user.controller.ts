import { prisma } from '../../prisma/prismaClient.js';
import { Request, Response } from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import { isValidTimeZone } from '../notifications/time.js';

// Users may only modify their own account; the :id param must match the token's user
const resolveSelfId = (req: Request): number => {
  const userId = req.user ? (req.user as { id: number }).id : null;
  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }
  const { id } = req.params;
  if (id !== undefined && Number(id) !== userId) {
    throw new ApiError(403, 'Forbidden');
  }
  return userId;
};

const updateUser = asyncHandler(async (req: Request, res: Response) => {
  const userId = resolveSelfId(req);
  // Email is tied to the Google account used for login, so it is not editable here
  const { name, avatarUrl, startOfDay, activeAvatar, timezone } = req.body;

  if (startOfDay !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(startOfDay)) {
    throw new ApiError(400, 'startOfDay must be in HH:MM format');
  }
  if (timezone !== undefined && !isValidTimeZone(timezone)) {
    throw new ApiError(400, 'timezone must be an IANA timezone such as "Asia/Kolkata"');
  }

  const updatedUser = await prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      name,
      avatarUrl,
      startOfDay,
      activeAvatar,
      timezone,
    },
  });

  await invalidate(userCacheKey(userId));
  return res.status(200).json(new ApiResponse(200, updatedUser, 'User updated successfully'));
});

const deleteUser = asyncHandler(async (req: Request, res: Response) => {
  const userId = resolveSelfId(req);

  const deletedUser = await prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      deleted: true,
    },
  });

  await invalidate(userCacheKey(userId));
  return res.status(200).json(new ApiResponse(200, deletedUser, 'User deleted successfully'));
});

const getLifetimeFocusTime = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user ? (req.user as { id: number }).id : null;
  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const logs = await prisma.subjectLog.findMany({
    where: { subject: { userId }, deleted: false, endedAt: { not: null } },
  });

  let totalMs = 0;
  logs.forEach((log) => {
    if (log.startedAt && log.endedAt) {
      totalMs += new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime();
    }
  });

  return res
    .status(200)
    .json(new ApiResponse(200, { lifetimeFocusMs: totalMs }, 'Lifetime focus fetched'));
});

const savePushToken = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user ? (req.user as { id: number }).id : null;
  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const { expoPushToken } = req.body;
  if (!expoPushToken || typeof expoPushToken !== 'string') {
    throw new ApiError(400, 'Expo push token is required');
  }

  // A token identifies a device, and the device belongs to whoever is signed in on it now. Take
  // it off the account used there before, or that account's reminders keep arriving as well.
  const elsewhere = { expoPushToken, NOT: { id: userId } };
  const previous = await prisma.user.findMany({ where: elsewhere, select: { id: true } });
  const [, updatedUser] = await prisma.$transaction([
    prisma.user.updateMany({ where: elsewhere, data: { expoPushToken: null } }),
    prisma.user.update({ where: { id: userId }, data: { expoPushToken } }),
  ]);
  await invalidate(...[userId, ...previous.map((u) => u.id)].map(userCacheKey));

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { expoPushToken: updatedUser.expoPushToken },
        'Push token saved successfully',
      ),
    );
});

export { updateUser, deleteUser, getLifetimeFocusTime, savePushToken };

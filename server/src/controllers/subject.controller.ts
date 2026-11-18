import { prisma } from '../../prisma/prismaClient.js';
import { Request, Response } from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { assertNameFree, findArchived, parseName } from '../utils/names.js';
import { getDaySettings } from '../utils/userDay.js';
import { withUserLock } from '../utils/userLock.js';
import { dayWindow, logicalDate } from '../notifications/time.js';

// Keep only habit IDs that belong to this user, so a subject can't be linked to someone else's habit
const filterOwnedHabitIds = async (userId: number, ids: unknown[]): Promise<number[]> => {
  const parsed = ids.map(Number).filter(Boolean);
  if (parsed.length === 0) return [];
  const owned = await prisma.habit.findMany({
    where: { id: { in: parsed }, userId, deleted: false },
    select: { id: true },
  });
  return owned.map((h) => h.id);
};

const parseTime = (value: unknown, field: string): Date => {
  const time = new Date(typeof value === 'string' || value instanceof Date ? value : NaN);
  if (Number.isNaN(time.getTime())) throw new ApiError(400, `${field} must be a valid date`);
  return time;
};

const getAllSubject = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { to, from } = req.query;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const subjects = await prisma.subject.findMany({
    where: {
      userId: Number(userId),
      deleted: false,
      ...(from || to
        ? {
            createdAt: {
              ...(from && { gte: new Date(from as string) }),
              ...(to && { lte: new Date(to as string) }),
            },
          }
        : {}),
    },
  });
  return res.status(200).json(new ApiResponse(200, subjects, 'Subjects fetched successfully'));
});

const createSubject = asyncHandler(async (req: Request, res: Response) => {
  const { goalWorkSecs, color, habits } = req.body;
  const name = parseName(req.body.name);
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const ownedHabitIds = Array.isArray(habits)
    ? await filterOwnedHabitIds(Number(userId), habits)
    : [];

  // Check for an existing soft-deleted subject with the exact name (case-insensitive)
  const existingArchived = findArchived(
    await prisma.subject.findMany({ where: { userId: Number(userId), deleted: true } }),
    name,
  );

  if (existingArchived) {
    const restored = await prisma.subject.update({
      where: { id: existingArchived.id },
      data: {
        deleted: false,
        deletedAt: null,
        goalWorkSecs:
          goalWorkSecs !== undefined ? Number(goalWorkSecs) : existingArchived.goalWorkSecs,
        ...(color !== undefined && { color }),
        ...(ownedHabitIds.length > 0
          ? {
              habits: {
                set: ownedHabitIds.map((id) => ({ id })),
              },
            }
          : {}),
      },
      include: {
        habits: true,
      },
    });
    return res
      .status(200)
      .json(new ApiResponse(200, { ...restored, restored: true }, 'Subject restored successfully'));
  }

  assertNameFree(
    await prisma.subject.findUnique({ where: { userId_name: { userId: Number(userId), name } } }),
    'subject',
  );

  const subject = await prisma.subject.create({
    data: {
      name,
      userId: Number(userId),
      goalWorkSecs: goalWorkSecs !== undefined ? Number(goalWorkSecs) : 0,
      ...(color !== undefined && { color }),
      ...(ownedHabitIds.length > 0
        ? {
            habits: {
              connect: ownedHabitIds.map((id) => ({ id })),
            },
          }
        : {}),
    },
    include: {
      habits: true,
    },
  });
  res.status(200).json(new ApiResponse(200, subject, 'Subject Created successfully'));
});

const updateSubject = asyncHandler(async (req: Request, res: Response) => {
  const { goalWorkSecs, color, habits } = req.body;
  const name = req.body.name === undefined ? undefined : parseName(req.body.name);
  const { id } = req.params;
  const idNum = Number(id);
  const userId = req.user?.id;

  if (!idNum) {
    throw new ApiError(400, 'Invalid Subject ID');
  }

  // Verify ownership
  const existingSubject = await prisma.subject.findFirst({
    where: { id: idNum, userId: Number(userId), deleted: false },
  });

  if (!existingSubject) {
    throw new ApiError(404, 'Subject not found');
  }

  if (name !== undefined) {
    assertNameFree(
      await prisma.subject.findUnique({ where: { userId_name: { userId: Number(userId), name } } }),
      'subject',
      idNum,
    );
  }

  const subject = await prisma.subject.update({
    where: {
      id: idNum,
    },
    data: {
      ...(name !== undefined && { name }),
      ...(goalWorkSecs !== undefined && { goalWorkSecs: Number(goalWorkSecs) }),
      ...(color !== undefined && { color }),
      ...(Array.isArray(habits)
        ? {
            habits: {
              set: (await filterOwnedHabitIds(Number(userId), habits)).map((hId) => ({ id: hId })),
            },
          }
        : {}),
    },
    include: {
      habits: true,
    },
  });

  res.status(200).json(new ApiResponse(200, subject, 'Subject Updated successfully'));
});

const deleteSubject = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const idNum = Number(id);
  const userId = req.user?.id;

  const now = new Date();
  const [subject] = await prisma.$transaction([
    // Soft delete and verify ownership
    prisma.subject.updateMany({
      where: {
        id: idNum,
        userId: Number(userId),
      },
      data: {
        deleted: true,
        deletedAt: now,
      },
    }),
    // A running timer can't be stopped once its subject is gone, so stop it here. Otherwise it
    // ends when another subject is started, counting all the time in between as focus time.
    prisma.subjectLog.updateMany({
      where: { subject: { id: idNum, userId: Number(userId) }, endedAt: null, deleted: false },
      data: { endedAt: now },
    }),
  ]);

  if (subject.count === 0) {
    throw new ApiError(404, 'Subject not found');
  }

  res.status(200).json(new ApiResponse(200, null, 'Subject Deleted successfully'));
});

const getDeletedSubjects = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const archived = await prisma.subject.findMany({
    where: {
      userId: Number(userId),
      deleted: true,
    },
    include: {
      _count: {
        select: { subjectLogs: { where: { deleted: false } } },
      },
    },
    orderBy: {
      deletedAt: 'desc',
    },
  });

  res.status(200).json(new ApiResponse(200, archived, 'Deleted subjects fetched successfully'));
});

const restoreSubject = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const idNum = Number(id);
  const userId = req.user?.id;

  // Verify ownership and deleted status
  const existingArchived = await prisma.subject.findFirst({
    where: {
      id: idNum,
      userId: Number(userId),
      deleted: true,
    },
  });

  if (!existingArchived) {
    throw new ApiError(404, 'Archived subject not found');
  }

  const restored = await prisma.subject.update({
    where: { id: idNum },
    data: {
      deleted: false,
      deletedAt: null,
    },
  });

  res.status(200).json(new ApiResponse(200, restored, 'Subject Restored successfully'));
});

const startSubjectLog = asyncHandler(async (req: Request, res: Response) => {
  const { subjectId } = req.params;
  const subjectIdNum = Number(subjectId);
  const userId = req.user?.id;

  // Verify ownership
  const subject = await prisma.subject.findFirst({
    where: { id: subjectIdNum, userId: Number(userId), deleted: false },
  });

  if (!subject) {
    throw new ApiError(404, 'Subject not found');
  }

  const log = await withUserLock(subject.userId, async (tx) => {
    const now = new Date();
    // End any currently active logs for this user before starting a new one
    await tx.subjectLog.updateMany({
      where: {
        subject: { userId: subject.userId },
        endedAt: null,
        deleted: false,
      },
      data: {
        endedAt: now,
      },
    });

    return tx.subjectLog.create({
      data: {
        subjectId: subjectIdNum,
        startedAt: now,
      },
    });
  });
  res.status(200).json(new ApiResponse(200, log, 'Started Subject Timer'));
});

const endSubjectLog = asyncHandler(async (req: Request, res: Response) => {
  const { subjectId } = req.params;
  const { from, to } = req.body;
  const requestedEnd = req.body.endedAt ? parseTime(req.body.endedAt, 'endedAt') : new Date();
  const subjectIdNum = Number(subjectId);
  const userId = req.user?.id;

  const { timezone, startOfDay } = await getDaySettings(Number(userId));

  const updatedLog = await withUserLock(Number(userId), async (tx) => {
    const activeLog = await tx.subjectLog.findFirst({
      where: {
        subjectId: subjectIdNum,
        endedAt: null,
        deleted: false,
        subject: {
          userId: Number(userId),
          deleted: false,
        },
      },
    });

    if (!activeLog) {
      throw new ApiError(404, 'Subject timer not found');
    }

    // The end comes from the browser's clock, which can be off from ours. Keep it between the
    // start and now, or a short session gets a negative length and a long one ends in the future.
    const endedAt = new Date(
      Math.max(activeLog.startedAt.getTime(), Math.min(requestedEnd.getTime(), Date.now())),
    );

    const endedLog = await tx.subjectLog.update({
      where: { id: activeLog.id },
      data: {
        endedAt,
      },
      include: {
        subject: {
          include: {
            habits: {
              where: { deleted: false },
            },
          },
        },
      },
    });

    // Auto-Complete linked habits logic, for the day the session belongs to. That is usually the
    // client's `from`..`to` (its today), but a session that ran out while the app was closed is
    // only reported on the next visit, which can be a day later.
    let dayStart = new Date(from);
    let dayEnd = new Date(to);
    if (!(activeLog.startedAt >= dayStart && activeLog.startedAt <= dayEnd)) {
      const date = logicalDate(activeLog.startedAt, timezone, startOfDay);
      const window = dayWindow(date, timezone, startOfDay);
      dayStart = window.from;
      dayEnd = new Date(window.to.getTime() - 1);
    }

    const todaysLogs = await tx.subjectLog.findMany({
      where: {
        subjectId: subjectIdNum,
        startedAt: { gte: dayStart, lte: dayEnd },
        endedAt: { not: null },
        deleted: false,
      },
    });

    const now = new Date();
    const completedAt = [now, endedAt].find((t) => t >= dayStart && t <= dayEnd) ?? dayEnd;

    let totalSecs = 0;
    for (const log of todaysLogs) {
      if (log.endedAt) {
        totalSecs += Math.floor(
          (new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime()) / 1000,
        );
      }
    }

    for (const habit of endedLog.subject.habits) {
      const threshold =
        habit.autoCompleteTime !== null && habit.autoCompleteTime !== undefined
          ? habit.autoCompleteTime
          : endedLog.subject.goalWorkSecs > 0
            ? endedLog.subject.goalWorkSecs
            : null;

      if (threshold === null || totalSecs < threshold) continue;

      const existingHabitLog = await tx.habitTimeLog.findFirst({
        where: {
          habitId: habit.id,
          startedAt: { gte: dayStart, lte: dayEnd },
          deleted: false,
        },
      });

      if (!existingHabitLog) {
        await tx.habitTimeLog.create({
          data: {
            habitId: habit.id,
            startedAt: completedAt,
            endedAt: completedAt,
          },
        });
      }
    }

    return endedLog;
  });

  res.status(200).json(new ApiResponse(200, updatedLog, 'Ended Subject Timer'));
});

const getSubjectLogs = asyncHandler(async (req: Request, res: Response) => {
  const { subjectId } = req.params;
  const subjectIdNum = Number(subjectId);
  const { from, to } = req.query;
  const userId = req.user?.id;

  if (!subjectId) {
    throw new ApiError(400, 'Subject ID is required');
  }

  // Verify ownership — allow deleted subjects for log access
  const subject = await prisma.subject.findFirst({
    where: { id: subjectIdNum, userId: Number(userId) },
  });

  if (!subject) {
    throw new ApiError(404, 'Subject not found');
  }

  const logs = await prisma.subjectLog.findMany({
    where: {
      subjectId: subjectIdNum,
      deleted: false,
      ...(from || to
        ? {
            startedAt: {
              ...(from && { gte: new Date(from as string) }),
              ...(to && { lte: new Date(to as string) }),
            },
          }
        : {}),
    },
    orderBy: {
      startedAt: 'desc',
    },
  });

  return res.status(200).json(new ApiResponse(200, logs, 'Subject logs fetched successfully'));
});

const getAllSubjectsWithLogs = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { from, to } = req.query;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const userIdNum = Number(userId);

  // Include deleted subjects so their historical logs still appear in 21-Day Analytics
  const subjects = await prisma.subject.findMany({
    where: {
      userId: userIdNum,
    },
    include: {
      habits: {
        where: { deleted: false },
      },
      subjectLogs: {
        where: {
          deleted: false,
          ...(from || to
            ? {
                startedAt: {
                  ...(from && { gte: new Date(from as string) }),
                  ...(to && { lte: new Date(to as string) }),
                },
              }
            : {}),
        },
        orderBy: {
          startedAt: 'desc',
        },
      },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const subjectsWithDuration = subjects.map((subject: any) => ({
    ...subject,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    subjectLogs: subject.subjectLogs.map((log: any) => {
      const durationSecs = log.endedAt
        ? Math.floor((new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime()) / 1000)
        : 0;

      return {
        ...log,
        duration: durationSecs,
        durationSecs,
      };
    }),
  }));

  return res
    .status(200)
    .json(new ApiResponse(200, subjectsWithDuration, 'Subjects with logs fetched successfully'));
});

const updateSubjectLog = asyncHandler(async (req: Request, res: Response) => {
  const { logId } = req.params;
  const logIdNum = Number(logId);
  const userId = req.user?.id;

  const log = await prisma.subjectLog.findFirst({
    where: {
      id: logIdNum,
      deleted: false,
      subject: {
        userId: Number(userId),
        deleted: false,
      },
    },
  });

  if (!log) {
    throw new ApiError(404, 'Subject log not found');
  }

  const startedAt =
    req.body.startedAt !== undefined ? parseTime(req.body.startedAt, 'startedAt') : log.startedAt;
  const endedAt = req.body.endedAt ? parseTime(req.body.endedAt, 'endedAt') : null;
  // Clearing the end of a finished session would turn it back into a running timer
  if (req.body.endedAt !== undefined && !endedAt && log.endedAt) {
    throw new ApiError(400, 'End time is required');
  }
  const end = endedAt ?? log.endedAt;
  if (end && end < startedAt) {
    throw new ApiError(400, 'End time cannot be before start time');
  }

  const updatedLog = await prisma.subjectLog.update({
    where: { id: logIdNum },
    data: { startedAt, endedAt: end },
  });

  res.status(200).json(new ApiResponse(200, updatedLog, 'Subject log updated successfully'));
});

const deleteSubjectLog = asyncHandler(async (req: Request, res: Response) => {
  const { logId } = req.params;
  const logIdNum = Number(logId);
  const userId = req.user?.id;

  const log = await prisma.subjectLog.findFirst({
    where: {
      id: logIdNum,
      deleted: false,
      subject: {
        userId: Number(userId),
        deleted: false,
      },
    },
  });

  if (!log) {
    throw new ApiError(404, 'Subject log not found');
  }

  await prisma.subjectLog.update({
    where: { id: logIdNum },
    data: { deleted: true },
  });

  res.status(200).json(new ApiResponse(200, null, 'Subject log deleted successfully'));
});

const getDashboardData = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { from, to } = req.query;

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const userIdNum = Number(userId);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const subjects = await prisma.subject.findMany({
    where: {
      userId: userIdNum,
      deleted: false,
    },
  });

  const todayLogs = await prisma.subjectLog.findMany({
    where: {
      subject: {
        userId: userIdNum,
        deleted: false,
      },
      startedAt: {
        gte: today,
      },
      ...(from || to
        ? {
            startedAt: {
              ...(from && { gte: new Date(from as string) }),
              ...(to && { lte: new Date(to as string) }),
            },
          }
        : {}),
      deleted: false,
    },
    include: {
      subject: true,
    },
  });

  const activeLog = await prisma.subjectLog.findFirst({
    where: {
      subject: {
        userId: userIdNum,
        deleted: false,
      },
      ...(from || to
        ? {
            startedAt: {
              ...(from && { gte: new Date(from as string) }),
              ...(to && { lte: new Date(to as string) }),
            },
          }
        : {}),
      endedAt: null,
      deleted: false,
    },
    include: {
      subject: true,
    },
  });

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        subjects,
        todayStats: todayLogs,
        activeLog,
      },
      'Dashboard data fetched successfully',
    ),
  );
});

export {
  getAllSubject,
  createSubject,
  startSubjectLog,
  endSubjectLog,
  updateSubject,
  deleteSubject,
  getSubjectLogs,
  updateSubjectLog,
  deleteSubjectLog,
  getAllSubjectsWithLogs,
  getDashboardData,
  getDeletedSubjects,
  restoreSubject,
};

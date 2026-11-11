import { prisma } from '../../prisma/prismaClient.js';

/**
 * The settings that decide which day "now" is for a user. The server's own clock can't:
 * it runs in UTC in production, where an Indian user's day has 5.5 hours of head start.
 */
export const getDaySettings = (userId: number) =>
  prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, timezone: true, startOfDay: true },
  });

/** "YYYY-MM-DD" as the value Prisma uses for a @db.Date column */
export const toDbDate = (dateStr: string) => new Date(`${dateStr}T00:00:00Z`);

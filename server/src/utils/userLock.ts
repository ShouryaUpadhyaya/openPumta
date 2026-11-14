import { prisma } from '../../prisma/prismaClient.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Run `fn` in a transaction that waits for any other `withUserLock` of the same user. For
 * check-then-write steps that a double click or a second tab would otherwise run twice at once.
 */
export const withUserLock = <T>(
  userId: number,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> =>
  prisma.$transaction(async (tx) => {
    // NO KEY UPDATE, so inserting rows that reference the user elsewhere isn't blocked
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    return fn(tx);
  });

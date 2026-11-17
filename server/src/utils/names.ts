import { ApiError } from './ApiError.js';

/** Habit and subject names are unique per user, archived ones included */
interface Named {
  id: number;
  name: string;
  deleted: boolean;
}

export function parseName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new ApiError(400, 'Name is required');
  return name;
}

/**
 * The archived item that creating `name` should bring back, ignoring case. Compared here and not
 * with Prisma's insensitive mode, which is an ILIKE: "100%" would match "100 pushups".
 */
export const findArchived = <T extends Named>(items: T[], name: string): T | undefined =>
  items.find((i) => i.deleted && i.name === name) ??
  items.find((i) => i.deleted && i.name.toLowerCase() === name.toLowerCase());

export function assertNameFree(clash: Named | null, kind: string, exceptId?: number) {
  if (!clash || clash.id === exceptId) return;
  throw new ApiError(
    409,
    clash.deleted
      ? `An archived ${kind} is already called "${clash.name}". Restore it or pick another name.`
      : `You already have a ${kind} called "${clash.name}"`,
  );
}

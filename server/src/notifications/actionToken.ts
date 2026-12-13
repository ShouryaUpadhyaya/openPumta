import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';

/**
 * Signed tokens for the "Done" buttons on ntfy and Android notifications. Those buttons make a
 * bare HTTP request with no session cookie, so the token itself carries who/what/which day.
 * A button works for 3 days after its reminder goes out.
 *
 * The key is derived from JWT_SECRET but differs from the login key, so an action token can
 * never be replayed as a login cookie (and vice versa).
 */
const AUDIENCE = 'notification-action';

const signingKey = () =>
  createHmac('sha256', process.env.JWT_SECRET || 'secret')
    .update('openpumta:notification-action')
    .digest();

export interface HabitAction {
  userId: number;
  habitId: number;
  /** Logical day the reminder was for, "YYYY-MM-DD" */
  date: string;
  badDay: boolean;
}

const VALID_FOR_SECONDS = 3 * 86_400;

/**
 * `remindAt` is when the reminder goes out. The Android app gets its reminders a week ahead, so
 * the 3 days have to count from there and not from now.
 */
export const signHabitAction = (action: HabitAction, remindAt = new Date()): string =>
  jwt.sign(
    {
      u: action.userId,
      h: action.habitId,
      d: action.date,
      b: action.badDay ? 1 : 0,
      exp: Math.floor(remindAt.getTime() / 1000) + VALID_FOR_SECONDS,
    },
    signingKey(),
    { audience: AUDIENCE },
  );

/** Throws if the token is forged, expired or not an action token */
export function verifyHabitAction(token: string): HabitAction {
  const payload = jwt.verify(token, signingKey(), { audience: AUDIENCE }) as jwt.JwtPayload;
  if (
    typeof payload.u !== 'number' ||
    typeof payload.h !== 'number' ||
    typeof payload.d !== 'string'
  ) {
    throw new Error('Malformed action token');
  }
  return { userId: payload.u, habitId: payload.h, date: payload.d, badDay: payload.b === 1 };
}

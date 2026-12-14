import { createHmac } from 'node:crypto';

const FALLBACK = 'secret';

/** Signs login cookies. Read on every use, because .env may load after this module. */
export const jwtSecret = () => process.env.JWT_SECRET || FALLBACK;

/** A separate signing key per purpose, so one kind of token can never stand in for another */
export const derivedKey = (purpose: string) =>
  createHmac('sha256', jwtSecret()).update(`openpumta:${purpose}`).digest();

export function warnIfNoJwtSecret() {
  if (process.env.NODE_ENV !== 'production' || process.env.JWT_SECRET) return;
  console.warn(
    '\n!!! JWT_SECRET is not set. Logins are signed with a publicly known key, so anyone can\n' +
      '!!! sign in as any user. Set it in server/.env (openssl rand -hex 32) and restart.\n',
  );
}

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

/**
 * Google sign-in for the Android app. Google refuses to run inside a WebView, so the app opens
 * the phone's browser, and the login has to travel back into the WebView:
 *
 *  1. The WebView makes a random verifier and the app opens
 *     /api/auth/google?app_challenge=<sha256(verifier)> in the browser.
 *  2. The challenge goes to Google and back inside `state`, signed here.
 *  3. The callback redirects to openpumta://auth?code=<login code>, which opens the app.
 *  4. The WebView posts the code with its verifier and gets the normal login cookie.
 *
 * Another app can claim the openpumta:// scheme and read the code, but it is worthless without
 * the verifier, which never leaves the WebView (PKCE, RFC 7636).
 *
 * Both tokens are signed with a key derived from JWT_SECRET but different from the login key, so
 * neither passes as a login cookie, and each has its own audience.
 */
export const APP_AUTH_URL = 'openpumta://auth';

const STATE_AUDIENCE = 'app-login-state';
const CODE_AUDIENCE = 'app-login-code';

const signingKey = () =>
  createHmac('sha256', process.env.JWT_SECRET || 'secret')
    .update('openpumta:app-login')
    .digest();

const verify = (token: string, audience: string) =>
  jwt.verify(token, signingKey(), { audience }) as jwt.JwtPayload;

/** A SHA-256 hash or 32 random bytes, in unpadded base64url */
const isKey = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export const isChallenge = isKey;

export interface GoogleProfile {
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

/** Whose login a code stands for. New people carry their profile: see googleCallback. */
export type AppLogin = { userId: number } | { profile: GoogleProfile };

/** Long enough to type a password and pass 2FA */
export const signState = (challenge: string) =>
  jwt.sign({ c: challenge }, signingKey(), { audience: STATE_AUDIENCE, expiresIn: '15m' });

/** The challenge in a `state` this server signed for the app, otherwise null */
export function readState(state: unknown): string | null {
  if (typeof state !== 'string') return null;
  try {
    const { c } = verify(state, STATE_AUDIENCE);
    return isChallenge(c) ? c : null;
  } catch {
    return null;
  }
}

export const signLoginCode = (login: AppLogin, challenge: string) =>
  jwt.sign({ ...login, c: challenge }, signingKey(), { audience: CODE_AUDIENCE, expiresIn: '2m' });

/** Who the code logs in, or null if it is forged, expired or not for this verifier */
export function redeemLoginCode(code: unknown, verifier: unknown): AppLogin | null {
  if (typeof code !== 'string' || !isKey(verifier)) return null;
  try {
    const { c, userId, profile } = verify(code, CODE_AUDIENCE);
    const expected = Buffer.from(String(c));
    const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    if (typeof userId === 'number') return { userId };
    return typeof profile?.email === 'string' ? { profile } : null;
  } catch {
    return null;
  }
}

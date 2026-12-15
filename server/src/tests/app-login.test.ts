import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { prisma } from '../../prisma/prismaClient.js';
import { signLoginCode, signState } from '../auth/appLogin.js';
import passport from '../config/passport.js';
import { errorHandler } from '../middlewares/error.middleware.js';
import authRoute from '../routes/auth.route.js';

const secret = process.env.JWT_SECRET || 'secret';
const app = express();
app.use(express.json(), cookieParser(), passport.initialize());
app.use('/auth', authRoute);
app.use(errorHandler);

// Stand in for Google: any ?code= is accepted and belongs to `email`
let email: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const google = (passport as any)._strategy('google');
google._oauth2.getOAuthAccessToken = (
  _code: string,
  _params: unknown,
  cb: (err: null, token: string) => void,
) => cb(null, 'access-token');
google.userProfile = (_token: string, cb: (err: null, profile: unknown) => void) =>
  cb(null, { displayName: 'App Tester', emails: [{ value: email }], photos: [] });

const newKeys = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

const loginCookie = (res: request.Response) =>
  (res.headers['set-cookie'] as unknown as string[] | undefined)
    ?.find((c) => c.startsWith('token='))
    ?.split(';')[0];
const cookieUser = (cookie: string) =>
  (jwt.verify(cookie.slice('token='.length), secret) as jwt.JwtPayload).id;

const startState = async (challenge: string) => {
  const res = await request(app).get('/auth/google').query({ app_challenge: challenge });
  expect(res.status).toBe(302);
  return new URL(res.headers.location).searchParams.get('state')!;
};
const callback = (state?: string) =>
  request(app).get('/auth/google/callback').query({ code: 'from-google', state });
const appCode = async (challenge: string) => {
  const res = await callback(await startState(challenge));
  expect(res.headers.location).toMatch(/^openpumta:\/\/auth\?code=/);
  expect(loginCookie(res)).toBeUndefined(); // the browser itself is not logged in
  return new URL(res.headers.location).searchParams.get('code')!;
};
const exchange = (body: object, cookie?: string) => {
  const req = request(app).post('/auth/app/exchange');
  return (cookie ? req.set('Cookie', cookie) : req).send(body);
};
const findUser = () => prisma.user.findUnique({ where: { email } });

beforeEach(() => {
  email = `app-login-${Date.now()}-${Math.random()}@example.com`;
});
afterEach(async () => {
  await prisma.user.deleteMany({ where: { email } });
});

describe('Google sign-in from the Android app', () => {
  it('logs an existing user in', async () => {
    const user = await prisma.user.create({ data: { email } });
    const { verifier, challenge } = newKeys();

    const res = await exchange({ code: await appCode(challenge), verifier });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(cookieUser(loginCookie(res)!)).toBe(user.id);
  });

  it('turns the guest using the app into the new account', async () => {
    const guest = await prisma.user.create({ data: { name: 'Guest User', isGuest: true } });
    const guestCookie = `token=${jwt.sign({ id: guest.id }, secret)}`;
    const { verifier, challenge } = newKeys();

    const code = await appCode(challenge);
    expect(await findUser()).toBeNull(); // nothing happens until the app redeems the code

    const res = await exchange({ code, verifier }, guestCookie);
    expect(cookieUser(loginCookie(res)!)).toBe(guest.id);
    expect(await findUser()).toMatchObject({ id: guest.id, isGuest: false, name: 'App Tester' });
  });

  it('creates an account when nobody is logged in', async () => {
    const { verifier, challenge } = newKeys();
    const res = await exchange({ code: await appCode(challenge), verifier });
    expect((await findUser())?.id).toBe(cookieUser(loginCookie(res)!));
  });

  it('rejects a code without its verifier', async () => {
    const { challenge } = newKeys();
    const code = await appCode(challenge);
    for (const verifier of [undefined, '', challenge, newKeys().verifier, { length: 43 }]) {
      const res = await exchange({ code, verifier });
      expect(res.status).toBe(400);
      expect(loginCookie(res)).toBeUndefined();
    }
    expect(await findUser()).toBeNull();
  });

  it('rejects an expired code', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 3 * 60_000 });
    const { verifier, challenge } = newKeys();
    const code = signLoginCode({ userId: 1 }, challenge);
    vi.useRealTimers();
    const res = await exchange({ code, verifier });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('expired');
  });

  it('rejects forged and swapped tokens', async () => {
    const { verifier, challenge } = newKeys();
    const signedWithLoginKey = jwt.sign({ userId: 1, c: challenge }, secret, {
      audience: 'app-login-code',
    });
    for (const code of [signedWithLoginKey, signState(challenge), 'nonsense', undefined]) {
      expect((await exchange({ code, verifier })).status).toBe(400);
    }
  });

  it('does not accept a login code as a login cookie', async () => {
    const user = await prisma.user.create({ data: { email } });
    const code = signLoginCode({ userId: user.id }, newKeys().challenge);
    const res = await request(app).get('/auth/user').set('Cookie', `token=${code}`);
    expect(res.status).toBe(401);
  });

  it('only accepts a SHA-256 challenge', async () => {
    for (const bad of ['', 'https://evil.example', 'a'.repeat(44)]) {
      const res = await request(app).get('/auth/google').query({ app_challenge: bad });
      expect(res.status).toBe(400);
    }
  });

  it('brings a deleted account back', async () => {
    const user = await prisma.user.create({ data: { email, deleted: true } });
    const { verifier, challenge } = newKeys();
    const res = await exchange({ code: await appCode(challenge), verifier });
    expect(cookieUser(loginCookie(res)!)).toBe(user.id);
    expect((await findUser())?.deleted).toBe(false);
  });

  it('returns to the app when the user cancels at Google', async () => {
    const state = await startState(newKeys().challenge);
    const res = await request(app)
      .get('/auth/google/callback')
      .query({ error: 'access_denied', state });
    expect(res.headers.location).toBe('openpumta://auth?error=cancelled');
  });
});

describe('Google sign-in on the website', () => {
  it('sends no state to Google and ends with a cookie on the home page', async () => {
    const start = await request(app).get('/auth/google');
    expect(new URL(start.headers.location).searchParams.has('state')).toBe(false);

    const res = await callback();
    expect(res.headers.location).toBe(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/`);
    expect((await findUser())?.id).toBe(cookieUser(loginCookie(res)!));
  });

  it('upgrades the guest in the same browser', async () => {
    const guest = await prisma.user.create({ data: { isGuest: true } });
    await callback().set('Cookie', `token=${jwt.sign({ id: guest.id }, secret)}`);
    expect(await findUser()).toMatchObject({ id: guest.id, isGuest: false });
  });

  it('rejects the cookie of a deleted account until they sign in with Google again', async () => {
    const user = await prisma.user.create({ data: { email, deleted: true } });
    const cookie = `token=${jwt.sign({ id: user.id }, secret)}`;
    const me = () => request(app).get('/auth/user').set('Cookie', cookie);
    expect((await me()).status).toBe(401);

    const res = await callback();
    expect(cookieUser(loginCookie(res)!)).toBe(user.id);
    expect((await me()).status).toBe(200);
  });

  it('does not upgrade a deleted guest', async () => {
    const guest = await prisma.user.create({ data: { isGuest: true, deleted: true } });
    await callback().set('Cookie', `token=${jwt.sign({ id: guest.id }, secret)}`);
    expect((await findUser())?.id).not.toBe(guest.id);
    await prisma.user.delete({ where: { id: guest.id } });
  });

  it('treats a state it did not sign as a website sign-in', async () => {
    const { challenge } = newKeys();
    const res = await callback(jwt.sign({ c: challenge }, secret, { audience: 'app-login-state' }));
    expect(res.headers.location).not.toContain('openpumta:');
  });

  it('goes back to the login page when cancelled', async () => {
    const res = await request(app).get('/auth/google/callback').query({ error: 'access_denied' });
    expect(res.headers.location).toMatch(/\/login$/);
  });
});

describe('logout', () => {
  const logout = (cookie?: string) => {
    const req = request(app).post('/auth/logout');
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const pushToken = async () => (await findUser())?.expoPushToken;

  it('stops pushes to the phone, even when the login has expired', async () => {
    const user = await prisma.user.create({ data: { email } });
    for (const expiresIn of ['7d', '-1d'] as const) {
      await prisma.user.update({ where: { id: user.id }, data: { expoPushToken: `t-${email}` } });
      const res = await logout(`token=${jwt.sign({ id: user.id }, secret, { expiresIn })}`);
      expect(res.status).toBe(200);
      expect(await pushToken()).toBeNull();
    }
  });

  it('succeeds without a login and ignores a forged one', async () => {
    const user = await prisma.user.create({ data: { email, expoPushToken: `t-${email}` } });
    expect((await logout()).status).toBe(200);
    expect((await logout(`token=${jwt.sign({ id: user.id }, 'wrong')}`)).status).toBe(200);
    expect(await pushToken()).toBe(`t-${email}`);
  });
});

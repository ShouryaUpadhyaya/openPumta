import { NextFunction, Request, Response } from 'express';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import jwt from 'jsonwebtoken';
import { prisma } from '../../prisma/prismaClient.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import { jwtSecret } from '../utils/jwtSecret.js';
import {
  APP_AUTH_URL,
  isChallenge,
  readState,
  redeemLoginCode,
  signLoginCode,
  signState,
  type GoogleProfile,
} from '../auth/appLogin.js';
import { findOrCreateGoogleUser, loginTokenUserId, reactivate } from '../auth/googleUser.js';

const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

const setTokenCookie = (res: Response, token: string) => {
  res.cookie('token', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
};

const logIn = (res: Response, userId: number) => {
  const token = jwt.sign({ id: userId }, jwtSecret(), {
    expiresIn: '7d',
  });
  setTokenCookie(res, token);
};

/** The signed `state` for a sign-in started by the Android app, undefined for the website */
export const appLoginState = (req: Request): string | undefined => {
  const challenge = req.query.app_challenge;
  if (challenge === undefined) return undefined;
  if (!isChallenge(challenge)) throw new ApiError(400, 'Invalid app_challenge');
  return signState(challenge);
};

/** Pressing "Cancel" at Google: take the Android app's user back to the app, not to /login */
export const appLoginCancelled = (req: Request, res: Response, next: NextFunction) => {
  if (req.query.error && readState(req.query.state)) {
    return res.redirect(`${APP_AUTH_URL}?error=cancelled`);
  }
  next();
};

export const googleCallback = asyncHandler(async (req: Request, res: Response) => {
  const profile = req.user as unknown as GoogleProfile;

  const challenge = readState(req.query.state);
  if (challenge) {
    // This is the phone's browser, not the app, so it gets a code instead of a cookie. A new
    // account is only made in exchangeAppLogin: that request comes from the app, so it knows
    // which guest to upgrade, and opening someone else's sign-in link can't create anything.
    const existing = await prisma.user.findUnique({
      where: { email: profile.email },
      select: { id: true },
    });
    const code = signLoginCode(existing ? { userId: existing.id } : { profile }, challenge);
    return res.redirect(`${APP_AUTH_URL}?code=${encodeURIComponent(code)}`);
  }

  const user = await findOrCreateGoogleUser(req, profile);
  logIn(res, user.id);
  res.redirect(`${frontendUrl}/`);
});

/** Last step of the Android app's Google sign-in: swap the code for the login cookie */
export const exchangeAppLogin = asyncHandler(async (req: Request, res: Response) => {
  const login = redeemLoginCode(req.body?.code, req.body?.verifier);
  if (!login) throw new ApiError(400, 'This sign-in has expired. Please try again.');

  const user =
    'userId' in login
      ? await prisma.user.findUnique({ where: { id: login.userId } })
      : await findOrCreateGoogleUser(req, login.profile);
  if (!user) throw new ApiError(404, 'Account not found');
  await reactivate(user);

  logIn(res, user.id);
  res.json(new ApiResponse(200, { id: user.id }, 'Signed in'));
});

export const guestLogin = asyncHandler(async (req: Request, res: Response) => {
  const user = await prisma.user.create({
    data: {
      name: 'Guest User',
      isGuest: true,
    },
  });

  logIn(res, user.id);
  res.json(user);
});

export const getCurrentUser = asyncHandler(async (req: Request, res: Response) => {
  if (req.user) {
    res.json(req.user);
  } else {
    throw new ApiError(401, 'Not authenticated');
  }
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const userId = loginTokenUserId(req);
  if (userId !== null) {
    try {
      // This account's reminders should stop reaching a phone it is no longer signed in on
      await prisma.user.updateMany({ where: { id: userId }, data: { expoPushToken: null } });
      await invalidate(userCacheKey(userId));
    } catch (err) {
      console.error('Could not clear the push token on logout:', err);
    }
  }

  res.clearCookie('token', {
    path: '/',
    secure: true,
    sameSite: 'none',
  });
  res.json(new ApiResponse(200, { message: 'very nice loggout success' }, 'logged out'));
});

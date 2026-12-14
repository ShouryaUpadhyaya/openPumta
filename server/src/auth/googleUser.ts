import jwt from 'jsonwebtoken';
import { Request } from 'express';
import { ExtractJwt } from 'passport-jwt';
import { prisma } from '../../prisma/prismaClient.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import { jwtSecret } from '../utils/jwtSecret.js';
import type { GoogleProfile } from './appLogin.js';

export const loginToken = (req: Request): string | null =>
  req.cookies?.token || ExtractJwt.fromAuthHeaderAsBearerToken()(req);

/** The guest account this request is logged in as, if any */
async function currentGuest(req: Request) {
  const token = loginToken(req);
  if (!token) return null;
  try {
    const { id } = jwt.verify(token, jwtSecret()) as jwt.JwtPayload;
    const user = await prisma.user.findUnique({ where: { id } });
    return user?.isGuest ? user : null;
  } catch {
    return null; // expired or invalid login: treat as logged out
  }
}

/**
 * The account for a Google profile. First sign-in turns the guest account `req` is using into a
 * permanent one, so nothing done as a guest is lost, or else creates an account.
 */
export async function findOrCreateGoogleUser(req: Request, profile: GoogleProfile) {
  const { email, name, avatarUrl } = profile;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;

  const guest = await currentGuest(req);
  if (guest) {
    const user = await prisma.user.update({
      where: { id: guest.id },
      data: { email, name, avatarUrl, isGuest: false },
    });
    await invalidate(userCacheKey(guest.id));
    return user;
  }
  return prisma.user.create({ data: { email, name, avatarUrl } });
}

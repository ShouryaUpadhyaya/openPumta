import passport from 'passport';
import { Strategy as GoogleStrategy, type Profile } from 'passport-google-oauth20';
import { Strategy as JwtStrategy } from 'passport-jwt';
import { prisma } from '../../prisma/prismaClient.js';
import { ApiError } from '../utils/ApiError.js';
import { cached, userCacheKey } from '../utils/cache.js';
import { jwtSecret, warnIfNoJwtSecret } from '../utils/jwtSecret.js';
import { loginToken } from '../auth/googleUser.js';
import type { GoogleProfile } from '../auth/appLogin.js';
import 'dotenv/config';

warnIfNoJwtSecret();

const backendUrl = process.env.BACKEND_URL || 'http://localhost:4000';

passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      callbackURL:
        process.env.NODE_ENV === 'development'
          ? `${backendUrl}/api/auth/google/callback`
          : `${backendUrl}/auth/google/callback`,
    },
    // Only reads the profile; googleCallback decides which account it belongs to
    (accessToken: string, refreshToken: string, profile: Profile, done: any) => {
      const email = profile.emails?.[0].value;
      if (!email) {
        return done(new ApiError(400, 'No email found in Google profile'));
      }
      const user: GoogleProfile = {
        email,
        name: profile.displayName ?? null,
        avatarUrl: profile.photos?.[0]?.value ?? null,
      };
      return done(null, user);
    },
  ),
);

passport.use(
  new JwtStrategy(
    {
      jwtFromRequest: loginToken,
      secretOrKey: jwtSecret(),
    },
    async (jwtPayload: any, done: (error: any, user?: any, info?: any) => void) => {
      try {
        // Runs on every authenticated request, so cache the row (5 min TTL, busted on update)
        const user = await cached(userCacheKey(jwtPayload.id), 300, () =>
          prisma.user.findUnique({ where: { id: jwtPayload.id } }),
        );

        if (user && !user.deleted) {
          return done(null, user);
        }

        return done(null, false);
      } catch (error) {
        return done(error, false);
      }
    },
  ),
);

export default passport;

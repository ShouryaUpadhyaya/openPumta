import { signHabitAction, type HabitAction } from './actionToken.js';

/**
 * Public address of the web app. The API is reachable under `${FRONTEND_URL}/api` in every
 * environment (Next.js rewrites it in dev, nginx proxies it in production).
 */
export const appUrl = (path: string) =>
  `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}${path}`;

/** ntfy server to publish to; ntfy.sh unless self-hosted */
export const ntfyServer = () =>
  (process.env.NTFY_BASE_URL || 'https://ntfy.sh').replace(/\/+$/, '');

/** Path of the cookie-less endpoint behind notification "Done" buttons */
export const habitActionPath = (action: HabitAction, remindAt?: Date) =>
  `/api/notifications/action/${signHabitAction(action, remindAt)}`;

import { isAppUrl } from './config';

/**
 * Messages between the website in the WebView and this app. The other half is
 * next-app/lib/nativeApp.ts; docs/MOBILE_APP.md lists them all.
 *
 * Anything the page can run could send a message (an embedded frame, a note with a script in
 * it), and messages schedule notifications and open screens. So each one must come from our own
 * site and is rebuilt field by field: nothing passes through unchecked.
 */

export interface Reminder {
  id: string;
  /** Milliseconds since 1970 */
  at: number;
  title: string;
  body: string;
  categoryId?: 'habit-reminder' | 'habit-reminder-bad-day';
  data: { path: string; donePath?: string; badDayPath?: string };
}

export interface TimerAlert {
  /** Milliseconds since 1970 */
  endsAt: number;
  title: string;
  body: string;
}

export type WebMessage =
  /** The page is ready to receive messages */
  | { type: 'hello' }
  /** These are now all the reminders; drop the ones scheduled before */
  | { type: 'reminders:replace'; userId: number; reminders: Reminder[] }
  /** Nobody is logged in: forget everything about the last account */
  | { type: 'account:clear' }
  /** A focus session or break is running until `endsAt`; replaces the previous one */
  | ({ type: 'timer:set' } & TimerAlert)
  | { type: 'timer:clear' }
  /** Sign in with Google in the phone's browser; see server/src/auth/appLogin.ts */
  | { type: 'auth:google'; challenge: string }
  /** Save or share a file the page made, e.g. the data export */
  | { type: 'file:save'; name: string; mimeType: string; base64: string }
  | { type: 'notifications:request' }
  | { type: 'notifications:settings' }
  | { type: 'notifications:test' };

export type AppMessage =
  | {
      type: 'status';
      /** Whether notifications are allowed */
      granted: boolean;
      /** False once Android refuses to show the question again */
      canAskAgain: boolean;
      /** Set when the server should send reminders instead of the phone */
      pushToken: string | null;
    }
  /** The app came back to the foreground */
  | { type: 'resume' }
  /** A notification button ticked a habit off */
  | { type: 'habits:changed' }
  | { type: 'open'; path: string }
  /** Google sign-in is done; the page swaps the code for its login cookie */
  | { type: 'auth:code'; code: string };

/** Android allows 500 alarms per app; the next sync tops the list up again */
export const MAX_REMINDERS = 200;
const MAX_AHEAD_MS = 15 * 86_400_000;
const MAX_TIMER_MS = 86_400_000;
const MAX_FILE_CHARS = 40_000_000; // about 30 MB

type Json = Record<string, unknown>;

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? value.slice(0, max) : null;

/** A page of our own site. Must start with one "/": "//evil.com" is another site. */
export const isPath = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 500 && /^\/(?![/\\])[^\s\\]*$/.test(value);

export const isActionPath = (value: unknown): value is string =>
  typeof value === 'string' && /^\/api\/notifications\/action\/[\w.-]{1,1000}$/.test(value);

function parseReminder(value: unknown, now: number): Reminder | null {
  if (!value || typeof value !== 'object') return null;
  const { id, at, title, body, categoryId, data } = value as Json;
  const { path, donePath, badDayPath } = (data ?? {}) as Json;

  const time = typeof at === 'string' ? Date.parse(at) : NaN;
  const safeTitle = text(title, 200);
  if (typeof id !== 'string' || !/^[\w:-]{1,100}$/.test(id)) return null;
  if (!(time > now && time < now + MAX_AHEAD_MS) || !safeTitle || !isPath(path)) return null;

  const reminder: Reminder = {
    id,
    at: time,
    title: safeTitle,
    body: text(body, 500) ?? '',
    data: { path },
  };
  if (isActionPath(donePath)) {
    reminder.data.donePath = donePath;
    if (categoryId === 'habit-reminder-bad-day' && isActionPath(badDayPath)) {
      reminder.data.badDayPath = badDayPath;
      reminder.categoryId = 'habit-reminder-bad-day';
    } else {
      reminder.categoryId = 'habit-reminder';
    }
  }
  return reminder;
}

/** `url` is where the message came from, as reported by the WebView and not by the page */
export function parseWebMessage(data: string, url: string, now = Date.now()): WebMessage | null {
  if (!isAppUrl(url)) return null;
  let message: Json;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (!message || typeof message !== 'object') return null;

  switch (message.type) {
    case 'hello':
    case 'account:clear':
    case 'timer:clear':
    case 'notifications:request':
    case 'notifications:settings':
    case 'notifications:test':
      return { type: message.type };
    case 'reminders:replace': {
      const { userId, reminders } = message;
      if (!Number.isInteger(userId) || !Array.isArray(reminders)) return null;
      return {
        type: 'reminders:replace',
        userId: userId as number,
        reminders: reminders
          .map((r) => parseReminder(r, now))
          .filter((r) => r !== null)
          .sort((a, b) => a.at - b.at)
          .slice(0, MAX_REMINDERS),
      };
    }
    case 'auth:google': {
      const { challenge } = message;
      if (typeof challenge !== 'string' || !/^[\w-]{43}$/.test(challenge)) return null;
      return { type: 'auth:google', challenge };
    }
    case 'file:save': {
      const { name, mimeType, base64 } = message;
      if (typeof name !== 'string' || typeof base64 !== 'string') return null;
      if (base64.length > MAX_FILE_CHARS || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) return null;
      return {
        type: 'file:save',
        // A plain file name: no folders, no leading dot
        name:
          name
            .replace(/[^\w.\- ]+/g, '_')
            .replace(/^[.\s]+/, '')
            .slice(-100) || 'download',
        mimeType:
          typeof mimeType === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(mimeType)
            ? mimeType
            : 'application/octet-stream',
        base64,
      };
    }
    case 'timer:set': {
      const { endsAt } = message;
      const title = text(message.title, 200);
      if (typeof endsAt !== 'number' || !Number.isInteger(endsAt) || !title) return null;
      if (endsAt <= now || endsAt > now + MAX_TIMER_MS) return null;
      return { type: 'timer:set', endsAt, title, body: text(message.body, 500) ?? '' };
    }
    default:
      return null;
  }
}

/** The login code in openpumta://auth?code=…, or null for any other link */
export const loginCodeFrom = (url: string | null): string | null =>
  url?.match(/^openpumta:\/\/auth\/?\?code=([\w.-]{1,4000})$/)?.[1] ?? null;

/** JavaScript that hands `message` to the page */
export const toPageScript = (message: AppMessage) =>
  `window.dispatchEvent(new CustomEvent('openpumta:native', { detail: ${JSON.stringify(message)} })); true;`;

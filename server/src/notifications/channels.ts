import { Expo, type ExpoPushMessage } from 'expo-server-sdk';
import { prisma } from '../../prisma/prismaClient.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import { appUrl, habitActionPath, ntfyServer } from './config.js';
import { sendTelegramReminder } from './telegramBot.js';
import { telegramConfigured, TelegramError } from './telegramApi.js';

/**
 * Every way a reminder can reach a user. Each channel renders the same ReminderMessage in its
 * own format, and a failure in one never stops the others.
 */
export type Channel = 'telegram' | 'ntfy' | 'push';

export const recipientSelect = {
  id: true,
  telegramChatId: true,
  ntfyTopic: true,
  expoPushToken: true,
  pushRemindersEnabled: true,
} as const;

export interface Recipient {
  id: number;
  telegramChatId: string | null;
  ntfyTopic: string | null;
  expoPushToken: string | null;
  pushRemindersEnabled: boolean;
}

export interface ReminderMessage {
  title: string;
  body: string;
  /** Page of the web app to open, e.g. "/habits" */
  path: string;
  /** Set for habit reminders, which get "Done" buttons */
  habit?: { id: number; date: string; badDayPlan: string | null };
}

/** "sent", or the error message for that channel */
export type DeliveryReport = Partial<Record<Channel, string>>;

export function activeChannels(user: Recipient): Channel[] {
  const channels: Channel[] = [];
  if (user.telegramChatId && telegramConfigured()) channels.push('telegram');
  if (user.ntfyTopic) channels.push('ntfy');
  if (user.expoPushToken && user.pushRemindersEnabled) channels.push('push');
  return channels;
}

async function updateUser(userId: number, data: { telegramChatId?: null; expoPushToken?: null }) {
  await prisma.user.update({ where: { id: userId }, data });
  await invalidate(userCacheKey(userId));
}

async function sendTelegram(user: Recipient, message: ReminderMessage) {
  try {
    await sendTelegramReminder(user.telegramChatId!, message);
  } catch (err) {
    // 403: the user blocked the bot or deleted the chat; stop sending there
    if (err instanceof TelegramError && err.code === 403) {
      await updateUser(user.id, { telegramChatId: null });
    }
    throw err;
  }
}

async function sendNtfy(user: Recipient, message: ReminderMessage) {
  const actions: Record<string, unknown>[] = [];
  if (message.habit) {
    const { id: habitId, date, badDayPlan } = message.habit;
    const action = (badDay: boolean) => ({
      action: 'http',
      method: 'POST',
      url: appUrl(habitActionPath({ userId: user.id, habitId, date, badDay })),
      clear: true,
    });
    actions.push({ ...action(false), label: 'Done' });
    if (badDayPlan) actions.push({ ...action(true), label: 'Did bad-day plan' });
  }
  actions.push({ action: 'view', label: 'Open', url: appUrl(message.path) });

  const token = process.env.NTFY_ACCESS_TOKEN;
  const res = await fetch(ntfyServer(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      topic: user.ntfyTopic,
      title: message.title,
      message: message.body,
      // 4 = high: sound, vibration and a pop-over on Android
      priority: 4,
      tags: [message.habit ? 'alarm_clock' : 'memo'],
      click: appUrl(message.path),
      actions,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`ntfy ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export interface AppNotification {
  /** Read by mobile-app/src/notifications.ts when the notification or a button is tapped */
  data: { path: string; donePath?: string; badDayPath?: string };
  /** Adds the action buttons; the app registers these categories */
  categoryId?: 'habit-reminder' | 'habit-reminder-bad-day';
}

/** What the Android app needs besides the text, for both pushed and on-device reminders */
export function appNotification(
  userId: number,
  message: ReminderMessage,
  remindAt?: Date,
): AppNotification {
  // Paths, not URLs: the app resolves them against the site its WebView shows
  if (!message.habit) return { data: { path: message.path } };

  const { id: habitId, date, badDayPlan } = message.habit;
  const donePath = habitActionPath({ userId, habitId, date, badDay: false }, remindAt);
  if (!badDayPlan) {
    return { data: { path: message.path, donePath }, categoryId: 'habit-reminder' };
  }
  const badDayPath = habitActionPath({ userId, habitId, date, badDay: true }, remindAt);
  return {
    data: { path: message.path, donePath, badDayPath },
    categoryId: 'habit-reminder-bad-day',
  };
}

const expo = new Expo();

async function sendPush(user: Recipient, message: ReminderMessage) {
  const token = user.expoPushToken!;
  if (!Expo.isExpoPushToken(token)) {
    await updateUser(user.id, { expoPushToken: null });
    throw new Error('Saved Expo push token is invalid; it has been cleared');
  }

  const push: ExpoPushMessage = {
    to: token,
    title: message.title,
    body: message.body,
    sound: 'default',
    priority: 'high',
    channelId: 'reminders',
    ...appNotification(user.id, message),
  };
  const [ticket] = await expo.sendPushNotificationsAsync([push]);
  if (ticket.status === 'error') {
    if (ticket.details?.error === 'DeviceNotRegistered') {
      await updateUser(user.id, { expoPushToken: null });
    }
    throw new Error(`Expo push: ${ticket.message}`);
  }
}

const senders: Record<Channel, (user: Recipient, message: ReminderMessage) => Promise<void>> = {
  telegram: sendTelegram,
  ntfy: sendNtfy,
  push: sendPush,
};

/** Send `message` on every channel the user has set up, or just `only` */
export async function notifyUser(
  user: Recipient,
  message: ReminderMessage,
  only?: Channel,
): Promise<DeliveryReport> {
  const channels = activeChannels(user).filter((c) => !only || c === only);
  const results = await Promise.allSettled(channels.map((c) => senders[c](user, message)));

  const report: DeliveryReport = {};
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      report[channels[i]] = 'sent';
    } else {
      const reason = (result.reason as Error)?.message ?? String(result.reason);
      report[channels[i]] = reason;
      console.error(`[notify] ${channels[i]} failed for user ${user.id}: ${reason}`);
    }
  });
  return report;
}

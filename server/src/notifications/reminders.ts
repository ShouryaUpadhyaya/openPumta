import { prisma } from '../../prisma/prismaClient.js';
import { Prisma } from '../../generated/prisma/client.js';
import { notifyUser, recipientSelect, type Recipient, type ReminderMessage } from './channels.js';
import { addDays, dayWindow, logicalDate, reminderInstant } from './time.js';

/**
 * Reminder scheduler. Once a minute it works out which reminders are due in each user's own
 * timezone, skips the ones whose habit is already ticked off (or review already written), and
 * sends the rest on every channel the user has set up.
 *
 * Each reminder fires at most once per day: a ReminderDelivery row is inserted before sending
 * and its unique key rejects a second insert, even from a second server instance.
 */

/** A reminder missed by up to this much (restart, slow tick) is still sent late */
const CATCH_UP_MS = 15 * 60_000;
const KEEP_DELIVERIES_DAYS = 14;

type Send = (user: Recipient, message: ReminderMessage) => Promise<unknown>;

/**
 * The day a reminder at `time` is due for right now, or null. Yesterday is checked too so a
 * reminder just before `startOfDay` (the end of yesterday) can still catch up after it.
 */
export function dueDate(time: string, now: Date, tz: string, startOfDay: string): string | null {
  const today = logicalDate(now, tz, startOfDay);
  for (const date of [today, addDays(today, -1)]) {
    const lag = now.getTime() - reminderInstant(date, time, tz, startOfDay).getTime();
    if (lag >= 0 && lag < CATCH_UP_MS) return date;
  }
  return null;
}

/** Record the delivery; false means it was already sent */
async function claim(userId: number, key: string, localDate: string): Promise<boolean> {
  try {
    await prisma.reminderDelivery.create({ data: { userId, key, localDate } });
    return true;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
    throw err;
  }
}

const candidateSelect = {
  ...recipientSelect,
  timezone: true,
  startOfDay: true,
  reviewReminderTime: true,
  habits: {
    where: { deleted: false, reminderTime: { not: null } },
    select: { id: true, name: true, reminderTime: true, badDayPlan: true },
  },
} as const;

type Candidate = Prisma.UserGetPayload<{ select: typeof candidateSelect }>;

async function remindUser(user: Candidate, now: Date, send: Send): Promise<number> {
  let sent = 0;

  if (user.reviewReminderTime) {
    // The review page files reviews by calendar date, so the review "day" starts at midnight
    const date = dueDate(user.reviewReminderTime, now, user.timezone, '00:00');
    if (date) {
      const review = await prisma.dailyRating.findUnique({
        where: { userId_date: { userId: user.id, date: new Date(`${date}T00:00:00Z`) } },
        select: { id: true },
      });
      if (!review && (await claim(user.id, 'review', date))) {
        await send(user, {
          title: 'Daily review',
          body: "Take two minutes to rate today and note what went well — you haven't reviewed it yet.",
          path: '/review',
        });
        sent++;
      }
    }
  }

  for (const habit of user.habits) {
    const date = dueDate(habit.reminderTime!, now, user.timezone, user.startOfDay);
    if (!date) continue;

    const { from, to } = dayWindow(date, user.timezone, user.startOfDay);
    const doneLog = await prisma.habitTimeLog.findFirst({
      where: { habitId: habit.id, deleted: false, startedAt: { gte: from, lt: to } },
      select: { id: true },
    });
    if (doneLog || !(await claim(user.id, `habit:${habit.id}`, date))) continue;

    await send(user, {
      title: `Time for ${habit.name}`,
      body: habit.badDayPlan
        ? `Not feeling it? Bad-day plan: ${habit.badDayPlan}`
        : "It's not ticked off yet today.",
      path: '/habits',
      habit: { id: habit.id, date, badDayPlan: habit.badDayPlan },
    });
    sent++;
  }

  return sent;
}

/** One pass of the scheduler. `send` is swappable for tests. */
export async function runDueReminders(now = new Date(), send: Send = notifyUser) {
  const users = await prisma.user.findMany({
    where: {
      deleted: false,
      AND: [
        {
          OR: [
            { telegramChatId: { not: null } },
            { ntfyTopic: { not: null } },
            { expoPushToken: { not: null }, pushRemindersEnabled: true },
          ],
        },
        {
          OR: [
            { reviewReminderTime: { not: null } },
            { habits: { some: { deleted: false, reminderTime: { not: null } } } },
          ],
        },
      ],
    },
    select: candidateSelect,
  });

  let sent = 0;
  for (const user of users) {
    try {
      sent += await remindUser(user, now, send);
    } catch (err) {
      console.error(`[reminders] failed for user ${user.id}:`, err);
    }
  }
  return { users: users.length, sent };
}

async function prune(now: Date) {
  await prisma.reminderDelivery.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - KEEP_DELIVERIES_DAYS * 86_400_000) } },
  });
  await prisma.telegramLinkCode.deleteMany({ where: { expiresAt: { lt: now } } });
}

export function startReminderScheduler() {
  let running = false;
  const tick = async () => {
    if (running) return; // a slow pass must not overlap the next one
    running = true;
    const now = new Date();
    try {
      await runDueReminders(now);
      if (now.getUTCMinutes() === 0) await prune(now);
    } catch (err) {
      console.error('[reminders] tick failed:', err);
    } finally {
      running = false;
    }
  };

  // Tick a second after each minute starts, so "21:30" goes out at 21:30:01
  const untilNextMinute = 60_000 - (Date.now() % 60_000) + 1_000;
  setTimeout(() => {
    void tick();
    setInterval(tick, 60_000);
  }, untilNextMinute);
  console.log('[reminders] scheduler started');
}

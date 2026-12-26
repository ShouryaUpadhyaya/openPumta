import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { runDueReminders, upcomingReminders } from '../notifications/reminders.js';
import { verifyHabitAction } from '../notifications/actionToken.js';
import type { Recipient, ReminderMessage } from '../notifications/channels.js';
import { completeHabit, habitsForDay, todayFor } from '../notifications/habits.js';
import { createTelegramLinkCode, handleTelegramUpdate } from '../notifications/telegramBot.js';

// Unique per run so a crashed run's leftovers never collide on the unique chat id
const chatId = 900_000_000 + Math.floor(Math.random() * 99_999_999);

async function createUser() {
  return prisma.user.create({
    data: {
      email: `reminders-test-${Date.now()}-${Math.random()}@example.com`,
      name: 'Reminder Tester',
      timezone: 'Asia/Kolkata',
      startOfDay: '05:00',
      reviewReminderTime: '21:30',
      ntfyTopic: `test-topic-${Date.now()}-${Math.random()}`,
      habits: {
        create: [
          { name: 'Gym', reminderTime: '07:00', badDayPlan: 'One pushup' },
          { name: 'Read', reminderTime: '21:30' },
          { name: 'Meditate' },
        ],
      },
    },
    include: { habits: true },
  });
}

type User = Awaited<ReturnType<typeof createUser>>;

describe('runDueReminders', () => {
  let user: User;
  let sent: { userId: number; message: ReminderMessage }[];
  const send = async (recipient: Recipient, message: ReminderMessage) => {
    sent.push({ userId: recipient.id, message });
  };
  const mine = () => sent.filter((s) => s.userId === user.id).map((s) => s.message);
  const habit = (name: string) => user.habits.find((h) => h.name === name)!;

  beforeEach(async () => {
    user = await createUser();
    sent = [];
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: user.id } });
  });

  it('sends a habit reminder at its local time, once', async () => {
    const at = new Date('2026-11-10T01:30:30Z'); // 07:00:30 IST

    await runDueReminders(at, send);
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({
      title: 'Time for Gym',
      path: '/habits',
      habit: { id: habit('Gym').id, date: '2026-11-10', badDayPlan: 'One pushup' },
    });
    expect(mine()[0].body).toContain('One pushup');

    // The next tick (and a restart replaying the same minute) must not send it again
    await runDueReminders(at, send);
    await runDueReminders(new Date('2026-11-10T01:31:30Z'), send);
    expect(mine()).toHaveLength(1);
  });

  it('skips habits that are already ticked off and still sends the review', async () => {
    const day = '2026-11-10';
    await completeHabit(user, habit('Read').id, day, { now: new Date('2026-11-10T15:00:00Z') });

    await runDueReminders(new Date('2026-11-10T16:00:30Z'), send); // 21:30:30 IST
    expect(mine().map((m) => m.title)).toEqual(['Daily review']);
    expect(mine()[0].path).toBe('/review');
  });

  it('logs a habit once when Done is tapped several times at once', async () => {
    const habitId = habit('Read').id;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => completeHabit(user, habitId, '2026-11-10')),
    );
    expect(results.filter((r) => r.status === 'done')).toHaveLength(1);
    expect(await prisma.habitTimeLog.count({ where: { habitId, deleted: false } })).toBe(1);
  });

  it('skips the review reminder once that day has a review', async () => {
    await prisma.dailyRating.create({
      data: { userId: user.id, rating: 4, date: new Date('2026-11-10T00:00:00Z') },
    });
    await runDueReminders(new Date('2026-11-10T16:00:30Z'), send);
    expect(mine().map((m) => m.title)).toEqual(['Time for Read']);
  });

  it('files a review reminder after midnight under the day that is ending', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { reviewReminderTime: '00:30' } });
    const at = new Date('2026-11-10T19:00:30Z'); // 00:30:30 IST on the 11th
    await prisma.dailyRating.create({
      data: { userId: user.id, rating: 4, date: new Date('2026-11-10T00:00:00Z') },
    });
    await runDueReminders(at, send);
    expect(mine()).toHaveLength(0);

    await prisma.dailyRating.deleteMany({ where: { userId: user.id } });
    await runDueReminders(at, send);
    expect(mine().map((m) => m.title)).toEqual(['Daily review']);
  });

  it('sends nothing to users without a channel', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { ntfyTopic: null } });
    await runDueReminders(new Date('2026-11-10T01:30:30Z'), send);
    expect(mine()).toHaveLength(0);
  });
});

describe('upcomingReminders', () => {
  let user: User;
  const now = new Date('2026-11-10T00:30:00Z'); // 06:00 IST, an hour into the logical day
  const ids = async (days = 2) => (await upcomingReminders(user.id, days, now)).map((r) => r.id);
  const habitId = (name: string) => user.habits.find((h) => h.name === name)!.id;

  beforeEach(async () => {
    user = await createUser();
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: user.id } });
  });

  it('lists every reminder in the window in time order, in the user timezone', async () => {
    const list = await upcomingReminders(user.id, 1, now);
    expect(list.map((r) => r.id).sort()).toEqual(
      [
        `habit:${habitId('Gym')}:2026-11-10`,
        `habit:${habitId('Read')}:2026-11-10`,
        'review:2026-11-10',
      ].sort(),
    );
    expect(list[0]).toMatchObject({
      at: '2026-11-10T01:30:00.000Z',
      title: 'Time for Gym',
      categoryId: 'habit-reminder-bad-day',
      data: { path: '/habits' },
    });
    expect(list.find((r) => r.id.startsWith('review'))).toMatchObject({
      at: '2026-11-10T16:00:00.000Z',
      data: { path: '/review' },
    });
  });

  it('leaves out what is already done, for that day only', async () => {
    await completeHabit(user, habitId('Read'), '2026-11-10', { now });
    await prisma.dailyRating.create({
      data: { userId: user.id, rating: 4, date: new Date('2026-11-10T00:00:00Z') },
    });

    const list = await ids();
    expect(list).toContain(`habit:${habitId('Gym')}:2026-11-10`);
    expect(list).not.toContain(`habit:${habitId('Read')}:2026-11-10`);
    expect(list).toContain(`habit:${habitId('Read')}:2026-11-11`);
    expect(list).not.toContain('review:2026-11-10');
    expect(list).toContain('review:2026-11-11');
  });

  it('plans a review reminder after midnight for the day that is ending', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { reviewReminderTime: '00:30' } });
    const list = await upcomingReminders(user.id, 1, now);
    expect(list.find((r) => r.id === 'review:2026-11-10')?.at).toBe('2026-11-10T19:00:00.000Z');
  });

  it('files a reminder before start of day under the logical day that is ending', async () => {
    await prisma.habit.update({ where: { id: habitId('Gym') }, data: { reminderTime: '01:00' } });
    const list = await upcomingReminders(user.id, 1, now);
    expect(list.find((r) => r.title === 'Time for Gym')).toMatchObject({
      id: `habit:${habitId('Gym')}:2026-11-10`,
      at: '2026-11-10T19:30:00.000Z', // 01:00 IST on the 11th
    });
  });

  it('gives buttons that still work 3 days after the last reminder of the week', async () => {
    const list = await upcomingReminders(user.id, 7, new Date());
    const last = list.filter((r) => r.data.donePath).at(-1)!;
    const token = last.data.donePath!.split('/').at(-1)!;
    expect(verifyHabitAction(token)).toMatchObject({ userId: user.id, badDay: false });

    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    expect(exp * 1000).toBeGreaterThanOrEqual(new Date(last.at).getTime() + 3 * 86_400_000 - 1000);
  });

  it('is empty when reminders on the phone are switched off', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { pushRemindersEnabled: false } });
    expect(await ids()).toEqual([]);
  });
});

describe('Telegram bot', () => {
  let user: User;
  let calls: { method: string; params: Record<string, unknown> }[];
  const call = async (method: string, params: Record<string, unknown>) => {
    calls.push({ method, params });
    return {};
  };
  const lastReply = () =>
    String(calls.filter((c) => c.method === 'sendMessage').at(-1)?.params.text ?? '');
  const say = (text: string) =>
    handleTelegramUpdate(
      { update_id: 1, message: { message_id: 1, chat: { id: chatId, type: 'private' }, text } },
      call,
    );
  const doneToday = async () =>
    (await habitsForDay(user, todayFor(user))).filter((h) => h.done).map((h) => h.name);

  beforeEach(async () => {
    user = await createUser();
    calls = [];
  });

  afterEach(async () => {
    await prisma.user.delete({ where: { id: user.id } });
  });

  it('asks unlinked chats to connect from Settings', async () => {
    await say('done gym');
    expect(lastReply()).toContain("isn't connected");
    expect(await doneToday()).toEqual([]);
  });

  it('links a chat with a single-use code', async () => {
    const { code } = await createTelegramLinkCode(user.id);
    await say(`/start ${code}`);

    const linked = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(linked.telegramChatId).toBe(String(chatId));
    expect(calls.some((c) => String(c.params.text).includes('Connected'))).toBe(true);

    // The code is gone; reusing it fails
    await say(`/start ${code}`);
    expect(lastReply()).toContain('expired');
  });

  it('rejects expired codes', async () => {
    const code = `expired-${Date.now()}`;
    await prisma.telegramLinkCode.create({
      data: { code, userId: user.id, expiresAt: new Date(Date.now() - 1000) },
    });
    await say(`/start ${code}`);
    expect(lastReply()).toContain('expired');
  });

  it('ticks habits off by name, several at once, and undoes them', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { telegramChatId: String(chatId) } });

    await say('done gym');
    expect(await doneToday()).toEqual(['Gym']);
    expect(lastReply()).toContain('<b>Gym</b> done');

    await say('done gym');
    expect(lastReply()).toContain('already done');

    await say('/done read and meditate');
    expect((await doneToday()).sort()).toEqual(['Gym', 'Meditate', 'Read']);
    expect(lastReply()).toContain('3/3 done today');

    await say('undo gym');
    expect((await doneToday()).sort()).toEqual(['Meditate', 'Read']);

    await say('done swimming');
    expect(lastReply()).toContain('No habit called "swimming"');
  });

  it('toggles a habit from the /habits list buttons', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { telegramChatId: String(chatId) } });
    const gym = user.habits.find((h) => h.name === 'Gym')!;
    const tap = () =>
      handleTelegramUpdate(
        {
          update_id: 2,
          callback_query: {
            id: 'cb',
            data: `t:${gym.id}:${todayFor(user)}`,
            message: { message_id: 5, chat: { id: chatId, type: 'private' } },
          },
        },
        call,
      );

    await tap();
    expect(await doneToday()).toEqual(['Gym']);
    expect(calls.find((c) => c.method === 'editMessageText')?.params.text).toContain('1/3 done');

    await tap();
    expect(await doneToday()).toEqual([]);
  });
});

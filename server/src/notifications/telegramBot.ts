import { randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from '../../prisma/prismaClient.js';
import { invalidate, userCacheKey } from '../utils/cache.js';
import type { ReminderMessage } from './channels.js';
import { appUrl } from './config.js';
import {
  completeHabit,
  habitsForDay,
  matchHabits,
  todayFor,
  uncompleteHabit,
  type DayOwner,
  type HabitStatus,
} from './habits.js';
import {
  callTelegram,
  escapeHtml,
  isPublicUrl,
  telegramConfigured,
  TelegramError,
  type InlineKeyboard,
  type TelegramMessage,
  type TelegramUpdate,
} from './telegramApi.js';
import { localDate } from './time.js';

/**
 * The reminder bot. Users link a chat from Settings (t.me/<bot>?start=<code>), then get
 * reminders there and can tick habits off by tapping a button or typing "done <habit>".
 */

type Call = (method: string, params: Record<string, unknown>) => Promise<unknown>;

const LINK_CODE_TTL_MS = 15 * 60_000;
const ALLOWED_UPDATES = ['message', 'callback_query'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const COMMANDS = [
  { command: 'habits', description: "Today's habits, tap to tick off" },
  { command: 'done', description: 'Tick off a habit, e.g. /done gym' },
  { command: 'undo', description: 'Untick a habit, e.g. /undo gym' },
  { command: 'review', description: "Today's daily review" },
  { command: 'unlink', description: 'Stop reminders in this chat' },
  { command: 'help', description: 'What I can do' },
];

const HELP = [
  '<b>OpenPumta reminders</b>',
  "I'll message you at the times you set for your habits and daily review.",
  '',
  '<code>done gym</code> — tick off a habit (several: <code>done gym, read</code>)',
  '<code>undo gym</code> — untick it',
  "/habits — today's habits, tap one to tick it off",
  "/review — whether today's review is done",
  '/unlink — stop messages to this chat',
].join('\n');

export async function createTelegramLinkCode(userId: number) {
  // 22 chars of [A-Za-z0-9_-], which is what a t.me start parameter allows
  const code = randomBytes(16).toString('base64url');
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);
  await prisma.telegramLinkCode.create({ data: { code, userId, expiresAt } });
  return { code, expiresAt };
}

const linkedUserSelect = {
  id: true,
  name: true,
  timezone: true,
  startOfDay: true,
  deleted: true,
} as const;

type LinkedUser = DayOwner & { name: string | null };

async function userForChat(chatId: number): Promise<LinkedUser | null> {
  const user = await prisma.user.findUnique({
    where: { telegramChatId: String(chatId) },
    select: linkedUserSelect,
  });
  return user && !user.deleted ? user : null;
}

const formatDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const openRow = (path: string): InlineKeyboard => {
  const url = appUrl(path);
  return isPublicUrl(url) ? [[{ text: 'Open OpenPumta', url }]] : [];
};

/** Buttons under a habit reminder: Done (+ bad-day plan) before, Undo after */
function reminderKeyboard(
  habit: { id: number; date: string; badDayPlan: string | null },
  done: boolean,
): InlineKeyboard {
  const ref = `${habit.id}:${habit.date}`;
  if (done) return [[{ text: '↩️ Undo', callback_data: `u:${ref}` }], ...openRow('/habits')];
  const row = [{ text: '✅ Done', callback_data: `d:${ref}` }];
  if (habit.badDayPlan) row.push({ text: '🪫 Did bad-day plan', callback_data: `b:${ref}` });
  return [row, ...openRow('/habits')];
}

export async function sendTelegramReminder(
  chatId: string,
  message: ReminderMessage,
  call: Call = callTelegram,
) {
  const keyboard = message.habit ? reminderKeyboard(message.habit, false) : openRow(message.path);
  await call('sendMessage', {
    chat_id: chatId,
    text: `<b>${escapeHtml(message.title)}</b>\n${escapeHtml(message.body)}`,
    parse_mode: 'HTML',
    ...(keyboard.length > 0 && { reply_markup: { inline_keyboard: keyboard } }),
  });
}

function renderDay(habits: HabitStatus[], date: string) {
  const doneCount = habits.filter((h) => h.done).length;
  const lines = habits.map(
    (h) =>
      `${h.done ? '✅' : '⬜'} ${escapeHtml(h.name)}` +
      (h.reminderTime && !h.done ? ` <i>· ${h.reminderTime}</i>` : ''),
  );
  return {
    text:
      `<b>Habits · ${formatDate(date)}</b> — ${doneCount}/${habits.length} done\n\n` +
      `${lines.join('\n')}\n\nTap a habit to tick it off or untick it.`,
    keyboard: habits.map((h) => [
      { text: `${h.done ? '✅' : '⬜'} ${h.name}`, callback_data: `t:${h.id}:${date}` },
    ]),
  };
}

const NO_HABITS = 'You have no habits yet. Add some in OpenPumta first.';

class Chat {
  constructor(
    private readonly call: Call,
    readonly chatId: number,
  ) {}

  reply(text: string, keyboard?: InlineKeyboard) {
    return this.call('sendMessage', {
      chat_id: this.chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(keyboard && keyboard.length > 0 && { reply_markup: { inline_keyboard: keyboard } }),
    });
  }

  async edit(messageId: number, text: string | null, keyboard: InlineKeyboard) {
    try {
      if (text === null) {
        await this.call('editMessageReplyMarkup', {
          chat_id: this.chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: keyboard },
        });
      } else {
        await this.call('editMessageText', {
          chat_id: this.chatId,
          message_id: messageId,
          text,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: keyboard },
        });
      }
    } catch (err) {
      // "message is not modified" and edits of very old messages are harmless
      if (!(err instanceof TelegramError)) throw err;
    }
  }

  async sendDay(user: LinkedUser) {
    const date = todayFor(user);
    const habits = await habitsForDay(user, date);
    if (habits.length === 0) return this.reply(NO_HABITS);
    const { text, keyboard } = renderDay(habits, date);
    return this.reply(text, keyboard);
  }
}

async function linkChat(chat: Chat, code: string, firstName?: string) {
  const link = await prisma.telegramLinkCode.findUnique({ where: { code } });
  if (!link || link.expiresAt < new Date()) {
    return chat.reply(
      'That link has expired or was already used. Open OpenPumta → Settings → Notifications and press "Connect Telegram" again.',
    );
  }

  const chatId = String(chat.chatId);
  // A chat belongs to one account: take it away from whoever had it before
  const previous = await prisma.user.findMany({
    where: { telegramChatId: chatId, NOT: { id: link.userId } },
    select: { id: true },
  });
  const [, , user] = await prisma.$transaction([
    prisma.telegramLinkCode.deleteMany({ where: { userId: link.userId } }),
    prisma.user.updateMany({
      where: { telegramChatId: chatId, NOT: { id: link.userId } },
      data: { telegramChatId: null },
    }),
    prisma.user.update({
      where: { id: link.userId },
      data: { telegramChatId: chatId },
      select: linkedUserSelect,
    }),
  ]);
  await invalidate(...[link.userId, ...previous.map((p) => p.id)].map(userCacheKey));

  const name = user.name ?? firstName;
  await chat.reply(`🎉 Connected${name ? `, ${escapeHtml(name)}` : ''}!\n\n${HELP}`);
  return chat.sendDay(user);
}

/**
 * Split "gym, read and meditate" into habits, unless the whole phrase names exactly one habit
 * (so a habit called "Read and write" still works). A phrase like "read and meditate" contains
 * two habit names and would otherwise come back as one ambiguous match.
 */
function resolveNames(habits: HabitStatus[], phrase: string) {
  const whole = matchHabits(habits, phrase);
  const parts =
    whole.length !== 1 && /,|&|\+|\band\b/i.test(phrase)
      ? phrase
          .split(/,|&|\+|\band\b/i)
          .map((p) => p.trim())
          .filter(Boolean)
      : [phrase];

  const matched: HabitStatus[] = [];
  const ambiguous: { query: string; options: HabitStatus[] }[] = [];
  const unknown: string[] = [];
  for (const part of parts) {
    const hits = parts.length === 1 ? whole : matchHabits(habits, part);
    if (hits.length === 1) matched.push(hits[0]);
    else if (hits.length > 1) ambiguous.push({ query: part, options: hits });
    else unknown.push(part);
  }
  return { matched, ambiguous, unknown };
}

async function markByName(chat: Chat, user: LinkedUser, phrase: string, undo: boolean) {
  const date = todayFor(user);
  const habits = await habitsForDay(user, date);
  if (habits.length === 0) return chat.reply(NO_HABITS);

  const query = phrase.replace(/^(with|the|my)\s+/i, '').trim();
  if (!query) {
    const { text, keyboard } = renderDay(habits, date);
    return chat.reply(
      `Which habit? Send <code>${undo ? 'undo' : 'done'} habit name</code>, or tap one.\n\n${text}`,
      keyboard,
    );
  }

  const { matched, ambiguous, unknown } = resolveNames(habits, query);
  const lines: string[] = [];
  const done = new Set(habits.filter((h) => h.done).map((h) => h.id));

  for (const habit of matched) {
    const result = undo
      ? await uncompleteHabit(user, habit.id, date)
      : await completeHabit(user, habit.id, date);
    const name = `<b>${escapeHtml(habit.name)}</b>`;
    if (result.status === 'done') {
      done.add(habit.id);
      lines.push(`✅ ${name} done`);
    } else if (result.status === 'already-done') lines.push(`👍 ${name} was already done`);
    else if (result.status === 'undone') {
      done.delete(habit.id);
      lines.push(`↩️ ${name} unticked`);
    } else if (result.status === 'not-done') lines.push(`${name} wasn't ticked today`);
  }

  const keyboard: InlineKeyboard = [];
  for (const { query: q, options } of ambiguous) {
    lines.push(
      `🤔 "${escapeHtml(q)}" could be ${options.map((o) => `<b>${escapeHtml(o.name)}</b>`).join(' or ')} — tap one:`,
    );
    keyboard.push(
      options.map((o) => ({ text: o.name, callback_data: `${undo ? 'u' : 'd'}:${o.id}:${date}` })),
    );
  }
  if (unknown.length > 0) {
    lines.push(
      `❓ No habit called ${unknown.map((u) => `"${escapeHtml(u)}"`).join(', ')}. Your habits: ${habits
        .map((h) => escapeHtml(h.name))
        .join(', ')}`,
    );
  }
  if (matched.length > 0) lines.push(`\n${done.size}/${habits.length} done today`);
  return chat.reply(lines.join('\n'), keyboard);
}

async function sendReviewStatus(chat: Chat, user: LinkedUser) {
  // The review page files reviews under the calendar date, not the logical day
  const date = localDate(new Date(), user.timezone);
  const review = await prisma.dailyRating.findUnique({
    where: { userId_date: { userId: user.id, date: new Date(`${date}T00:00:00Z`) } },
    select: { rating: true },
  });
  const text = review
    ? `✅ You've written today's review${review.rating > 0 ? ` (rated ${review.rating}/5)` : ''}.`
    : "📝 You haven't done today's review yet.";
  return chat.reply(text, openRow('/review'));
}

type Command = 'start' | 'help' | 'habits' | 'done' | 'undo' | 'review' | 'unlink';

const COMMAND_WORDS: Record<string, Command> = {
  start: 'start',
  help: 'help',
  habits: 'habits',
  today: 'habits',
  list: 'habits',
  done: 'done',
  did: 'done',
  finished: 'done',
  completed: 'done',
  undo: 'undo',
  review: 'review',
  unlink: 'unlink',
  stop: 'unlink',
};

/** "/done@Bot gym", "done gym", "Done: gym" → { command: 'done', arg: 'gym' } */
export function parseCommand(text: string): { command: Command; arg: string } | null {
  // Plain whitespace is tried first so a /start code that begins with "-" keeps it
  const m = text.trim().match(/^(\/)?([a-z]+)(?:@\w+)?(?:(?:\s+|\s*[:,-]\s*)([\s\S]*))?$/i);
  if (!m) return null;
  const [, slash, word, rest = ''] = m;
  const command = COMMAND_WORDS[word.toLowerCase()];
  if (!command) return null;
  const arg = rest.trim();
  // Without a slash, only "done x"/"undo x" or a lone command word count; "today was great" doesn't
  if (!slash && arg && command !== 'done' && command !== 'undo') return null;
  return { command, arg };
}

async function handleMessage(call: Call, message: TelegramMessage) {
  if (!message.text) return;
  const chat = new Chat(call, message.chat.id);
  if (message.chat.type !== 'private') {
    if (message.text.startsWith('/start')) await chat.reply('Please message me in a private chat.');
    return;
  }

  const parsed = parseCommand(message.text);
  if (parsed?.command === 'start' && parsed.arg) {
    return linkChat(chat, parsed.arg, message.from?.first_name);
  }

  const user = await userForChat(message.chat.id);
  if (!user) {
    return chat.reply(
      "👋 This chat isn't connected to an OpenPumta account yet.\n\nOpen OpenPumta → <b>Settings → Notifications</b> and press <b>Connect Telegram</b>.",
    );
  }

  switch (parsed?.command) {
    case 'start':
    case 'help':
      return chat.reply(HELP);
    case 'habits':
      return chat.sendDay(user);
    case 'done':
      return markByName(chat, user, parsed.arg, false);
    case 'undo':
      return markByName(chat, user, parsed.arg, true);
    case 'review':
      return sendReviewStatus(chat, user);
    case 'unlink':
      await prisma.user.update({ where: { id: user.id }, data: { telegramChatId: null } });
      await invalidate(userCacheKey(user.id));
      return chat.reply('Disconnected. You can reconnect any time from Settings → Notifications.');
    default:
      return chat.reply(
        'Try <code>done habit name</code> or /habits. Send /help for everything I can do.',
      );
  }
}

async function handleCallback(call: Call, query: NonNullable<TelegramUpdate['callback_query']>) {
  const answer = (text: string) =>
    call('answerCallbackQuery', { callback_query_id: query.id, text }).catch(() => {});

  const message = query.message;
  const [kind, idStr, date] = (query.data ?? '').split(':');
  const habitId = Number(idStr);
  if (!message || !habitId || !DATE.test(date ?? ''))
    return answer('That button is no longer valid.');

  const chat = new Chat(call, message.chat.id);
  const user = await userForChat(message.chat.id);
  if (!user) return answer("This chat isn't connected to OpenPumta any more.");

  if (kind === 't') {
    const habits = await habitsForDay(user, date);
    const habit = habits.find((h) => h.id === habitId);
    if (!habit) return answer('That habit no longer exists.');
    const result = habit.done
      ? await uncompleteHabit(user, habitId, date)
      : await completeHabit(user, habitId, date);
    await answer(result.status === 'done' ? `✅ ${habit.name} done` : `↩️ ${habit.name} unticked`);
    const { text, keyboard } = renderDay(await habitsForDay(user, date), date);
    return chat.edit(message.message_id, text, keyboard);
  }

  if (kind === 'd' || kind === 'b' || kind === 'u') {
    const result =
      kind === 'u'
        ? await uncompleteHabit(user, habitId, date)
        : await completeHabit(user, habitId, date, { badDay: kind === 'b' });
    if (result.status === 'not-found') return answer('That habit no longer exists.');

    const name = result.habit.name;
    await answer(
      {
        done: `✅ ${name} done`,
        'already-done': `👍 ${name} was already done`,
        undone: `↩️ ${name} unticked`,
        'not-done': `${name} wasn't ticked`,
      }[result.status],
    );
    const habit = await prisma.habit.findUnique({
      where: { id: habitId },
      select: { badDayPlan: true },
    });
    const done = result.status === 'done' || result.status === 'already-done';
    return chat.edit(
      message.message_id,
      null,
      reminderKeyboard({ id: habitId, date, badDayPlan: habit?.badDayPlan ?? null }, done),
    );
  }

  return answer('That button is no longer valid.');
}

export async function handleTelegramUpdate(update: TelegramUpdate, call: Call = callTelegram) {
  if (update.message) return handleMessage(call, update.message);
  if (update.callback_query) return handleCallback(call, update.callback_query);
}

/** Constant-time check of the X-Telegram-Bot-Api-Secret-Token header on webhook calls */
export function isValidWebhookSecret(given: string | undefined): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function pollForever() {
  let offset = 0;
  for (;;) {
    try {
      const updates = await callTelegram<TelegramUpdate[]>(
        'getUpdates',
        { offset, timeout: 50, allowed_updates: ALLOWED_UPDATES },
        60_000,
      );
      for (const update of updates) {
        offset = update.update_id + 1;
        await handleTelegramUpdate(update).catch((err) =>
          console.error('[telegram] update failed:', err),
        );
      }
    } catch (err) {
      const conflict = err instanceof TelegramError && err.code === 409;
      console.error(
        `[telegram] getUpdates failed${conflict ? ' (another process is using this bot token)' : ''}:`,
        (err as Error).message,
      );
      await new Promise((resolve) => setTimeout(resolve, conflict ? 30_000 : 5_000));
    }
  }
}

/**
 * Receive updates by webhook when TELEGRAM_WEBHOOK_SECRET is set (production, needs a public
 * https URL), otherwise by long polling (local dev, no public URL needed).
 */
export async function startTelegramBot() {
  if (!telegramConfigured()) {
    console.log('[telegram] TELEGRAM_BOT_TOKEN not set; Telegram reminders are off');
    return;
  }
  try {
    await callTelegram('setMyCommands', { commands: COMMANDS });
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (secret) {
      const url = appUrl('/api/telegram/webhook');
      await callTelegram('setWebhook', {
        url,
        secret_token: secret,
        allowed_updates: ALLOWED_UPDATES,
      });
      console.log(`[telegram] webhook set to ${url}`);
      return;
    }
    await callTelegram('deleteWebhook');
  } catch (err) {
    console.error('[telegram] setup failed:', (err as Error).message);
    if (process.env.TELEGRAM_WEBHOOK_SECRET) return;
  }
  console.log('[telegram] polling for updates');
  void pollForever();
}

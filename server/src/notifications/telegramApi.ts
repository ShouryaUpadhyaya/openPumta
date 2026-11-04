/**
 * Minimal Telegram Bot API client (https://core.telegram.org/bots/api). Only the handful of
 * methods the reminder bot uses, called with plain fetch.
 */

export const telegramConfigured = () => Boolean(process.env.TELEGRAM_BOT_TOKEN);

export class TelegramError extends Error {
  constructor(
    readonly code: number,
    description: string,
  ) {
    super(`Telegram API ${code}: ${description}`);
  }
}

export async function callTelegram<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = 15_000,
): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set');

  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json()) as {
    ok: boolean;
    result: T;
    error_code?: number;
    description?: string;
  };
  if (!body.ok)
    throw new TelegramError(body.error_code ?? res.status, body.description ?? 'unknown');
  return body.result;
}

let botUsername: string | null = null;

/** The bot's @username, needed to build t.me deep links. Cached after the first lookup. */
export async function getBotUsername(): Promise<string | null> {
  if (botUsername || !telegramConfigured()) return botUsername;
  try {
    const me = await callTelegram<{ username: string }>('getMe');
    botUsername = me.username;
  } catch (err) {
    console.error('[telegram] getMe failed:', (err as Error).message);
  }
  return botUsername;
}

export type InlineButton = { text: string; callback_data: string } | { text: string; url: string };
export type InlineKeyboard = InlineButton[][];

export interface TelegramChat {
  id: number;
  type: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: TelegramChat;
  from?: { first_name?: string };
  text?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: {
    id: string;
    data?: string;
    message?: TelegramMessage;
  };
}

/** Escape text for parse_mode HTML */
export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Telegram rejects inline-keyboard URL buttons that point at localhost or plain http,
 * so link buttons are only added when the app has a public https address.
 */
export const isPublicUrl = (url: string) =>
  /^https:\/\//.test(url) && !/^https:\/\/(localhost|127\.|10\.|192\.168\.)/.test(url);

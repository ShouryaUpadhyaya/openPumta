import { describe, expect, it } from 'vitest';
import { loginCodeFrom, MAX_REMINDERS, parseWebMessage, toPageScript } from './bridge';
import { isAppUrl } from './config';

const ORIGIN = 'https://openpumta.com';
const NOW = Date.parse('2026-11-10T00:00:00Z');
const parse = (message: unknown, url = ORIGIN) =>
  parseWebMessage(typeof message === 'string' ? message : JSON.stringify(message), url, NOW);

const reminder = (overrides: object = {}) => ({
  id: 'habit:12:2026-11-10',
  at: '2026-11-10T01:30:00.000Z',
  title: 'Time for Gym',
  body: 'Not yet ticked off',
  categoryId: 'habit-reminder',
  data: { path: '/habits', donePath: '/api/notifications/action/a.b-c_d.e' },
  ...overrides,
});
const parseOne = (overrides: object) => {
  const message = parse({ type: 'reminders:replace', userId: 1, reminders: [reminder(overrides)] });
  return message?.type === 'reminders:replace' ? message.reminders[0] : undefined;
};

describe('isAppUrl', () => {
  it('accepts only our own origin', () => {
    for (const url of [ORIGIN, `${ORIGIN}/`, `${ORIGIN}/habits?a=1`, `${ORIGIN}#x`]) {
      expect(isAppUrl(url)).toBe(true);
    }
    for (const url of [
      'https://openpumta.com.evil.com/',
      'https://openpumta.com@evil.com/',
      'https://openpumta.com:8443/',
      'http://openpumta.com/',
      'https://evil.com/https://openpumta.com/',
      'null',
      'about:blank',
      '',
    ]) {
      expect(isAppUrl(url)).toBe(false);
    }
  });
});

describe('parseWebMessage', () => {
  it('ignores messages from any other origin', () => {
    expect(parse({ type: 'hello' })).toEqual({ type: 'hello' });
    expect(parse({ type: 'hello' }, 'https://evil.com')).toBeNull();
    expect(parse({ type: 'hello' }, 'null')).toBeNull();
  });

  it('ignores anything it does not know', () => {
    for (const bad of ['not json', 'null', '1', '[]', { type: 'eval', code: '1' }, {}]) {
      expect(parse(bad)).toBeNull();
    }
    expect(parse({ type: 'hello', extra: 1 })).toEqual({ type: 'hello' });
  });

  it('reads a list of reminders', () => {
    expect(parse({ type: 'reminders:replace', userId: 7, reminders: [reminder()] })).toEqual({
      type: 'reminders:replace',
      userId: 7,
      reminders: [{ ...reminder(), at: Date.parse('2026-11-10T01:30:00.000Z') }],
    });
    expect(parse({ type: 'reminders:replace', userId: '7', reminders: [] })).toBeNull();
    expect(parse({ type: 'reminders:replace', userId: 7 })).toBeNull();
  });

  it('drops reminders that are malformed, past, too far ahead or lead to another site', () => {
    for (const bad of [
      { id: 'a b' },
      { id: 5 },
      { at: 'soon' },
      { at: '2026-11-09T23:59:00Z' },
      { at: '2027-11-10T00:00:00Z' },
      { title: ' ' },
      { data: null },
      { data: { path: 'https://evil.com' } },
      { data: { path: '//evil.com' } },
      { data: { path: '/\\evil.com' } },
      { data: { path: 'javascript:alert(1)' } },
    ]) {
      expect(parseOne(bad)).toBeUndefined();
    }
  });

  it('only keeps buttons that call the notification action endpoint', () => {
    const { data, categoryId } = parseOne({ data: { path: '/habits', donePath: '/api/users/1' } })!;
    expect(data).toEqual({ path: '/habits' });
    expect(categoryId).toBeUndefined();
    expect(parseOne({ categoryId: 'habit-reminder-bad-day' })!.categoryId).toBe('habit-reminder');
    expect(parseOne({ title: 'x'.repeat(5000) })!.title).toHaveLength(200);
  });

  it('reads a timer alert and rejects impossible ones', () => {
    const alert = { type: 'timer:set', endsAt: NOW + 60_000, title: 'Break over', body: 'Go' };
    expect(parse(alert)).toEqual(alert);
    for (const endsAt of [NOW, NOW + 0.5, NOW + 2 * 86_400_000, '5', null]) {
      expect(parse({ ...alert, endsAt })).toBeNull();
    }
    expect(parse({ ...alert, title: undefined })).toBeNull();
  });

  it('cleans up the name of a file to save', () => {
    const file = {
      type: 'file:save',
      name: 'a.json',
      mimeType: 'application/json',
      base64: 'e30=',
    };
    expect(parse(file)).toEqual(file);
    expect(parse({ ...file, name: '../../x/evil.json' })).toMatchObject({
      name: '_.._x_evil.json',
    });
    expect(parse({ ...file, name: '..' })).toMatchObject({ name: 'download' });
    expect(parse({ ...file, mimeType: 'x; y' })).toMatchObject({
      mimeType: 'application/octet-stream',
    });
    expect(parse({ ...file, base64: '<html>' })).toBeNull();
  });

  it('starts a sign-in only with a proper challenge', () => {
    const message = { type: 'auth:google', challenge: 'a-_'.repeat(14) + 'b' };
    expect(parse(message)).toEqual(message);
    for (const challenge of ['', 'short', `${'a'.repeat(42)}&`, 'a'.repeat(44), 5]) {
      expect(parse({ ...message, challenge })).toBeNull();
    }
  });

  it('keeps the soonest reminders when there are too many', () => {
    const reminders = Array.from({ length: MAX_REMINDERS + 50 }, (_, i) =>
      reminder({ id: `r:${i}`, at: new Date(NOW + (1000 - i) * 60_000).toISOString() }),
    );
    const message = parse({ type: 'reminders:replace', userId: 1, reminders });
    const kept = message?.type === 'reminders:replace' ? message.reminders : [];
    expect(kept).toHaveLength(MAX_REMINDERS);
    expect(kept[0].id).toBe(`r:${MAX_REMINDERS + 49}`);
  });
});

it('finds the login code in the link that ends a sign-in', () => {
  expect(loginCodeFrom('openpumta://auth?code=aa.b-b.c_c')).toBe('aa.b-b.c_c');
  for (const url of [
    null,
    'openpumta://auth?error=cancelled',
    'openpumta://auth?code=',
    'openpumta://other?code=x',
    'https://openpumta.com/auth?code=x',
    'openpumta://auth?code=x&next=y',
  ]) {
    expect(loginCodeFrom(url)).toBeNull();
  }
});

it('sends messages to the page as data, not code', () => {
  const path = "/x'); alert(1); //";
  let received: unknown;
  const window = { dispatchEvent: (e: { detail: unknown }) => (received = e.detail) };
  class CustomEvent {
    detail: unknown;
    constructor(_: string, init: { detail: unknown }) {
      this.detail = init.detail;
    }
  }
  new Function('window', 'CustomEvent', toPageScript({ type: 'open', path }))(window, CustomEvent);
  expect(received).toEqual({ type: 'open', path });
});

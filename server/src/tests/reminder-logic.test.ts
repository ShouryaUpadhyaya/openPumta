import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import {
  addDays,
  dayWindow,
  isValidHHMM,
  isValidTimeZone,
  logicalDate,
  reminderInstant,
  zonedTime,
} from '../notifications/time.js';
import { dueDate } from '../notifications/reminders.js';
import { matchHabits } from '../notifications/habits.js';
import { parseCommand } from '../notifications/telegramBot.js';
import { signHabitAction, verifyHabitAction } from '../notifications/actionToken.js';

const iso = (d: Date) => d.toISOString();

describe('time helpers', () => {
  it('converts local wall time to UTC, including half-hour offsets', () => {
    expect(iso(zonedTime('2026-11-10', '21:30', 'Asia/Kolkata'))).toBe('2026-11-10T16:00:00.000Z');
    expect(iso(zonedTime('2026-11-10', '00:00', 'UTC'))).toBe('2026-11-10T00:00:00.000Z');
  });

  it('follows DST switches', () => {
    // US clocks spring forward on 2026-03-08 and fall back on 2026-11-01
    expect(iso(zonedTime('2026-03-07', '09:00', 'America/New_York'))).toBe(
      '2026-03-07T14:00:00.000Z',
    );
    expect(iso(zonedTime('2026-03-08', '09:00', 'America/New_York'))).toBe(
      '2026-03-08T13:00:00.000Z',
    );
    expect(iso(zonedTime('2026-10-31', '09:00', 'America/New_York'))).toBe(
      '2026-10-31T13:00:00.000Z',
    );
    expect(iso(zonedTime('2026-11-01', '09:00', 'America/New_York'))).toBe(
      '2026-11-01T14:00:00.000Z',
    );
    // Southern hemisphere: NZ is on daylight time (UTC+13) in November
    expect(iso(zonedTime('2026-11-10', '08:00', 'Pacific/Auckland'))).toBe(
      '2026-11-09T19:00:00.000Z',
    );
  });

  it('does calendar arithmetic across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('keeps the small hours on the previous logical day', () => {
    // 03:30 IST on the 11th is before a 05:00 start of day, so it is still the 10th
    expect(logicalDate(new Date('2026-11-10T22:00:00Z'), 'Asia/Kolkata', '05:00')).toBe(
      '2026-11-10',
    );
    expect(logicalDate(new Date('2026-11-11T00:00:00Z'), 'Asia/Kolkata', '05:00')).toBe(
      '2026-11-11',
    );
    expect(logicalDate(new Date('2026-11-10T22:00:00Z'), 'Asia/Kolkata', '00:00')).toBe(
      '2026-11-11',
    );
  });

  it('builds a logical day window from start of day to start of day', () => {
    const { from, to } = dayWindow('2026-11-10', 'Asia/Kolkata', '05:00');
    expect(iso(from)).toBe('2026-11-09T23:30:00.000Z');
    expect(iso(to)).toBe('2026-11-10T23:30:00.000Z');
  });

  it('places reminders before start of day at the end of the logical day', () => {
    expect(iso(reminderInstant('2026-11-10', '02:00', 'Asia/Kolkata', '05:00'))).toBe(
      '2026-11-10T20:30:00.000Z', // 02:00 IST on the 11th
    );
    expect(iso(reminderInstant('2026-11-10', '07:00', 'Asia/Kolkata', '05:00'))).toBe(
      '2026-11-10T01:30:00.000Z',
    );
  });

  it('validates input', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidHHMM('21:30')).toBe(true);
    expect(isValidHHMM('24:00')).toBe(false);
    expect(isValidHHMM('9:30')).toBe(false);
  });
});

describe('dueDate', () => {
  const tz = 'Asia/Kolkata';

  it('is due from the reminder time until the catch-up window closes', () => {
    expect(dueDate('21:30', new Date('2026-11-10T15:59:00Z'), tz, '05:00')).toBeNull();
    expect(dueDate('21:30', new Date('2026-11-10T16:00:30Z'), tz, '05:00')).toBe('2026-11-10');
    expect(dueDate('21:30', new Date('2026-11-10T16:14:00Z'), tz, '05:00')).toBe('2026-11-10');
    expect(dueDate('21:30', new Date('2026-11-10T16:20:00Z'), tz, '05:00')).toBeNull();
  });

  it('still catches a reminder just before start of day after the day rolls over', () => {
    // 04:55 reminder, checked at 05:02 IST on the 11th: it belonged to the 10th
    expect(dueDate('04:55', new Date('2026-11-10T23:32:00Z'), tz, '05:00')).toBe('2026-11-10');
  });
});

describe('matchHabits', () => {
  const habits = [
    { name: 'Gym' },
    { name: 'Read 30 minutes' },
    { name: 'Meditate' },
    { name: 'Reading notes' },
  ];
  const names = (q: string) => matchHabits(habits, q).map((h) => h.name);

  it('matches exact names ignoring case and punctuation', () => {
    expect(names('gym')).toEqual(['Gym']);
    expect(names('GYM!')).toEqual(['Gym']);
  });

  it('returns every candidate when a prefix is ambiguous', () => {
    expect(names('read')).toEqual(['Read 30 minutes', 'Reading notes']);
    expect(names('read 30')).toEqual(['Read 30 minutes']);
  });

  it('matches a word inside the name and forgives small typos', () => {
    expect(names('notes')).toEqual(['Reading notes']);
    expect(names('meditaton')).toEqual(['Meditate']);
  });

  it('returns nothing for unknown habits', () => {
    expect(names('swim')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });
});

describe('parseCommand', () => {
  it('understands slash commands, plain verbs and bot mentions', () => {
    expect(parseCommand('/done gym')).toEqual({ command: 'done', arg: 'gym' });
    expect(parseCommand('done gym, read')).toEqual({ command: 'done', arg: 'gym, read' });
    expect(parseCommand('Done: gym')).toEqual({ command: 'done', arg: 'gym' });
    expect(parseCommand('/done@OpenPumtaBot read')).toEqual({ command: 'done', arg: 'read' });
    expect(parseCommand('undo gym')).toEqual({ command: 'undo', arg: 'gym' });
    expect(parseCommand('/habits')).toEqual({ command: 'habits', arg: '' });
    expect(parseCommand('today')).toEqual({ command: 'habits', arg: '' });
  });

  it('keeps a start code that begins with a dash', () => {
    expect(parseCommand('/start -abc_123')).toEqual({ command: 'start', arg: '-abc_123' });
  });

  it('ignores ordinary sentences', () => {
    expect(parseCommand('today was great')).toBeNull();
    expect(parseCommand('hello there')).toBeNull();
  });
});

describe('habit action tokens', () => {
  const action = { userId: 7, habitId: 42, date: '2026-11-10', badDay: true };

  it('round-trips', () => {
    expect(verifyHabitAction(signHabitAction(action))).toEqual(action);
  });

  it('rejects tampered tokens', () => {
    const token = signHabitAction(action);
    const [header, , signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 1, h: 42, d: '2026-11-10', b: 0 })).toString(
      'base64url',
    );
    expect(() => verifyHabitAction(`${header}.${forged}.${signature}`)).toThrow();
  });

  it('cannot be swapped with a login token in either direction', () => {
    const secret = process.env.JWT_SECRET || 'secret';
    const loginToken = jwt.sign({ id: 7 }, secret, { expiresIn: '7d' });
    expect(() => verifyHabitAction(loginToken)).toThrow();
    expect(() => jwt.verify(signHabitAction(action), secret)).toThrow();
  });
});

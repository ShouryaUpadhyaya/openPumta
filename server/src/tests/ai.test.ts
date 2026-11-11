import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { chat, getWeeklyReport } from '../controllers/ai.controller.js';
import { computeMetrics } from '../ai/engine.js';
import { call, createUser, removeUser } from './helpers.js';

describe('AI metrics', () => {
  it('ignores journal-only reviews (rating 0) in the mood average', () => {
    const today = new Date(2026, 2, 10, 12);
    const day = (d: number, rating: number) => ({ date: new Date(Date.UTC(2026, 2, d)), rating });
    const { mood, burnoutRisk } = computeMetrics(
      {
        subjectLogs: [],
        subjects: [],
        habits: [],
        habitLogs: [],
        dailyRatings: [day(10, 4), day(9, 0), day(8, 0)],
      },
      today,
    );
    expect(mood).toMatchObject({ avgThisWeek: 4, daysRated: 1 });
    expect(burnoutRisk.reasons).toEqual([]);
  });
});

describe('AI endpoints', () => {
  let userId: number;

  beforeEach(async () => {
    userId = (await createUser()).id;
    vi.stubEnv('GROQ_API_KEY', 'test-key');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await removeUser(userId);
  });

  it('answers 503 when no API key is configured', async () => {
    vi.stubEnv('GROQ_API_KEY', '');
    await expect(call(getWeeklyReport, userId)).rejects.toMatchObject({ statusCode: 503 });
  });

  it('answers 502 without passing on the provider error', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    vi.stubGlobal('fetch', async () => new Response('org_secret over quota', { status: 429 }));
    const error: any = await call(getWeeklyReport, userId).catch((e) => e);
    expect(error.statusCode).toBe(502);
    expect(error.message).not.toContain('org_secret');
  });

  it.each([{ message: 'hi', history: 'x' }, { message: 'hi', history: [null] }, { message: 5 }])(
    'rejects the malformed chat body %j',
    async (body) => {
      await expect(call(chat, userId, { body })).rejects.toMatchObject({ statusCode: 400 });
    },
  );
});

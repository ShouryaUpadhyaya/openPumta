import express from 'express';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import passport from '../config/passport.js';
import aiRoute from '../routes/ai.route.js';
import { errorHandler } from '../middlewares/error.middleware.js';
import { AIProvider, AIProviderError } from '../ai/providers/aiProvider.js';
import { GroqProvider } from '../ai/providers/groq.provider.js';
import { REVIEW_SUMMARY_PROMPT_VERSION } from '../ai/prompts/reviewSummary.prompt.js';
import {
  validateReviewSummaryRequest,
  validateReviewSummaryOutput,
} from '../ai/validators/reviewSummary.validator.js';
import { generateDailyReviewSummary } from '../ai/services/reviewSummary.service.js';

function createMockProvider(contentOrError: string | Error): AIProvider {
  return {
    name: 'mock-provider',
    async generate() {
      if (contentOrError instanceof Error) {
        throw contentOrError;
      }
      return {
        content: contentOrError,
        metadata: {
          provider: 'mock-provider',
          model: 'mock-model',
          usage: { promptTokens: 50, completionTokens: 25, totalTokens: 75 },
        },
      };
    },
  };
}

describe('AI Daily Review Summary', () => {
  let userA: { id: number };
  let userB: { id: number };

  const normalDate = '2026-12-10';
  const emptyDate = '2026-12-11';
  const multiPartDate = '2026-12-12';

  beforeAll(async () => {
    const suffix = Date.now();
    userA = await prisma.user.create({
      data: { email: `ai-summary-a-${suffix}@example.com`, name: 'User A' },
      select: { id: true },
    });
    userB = await prisma.user.create({
      data: { email: `ai-summary-b-${suffix}@example.com`, name: 'User B' },
      select: { id: true },
    });

    await prisma.dailyRating.create({
      data: {
        userId: userA.id,
        date: new Date(`${normalDate}T00:00:00.000Z`),
        rating: 4,
        content: {
          journal: 'Solved two graph problems and reviewed Docker networking cleanly.',
          customQuestions: [],
        },
      },
    });

    await prisma.dailyRating.create({
      data: {
        userId: userA.id,
        date: new Date(`${emptyDate}T00:00:00.000Z`),
        rating: 3,
        description: 'Seeded rating',
        content: {
          journal: '   ',
          customQuestions: [{ id: '1', question: 'Win?', answer: '' }],
        },
      },
    });

    await prisma.dailyRating.create({
      data: {
        userId: userA.id,
        date: new Date(`${multiPartDate}T00:00:00.000Z`),
        rating: 5,
        description: 'Legacy evening reflection note.',
        content: {
          journal: 'Deep focus morning on backend architecture and testing.',
          customQuestions: [
            { id: 'q1', question: 'Top win?', answer: 'Shipped AI provider abstraction cleanly.' },
            { id: 'q2', question: 'Blocker?', answer: 'Context switching in the afternoon.' },
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.dailyRating.deleteMany({
      where: { userId: { in: [userA.id, userB.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [userA.id, userB.id] } },
    });
  });

  describe('GroqProvider resilience', () => {
    it('fails fast with 503 when GROQ_API_KEY is missing', async () => {
      const provider = new GroqProvider({ apiKey: '' });
      await expect(
        provider.generate({ systemPrompt: 'sys', userPrompt: 'usr' }),
      ).rejects.toMatchObject({
        statusCode: 503,
        code: 'AI_CONFIG_ERROR',
      });
    });

    it('maps AbortError timeouts to 504 AI_TIMEOUT', async () => {
      const timeoutFetch: typeof fetch = (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });

      const provider = new GroqProvider({
        apiKey: 'test-key',
        defaultTimeoutMs: 15,
        fetchImpl: timeoutFetch,
      });

      await expect(
        provider.generate({ systemPrompt: 'sys', userPrompt: 'usr', timeoutMs: 15 }),
      ).rejects.toMatchObject({
        statusCode: 504,
        code: 'AI_TIMEOUT',
      });
    });

    it('maps HTTP 429 rate limits and 500 upstream errors cleanly', async () => {
      const rateLimitProvider = new GroqProvider({
        apiKey: 'test-key',
        fetchImpl: async () => new Response('rate limited', { status: 429 }),
      });
      await expect(
        rateLimitProvider.generate({ systemPrompt: 'sys', userPrompt: 'usr' }),
      ).rejects.toMatchObject({ statusCode: 429, code: 'AI_RATE_LIMIT' });

      const upstreamErrorProvider = new GroqProvider({
        apiKey: 'test-key',
        fetchImpl: async () => new Response('server error', { status: 500 }),
      });
      await expect(
        upstreamErrorProvider.generate({ systemPrompt: 'sys', userPrompt: 'usr' }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_PROVIDER_ERROR' });
    });

    it('rejects empty completion content with 502 AI_MALFORMED_RESPONSE', async () => {
      const emptyChoiceProvider = new GroqProvider({
        apiKey: 'test-key',
        fetchImpl: async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), {
            status: 200,
          }),
      });

      await expect(
        emptyChoiceProvider.generate({ systemPrompt: 'sys', userPrompt: 'usr' }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_MALFORMED_RESPONSE' });
    });
  });

  describe('Input & output validators', () => {
    it('rejects invalid request bodies and impossible calendar dates', () => {
      expect(() => validateReviewSummaryRequest(null)).toThrowError();
      expect(() => validateReviewSummaryRequest({ date: '2026-02-31' })).toThrowError();
      expect(validateReviewSummaryRequest({ date: '2026-12-10' })).toEqual({ date: '2026-12-10' });
    });

    it('validates structured JSON output and strips accidental markdown fences', () => {
      const fenced =
        '```json\n{"overview":"Productive day.","keyPoints":["Solved 2 DSA problems"],"takeaway":"Keep momentum."}\n```';
      expect(validateReviewSummaryOutput(fenced, 'groq')).toEqual({
        overview: 'Productive day.',
        keyPoints: ['Solved 2 DSA problems'],
        takeaway: 'Keep momentum.',
      });

      expect(() => validateReviewSummaryOutput('not json', 'groq')).toThrowError(AIProviderError);
      expect(() =>
        validateReviewSummaryOutput(
          JSON.stringify({ overview: 'Ok', keyPoints: [], takeaway: 'Next' }),
          'groq',
        ),
      ).toThrowError(AIProviderError);
    });
  });

  describe('Service workflow & data isolation', () => {
    it('summarises a normal journal entry and supports repeated calls', async () => {
      const provider = createMockProvider(
        JSON.stringify({
          overview: 'Completed two graph problems and studied Docker networking.',
          keyPoints: ['Practiced graph algorithms', 'Reviewed Docker networking'],
          takeaway: 'Keep pairing problem-solving with system concepts.',
        }),
      );

      const first = await generateDailyReviewSummary(
        { userId: userA.id, date: normalDate },
        { provider },
      );
      const second = await generateDailyReviewSummary(
        { userId: userA.id, date: normalDate },
        { provider },
      );

      expect(first.promptVersion).toBe(REVIEW_SUMMARY_PROMPT_VERSION);
      expect(first.summary.keyPoints).toHaveLength(2);
      expect(second).toEqual(first);
    });

    it('rejects empty or placeholder-only reviews before calling the AI provider', async () => {
      let called = false;
      const spyProvider: AIProvider = {
        name: 'spy',
        async generate() {
          called = true;
          return { content: '{}', metadata: { provider: 'spy', model: 'spy' } };
        },
      };

      await expect(
        generateDailyReviewSummary({ userId: userA.id, date: emptyDate }, { provider: spyProvider }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(called).toBe(false);
    });

    it('includes journal, customQuestions, rating, and legacy description in multi-part reviews', async () => {
      let capturedPrompt = '';
      const capturingProvider: AIProvider = {
        name: 'capture',
        async generate(options) {
          capturedPrompt = options.userPrompt;
          return {
            content: JSON.stringify({
              overview: 'Strong day shipping backend work.',
              keyPoints: ['Built AI provider abstraction', 'Noted afternoon context switching'],
              takeaway: 'Protect afternoon focus blocks tomorrow.',
            }),
            metadata: { provider: 'capture', model: 'capture-1' },
          };
        },
      };

      const res = await generateDailyReviewSummary(
        { userId: userA.id, date: multiPartDate },
        { provider: capturingProvider },
      );

      expect(capturedPrompt).toContain('Rating: 5/5');
      expect(capturedPrompt).toContain('Deep focus morning on backend architecture');
      expect(capturedPrompt).toContain('Shipped AI provider abstraction cleanly.');
      expect(capturedPrompt).toContain('Context switching in the afternoon.');
      expect(capturedPrompt).toContain('Legacy evening reflection note.');
      expect(res.summary.keyPoints).toHaveLength(2);
    });

    it('throws 502 when AI returns malformed JSON output', async () => {
      const badProvider = createMockProvider('{"overview":"Missing keyPoints"}');
      await expect(
        generateDailyReviewSummary({ userId: userA.id, date: normalDate }, { provider: badProvider }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_MALFORMED_RESPONSE' });
    });

    it('isolates user data so User B cannot summarise User A reviews', async () => {
      const provider = createMockProvider('{}');
      await expect(
        generateDailyReviewSummary({ userId: userB.id, date: normalDate }, { provider }),
      ).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('Route authentication', () => {
    it('rejects unauthenticated requests to POST /api/ai/review-summary with 401', async () => {
      const app = express();
      app.use(express.json());
      app.use(passport.initialize());
      app.use('/api/ai', aiRoute);
      app.use(errorHandler);

      const res = await request(app)
        .post('/api/ai/review-summary')
        .send({ date: normalDate });

      expect(res.status).toBe(401);
    });
  });
});

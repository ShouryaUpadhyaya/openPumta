import { describe, it, expect } from 'vitest';
import {
  REVIEW_SUMMARY_VERSION,
  buildReviewSummaryQueryKey,
  hasEnoughReviewSummaryText,
  validateDailyReviewSummaryResponse,
} from '@/lib/aiReviewSummary';

const baseParams = {
  userId: 3,
  date: '2026-12-14',
  rating: 4,
  journal: 'Focused on backend testing and reviewed notes.',
  customQuestions: [{ question: 'Win?', answer: 'Finished API integration.' }],
  description: '',
};

describe('aiReviewSummary helpers', () => {
  it('produces identical query keys for identical review inputs', () => {
    const key1 = buildReviewSummaryQueryKey(baseParams);
    const key2 = buildReviewSummaryQueryKey({ ...baseParams });
    expect(key1).toEqual(key2);
    expect(key1[0]).toBe('aiReviewSummary');
    expect(key1[3]).toBe(REVIEW_SUMMARY_VERSION);
  });

  it('changes query key when userId, date, rating, journal, customQuestions, or description change', () => {
    const baseKey = buildReviewSummaryQueryKey(baseParams);

    expect(buildReviewSummaryQueryKey({ ...baseParams, userId: 4 })).not.toEqual(baseKey);
    expect(buildReviewSummaryQueryKey({ ...baseParams, date: '2026-12-13' })).not.toEqual(baseKey);
    expect(buildReviewSummaryQueryKey({ ...baseParams, rating: 2 })).not.toEqual(baseKey);
    expect(
      buildReviewSummaryQueryKey({ ...baseParams, journal: 'Updated journal text.' }),
    ).not.toEqual(baseKey);
    expect(
      buildReviewSummaryQueryKey({
        ...baseParams,
        customQuestions: [{ question: 'Win?', answer: 'Different answer.' }],
      }),
    ).not.toEqual(baseKey);
    expect(
      buildReviewSummaryQueryKey({ ...baseParams, description: 'Legacy note added' }),
    ).not.toEqual(baseKey);
  });

  it('requires meaningful text before enabling summary generation', () => {
    expect(
      hasEnoughReviewSummaryText({
        journal: '',
        customQuestions: [{ answer: '' }],
        description: '',
      }),
    ).toBe(false);

    expect(
      hasEnoughReviewSummaryText({
        journal: '',
        customQuestions: [],
        description: 'Seeded rating',
      }),
    ).toBe(false);

    expect(
      hasEnoughReviewSummaryText({
        journal: 'Worked through two graph problems today.',
        customQuestions: [],
        description: '',
      }),
    ).toBe(true);
  });

  it('validates API summary responses and rejects malformed payloads', () => {
    const valid = validateDailyReviewSummaryResponse({
      date: '2026-12-14',
      promptVersion: 'v2',
      summary: {
        overview: ' Productive day. ',
        keyPoints: [' Completed tasks '],
        takeaway: ' Keep pace. ',
      },
      metadata: {
        provider: 'groq',
        model: 'qwen/qwen3.8-27b',
      },
    });

    expect(valid.summary).toEqual({
      overview: 'Productive day.',
      keyPoints: ['Completed tasks'],
      takeaway: 'Keep pace.',
    });

    expect(() =>
      validateDailyReviewSummaryResponse({
        date: '2026-12-14',
        promptVersion: 'v2',
        summary: { overview: 'Ok', keyPoints: [], takeaway: 'Next' },
        metadata: { provider: 'groq', model: 'm' },
      }),
    ).toThrowError();
  });
});

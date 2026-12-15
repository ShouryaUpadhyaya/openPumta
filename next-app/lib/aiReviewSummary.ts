export const REVIEW_SUMMARY_VERSION = 'v2';
export const MIN_REVIEW_SUMMARY_CHARS = 15;

export interface ReviewSummaryData {
  overview: string;
  keyPoints: string[];
  takeaway: string;
}

export interface DailyReviewSummaryApiResult {
  date: string;
  promptVersion: string;
  summary: ReviewSummaryData;
  metadata: {
    provider: string;
    model: string;
    usage?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
    };
  };
}

export interface ReviewSummaryCacheParams {
  userId: number | null;
  date: string;
  rating: number;
  journal: string;
  customQuestions: Array<{ question: string; answer: string }>;
  description: string;
  legacyContentSignature?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hashStringFNV1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildReviewContentSignature(
  params: Omit<ReviewSummaryCacheParams, 'userId'>,
): string {
  const canonicalPayload = JSON.stringify({
    date: params.date,
    rating: params.rating,
    journal: params.journal.trim(),
    customQuestions: params.customQuestions.map((q) => ({
      question: q.question.trim(),
      answer: q.answer.trim(),
    })),
    description: params.description.trim(),
    legacyContentSignature: params.legacyContentSignature ?? '',
  });

  return hashStringFNV1a(canonicalPayload);
}

export function hasEnoughReviewSummaryText(params: {
  journal: string;
  customQuestions: Array<{ answer: string }>;
  description: string;
  isLegacyContent?: boolean;
  legacyBlocksCount?: number;
}): boolean {
  if (params.isLegacyContent && (params.legacyBlocksCount ?? 0) > 0) {
    return true;
  }
  const answerChars = params.customQuestions.reduce((sum, q) => sum + q.answer.trim().length, 0);
  const totalChars =
    params.journal.trim().length + params.description.trim().length + answerChars;
  return totalChars >= MIN_REVIEW_SUMMARY_CHARS;
}

export function buildReviewSummaryQueryKey(params: ReviewSummaryCacheParams) {
  const signature = buildReviewContentSignature(params);
  return [
    'aiReviewSummary',
    params.userId ?? 'anonymous',
    params.date,
    REVIEW_SUMMARY_VERSION,
    signature,
  ] as const;
}

export function validateDailyReviewSummaryResponse(
  payload: unknown,
): DailyReviewSummaryApiResult {
  if (!isPlainObject(payload)) {
    throw new Error('Invalid AI summary response payload');
  }

  const { date, promptVersion, summary, metadata } = payload;

  if (typeof date !== 'string' || !date.trim()) {
    throw new Error('AI summary response is missing a valid date');
  }

  if (typeof promptVersion !== 'string' || !promptVersion.trim()) {
    throw new Error('AI summary response is missing promptVersion');
  }

  if (!isPlainObject(summary)) {
    throw new Error('AI summary response is missing summary object');
  }

  if (typeof summary.overview !== 'string' || !summary.overview.trim()) {
    throw new Error('AI summary response is missing overview');
  }

  if (typeof summary.takeaway !== 'string' || !summary.takeaway.trim()) {
    throw new Error('AI summary response is missing takeaway');
  }

  if (
    !Array.isArray(summary.keyPoints) ||
    summary.keyPoints.length === 0 ||
    !summary.keyPoints.every((point) => typeof point === 'string' && point.trim().length > 0)
  ) {
    throw new Error('AI summary response has invalid keyPoints');
  }

  if (
    !isPlainObject(metadata) ||
    typeof metadata.provider !== 'string' ||
    typeof metadata.model !== 'string'
  ) {
    throw new Error('AI summary response is missing provider metadata');
  }

  let usage: DailyReviewSummaryApiResult['metadata']['usage'];
  if (metadata.usage !== undefined) {
    if (!isPlainObject(metadata.usage)) {
      throw new Error('AI summary response has invalid usage metadata');
    }
    usage = {
      promptTokens:
        typeof metadata.usage.promptTokens === 'number' ? metadata.usage.promptTokens : undefined,
      completionTokens:
        typeof metadata.usage.completionTokens === 'number'
          ? metadata.usage.completionTokens
          : undefined,
      totalTokens:
        typeof metadata.usage.totalTokens === 'number' ? metadata.usage.totalTokens : undefined,
    };
  }

  return {
    date,
    promptVersion,
    summary: {
      overview: summary.overview.trim(),
      keyPoints: summary.keyPoints.map((point) => point.trim()),
      takeaway: summary.takeaway.trim(),
    },
    metadata: {
      provider: metadata.provider,
      model: metadata.model,
      usage,
    },
  };
}

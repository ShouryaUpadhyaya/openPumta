import { prisma } from '../../../prisma/prismaClient.js';
import { ApiError } from '../../utils/ApiError.js';
import { AIProvider, AIUsage } from '../providers/aiProvider.js';
import { GroqProvider } from '../providers/groq.provider.js';
import {
  REVIEW_SUMMARY_PROMPT_VERSION,
  DailyRatingRecordLike,
  extractDailyReviewInput,
  hasSummarizableReviewContent,
  buildReviewSummaryPrompt,
} from '../prompts/reviewSummary.prompt.js';
import {
  ReviewSummaryOutput,
  validateReviewSummaryOutput,
} from '../validators/reviewSummary.validator.js';

export type FindDailyRatingFn = (
  userId: number,
  date: Date,
) => Promise<DailyRatingRecordLike | null>;

export interface ReviewSummaryServiceDeps {
  provider?: AIProvider;
  findDailyRating?: FindDailyRatingFn;
}

export interface GenerateDailyReviewSummaryInput {
  userId: number;
  date: string;
}

export interface DailyReviewSummaryResult {
  date: string;
  promptVersion: string;
  summary: ReviewSummaryOutput;
  metadata: {
    provider: string;
    model: string;
    usage?: AIUsage;
  };
}

function toUtcDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

const defaultFindDailyRating: FindDailyRatingFn = (userId, date) =>
  prisma.dailyRating.findUnique({
    where: {
      userId_date: {
        userId,
        date,
      },
    },
    select: {
      rating: true,
      description: true,
      content: true,
    },
  });

export async function generateDailyReviewSummary(
  input: GenerateDailyReviewSummaryInput,
  deps: ReviewSummaryServiceDeps = {},
): Promise<DailyReviewSummaryResult> {
  const provider = deps.provider ?? new GroqProvider();
  const findDailyRating = deps.findDailyRating ?? defaultFindDailyRating;

  const targetDate = toUtcDate(input.date);
  const record = await findDailyRating(input.userId, targetDate);

  const extracted = extractDailyReviewInput(input.date, record);
  if (!hasSummarizableReviewContent(extracted)) {
    throw new ApiError(400, 'Add journal notes or review answers before generating a summary');
  }

  const { systemPrompt, userPrompt } = buildReviewSummaryPrompt(extracted);
  const aiResult = await provider.generate({
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: 500,
    responseFormat: 'json',
  });

  const summary = validateReviewSummaryOutput(aiResult.content, provider.name);

  return {
    date: input.date,
    promptVersion: REVIEW_SUMMARY_PROMPT_VERSION,
    summary,
    metadata: aiResult.metadata,
  };
}

import { prisma } from '../../../prisma/prismaClient.js';
import { ApiError } from '../../utils/ApiError.js';
import { AIProvider, AIUsage } from '../providers/aiProvider.js';
import { GroqProvider } from '../providers/groq.provider.js';
import {
  extractDailyReviewInput,
  hasSummarizableReviewContent,
  DailyRatingRecordLike,
} from '../prompts/reviewSummary.prompt.js';
import {
  DAILY_INSIGHTS_PROMPT_VERSION,
  DailyInsightsSnapshot,
  SubjectActivitySummary,
  HabitActivitySummary,
  hasMeaningfulDailyActivity,
  buildDailyInsightsPrompt,
} from '../prompts/dailyInsights.prompt.js';
import {
  DailyInsightItem,
  validateDailyInsightsOutput,
} from '../validators/dailyInsights.validator.js';

export interface SubjectActivityRow {
  name: string;
  goalWorkSecs: number;
  subjectLogs: Array<{
    startedAt: Date;
    endedAt: Date | null;
  }>;
}

export interface HabitActivityRow {
  name: string;
  difficulty: string;
  badDayPlan: string | null;
  log: Array<{
    isBadDayPlan: boolean;
  }>;
}

export interface RawDailyActivityData {
  subjects: SubjectActivityRow[];
  habits: HabitActivityRow[];
  dailyRating: DailyRatingRecordLike | null;
  todosCompletedToday: number;
  todosPending: number;
}

export type LoadDailyActivityFn = (
  userId: number,
  window: { ratingDate: Date; from: Date; to: Date },
) => Promise<RawDailyActivityData>;

export interface DailyInsightsServiceDeps {
  provider?: AIProvider;
  loadActivity?: LoadDailyActivityFn;
}

export interface GenerateDailyInsightsInput {
  userId: number;
  date: string;
  from?: Date;
  to?: Date;
}

export interface DailyInsightsResult {
  date: string;
  promptVersion: string;
  headline: string;
  insights: DailyInsightItem[];
  snapshot: DailyInsightsSnapshot;
  metadata: {
    provider: string;
    model: string;
    usage?: AIUsage;
  };
}

function resolveDayWindow(dateStr: string, from?: Date, to?: Date) {
  const ratingDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (from && to) {
    return { ratingDate, from, to };
  }
  return {
    ratingDate,
    from: new Date(`${dateStr}T00:00:00.000Z`),
    to: new Date(`${dateStr}T23:59:59.999Z`),
  };
}

const defaultLoadActivity: LoadDailyActivityFn = async (userId, { ratingDate, from, to }) => {
  const [subjects, habits, dailyRating, todosCompletedToday, todosPending] = await Promise.all([
    prisma.subject.findMany({
      where: { userId, deleted: false },
      select: {
        name: true,
        goalWorkSecs: true,
        subjectLogs: {
          where: {
            deleted: false,
            startedAt: { gte: from, lte: to },
          },
          select: { startedAt: true, endedAt: true },
        },
      },
    }),
    prisma.habit.findMany({
      where: { userId, deleted: false },
      select: {
        name: true,
        difficulty: true,
        badDayPlan: true,
        log: {
          where: {
            deleted: false,
            startedAt: { gte: from, lte: to },
          },
          select: { isBadDayPlan: true },
        },
      },
    }),
    prisma.dailyRating.findUnique({
      where: {
        userId_date: {
          userId,
          date: ratingDate,
        },
      },
      select: {
        rating: true,
        description: true,
        content: true,
      },
    }),
    prisma.toDo.count({
      where: {
        userId,
        deleted: false,
        status: 'DONE',
        completedAt: { gte: from, lte: to },
      },
    }),
    prisma.toDo.count({
      where: {
        userId,
        deleted: false,
        status: { in: ['PENDING', 'IN_PROGRESS'] },
      },
    }),
  ]);

  return {
    subjects,
    habits,
    dailyRating,
    todosCompletedToday,
    todosPending,
  };
};

export function buildDailyInsightsSnapshot(
  date: string,
  raw: RawDailyActivityData,
): DailyInsightsSnapshot {
  let totalFocusSecs = 0;
  let totalGoalSecs = 0;
  let totalSessions = 0;
  let longestSessionSecs = 0;

  const subjects: SubjectActivitySummary[] = raw.subjects
    .map((subject) => {
      let subjectSecs = 0;
      let sessions = 0;

      for (const log of subject.subjectLogs) {
        if (!log.endedAt) continue;
        const secs = Math.max(
          0,
          Math.floor((new Date(log.endedAt).getTime() - new Date(log.startedAt).getTime()) / 1000),
        );
        if (secs === 0) continue;
        subjectSecs += secs;
        sessions += 1;
        if (secs > longestSessionSecs) longestSessionSecs = secs;
      }

      totalFocusSecs += subjectSecs;
      totalGoalSecs += Math.max(0, subject.goalWorkSecs);
      totalSessions += sessions;

      const focusMinutes = Math.round(subjectSecs / 60);
      const goalMinutes = Math.round(Math.max(0, subject.goalWorkSecs) / 60);
      const goalPct =
        subject.goalWorkSecs > 0 ? Math.round((subjectSecs / subject.goalWorkSecs) * 100) : null;

      return {
        name: subject.name,
        focusMinutes,
        goalMinutes,
        goalPct,
        sessions,
      };
    })
    .sort((a, b) => b.focusMinutes - a.focusMinutes || b.goalMinutes - a.goalMinutes);

  let habitsCompleted = 0;
  let badDayPlansUsed = 0;

  const habits: HabitActivitySummary[] = raw.habits.map((habit) => {
    const completed = habit.log.length > 0;
    const usedBadDayPlan = habit.log.some((entry) => entry.isBadDayPlan);
    if (completed) habitsCompleted += 1;
    if (completed && usedBadDayPlan) badDayPlansUsed += 1;

    return {
      name: habit.name,
      difficulty: habit.difficulty,
      completed,
      usedBadDayPlan,
      hasBadDayPlan: Boolean(habit.badDayPlan && habit.badDayPlan.trim().length > 0),
    };
  });

  const extractedReview = extractDailyReviewInput(date, raw.dailyRating);

  return {
    date,
    totalFocusMinutes: Math.round(totalFocusSecs / 60),
    totalGoalMinutes: Math.round(totalGoalSecs / 60),
    totalSessions,
    longestSessionMinutes: Math.round(longestSessionSecs / 60),
    subjects,
    habitsCompleted,
    habitsTotal: habits.length,
    badDayPlansUsed,
    isPerfectDay: habitsCompleted >= 4,
    habits,
    rating: extractedReview.rating,
    hasJournalNote: hasSummarizableReviewContent(extractedReview),
    todosCompletedToday: raw.todosCompletedToday,
    todosPending: raw.todosPending,
  };
}

export async function generateDailyInsights(
  input: GenerateDailyInsightsInput,
  deps: DailyInsightsServiceDeps = {},
): Promise<DailyInsightsResult> {
  const provider = deps.provider ?? new GroqProvider();
  const loadActivity = deps.loadActivity ?? defaultLoadActivity;

  const window = resolveDayWindow(input.date, input.from, input.to);
  const rawActivity = await loadActivity(input.userId, window);
  const snapshot = buildDailyInsightsSnapshot(input.date, rawActivity);

  if (!hasMeaningfulDailyActivity(snapshot)) {
    throw new ApiError(
      400,
      'Log some focus time, habits, tasks, or a daily rating first to generate insights',
    );
  }

  const { systemPrompt, userPrompt } = buildDailyInsightsPrompt(snapshot);
  const aiResult = await provider.generate({
    systemPrompt,
    userPrompt,
    temperature: 0.25,
    maxTokens: 600,
    responseFormat: 'json',
  });

  const validated = validateDailyInsightsOutput(aiResult.content, provider.name);

  return {
    date: input.date,
    promptVersion: DAILY_INSIGHTS_PROMPT_VERSION,
    headline: validated.headline,
    insights: validated.insights,
    snapshot,
    metadata: aiResult.metadata,
  };
}

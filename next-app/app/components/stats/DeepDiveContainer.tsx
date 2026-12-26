import React, { useMemo } from 'react';
import type { Subject } from '@/types/subject';
import type { Habit } from '@/types/habit';
import type { DailyRating } from '@/types/rating';
import { TimelineItem } from '@/hooks/useStats';
import { useDayOf } from '@/hooks/useToday';
import {
  computeFocusTrend,
  computeBurnoutRisk,
  computeHabitStreaks,
  computeGoalProgress,
  computeCheckboxAnalytics,
  computeCorrelationInsights,
  computeReviewStreaks,
} from '../../stats/lib/metrics';

// Deep Dive Components
import DetailedActivityTimeline from './deep-dive/DetailedActivityTimeline';
import FocusHabitsCorrelation from './deep-dive/FocusHabitsCorrelation';
import GoalRealityBars from './deep-dive/GoalRealityBars';
import BurnoutRiskAssessment from './deep-dive/BurnoutRiskAssessment';
import AdvancedPeriodTrends from './deep-dive/AdvancedPeriodTrends';
import MoodTrendsChart from './deep-dive/MoodTrendsChart';
import RatingHeatmap from './deep-dive/RatingHeatmap';
import ReviewStreaksPanel from './deep-dive/ReviewStreaksPanel';
import CheckboxAnalyticsPanel from './deep-dive/CheckboxAnalyticsPanel';
import CorrelationInsights from './deep-dive/CorrelationInsights';
import { getLocalIsoDate, parseLocalIsoDate } from '@/lib/utils';

/** As far back as the habit completions passed in go */
const CORRELATION_DAYS = 21;

interface DeepDiveContainerProps {
  focusLogs: { date: string; focusTimeSecs: number }[];
  timeline: TimelineItem[];
  subjects: Subject[];
  habitsData: Habit[];
  ratingStats: { ratings?: DailyRating[]; weeklyAverage?: number; history?: any[] } | undefined;
}

export default function DeepDiveContainer({
  focusLogs,
  timeline,
  subjects,
  habitsData,
  ratingStats,
}: DeepDiveContainerProps) {
  const dayOf = useDayOf();
  const focusTrend = useMemo(() => computeFocusTrend(focusLogs), [focusLogs]);
  const habitStreaks = useMemo(() => computeHabitStreaks(habitsData, dayOf), [habitsData, dayOf]);

  const overallHabitConsistency = useMemo(() => {
    if (!habitStreaks.length) return 0;
    return Math.round(habitStreaks.reduce((s, h) => s + h.consistency, 0) / habitStreaks.length);
  }, [habitStreaks]);

  const burnout = useMemo(
    () =>
      computeBurnoutRisk(focusTrend, ratingStats?.weeklyAverage ?? null, overallHabitConsistency),
    [focusTrend, ratingStats, overallHabitConsistency],
  );

  // C11: Focus Habits Correlation
  const correlationData = useMemo(() => {
    const data = [];
    const d = parseLocalIsoDate(dayOf(new Date()));
    d.setDate(d.getDate() - (CORRELATION_DAYS - 1)); // up to and including today

    // Get habit completion mapping
    const habitMap = new Map<string, { total: number; done: number }>();
    habitsData.forEach((h) => {
      const logs = new Set((h.log || []).filter((l) => !l.deleted).map((l) => dayOf(l.startedAt)));
      // We assume every habit is due every day for simple correlation
      for (let i = 0; i < CORRELATION_DAYS; i++) {
        const testDate = new Date(d);
        testDate.setDate(testDate.getDate() + i);
        const testD = getLocalIsoDate(testDate);
        if (!habitMap.has(testD)) habitMap.set(testD, { total: 0, done: 0 });
        const val = habitMap.get(testD)!;
        val.total++;
        if (logs.has(testD)) val.done++;
      }
    });

    for (let i = 0; i < CORRELATION_DAYS; i++) {
      const dStr = getLocalIsoDate(d);
      const log = focusLogs.find((l) => l.date === dStr);
      const focusHours = log ? log.focusTimeSecs / 3600 : 0;
      const hData = habitMap.get(dStr) || { total: 0, done: 0 };
      const habitRate = hData.total > 0 ? Math.round((hData.done / hData.total) * 100) : 0;

      data.push({
        date: `${d.getMonth() + 1}/${d.getDate()}`,
        focusHours,
        habitRate,
      });
      d.setDate(d.getDate() + 1);
    }
    return data;
  }, [focusLogs, habitsData, dayOf]);

  // C12: Goal Reality Bars
  const goalRealityData = useMemo(() => {
    const activeSubjects = subjects.filter((s) => !s.deleted);
    return computeGoalProgress(activeSubjects, dayOf).map((g) => ({
      subject: g.name,
      actual: g.actual / 3600,
      goal: g.goal / 3600,
      color: g.color,
    }));
  }, [subjects, dayOf]);

  // BlockNote Review Deep Dive Data
  const reviewHistory = ratingStats?.history || [];

  const checkboxAnalytics = useMemo(() => computeCheckboxAnalytics(reviewHistory), [reviewHistory]);
  const moodCorrelations = useMemo(
    () => computeCorrelationInsights(reviewHistory),
    [reviewHistory],
  );
  const reviewStreaks = useMemo(
    () => computeReviewStreaks(reviewHistory, dayOf),
    [reviewHistory, dayOf],
  );

  return (
    <div className="flex flex-col gap-8">
      {/* Productivity Deep Dive */}
      <div className="flex flex-col gap-6">
        <h2 className="text-xl font-bold border-b pb-2">Productivity & Focus</h2>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 h-[600px]">
            <DetailedActivityTimeline timeline={timeline} />
          </div>
          <div className="lg:col-span-8 flex flex-col gap-6 h-[600px]">
            <FocusHabitsCorrelation data={correlationData} />
            <AdvancedPeriodTrends trendData={focusTrend} />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <GoalRealityBars data={goalRealityData} />
          <BurnoutRiskAssessment data={burnout as any} />
        </div>
      </div>

      {/* Reviews & Journaling Deep Dive */}
      <div className="flex flex-col gap-6">
        <h2 className="text-xl font-bold border-b pb-2 mt-4">Reviews & Journaling</h2>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8">
            <MoodTrendsChart history={reviewHistory} />
          </div>
          <div className="lg:col-span-4">
            <ReviewStreaksPanel streaks={reviewStreaks} />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6">
          <RatingHeatmap history={reviewHistory} />
        </div>

        {checkboxAnalytics.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <CheckboxAnalyticsPanel analytics={checkboxAnalytics} />
            <CorrelationInsights correlations={moodCorrelations} />
          </div>
        )}
      </div>
    </div>
  );
}

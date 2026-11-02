'use client';

import React, { useMemo } from 'react';
import { DailyRatingStatsResponse } from '@/hooks/useRatings';
import { parseLocalIsoDate } from '@/lib/utils';
import { computeReviewStreaks } from '@/app/stats/lib/metrics';
import RatingHeatmap from '@/app/components/stats/deep-dive/RatingHeatmap';

function StatTile({ label, value, suffix }: { label: string; value: string; suffix?: string }) {
  return (
    <div className="flex flex-col bg-card border rounded-xl p-3 items-center justify-center min-w-0">
      <span className="text-xs text-muted-foreground truncate">{label}</span>
      <div className="flex items-baseline gap-1 mt-1">
        <span className="font-bold text-lg tabular-nums">{value}</span>
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

const formatAverage = (avg: number) => (avg > 0 ? avg.toFixed(1) : '–');
const days = (n: number) => (n === 1 ? 'day' : 'days');

export function ReviewStats({ stats }: { stats: DailyRatingStatsResponse | undefined }) {
  // History dates are the review's calendar day at UTC midnight. The shared stats
  // helpers read them with new Date(), which is the day before west of UTC, so hand
  // them local midnight instead to keep the grid and streaks on the same days as the list.
  const history = useMemo(
    () =>
      (stats?.history ?? []).map((e) => ({
        ...e,
        date: parseLocalIsoDate(e.date.slice(0, 10)).toISOString(),
      })),
    [stats?.history],
  );

  const streaks = useMemo(() => computeReviewStreaks(history), [history]);
  const rated = history.filter((e) => e.rating > 0);
  const ninetyDayAverage = rated.length
    ? rated.reduce((sum, e) => sum + e.rating, 0) / rated.length
    : 0;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="grid grid-cols-2 gap-3">
        <StatTile
          label="Current streak"
          value={String(streaks.currentStreak)}
          suffix={days(streaks.currentStreak)}
        />
        <StatTile
          label="Best streak"
          value={String(streaks.longestStreak)}
          suffix={days(streaks.longestStreak)}
        />
        <StatTile label="7-day avg" value={formatAverage(stats?.weeklyAverage ?? 0)} suffix="/ 5" />
        <StatTile label="90-day avg" value={formatAverage(ninetyDayAverage)} suffix="/ 5" />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-semibold text-muted-foreground">Last 90 days</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {rated.length} rated · {streaks.consistency}% consistency
          </span>
        </div>
        <RatingHeatmap history={history} embedded />
      </div>
    </div>
  );
}

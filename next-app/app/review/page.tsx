'use client';

import React, { useState } from 'react';
import { CalendarCheck, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDailyRatingStats } from '@/hooks/useRatings';
import { getLocalIsoDate } from '@/lib/utils';
import DailyReviewPanel from '../components/Home/review/DailyReviewPanel';
import {
  DailyRatingHistoryList,
  hasReviewContent,
} from '../components/Home/DailyRating/DailyRatingHistory';
import { CollapsibleSection } from './components/CollapsibleSection';

const formatAverage = (avg: number | undefined) => (avg ? avg.toFixed(1) : '-');

function StatTile({ label, value, suffix }: { label: string; value: string; suffix?: string }) {
  return (
    <div className="flex flex-col bg-card border rounded-xl p-3 items-center justify-center min-w-0">
      <span className="text-xs text-muted-foreground truncate">{label}</span>
      <div className="flex items-center gap-1 mt-1">
        <span className="font-bold text-lg tabular-nums">{value}</span>
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

export default function ReviewPage() {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const { data: stats } = useDailyRatingStats();

  const selectedDateStr = getLocalIsoDate(selectedDate);
  const isToday = selectedDateStr === getLocalIsoDate(new Date());
  const reviewedDays = stats?.history.filter((e) => e.rating > 0).length ?? 0;
  const reviewCount = stats?.history.filter(hasReviewContent).length ?? 0;

  const openDate = (date: Date) => {
    setSelectedDate(date);
    // On phones the history sits below the review, so bring the review back into view.
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex flex-col lg:flex-row gap-4 p-4 max-lg:landscape:p-2 lg:h-screen lg:overflow-hidden bg-background text-foreground">
      <section className="flex-1 min-w-0 flex flex-col bg-background rounded-xl border shadow-sm overflow-clip lg:h-full">
        <DailyReviewPanel
          date={selectedDate}
          onDateChange={setSelectedDate}
          headerActions={
            !isToday && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedDate(new Date())}
                className="gap-1.5 rounded-full text-muted-foreground"
              >
                <CalendarCheck className="h-4 w-4" />
                Today
              </Button>
            )
          }
        />
      </section>

      <aside className="lg:w-80 xl:w-96 shrink-0 flex flex-col gap-4 min-h-0 lg:h-full lg:overflow-y-auto custom-scrollbar">
        <div className="grid grid-cols-3 gap-3 shrink-0">
          <StatTile label="7-Day Avg" value={formatAverage(stats?.weeklyAverage)} suffix="/ 5" />
          <StatTile
            label="21-Day Avg"
            value={formatAverage(stats?.twentyOneDayAverage)}
            suffix="/ 5"
          />
          <StatTile label="Rated (90d)" value={String(reviewedDays)} />
        </div>

        <CollapsibleSection
          title="Past Reviews"
          icon={History}
          meta={reviewCount}
          collapsedOnMobile
          grow
          bodyClassName="overflow-y-auto custom-scrollbar p-4 lg:flex-1 lg:min-h-0"
        >
          <DailyRatingHistoryList
            history={stats?.history}
            onSelectHistory={openDate}
            selectedDateStr={selectedDateStr}
            limit={90}
          />
        </CollapsibleSection>
      </aside>
    </div>
  );
}

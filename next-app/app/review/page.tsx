'use client';

import React from 'react';
import { BarChart3, CalendarCheck, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDailyRatingStats } from '@/hooks/useRatings';
import { useDayStart, useSelectedDate } from '@/hooks/useToday';
import { getLocalIsoDate } from '@/lib/utils';
import DailyReviewPanel from '../components/Home/review/DailyReviewPanel';
import {
  DailyRatingHistoryList,
  hasReviewContent,
} from '../components/Home/DailyRating/DailyRatingHistory';
import { CollapsibleSection } from './components/CollapsibleSection';
import { ReviewStats } from './components/ReviewStats';

export default function ReviewPage() {
  const today = useDayStart();
  const [selectedDate, setSelectedDate] = useSelectedDate(today);
  const { data: stats } = useDailyRatingStats();

  const selectedDateStr = getLocalIsoDate(selectedDate);
  const isToday = selectedDateStr === getLocalIsoDate(today);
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
                onClick={() => setSelectedDate(today)}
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
        <CollapsibleSection title="Stats" icon={BarChart3}>
          <ReviewStats stats={stats} />
        </CollapsibleSection>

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

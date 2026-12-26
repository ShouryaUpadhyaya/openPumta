'use client';

import React, { useState } from 'react';
import { Card } from '@/components/ui/card';
import { useDailyRatingStats, useSaveReview, useDailyRatingByDate } from '@/hooks/useRatings';
import { parseReviewContent } from '@/lib/reviewContent';
import Loading from './review/Loading';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import FullScreenReview from './review/FullScreenReview';
import { getLocalIsoDate } from '@/lib/utils';
import { useDayStart, useSelectedDate } from '@/hooks/useToday';
import { DailyRatingHeader } from './DailyRating/DailyRatingHeader';
import { DailyRatingToday } from './DailyRating/DailyRatingToday';
import { DailyRatingHistory } from './DailyRating/DailyRatingHistory';

export default function DailyRating() {
  const { data: stats, isLoading } = useDailyRatingStats();
  const saveReview = useSaveReview();
  const today = useDayStart();
  const [selectedDate, setSelectedDate] = useSelectedDate(today);
  const selectedDateStr = getLocalIsoDate(selectedDate);
  const isToday = selectedDateStr === getLocalIsoDate(today);

  const { data: dailyData, isLoading: isLoadingDaily } = useDailyRatingByDate(selectedDateStr);

  const [isFullScreenOpen, setIsFullScreenOpen] = useState(false);

  if (isLoading || isLoadingDaily) {
    return <Loading />;
  }

  const currentRating = dailyData?.rating?.rating || 0;
  const hasRatedToday = currentRating > 0;

  const content = parseReviewContent(dailyData?.rating?.content || dailyData?.template);

  // Only the edited field is sent; the server keeps the other one as it is
  const handleJournalChange = (journal: string) => {
    saveReview({ date: selectedDateStr, content: { ...content, journal } });
  };

  const handleRatingChange = (rating: number) => {
    saveReview({ rating, date: selectedDateStr });
  };

  return (
    <>
      <Card
        className="h-full flex flex-col bg-background lg:py-4 shadow-none border-border/40"
        data-tour-highlight="daily-review-section"
      >
        <DailyRatingHeader
          setSelectedDate={setSelectedDate}
          isToday={isToday}
          selectedDateStr={selectedDateStr}
          hasRatedToday={hasRatedToday}
          setIsFullScreenOpen={setIsFullScreenOpen}
        />

        <Tabs
          defaultValue="today"
          className="flex-1 flex flex-col h-full overflow-hidden px-6 pb-2 pt-2"
        >
          <TabsList className="grid w-full grid-cols-2 mb-2 shrink-0">
            <TabsTrigger value="today">Today</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>

          <DailyRatingToday
            stats={stats}
            selectedDateStr={selectedDateStr}
            initialJournal={content.journal}
            currentRating={currentRating}
            handleRatingChange={handleRatingChange}
            handleJournalChange={handleJournalChange}
          />

          <DailyRatingHistory
            stats={stats}
            onSelectHistory={(date) => {
              setSelectedDate(date);
              setIsFullScreenOpen(true);
            }}
          />
        </Tabs>
      </Card>

      {isFullScreenOpen && (
        <FullScreenReview
          open={isFullScreenOpen}
          onOpenChange={setIsFullScreenOpen}
          initialDate={selectedDate}
        />
      )}
    </>
  );
}

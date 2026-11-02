import React from 'react';
import { Star } from 'lucide-react';
import { TabsContent } from '@/components/ui/tabs';
import { DailyRatingStatsResponse } from '@/hooks/useRatings';
import { cn, parseLocalIsoDate } from '@/lib/utils';

type HistoryEntry = DailyRatingStatsResponse['history'][number];

/** Whether a history entry has anything to show (a rating, a journal or a legacy note). */
export const hasReviewContent = (e: HistoryEntry) =>
  e.rating > 0 || (e.content && !Array.isArray(e.content)) || !!e.description;

export interface DailyRatingHistoryListProps {
  history: DailyRatingStatsResponse['history'] | undefined;
  onSelectHistory?: (date: Date) => void;
  /** Highlights the entry for this YYYY-MM-DD date. */
  selectedDateStr?: string;
  limit?: number;
}

export function DailyRatingHistoryList({
  history,
  onSelectHistory,
  selectedDateStr,
  limit = 21,
}: DailyRatingHistoryListProps) {
  const entries = (history ?? []).filter(hasReviewContent).slice(0, limit);

  if (!entries.length) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center">
        <p className="text-sm text-muted-foreground">No historical reviews found.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {entries.map((entry) => {
        // The server sends the review's calendar day as UTC midnight; read the
        // YYYY-MM-DD part as a local date so it isn't a day early west of UTC.
        const dateStr = entry.date.slice(0, 10);
        const date = parseLocalIsoDate(dateStr);

        let journalText = '';
        if (entry.content && !Array.isArray(entry.content)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const c = entry.content as any;
          journalText = c.journal || '';
          if (!journalText && c.customQuestions && c.customQuestions.length > 0) {
            journalText = c.customQuestions[0]?.answer || 'Custom Review Completed';
          }
        } else if (entry.description) {
          journalText = entry.description;
        }

        return (
          <div
            key={entry.date}
            onClick={() => onSelectHistory?.(date)}
            className={cn(
              'flex flex-col gap-2 p-3 bg-muted/20 border rounded-xl hover:bg-muted/40 cursor-pointer transition-colors',
              selectedDateStr === dateStr && 'border-primary bg-primary/5',
            )}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">
                {new Intl.DateTimeFormat('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                }).format(date)}
              </span>
              <div className="flex items-center gap-1">
                <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />
                <span className="text-sm font-bold">{entry.rating}</span>
              </div>
            </div>
            {journalText && (
              <p className="text-sm text-foreground bg-background border border-border/50 p-2 rounded-lg italic line-clamp-3">
                &quot;{journalText}&quot;
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface DailyRatingHistoryProps {
  stats: DailyRatingStatsResponse | undefined;
  onSelectHistory?: (date: Date) => void;
}

export function DailyRatingHistory({ stats, onSelectHistory }: DailyRatingHistoryProps) {
  return (
    <TabsContent value="history" className="flex-1 overflow-y-auto custom-scrollbar mt-0 pr-1">
      <DailyRatingHistoryList history={stats?.history} onSelectHistory={onSelectHistory} />
    </TabsContent>
  );
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';

export interface DailyRatingStatsResponse {
  today: number | null;
  description: string;
  yesterday: number | null;
  difference: number | null;
  weeklyAverage: number;
  twentyOneDayAverage: number;
  history: {
    date: string;
    rating: number;
    description: string;
    content: any;
  }[];
}

export const useDailyRatingStats = () => {
  return useQuery<DailyRatingStatsResponse>({
    queryKey: ['dailyRatingStats'],
    queryFn: async () => {
      const { data } = await api.get(`/daily-rating/stats`);
      return data.data; // { today, yesterday, difference, weeklyAverage, twentyOneDayAverage, description, history }
    },
  });
};

export interface ReviewPayload {
  rating?: number;
  description?: string;
  date?: string;
  content?: any;
}

export const useSubmitDailyRating = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // One save at a time, in order: an older save must not land after a newer one
    scope: { id: 'daily-rating' },
    mutationFn: async ({ rating, description, date, content }: ReviewPayload) => {
      const { data } = await api.post('/daily-rating', { rating, description, date, content });
      return data.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['dailyRatingStats'] });
      if (variables.date) {
        queryClient.invalidateQueries({ queryKey: ['dailyRating', variables.date] });
      }
    },
  });
};

/** Saves a review, also when the change arrives while the tab is being closed. */
export const useSaveReview = () => {
  const { mutate } = useSubmitDailyRating();

  return (payload: ReviewPayload) => {
    if (document.visibilityState !== 'hidden') {
      mutate(payload);
      return;
    }
    // A normal request is cancelled when the tab closes; a keepalive one is not. If the tab
    // turns out to stay open, repeat the save normally so it is ordered after pending ones.
    fetch('/api/daily-rating', {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .catch(() => {})
      .finally(() => mutate(payload));
  };
};

export const useDailyRatingByDate = (date: string) => {
  return useQuery({
    queryKey: ['dailyRating', date],
    queryFn: async () => {
      const { data } = await api.get(`/daily-rating/date`, { params: { date } });
      return data.data; // { rating: { ... }, template: [...] }
    },
    enabled: !!date,
  });
};

export const useUpdateReviewTemplate = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ template }: { template: any }) => {
      const { data } = await api.patch('/daily-rating/template', { template });
      return data.data;
    },
    onSuccess: () => {
      // Invalidate the current date's rating query so template changes reflect immediately on blank days
      queryClient.invalidateQueries({ queryKey: ['dailyRating'] });
    },
  });
};

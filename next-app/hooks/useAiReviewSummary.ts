import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import api from '@/lib/api';
import {
  DailyReviewSummaryApiResult,
  ReviewSummaryCacheParams,
  buildReviewSummaryQueryKey,
  validateDailyReviewSummaryResponse,
} from '@/lib/aiReviewSummary';

export function useAiReviewSummary(params: ReviewSummaryCacheParams) {
  const queryKey = buildReviewSummaryQueryKey(params);

  return useQuery<DailyReviewSummaryApiResult, Error>({
    queryKey,
    queryFn: async () => {
      try {
        const response = await api.post('/ai/review-summary', { date: params.date });
        const rawData = response.data?.data;
        return validateDailyReviewSummaryResponse(rawData);
      } catch (error) {
        if (axios.isAxiosError(error)) {
          const message =
            error.response?.data?.message || error.message || 'Failed to generate daily summary';
          throw new Error(message);
        }
        throw error instanceof Error ? error : new Error('Failed to generate daily summary');
      }
    },
    enabled: false,
    retry: false,
    staleTime: Infinity,
  });
}

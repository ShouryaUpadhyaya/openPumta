import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';

export interface TimelineItem {
  id: string;
  type: 'subject' | 'habit' | 'todo';
  name: string;
  startedAt: string;
  endedAt?: string;
  duration: number;
}

import { useAuthStore } from '@/store/useAuthStore';
import { getEndOfDay, getDayWindow } from '@/lib/dateUtils';
import { useDayStart } from './useToday';

export const useDailyTimeline = (date?: string) => {
  const { user } = useAuthStore();
  const startOfDayOffset = user?.startOfDay || '00:00';

  useDayStart(); // re-render when a new day starts: "today" is then another window
  const { from, to } = getDayWindow(startOfDayOffset, date);

  return useQuery<TimelineItem[]>({
    queryKey: ['timeline', date, from.toISOString()],
    queryFn: async () => {
      const { data } = await api.get(`/stats/timeline`, {
        params: { date, from: from.toISOString(), to: to.toISOString() },
      });
      return data.data;
    },
  });
};

export const useDashboardStats = () => {
  const { user } = useAuthStore();
  const startOfDayOffset = user?.startOfDay || '00:00';
  const from = useDayStart();
  const to = getEndOfDay(startOfDayOffset, from);

  return useQuery({
    queryKey: ['dashboardStats', from.toISOString()],
    queryFn: async () => {
      const { data } = await api.get(`/stats/dashboard`, {
        params: { from: from.toISOString(), to: to.toISOString() },
      });
      return data.data; // { focusTimeArray, habitCompletionRateByDate, summary }
    },
  });
};

export interface FocusDay {
  date: string;
  focusTimeSecs: number;
}

/** Every day with focus time; the dashboard stats only go back 21 days */
export const useFocusDays = () => {
  const from = useDayStart();
  return useQuery<FocusDay[]>({
    queryKey: ['focusDays', from.toISOString()],
    queryFn: async () => {
      const { data } = await api.get('/stats/focus-days');
      return data.data;
    },
  });
};

// ─── Extended Stats Hooks for Overview Page ──────────────────────────────────

export const useSubjectsWithLogs = () => {
  const { user } = useAuthStore();
  const startOfDayOffset = user?.startOfDay || '00:00';

  const dayStart = useDayStart();
  const to = getEndOfDay(startOfDayOffset, dayStart);
  const from = new Date(dayStart);
  from.setDate(from.getDate() - 21);

  return useQuery({
    queryKey: ['subjectsWithLogs21', from.toISOString()],
    queryFn: async () => {
      const { data } = await api.get(
        `/subject/stats?from=${from.toISOString()}&to=${to.toISOString()}`,
      );
      return data.data;
    },
  });
};

export const useDailyRatings21 = () => {
  return useQuery({
    queryKey: ['dailyRatingStats'],
    queryFn: async () => {
      const { data } = await api.get(`/daily-rating/stats`);
      return data.data;
    },
  });
};

export const useTodosAll = () => {
  return useQuery({
    queryKey: ['todos'],
    queryFn: async () => {
      const { data } = await api.get(`/todo`);
      return data.data;
    },
  });
};

export const useHabitsWithLogs21 = () => {
  const from = new Date(useDayStart());
  from.setDate(from.getDate() - 21);

  return useQuery({
    queryKey: ['habitsWithLogs', from.toISOString()],
    queryFn: async () => {
      const { data } = await api.get(`/habits/logs`, {
        params: { from: from.toISOString() },
      });
      return data.data;
    },
  });
};

import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24,
      staleTime: 1000 * 60 * 5,
    },
  },
});
declare global {
  interface Window {
    __TANSTACK_QUERY_CLIENT__: import('@tanstack/react-query').QueryClient;
  }
}

if (typeof window !== 'undefined') {
  window.__TANSTACK_QUERY_CLIENT__ = queryClient;
}

const invalidate = async (client: QueryClient, keys: string[]) => {
  await Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })));
};

const DAY_KEYS = [
  'habits',
  'habitDashboard',
  'habitsWithLogs',
  'timeline',
  'dashboardStats',
  'focusDays',
];
const SUBJECT_KEYS = ['subjects', 'subjectLogs', 'subjectsWithLogs21', ...DAY_KEYS];

/** After a subject or one of its sessions changed. Only what is on screen loads again now. */
export const invalidateSubjectQueries = (client: QueryClient) =>
  invalidate(client, [...SUBJECT_KEYS, 'archivedSubjects']);

/** After a habit or one of its completions changed. */
export const invalidateHabitQueries = (client: QueryClient) =>
  invalidate(client, [...DAY_KEYS, 'archivedHabits', 'notificationSettings', 'subjects']);

export const invalidateSubjectTimerQueries = () => invalidate(queryClient, SUBJECT_KEYS);

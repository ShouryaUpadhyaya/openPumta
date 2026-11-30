import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeleteHabit, useToggleHabitCompletion } from '@/hooks/useHabits';
import { useDeleteSubject, useDeleteSubjectLog } from '@/hooks/useSubjects';

const response = { data: { data: {} } };
vi.mock('@/lib/api', () => ({
  default: {
    get: vi.fn(async () => response),
    patch: vi.fn(async () => response),
    delete: vi.fn(async () => response),
  },
}));

describe('lists that show a change made elsewhere are refreshed', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const isStale = (key: string) => client.getQueryState([key])?.isInvalidated;
  const run = async (hook: () => { mutateAsync: (v: never) => Promise<unknown> }, vars: unknown) =>
    renderHook(hook, { wrapper }).result.current.mutateAsync(vars as never);

  beforeEach(() => {
    client = new QueryClient();
    for (const key of [
      'subjects',
      'subjectLogs',
      'archivedSubjects',
      'archivedHabits',
      'dashboardStats',
      'timeline',
      'subjectsWithLogs21',
      'habitsWithLogs',
    ])
      client.setQueryData([key], []);
  });

  it('archiving a subject or habit shows it in the archive', async () => {
    await run(useDeleteSubject, 1);
    expect(isStale('archivedSubjects')).toBe(true);
    await run(useDeleteHabit, 1);
    expect(isStale('archivedHabits')).toBe(true);
    expect(isStale('habitsWithLogs')).toBe(true);
  });

  it('ticking a habit updates the stats', async () => {
    await run(useToggleHabitCompletion, { habitId: 1 });
    expect(isStale('dashboardStats')).toBe(true);
    expect(isStale('timeline')).toBe(true);
  });

  it('deleting a session updates every list of sessions', async () => {
    await run(useDeleteSubjectLog, { subjectId: 1, logId: 1 });
    expect(isStale('subjectLogs')).toBe(true);
    expect(isStale('subjectsWithLogs21')).toBe(true);
  });
});

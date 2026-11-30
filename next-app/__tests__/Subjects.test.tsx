import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Subjects from '@/app/components/Home/Subjects';
import { useAuthStore } from '@/store/useAuthStore';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/useHabits', () => ({ useHabits: () => ({ data: [] }) }));
vi.mock('@/app/components/Home/Subjects/AddSubjectDialog', () => ({
  AddSubjectDialog: () => null,
}));
vi.mock('@/app/components/Home/Subjects/EditSubjectDialog', () => ({
  EditSubjectDialog: () => null,
}));
vi.mock('@/app/components/Home/Subjects/SubjectLogsDialog', () => ({ default: () => null }));
vi.mock('@/hooks/useSubjects', () => ({
  useDeleteSubject: () => ({ mutate: vi.fn() }),
  useSubjects: () => ({
    isLoading: false,
    data: [
      {
        id: 1,
        name: 'Maths',
        subjectLogs: [{ id: 1, startedAt: new Date(2026, 5, 10, 12).toISOString() }],
      },
    ],
  }),
}));

afterEach(() => vi.useRealTimers());

it('keeps counting the running session in the total', () => {
  useAuthStore.setState({ loading: false });
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 10, 12, 1));
  render(<Subjects />);
  expect(screen.getByText('00:01:00')).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByText('00:01:05')).toBeInTheDocument();
});

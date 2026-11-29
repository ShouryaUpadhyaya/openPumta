import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import confetti from 'canvas-confetti';
import HabitsPage from '@/app/habits/page';
import { useHabitDashboard, useHabitsWithLogs } from '@/hooks/useHabits';

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('@/hooks/useSubjects', () => ({ useSubjects: () => ({ data: [] }) }));
vi.mock('@/hooks/useHabits', () => ({
  useHabitDashboard: vi.fn(),
  useHabitsWithLogs: vi.fn(),
  useToggleHabitCompletion: () => ({ mutate: vi.fn() }),
  useDeleteHabit: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/app/components/Habits/AddHabitDialog', () => ({ AddHabitDialog: () => null }));
vi.mock('@/app/components/Habits/EditHabitDialog', () => ({ EditHabitDialog: () => null }));
vi.mock('@/app/components/Habits/ArchivedHabitsPanel', () => ({ ArchivedHabitsPanel: () => null }));

const habits = [
  { id: 1, name: 'Read' },
  { id: 2, name: 'Run' },
];
const loading = { data: undefined, isLoading: true } as never;
const day = (doneIds: number[]) =>
  ({
    data: { habits, todayStats: doneIds.map((habitId) => ({ habitId })) },
    isLoading: false,
  }) as never;

describe('habits page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 10, 12));
    vi.mocked(confetti).mockClear();
    vi.mocked(useHabitsWithLogs).mockReturnValue({ data: [] } as never);
  });
  afterEach(() => vi.useRealTimers());

  it('marks the selected day in the heatmap, not today', () => {
    vi.mocked(useHabitDashboard).mockImplementation((date) =>
      day(date === '2026-06-09' ? [1] : []),
    );
    const { container } = render(<HabitsPage />);
    (container.querySelector('svg.lucide-chevron-left')!.parentElement as HTMLElement).click();
    return screen.findByText('2026-06-09').then(() => {
      expect(screen.getAllByTitle('2026-06-09')[0]).toHaveClass('bg-primary');
      expect(screen.getAllByTitle('2026-06-10')[0]).not.toHaveClass('bg-primary');
    });
  });

  it('celebrates a habit being ticked, but not opening the page', () => {
    vi.mocked(useHabitDashboard).mockReturnValue(loading);
    const { rerender } = render(<HabitsPage />);
    vi.mocked(useHabitDashboard).mockReturnValue(day([1, 2]));
    rerender(<HabitsPage />);
    expect(confetti).not.toHaveBeenCalled();

    vi.mocked(useHabitDashboard).mockReturnValue(day([1]));
    rerender(<HabitsPage />);
    vi.mocked(useHabitDashboard).mockReturnValue(day([1, 2]));
    rerender(<HabitsPage />);
    expect(confetti).toHaveBeenCalledTimes(1);
  });
});

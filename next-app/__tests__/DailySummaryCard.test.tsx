import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import DailySummaryCard from '@/app/components/stats/main/DailySummaryCard';
import { useAuthStore } from '@/store/useAuthStore';

it('shows a session after midnight in the timetable of the day it counts towards', () => {
  Element.prototype.scrollTo = () => {};
  useAuthStore.setState({ user: { id: 1, startOfDay: '05:00' } as never });
  const at = (h: number, m: number) => new Date(2026, 5, 11, h, m).toISOString();
  render(
    <DailySummaryCard
      selectedDate={new Date(2026, 5, 10)}
      timeline={[
        {
          id: '1',
          type: 'subject',
          name: 'Maths',
          startedAt: at(1, 0),
          endedAt: at(1, 20),
          duration: 1200,
        },
      ]}
      dailyHours={0}
      avgDailyHours={0}
      currentStreak={0}
    />,
  );
  expect(screen.getByTitle('01:00')).toHaveClass('bg-primary');
  expect(screen.getByTitle('01:10')).toHaveClass('bg-primary');
  expect(screen.getByTitle('01:20')).not.toHaveClass('bg-primary');
});

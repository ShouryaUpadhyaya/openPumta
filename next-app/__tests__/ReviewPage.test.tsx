import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import ReviewPage from '@/app/review/page';
import { useAuthStore } from '@/store/useAuthStore';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const loadedDates = () =>
  vi
    .mocked(api.get)
    .mock.calls.filter(([url]) => url === '/daily-rating/date')
    .map(([, config]) => config!.params.date);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 5, 11, 1), toFake: ['Date'] }); // 01:00
  useAuthStore.setState({ user: { id: 1, startOfDay: '05:00' } as never });
  window.scrollTo = vi.fn() as never;
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as never;
  vi.mocked(api.get).mockImplementation(async (url) =>
    url === '/daily-rating/stats'
      ? { data: { data: { history: [] } } }
      : { data: { data: { rating: null, template: null } } },
  );
});
afterEach(() => {
  vi.useRealTimers();
  useAuthStore.setState({ user: null });
});

it('opens the day that has not ended yet after midnight, also from the Today button', async () => {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewPage />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(loadedDates()).toEqual(['2026-06-10']));
  expect(screen.getByText('Today')).toBeInTheDocument();

  fireEvent.click(container.querySelector('svg.lucide-chevron-left')!.closest('button')!);
  await waitFor(() => expect(loadedDates()).toContain('2026-06-09'));

  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Today' })).toBeNull());
  expect(loadedDates()).not.toContain('2026-06-11');
});

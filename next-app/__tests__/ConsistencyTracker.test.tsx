import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import ConsistencyTracker from '@/app/components/stats/main/ConsistencyTracker';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn() } }));

const daysAgo = (n: number) => new Date(2026, 5, 30 - n, 12).toISOString();
const allLogs = Array.from({ length: 30 }, (_, i) => ({ startedAt: daysAgo(i) }));
const since = (from: string) => [
  { id: 1, name: 'Read', log: allLogs.filter((l) => l.startedAt >= from) },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 5, 30, 13));
});
afterEach(() => vi.useRealTimers());

it('loads older days instead of showing them as missed', async () => {
  vi.mocked(api.get).mockImplementation(async (_url, config) => ({
    data: { data: since(config?.params.from) },
  }));
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <ConsistencyTracker
        habits={since(daysAgo(21)) as never}
        selectedDate={new Date(2026, 5, 30)}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByText('100% Overall')).toBeInTheDocument();

  fireEvent.change(container.querySelector('input[type=date]')!, {
    target: { value: '2026-06-01' },
  });
  expect(await screen.findByText('100% Overall')).toBeInTheDocument();
});

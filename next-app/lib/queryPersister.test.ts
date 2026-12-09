import { dehydrate, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCachePersister, shouldPersistQuery } from './queryPersister';

const KEY = 'REACT_QUERY_OFFLINE_CACHE';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it('drops the oldest entries instead of filling up localStorage', () => {
  const client = new QueryClient();
  const now = Date.now();
  client.setQueryData(['old'], 'x'.repeat(1_500_000), { updatedAt: now - 1000 });
  client.setQueryData(['new'], 'y'.repeat(1_500_000), { updatedAt: now });

  createCachePersister(localStorage).persistClient({
    timestamp: now,
    buster: '',
    clientState: dehydrate(client),
  });
  vi.advanceTimersByTime(2000);

  const saved = JSON.parse(localStorage.getItem(KEY)!);
  expect(saved.clientState.queries.map((q: { queryKey: string[] }) => q.queryKey[0])).toEqual([
    'new',
  ]);
});

it('does not keep data that is older than a day', () => {
  const client = new QueryClient();
  client.setQueryData(['fresh'], 1);
  client.setQueryData(['stale'], 1, { updatedAt: Date.now() - 25 * 60 * 60 * 1000 });
  const { queries } = dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery });
  expect(queries.map((q) => q.queryKey[0])).toEqual(['fresh']);
});

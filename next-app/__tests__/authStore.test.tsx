import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { useDailyRatingByDate } from '@/hooks/useRatings';
import { useAuthStore } from '@/store/useAuthStore';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const guest = { id: 9, isGuest: true };
const httpError = (status: number) => Object.assign(new Error('failed'), { response: { status } });

describe('signing in when the app opens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    queryClient.clear();
    useAuthStore.setState({ user: null, loading: true });
    vi.mocked(api.post).mockResolvedValue({ data: guest });
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
  });

  it('creates a guest when nobody is signed in', async () => {
    vi.mocked(api.get).mockRejectedValue(httpError(401));
    await useAuthStore.getState().fetchUser();
    expect(useAuthStore.getState().user?.id).toBe(9);
  });

  it.each([
    ['the server fails', httpError(500)],
    ['offline', new Error('Network Error')],
  ])('does not replace the account with a guest when %s', async (_, error) => {
    vi.useFakeTimers();
    vi.mocked(api.get).mockRejectedValue(error);
    await useAuthStore.getState().fetchUser();
    expect(api.post).not.toHaveBeenCalled();

    vi.mocked(api.get).mockResolvedValue({ data: { id: 1, isGuest: false } });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(useAuthStore.getState().user?.id).toBe(1);
    vi.useRealTimers();
  });

  it('loads the page even when its data was requested before the account was known', async () => {
    let answer: (v: unknown) => void = () => {};
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === '/auth/user') return { data: { id: 1, isGuest: false } };
      if (url === '/users/lifetime-focus') return { data: { data: { lifetimeFocusMs: 0 } } };
      return new Promise((resolve) => (answer = resolve));
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useDailyRatingByDate('2026-06-10'), { wrapper });

    await act(() => useAuthStore.getState().fetchUser());
    answer({ data: { data: { rating: null, template: null } } });
    await waitFor(() => expect(result.current.data).toBeDefined());
  });
});

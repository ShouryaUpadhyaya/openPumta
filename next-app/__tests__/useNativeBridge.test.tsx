import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import { useNativeBridge } from '@/hooks/useNativeBridge';
import { useNativeApp, type NativeMessage } from '@/lib/nativeApp';
import { useAuthStore } from '@/store/useAuthStore';

const push = vi.fn();
const router = { push };
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/' }));
vi.mock('@/lib/api', () => ({ default: { post: vi.fn() } }));

const reminders = [
  { id: 'review:2026-11-10', at: '2026-11-10T16:00:00Z', title: 'Daily review', body: '' },
];
let upcoming: { userId: number; pushRegistered: boolean };
const fetchMock = vi.fn(async (url: string) => {
  void url;
  return { ok: true, json: async () => ({ data: { ...upcoming, reminders } }) };
});

const sent = () =>
  vi
    .mocked(window.ReactNativeWebView!.postMessage)
    .mock.calls.map(([data]) => JSON.parse(data) as { type: string; reminders?: unknown[] });
const lastReplace = () => sent().findLast((m) => m.type === 'reminders:replace');

const receive = (detail: NativeMessage) =>
  act(() => {
    window.dispatchEvent(new CustomEvent('openpumta:native', { detail }));
  });
const status = (pushToken: string | null = null) =>
  receive({ type: 'status', granted: true, canAskAgain: true, pushToken });
const settle = () => act(() => vi.advanceTimersByTimeAsync(2000));

let queryClient: QueryClient;
const mount = (authRoute = false) => {
  const Bridge = () => {
    useNativeBridge(authRoute);
    return null;
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <Bridge />
    </QueryClientProvider>,
  );
};

const logIn = (id: number | null) =>
  useAuthStore.setState({
    user: id === null ? null : { id, email: null, name: null, avatarUrl: null, isGuest: false },
    loading: false,
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(api.post).mockResolvedValue({});
  window.ReactNativeWebView = { postMessage: vi.fn() };
  useNativeApp.setState({ status: null });
  queryClient = new QueryClient();
  upcoming = { userId: 1, pushRegistered: false };
  logIn(1);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.ReactNativeWebView;
});

describe('useNativeBridge', () => {
  it('does nothing in a browser', async () => {
    delete window.ReactNativeWebView;
    mount();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives the phone the reminders once it has said hello', async () => {
    mount();
    expect(sent()).toEqual([{ type: 'hello' }]);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled(); // an old app that never answers

    status();
    await settle();
    expect(lastReplace()).toEqual({ type: 'reminders:replace', userId: 1, reminders });
  });

  it('leaves reminders to the server when this phone gets pushes', async () => {
    upcoming.pushRegistered = true;
    mount();
    status('ExponentPushToken[x]');
    await settle();
    expect(api.post).toHaveBeenCalledWith('/users/push-token', {
      expoPushToken: 'ExponentPushToken[x]',
    });
    expect(lastReplace()?.reminders).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('schedules on the phone when registering for pushes failed', async () => {
    vi.mocked(api.post).mockRejectedValue(new Error('offline'));
    mount();
    status('ExponentPushToken[x]');
    await settle();
    expect(lastReplace()?.reminders).toEqual(reminders);
  });

  it('switches server push off when the phone schedules reminders itself', async () => {
    upcoming.pushRegistered = true;
    mount();
    status();
    await settle();
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/push', { method: 'DELETE' });
    expect(lastReplace()?.reminders).toEqual(reminders);
  });

  it('syncs again on resume and when habit data changes, but not for other data', async () => {
    mount();
    status();
    await settle();
    fetchMock.mockClear();

    act(() => void queryClient.setQueryData(['subjects'], []));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(0);

    act(() => void queryClient.setQueryData(['habitDashboard', 'x'], {}));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    receive({ type: 'resume' });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drops a list that belongs to another account', async () => {
    upcoming.userId = 2;
    mount();
    status();
    await settle();
    expect(lastReplace()).toBeUndefined();
  });

  it('clears the phone after logging out, but not when the user is just missing', async () => {
    logIn(null);
    const { unmount } = mount(false);
    status();
    await settle();
    expect(sent()).toEqual([{ type: 'hello' }]);
    unmount();

    mount(true);
    expect(sent().at(-1)).toEqual({ type: 'account:clear' });
  });

  it('opens the page of a tapped notification', () => {
    mount();
    status();
    receive({ type: 'open', path: '/review' });
    expect(push).toHaveBeenCalledWith('/review');
  });
});

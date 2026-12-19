import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectNativeApp, useNativeApp } from '@/lib/nativeApp';
import { useNativeTimerAlert } from '@/hooks/useNativeTimerAlert';
import { useAuthStore } from '@/store/useAuthStore';
import { useTimerStore } from '@/store/useTimerStore';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn(), patch: vi.fn(async () => ({})) } }));

const START = Date.parse('2026-11-10T10:00:00Z');
const MINUTE = 60_000;
let disconnect: () => void;

const sent = () =>
  vi.mocked(window.ReactNativeWebView!.postMessage).mock.calls.map(([d]) => JSON.parse(d));
const status = (granted: boolean) =>
  act(() => {
    window.dispatchEvent(
      new CustomEvent('openpumta:native', {
        detail: { type: 'status', granted, canAskAgain: true, pushToken: null },
      }),
    );
  });
const session = (phase: 'work' | 'shortBreak' | 'idle', minutes = 25) =>
  act(() =>
    useTimerStore.setState({
      phase,
      running: phase !== 'idle',
      phaseStartedAt: phase === 'idle' ? null : Date.now(),
      durationMs: minutes * MINUTE,
    }),
  );

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  window.ReactNativeWebView = { postMessage: vi.fn() };
  useNativeApp.setState({ status: null });
  useAuthStore.setState({
    user: { id: 1, email: null, name: null, avatarUrl: null, isGuest: true },
    loading: false,
  });
  useTimerStore.setState({ mode: 'pomodoro', activeSubjectId: 1 });
  useTimerStore.getState().setSettings({ notificationsEnabled: true });
  session('idle');
  disconnect = connectNativeApp(() => {});
});
afterEach(() => {
  disconnect();
  vi.useRealTimers();
  delete window.ReactNativeWebView;
  Reflect.deleteProperty(window, 'Notification'); // the stand-in connectNativeApp installs
});

describe('useNativeTimerAlert', () => {
  it('schedules the end of each phase and cancels it when the timer stops', async () => {
    renderHook(() => useNativeTimerAlert());
    status(true);
    expect(sent().at(-1)).toEqual({ type: 'timer:clear' });

    session('work', 25);
    expect(sent().at(-1)).toMatchObject({
      type: 'timer:set',
      endsAt: START + 25 * MINUTE,
      title: 'Focus Session Complete!',
    });

    vi.setSystemTime(START + 25 * MINUTE);
    session('shortBreak', 5);
    expect(sent().at(-1)).toMatchObject({
      endsAt: START + 30 * MINUTE,
      title: 'Break Complete!',
    });

    await act(() => useTimerStore.getState().skipBreak());
    expect(sent().at(-1)).toEqual({ type: 'timer:clear' });
  });

  it('keeps the alert when the server does not answer', () => {
    renderHook(() => useNativeTimerAlert());
    status(true);
    session('work');
    act(() => useAuthStore.setState({ user: null }));
    expect(sent().at(-1)).toMatchObject({ type: 'timer:set' });
  });

  it('has nothing to count down to in stopwatch mode or after the end', () => {
    renderHook(() => useNativeTimerAlert());
    status(true);
    act(() => useTimerStore.setState({ mode: 'stopwatch' }));
    session('work');
    expect(sent().some((m) => m.type === 'timer:set')).toBe(false);

    act(() => useTimerStore.setState({ mode: 'pomodoro', phaseStartedAt: START - 60 * MINUTE }));
    expect(sent().some((m) => m.type === 'timer:set')).toBe(false);
  });

  it('offers alerts once, at the first session, and turns them on when allowed', async () => {
    useTimerStore.getState().setSettings({ notificationsEnabled: false });
    renderHook(() => useNativeTimerAlert());
    status(false);
    expect(sent().some((m) => m.type === 'notifications:request')).toBe(false);

    session('work');
    expect(sent().at(-2)).toEqual({ type: 'notifications:request' });
    status(true);
    await act(async () => {});
    expect(sent().at(-1)).toMatchObject({ type: 'timer:set' });

    // Switched off later on: stays off
    act(() => useTimerStore.getState().setSettings({ notificationsEnabled: false }));
    session('idle');
    session('work');
    expect(sent().at(-1)).toEqual({ type: 'timer:clear' });
    expect(sent().filter((m) => m.type === 'notifications:request')).toHaveLength(1);
  });

  it('makes the notification switch in Settings work inside the app', async () => {
    status(false);
    expect(Notification.permission).toBe('default');
    const answer = Notification.requestPermission();
    status(true);
    expect(await answer).toBe('granted');
  });
});

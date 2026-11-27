import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDayStart, useSelectedDate, useToday } from '@/hooks/useToday';
import { useAuthStore } from '@/store/useAuthStore';
import { getLocalIsoDate } from '@/lib/utils';

const at = (day: number, h: number, m = 0) => new Date(2026, 5, day, h, m);
const jumpTo = (date: Date) =>
  act(() => {
    vi.setSystemTime(date);
    vi.advanceTimersByTime(31_000);
  });

describe('a page left open overnight', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(10, 22));
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('moves on to the new day when it was showing today', () => {
    const { result } = renderHook(() => useSelectedDate(useToday()));
    expect(getLocalIsoDate(result.current[0])).toBe('2026-06-10');
    jumpTo(at(11, 0, 1));
    expect(getLocalIsoDate(result.current[0])).toBe('2026-06-11');
  });

  it('stays on a past day the user opened, and can go back to today', () => {
    const { result } = renderHook(() => useSelectedDate(useToday()));
    act(() => result.current[1](at(8, 12)));
    jumpTo(at(11, 0, 1));
    expect(getLocalIsoDate(result.current[0])).toBe('2026-06-08');

    act(() => result.current[1](new Date()));
    jumpTo(at(12, 9));
    expect(getLocalIsoDate(result.current[0])).toBe('2026-06-12');
  });

  it('does not switch days while the user is typing, but does when they come back', () => {
    const { result } = renderHook(() => useSelectedDate(useToday()));
    document.body.innerHTML = '<textarea></textarea>';
    document.querySelector('textarea')!.focus();
    jumpTo(at(11, 0, 1));
    expect(getLocalIsoDate(result.current[0])).toBe('2026-06-10');

    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(getLocalIsoDate(result.current[0])).toBe('2026-06-11');
  });

  it("starts the user's day at their start-of-day time", () => {
    useAuthStore.setState({ user: { id: 1, startOfDay: '05:00' } as never });
    const { result } = renderHook(() => useDayStart());
    jumpTo(at(11, 1));
    expect(result.current).toEqual(at(10, 5));
    jumpTo(at(11, 5, 1));
    expect(result.current).toEqual(at(11, 5));
  });
});

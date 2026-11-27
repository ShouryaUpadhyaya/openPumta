import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { getLogicalIsoDate, getStartOfDay } from '@/lib/dateUtils';
import { getLocalIsoDate, parseLocalIsoDate } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';

const CHECK_MS = 30_000;

// One clock for the whole page, so everything that shows "today" moves on together
let now = Date.now();
let interval: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

const update = () => {
  now = Date.now();
  listeners.forEach((listener) => listener());
};

const isTyping = () =>
  !!document.activeElement?.closest('input, textarea, [contenteditable="true"]');

const onInterval = () => {
  // Someone writing their review past midnight should be able to finish it
  if (!isTyping()) update();
};

const onVisible = () => {
  if (document.visibilityState === 'visible') update();
};

const subscribe = (listener: () => void) => {
  if (listeners.size === 0) {
    interval = setInterval(onInterval, CHECK_MS);
    document.addEventListener('visibilitychange', onVisible);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
};

const useClock = <T extends string | number>(read: (now: Date) => T): T => {
  const getSnapshot = () => {
    if (listeners.size === 0) now = Date.now();
    return read(new Date(now));
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

/** The current calendar day (local midnight). Re-renders when the date changes. */
export const useToday = (): Date => {
  const dateStr = useClock(getLocalIsoDate);
  return useMemo(() => parseLocalIsoDate(dateStr), [dateStr]);
};

/** When the user's current day began, by their start-of-day setting. Re-renders on a new day. */
export const useDayStart = (): Date => {
  const { user } = useAuthStore();
  const offset = user?.startOfDay || '00:00';
  const start = useClock((date) => getStartOfDay(offset, date).getTime());
  return useMemo(() => new Date(start), [start]);
};

/** Returns the day ("YYYY-MM-DD") a moment counts towards, by the start-of-day setting. */
export const useDayOf = () => {
  const { user } = useAuthStore();
  const offset = user?.startOfDay || '00:00';
  return useCallback((at: Date | string | number) => getLogicalIsoDate(offset, at), [offset]);
};

/** A date picker's state that stays on today when a new day starts, unless a past day is open. */
export const useSelectedDate = (today: Date) => {
  const [picked, setPicked] = useState<Date | null>(null);
  const selectedDate = picked ?? today;

  const setSelectedDate = useCallback(
    (next: Date | ((current: Date) => Date)) =>
      setPicked((current) => {
        const date = typeof next === 'function' ? next(current ?? today) : next;
        return getLocalIsoDate(date) === getLocalIsoDate(today) ? null : date;
      }),
    [today],
  );

  return [selectedDate, setSelectedDate] as const;
};

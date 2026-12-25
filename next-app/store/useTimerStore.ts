'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '@/lib/api';
import { invalidateSubjectTimerQueries } from '@/lib/queryClient';
import { getStartOfDay, getEndOfDay } from '@/lib/dateUtils';
import { useAuthStore } from '@/store/useAuthStore';
import { syncAcrossTabs } from '@/store/syncAcrossTabs';

// Close the subject's open log. The day window lets the server auto-complete linked habits
// against the user's start-of-day instead of server midnight.
const endSubjectLog = async (subjectId: number, endedAt: Date) => {
  const offset = useAuthStore.getState().user?.startOfDay || '00:00';
  await api.patch(`/subject/${subjectId}/endTimer`, {
    endedAt,
    // The day the session ended on: a missed ending may only be noticed the next morning
    from: getStartOfDay(offset, endedAt).toISOString(),
    to: getEndOfDay(offset, endedAt).toISOString(),
  });
  await invalidateSubjectTimerQueries();
  useAuthStore.getState().fetchLifetimeFocus();
};

const isNotFound = (error: unknown) =>
  (error as { response?: { status?: number } })?.response?.status === 404;

// Starting and ending wait for the server. While one is under way every further request is
// ignored: the engine asks for a due transition on each tick, and buttons get double-clicked.
let busy: Promise<void> | null = null;
const exclusively = (action: () => Promise<void>): Promise<void> => {
  // Other tabs run the same timer: take turns, and start from what the previous tab saved
  const takeTurn = async () => {
    await useTimerStore.persist.rehydrate();
    await action();
  };
  const start = async () => {
    if (navigator.locks) await navigator.locks.request('timer-storage', takeTurn);
    else await takeTurn();
  };
  busy ??= start().finally(() => {
    busy = null;
  });
  return busy;
};

// After a failure (e.g. offline) don't ask the server again on every tick
const AUTO_RETRY_MS = 30_000;
let autoRetryAt = 0;

export type TimerPhase = 'work' | 'shortBreak' | 'longBreak' | 'idle';
export type TimerMode = 'pomodoro' | 'stopwatch';

interface TimerSettings {
  workDuration: number;
  shortBreakDuration: number;
  longBreakDuration: number;
  autoStartBreaks: boolean;
  autoStartWork: boolean;
  notificationsEnabled: boolean;
}

interface TimerState {
  // Core State
  phase: TimerPhase;
  running: boolean;
  mode: TimerMode;
  activeSubjectId: number | null;
  /** User the session belongs to — timer state is persisted per browser, not per account */
  ownerId?: number;
  phaseStartedAt: number | null;
  durationMs: number;
  completedPomodoros: number;

  // Settings & UI
  settings: TimerSettings;
  showProgressBar: boolean;
  showAvatar: boolean;
  /** The separate free-running stopwatch on the timer page (off by default) */
  showStopwatch: boolean;
  workColor: string;
  shortBreakColor: string;
  longBreakColor: string;

  // Actions
  setMode: (mode: TimerMode) => void;
  setShowProgressBar: (show: boolean) => void;
  setShowAvatar: (show: boolean) => void;
  setShowStopwatch: (show: boolean) => void;
  setSettings: (settings: Partial<TimerSettings>) => void;
  setColors: (work: string, short: string, long: string) => void;

  startWork: (subjectId: number) => Promise<void>;
  endWork: (manual?: boolean) => Promise<void>;
  completeBreak: () => Promise<void>;
  skipBreak: () => Promise<void>;
  /** Ends the subject's session, if any, and stops offering it (it is being archived). */
  dropSubject: (subjectId: number) => Promise<void>;
  reset: () => void;
}

const STOPPED = { phase: 'idle', running: false, phaseStartedAt: null, durationMs: 0 } as const;

export const useTimerStore = create<TimerState>()(
  persist(
    (set, get) => ({
      phase: 'idle',
      running: false,
      mode: 'pomodoro',
      activeSubjectId: null,
      phaseStartedAt: null,
      durationMs: 0,
      completedPomodoros: 0,

      settings: {
        workDuration: 60 * 60 * 1000,
        shortBreakDuration: 5 * 60 * 1000,
        longBreakDuration: 15 * 60 * 1000,
        autoStartBreaks: false,
        autoStartWork: false,
        notificationsEnabled: false,
      },
      showProgressBar: true,
      showAvatar: false,
      showStopwatch: false,
      workColor: '#f97316',
      shortBreakColor: '#22c55e',
      longBreakColor: '#3b82f6',

      // A running focus session carries over (only the display changes). Breaks only exist in
      // pomodoro mode, so switching to the stopwatch ends the current one.
      setMode: (mode) =>
        set((state) =>
          mode === 'stopwatch' && (state.phase === 'shortBreak' || state.phase === 'longBreak')
            ? { mode, phase: 'idle', running: false, phaseStartedAt: null, durationMs: 0 }
            : { mode },
        ),
      setShowProgressBar: (showProgressBar) => set({ showProgressBar }),
      setShowAvatar: (showAvatar) => set({ showAvatar }),
      setShowStopwatch: (showStopwatch) => set({ showStopwatch }),
      setSettings: (newSettings) =>
        set((state) => ({ settings: { ...state.settings, ...newSettings } })),
      setColors: (work, short, long) =>
        set({ workColor: work, shortBreakColor: short, longBreakColor: long }),

      startWork: (subjectId) =>
        run('start timer', () => {
          const { phase, running, activeSubjectId } = get();
          // Pressing play on the running subject ends its session
          return phase === 'work' && running && activeSubjectId === subjectId
            ? finishWork(Date.now())
            : beginWork(subjectId);
        }),

      endWork: (manual = true) =>
        run('end timer', async () => {
          const { phaseStartedAt, durationMs } = get();
          if (manual) await finishWork(Date.now());
          else if (isDue()) await finishWork((phaseStartedAt ?? 0) + durationMs);
        }),

      completeBreak: () =>
        run('complete break', async () => {
          if (isDue()) await finishBreak();
        }),

      skipBreak: () => run('skip break', finishBreak),

      dropSubject: async (subjectId) => {
        if (get().activeSubjectId !== subjectId) return;
        if (get().phase === 'work') await get().endWork(true);
        // No break either: it would lead back into this subject
        set({ ...STOPPED, activeSubjectId: null });
      },

      reset: () => {
        const state = get();
        // Close the running session now; otherwise it stays open server-side and the next
        // start closes it late, crediting the idle time in between as focus time.
        if (state.phase === 'work' && state.running && state.activeSubjectId) {
          endSubjectLog(state.activeSubjectId, new Date()).catch((e) =>
            console.error('Failed to end timer on reset:', e),
          );
        }
        set({ ...STOPPED, completedPomodoros: 0 });
      },
    }),
    {
      name: 'timer-storage',
    },
  ),
);

syncAcrossTabs(useTimerStore, (state, previous) => {
  // A session was started or ended in the other tab, so today's totals changed
  if (state.phaseStartedAt !== previous.phaseStartedAt) invalidateSubjectTimerQueries();
});

const isDue = () => {
  const { phaseStartedAt, durationMs } = useTimerStore.getState();
  const now = Date.now();
  return !!phaseStartedAt && now >= phaseStartedAt + durationMs && now >= autoRetryAt;
};

/** Throws, leaving the session running, when the server could not be told. */
const finishWork = async (endedAt: number) => {
  const state = useTimerStore.getState();
  if (state.phase !== 'work' || !state.activeSubjectId) return;
  try {
    await endSubjectLog(state.activeSubjectId, new Date(endedAt));
  } catch (e) {
    // 404: the log was already closed on another device, so there is nothing left to end
    if (!isNotFound(e)) throw e;
    await invalidateSubjectTimerQueries();
  }

  // Reset while waiting for the server
  if (useTimerStore.getState().phaseStartedAt !== state.phaseStartedAt) return;

  // Only a full-length session is a pomodoro and earns a break; the time worked is saved either way
  const stoppedEarly = endedAt < (state.phaseStartedAt ?? 0) + state.durationMs;
  if (state.mode === 'stopwatch' || stoppedEarly) {
    useTimerStore.setState(STOPPED);
    return;
  }

  const nextCompleted = state.completedPomodoros + 1;
  const isLongBreak = nextCompleted % 4 === 0;
  useTimerStore.setState({
    completedPomodoros: nextCompleted,
    phase: isLongBreak ? 'longBreak' : 'shortBreak',
    running: true,
    phaseStartedAt: Date.now(),
    durationMs: isLongBreak ? state.settings.longBreakDuration : state.settings.shortBreakDuration,
  });
};

const beginWork = async (subjectId: number) => {
  const state = useTimerStore.getState();

  // 1. If switching subjects, end the previous session
  if (state.phase === 'work' && state.activeSubjectId) {
    try {
      await endSubjectLog(state.activeSubjectId, new Date());
      useTimerStore.setState(STOPPED);
    } catch (e) {
      console.error('Failed to end previous timer:', e);
    }
  }

  // 2. Start new backend log
  try {
    await api.patch(`/subject/${subjectId}/startTimer`);
  } catch (e) {
    // The subject was archived; forget it so auto-start doesn't keep asking for it
    if (isNotFound(e)) useTimerStore.setState({ ...STOPPED, activeSubjectId: null });
    throw e;
  }
  await invalidateSubjectTimerQueries();

  // 3. Update local state
  useTimerStore.setState({
    activeSubjectId: subjectId,
    ownerId: useAuthStore.getState().user?.id,
    phase: 'work',
    running: true,
    phaseStartedAt: Date.now(),
    durationMs: state.settings.workDuration,
  });
};

const finishBreak = async () => {
  const { phase, settings, activeSubjectId } = useTimerStore.getState();
  if (phase === 'work' || phase === 'idle') return;
  if (settings.autoStartWork && activeSubjectId) await beginWork(activeSubjectId);
  else useTimerStore.setState(STOPPED);
};

// The API client shows the error; the session stays as it is so it can be tried again
const run = (what: string, action: () => Promise<void>) =>
  exclusively(async () => {
    try {
      await action();
    } catch (e) {
      autoRetryAt = Date.now() + AUTO_RETRY_MS;
      console.error(`Failed to ${what}:`, e);
    }
  });

const IDLE_SESSION = { ...STOPPED, activeSubjectId: null, completedPomodoros: 0 };

// When a different account signs in on this browser, drop the previous account's session
// instead of showing it as running (and closing someone else's subject log on stop).
// State saved before ownerId existed is adopted by whoever is signed in.
useAuthStore.subscribe(({ user }) => {
  if (!user) return;
  const { ownerId } = useTimerStore.getState();
  if (ownerId === user.id) return;
  useTimerStore.setState(
    ownerId === undefined ? { ownerId: user.id } : { ...IDLE_SESSION, ownerId: user.id },
  );
});

import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { postToNative, requestNativePermission, useNativeApp } from '@/lib/nativeApp';
import { useAuthStore } from '@/store/useAuthStore';
import { useTimerStore } from '@/store/useTimerStore';

const OFFERED_KEY = 'openpumta-timer-alerts-offered';

/** Same words as the in-page toast in useTimerEngine */
const ALERTS = {
  work: { title: 'Focus Session Complete!', body: 'Great job! Time for a break.' },
  break: { title: 'Break Complete!', body: 'Time to get back to work!' },
};

/** Keeps the Android app told when the running session ends, so it can alert from outside */
export function useNativeTimerAlert() {
  const isNative = useNativeApp((s) => s.status !== null);
  const loggedIn = useAuthStore((s) => s.user !== null);
  const { counting, phase, phaseStartedAt, durationMs, enabled, setSettings } = useTimerStore(
    useShallow((s) => ({
      counting: s.running && s.mode === 'pomodoro' && s.phase !== 'idle',
      phase: s.phase,
      phaseStartedAt: s.phaseStartedAt,
      durationMs: s.durationMs,
      enabled: s.settings.notificationsEnabled,
      setSettings: s.setSettings,
    })),
  );

  // Alerts are off by default, but on a phone they are the point. Offer them once, at the first
  // session; after that the switch in Settings decides.
  useEffect(() => {
    if (!isNative || !counting || localStorage.getItem(OFFERED_KEY)) return;
    localStorage.setItem(OFFERED_KEY, '1');
    if (enabled) return;
    requestNativePermission().then((granted) => {
      if (granted) setSettings({ notificationsEnabled: true });
    });
  }, [isNative, counting, enabled, setSettings]);

  useEffect(() => {
    // No user can also mean that the server didn't answer; the session still runs then. Logging
    // out clears the alert through account:clear (useNativeBridge).
    if (!isNative || !loggedIn) return;
    const endsAt = (phaseStartedAt ?? 0) + durationMs;
    if (enabled && counting && endsAt > Date.now()) {
      postToNative({ type: 'timer:set', endsAt, ...ALERTS[phase === 'work' ? 'work' : 'break'] });
    } else {
      postToNative({ type: 'timer:clear' });
    }
  }, [isNative, loggedIn, enabled, counting, phase, phaseStartedAt, durationMs]);
}

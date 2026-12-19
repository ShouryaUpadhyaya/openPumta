import { useCallback, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { finishGoogleSignIn } from '@/lib/googleSignIn';
import {
  connectNativeApp,
  postToNative,
  useNativeApp,
  type NativeMessage,
  type UpcomingReminder,
} from '@/lib/nativeApp';
import { useAuthStore } from '@/store/useAuthStore';

/** How far ahead the phone knows its reminders; opening the app moves this on */
const DAYS_AHEAD = 7;
const SYNC_DELAY_MS = 800;

/** Cached data that changes when a habit is ticked, a review saved or a reminder time edited */
const REMINDER_QUERIES = new Set([
  'habits',
  'habitDashboard',
  'dailyRating',
  'dailyRatingStats',
  'notificationSettings',
]);

/**
 * Give the Android app its reminders. Exactly one side sends them: if the app has a push token
 * and the server has it on file, the server pushes and the phone schedules nothing. In every
 * other case the phone schedules them and the server's push is switched off.
 */
export async function syncReminders(pushToken: string | null) {
  // Plain fetch: this runs in the background, and api would show a toast when offline
  const res = await fetch(`/api/notifications/upcoming?days=${DAYS_AHEAD}`, { cache: 'no-store' });
  if (!res.ok) return; // keep what the phone has
  const { userId, pushRegistered, reminders } = (await res.json()).data as {
    userId: number;
    pushRegistered: boolean;
    reminders: UpcomingReminder[];
  };
  if (useAuthStore.getState().user?.id !== userId) return; // switched account meanwhile

  const serverPushes = pushRegistered && pushToken !== null;
  if (pushRegistered && !serverPushes) {
    await fetch('/api/notifications/push', { method: 'DELETE' }).catch(() => {});
  }
  postToNative({ type: 'reminders:replace', userId, reminders: serverPushes ? [] : reminders });
}

/** Connects the page to the Android app it runs in; does nothing in a browser */
export function useNativeBridge(isAuthRoute: boolean) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const isNative = useNativeApp((s) => s.status !== null);
  const pushToken = useNativeApp((s) => s.status?.pushToken ?? null);
  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const requestSync = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { status } = useNativeApp.getState();
      if (!status || !useAuthStore.getState().user) return;
      syncReminders(status.pushToken).catch(() => {
        // offline: the phone keeps what it has, and the next resume tries again
      });
    }, SYNC_DELAY_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    const onMessage = (message: NativeMessage) => {
      switch (message.type) {
        case 'resume':
          requestSync();
          break;
        case 'habits:changed':
          for (const key of ['habits', 'habitDashboard', 'habitsWithLogs']) {
            queryClient.invalidateQueries({ queryKey: [key] });
          }
          requestSync();
          break;
        case 'open':
          if (message.path !== pathnameRef.current) router.push(message.path);
          break;
        case 'auth:code':
          void finishGoogleSignIn(message.code);
          break;
      }
    };
    return connectNativeApp(onMessage);
  }, [queryClient, router, requestSync]);

  // Logged in (or as someone else, or with other day settings): new list
  const { id: userId, timezone, startOfDay } = user ?? {};
  useEffect(() => {
    if (!isNative || !userId) return;
    let cancelled = false;
    (async () => {
      if (pushToken) {
        await api.post('/users/push-token', { expoPushToken: pushToken }).catch(() => {
          // not registered, so the phone schedules the reminders itself
        });
      }
      if (!cancelled) requestSync();
    })();
    return () => {
      cancelled = true;
    };
  }, [isNative, userId, timezone, startOfDay, pushToken, requestSync]);

  // Logged out. Only on the login pages: elsewhere a missing user can also be a failed request.
  const loggedOut = isAuthRoute && !loading && !user;
  useEffect(() => {
    if (isNative && loggedOut) postToNative({ type: 'account:clear' });
  }, [isNative, loggedOut]);

  useEffect(() => {
    if (!isNative) return;
    return queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === 'updated' &&
        (event.action.type === 'success' || event.action.type === 'invalidate') &&
        REMINDER_QUERIES.has(String(event.query.queryKey[0]))
      ) {
        requestSync();
      }
    });
  }, [isNative, queryClient, requestSync]);
}

import { create } from 'zustand';

/**
 * Talking to the Android app this page may be running in. The other half, which checks every
 * message, is mobile-app/src/bridge.ts; docs/MOBILE_APP.md lists them all.
 */

/** One entry of GET /api/notifications/upcoming */
export interface UpcomingReminder {
  id: string;
  at: string;
  title: string;
  body: string;
  categoryId?: string;
  data: { path: string; donePath?: string; badDayPath?: string };
}

type WebMessage =
  | { type: 'hello' }
  | { type: 'reminders:replace'; userId: number; reminders: UpcomingReminder[] }
  | { type: 'account:clear' }
  | { type: 'timer:set'; endsAt: number; title: string; body: string }
  | { type: 'timer:clear' }
  | { type: 'auth:google'; challenge: string }
  | { type: 'file:save'; name: string; mimeType: string; base64: string }
  | { type: 'notifications:request' }
  | { type: 'notifications:settings' }
  | { type: 'notifications:test' };

export interface NativeStatus {
  /** Whether Android lets the app show notifications */
  granted: boolean;
  /** False once Android refuses to show the question again; only its settings can help then */
  canAskAgain: boolean;
  /** Set when this build of the app gets its reminders pushed by the server */
  pushToken: string | null;
}

export type NativeMessage =
  | ({ type: 'status' } & NativeStatus)
  | { type: 'resume' }
  | { type: 'habits:changed' }
  | { type: 'open'; path: string }
  | { type: 'auth:code'; code: string };

/** `status` is null in a browser, and in versions of the app that can't talk to the page */
export const useNativeApp = create<{ status: NativeStatus | null }>(() => ({ status: null }));

export const isNativeApp = () => useNativeApp.getState().status !== null;

export const postToNative = (message: WebMessage) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));

/** Have the app ask for notification permission; resolves with whether it is granted */
export function requestNativePermission(): Promise<boolean> {
  if (useNativeApp.getState().status?.granted) return Promise.resolve(true);
  return new Promise((resolve) => {
    // The app answers every request with a fresh status
    const unsubscribe = useNativeApp.subscribe(({ status }) => {
      unsubscribe();
      resolve(status?.granted ?? false);
    });
    postToNative({ type: 'notifications:request' });
  });
}

type Permission = 'default' | 'granted' | 'denied';

/**
 * WebViews have no Notification API, which would leave the timer's "Desktop Notifications"
 * switch unusable. Stand in for it: permission is the app's, and showing one is left to the app,
 * which has the alert scheduled already (useNativeTimerAlert).
 */
function installNotificationApi() {
  if ('Notification' in window) return;
  class NativeNotification {
    static get permission(): Permission {
      const { status } = useNativeApp.getState();
      if (status?.granted) return 'granted';
      return status?.canAskAgain ? 'default' : 'denied';
    }
    static requestPermission = async (): Promise<Permission> =>
      (await requestNativePermission()) ? 'granted' : 'denied';
  }
  Object.assign(window, { Notification: NativeNotification });
}

/**
 * A WebView silently ignores <a download href="blob:…">, which is how the data export works.
 * Catch those clicks and let the app offer the file to save or share.
 */
function saveBlobDownloads(event: MouseEvent) {
  const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[download]');
  if (!link?.href.startsWith('blob:')) return;
  event.preventDefault();
  const name = link.download;
  // Started right away: the page revokes the address as soon as the click returns
  fetch(link.href)
    .then((res) => res.blob())
    .then((blob) => {
      const reader = new FileReader();
      reader.onload = () =>
        postToNative({
          type: 'file:save',
          name,
          mimeType: blob.type.split(';')[0],
          base64: String(reader.result).split(',')[1] ?? '',
        });
      reader.readAsDataURL(blob);
    })
    .catch((e) => console.error('Could not hand the file to the app', e));
}

/** Say hello to the app and pass on what it sends. Returns the cleanup. */
export function connectNativeApp(onMessage: (message: NativeMessage) => void) {
  if (!window.ReactNativeWebView) return () => {};
  const listener = (event: Event) => {
    const message = (event as CustomEvent<NativeMessage>).detail;
    if (message.type === 'status') {
      const { granted, canAskAgain, pushToken } = message;
      useNativeApp.setState({ status: { granted, canAskAgain, pushToken } });
      installNotificationApi();
      document.addEventListener('click', saveBlobDownloads, true); // adding it twice is a no-op
    }
    onMessage(message);
  };
  window.addEventListener('openpumta:native', listener);
  postToNative({ type: 'hello' });
  return () => window.removeEventListener('openpumta:native', listener);
}

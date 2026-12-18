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
  | { type: 'open'; path: string };

/** `status` is null in a browser, and in versions of the app that can't talk to the page */
export const useNativeApp = create<{ status: NativeStatus | null }>(() => ({ status: null }));

export const isNativeApp = () => useNativeApp.getState().status !== null;

export const postToNative = (message: WebMessage) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));

/** Say hello to the app and pass on what it sends. Returns the cleanup. */
export function connectNativeApp(onMessage: (message: NativeMessage) => void) {
  if (!window.ReactNativeWebView) return () => {};
  const listener = (event: Event) => {
    const message = (event as CustomEvent<NativeMessage>).detail;
    if (message.type === 'status') {
      const { granted, canAskAgain, pushToken } = message;
      useNativeApp.setState({ status: { granted, canAskAgain, pushToken } });
    }
    onMessage(message);
  };
  window.addEventListener('openpumta:native', listener);
  postToNative({ type: 'hello' });
  return () => window.removeEventListener('openpumta:native', listener);
}

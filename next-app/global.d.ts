declare module '*.css';

interface Window {
  /** Only there inside the Android app; use lib/nativeApp.ts instead of calling it directly */
  ReactNativeWebView?: { postMessage: (data: string) => void };
}

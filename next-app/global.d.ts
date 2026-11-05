declare module '*.css';

interface Window {
  /** Set by the Android app (mobile-app/App.tsx) once it has a push token */
  EXPO_PUSH_TOKEN?: string;
}

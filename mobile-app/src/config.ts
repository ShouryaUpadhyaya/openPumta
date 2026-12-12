// Which site the app shows. For development, e.g. with `adb reverse tcp:3000 tcp:3000`:
//   EXPO_PUBLIC_WEB_URL=http://localhost:3000 npx expo start
// (localhost rather than a LAN address: browsers only keep the login cookie, which is marked
// Secure, on https and on localhost)
export const webUrl = process.env.EXPO_PUBLIC_WEB_URL || 'https://openpumta.com/';

// RN's URL polyfill has no `origin`, so take it from the string
export const webOrigin = webUrl.match(/^https?:\/\/[^/?#]+/)?.[0] ?? webUrl;

/** Whether `url` (a page address or a bare origin) belongs to our own site */
export const isAppUrl = (url: string, origin = webOrigin) =>
  url === origin || (url.startsWith(origin) && /^[/?#]/.test(url.slice(origin.length)));

/** Dark theme of next-app/app/globals.css as hex */
export const colors = {
  background: '#0c0a09',
  foreground: '#fafaf9',
  muted: '#a6a09b',
  card: '#1c1917',
  primary: '#ff6900',
};

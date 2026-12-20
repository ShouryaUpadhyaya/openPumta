import api from '@/lib/api';
import { isNativeApp, postToNative } from '@/lib/nativeApp';

// Kept in storage because Android may close the app while its browser is open
const VERIFIER_KEY = 'openpumta-login-verifier';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/**
 * Start signing in with Google. In the Android app this goes through the phone's browser and
 * comes back as a code for finishGoogleSignIn; server/src/auth/appLogin.ts has the whole story.
 */
export async function signInWithGoogle() {
  if (!isNativeApp()) {
    window.location.href = '/api/auth/google';
    return;
  }
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  localStorage.setItem(VERIFIER_KEY, verifier);
  postToNative({ type: 'auth:google', challenge: base64url(new Uint8Array(hash)) });
}

export async function finishGoogleSignIn(code: string) {
  const verifier = localStorage.getItem(VERIFIER_KEY);
  if (!verifier) return; // not a sign-in this app started
  try {
    await api.post('/auth/app/exchange', { code, verifier });
  } catch {
    return; // api shows the reason
  } finally {
    localStorage.removeItem(VERIFIER_KEY);
  }
  window.location.href = '/';
}

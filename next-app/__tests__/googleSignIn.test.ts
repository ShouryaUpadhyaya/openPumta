import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '@/lib/api';
import { finishGoogleSignIn, signInWithGoogle } from '@/lib/googleSignIn';
import { useNativeApp } from '@/lib/nativeApp';

vi.mock('@/lib/api', () => ({ default: { post: vi.fn() } }));

const location = { href: '' };
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  location.href = '';
  vi.stubGlobal('location', location);
  vi.stubGlobal('crypto', webcrypto);
  window.ReactNativeWebView = { postMessage: vi.fn() };
  useNativeApp.setState({ status: { granted: true, canAskAgain: true, pushToken: null } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.ReactNativeWebView;
});

const challenge = () =>
  JSON.parse(vi.mocked(window.ReactNativeWebView!.postMessage).mock.calls[0][0]).challenge;

it('goes straight to Google in a browser', async () => {
  useNativeApp.setState({ status: null });
  await signInWithGoogle();
  expect(location.href).toBe('/api/auth/google');
  expect(window.ReactNativeWebView!.postMessage).not.toHaveBeenCalled();
});

it('gives the app only the hash, and redeems the code with the verifier behind it', async () => {
  await signInWithGoogle();
  expect(location.href).toBe('');

  await finishGoogleSignIn('the-code');
  const [url, body] = vi.mocked(api.post).mock.calls[0] as [string, Record<string, string>];
  expect(url).toBe('/auth/app/exchange');
  expect(body.code).toBe('the-code');
  expect(createHash('sha256').update(body.verifier).digest('base64url')).toBe(challenge());
  expect(challenge()).not.toBe(body.verifier);
  expect(location.href).toBe('/');

  // Used up
  await finishGoogleSignIn('the-code');
  expect(api.post).toHaveBeenCalledTimes(1);
});

it('stays on the page when the code is refused', async () => {
  await signInWithGoogle();
  vi.mocked(api.post).mockRejectedValue(new Error('expired'));
  await finishGoogleSignIn('old-code');
  expect(location.href).toBe('');
});

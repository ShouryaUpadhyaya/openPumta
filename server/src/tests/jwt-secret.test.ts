import { afterEach, describe, expect, it, vi } from 'vitest';
import { derivedKey, jwtSecret, warnIfNoJwtSecret } from '../utils/jwtSecret.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('JWT secret', () => {
  const warnings = (nodeEnv: string, secret: string) => {
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.stubEnv('JWT_SECRET', secret);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    warn.mockClear();
    warnIfNoJwtSecret();
    return warn.mock.calls.length;
  };

  it('warns only when production runs without one', () => {
    expect(warnings('production', '')).toBe(1);
    expect(warnings('production', 'long-random-value')).toBe(0);
    expect(warnings('development', '')).toBe(0);
  });

  it('gives every purpose its own key', () => {
    const [a, b] = [derivedKey('a').toString('hex'), derivedKey('b').toString('hex')];
    expect(a).not.toBe(b);
    expect([a, b]).not.toContain(Buffer.from(jwtSecret()).toString('hex'));
  });
});

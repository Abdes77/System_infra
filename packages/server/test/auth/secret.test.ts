// The signing secret of the client instance: a fixed local secret only on a developer's machine
// or in CI; every hosted environment must set AUTH_SECRET (docs/DECISIONS.md, S038).
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createAuth } from '../../src/auth/index.ts';
import { authSecret } from '../../src/auth/instance.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('AUTH_SECRET', () => {
  it.each(['development', 'test', ' Test '])('APP_ENV %j may run without it', (env) => {
    vi.stubEnv('AUTH_SECRET', '');
    vi.stubEnv('APP_ENV', env);
    expect(authSecret()).toMatch(/^local-only-auth-secret-for-/);
  });

  it.each(['', 'production', 'preview', 'staging'])(
    'APP_ENV %j refuses to start without it',
    (env) => {
      vi.stubEnv('AUTH_SECRET', '');
      vi.stubEnv('APP_ENV', env);
      expect(() => authSecret()).toThrow(/AUTH_SECRET is not set/);
      expect(() => createAuth({})).toThrow(/AUTH_SECRET is not set/);
    },
  );

  it('uses AUTH_SECRET whenever it is set', () => {
    vi.stubEnv('AUTH_SECRET', 'a-secret-from-the-environment-0123456789');
    vi.stubEnv('APP_ENV', 'preview');
    expect(authSecret()).toBe('a-secret-from-the-environment-0123456789');
  });
});

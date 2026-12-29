// The deployment switch and the start-up checks (docs/design/part-05.md sections 2.4 and 2.13,
// step T05S03a).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { SIGNIN_FIRST_FACTORS, SIGNIN_SECOND_FACTORS } from '@erp/api-contract';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILT_METHODS,
  deployedMethods,
  dormant,
  resetSigninWarnings,
  SWITCHABLE_METHODS,
} from '../../src/auth/signin-methods.ts';
import { assertSigninConfig } from '../../src/auth/signin-providers.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// A test that starts an entry with `spawnSync` gives the child 60 s: a cold `tsx` start on a busy
// runner can take longer than vitest's 5 s. The test waits a little longer than its child, so the
// child's own limit ends a slow start (the 19 December 2026 decision in docs/DECISIONS.md).
const SPAWN_TIMEOUT = 70_000;

const ALL_BUILT = ['password', 'passkey', 'google', 'microsoft', 'totp'];
const PROVIDERS = {
  GOOGLE_CLIENT_ID: 'g-id',
  GOOGLE_CLIENT_SECRET: 'g-secret',
  MICROSOFT_CLIENT_ID: 'm-id',
  MICROSOFT_CLIENT_SECRET: 'm-secret',
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetSigninWarnings();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('the names', () => {
  it('lists the first and second factors', () => {
    expect([...SIGNIN_FIRST_FACTORS]).toEqual([
      'email-code',
      'password',
      'passkey',
      'google',
      'microsoft',
      // T12ES06b: company sign-on, offered by a workspace's active connection.
      'sso',
    ]);
    expect([...SIGNIN_SECOND_FACTORS]).toEqual(['totp', 'backup-code']);
  });

  it('BUILT_METHODS holds only distinct names of SWITCHABLE_METHODS', () => {
    expect(Array.isArray(BUILT_METHODS)).toBe(true);
    expect(BUILT_METHODS.filter((n) => !SWITCHABLE_METHODS.includes(n))).toEqual([]);
    expect(new Set(BUILT_METHODS).size).toBe(BUILT_METHODS.length);
  });
});

describe('deployedMethods', () => {
  it('is empty for an empty or missing variable', () => {
    expect(deployedMethods({}, ALL_BUILT)).toEqual([]);
    expect(deployedMethods({ SIGNIN_METHODS: '' }, ALL_BUILT)).toEqual([]);
    expect(deployedMethods({ SIGNIN_METHODS: ' , ' }, ALL_BUILT)).toEqual([]);
  });

  it('parses the comma list, ignoring spaces, case and repeats', () => {
    expect(
      deployedMethods({ SIGNIN_METHODS: ' Password, passkey ,totp,password' }, ALL_BUILT),
    ).toEqual(['password', 'passkey', 'totp']);
  });

  it('serves a provider with both client id and secret', () => {
    expect(
      deployedMethods({ SIGNIN_METHODS: 'google,microsoft', ...PROVIDERS }, ALL_BUILT),
    ).toEqual(['google', 'microsoft']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('an unknown name throws, naming it', () => {
    expect(() => deployedMethods({ SIGNIN_METHODS: 'password,sso' }, ALL_BUILT)).toThrow(/"sso"/);
    // the emailed code and the backup code are not switches
    expect(() => deployedMethods({ SIGNIN_METHODS: 'email-code' }, ALL_BUILT)).toThrow();
    expect(() => deployedMethods({ SIGNIN_METHODS: 'backup-code' }, ALL_BUILT)).toThrow();
  });

  it('a known name that is not built is dropped with one warning naming it, never served', () => {
    expect(deployedMethods({ SIGNIN_METHODS: 'password,passkey,totp' }, ['password'])).toEqual([
      'password',
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
    const text = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(text).toMatch(/"passkey" is not built/);
    expect(text).toMatch(/"totp" is not built/);
    // asked again, the same drops warn no second time
    deployedMethods({ SIGNIN_METHODS: 'password,passkey,totp' }, ['password']);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('with SIGNIN_METHODS unset, empty or blank the real BUILT_METHODS deploys nothing: dormant', () => {
    for (const env of [
      { ...PROVIDERS },
      { SIGNIN_METHODS: '', ...PROVIDERS },
      { SIGNIN_METHODS: ' , ', ...PROVIDERS },
      { SIGNIN_METHODS: '   ', ...PROVIDERS },
    ]) {
      expect(deployedMethods(env)).toEqual([]);
      expect(dormant(env)).toBe(true);
    }
  });

  it('with every name on and nothing built every name is dropped: the deployment is dormant', () => {
    const env = { SIGNIN_METHODS: 'password,passkey,google,microsoft,totp', ...PROVIDERS };
    expect(deployedMethods(env, [])).toEqual([]);
    expect(dormant(env, [])).toBe(true);
    expect(warn).toHaveBeenCalledTimes(SWITCHABLE_METHODS.length);
  });

  it('a provider without its secret, or without its id, is dropped with one warning', () => {
    const out = deployedMethods(
      {
        SIGNIN_METHODS: 'google,microsoft,password',
        GOOGLE_CLIENT_ID: 'g-id',
        MICROSOFT_CLIENT_SECRET: 'm-secret',
      },
      ALL_BUILT,
    );
    expect(out).toEqual(['password']);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(
      /"google" needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/,
    );
    expect(String(warn.mock.calls[1]?.[0])).toMatch(/"microsoft" needs MICROSOFT_CLIENT_ID/);
  });

  it('blank client settings count as missing', () => {
    expect(
      deployedMethods(
        { SIGNIN_METHODS: 'google', GOOGLE_CLIENT_ID: ' ', GOOGLE_CLIENT_SECRET: 'x' },
        ALL_BUILT,
      ),
    ).toEqual([]);
  });

  it('reads the variable at each call', () => {
    const saved = process.env.SIGNIN_METHODS;
    try {
      process.env.SIGNIN_METHODS = 'password';
      expect(deployedMethods(process.env, ALL_BUILT)).toEqual(['password']);
      process.env.SIGNIN_METHODS = 'totp';
      expect(deployedMethods(process.env, ALL_BUILT)).toEqual(['totp']);
    } finally {
      if (saved === undefined) delete process.env.SIGNIN_METHODS;
      else process.env.SIGNIN_METHODS = saved;
    }
  });
});

describe('dormant', () => {
  it('is true when nothing is deployed and false otherwise', () => {
    expect(dormant({}, ALL_BUILT)).toBe(true);
    expect(dormant({ SIGNIN_METHODS: 'google' }, ALL_BUILT)).toBe(true); // no secret
    expect(dormant({ SIGNIN_METHODS: 'totp' }, ALL_BUILT)).toBe(false);
  });
});

describe('assertSigninConfig', () => {
  it('accepts an empty configuration anywhere', () => {
    for (const APP_ENV of ['production', 'preview', 'development', 'test', undefined]) {
      expect(() => assertSigninConfig({ APP_ENV })).not.toThrow();
    }
  });

  it('refuses an invalid SIGNIN_METHODS', () => {
    expect(() => assertSigninConfig({ APP_ENV: 'production', SIGNIN_METHODS: 'nope' })).toThrow(
      /nope/,
    );
  });

  it.each(['GOOGLE_OIDC_DISCOVERY_URL', 'MICROSOFT_AUTHORITY'])(
    'refuses %s for production and preview',
    (name) => {
      for (const APP_ENV of ['production', 'preview', 'staging', undefined, '']) {
        expect(() => assertSigninConfig({ APP_ENV, [name]: 'http://localhost:9/x' })).toThrow(name);
      }
    },
  );

  it.each(['GOOGLE_OIDC_DISCOVERY_URL', 'MICROSOFT_AUTHORITY'])(
    'accepts %s for development and test',
    (name) => {
      for (const APP_ENV of ['development', 'test', ' Test ']) {
        expect(() => assertSigninConfig({ APP_ENV, [name]: 'http://localhost:9/x' })).not.toThrow();
      }
    },
  );

  it('an empty value of a local-only setting is not set', () => {
    expect(() =>
      assertSigninConfig({ APP_ENV: 'production', GOOGLE_OIDC_DISCOVERY_URL: '' }),
    ).not.toThrow();
  });
});

describe('the client API entry', () => {
  const root = resolve(__dirname, '../../../..');
  const entry = resolve(root, 'apps/client/server/index.ts');

  it(
    'refuses to start with GOOGLE_OIDC_DISCOVERY_URL set and APP_ENV=production',
    () => {
      const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
        cwd: root,
        env: {
          ...process.env,
          APP_ENV: 'production',
          AUTH_SECRET: 'a-secret-for-this-test-only-0123456789',
          GOOGLE_OIDC_DISCOVERY_URL: 'http://localhost:9/.well-known/openid-configuration',
          PORT: '0',
        },
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('client API refuses to start');
      expect(run.stderr).toContain('GOOGLE_OIDC_DISCOVERY_URL');
      expect(run.stdout).not.toContain('listening');
    },
    SPAWN_TIMEOUT,
  );
});

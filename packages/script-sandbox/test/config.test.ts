import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from '../src/index.ts';
import {
  deploymentName,
  SandboxUnavailableError,
  ScriptSandboxConfigError,
  sandboxFromEnv,
} from '../src/index.ts';
import * as testing from '../src/testing.ts';

const request: api.RunRequest = {
  name: 'erp-s-x',
  input: null,
  token: 't',
  apiBase: 'https://example.test',
  limits: api.DEFAULT_LIMITS,
  run: { id: 'r', key: 'k', attempt: 1, trigger: 'test', readOnly: false },
};

describe('sandboxFromEnv', () => {
  for (const [label, env] of [
    ['unset', {}],
    ['blank', { SCRIPT_SANDBOX: '' }],
    ['spaces', { SCRIPT_SANDBOX: '   ' }],
  ] as const) {
    it(`gives the unavailable sandbox when ${label}`, async () => {
      const sandbox = sandboxFromEnv(env);
      expect(sandbox.kind).toBe('unavailable');
      for (const call of [
        () => sandbox.run(request),
        () => sandbox.deploy('n', 'js'),
        () => sandbox.remove('n'),
      ]) {
        const error = await call().catch((e: unknown) => e);
        expect(error).toBeInstanceOf(SandboxUnavailableError);
        expect((error as SandboxUnavailableError).code).toBe('sandbox_unavailable');
      }
    });
  }

  it('throws a config error naming an unknown kind', () => {
    expect(() => sandboxFromEnv({ SCRIPT_SANDBOX: 'docker' })).toThrow(ScriptSandboxConfigError);
    expect(() => sandboxFromEnv({ SCRIPT_SANDBOX: ' Docker ' })).toThrow(/docker/);
  });

  it('does not cache a passed env', () => {
    expect(sandboxFromEnv({})).not.toBe(sandboxFromEnv({}));
  });

  it('exports no local sandbox', () => {
    expect('createLocalSandbox' in api).toBe(false);
  });

  it('exports the local sandbox from the testing entry only', () => {
    expect(typeof testing.createLocalSandbox).toBe('function');
  });
});

describe('sandboxFromEnv with SCRIPT_SANDBOX=local', () => {
  const local = (extra: Record<string, string | undefined>) =>
    sandboxFromEnv({ SCRIPT_SANDBOX: 'local', SCRIPT_SANDBOX_DIR: '.tmp/test-sandbox', ...extra });

  for (const appEnv of ['production', ' Production ', 'staging', 'preview', undefined, '', '  ']) {
    it(`refuses APP_ENV ${JSON.stringify(appEnv)}`, () => {
      expect(() => local({ APP_ENV: appEnv })).toThrow(ScriptSandboxConfigError);
    });
  }

  for (const vercelEnv of ['production', 'preview', ' Production ', 'staging']) {
    it(`refuses APP_ENV development with VERCEL_ENV ${JSON.stringify(vercelEnv)}`, () => {
      expect(() => local({ APP_ENV: 'development', VERCEL_ENV: vercelEnv })).toThrow(
        ScriptSandboxConfigError,
      );
      expect(() => local({ APP_ENV: 'test', VERCEL_ENV: vercelEnv })).toThrow(
        ScriptSandboxConfigError,
      );
    });
  }

  for (const appEnv of ['development', 'test', ' Test ']) {
    for (const vercelEnv of [undefined, '', ' ', 'development', ' Development ']) {
      it(`builds it for APP_ENV ${JSON.stringify(appEnv)} and VERCEL_ENV ${JSON.stringify(vercelEnv)}`, () => {
        expect(local({ APP_ENV: appEnv, VERCEL_ENV: vercelEnv }).kind).toBe('local');
      });
    }
  }

  it("builds it for SCRIPT_SANDBOX='LOCAL '", () => {
    expect(sandboxFromEnv({ SCRIPT_SANDBOX: 'LOCAL ', APP_ENV: 'development' }).kind).toBe('local');
  });

  it('keeps its deployments under SCRIPT_SANDBOX_DIR, resolved against the working directory', async () => {
    const base = await mkdtemp(join(tmpdir(), 'script-config-'));
    try {
      const sandbox = sandboxFromEnv({
        SCRIPT_SANDBOX: 'local',
        APP_ENV: 'test',
        SCRIPT_SANDBOX_DIR: base,
      });
      const name = deploymentName('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
      await sandbox.deploy(name, 'export default () => 1;\n');
      expect(existsSync(join(base, name, 'script.mjs'))).toBe(true);
      await sandbox.remove(name);
      expect(existsSync(join(base, name))).toBe(false);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('deploymentName', () => {
  it('is erp-s- plus 32 lower-case hex digits', () => {
    expect(deploymentName('0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B')).toBe(
      'erp-s-0190a1b2c3d47e5f8a9b0c1d2e3f4a5b',
    );
  });
  it('throws TypeError for a non-UUID', () => {
    expect(() => deploymentName('abc')).toThrow(TypeError);
    expect(() => deploymentName('')).toThrow(TypeError);
  });
});

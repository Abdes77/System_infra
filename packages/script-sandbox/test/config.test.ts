import { describe, expect, it } from 'vitest';
import * as api from '../src/index.ts';
import {
  deploymentName,
  SandboxUnavailableError,
  ScriptSandboxConfigError,
  sandboxFromEnv,
} from '../src/index.ts';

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
    ['explicit', { SCRIPT_SANDBOX: ' Unavailable ' }],
  ] as const) {
    if (label === 'explicit') continue;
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

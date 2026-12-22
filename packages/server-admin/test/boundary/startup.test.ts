// The admin entry refuses to start without its own signing secret: ADMIN_AUTH_SECRET unset, blank
// or equal to AUTH_SECRET (R21). With a secret of its own it starts (test/gate/entry.test.ts).
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminAuthSecret, adminSecretProblem } from '../../src/auth/index.ts';

const root = resolve(__dirname, '../../../..');
const entry = resolve(root, 'apps/admin/server/index.ts');

// The entry's child gets 60 s: a cold `tsx` start on a busy runner can take longer than vitest's
// 10 s hook default. The hook waits a little longer than its child, so the child's own limit ends
// a slow start (the 19 December 2026 decision in docs/DECISIONS.md).
const SPAWN_TIMEOUT = 70_000;

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Starts the entry with `env` and resolves to its exit status and output once it ended. */
function startWith(env: Record<string, string>): Promise<Run> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, ['--import', 'tsx', entry], {
      cwd: root,
      env: { ...process.env, PORT: '0', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', fail);
    child.on('close', (status) => done({ status, stdout, stderr }));
  });
}

describe('the admin signing secret', () => {
  it('is required and must differ from the client secret', () => {
    expect(adminSecretProblem({})).toMatch(/ADMIN_AUTH_SECRET is not set/);
    expect(adminSecretProblem({ ADMIN_AUTH_SECRET: '  ' })).toMatch(/not set/);
    expect(
      adminSecretProblem({ ADMIN_AUTH_SECRET: 's'.repeat(40), AUTH_SECRET: 's'.repeat(40) }),
    ).toMatch(/must differ from AUTH_SECRET/);
    expect(
      adminSecretProblem({ ADMIN_AUTH_SECRET: 'a'.repeat(40), AUTH_SECRET: 'b'.repeat(40) }),
    ).toBeNull();
    expect(adminSecretProblem({ ADMIN_AUTH_SECRET: 'a'.repeat(40) })).toBeNull();
    expect(() => adminAuthSecret({ APP_ENV: 'test' })).toThrow(/ADMIN_AUTH_SECRET is not set/);
  });
});

describe('the admin entry', () => {
  const same = 'the-same-secret-for-both-instances-0123456789';
  // Each start is a tsx process that loads the whole admin API: both start once, side by side,
  // when the file starts, and each case reads the run of its own environment.
  let unset: Run;
  let equal: Run;
  beforeAll(async () => {
    [unset, equal] = await Promise.all([
      startWith({ ADMIN_AUTH_SECRET: '' }),
      startWith({ ADMIN_AUTH_SECRET: same, AUTH_SECRET: same }),
    ]);
  }, SPAWN_TIMEOUT);

  it('refuses to start with ADMIN_AUTH_SECRET unset', () => {
    const run = unset;
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('ADMIN_AUTH_SECRET is not set');
    expect(run.stdout).not.toContain('listening');
  });

  it('refuses to start with ADMIN_AUTH_SECRET equal to AUTH_SECRET', () => {
    const run = equal;
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('ADMIN_AUTH_SECRET must differ from AUTH_SECRET');
    expect(run.stdout).not.toContain('listening');
  });
});

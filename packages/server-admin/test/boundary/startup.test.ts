// The admin entry refuses to start without its own signing secret: ADMIN_AUTH_SECRET unset, blank
// or equal to AUTH_SECRET (R21). With a secret of its own it starts (test/gate/entry.test.ts).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adminAuthSecret, adminSecretProblem } from '../../src/auth/index.ts';

const root = resolve(__dirname, '../../../..');
const entry = resolve(root, 'apps/admin/server/index.ts');

function startWith(env: Record<string, string>) {
  return spawnSync(process.execPath, ['--import', 'tsx', entry], {
    cwd: root,
    env: { ...process.env, PORT: '0', ...env },
    encoding: 'utf8',
    timeout: 60_000,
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
  it('refuses to start with ADMIN_AUTH_SECRET unset', () => {
    const run = startWith({ ADMIN_AUTH_SECRET: '' });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('ADMIN_AUTH_SECRET is not set');
    expect(run.stdout).not.toContain('listening');
  });

  it('refuses to start with ADMIN_AUTH_SECRET equal to AUTH_SECRET', () => {
    const same = 'the-same-secret-for-both-instances-0123456789';
    const run = startWith({ ADMIN_AUTH_SECRET: same, AUTH_SECRET: same });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('ADMIN_AUTH_SECRET must differ from AUTH_SECRET');
    expect(run.stdout).not.toContain('listening');
  });
});

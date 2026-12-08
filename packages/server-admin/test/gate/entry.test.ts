// The admin entry (apps/admin/server/index.ts): it refuses to start with an unsafe database role
// and `GET /api/health` answers 503 with the reason; with the safe role both are fine.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { unsafeDbEnv } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminTestApp } from '../../src/testing.ts';

const root = resolve(__dirname, '../../../..');
const entry = resolve(root, 'apps/admin/server/index.ts');

afterEach(() => vi.unstubAllEnvs());

describe('health', () => {
  it('answers 200 with the safe role', async () => {
    const res = await adminTestApp({ session: null }).get('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("answers 503 with the reason under unsafeDbEnv('superuser')", async () => {
    for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
    const res = await adminTestApp({ session: null }).get('/api/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: 'superuser' });
  });
});

describe('the entry', () => {
  it("refuses to start under unsafeDbEnv('superuser') and says why", () => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
      cwd: root,
      env: { ...process.env, ...unsafeDbEnv('superuser'), TENANT_SECRETS_KEYS: '', PORT: '0' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('superuser');
    expect(run.stdout).not.toContain('listening');
  });

  it('refuses to start while TENANT_SECRETS_KEYS is set', () => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
      cwd: root,
      env: { ...process.env, TENANT_SECRETS_KEYS: 'k1:not-a-real-key', PORT: '0' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('TENANT_SECRETS_KEYS must not be set on the admin API');
  });

  it('starts with the safe role', async () => {
    const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', entry], {
      cwd: root,
      env: { ...process.env, TENANT_SECRETS_KEYS: '', PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      const out = await new Promise<string>((done, fail) => {
        let text = '';
        const timer = setTimeout(() => fail(new Error(`no start: ${text}`)), 45_000);
        child.stdout?.on('data', (d) => {
          text += String(d);
          if (text.includes('listening')) {
            clearTimeout(timer);
            done(text);
          }
        });
        child.stderr?.on('data', (d) => {
          text += String(d);
        });
        child.on('exit', (code) => fail(new Error(`exited ${code}: ${text}`)));
      });
      expect(out).toContain('admin API listening');
    } finally {
      child.kill('SIGKILL');
    }
  });
});

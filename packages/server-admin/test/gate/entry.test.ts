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

describe('health with a ping', () => {
  it('three calls one after another ping three times', async () => {
    const ping = vi.fn(async () => {});
    const app = adminTestApp({ session: null, ping });
    for (let i = 0; i < 3; i++) {
      const res = await app.get('/api/health');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it('20 calls at once with a slow ping make one ping and all answer 200', async () => {
    let release: () => void = () => {};
    let slow = false;
    const ping = vi.fn(() =>
      slow ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve(),
    );
    const app = adminTestApp({ session: null, ping });
    // A first call fills the role check's cache, so the 20 calls below reach the ping together
    // (otherwise a call whose role check ends after the release would start a second ping).
    expect((await app.get('/api/health')).status).toBe(200);
    ping.mockClear();
    slow = true;
    const calls = Array.from({ length: 20 }, () => app.get('/api/health'));
    await vi.waitFor(() => expect(ping).toHaveBeenCalledTimes(1));
    release();
    const answers = await Promise.all(calls);
    expect(answers.map((r) => r.status)).toEqual(Array(20).fill(200));
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it('a failed ping answers 503 database-unavailable, is not cached, and the next call recovers', async () => {
    let fail = false;
    const ping = vi.fn(async () => {
      if (fail) throw new Error('down');
    });
    const app = adminTestApp({ session: null, ping });
    expect((await app.get('/api/health')).status).toBe(200);
    fail = true;
    const down = await app.get('/api/health');
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ ok: false, reason: 'database-unavailable' });
    fail = false;
    const up = await app.get('/api/health');
    expect(up.status).toBe(200);
    expect(await up.json()).toEqual({ ok: true });
  });

  it("under unsafeDbEnv('superuser') it answers 503 superuser and makes no ping", async () => {
    for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
    const ping = vi.fn(async () => {});
    const res = await adminTestApp({ session: null, ping }).get('/api/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: 'superuser' });
    expect(ping).not.toHaveBeenCalled();
  });
});

describe('the entry', () => {
  it("refuses to start under unsafeDbEnv('superuser') and says why", () => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
      cwd: root,
      env: { ...process.env, ...unsafeDbEnv('superuser'), PORT: '0' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('superuser');
    expect(run.stdout).not.toContain('listening');
  });

  it('starts with the safe role', async () => {
    const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', entry], {
      cwd: root,
      env: { ...process.env, PORT: '0' },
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

// The admin entry (apps/admin/server/index.ts): it refuses to start with an unsafe database role
// and `GET /api/health` answers 503 with the reason; with the safe role both are fine. The hosted
// function (apps/admin/server/hosted.ts) never starts that way: it answers no call while the tenant
// secrets key is set (T08AS13, second look).
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { unsafeDbEnv } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminTestApp } from '../../src/testing.ts';

/** How many databases the last look of the process found in which state (T12HS04b). */
const COUNTS = { A: expect.any(Number), B: expect.any(Number), unknown: expect.any(Number) };

// A test that starts an entry with `spawnSync` gives the child 60 s: a cold `tsx` start on a busy
// runner can take longer than vitest's 5 s. The test waits a little longer than its child, so the
// child's own limit ends a slow start (the 19 December 2026 decision in docs/DECISIONS.md).
const SPAWN_TIMEOUT = 70_000;

const root = resolve(__dirname, '../../../..');
const entry = resolve(root, 'apps/admin/server/index.ts');

afterEach(() => vi.unstubAllEnvs());

describe('health', () => {
  it('answers 200 with the safe role', async () => {
    const res = await adminTestApp({ session: null }).get('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, staffReach: COUNTS });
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
      expect(await res.json()).toEqual({ ok: true, staffReach: COUNTS });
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
    expect(await up.json()).toEqual({ ok: true, staffReach: COUNTS });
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
  it(
    "refuses to start under unsafeDbEnv('superuser') and says why",
    () => {
      const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
        cwd: root,
        env: { ...process.env, ...unsafeDbEnv('superuser'), TENANT_SECRETS_KEYS: '', PORT: '0' },
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('superuser');
      expect(run.stdout).not.toContain('listening');
    },
    SPAWN_TIMEOUT,
  );

  it(
    'refuses to start while TENANT_SECRETS_KEYS is set',
    () => {
      const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
        cwd: root,
        env: { ...process.env, TENANT_SECRETS_KEYS: 'k1:not-a-real-key', PORT: '0' },
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('TENANT_SECRETS_KEYS must not be set on the admin API');
    },
    SPAWN_TIMEOUT,
  );

  // The hosted function (apps/admin/server/hosted.ts) never runs `start()`: it refuses at each call.
  const hosted = (env: Record<string, string>) => {
    const child = resolve(__dirname, 'fixtures/hosted-child.mjs');
    const run = spawnSync(process.execPath, ['--import', 'tsx', child], {
      cwd: root,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 60_000,
    });
    const line = run.stdout.split('\n').find((l) => l.startsWith('ANSWERS '));
    expect(line, `${run.stdout}\n${run.stderr}`).toBeDefined();
    const answers = JSON.parse(String(line).slice('ANSWERS '.length)) as {
      path: string;
      status: number;
      body: string;
    }[];
    return { answers, stderr: run.stderr, stdout: run.stdout };
  };

  it(
    'the hosted function answers no call while TENANT_SECRETS_KEYS is set, and says why',
    () => {
      const key = `k1:${Buffer.alloc(32, 7).toString('base64')}`;
      const { answers, stderr, stdout } = hosted({ TENANT_SECRETS_KEYS: key });
      expect(answers.map((a) => a.status)).toEqual([503, 503, 503]);
      for (const a of answers) {
        expect(JSON.parse(a.body)).toEqual({
          ok: false,
          reason: 'TENANT_SECRETS_KEYS must not be set on the admin API',
        });
      }
      expect(stderr).toContain('TENANT_SECRETS_KEYS must not be set on the admin API');
      // The reason names the variable, never its value.
      expect(`${stdout}\n${stderr}`).not.toContain(key.slice(3));
    },
    SPAWN_TIMEOUT,
  );

  it(
    'the hosted function serves the staff API without the key',
    () => {
      const { answers } = hosted({ TENANT_SECRETS_KEYS: '' });
      expect(answers[0]).toMatchObject({ path: '/api/health', status: 200 });
      expect(JSON.parse(String(answers[0]?.body))).toEqual({ ok: true, staffReach: COUNTS });
      // The gate, not the refusal, answers a call without a staff session.
      expect(answers[1]?.status).toBe(401);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'starts with the safe role',
    async () => {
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
    },
    SPAWN_TIMEOUT,
  );
});

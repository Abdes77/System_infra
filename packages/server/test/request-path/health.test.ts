// /api/health asks the database on every call (`ping`), keeps the role check cached, and never
// lets a ping hide an unsafe role.
import { unsafeDbEnv } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { healthRouteWith } from '../../src/routes/health.ts';
import { testApp } from '../../src/testing.ts';

afterEach(() => vi.unstubAllEnvs());

const get = (app: ReturnType<typeof testApp>) =>
  app.as(null, 'whatever.erp.test').get('/api/health');

describe('health with a ping', () => {
  it('three calls one after another ping three times', async () => {
    const ping = vi.fn(async () => {});
    const app = testApp({ routes: [healthRouteWith(ping)] });
    for (let i = 0; i < 3; i++) {
      const res = await get(app);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, region: 'eu' });
    }
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it('20 calls at once with a slow ping make one ping and all answer 200', async () => {
    let release: () => void = () => {};
    let slow = false;
    const ping = vi.fn(() =>
      slow ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve(),
    );
    const app = testApp({ routes: [healthRouteWith(ping)] });
    // A first call fills the role check's cache, so the 20 calls below reach the ping together
    // (otherwise a call whose role check ends after the release would start a second ping).
    expect((await get(app)).status).toBe(200);
    ping.mockClear();
    slow = true;
    const calls = Array.from({ length: 20 }, () => get(app));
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
    const app = testApp({ routes: [healthRouteWith(ping)] });
    expect((await get(app)).status).toBe(200);
    fail = true;
    const down = await get(app);
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ ok: false, reason: 'database-unavailable' });
    fail = false;
    const up = await get(app);
    expect(up.status).toBe(200);
    expect(await up.json()).toEqual({ ok: true, region: 'eu' });
  });

  it("under unsafeDbEnv('superuser') it answers 503 superuser and makes no ping", async () => {
    for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
    const ping = vi.fn(async () => {});
    const res = await get(testApp({ routes: [healthRouteWith(ping)] }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: 'superuser' });
    expect(ping).not.toHaveBeenCalled();
  });
});

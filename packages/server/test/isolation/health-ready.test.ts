// K1, track TOBX: the open readiness route `GET /api/health/ready` (routes/health.ts) answers
// before any tenant is resolved. With the real routes and the real facts, it answers the same on
// A's host, B's host and a host of no tenant, signed in or not; with the operator's token it adds
// the verdict's codes, and nothing else. No answer holds a sentinel or an id of A or B, a secret
// or the name of a setting.
import './faults.ts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { READINESS_CODES } from '../../src/health/readiness.ts';
import { routes } from '../../src/routes/index.ts';
import { testApp } from '../../src/testing.ts';
import { APP_DOMAIN, APP_HOST, createWorld, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp({ routes });
const TOKEN = 'k1-health-ready-token';
let w: World;

beforeAll(async () => {
  w = await createWorld(app);
}, 240_000);
afterAll(() => {
  vi.unstubAllEnvs();
});

const ask = (host: string, cookie?: string, token?: string) =>
  app.fetch(
    new Request(`https://${host}/api/health/ready`, {
      headers: {
        origin: `https://${host}`,
        ...(cookie ? { cookie } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      redirect: 'manual',
    }),
  );

describe('K1, track TOBX: the readiness route', () => {
  it("TOBX K1: GET /api/health/ready answers the same on A's host, B's host and an unknown host, signed in or not, with and without the token, and holds nothing of A or B", {
    timeout: 30_000,
  }, async () => {
    vi.stubEnv('CRON_SECRET', TOKEN);
    const unknown = `nobody-${Date.now().toString(36)}.${APP_DOMAIN}`;
    const askers: [string, string | undefined][] = [
      [w.a.ids.host, undefined],
      [w.a.ids.host, w.a.owner.cookie],
      [w.a.ids.host, w.dual.onA.cookie],
      [w.a.ids.host, w.b.owner.cookie],
      [w.b.ids.host, undefined],
      [w.b.ids.host, w.b.owner.cookie],
      [w.b.ids.host, w.outsider.cookie],
      [unknown, undefined],
      [unknown, w.a.owner.cookie],
      [APP_HOST, w.a.ownerApp.cookie],
    ];
    const anonymous = new Set<string>();
    const holder = new Set<string>();
    const statuses = new Set<number>();
    for (const [host, cookie] of askers) {
      for (const token of [undefined, TOKEN, 'not-the-token']) {
        const res = await ask(host, cookie, token);
        const text = await res.text();
        statuses.add(res.status);
        expect([200, 503]).toContain(res.status);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.getSetCookie()).toEqual([]);
        expect(leaksOf(text, w.a), `what of A the answer on ${host} holds`).toEqual([]);
        expect(leaksOf(text, w.b), `what of B the answer on ${host} holds`).toEqual([]);
        for (const tenant of [w.a, w.b]) {
          expect(text).not.toContain(tenant.ids.tenantId);
          expect(text).not.toContain(tenant.ownerEmail);
        }
        expect(text).not.toContain(TOKEN);
        expect(text).not.toMatch(/SECRET|DATABASE|postgres:/i);
        const body = JSON.parse(text) as { status: string; codes?: string[] };
        expect(body.status).toBe(res.status === 200 ? 'ready' : 'not_ready');
        if (token === TOKEN) {
          expect(Object.keys(body)).toEqual(['status', 'codes']);
          for (const code of body.codes ?? []) {
            expect(READINESS_CODES as readonly string[]).toContain(code);
          }
          expect((body.codes ?? []).length === 0).toBe(res.status === 200);
          holder.add(text);
        } else {
          expect(Object.keys(body)).toEqual(['status']);
          anonymous.add(text);
        }
      }
    }
    // The same answer wherever and whoever asks.
    expect(statuses.size).toBe(1);
    expect(anonymous.size).toBe(1);
    expect(holder.size).toBe(1);
  });
});

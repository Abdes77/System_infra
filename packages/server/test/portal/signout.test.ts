// A sign-out of the portal always ends the session it carries, whatever else the API refuses then: an
// old build, the company's empty bucket, a shut workspace, a portal switched off. It keeps its own
// limit per address and the check of the origin, and tells nothing to a request without a session.
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { memoryRateStore } from '../../src/limits/rate.ts';
import { BUILD_HEADER } from '../../src/middleware/build-check.ts';
import {
  PORTAL_COOKIE,
  PORTAL_SIGNOUT_PATH,
  PORTAL_SIGNOUTS_PER_MINUTE,
} from '../../src/portal/index.ts';
import { portalApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { lockTenant } from '../request-path/support.ts';
import {
  clock,
  type PortalFixture,
  portalCall,
  portalRequest,
  portalWith,
  purgePortals,
  setLimits,
} from './limits-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await purgePortals();
  await closeConnections();
  vi.resetModules();
});
afterEach(() => vi.unstubAllEnvs());

const OLD = { [BUILD_HEADER]: '20250101T000000Z-bbbbbbb' };
const cookieOf = (t: PortalFixture, n = 0): string => t.users[n]?.cookie ?? '';
const signOut = (t: PortalFixture, cookie?: string, headers: Record<string, string> = {}) =>
  portalRequest(t.host, PORTAL_SIGNOUT_PATH, { cookie, body: {}, headers });
const sessionsLeft = async (t: PortalFixture): Promise<number> =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query('select id from tenant.portal_sessions where tenant_id = $1::uuid', [
      t.tenantId,
    ]);
    await c.query('commit');
    return rows.length;
  });

/** What stands in the way of every other request, and the status those get. */
const REFUSED: [string, number, (t: PortalFixture) => Promise<Record<string, string>>][] = [
  [
    'an old build',
    409,
    async () => {
      vi.stubEnv('MIN_CLIENT_BUILD', '20261201T000000Z-aaaaaaa');
      return OLD;
    },
  ],
  [
    'an empty bucket of the company',
    429,
    async (t) => {
      await setLimits(t.tenantId, { 'limits.enforce': 1, 'rate.tenant': 1 });
      return {};
    },
  ],
  ['a shut workspace', 402, (t) => lockTenant(t.tenantId).then(() => ({}))],
  [
    'a portal switched off',
    404,
    (t) => overrideFeatures(t.tenantId, { portal: false }).then(() => ({})),
  ],
];

describe('a sign-out ends its session', () => {
  it.each(REFUSED)('under %s, where other requests get %i', async (_, status, arrange) => {
    const t = await portalWith({}, 2);
    const headers = await arrange(t);
    const app = portalApp({ rateStore: memoryRateStore({ now: clock().now }) });
    // The bucket holds one request.
    if (status === 429) await app.fetch(portalCall(t.host, 'portal.me', cookieOf(t, 1)));
    const other = portalRequest(t.host, '/api/portal/logo', { cookie: cookieOf(t), headers });
    expect((await app.fetch(other)).status).toBe(status);

    const res = await app.fetch(signOut(t, cookieOf(t), headers));
    if (status === 404) {
      // The host of a portal that is off answers every request alike (isolation/portal.test.ts).
      expect(res.status).toBe(404);
      expect(res.headers.getSetCookie()).toEqual([]);
    } else {
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(res.headers.getSetCookie()[0]).toMatch(/^erp_portal=;.*Max-Age=0/);
      expect(res.headers.get('retry-after')).toBeNull();
    }
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    // This one alone: the other person stays signed in.
    expect(await sessionsLeft(t)).toBe(1);
  });

  it('without a session of this portal the refusals stand, and no session is ended', async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.tenant': 1 });
    const app = portalApp({ rateStore: memoryRateStore({ now: clock().now }) });
    const forged = `${PORTAL_COOKIE}=${'A'.repeat(43)}`;
    expect((await app.fetch(signOut(t, forged))).status).toBe(200);
    for (const cookie of [forged, `${PORTAL_COOKIE}=nonsense`, undefined]) {
      expect((await app.fetch(signOut(t, cookie))).status).toBe(429);
    }
    const off = await portalWith({ 'limits.enforce': 1 });
    await overrideFeatures(off.tenantId, { portal: false });
    const res = await portalApp().fetch(signOut(off, forged));
    expect(res.status).toBe(404);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect([await sessionsLeft(t), await sessionsLeft(off)]).toEqual([1, 1]);
  });

  it('from a foreign site: refused, and the session lives', async () => {
    const t = await portalWith({});
    const res = await portalApp().fetch(
      signOut(t, cookieOf(t), { origin: 'https://elsewhere.test' }),
    );
    expect(res.status).toBe(403);
    expect(await sessionsLeft(t)).toBe(1);
  });

  it('one address has a limit of its own for each portal, before anything is read', async () => {
    const [t, u] = [await portalWith({}), await portalWith({})];
    const app = portalApp({ now: clock().now });
    const from = (address: string) => ({ 'x-forwarded-for': address });
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    const codes: number[] = [];
    for (let i = 0; i <= PORTAL_SIGNOUTS_PER_MINUTE; i += 1) {
      codes.push((await app.fetch(signOut(t, undefined, from('203.0.113.7')))).status);
    }
    expect(codes.at(-2)).toBe(200);
    expect(codes.at(-1)).toBe(429);
    expect((await app.fetch(signOut(t, cookieOf(t), from('203.0.113.8')))).status).toBe(200);
    expect((await app.fetch(signOut(u, cookieOf(u), from('203.0.113.7')))).status).toBe(200);
  });
});

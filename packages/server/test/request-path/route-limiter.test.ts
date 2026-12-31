// The per-address limits in memory in front of the open routes (`middleware/route-limiter.ts`).
// The two `createMemoryRateLimiter` cases are ported from the owner's repository
// (`packages/observability/src/observability.test.ts`, see THIRD_PARTY.md).
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { refusalHooks } from '../../src/inbox/refusal.ts';
import {
  addressKey,
  createMemoryRateLimiter,
  OPEN_ROUTE_LIMITS,
  type OpenRouteLimit,
} from '../../src/middleware/route-limiter.ts';
import { healthRouteWith } from '../../src/routes/health.ts';
import type { RouteModule } from '../../src/routes/types.ts';
import { testApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

describe('createMemoryRateLimiter', () => {
  it('counts per key in fixed windows and says when to come back', () => {
    let now = 1_000_000;
    const limiter = createMemoryRateLimiter({ max: 2, windowSeconds: 60, now: () => now });
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
    const third = limiter.hit('a');
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
    expect(limiter.hit('b').allowed).toBe(true);
    now += 60_000;
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('keeps a bounded number of keys', () => {
    const limiter = createMemoryRateLimiter({
      max: 1,
      windowSeconds: 60,
      maxKeys: 100,
      now: () => 0,
    });
    for (let index = 0; index < 1000; index += 1) limiter.hit(`ip-${index}`);
    expect(limiter.size()).toBeLessThanOrEqual(100);
  });

  it('a new key on a full map scans once per tenth of maxKeys, not on every call; the bound holds', () => {
    const limiter = createMemoryRateLimiter({
      max: 1,
      windowSeconds: 60,
      maxKeys: 100,
      now: () => 0,
    });
    for (let index = 0; index < 100; index += 1) limiter.hit(`ip-${index}`);
    expect(limiter.size()).toBe(100);
    // Each scan cuts the map to 90 keys; a scan is seen as the size falling.
    let scans = 0;
    let before = limiter.size();
    for (let index = 100; index < 1100; index += 1) {
      limiter.hit(`ip-${index}`);
      const after = limiter.size();
      expect(after).toBeLessThanOrEqual(100);
      if (after < before) scans += 1;
      before = after;
    }
    // 1000 new keys on a full map: one scan per 10 keys, never one per key.
    expect(scans).toBe(100);
    expect(limiter.size()).toBeGreaterThanOrEqual(90);
  });

  it('a flood of fresh keys does not wipe the count of a refused key', () => {
    const limiter = createMemoryRateLimiter({
      max: 2,
      windowSeconds: 60,
      maxKeys: 100,
      now: () => 0,
    });
    for (let index = 0; index < 3; index += 1) limiter.hit('flooder');
    expect(limiter.hit('flooder').allowed).toBe(false);
    for (let index = 0; index < 1000; index += 1) limiter.hit(`fresh-${index}`);
    expect(limiter.size()).toBeLessThanOrEqual(100);
    expect(limiter.hit('flooder')).toMatchObject({ allowed: false, count: 5 });
  });

  it('a flood of fresh keys does not wipe a key that is only peeked at once it is used up', () => {
    const limiter = createMemoryRateLimiter({
      max: 2,
      windowSeconds: 60,
      maxKeys: 100,
      now: () => 0,
    });
    // As `failedAuthLimiter` counts: a key at the limit is refused and not hit again.
    for (let index = 0; index < 2; index += 1) limiter.hit('guesser');
    expect(limiter.peek('guesser').allowed).toBe(false);
    for (let index = 0; index < 1000; index += 1) limiter.hit(`fresh-${index}`);
    expect(limiter.size()).toBeLessThanOrEqual(100);
    expect(limiter.peek('guesser').allowed).toBe(false);
  });

  it('forgets expired windows first when the map is full', () => {
    let now = 0;
    const limiter = createMemoryRateLimiter({
      max: 1,
      windowSeconds: 60,
      maxKeys: 10,
      now: () => now,
    });
    for (let index = 0; index < 10; index += 1) limiter.hit(`old-${index}`);
    now = 60_000;
    limiter.hit('new');
    expect(limiter.size()).toBe(1);
  });

  it('allows 120 calls a minute by default', () => {
    const limiter = createMemoryRateLimiter({ now: () => 0 });
    for (let index = 0; index < 120; index += 1) expect(limiter.hit('x').allowed).toBe(true);
    const over = limiter.hit('x');
    expect(over).toMatchObject({ allowed: false, count: 121, retryAfterSeconds: 60 });
  });
});

describe('addressKey', () => {
  it('keys an IPv6 address by its /64, an IPv4-mapped one by its IPv4 address', () => {
    expect(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(addressKey('2001:0DB8:0001:0002::1')).toBe('2001:db8:1:2::/64');
    expect(addressKey('2001:db8:1:2::5%eth0')).toBe('2001:db8:1:2::/64');
    expect(addressKey('[2001:db8:1:2::9]')).toBe('2001:db8:1:2::/64');
    expect(addressKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
    expect(addressKey('2001:db8:1:3::1')).toBe('2001:db8:1:3::/64');
    expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('::ffff:cb00:7107')).toBe('203.0.113.7');
    expect(addressKey('64:ff9b::203.0.113.7')).toBe('64:ff9b:0:0::/64');
    expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('not an address')).toBe('not an address');
    // Not IPv6: kept as it came.
    for (const kept of [
      '1:2:3',
      '1::2::3',
      '1:2:3:4:5:6:7:8:9',
      '12345::1',
      '::1.2.3.256',
      'fe80::g',
    ]) {
      expect(addressKey(kept)).toBe(kept);
    }
    expect(addressKey('1:2:3:4:5:6:1.2.3.4')).toBe('1:2:3:4::/64');
  });
});

describe('OPEN_ROUTE_LIMITS', () => {
  it('lists the open webhook prefixes, the widget calls, single sign-on and the pay addresses, each per minute', () => {
    expect(OPEN_ROUTE_LIMITS).toEqual([
      {
        route: '/api/inbox/hooks/*',
        windowSeconds: 60,
        max: 600,
        except: ['POST /api/inbox/hooks/meta'],
      },
      { route: '/api/schedule/hooks/*', windowSeconds: 60, max: 600 },
      {
        route: '/api/hooks/*',
        windowSeconds: 60,
        max: 600,
        keyByHost: true,
        except: ['POST /api/hooks/payments'],
      },
      { route: '/api/inbox/widget/session', windowSeconds: 60, max: 20 },
      { route: '/api/inbox/widget/config', windowSeconds: 60, max: 60 },
      { route: '/api/v1/*', windowSeconds: 60, max: 6000, keyByHost: true },
      { route: '/api/sso/*', windowSeconds: 60, max: 60, keyByHost: true },
      { route: '/api/pay/*', windowSeconds: 60, max: 60, keyByHost: true },
    ]);
  });
});

/** An open route that answers 204 on every path under `prefix` and counts its calls. */
function stubRoute(prefix: string): RouteModule & { calls: () => number } {
  let calls = 0;
  return {
    name: 'limiter-stub',
    stage: 'open',
    mount(app) {
      app.all(`${prefix}/*`, (c) => {
        calls += 1;
        return c.body(null, 204);
      });
    },
    calls: () => calls,
  };
}

const send = (
  app: ReturnType<typeof testApp>,
  path: string,
  options: { address?: string; host?: string; method?: string; body?: string } = {},
) =>
  app.fetch(
    new Request(`https://${options.host ?? 'a.erp.test'}${path}`, {
      method: options.method ?? 'POST',
      headers: options.address ? { 'x-forwarded-for': options.address } : {},
      ...(options.body === undefined ? {} : { body: options.body }),
    }),
  );

describe('routeLimiter mounted by createApp', () => {
  const two = (route: string, extra: Partial<OpenRouteLimit> = {}): OpenRouteLimit[] => [
    { route, windowSeconds: 60, max: 2, ...extra },
  ];

  it('refuses the third call of one address with 429 and retry-after before the route runs', async () => {
    const stub = stubRoute('/api/inbox/hooks');
    const app = testApp({ routes: [stub], openRouteLimits: two('/api/inbox/hooks/*') });
    expect((await send(app, '/api/inbox/hooks/x', { address: '203.0.113.1' })).status).toBe(204);
    expect((await send(app, '/api/inbox/hooks/x', { address: '203.0.113.1' })).status).toBe(204);
    const third = await send(app, '/api/inbox/hooks/x', { address: '203.0.113.1' });
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(third.headers.get('x-request-id')).toBeTruthy();
    expect(await third.json()).toMatchObject({
      json: { code: 'TOO_MANY_REQUESTS', status: 429 },
    });
    expect(stub.calls()).toBe(2);
  });

  it('counts another address apart, and another path under the same prefix with the first', async () => {
    const stub = stubRoute('/api/inbox/hooks');
    const app = testApp({ routes: [stub], openRouteLimits: two('/api/inbox/hooks/*') });
    expect((await send(app, '/api/inbox/hooks/a', { address: '203.0.113.1' })).status).toBe(204);
    expect((await send(app, '/api/inbox/hooks/b', { address: '203.0.113.1' })).status).toBe(204);
    // Another path, the same address: the key is the mounted prefix, never the path.
    expect((await send(app, '/api/inbox/hooks/c', { address: '203.0.113.1' })).status).toBe(429);
    expect((await send(app, '/api/inbox/hooks/a', { address: '203.0.113.2' })).status).toBe(204);
    expect(stub.calls()).toBe(3);
  });

  it('fresh IPv6 addresses inside one /64 share one count; another /64 counts apart', async () => {
    const stub = stubRoute('/api/inbox/hooks');
    const app = testApp({ routes: [stub], openRouteLimits: two('/api/inbox/hooks/*') });
    const inOne64 = ['2001:db8:5:6::1', '2001:db8:5:6:ffff:1:2:3', '2001:db8:5:6:abcd::99'];
    expect((await send(app, '/api/inbox/hooks/x', { address: inOne64[0] })).status).toBe(204);
    expect((await send(app, '/api/inbox/hooks/x', { address: inOne64[1] })).status).toBe(204);
    expect((await send(app, '/api/inbox/hooks/x', { address: inOne64[2] })).status).toBe(429);
    expect((await send(app, '/api/inbox/hooks/x', { address: '2001:db8:5:7::1' })).status).toBe(
      204,
    );
    // IPv4 is counted per address as before, and its mapped IPv6 form with it.
    expect((await send(app, '/api/inbox/hooks/x', { address: '203.0.113.70' })).status).toBe(204);
    expect((await send(app, '/api/inbox/hooks/x', { address: '::ffff:203.0.113.70' })).status).toBe(
      204,
    );
    expect((await send(app, '/api/inbox/hooks/x', { address: '203.0.113.70' })).status).toBe(429);
    expect((await send(app, '/api/inbox/hooks/x', { address: '203.0.113.71' })).status).toBe(204);
    expect(stub.calls()).toBe(6);
  });

  it('never refuses a request without an address header', async () => {
    const stub = stubRoute('/api/inbox/hooks');
    const app = testApp({ routes: [stub], openRouteLimits: two('/api/inbox/hooks/*') });
    for (let i = 0; i < 10; i += 1) {
      expect((await send(app, '/api/inbox/hooks/x')).status).toBe(204);
    }
    expect(stub.calls()).toBe(10);
  });

  it('keyByHost on /api/hooks/*: two hostnames from one address count apart', async () => {
    const stub = stubRoute('/api/hooks');
    const app = testApp({
      routes: [stub],
      openRouteLimits: two('/api/hooks/*', { keyByHost: true }),
    });
    const from = (host: string) => send(app, '/api/hooks/x', { address: '203.0.113.9', host });
    expect((await from('a.erp.test')).status).toBe(204);
    expect((await from('a.erp.test')).status).toBe(204);
    expect((await from('a.erp.test')).status).toBe(429);
    expect((await from('b.erp.test')).status).toBe(204);
    // Every method is limited, also one the route does not answer.
    expect(
      (await send(app, '/api/hooks/x', { address: '203.0.113.9', method: 'GET' })).status,
    ).toBe(429);
    expect(stub.calls()).toBe(3);
  });

  it('pinned, accepted cross-tenant behaviour: on /api/inbox/hooks/* one address counts once for every tenant, so tenant B is refused after tenant A’s burst', async () => {
    // The provider prefixes cannot know the tenant before the database is read; the count is per
    // address and prefix across tenants and hostnames (docs/DECISIONS.md, track TOBX).
    const stub = stubRoute('/api/inbox/hooks');
    const app = testApp({ routes: [stub], openRouteLimits: two('/api/inbox/hooks/*') });
    const provider = '198.51.100.20';
    const tenantA = '/api/inbox/hooks/test?account=tenant-a';
    const tenantB = '/api/inbox/hooks/test?account=tenant-b';
    expect((await send(app, tenantA, { address: provider, host: 'a.erp.test' })).status).toBe(204);
    expect((await send(app, tenantA, { address: provider, host: 'a.erp.test' })).status).toBe(204);
    expect((await send(app, tenantB, { address: provider, host: 'b.erp.test' })).status).toBe(429);
    expect(stub.calls()).toBe(2);
  });

  it('two apps of one process never share counts', async () => {
    const limits = two('/api/inbox/hooks/*');
    const first = testApp({ routes: [stubRoute('/api/inbox/hooks')], openRouteLimits: limits });
    const second = testApp({ routes: [stubRoute('/api/inbox/hooks')], openRouteLimits: limits });
    for (let i = 0; i < 2; i += 1)
      await send(first, '/api/inbox/hooks/x', { address: '192.0.2.1' });
    expect((await send(first, '/api/inbox/hooks/x', { address: '192.0.2.1' })).status).toBe(429);
    expect((await send(second, '/api/inbox/hooks/x', { address: '192.0.2.1' })).status).toBe(204);
  });
});

describe('the default app mounts OPEN_ROUTE_LIMITS', () => {
  it('60 calls of /api/sso/* a minute from one address on one hostname pass; call 61 is 429', async () => {
    // The clock stands at the start of a window (see the next case).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    try {
      const app = testApp();
      const from = (path: string, host: string, method = 'GET') =>
        send(app, path, { address: '203.0.113.51', host, method });
      const paths = ['/api/sso/start', `/api/sso/oidc/callback/${newId()}`, '/api/sso/confirm'];
      for (let i = 0; i < 60; i += 1) {
        const path = paths[i % 3] as string;
        // No such workspace: the routes answer 404, and are counted together.
        const res = await from(path, 'nobody.erp.test', path.endsWith('confirm') ? 'POST' : 'GET');
        expect(res.status).toBe(404);
      }
      const over = await from('/api/sso/start', 'nobody.erp.test');
      expect(over.status).toBe(429);
      expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
      expect((await from('/api/sso/start', 'nobody-else.erp.test')).status).toBe(404);
    } finally {
      vi.useRealTimers();
    }
  });

  it('600 POST /api/inbox/hooks/test with an empty body from one address answer 401; call 601 is 429', {
    timeout: 30_000,
  }, async () => {
    // The limiter counts in windows that start on the clock minute: 601 calls that cross one
    // (a slow runner) start a new count. The clock stands at the start of a window meanwhile;
    // only `Date` is faked, the timers run.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    // Each refusal of the hook waits for its floor (60 ms, `inbox/refusal.ts`; its own test is
    // `inbox/hooks-timing.test.ts`): 600 one after another are 36 s of waiting that say nothing
    // about the limiter.
    refusalHooks.floorMs = 0;
    try {
      const app = testApp();
      const statuses = new Map<number, number>();
      for (let i = 0; i < 600; i += 1) {
        const res = await send(app, '/api/inbox/hooks/test', {
          address: '203.0.113.50',
          body: '',
        });
        statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
      }
      expect([...statuses]).toEqual([[401, 600]]);
      const over = await send(app, '/api/inbox/hooks/test', { address: '203.0.113.50', body: '' });
      expect(over.status).toBe(429);
      expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    } finally {
      refusalHooks.floorMs = null;
      vi.useRealTimers();
    }
  });

  it('limits /api/pay/* at call 61 of one address and host, whatever the token', async () => {
    // As above: the clock stands at the start of a window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    try {
      const pay = stubRoute('/api/pay');
      const app = testApp({ routes: [pay] });
      const open = (n: number, host: string) =>
        send(app, `/api/pay/token-${n}`, { address: '203.0.113.80', host, method: 'GET' });
      for (let i = 0; i < 60; i += 1) expect((await open(i, 'a.erp.test')).status).toBe(204);
      const over = await open(60, 'a.erp.test');
      expect(over.status).toBe(429);
      expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
      expect((await open(61, 'b.erp.test')).status).toBe(204);
      expect(pay.calls()).toBe(61);
    } finally {
      vi.useRealTimers();
    }
  });

  it('limits /api/inbox/widget/session at call 21; /api/health and the widget messages never', async () => {
    const widget = stubRoute('/api/inbox/widget');
    const ping = vi.fn(async () => {});
    const app = testApp({ routes: [widget, healthRouteWith(ping)] });
    const address = '203.0.113.60';
    for (let i = 0; i < 20; i += 1) {
      expect((await send(app, '/api/inbox/widget/session', { address })).status).toBe(204);
    }
    expect((await send(app, '/api/inbox/widget/session', { address })).status).toBe(429);
    for (let i = 0; i < 30; i += 1) {
      expect((await send(app, '/api/inbox/widget/messages', { address })).status).toBe(204);
      const health = await send(app, '/api/health', { address, method: 'GET' });
      expect(health.status).toBe(200);
    }
    expect(widget.calls()).toBe(50);
  });
});

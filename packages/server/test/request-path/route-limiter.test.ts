// The per-address limits in memory in front of the open routes (`middleware/route-limiter.ts`).
// The two `createMemoryRateLimiter` cases are ported from the owner's repository
// (`packages/observability/src/observability.test.ts`, see THIRD_PARTY.md).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryRateLimiter,
  OPEN_ROUTE_LIMITS,
  type OpenRouteLimit,
} from '../../src/middleware/route-limiter.ts';
import { healthRouteWith } from '../../src/routes/health.ts';
import type { RouteModule } from '../../src/routes/types.ts';
import { testApp } from '../../src/testing.ts';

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

  it('allows 120 calls a minute by default', () => {
    const limiter = createMemoryRateLimiter({ now: () => 0 });
    for (let index = 0; index < 120; index += 1) expect(limiter.hit('x').allowed).toBe(true);
    const over = limiter.hit('x');
    expect(over).toMatchObject({ allowed: false, count: 121, retryAfterSeconds: 60 });
  });
});

describe('OPEN_ROUTE_LIMITS', () => {
  it('lists the open webhook prefixes and the widget calls, each per minute', () => {
    expect(OPEN_ROUTE_LIMITS).toEqual([
      { route: '/api/inbox/hooks/*', windowSeconds: 60, max: 600 },
      { route: '/api/schedule/hooks/*', windowSeconds: 60, max: 600 },
      { route: '/api/hooks/*', windowSeconds: 60, max: 600, keyByHost: true },
      { route: '/api/inbox/widget/session', windowSeconds: 60, max: 20 },
      { route: '/api/inbox/widget/config', windowSeconds: 60, max: 60 },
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
  it('600 POST /api/inbox/hooks/test with an empty body from one address answer 401; call 601 is 429', {
    timeout: 30_000,
  }, async () => {
    const app = testApp();
    const statuses = new Map<number, number>();
    for (let i = 0; i < 600; i += 1) {
      const res = await send(app, '/api/inbox/hooks/test', { address: '203.0.113.50', body: '' });
      statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
    }
    expect([...statuses]).toEqual([[401, 600]]);
    const over = await send(app, '/api/inbox/hooks/test', { address: '203.0.113.50', body: '' });
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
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

// The request limits on the request path (T06CS02, docs/design/part-06.md 2.8 and 4.2): the
// tenant's bucket is charged for every procedure of a tenant host before the session, the user's
// after it; every answer carries the `RateLimit-*` headers; `enforce` answers 429, `observe` only
// counts `over.rate.*`. Each test makes its own tenants and its own store with its own clock.

import type { UsageItem } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { APP_HOST, lockTenant, unique } from '../request-path/support.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const email = (prefix: string): string => `${unique(prefix)}@example.test`;

/** A tenant with these limits laid over its plan's, before its first request. */
async function tenantWith(limits: Record<string, number>, users = 1) {
  const people = Array.from({ length: users }, () => email('member'));
  const tenant = await seedTenant({ subdomain: unique('t'), plan: 'standard', users: people });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify(limits)],
    ),
  );
  return { tenant, people };
}

function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    add: (ms: number) => {
      t += ms;
    },
  };
}

const post = (host: string, path: string, cookie?: string): Request =>
  new Request(`https://${host}/api/rpc/${path}`, {
    method: 'POST',
    headers: {
      origin: `https://${host}`,
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: '{}',
  });

const rateHeaders = (res: Response) => ({
  limit: res.headers.get('RateLimit-Limit'),
  remaining: res.headers.get('RateLimit-Remaining'),
  reset: res.headers.get('RateLimit-Reset'),
});

describe('request limits on /api/rpc (T06CS02)', () => {
  it('a 200 and a refusal carry the headers of the bucket with the least left', async () => {
    const { tenant, people } = await tenantWith({ 'rate.user': 5 });
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store });
    const session = await signInAs(people[0] as string, tenant.host);

    const ok = await app.fetch(post(tenant.host, 'me/get', session.cookie));
    expect(ok.status).toBe(200);
    expect(rateHeaders(ok)).toEqual({ limit: '5', remaining: '4', reset: '0' });

    // A refusal (an unknown procedure, answered before the session) is charged to the tenant
    // bucket and carries its headers too.
    const missing = await app.fetch(post(tenant.host, 'nothing/here', session.cookie));
    expect(missing.status).toBe(404);
    expect(rateHeaders(missing)).toEqual({ limit: '6000', remaining: '5998', reset: '0' });

    // Without a session only the tenant bucket is charged, before the session lookup.
    const anonymous = await app.fetch(post(tenant.host, 'me/get'));
    expect(anonymous.status).toBe(401);
    expect(rateHeaders(anonymous)).toEqual({ limit: '6000', remaining: '5997', reset: '0' });
    expect(store.peek(rateKey(tenant.tenantId, { kind: 'user', id: session.userId }), 5)).toEqual({
      limit: 5,
      remaining: 4,
      resetSeconds: 0,
    });
  });

  it('a refusal after the session (a locked tenant) is charged to the user and carries the headers', async () => {
    const { tenant, people } = await tenantWith({ 'rate.user': 5 });
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store });
    const session = await signInAs(people[0] as string, tenant.host);
    await lockTenant(tenant.tenantId);
    // `records.list` is not lockExempt: the stage refuses it after the session and the user charge.
    const locked = await app.fetch(post(tenant.host, 'records/list', session.cookie));
    expect(locked.status).toBe(402);
    expect(rateHeaders(locked)).toEqual({ limit: '5', remaining: '4', reset: '0' });
    expect(store.peek(rateKey(tenant.tenantId), 6000).remaining).toBe(5999);
  });

  it('enforce: an empty user bucket answers 429 with its scope, the wait and Retry-After', async () => {
    const { tenant, people } = await tenantWith({ 'rate.user': 2, 'limits.enforce': 1 });
    const time = clock();
    const store = memoryRateStore({ now: time.now });
    const app = testApp({ rateStore: store });
    const session = await signInAs(people[0] as string, tenant.host);
    expect((await app.fetch(post(tenant.host, 'me/get', session.cookie))).status).toBe(200);
    time.add(15_000);
    const last = await app.fetch(post(tenant.host, 'me/get', session.cookie));
    expect(last.status).toBe(200);
    expect(rateHeaders(last)).toEqual({ limit: '2', remaining: '0', reset: '45' });
    time.add(5_000);
    const refused = await app.fetch(post(tenant.host, 'me/get', session.cookie));
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('40');
    expect(rateHeaders(refused)).toEqual({ limit: '2', remaining: '0', reset: '40' });
    expect(refused.headers.get('cache-control')).toBe('no-store');
    const body = (await refused.json()) as { json: { code: string; data: unknown } };
    expect(body.json.code).toBe('RATE_LIMITED');
    expect(body.json.data).toEqual({ scope: 'user', retryAfterSeconds: 40 });
    // Once the first hit has left the window the user is admitted again.
    time.add(40_000);
    expect((await app.fetch(post(tenant.host, 'me/get', session.cookie))).status).toBe(200);
  });

  it('observe: nothing is refused, and over.rate.user is counted for the tenant', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { tenant, people } = await tenantWith({ 'rate.user': 1, 'limits.enforce': 0 });
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const batches: UsageItem[][] = [];
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store, usage: async (b) => void batches.push(b) });
    const session = await signInAs(people[0] as string, tenant.host);
    const answers: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await app.fetch(post(tenant.host, 'me/get', session.cookie));
      answers.push(res.status);
      expect(rateHeaders(res).remaining).toBe('0');
    }
    expect(answers).toEqual([200, 200, 200]);
    const over = batches
      .flat()
      .filter((item) => item.metric.startsWith('over.'))
      .map((item) => [item.tenantId, item.metric, item.value]);
    expect(over).toEqual([
      [tenant.tenantId, 'over.rate.user', 1],
      [tenant.tenantId, 'over.rate.user', 1],
    ]);
  });

  it('a public procedure is charged to the tenant bucket and given the headers', async () => {
    const { tenant } = await tenantWith({ 'rate.tenant': 2, 'limits.enforce': 1 });
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store });
    const one = await app.fetch(post(tenant.host, 'branding/get'));
    expect(one.status).toBe(200);
    expect(rateHeaders(one)).toEqual({ limit: '2', remaining: '1', reset: '0' });
    const two = await app.fetch(post(tenant.host, 'branding/get'));
    expect(two.status).toBe(200);
    expect(rateHeaders(two)).toEqual({ limit: '2', remaining: '0', reset: '60' });
    const three = await app.fetch(post(tenant.host, 'branding/get'));
    expect(three.status).toBe(429);
    expect(three.headers.get('Retry-After')).toBe('60');
    expect(((await three.json()) as { json: { data: unknown } }).json.data).toEqual({
      scope: 'tenant',
      retryAfterSeconds: 60,
    });
  });

  it('tenant A at an empty bucket leaves tenant B untouched, and its 429 names nothing of B', async () => {
    const a = await tenantWith({ 'rate.tenant': 1, 'limits.enforce': 1 });
    const b = await tenantWith({ 'rate.tenant': 1, 'limits.enforce': 1 });
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store });
    const sessionB = await signInAs(b.people[0] as string, b.tenant.host);
    expect((await app.fetch(post(a.tenant.host, 'branding/get'))).status).toBe(200);
    const refused = await app.fetch(post(a.tenant.host, 'branding/get'));
    expect(refused.status).toBe(429);
    const text = await refused.text();
    for (const secret of [b.tenant.tenantId, b.tenant.subdomain, sessionB.userId, b.people[0]]) {
      expect(text).not.toContain(secret as string);
    }
    expect([...refused.headers.values()].join(' ')).not.toContain(b.tenant.tenantId);
    const fromB = await app.fetch(post(b.tenant.host, 'me/get', sessionB.cookie));
    expect(fromB.status).toBe(200);
    expect(rateHeaders(fromB)).toEqual({ limit: '1', remaining: '0', reset: '60' });
    expect(store.peek(rateKey(b.tenant.tenantId), 1).remaining).toBe(0);
    // A's bucket was not charged by B's request: still the one hit.
    expect(store.peek(rateKey(a.tenant.tenantId), 5).remaining).toBe(4);
  });

  it('peek leaves the count unchanged', async () => {
    const { tenant } = await tenantWith({ 'rate.tenant': 10 });
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store });
    await app.fetch(post(tenant.host, 'branding/get'));
    for (let i = 0; i < 5; i += 1) {
      expect(store.peek(rateKey(tenant.tenantId), 10).remaining).toBe(9);
    }
    const next = await app.fetch(post(tenant.host, 'branding/get'));
    expect(rateHeaders(next).remaining).toBe('8');
  });

  it('a host without a tenant is not charged and carries no headers', async () => {
    const { people } = await tenantWith({});
    const store = memoryRateStore({ now: clock().now });
    const app = testApp({ rateStore: store });
    const session = await signInAs(people[0] as string, APP_HOST);
    const res = await app.fetch(post(APP_HOST, 'tenants/mine', session.cookie));
    expect(res.status).toBe(200);
    expect(rateHeaders(res)).toEqual({ limit: null, remaining: null, reset: null });
    expect(store.size()).toBe(0);
  });
});

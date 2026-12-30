// The request limiter of T06CS02 (docs/design/part-06.md 2.8): the memory store with an injected
// clock, and `chargeRate` on bare requests. No database, no real waiting.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindRateStore,
  chargeAlways,
  chargeRate,
  memoryRateStore,
  RATE_WINDOW_MS,
  rateKey,
  rateStore,
  rateStoreOf,
  setRateHeaders,
  setRateStore,
} from '../../src/limits/rate.ts';
import { closeUsage, openUsage } from '../../src/usage.ts';

const A = '0190a0b0-0000-7000-8000-00000000000a';
const B = '0190a0b0-0000-7000-8000-00000000000b';
const ENFORCE = { LIMITS_ENFORCE: '1' };

afterEach(() => {
  vi.restoreAllMocks();
  setRateStore(null);
});

/** A clock the test moves. */
function clock(start = 0) {
  let t = start;
  return {
    now: () => t,
    set: (ms: number) => {
      t = ms;
    },
    add: (ms: number) => {
      t += ms;
    },
  };
}

/** A bare request, as `chargeRate` takes it (a Hono context holds one as `c.req.raw`). */
const request = () => ({ req: { raw: new Request('https://t.erp.test/api/rpc/me/get') } });

/** The most admitted hits of any 60-second window `[a, a + 60 s)` (`times` ascending). */
function mostInAnyWindow(times: number[]): number {
  let most = 0;
  let end = 0;
  for (let start = 0; start < times.length; start += 1) {
    while (end < times.length && (times[end] as number) < (times[start] as number) + RATE_WINDOW_MS)
      end += 1;
    most = Math.max(most, end - start);
  }
  return most;
}

describe('memoryRateStore: a 60-second window', () => {
  it('KL2: 1,200 hits spread evenly over one minute against 600 admit 594 to 606', async () => {
    const t0 = 37_300;
    const time = clock(t0);
    const store = memoryRateStore({ now: time.now });
    const admitted: number[] = [];
    const resets: number[] = [];
    for (let i = 0; i < 1200; i += 1) {
      time.set(t0 + i * 50);
      const hit = store.hit('k', 600, 1);
      if (hit.ok) admitted.push(time.now());
      else resets.push(hit.resetSeconds);
    }
    expect(admitted.length).toBeGreaterThanOrEqual(594);
    expect(admitted.length).toBeLessThanOrEqual(606);
    expect(mostInAnyWindow(admitted)).toBeLessThanOrEqual(600);
    expect(resets.length).toBe(1200 - admitted.length);
    expect(resets.every((s) => s > 0)).toBe(true);

    // The same load through `chargeRate` in `enforce`: every refusal carries a wait above 0.
    const time2 = clock(t0);
    const store2 = memoryRateStore({ now: time2.now });
    const refusals: number[] = [];
    let accepted = 0;
    for (let i = 0; i < 1200; i += 1) {
      time2.set(t0 + i * 50);
      const refused = await chargeRate(request(), {
        tenantId: A,
        limits: { 'rate.tenant': 600 },
        store: store2,
        env: ENFORCE,
      });
      if (refused) {
        expect(refused.scope).toBe('tenant');
        refusals.push(refused.retryAfterSeconds);
      } else accepted += 1;
    }
    expect(accepted).toBeGreaterThanOrEqual(594);
    expect(accepted).toBeLessThanOrEqual(606);
    expect(refusals.length).toBe(1200 - accepted);
    expect(refusals.every((s) => s > 0)).toBe(true);
  });

  it('no 60-second window admits more than perMinute over three minutes of double load', () => {
    const t0 = 12_345.6;
    const time = clock(t0);
    const store = memoryRateStore({ now: time.now });
    const admitted: number[] = [];
    for (let i = 0; i < 3600; i += 1) {
      time.set(t0 + i * 50);
      if (store.hit('k', 600).ok) admitted.push(time.now());
    }
    expect(mostInAnyWindow(admitted)).toBeLessThanOrEqual(600);
    // Close to the limit: hits are counted at most one second longer than 60 s.
    expect(admitted.length).toBeGreaterThanOrEqual(1700);
  });

  it('refills as hits leave the window (injected clock)', () => {
    const time = clock(1_000);
    const store = memoryRateStore({ now: time.now });
    expect(store.hit('k', 3)).toEqual({ ok: true, limit: 3, remaining: 2, resetSeconds: 0 });
    time.add(10_000);
    expect(store.hit('k', 3)).toEqual({ ok: true, limit: 3, remaining: 1, resetSeconds: 0 });
    time.add(10_000);
    // The last hit leaves the bucket empty: one more is admitted when the first hit leaves.
    expect(store.hit('k', 3)).toEqual({ ok: true, limit: 3, remaining: 0, resetSeconds: 40 });
    time.add(5_000);
    expect(store.hit('k', 3)).toEqual({ ok: false, limit: 3, remaining: 0, resetSeconds: 35 });
    time.set(1_000 + RATE_WINDOW_MS - 1);
    expect(store.hit('k', 3).ok).toBe(false);
    time.set(1_000 + RATE_WINDOW_MS);
    expect(store.hit('k', 3)).toEqual({ ok: true, limit: 3, remaining: 0, resetSeconds: 10 });
    // A key with no hit in the last 60 s shows its whole limit and no wait.
    time.add(RATE_WINDOW_MS);
    expect(store.peek('k', 3)).toEqual({ limit: 3, remaining: 3, resetSeconds: 0 });
    expect(store.peek('never', 7)).toEqual({ limit: 7, remaining: 7, resetSeconds: 0 });
  });

  it('a cost takes that many places; a hit that does not fit is not counted', () => {
    const time = clock(0);
    const store = memoryRateStore({ now: time.now });
    expect(store.hit('k', 10, 4).remaining).toBe(6);
    expect(store.hit('k', 10, 4).remaining).toBe(2);
    const refused = store.hit('k', 10, 3);
    expect(refused.ok).toBe(false);
    expect(refused.remaining).toBe(2);
    expect(store.hit('k', 10, 2)).toMatchObject({ ok: true, remaining: 0 });
    expect(store.hit('other', 5, 6).ok).toBe(false);
    expect(store.peek('other', 5).remaining).toBe(5);
  });

  it('peek charges nothing', () => {
    const time = clock(0);
    const store = memoryRateStore({ now: time.now });
    store.hit('k', 5);
    store.hit('k', 5);
    for (let i = 0; i < 20; i += 1) expect(store.peek('k', 5).remaining).toBe(3);
    expect(store.hit('k', 5).remaining).toBe(2);
    expect(store.size()).toBe(1);
  });

  it('drops the least recently used key above max', () => {
    const time = clock(0);
    const store = memoryRateStore({ max: 2, now: time.now });
    store.hit('a', 5);
    store.hit('b', 5);
    store.hit('a', 5);
    store.hit('c', 5);
    expect(store.size()).toBe(2);
    expect(store.peek('b', 5).remaining).toBe(5);
    expect(store.peek('a', 5).remaining).toBe(3);
    expect(store.peek('c', 5).remaining).toBe(4);
  });

  it('a lowered limit counts what was already admitted', () => {
    const time = clock(0);
    const store = memoryRateStore({ now: time.now });
    for (let i = 0; i < 5; i += 1) store.hit('k', 10);
    time.add(1_500);
    expect(store.hit('k', 3)).toEqual({ ok: false, limit: 3, remaining: 0, resetSeconds: 59 });
  });
});

describe('chargeRate', () => {
  it('two tenants and two users never share a bucket', async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const limits = { 'rate.tenant': 3, 'rate.user': 1 };
    const charge = (tenantId: string, user: string) =>
      chargeRate(request(), {
        tenantId,
        limits,
        subject: { kind: 'user', id: user },
        store,
        env: ENFORCE,
      });
    expect(await charge(A, 'u1')).toBeNull();
    expect(await charge(A, 'u1')).toEqual({ scope: 'user', retryAfterSeconds: 60 });
    expect(await charge(A, 'u2')).toBeNull();
    // The same user id in tenant B is another bucket.
    expect(await charge(B, 'u1')).toBeNull();
    // Tenant A has taken all three places; B still has two.
    expect(await charge(A, 'u3')).toEqual({ scope: 'tenant', retryAfterSeconds: 60 });
    expect(await charge(B, 'u2')).toBeNull();
    expect(store.peek(rateKey(A), 3).remaining).toBe(0);
    expect(store.peek(rateKey(B), 3).remaining).toBe(1);
    expect(rateKey(A, { kind: 'user', id: 'u1' })).not.toBe(rateKey(B, { kind: 'user', id: 'u1' }));
    expect(rateKey(A, { kind: 'key', id: 'x' })).not.toBe(rateKey(A, { kind: 'portal', id: 'x' }));
  });

  it('charges the tenant once per request, and the subject each time it is named', async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const limits = { 'rate.tenant': 10, 'rate.key': 10 };
    const one = request();
    await chargeRate(one, { tenantId: A, limits, store, env: ENFORCE });
    await chargeRate(one, { tenantId: A, limits, subject: { kind: 'key', id: 'k1' }, store });
    expect(store.peek(rateKey(A), 10).remaining).toBe(9);
    expect(store.peek(rateKey(A, { kind: 'key', id: 'k1' }), 10).remaining).toBe(9);
    // A request charged only with a subject also charges its tenant (design 10.1).
    await chargeRate(request(), { tenantId: A, limits, subject: { kind: 'key', id: 'k1' }, store });
    expect(store.peek(rateKey(A), 10).remaining).toBe(8);
    expect(store.peek(rateKey(A, { kind: 'key', id: 'k1' }), 10).remaining).toBe(8);
  });

  it('the limit keys of fairUseOf and their defaults', async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const charge = (kind: 'user' | 'key' | 'portal') =>
      chargeRate(request(), { tenantId: A, limits: {}, subject: { kind, id: kind }, store });
    await charge('user');
    await charge('key');
    await charge('portal');
    expect(store.peek(rateKey(A), 6000).remaining).toBe(5997);
    const headers = new Headers();
    const r = request();
    await chargeRate(r, { tenantId: B, limits: {}, subject: { kind: 'portal', id: 'p' }, store });
    setRateHeaders(r.req.raw, headers);
    expect(headers.get('RateLimit-Limit')).toBe('120');
    expect(headers.get('RateLimit-Remaining')).toBe('119');
    expect(headers.get('RateLimit-Reset')).toBe('0');
  });

  it('observe refuses nothing and adds over.<key> to the request counters', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const store = memoryRateStore({ now: clock(0).now });
    const limits = { 'rate.tenant': 1, 'rate.user': 1, 'limits.enforce': 0 };
    for (let i = 0; i < 3; i += 1) {
      const r = request();
      const usage = openUsage(r.req.raw);
      const refused = await chargeRate(r, {
        tenantId: A,
        limits,
        subject: { kind: 'user', id: 'u' },
        store,
        env: ENFORCE,
      });
      expect(refused).toBeNull();
      const metrics = usage.items(A, new Date(0)).map((x) => x.metric);
      expect(metrics).toEqual(i === 0 ? [] : ['over.rate.tenant', 'over.rate.user']);
      closeUsage(r.req.raw);
    }
    // Observed hits are not counted: the bucket holds the one admitted hit.
    expect(store.peek(rateKey(A), 1).remaining).toBe(0);
  });

  it('the headers name the bucket with the least left; none for a request never charged', async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const r = request();
    await chargeRate(r, {
      tenantId: A,
      limits: { 'rate.tenant': 50, 'rate.user': 4 },
      subject: { kind: 'user', id: 'u' },
      store,
    });
    const headers = new Headers();
    setRateHeaders(r.req.raw, headers);
    expect([...headers.entries()]).toEqual([
      ['ratelimit-limit', '4'],
      ['ratelimit-remaining', '3'],
      ['ratelimit-reset', '0'],
    ]);
    const none = new Headers();
    setRateHeaders(request().req.raw, none);
    expect([...none.entries()]).toEqual([]);
  });

  it('the store is replaceable for the process, and an app binds its own to its requests', () => {
    const mine = memoryRateStore();
    expect(rateStoreOf()).toBe(rateStore());
    setRateStore(mine);
    expect(rateStoreOf(request().req.raw)).toBe(mine);
    setRateStore(null);
    expect(rateStore()).not.toBe(mine);
  });
});

describe('chargeAlways', () => {
  /** A request bound to this store, and the headers it would answer. */
  const bound = (store: ReturnType<typeof memoryRateStore>) => {
    const r = request();
    bindRateStore(r.req.raw, store);
    const headers = () => {
      const h = new Headers();
      setRateHeaders(r.req.raw, h);
      return ['Limit', 'Remaining', 'Reset'].map((name) => h.get(`RateLimit-${name}`));
    };
    return { r, headers };
  };

  it('a refusal carries the headers of the bucket that refused, not of one with a longer wait', async () => {
    const time = clock(0);
    const store = memoryRateStore({ now: time.now });
    store.hit('second', 1);
    time.set(30_000);
    const { r, headers } = bound(store);
    // The first bucket gives its last place, so it waits 60 s; the second is empty for 30 s more.
    const buckets = [
      { key: 'first', perMinute: 1 },
      { key: 'second', perMinute: 1 },
    ];
    expect(await chargeAlways(r, { scope: 'portal', buckets })).toEqual({
      scope: 'portal',
      retryAfterSeconds: 30,
    });
    expect(headers()).toEqual(['1', '0', '30']);
  });

  it('peek refuses on an empty bucket and draws nothing; a later bucket is not touched', async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const buckets = [
      { key: 'top', perMinute: 1, how: 'peek' as const },
      { key: 'own', perMinute: 5 },
    ];
    const one = bound(store);
    expect(await chargeAlways(one.r, { scope: 'portal', buckets })).toBeNull();
    // Only looked at, the first bucket is not among those the request was charged to.
    expect(one.headers()).toEqual(['5', '4', '0']);
    expect(store.size()).toBe(1);
    store.hit('top', 1);
    const two = bound(store);
    expect(await chargeAlways(two.r, { scope: 'portal', buckets })).toEqual({
      scope: 'portal',
      retryAfterSeconds: 60,
    });
    expect(two.headers()).toEqual(['1', '0', '60']);
    expect(store.peek('own', 5).remaining).toBe(4);
  });

  it('charges that start together do not all pass a ceiling they looked at together', async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const charge = (own: string) =>
      chargeAlways(bound(store).r, {
        scope: 'portal',
        buckets: [
          { key: 'top', perMinute: 1, how: 'peek' },
          { key: own, perMinute: 5 },
          { key: 'top', perMinute: 1 },
        ],
      });
    const refused = await Promise.all(['a', 'b', 'c'].map(charge));
    expect(refused.map((r) => r === null)).toEqual([true, false, false]);
    // The ceiling and the one bucket it had a place for: the two others never entered the store.
    expect(store.size()).toBe(2);
    expect(store.peek('b', 5).remaining).toBe(5);
  });

  it('a store that has to be waited for is charged in the same order', async () => {
    const inner = memoryRateStore({ now: clock(0).now });
    const asked: string[] = [];
    const store = {
      hit: async (key: string, perMinute: number, cost?: number) => {
        asked.push(`hit ${key}`);
        return inner.hit(key, perMinute, cost);
      },
      peek: async (key: string, perMinute: number) => {
        asked.push(`peek ${key}`);
        return inner.peek(key, perMinute);
      },
    };
    const buckets = [
      { key: 'top', perMinute: 1, how: 'peek' as const },
      { key: 'own', perMinute: 1 },
      { key: 'top', perMinute: 1 },
    ];
    const charge = async () => {
      const r = request();
      bindRateStore(r.req.raw, store);
      return chargeAlways(r, { scope: 'portal', buckets });
    };
    expect(await charge()).toBeNull();
    expect(await charge()).toEqual({ scope: 'portal', retryAfterSeconds: 60 });
    expect(asked).toEqual(['peek top', 'hit own', 'hit top', 'peek top']);
  });

  it("stands in place of the tenant's bucket once per request, for that tenant only", async () => {
    const store = memoryRateStore({ now: clock(0).now });
    const { r } = bound(store);
    const input = { scope: 'portal', buckets: [{ key: 'x', perMinute: 9 }], forTenant: A } as const;
    await chargeAlways(r, input);
    await chargeAlways(r, input);
    expect(store.peek('x', 9).remaining).toBe(8);
    const subject = { kind: 'portal', id: 'p' } as const;
    await chargeRate(r, { tenantId: A, limits: {}, subject });
    expect(store.peek(rateKey(A), 6000).remaining).toBe(6000);
    expect(store.peek(rateKey(A, subject), 120).remaining).toBe(119);
    await chargeRate(r, { tenantId: B, limits: {} });
    expect(store.peek(rateKey(B), 6000).remaining).toBe(5999);
  });
});

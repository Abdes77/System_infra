// The order the merge of main into track T06C chose after the host stage on the staff workspace's
// address (docs/DECISIONS.md, "T06C merge of main"; design part 19, 2.36 and part 6, 2.8 to 2.10):
// the staff gate first, then the app's request buckets, the front door and usage. A request the
// gate refuses takes no front-door place, charges no bucket and writes no usage, so a busy or
// limited tenant without `staff` still answers `404` there and its limits are never revealed. A
// request the gate lets through is counted for the alias's tenant only.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type FrontDoor, frontDoor } from '../../src/limits/front-door.ts';
import { memoryRateStore, type RateStore } from '../../src/limits/rate.ts';
import { testApp } from '../../src/testing.ts';
import type { UsageItem } from '../../src/usage.ts';
import { seedWorkspaceTenant, workspaceHostname } from './support.ts';

afterEach(() => vi.unstubAllEnvs());

type Tenant = Awaited<ReturnType<typeof seedWorkspaceTenant>>;
let a: Tenant;
let b: Tenant;

beforeAll(async () => {
  [a, b] = await Promise.all([seedWorkspaceTenant(true), seedWorkspaceTenant(false)]);
});

/** A front door that records each tenant it is asked for; `busy` refuses every request. */
function spyDoor(busy: boolean): { door: FrontDoor; entered: string[] } {
  const real = frontDoor();
  const entered: string[] = [];
  const door: FrontDoor = {
    async enter(tenantId, limits) {
      entered.push(tenantId);
      if (busy) return { ok: false, retryAfterSeconds: 2 };
      return real.enter(tenantId, limits);
    },
    inFlight: (tenantId) => real.inFlight(tenantId),
    waiting: (tenantId) => real.waiting(tenantId),
  };
  return { door, entered };
}

/** A memory store of buckets that records the key of each charge. */
function spyStore(): { store: RateStore; keys: string[] } {
  const real = memoryRateStore();
  const keys: string[] = [];
  return {
    keys,
    store: {
      hit(key, perMinute, cost) {
        keys.push(key);
        return real.hit(key, perMinute, cost);
      },
      peek: (key, perMinute) => real.peek(key, perMinute),
    },
  };
}

/** A workspace app for `tenant`, with a spying front door and store and the usage written. */
function workspaceApp(tenant: Tenant, busy: boolean) {
  const host = workspaceHostname();
  const { door, entered } = spyDoor(busy);
  const { store, keys } = spyStore();
  const usage: UsageItem[][] = [];
  const app = testApp({
    workspace: { host, tenantHost: tenant.host },
    frontDoor: door,
    rateStore: store,
    usage: async (items) => void usage.push(items),
  });
  return { client: app.as(null, host), entered, keys, usage };
}

describe('after the host stage on the workspace address (T06C merge of main)', () => {
  it('a tenant without staff answers 404 even with a busy front door: no place, no bucket, no usage', async () => {
    const { client, entered, keys, usage } = workspaceApp(b, true);
    for (const procedure of ['branding.get', 'me.get', 'records.list']) {
      const res = await client.call(procedure, {});
      expect(res.status, procedure).toBe(404);
      expect(res.data, procedure).toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(entered).toEqual([]);
    expect(keys).toEqual([]);
    expect(usage).toEqual([]);
  });

  it('a tenant with staff is counted by the front door, its bucket and its usage, as its own tenant only', async () => {
    const { client, entered, keys, usage } = workspaceApp(a, false);
    expect((await client.call('branding.get', {})).status).toBe(200);
    expect(entered).toEqual([a.tenantId]);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(JSON.parse(key)[0]).toBe(a.tenantId);
    expect(usage.flat().length).toBeGreaterThan(0);
    expect(usage.flat().every((item) => item.tenantId === a.tenantId)).toBe(true);
  });

  it('a tenant with staff and a busy front door answers TENANT_BUSY, and the request is counted', async () => {
    const { client, entered, usage } = workspaceApp(a, true);
    const res = await client.call('branding.get', {});
    expect(res.status).toBe(429);
    expect(res.data).toMatchObject({ code: 'TENANT_BUSY', data: { retryAfterSeconds: 2 } });
    expect(entered).toEqual([a.tenantId]);
    expect(usage.flat().every((item) => item.tenantId === a.tenantId)).toBe(true);
    expect(usage).toHaveLength(1);
  });
});

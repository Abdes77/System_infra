// `limits.status` (T06CS07, docs/design/part-06.md 4.2): who may ask, both modes, the rate buckets
// of the tenant and of the caller as `peek` gives them (asking charges nothing beyond the request
// itself), the database places in use, the quotas with and without a value as `usage_now` gives
// them, and nothing of another tenant.

import { join } from 'node:path';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, platformApi, tenantWorkInUse } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

interface Status {
  mode: 'observe' | 'enforce';
  items: {
    key: string;
    used: number | null;
    limit: number | null;
    period: string;
    billedBeyond: boolean;
  }[];
}

const today = (): string => new Date().toISOString().slice(0, 10);
const email = (prefix: string): string => `${unique(prefix)}@example.test`;
const itemOf = (status: Status, key: string) => status.items.find((i) => i.key === key);

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string };
const seedActor = { userId: null, staffId: null, requestId: 'server-limits-status-seed' };

/**
 * A tenant on the CRM template with these limits laid over its plan's before its first request:
 * its admin holds `manageMembers`; `sales` does not.
 */
async function tenantWith(limits: Record<string, number>) {
  const admin = email('admin');
  const sales = email('sales');
  const tenant = await seedTenant({
    subdomain: unique('l'),
    plan: 'standard',
    users: [admin, sales],
  });
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: seeded.version }],
    doc: { schemaVersion: 1, objects: [] },
  });
  await setUserRoles(db, seedActor, tenant.users[admin] as string, [ROLE_IDS.admin]);
  await setUserRoles(db, seedActor, tenant.users[sales] as string, [ROLE_IDS.sales]);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify(limits)],
    ),
  );
  const session = await signInAs(admin, tenant.host);
  const salesSession = await signInAs(sales, tenant.host);
  return { tenant, session, salesSession };
}

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * The items, those after `ai.tokens_month` that other files define sorted by key: they stand in the
 * order their files were loaded, which the test files that ran before in this worker decide.
 */
function inOrder(status: Status): Status['items'] {
  const items = [...status.items];
  const from = items.findIndex((i) => i.key === 'ai.tokens_month') + 1;
  const others = items.splice(from, items.length - from - 2);
  others.sort((a, b) => (a.key < b.key ? -1 : 1));
  items.splice(from, 0, ...others);
  return items;
}

describe('limits.status', () => {
  it('refuses a member without manageMembers, and a call without a session', async () => {
    const { tenant, session, salesSession } = await tenantWith({});
    const app = testApp();
    expect((await app.as(salesSession, tenant.host).call('limits.status')).status).toBe(403);
    expect((await app.as(null, tenant.host).call('limits.status')).status).toBe(401);
    expect((await app.as(session, tenant.host).call('limits.status')).status).toBe(200);
  });

  it('answers observe by default and enforce when the tenant enforces', async () => {
    const observe = await tenantWith({ 'limits.enforce': 0 });
    const enforce = await tenantWith({ 'limits.enforce': 1 });
    const app = testApp();
    const a = await app.as(observe.session, observe.tenant.host).call('limits.status');
    const b = await app.as(enforce.session, enforce.tenant.host).call('limits.status');
    expect([a.status, (a.data as Status).mode]).toEqual([200, 'observe']);
    expect([b.status, (b.data as Status).mode]).toEqual([200, 'enforce']);
  });

  it('lists the rate keys, db.concurrent and one item per quota, in the order of the limits', async () => {
    const { tenant, session } = await tenantWith({ 'rate.user': 50, 'records.count': 100 });
    const res = await testApp().as(session, tenant.host).call('limits.status');
    const status = res.data as Status;
    expect(inOrder(status).map((i) => [i.key, i.period])).toEqual([
      ['rate.tenant', 'minute'],
      ['rate.user', 'minute'],
      ['db.concurrent', 'now'],
      ['records.count', 'now'],
      ['storage.bytes', 'now'],
      ['ai.tokens_month', 'month'],
      ['datasources.calls_month', 'month'],
      ['voice.seconds_month', 'month'],
      ['webhooks.deliveries_month', 'month'],
      ['portal.users', 'now'],
      ['portal.links', 'now'],
    ]);
    expect(itemOf(status, 'rate.tenant')?.limit).toBe(6000);
    expect(itemOf(status, 'rate.user')?.limit).toBe(50);
    expect(itemOf(status, 'db.concurrent')?.limit).toBe(4);
    expect(itemOf(status, 'datasources.calls_month')?.limit).toBe(20_000);
  });

  it('lists the calls by API key of the month while the tenant has the feature api.keys', async () => {
    const { tenant, session } = await tenantWith({});
    await overrideFeatures(tenant.tenantId, { 'api.keys': true });
    await platformApi().usage_add([
      { tenantId: tenant.tenantId, day: today(), metric: 'api_key_calls', value: 12 },
    ]);
    const status = (await testApp().as(session, tenant.host).call('limits.status')).data as Status;
    expect(inOrder(status).map((i) => i.key)).toEqual([
      'rate.tenant',
      'rate.user',
      'db.concurrent',
      'records.count',
      'storage.bytes',
      'ai.tokens_month',
      'api.calls_month',
      'datasources.calls_month',
      'voice.seconds_month',
      'webhooks.deliveries_month',
      'portal.users',
      'portal.links',
    ]);
    expect(itemOf(status, 'api.calls_month')).toEqual({
      key: 'api.calls_month',
      used: 12,
      limit: 100_000,
      period: 'month',
      billedBeyond: false,
    });
  });

  it('gives used and limit of the quotas as usage_now and the limits say, null without a value', async () => {
    const { tenant, session } = await tenantWith({ 'records.count': 100, 'ai.tokens_month': 900 });
    await platformApi().usage_add([
      { tenantId: tenant.tenantId, day: today(), metric: 'records', value: 42, set: true },
      { tenantId: tenant.tenantId, day: today(), metric: 'storage_bytes', value: 7000, set: true },
      { tenantId: tenant.tenantId, day: today(), metric: 'ai_tokens', value: 300 },
    ]);
    const stored = await platformApi().usage_now(tenant.tenantId);
    const latest = (metric: string) => stored.find((r) => r.metric === metric);
    const res = await testApp().as(session, tenant.host).call('limits.status');
    const status = res.data as Status;
    expect(itemOf(status, 'records.count')).toEqual({
      key: 'records.count',
      used: latest('records')?.latest,
      limit: 100,
      period: 'now',
      billedBeyond: false,
    });
    expect(itemOf(status, 'records.count')?.used).toBe(42);
    expect(itemOf(status, 'storage.bytes')).toEqual({
      key: 'storage.bytes',
      used: latest('storage_bytes')?.latest,
      limit: null,
      period: 'now',
      billedBeyond: false,
    });
    expect(itemOf(status, 'storage.bytes')?.used).toBe(7000);
    expect(itemOf(status, 'ai.tokens_month')).toEqual({
      key: 'ai.tokens_month',
      used: latest('ai_tokens')?.monthSum,
      limit: 900,
      period: 'month',
      billedBeyond: false,
    });
    expect(itemOf(status, 'ai.tokens_month')?.used).toBe(300);
  });

  it('reads the buckets with peek: asking twice adds only the requests themselves', async () => {
    const { tenant, session } = await tenantWith({ 'rate.user': 10, 'rate.tenant': 100 });
    const store = memoryRateStore({ now: () => 1_000_000 });
    const app = testApp({ rateStore: store });
    const client = app.as(session, tenant.host);
    const userKey = rateKey(tenant.tenantId, { kind: 'user', id: session.userId });
    const tenantKey = rateKey(tenant.tenantId);

    const first = (await client.call('limits.status')).data as Status;
    // The request itself was charged once to each bucket before the handler read them.
    expect(itemOf(first, 'rate.user')).toMatchObject({ used: 1, limit: 10 });
    expect(itemOf(first, 'rate.tenant')).toMatchObject({ used: 1, limit: 100 });
    // Reading is not charging: the buckets stand where the answer saw them.
    expect(store.peek(userKey, 10).remaining).toBe(9);
    expect(store.peek(tenantKey, 100).remaining).toBe(99);
    expect(store.peek(userKey, 10).remaining).toBe(9);

    const second = (await client.call('limits.status')).data as Status;
    expect(itemOf(second, 'rate.user')?.used).toBe(2);
    expect(itemOf(second, 'rate.tenant')?.used).toBe(2);
    expect(store.peek(userKey, 10).remaining).toBe(8);
  });

  it('counts the database places in use (db.concurrent)', async () => {
    const { tenant, session } = await tenantWith({ 'db.concurrent': 3 });
    let release: () => void = () => {};
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started: Promise<void>[] = [];
    const held = [0, 1].map(() => {
      let go: () => void = () => {};
      started.push(new Promise<void>((resolve) => (go = resolve)));
      return getTenantDb(tenant.tenantId).read(async () => {
        go();
        await until;
      });
    });
    await Promise.all(started);
    const inUse = tenantWorkInUse(tenant.tenantId);
    expect(inUse).toBeGreaterThanOrEqual(2);
    const res = await testApp().as(session, tenant.host).call('limits.status');
    release();
    await Promise.all(held);
    const item = itemOf(res.data as Status, 'db.concurrent');
    expect(item?.limit).toBe(3);
    // The two held places, and at most the one the request's own read takes.
    expect(item?.used).toBeGreaterThanOrEqual(inUse);
    expect(item?.used).toBeLessThanOrEqual(inUse + 1);
  });

  it("never shows another tenant's usage, buckets or places", async () => {
    const a = await tenantWith({ 'records.count': 100 });
    const b = await tenantWith({ 'records.count': 100 });
    await platformApi().usage_add([
      { tenantId: b.tenant.tenantId, day: today(), metric: 'records', value: 77, set: true },
      {
        tenantId: b.tenant.tenantId,
        day: today(),
        metric: 'storage_bytes',
        value: 5555,
        set: true,
      },
    ]);
    await platformApi().usage_add([
      { tenantId: a.tenant.tenantId, day: today(), metric: 'records', value: 3, set: true },
    ]);
    const store = memoryRateStore({ now: () => 2_000_000 });
    const app = testApp({ rateStore: store });
    // Tenant B is busy: its own requests fill its buckets.
    for (let i = 0; i < 5; i += 1) await app.as(b.session, b.tenant.host).call('me.get');
    const res = await app.as(a.session, a.tenant.host).call('limits.status');
    const status = res.data as Status;
    expect(itemOf(status, 'records.count')?.used).toBe(3);
    expect(itemOf(status, 'storage.bytes')?.used).toBe(0);
    expect(itemOf(status, 'rate.tenant')?.used).toBe(1);
    expect(itemOf(status, 'rate.user')?.used).toBe(1);
    expect(JSON.stringify(status)).not.toContain(b.tenant.tenantId);
  });

  it('reads usage through the usage cache of the process', async () => {
    const { tenant, session } = await tenantWith({ 'records.count': 10 });
    const read = vi.fn(async () => [
      { metric: 'records', latest: 9, latestDay: today(), monthSum: 9 },
    ]);
    const was = setQuotaUsage(quotaUsageCache({ read }));
    try {
      const res = await testApp().as(session, tenant.host).call('limits.status');
      expect(itemOf(res.data as Status, 'records.count')).toMatchObject({ used: 9, limit: 10 });
      expect(read).toHaveBeenCalledWith(tenant.tenantId);
    } finally {
      setQuotaUsage(was);
    }
  });
});

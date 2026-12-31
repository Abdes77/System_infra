// T11DS02: the health snapshot (design 2.20, contract section 4). A page of the file's own tenants
// with planted usage rows, planted failures on a scratch queue (`deps.queueOf`), a published
// configuration with a pin and a plan limit: the row matches. An unreadable tenant (its config read
// throws through `deps.tenantDb`) gets `watch`/`unreadable` and the others of the page are still
// written; a closed tenant is not refreshed; a second refresh updates the row; `healthPart()` with
// the file's own prefix and tenants refreshes a pass and then waits 15 minutes of the injected
// clock; after a refresh no pooled connection of the admin role keeps a tenant.
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  createTestTenant,
  poolProbe,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  HEALTH_EVERY_SECONDS,
  type HealthDeps,
  healthPart,
  readTenantHealth,
  refreshHealthPage,
} from '../../src/fleet/health.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11d_health${SUFFIX}`;
const PLAN = `t11dhealth${SUFFIX}`;
const TEMPLATE_KEY = `t11d_health_${SUFFIX}`;
const NOW = new Date('2026-12-17T10:00:00.000Z');
const TODAY = '2026-12-17';
const actor = { userId: null, staffId: null, requestId: 't11d-health-test' };

const tenants: string[] = [];
let busy: string; // usage, failures, a pinned configuration, near a limit
let quiet: string; // nothing planted
let broken: string; // its configuration read throws
let closed: string; // closed: never refreshed
let databaseId: string;
let templateId: string;
let scratch: ScratchQueue;

/** `days` before TODAY, as `YYYY-MM-DD`. */
const dayBefore = (days: number): string =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

const plantUsage = (tenantId: string, rows: [number, string, number][]) =>
  withConn('migrator', 'platform', async (c) => {
    for (const [ago, metric, value] of rows) {
      await c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::date, $3, $4)
         on conflict (tenant_id, day, metric) do update set value = excluded.value`,
        [tenantId, dayBefore(ago), metric, value],
      );
    }
  });

const addFailure = async (tenantId: string): Promise<string> => {
  const id = newId();
  await scratch.queue.failures.add({
    id,
    queue: 'bulk',
    job: `t11d.health${SUFFIX}`,
    tenantId,
    attempts: 3,
    code: 'internal',
    message: 'it failed',
  });
  return id;
};

const deps = (over: HealthDeps = {}): HealthDeps => ({
  queueOf: async (): Promise<Queue> => scratch.queue,
  tenantDb: (id: string): TenantDb => {
    if (id === broken) {
      return {
        tenantId: id,
        read: () => Promise.reject(new Error('the tenant database cannot be read')),
      };
    }
    return getTenantDb(id, 'admin');
  },
  ...over,
});

beforeAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)`, [
      PLAN,
      JSON.stringify({ seats: 10, records: 1000 }),
    ]);
    templateId = newId();
    await c.query('insert into platform.templates (id, key, name) values ($1::uuid, $2, $2)', [
      templateId,
      TEMPLATE_KEY,
    ]);
    await c.query(
      `insert into platform.template_versions (template_id, version, status, doc, published_at)
       values ($1::uuid, 1, 'published', $2::jsonb, now())`,
      [templateId, JSON.stringify({ schemaVersion: 1, objects: [] })],
    );
  });
  const first = await createTestTenant({ planKey: PLAN });
  databaseId = first.databaseId;
  tenants.push(first.tenantId);
  for (let i = 0; i < 2; i++) tenants.push((await createTestTenant({ planKey: PLAN })).tenantId);
  [busy, quiet, broken] = tenants as [string, string, string];
  closed = (await createTestTenant({ planKey: PLAN, status: 'closed' })).tenantId;
  tenants.push(closed);
  await commitVersion(getTenantDb(busy), actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
  await plantUsage(busy, [
    [0, 'api_calls', 600],
    [3, 'api_calls', 400],
    [10, 'api_calls', 5_000], // outside the 7 days
    [1, 'api_errors', 60],
    [9, 'api_errors', 500], // outside the 7 days
    [2, 'emails_sent', 7],
    [20, 'emails_sent', 5],
    [40, 'emails_sent', 1_000], // outside the 30 days
    [5, 'ai_tokens', 1_234],
    [3, 'seats', 5],
    [1, 'seats', 9], // the latest: 90 % of 10
    [1, 'records', 100],
    [1, 'storage_bytes', 2_048],
    [-1, 'api_calls', 99], // a day after "today" is not counted
  ]);
  // A planted row of the closed tenant: it must not be refreshed anyway.
  await plantUsage(closed, [[0, 'api_calls', 1]]);
  scratch = await scratchQueue();
  await addFailure(busy);
  await addFailure(busy);
  const resolved = await addFailure(busy);
  await scratch.queue.failures.resolve(resolved, 'discarded', newId());
  await addFailure(broken);
}, 60_000);

afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [
      tenants,
    ]);
    await c.query('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
  });
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]),
  );
  await scratch?.drop();
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

describe('refreshHealthPage', () => {
  it('writes the row of every active tenant of the page; an unreadable one gets watch', async () => {
    const result = await refreshHealthPage([busy, quiet, broken, closed], {
      now: NOW,
      deps: deps(),
    });
    expect(result).toEqual({ refreshed: 3, unreadable: 1 });

    expect(await readTenantHealth(busy)).toEqual({
      tenantId: busy,
      refreshedAt: NOW.toISOString(),
      state: 'bad',
      reasons: [
        { code: 'errors_high', value: 60 },
        { code: 'jobs_failing', value: 2 },
        { code: 'near_limit', metric: 'seats', value: 9, limit: 10 },
      ],
      lastActiveDay: TODAY,
      apiCalls7d: 1_000,
      apiErrors7d: 60,
      emails30d: 12,
      aiTokens30d: 1_234,
      records: 100,
      seats: 9,
      storageBytes: 2_048,
      openJobFailures: 2,
      configVersion: 1,
      pins: [{ templateId, key: TEMPLATE_KEY, version: 1 }],
    });

    const created = (await readTenantHealth(quiet)) as NonNullable<
      Awaited<ReturnType<typeof readTenantHealth>>
    >;
    // Created after NOW's day: not inactive yet (counted from its creation day).
    expect(created).toEqual({
      tenantId: quiet,
      refreshedAt: NOW.toISOString(),
      state: 'ok',
      reasons: [],
      lastActiveDay: null,
      apiCalls7d: 0,
      apiErrors7d: 0,
      emails30d: 0,
      aiTokens30d: 0,
      records: null,
      seats: null,
      storageBytes: null,
      openJobFailures: 0,
      configVersion: null,
      pins: [],
    });

    // The unreadable tenant: nothing of its own reads leaks in, nothing of another tenant either.
    expect(await readTenantHealth(broken)).toMatchObject({
      tenantId: broken,
      state: 'watch',
      reasons: [{ code: 'unreadable' }],
      openJobFailures: 0,
      configVersion: null,
      pins: [],
      apiCalls7d: 0,
    });
    expect(await readTenantHealth(closed)).toBeNull();
  });

  it('a queue that cannot be read makes the tenants of its database unreadable', async () => {
    const result = await refreshHealthPage([quiet], {
      now: NOW,
      deps: deps({ queueOf: () => Promise.reject(new Error('no queue')) }),
    });
    expect(result).toEqual({ refreshed: 1, unreadable: 1 });
    expect((await readTenantHealth(quiet))?.reasons).toEqual([{ code: 'unreadable' }]);
  });

  it("only-workers: counts a tenant's open failures without the queue's login", async () => {
    for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
      vi.stubEnv(name, '');
    }
    try {
      // No seam for the queue: the reader of the staff process.
      await refreshHealthPage([busy, quiet], { now: NOW });
    } finally {
      vi.unstubAllEnvs();
    }
    expect((await readTenantHealth(busy))?.openJobFailures).toBe(2);
    expect((await readTenantHealth(quiet))?.openJobFailures).toBe(0);
  });

  it('a second refresh updates the row', async () => {
    await addFailure(busy);
    await plantUsage(busy, [
      [0, 'api_errors', 0],
      [1, 'api_errors', 0],
      [0, 'seats', 3],
    ]);
    const later = new Date(NOW.getTime() + HEALTH_EVERY_SECONDS * 1000);
    expect(await refreshHealthPage([busy, quiet], { now: later, deps: deps() })).toEqual({
      refreshed: 2,
      unreadable: 0,
    });
    expect(await readTenantHealth(busy)).toMatchObject({
      refreshedAt: later.toISOString(),
      state: 'watch',
      reasons: [{ code: 'jobs_failing', value: 3 }],
      apiErrors7d: 0,
      seats: 3,
      openJobFailures: 3,
    });
    expect(await readTenantHealth(quiet)).toMatchObject({ state: 'ok', reasons: [] });
  });

  it('leaves no tenant set on a pooled connection of the admin role', async () => {
    await refreshHealthPage([busy, quiet, broken], { now: NOW, deps: deps() });
    const probe = `select current_setting('app.tenant_id', true) as tenant`;
    const idle = (
      await Promise.all(
        Array.from({ length: 16 }, () =>
          poolProbe<{ tenant: string | null }>(databaseId, probe, 'admin'),
        ),
      )
    ).flat();
    expect(idle.length).toBe(16);
    expect(idle.filter((r) => r.tenant)).toEqual([]);
  });
});

describe('healthPart', () => {
  it('refreshes a pass, then waits 15 minutes of the injected clock', async () => {
    const page = [busy, quiet, broken, closed];
    const tick = (now: Date) =>
      runFleetTick({
        budgetMs: 60_000,
        now,
        cursorPrefix: PREFIX,
        tenantIds: page,
        parts: [healthPart(deps())],
      });
    const start = new Date('2026-12-18T00:00:00.000Z');
    const first = await tick(start);
    expect(first.errors).toEqual([]);
    expect(first.parts.health).toEqual({
      ran: true,
      units: 1,
      detail: { refreshed: 3, unreadable: 1 },
    });
    expect((await readTenantHealth(busy))?.refreshedAt).toBe(start.toISOString());

    const early = new Date(start.getTime() + (HEALTH_EVERY_SECONDS - 60) * 1000);
    expect((await tick(early)).parts.health).toEqual({ ran: false, units: 0 });
    expect((await readTenantHealth(busy))?.refreshedAt).toBe(start.toISOString());

    const due = new Date(start.getTime() + HEALTH_EVERY_SECONDS * 1000);
    expect((await tick(due)).parts.health).toMatchObject({ ran: true, units: 1 });
    expect((await readTenantHealth(busy))?.refreshedAt).toBe(due.toISOString());
  });

  it('starts no page with less than the margin left', async () => {
    const summary = await runFleetTick({
      budgetMs: 60_000,
      now: new Date('2026-12-19T00:00:00.000Z'),
      clock: (() => {
        let calls = 0;
        // The tick's own check sees the whole budget; the part's first check sees 1 second left.
        return () => (calls++ < 2 ? 0 : 59_000);
      })(),
      cursorPrefix: `${PREFIX}.margin`,
      tenantIds: [busy],
      parts: [healthPart(deps())],
    });
    expect(summary.parts.health).toEqual({
      ran: false,
      units: 0,
      detail: { refreshed: 0, unreadable: 0, stopped: 'budget' },
    });
    expect(summary.stoppedEarly).toBe(true);
  });
});

// The workflow limits and usage counts (docs/design/part-08.md 2.40, step T08ES02):
// `workflowLimitsOf` gives each of the four keys of the plan's limits map when it is a positive
// integer, else its default; `workflowsActiveOf` of the publish check agrees with it. `addUsage`
// adds to today's UTC row with one upsert; `monthUsage` sums the rows of this UTC month only and
// `dayUsage` reads today's row.
import { commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedTenant } from '../../src/testing.ts';
import {
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_LIMIT_KEYS,
  workflowLimitsOf,
} from '../../src/workflows/limits.ts';
import {
  WORKFLOWS_ACTIVE_DEFAULT,
  WORKFLOWS_ACTIVE_KEY,
  workflowsActiveOf,
} from '../../src/workflows/publish-check.ts';
import { addUsage, dayUsage, monthUsage, type UsageCounts } from '../../src/workflows/usage.ts';
import { unique } from '../request-path/support.ts';

describe('workflowLimitsOf', () => {
  it('gives the defaults of design 2.40 for an empty map', () => {
    expect(workflowLimitsOf({})).toEqual({
      runsPerMonth: 2000,
      callsPerMonth: 5000,
      emailsPerDay: 200,
      active: 50,
    });
    expect(DEFAULT_WORKFLOW_LIMITS).toEqual(workflowLimitsOf({}));
    expect(WORKFLOW_LIMIT_KEYS).toEqual({
      runsPerMonth: 'workflows.runsPerMonth',
      callsPerMonth: 'workflows.callsPerMonth',
      emailsPerDay: 'workflows.emailsPerDay',
      active: 'workflows.active',
    });
  });

  it('takes a raised value of the map, key by key', () => {
    expect(
      workflowLimitsOf({
        'workflows.runsPerMonth': 10_000,
        'workflows.callsPerMonth': 7,
        'workflows.emailsPerDay': 1000,
        'workflows.active': 120,
        seats: 3,
      }),
    ).toEqual({ runsPerMonth: 10_000, callsPerMonth: 7, emailsPerDay: 1000, active: 120 });
    expect(workflowLimitsOf({ 'workflows.emailsPerDay': 500 })).toEqual({
      ...DEFAULT_WORKFLOW_LIMITS,
      emailsPerDay: 500,
    });
  });

  it('falls back to the default for a value that is not a whole number of 0 or more', () => {
    for (const bad of [-5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '30', null]) {
      const limits = Object.fromEntries(
        Object.values(WORKFLOW_LIMIT_KEYS).map((key) => [key, bad]),
      ) as unknown as Record<string, number>;
      expect(workflowLimitsOf(limits), String(bad)).toEqual(DEFAULT_WORKFLOW_LIMITS);
    }
    expect(workflowLimitsOf({ 'workflows.active': 0 }).active).toBe(0);
    // An inherited member is not a key of the map.
    const inherited = Object.create({ 'workflows.runsPerMonth': 9 }) as Record<string, number>;
    expect(workflowLimitsOf(inherited).runsPerMonth).toBe(2000);
  });

  it('workflowsActiveOf of the publish check keeps its key, default and behaviour', () => {
    expect(WORKFLOWS_ACTIVE_KEY).toBe(WORKFLOW_LIMIT_KEYS.active);
    expect(WORKFLOWS_ACTIVE_DEFAULT).toBe(50);
    for (const limits of [
      {},
      { 'workflows.active': 3 },
      { 'workflows.active': 0 },
      { 'workflows.active': 2.5 },
    ]) {
      expect(workflowsActiveOf(limits)).toBe(workflowLimitsOf(limits).active);
    }
  });
});

describe('workflow usage', () => {
  let db: TenantDb;
  let tenantId: string;
  const actor = { userId: null, staffId: null, requestId: 'workflow-usage-test' };

  /** Runs `fn` in one change of the tenant, as a job's `ctx.commit` would. */
  const inChange = (fn: (tx: TenantWriteTx) => Promise<void>) =>
    commitChange(db, {
      actor,
      action: 'test.workflow_usage',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: fn,
      audit: () => ({}),
      events: () => [{ topic: 'test.workflow_usage', payload: {} }],
    });

  /** Adds a row for a day computed in SQL from today (UTC), as the owner of the table. */
  const putDay = (dayExpr: string, runs: number) =>
    withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(
        `insert into tenant.workflow_usage (tenant_id, day, runs, calls)
         values ($1::uuid, ${dayExpr}, $2, $2)
         on conflict (tenant_id, day) do update
           set runs = tenant.workflow_usage.runs + excluded.runs,
               calls = tenant.workflow_usage.calls + excluded.calls`,
        [tenantId, runs],
      );
      await c.query('commit');
    });

  beforeAll(async () => {
    const tenant = await seedTenant({
      subdomain: unique('wfuse'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    tenantId = tenant.tenantId;
    db = getTenantDb(tenantId);
  });

  it('adds to today’s UTC row with one upsert, and reads it back', async () => {
    const zero: UsageCounts = {
      runs: 0,
      steps: 0,
      calls: 0,
      emails: 0,
      skippedLimit: 0,
      skippedChain: 0,
    };
    expect(await db.read((tx) => dayUsage(tx))).toEqual(zero);
    await inChange((tx) => addUsage(tx, { runs: 1, steps: 2 }));
    await inChange((tx) => addUsage(tx, { runs: 1, emails: 3, skippedLimit: 1, skippedChain: 4 }));
    await inChange((tx) => addUsage(tx, {}));
    expect(await db.read((tx) => dayUsage(tx))).toEqual({
      runs: 2,
      steps: 2,
      calls: 0,
      emails: 3,
      skippedLimit: 1,
      skippedChain: 4,
    });
    const rows = await db.read((tx) =>
      tx.query<{ day: string; utc: string }>(
        `select day::text as day, ((now() at time zone 'utc')::date)::text as utc
           from tenant.workflow_usage where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.day).toBe(rows[0]?.utc);
    await expect(inChange((tx) => addUsage(tx, { runs: -1 }))).rejects.toThrow(TypeError);
    await expect(inChange((tx) => addUsage(tx, { calls: 0.5 }))).rejects.toThrow(TypeError);
  });

  it('the month sums the days of this UTC month only', async () => {
    const before = await db.read((tx) => monthUsage(tx));
    const today = await db.read((tx) => dayUsage(tx));
    expect(before).toEqual(today);
    const monthStart = `date_trunc('month', (now() at time zone 'utc'))::date`;
    await putDay(monthStart, 10);
    await putDay(`(${monthStart} - interval '1 day')::date`, 100);
    await putDay(`(${monthStart} - interval '1 month')::date`, 1000);
    await putDay(`(${monthStart} + interval '1 month')::date`, 10_000);
    const month = await db.read((tx) => monthUsage(tx));
    expect(month).toEqual({ ...before, runs: before.runs + 10, calls: before.calls + 10 });
    // Today's row is not the month: it holds the first day only when today is the first.
    const day = await db.read((tx) => dayUsage(tx));
    const first = await db.read((tx) =>
      tx.query<{ is_first: boolean }>(
        `select (now() at time zone 'utc')::date = date_trunc('month', (now() at time zone 'utc'))::date as is_first`,
      ),
    );
    expect(day.runs).toBe(first[0]?.is_first ? today.runs + 10 : today.runs);
  });
});

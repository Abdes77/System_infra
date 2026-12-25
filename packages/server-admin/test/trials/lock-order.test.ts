// The one lock order of staff transactions on a tenant (src/tenant-lock.ts; TADM-F33): the
// deletion of a tenant, `trials.extend` and a change of its overrides at the same time. A third
// connection holds one row, so that each is stopped in the middle of its transaction while the
// other begins; then the row is let go. None may end in a deadlock (40P01), whoever comes first.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { DAY, newTenant, setTrialEnd, sql } from './support.ts';

const staff = staffApp();
let owner: StaffTestSession;
beforeAll(async () => {
  owner = await signInStaff('owner');
});

/** The one process that waits for a lock `pid` holds, once there is one. */
const waiterFor = (pid: number): Promise<number> =>
  vi.waitFor(
    async () => {
      const rows = await sql<{ pid: number }>(
        'select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
        [pid],
      );
      expect(rows).toHaveLength(1);
      return rows[0]?.pid as number;
    },
    { timeout: 4_000, interval: 20 },
  );

/**
 * Holds the rows of `table` of the tenant; starts `first`, which stops at them; starts `second`,
 * which stops at something `first` holds; lets the rows go; answers how both ended.
 */
async function interleaved<A, B>(
  table: string,
  tenantId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[PromiseSettledResult<A>, PromiseSettledResult<B>]> {
  return withConn('migrator', 'platform', async (c) => {
    const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    await c.query('begin');
    try {
      const held = await c.query(
        `select 1 from platform.${table} where tenant_id = $1::uuid for update`,
        [tenantId],
      );
      expect(held.length, `the tenant has a row in ${table}`).toBeGreaterThan(0);
      const a = first();
      a.catch(() => {});
      const waiting = await waiterFor(own?.pid as number);
      const b = second();
      b.catch(() => {});
      await waiterFor(waiting);
      await c.query('commit');
      return await Promise.allSettled([a, b]);
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** A tenant in its trial that staff never changed: it has no row in `tenant_overrides`. */
async function trialTenant(): Promise<string> {
  const tenantId = await newTenant('lo');
  await setTrialEnd(tenantId, 5);
  await sql('delete from platform.tenant_overrides where tenant_id = $1::uuid', [tenantId]);
  return tenantId;
}

const extend = (tenantId: string) =>
  staff.call(
    'trials.extend',
    {
      tenantId,
      until: new Date(Date.now() + 30 * DAY).toISOString(),
      reason: 'Waiting for their purchase order',
    },
    owner.cookie,
  );
const setGrace = (tenantId: string) =>
  staff.call('overrides.setGrace', { tenantId, graceDays: 21 }, owner.cookie);
const remove = (tenantId: string) =>
  deleteTenant(tenantId, undefined, { cancelSubscriptions: false });
const left = async (tenantId: string) =>
  (await sql('select 1 from platform.tenants where id = $1::uuid', [tenantId])).length;

describe('two staff transactions on one tenant', () => {
  it('a deletion locks the tenant before its overrides and billing: an extension finds none', async () => {
    const tenantId = await trialTenant();
    expect((await setGrace(tenantId)).status).toBe(200);
    const [deleted, extended] = await interleaved(
      'tenant_overrides',
      tenantId,
      () => remove(tenantId),
      () => extend(tenantId),
    );
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    expect(extended).toMatchObject({ status: 'fulfilled', value: { status: 404 } });
  });

  it('a deletion that waits for the tenant holds no other row of it', async () => {
    const tenantId = await trialTenant();
    expect((await setGrace(tenantId)).status).toBe(200);
    await sql(
      `insert into platform.ads_alarms (platform, tenant_id, day, code)
       values ('google', $1::uuid, current_date, 'wrong_account')`,
      [tenantId],
    );
    await sql(
      `insert into platform.ads_pace_tenants (platform, window_start, tenant_id, used)
       values ('google', now() + interval '1 day', $1::uuid, 1)`,
      [tenantId],
    );
    await sql(
      `insert into platform.post_switches (scope, tenant_id, off, reason, set_by)
       values ('tenant:' || $1::text, $1::uuid, true, 'off for a test', $2::uuid)`,
      [tenantId, newId()],
    );
    await sql(
      `insert into platform.post_expiries (tenant_id, what, due_at, rev)
       values ($1::uuid, 'comments', now() + interval '1 day', 1)`,
      [tenantId],
    );
    await sql(
      `insert into platform.post_costs
         (id, purpose, month, tenant_id, reserved_micro_usd, cost_micro_usd, at, ended_at)
       values ($1::uuid, 'x', '2020-01-01', $2::uuid, 15000, 15000, now(), now())`,
      [newId(), tenantId],
    );
    // Every table that names a tenant, so that one a later deletion adds is looked at too.
    const tables = await sql<{ name: string }>(
      `select c.relname as name from pg_class c
         join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
        where c.relnamespace = 'platform'::regnamespace and c.relkind in ('r', 'p')
          and not c.relispartition and a.atttypid = 'uuid'::regtype`,
    );
    const rowsIn = async (skip: string): Promise<Record<string, number>> => {
      const found: Record<string, number> = {};
      for (const { name } of tables) {
        const text = `select 1 from platform.${name} where tenant_id = $1::uuid ${skip}`;
        const { length } = await sql(text, [tenantId]);
        if (length > 0) found[name] = length;
      }
      return found;
    };
    const before = await rowsIn('');
    expect(Object.keys(before)).toEqual(
      expect.arrayContaining([
        'ads_alarms',
        'ads_pace_tenants',
        'post_costs',
        'post_expiries',
        'post_switches',
        'tenant_billing',
        'tenant_overrides',
      ]),
    );
    const deleted = await withConn('migrator', 'platform', async (c) => {
      const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query('begin');
      try {
        await c.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]);
        const deletion = remove(tenantId);
        deletion.catch(() => {});
        await waiterFor(own?.pid as number);
        expect(await rowsIn('for update skip locked')).toEqual(before);
        await c.query('commit');
        return deletion.then(() => true);
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
    expect(deleted).toBe(true);
    expect(await left(tenantId)).toBe(0);
    const after = await rowsIn('');
    expect([after.post_switches, after.post_expiries, after.post_costs]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('a deletion holds off a row that would come to name the tenant', async () => {
    const tenantId = await trialTenant();
    const [deleted, named] = await interleaved(
      'tenant_domains',
      tenantId,
      () => remove(tenantId),
      () => sql('insert into platform.tenant_overrides (tenant_id) values ($1::uuid)', [tenantId]),
    );
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    // The foreign key of the new row finds the tenant gone.
    expect(named).toMatchObject({ status: 'rejected', reason: { code: '23503' } });
    expect(await left(tenantId)).toBe(0);
  });

  it.each<[string, Record<string, unknown>]>([
    ['staff.settingPresets.assign', { preset: 'lock-order' }],
    ['lifecycle.setRetention', { closedKeepDays: 60, reason: 'Asked for by the customer' }],
    ['emailOps.pause', { reason: 'Complaints' }],
    ['emailOps.resume', { reason: 'Looked at' }],
  ])('a deletion under way and %s: it finds no tenant', async (path, input) => {
    const tenantId = await trialTenant();
    const [deleted, changed] = await interleaved(
      'tenant_domains',
      tenantId,
      () => remove(tenantId),
      () => staff.call(path, { tenantId, ...input }, owner.cookie),
    );
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    expect(changed).toMatchObject({ status: 'fulfilled', value: { status: 404 } });
    expect(await left(tenantId)).toBe(0);
  });

  it('a deletion under way and trials.extend: the tenant goes, the extension finds none', async () => {
    const tenantId = await trialTenant();
    const [deleted, extended] = await interleaved(
      'tenant_domains',
      tenantId,
      () => remove(tenantId),
      () => extend(tenantId),
    );
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    expect(extended).toMatchObject({ status: 'fulfilled', value: { status: 404 } });
    expect(await left(tenantId)).toBe(0);
  });

  it('trials.extend under way and a deletion: both do their work, one after the other', async () => {
    const tenantId = await trialTenant();
    const [extended, deleted] = await interleaved(
      'tenant_billing',
      tenantId,
      () => extend(tenantId),
      () => remove(tenantId),
    );
    expect(extended).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    expect(await left(tenantId)).toBe(0);
  });

  it('a deletion under way and a first override: the override finds no tenant', async () => {
    const tenantId = await trialTenant();
    const [deleted, changed] = await interleaved(
      'tenant_domains',
      tenantId,
      () => remove(tenantId),
      () => setGrace(tenantId),
    );
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    expect(changed).toMatchObject({ status: 'fulfilled', value: { status: 404 } });
    expect(await left(tenantId)).toBe(0);
  });

  it('trials.extend under way and a first override: both are stored', async () => {
    const tenantId = await trialTenant();
    const [extended, changed] = await interleaved(
      'tenant_billing',
      tenantId,
      () => extend(tenantId),
      () => setGrace(tenantId),
    );
    expect(extended).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
    expect(changed).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
    const rows = await sql(
      'select grace_days, override_reason from platform.tenant_overrides where tenant_id = $1::uuid',
      [tenantId],
    );
    expect(rows).toEqual([{ grace_days: 21, override_reason: 'Waiting for their purchase order' }]);
  });
});

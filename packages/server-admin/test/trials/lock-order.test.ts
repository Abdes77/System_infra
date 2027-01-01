// The one lock order of staff transactions on a tenant (src/tenant-lock.ts; TADM-F33): the
// deletion of a tenant, `trials.extend` and a change of its overrides at the same time. A third
// connection holds one row, so that each is stopped in the middle of its transaction while the
// other begins; then the row is let go. None may end in a deadlock (40P01), whoever comes first.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeTestRows } from '../plans/support.ts';
import { DAY, newTenant, setTrialEnd, sql, testKey } from './support.ts';

const staff = staffApp();
let owner: StaffTestSession;
beforeAll(async () => {
  owner = await signInStaff('owner');
});

/**
 * The one process that waits for a lock `pid` holds, once there is one. Not one that waits for its
 * virtual transaction: an index built concurrently by another file does so for every open one. Read
 * from `pg_locks`, which every role sees whole (`wait_event` of another role's session is null).
 */
const waiterFor = (pid: number): Promise<number> =>
  vi.waitFor(
    async () => {
      const rows = await sql<{ pid: number }>(
        `select pid from pg_locks
          where not granted and locktype <> 'virtualxid' and $1::int = any(pg_blocking_pids(pid))`,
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
  /** Runs once `first`, the process `waiting`, waits for the process `holder`. */
  meanwhile?: (holder: number, waiting: number) => Promise<void>,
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
      await meanwhile?.(own?.pid as number, waiting);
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
  it('an index another file builds concurrently, which waits for every transaction, is not counted', async () => {
    const tenantId = await trialTenant();
    const schema = `lock_order_${tenantId.replaceAll('-', '')}`;
    await sql(`create schema ${schema}`);
    let index: Promise<unknown> | undefined;
    try {
      await sql(`create table ${schema}.t (a int)`);
      const [extended, deleted] = await interleaved(
        'tenant_billing',
        tenantId,
        () => extend(tenantId),
        () => remove(tenantId),
        async (holder, waiting) => {
          index = sql(`create index concurrently t_a on ${schema}.t (a)`);
          index.catch(() => {});
          // It waits for one transaction after the other: for the holder's or the first waiter's now.
          await vi.waitFor(
            async () =>
              expect(
                await sql(
                  `select 1 from pg_locks l join pg_stat_activity a using (pid)
                    where a.query like $2 and l.locktype = 'virtualxid' and not l.granted
                      and pg_blocking_pids(pid) && $1::int[]`,
                  [[holder, waiting], `create index concurrently t_a on ${schema}.%`],
                ),
              ).toHaveLength(1),
            { timeout: 4_000, interval: 20 },
          );
          // Behind the holder it is not counted here, behind the first waiter not by `interleaved`.
          expect(await waiterFor(holder)).toBe(waiting);
        },
      );
      expect(extended).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
      expect(deleted).toMatchObject({ status: 'fulfilled' });
      await index;
    } finally {
      await index?.catch(() => {});
      await sql(`drop schema ${schema} cascade`);
    }
  });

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

/**
 * The lock of the AI meter (migration 0670; T06D): a change of what a tenant billed beyond its
 * allowance may use is noted under one lock for all tenants, taken after every row. So the tenant
 * comes first and the meter last, also for the functions of the payment provider's events, which
 * take no lock on the tenant before their own row.
 */
describe('staff, payment events and the AI meter on one tenant', () => {
  const planKey = testKey('lom');
  beforeAll(async () => {
    await sql(
      `insert into platform.plans (key, name, limits)
       values ($1, 'Billed beyond', '{"ai.overage": 1, "ai.tokens_month": 100}')`,
      [planKey],
    );
  });
  afterAll(async () => {
    await removeTestRows([planKey], []);
  });

  const meteredTenant = async (): Promise<string> => {
    const tenantId = await trialTenant();
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, planKey]);
    return tenantId;
  };
  const rowOf = async (tenantId: string) =>
    (
      await sql<{ allowance: number | null }>(
        `select allowance::int as allowance from platform.meter_reports where tenant_id = $1::uuid`,
        [tenantId],
      )
    )[0];

  /** Names the statement in `pg_stat_activity`, where `waiting` finds it. */
  const tag = (what: 'event' | 'plan', tenantId: string) => `/* ${what} ${tenantId} */`;
  /** The process of the tagged statement, once it waits for a lock. */
  const waiting = (what: 'event' | 'plan', tenantId: string): Promise<number> =>
    vi.waitFor(
      async () => {
        const rows = await sql<{ pid: number }>(
          `select a.pid from pg_stat_activity a
            where strpos(a.query, $1) = 1 and cardinality(pg_blocking_pids(a.pid)) > 0`,
          [tag(what, tenantId)],
        );
        expect(rows, `the ${what} waits`).toHaveLength(1);
        return rows[0]?.pid as number;
      },
      { timeout: 4_000, interval: 20 },
    );

  /**
   * The process that waits for the holder of the tenant's row, first in line: it alone holds the
   * lock of the row's place, and those behind it wait for that lock in the order they came.
   */
  const firstInLine = (tenantId: string): Promise<number> =>
    vi.waitFor(
      async () => {
        const rows = await sql<{ pid: number }>(
          `select l.pid from pg_locks l, platform.tenants t
            where t.id = $1::uuid and l.granted and l.locktype = 'tuple'
              and l.relation = 'platform.tenants'::regclass
              and l.database = (select oid from pg_database where datname = current_database())
              and format('(%s,%s)', l.page, l.tuple) = t.ctid::text
              and cardinality(pg_blocking_pids(l.pid)) > 0`,
          [tenantId],
        );
        expect(rows, 'one waits for the holder of the tenant').toHaveLength(1);
        return rows[0]?.pid as number;
      },
      { timeout: 4_000, interval: 20 },
    );

  /** A saved subscription locks the tenant first (5993), so it stands behind the staff changes. */
  const saveSubscription = (status: 'active' | 'canceled') => (tenantId: string) =>
    sql(`${tag('event', tenantId)} select platform_api.auth_subscription_save($1::jsonb)`, [
      JSON.stringify({
        id: newId(),
        plan: planKey,
        reference_id: tenantId,
        stripe_customer_id: `cus_${newId()}`,
        stripe_subscription_id: `sub_${newId()}`,
        status,
        period_start: new Date().toISOString(),
      }),
    ]);
  /** This one does not lock the tenant: it waits for the meter itself, and either order is right. */
  const setPastDue = (tenantId: string) =>
    sql(`${tag('event', tenantId)} select platform_api.billing_set_past_due($1::uuid, now())`, [
      tenantId,
    ]);
  const setPlan = (tenantId: string) =>
    sql(`${tag('plan', tenantId)} select platform_api.tenant_set_plan($1::uuid, $2)`, [
      tenantId,
      planKey,
    ]);

  it.each([
    {
      name: 'an extension, a saved subscription',
      event: saveSubscription('active'),
      staffToo: extend,
    },
    {
      name: 'an extension, the end of a subscription',
      event: saveSubscription('canceled'),
      staffToo: extend,
    },
    {
      name: 'a grace period, a payment overdue',
      event: setPastDue,
      staffToo: setGrace,
    },
  ])(
    'a staff change that waits for a pass of the meter holds the tenant; $name and a plan change go on after it',
    async ({ event, staffToo }) => {
      const tenantId = await meteredTenant();
      const [limit, second, plan, paid] = await withConn('migrator', 'platform', async (c) => {
        const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        const pid = own?.pid as number;
        await c.query('begin');
        try {
          await c.query('select platform_api.meter_open()');
          // The one staff change of this tenant: found by its lock on the tenant.
          const limiting = staff.call(
            'overrides.setLimit',
            { tenantId, key: 'ai.tokens_month', value: 500 },
            owner.cookie,
          );
          limiting.catch(() => {});
          await vi.waitFor(
            async () =>
              expect(
                await sql(
                  'select 1 from platform.tenants where id = $1::uuid for no key update skip locked',
                  [tenantId],
                ),
                'the tenant is held before the meter is waited for',
              ).toEqual([]),
            { timeout: 4_000, interval: 20 },
          );
          // One after the other, each once the one before it waits. The plan change is the last: it
          // writes a new version of the tenant's row, and who waits for the old one then races for
          // the new one. An extension that lost to the subscription is refused, and rightly so.
          const staffing = staffToo(tenantId);
          staffing.catch(() => {});
          const staffer = await firstInLine(tenantId);
          await vi.waitFor(
            async () =>
              expect(
                await sql(
                  `select 1 from unnest(pg_blocking_pids($1::int)) as b(pid)
                    where $2::int = any(pg_blocking_pids(b.pid))`,
                  [staffer, pid],
                ),
                'the first staff change waits for the pass',
              ).toHaveLength(1),
            { timeout: 4_000, interval: 20 },
          );
          const paying = event(tenantId);
          paying.catch(() => {});
          await waiting('event', tenantId);
          const planning = setPlan(tenantId);
          planning.catch(() => {});
          await waiting('plan', tenantId);
          await vi.waitFor(
            async () => {
              // All four wait, for the pass or behind one that does (other files may wait too).
              const [row] = await sql<{ n: number }>(
                `with recursive behind(pid) as (
                 select $1::int
                 union
                 select a.pid from pg_stat_activity a join behind b
                   on b.pid = any(pg_blocking_pids(a.pid)))
               select count(*)::int - 1 as n from behind`,
                [pid],
              );
              expect(row?.n).toBeGreaterThanOrEqual(4);
            },
            { timeout: 4_000, interval: 20 },
          );
          await c.query('commit');
          return await Promise.allSettled([limiting, staffing, planning, paying]);
        } catch (error) {
          await c.query('rollback');
          throw error;
        }
      });
      expect(limit).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
      expect(second).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
      expect(plan).toMatchObject({ status: 'fulfilled' });
      expect(paid).toMatchObject({ status: 'fulfilled' });
      const [stored] = await sql(
        `select limits->>'ai.tokens_month' as tokens
         from platform.tenant_overrides where tenant_id = $1::uuid`,
        [tenantId],
      );
      expect(stored).toEqual({ tokens: '500' });
    },
  );

  it('a closed tenant is deleted while a pass of the meter runs: it waits for nothing and leaves no meter row', async () => {
    const tenantId = await meteredTenant();
    await sql(
      `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, owed)
       values ($1::uuid, 'ai_tokens', '2026-10-01', 100, $2, 5)`,
      [tenantId, planKey],
    );
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [tenantId],
    );
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query('select platform_api.meter_open()');
        await remove(tenantId);
      } finally {
        await c.query('rollback');
      }
    });
    expect(await left(tenantId)).toBe(0);
    expect(await rowOf(tenantId)).toBeUndefined();
  });
});

/**
 * One workspace with two subscriptions, billed beyond its AI allowance: the save of the one that runs, the
 * save of the one that ends, and its deletion, all under way (TUI26S02f). Every save takes the row of the
 * tenant first (migration 5993), as the deletion does. Before, that of a running one held its own row while it
 * waited for the meter, and the deletion held the meter from the first subscription while it waited for that
 * row. Both ways a save goes: the function by itself, and through `billing_subscription_save`.
 */
describe('two subscriptions of one tenant saved while it is deleted', () => {
  const planKey = testKey('lot');
  beforeAll(async () => {
    await sql(
      `insert into platform.plans (key, name, limits)
       values ($1, 'Billed beyond', '{"ai.overage": 1, "ai.tokens_month": 100}')`,
      [planKey],
    );
  });
  afterAll(async () => {
    await removeTestRows([planKey], []);
  });

  type Way = 'by itself' | 'as the servers call it';
  const rowOf = (tenantId: string, id: string, status: string, day: number) => ({
    id: newId(),
    plan: planKey,
    reference_id: tenantId,
    stripe_customer_id: `cus_${tenantId}`,
    stripe_subscription_id: id,
    status,
    period_start: new Date(Date.now() - day * DAY).toISOString(),
    period_end: new Date(Date.now() + 20 * DAY).toISOString(),
    ended_at: status === 'canceled' ? new Date().toISOString() : null,
  });
  /** `token` was read before, as the servers read it before they ask Stripe. */
  const save = (row: { stripe_subscription_id: string }, token: string, way: Way) =>
    way === 'by itself'
      ? sql('select platform_api.auth_subscription_save($1::jsonb)', [JSON.stringify(row)])
      : sql(
          `select platform_api.billing_subscription_save($1::jsonb, $2, $3, null, true) as saved`,
          [JSON.stringify(row), planKey, token],
        );
  const tokenOf = async (id: string): Promise<string> =>
    (
      await sql<{ token: string }>(
        `select token from platform_api.billing_event_state('', $1, now())`,
        [id],
      )
    )[0]?.token as string;

  /** How many wait for the process `pid`, or for one that does (other files may wait too). */
  const behind = async (pid: number): Promise<number> => {
    const [row] = await sql<{ n: number }>(
      `with recursive behind(pid) as (
         select $1::int
         union
         select a.pid from pg_stat_activity a join behind b on b.pid = any(pg_blocking_pids(a.pid)))
       select count(*)::int - 1 as n from behind`,
      [pid],
    );
    return row?.n ?? 0;
  };

  const STEPS = ['running', 'ending', 'deletion'] as const;
  const orders = STEPS.flatMap((a) =>
    STEPS.filter((b) => b !== a).map((b) => [
      a,
      b,
      STEPS.find((c) => c !== a && c !== b) as (typeof STEPS)[number],
    ]),
  );
  const cases = (['by itself', 'as the servers call it'] as const).flatMap((way) =>
    // The deletion takes the rows as they lie in the table: the one that runs is the later one, then the earlier.
    [0, 1].flatMap((runs) => orders.map((order) => ({ way, runs, order }))),
  );

  it.each(cases)(
    '$way, $order.0, $order.1, $order.2, the one that runs is number $runs: none waits in a ring',
    async ({ way, runs, order }) => {
      const tenantId = await trialTenant();
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        tenantId,
        planKey,
      ]);
      const ids = [`sub_${newId()}`, `sub_${newId()}`];
      for (const id of ids) await save(rowOf(tenantId, id, 'active', 9), '', 'by itself');
      const [running, ending] = [ids[runs] as string, ids[1 - runs] as string];
      const tokens = { running: await tokenOf(running), ending: await tokenOf(ending) };
      const work: Record<(typeof STEPS)[number], () => Promise<unknown>> = {
        running: () => save(rowOf(tenantId, running, 'past_due', 1), tokens.running, way),
        ending: () => save(rowOf(tenantId, ending, 'canceled', 1), tokens.ending, way),
        deletion: () => remove(tenantId),
      };
      const ended = await withConn('migrator', 'platform', async (c) => {
        const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        await c.query('begin');
        try {
          await c.query('select platform_api.meter_open()');
          const under: Promise<unknown>[] = [];
          for (const [n, step] of order.entries()) {
            const one = work[step]();
            one.catch(() => {});
            under.push(one);
            await vi.waitFor(
              async () => expect(await behind(own?.pid as number)).toBeGreaterThan(n),
              { timeout: 8_000, interval: 20 },
            );
          }
          await c.query('commit');
          return await Promise.allSettled(under);
        } catch (error) {
          await c.query('rollback');
          throw error;
        }
      });
      const codes = ended.map((one) =>
        one.status === 'rejected' ? (one.reason as { code?: string }).code : null,
      );
      expect(codes, 'no deadlock').not.toContain('40P01');
      // The deletion does its work; a save that comes after it finds no workspace (its foreign key).
      expect(codes[order.indexOf('deletion')]).toBeNull();
      expect(codes.filter((code) => code !== null && code !== '23503')).toEqual([]);
      expect(await left(tenantId)).toBe(0);
    },
    30_000,
  );
});

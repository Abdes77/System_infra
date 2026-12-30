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

  it('posts.switch and a deletion, whoever comes first: the switch finds no tenant or goes with it', async () => {
    const turn = (tenantId: string) =>
      staff.call(
        'posts.switch',
        {
          scope: `tenant:${tenantId}`,
          off: true,
          reason: 'Asked for by the customer',
          staffId: owner.staffId,
        },
        owner.cookie,
      );
    const switches = (tenantId: string) =>
      sql('select off from platform.post_switches where tenant_id = $1::uuid', [tenantId]);

    const late = await trialTenant();
    const [deleted, turned] = await interleaved(
      'tenant_domains',
      late,
      () => remove(late),
      () => turn(late),
    );
    expect(deleted).toMatchObject({ status: 'fulfilled' });
    expect(turned).toMatchObject({ status: 'fulfilled', value: { status: 404 } });
    expect([await left(late), await switches(late)]).toEqual([0, []]);

    // Its row is there already, so that the second change is held at it, with the tenant in hand.
    const early = await trialTenant();
    expect((await turn(early)).status).toBe(200);
    const [again, gone] = await interleaved(
      'post_switches',
      early,
      () => turn(early),
      () => remove(early),
    );
    expect(again).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
    expect(gone).toMatchObject({ status: 'fulfilled' });
    expect([await left(early), await switches(early)]).toEqual([0, []]);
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

  /** A payment event: it takes no lock on the tenant before its own row. */
  const saveSubscription = (tenantId: string) =>
    sql(`${tag('event', tenantId)} select platform_api.auth_subscription_save($1::jsonb)`, [
      JSON.stringify({
        id: newId(),
        plan: planKey,
        reference_id: tenantId,
        stripe_customer_id: `cus_${newId()}`,
        stripe_subscription_id: `sub_${newId()}`,
        status: 'canceled',
        period_start: new Date().toISOString(),
      }),
    ]);
  const setPastDue = (tenantId: string) =>
    sql(`${tag('event', tenantId)} select platform_api.billing_set_past_due($1::uuid, now())`, [
      tenantId,
    ]);
  const setPlan = (tenantId: string) =>
    sql(`${tag('plan', tenantId)} select platform_api.tenant_set_plan($1::uuid, $2)`, [
      tenantId,
      planKey,
    ]);

  /**
   * Holds the row a saved subscription names, so that the event stops with the meter in its hands,
   * its row not stored yet. An extension is refused once a subscription is stored: this lets it read
   * the trial first, whichever of the two is the faster.
   */
  const holdOrganization = async <T>(
    tenantId: string,
    fn: (letGo: () => Promise<void>) => Promise<T>,
  ): Promise<T> =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      let held = true;
      const letGo = async () => {
        if (held) await c.query('rollback');
        held = false;
      };
      try {
        const rows = await c.query(
          'select 1 from auth.organization where id = $1::uuid for update',
          [tenantId],
        );
        expect(rows).toHaveLength(1);
        return await fn(letGo);
      } finally {
        await letGo();
      }
    });

  it.each([
    {
      name: 'an extension, a saved subscription',
      event: saveSubscription,
      staffToo: extend,
      readsTrial: true,
    },
    {
      name: 'a grace period, a payment overdue',
      event: setPastDue,
      staffToo: setGrace,
      readsTrial: false,
    },
  ])(
    'a staff change that waits for a pass of the meter holds the tenant; $name and a plan change go on after it',
    async ({ event, staffToo, readsTrial }) => {
      const tenantId = await meteredTenant();
      const passRuns = (letGo: () => Promise<void>) =>
        withConn('migrator', 'platform', async (c) => {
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
            // One after the other, each once the one before it waits: the plan change stands behind
            // the staff change, which waits for the pass, and the second staff change behind it.
            const planning = setPlan(tenantId);
            planning.catch(() => {});
            const planner = await waiting('plan', tenantId);
            await vi.waitFor(
              async () =>
                expect(
                  await sql(
                    `select 1 from unnest(pg_blocking_pids($1::int)) as b(pid)
                    where $2::int = any(pg_blocking_pids(b.pid))`,
                    [planner, pid],
                  ),
                  'the staff change waits for the pass',
                ).toHaveLength(1),
              { timeout: 4_000, interval: 20 },
            );
            const staffing = staffToo(tenantId);
            staffing.catch(() => {});
            const staffer = await waiterFor(planner);
            // Behind the first staff change in the queue for the meter.
            const paying = event(tenantId);
            paying.catch(() => {});
            await waiting('event', tenantId);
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
            if (readsTrial) {
              await vi.waitFor(
                async () =>
                  expect(
                    await sql(
                      `select 1 from pg_locks
                      where pid = $1::int and locktype = 'advisory' and not granted`,
                      [staffer],
                    ),
                    'the extension has read the trial and waits for the meter',
                  ).toHaveLength(1),
                { timeout: 4_000, interval: 20 },
              );
            }
            await letGo();
            return await Promise.allSettled([limiting, staffing, planning, paying]);
          } catch (error) {
            await c.query('rollback');
            throw error;
          }
        });
      const [limit, second, plan, paid] = readsTrial
        ? await holdOrganization(tenantId, passRuns)
        : await passRuns(async () => {});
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

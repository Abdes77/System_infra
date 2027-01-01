// Migration platform/0670 (step T06DS01a): the meter of the AI use beyond the allowance, against
// the state table of autobuild/archive/T06D/steps/T06D-contract.md section 3. `meter_open` and `meter_due` see
// every tenant of the database and wait for the one lock of the meter, which other test files hold
// too: the file has a database of its own. Its cases run as the migrator in a transaction that is
// rolled back and assert only on the tenants planted there. The cases with two connections commit
// tenants of their own and delete them. The calendar cannot be moved: a month ends in these
// tests by moving a tenant's rows and use one month back.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeterDue, SqlRunner } from '../../src/contract.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { closeConnections, unsafeDbEnv, newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import { feedCopies } from '../feed-copy.ts';
import { heldConn } from '../held-conn.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
// On GitHub everything here stands still for about 5 s in some runs, each time in another case (F-KEEPER55-1,
// its cause is not known). No case measures time, so that pause is no verdict on one. In a case that takes
// over 2 s the server writes twice a second into its own log what each session of this database does or waits
// for; GitHub prints that log at the end of the job. To be removed with the finding.
vi.setConfig({ testTimeout: 30_000 });
// As the superuser: another role sees of autovacuum no more than that it is there.
const watcher = heldConn('client', 'platform', 60_000, () => ({
  ...process.env,
  ...unsafeDbEnv('superuser'),
}));
const NOTE = `do $note$ declare s record; begin
  for s in select * from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() loop
    raise log 'billing-meter stands still: pid % (%), %, waits for % %, statement since %: %', s.pid, s.backend_type,
      s.state, s.wait_event_type, s.wait_event, clock_timestamp() - s.query_start, left(s.query, 200);
  end loop;
  raise log 'billing-meter stands still: that was all at %', clock_timestamp();
end $note$`;
let watching: ReturnType<typeof setInterval> | undefined;
beforeEach(() => {
  const start = performance.now();
  watching = setInterval(() => {
    if (performance.now() - start > 2000) void watcher.run((c) => c.query(NOTE)).catch(() => {});
  }, 500);
});
afterEach(() => clearInterval(watching));
const copies = feedCopies('erp_meter_');
beforeAll(async () => {
  (await copies.make()).stubOnly();
  await watcher.run((c) => c.query('select 1'));
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  watcher.close();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
  vi.resetConfig();
});

const BIG = 1_000_000;
const DAY = 86_400;
const RUN = Math.random().toString(36).slice(2, 8);
type Row = Record<string, unknown>;
type Limits = Record<string, unknown>;
/** Overage on, an allowance of 100 tokens a month. */
const ON: Limits = { 'ai.overage': 1, 'ai.tokens_month': 100 };

/** Runs `fn` on one migrator connection in a transaction that is always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '20s'`);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

const failureOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: { message?: string }) => String(e.message ?? e),
  );

/** The first day of the UTC month `back` months ago, `YYYY-MM-DD`. */
async function monthOf(c: SqlRunner, back = 0): Promise<string> {
  const [row] = await c.query(
    `select (date_trunc('month', now() at time zone 'utc')
             - make_interval(months => $1::int))::date::text as m`,
    [back],
  );
  return String(row?.m);
}

let plans = 0;
async function plan(c: SqlRunner, limits: Limits): Promise<string> {
  plans += 1;
  const key = `bm_${RUN}_${plans}`;
  await c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
    key,
    JSON.stringify(limits),
  ]);
  return key;
}

interface Sub {
  id: string | null;
  status?: string;
  customer?: string | null;
  /** Days since the period began (default 1). */
  began?: number;
}
async function subscribe(c: SqlRunner, tenantId: string, s: Sub): Promise<void> {
  await c.query(
    `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
                                    stripe_subscription_id, status, period_start, trial_end)
     values ($1::uuid, 'standard', $2::uuid, $3, $4, $5,
             now() - make_interval(days => $6::int),
             case when $5 = 'trialing' then now() + interval '5 days' end)`,
    [
      uuid(),
      tenantId,
      s.customer === undefined ? `cus_${tenantId}` : s.customer,
      s.id,
      s.status ?? 'active',
      s.began ?? 1,
    ],
  );
}

interface Fixture {
  plan: string;
  override?: Limits;
  status?: 'active' | 'closed';
  /** Seconds from now. */
  pastDue?: number;
  trialEnds?: number;
  /** The tenant's subscriptions (default: one active one, `subOf(id)`). */
  subs?: Sub[];
  /** AI tokens of the running month. */
  use?: number;
  /** No row of the previous month, though its limits would give it one (see `tenant`). */
  first?: boolean;
}
const subOf = (tenantId: string): string => `sub_${tenantId}`;

/**
 * A tenant that was billed beyond its allowance in the previous month too, when its limits say so:
 * its use of the running month counts from the start. That row used nothing and is never due;
 * `stored` leaves it out (it was last written at the epoch). Not so for a trial, or with `first`.
 * It has no row of the running month yet, as at the beginning of every month: the one its own
 * planting opened (the triggers of 0670) is taken away.
 */
async function tenant(c: SqlRunner, f: Fixture): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     values ($1::uuid, 'BM', $2, $3, 'eu', 'main', $4, case when $3 = 'closed' then now() end)`,
    [id, `bm${id.replaceAll('-', '').slice(-14)}`, f.status ?? 'active', f.plan],
  );
  await c.query(
    `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at)
     values ($1::uuid, now() + make_interval(secs => $2::float8),
             now() + make_interval(secs => $3::float8))`,
    [id, f.pastDue ?? null, f.trialEnds ?? null],
  );
  await c.query(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'BM', $2, now())`,
    [id, `bm-${id}`],
  );
  for (const s of f.subs ?? [{ id: subOf(id) }]) await subscribe(c, id, s);
  if (f.override) await override(c, id, f.override);
  if (f.use !== undefined) await use(c, id, f.use);
  const trial = f.trialEnds !== undefined || f.subs?.some((s) => s.status === 'trialing');
  await c.query('delete from platform.meter_reports where tenant_id = $1::uuid', [id]);
  if (!f.first && !trial) await billedBefore(c, id);
  return id;
}

async function billedBefore(c: SqlRunner, id: string): Promise<void> {
  await c.query(
    `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, updated_at)
     select t.id, 'ai_tokens', $2::text::date, a.allowance, t.plan_key, 'epoch'
       from platform.tenants t
       join platform.plans p on p.key = t.plan_key
       left join platform.tenant_overrides o on o.tenant_id = t.id
       cross join lateral platform.meter_allowance(p.limits || coalesce(o.limits, '{}')) a(allowance)
      where t.id = $1::uuid and a.allowance is not null`,
    [id, await monthOf(c, 1)],
  );
}

/** Sets the tenant's use of the month `back` months ago. */
async function use(c: SqlRunner, id: string, value: number, back = 0): Promise<void> {
  await c.query(
    `insert into platform.usage_daily (tenant_id, day, metric, value)
     values ($1::uuid, $2::text::date, 'ai_tokens', $3::int8)
     on conflict (tenant_id, day, metric) do update set value = excluded.value`,
    [id, await monthOf(c, back), value],
  );
}
async function override(c: SqlRunner, id: string, limits: Limits): Promise<void> {
  await c.query(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set limits = excluded.limits`,
    [id, JSON.stringify(limits)],
  );
}
const setPlan = (c: SqlRunner, id: string, key: string) =>
  c.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [id, key]);

/**
 * `change`, but with the tenant's rows as they were before it: limits that no look has noted, as
 * those of a tenant were before the triggers of 0670 (a trial that ends by the clock still is).
 */
async function unnoted(c: SqlRunner, id: string, change: () => Promise<unknown>): Promise<void> {
  const rows = await c.query(
    `select to_jsonb(m)::text as row from platform.meter_reports m where tenant_id = $1::uuid`,
    [id],
  );
  await change();
  await c.query('delete from platform.meter_reports where tenant_id = $1::uuid', [id]);
  for (const { row } of rows) {
    await c.query(
      `insert into platform.meter_reports
       select r.* from jsonb_populate_record(null::platform.meter_reports, $1::text::jsonb) r`,
      [row],
    );
  }
}

const open = (c: SqlRunner) => c.query('select platform_api.meter_open()');
/** One month passes for the tenant: its meter rows and its use move one month back. */
async function monthEnds(c: SqlRunner, id: string): Promise<void> {
  // One month at a time, the oldest first: no row meets the one before it.
  for (const table of ['meter_reports:month', 'usage_daily:day']) {
    const [name, column] = table.split(':');
    const rows = await c.query(
      `select distinct ${column}::text as d from platform.${name} where tenant_id = $1::uuid order by 1`,
      [id],
    );
    for (const { d } of rows) {
      await c.query(
        `update platform.${name} set ${column} = (${column} - interval '1 month')::date
          where tenant_id = $1::uuid and ${column} = $2::text::date`,
        [id, d],
      );
    }
  }
}

/** A row of `meter_due`, its numbers as numbers and its month as text. */
type Due = Omit<MeterDue, 'tenantId'> & { tenantId: string };
async function due(
  c: SqlRunner,
  own?: readonly string[],
  limit = BIG,
  after: string | null = null,
): Promise<Due[]> {
  const rows = await c.query(
    `select d.*, d.month::text as month from platform_api.meter_due($1::int, $2::uuid) d`,
    [limit, after],
  );
  const n = (v: unknown) => (v === null ? null : Number(v));
  return rows
    .filter((r) => !own || own.includes(String(r.tenant_id)))
    .map(
      (r) =>
        ({
          tenantId: r.tenant_id,
          metric: r.metric,
          month: r.month,
          used: n(r.used),
          allowance: n(r.allowance),
          owed: n(r.owed),
          reported: n(r.reported),
          pending: n(r.pending),
          planKey: r.plan_key,
          live: r.live,
          itemKnown: r.item_known,
          customerId: r.customer_id,
          subscriptionId: r.subscription_id,
        }) as Due,
    );
}

/** The stored rows of the tenant, the newest month first, without the times and the fixture's row. */
async function stored(c: SqlRunner, id: string): Promise<Row[]> {
  const rows = await c.query(
    `select month::text as month, allowance::float8 as allowance, plan_key, owed::float8 as owed,
            reported::float8 as reported, pending::float8 as pending, item_for
       from platform.meter_reports where tenant_id = $1::uuid and updated_at <> 'epoch'
      order by month desc`,
    [id],
  );
  return rows;
}

const claim = async (
  c: SqlRunner,
  id: string,
  month: string,
  total: number | null,
  customer: string | null = 'cus_1',
  metric: string | null = 'ai_tokens',
) =>
  (
    await c.query(
      `select reported::float8 as reported, pending::float8 as pending, customer_id, stale,
              other_customer
         from platform_api.meter_claim($1::uuid, $2, $3::text::date, $4::int8, $5)`,
      [id, metric, month, total, customer],
    )
  )[0] ?? null;
const reported = (c: SqlRunner, id: string, month: string, total: number) =>
  c.query(`select platform_api.meter_reported($1::uuid, 'ai_tokens', $2::text::date, $3::int8)`, [
    id,
    month,
    total,
  ]);
const itemNoted = (c: SqlRunner, id: string, month: string, itemFor: string | null) =>
  c.query(`select platform_api.meter_item_noted($1::uuid, 'ai_tokens', $2::text::date, $3)`, [
    id,
    month,
    itemFor,
  ]);
/** The newest stored row's item is noted for the tenant's own subscription and plan. */
const itemThere = async (c: SqlRunner, id: string, key: string) =>
  itemNoted(c, id, await monthOf(c), `${subOf(id)}:${key}`);

describe('meter_open and meter_due: who is listed (0670)', () => {
  it('only a tenant with ai.overage = 1 and a positive whole ai.tokens_month, the override laid over the plan', async () => {
    // [case, the plan's limits, the override's limits, the allowance of the row or no row]
    const cases: [string, Limits, Limits | null, number | null][] = [
      ['both keys in the plan', ON, null, 100],
      ['overage absent', { 'ai.tokens_month': 100 }, null, null],
      ['overage 0', { ...ON, 'ai.overage': 0 }, null, null],
      ['overage 2', { ...ON, 'ai.overage': 2 }, null, null],
      ['overage as text', { ...ON, 'ai.overage': '1' }, null, null],
      ['overage as true', { ...ON, 'ai.overage': true }, null, null],
      ['no allowance', { 'ai.overage': 1 }, null, null],
      ['allowance 0', { ...ON, 'ai.tokens_month': 0 }, null, null],
      ['allowance below 0', { ...ON, 'ai.tokens_month': -5 }, null, null],
      ['allowance not whole', { ...ON, 'ai.tokens_month': 10.5 }, null, null],
      ['allowance as text', { ...ON, 'ai.tokens_month': '100' }, null, null],
      ['allowance no safe integer', { ...ON, 'ai.tokens_month': 2 ** 53 }, null, null],
      ['override switches overage on', { ...ON, 'ai.overage': 0 }, { 'ai.overage': 1 }, 100],
      ['override switches overage off', ON, { 'ai.overage': 0 }, null],
      ['override gives the allowance', { 'ai.overage': 1 }, { 'ai.tokens_month': 70 }, 70],
      ['override raises the allowance', ON, { 'ai.tokens_month': 120 }, 120],
      ['override lowers the allowance', ON, { 'ai.tokens_month': 80 }, 80],
      ['override voids the allowance', ON, { 'ai.tokens_month': null }, null],
      ['override of another key', ON, { seats: 3 }, 100],
    ];
    await rolledBack(async (c) => {
      const ids: string[] = [];
      for (const [, limits, over] of cases) {
        ids.push(
          await tenant(c, { plan: await plan(c, limits), override: over ?? undefined, use: 150 }),
        );
      }
      await open(c);
      const rows = await due(c, ids);
      const got = cases.map(([name], i) => [
        name,
        rows.find((r) => r.tenantId === ids[i])?.allowance ?? null,
      ]);
      expect(got).toEqual(cases.map(([name, , , allowance]) => [name, allowance]));
      for (const [i, [name, , , allowance]] of cases.entries()) {
        expect((await stored(c, String(ids[i]))).length, name).toBe(allowance === null ? 0 : 1);
        const row = rows.find((r) => r.tenantId === ids[i]);
        if (allowance !== null) expect(row?.owed, name).toBe(150 - allowance);
      }
    });
  });

  it('only in the states active and past_due, with a current subscription that has a customer', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const t = (f: Partial<Fixture>) => tenant(c, { plan: key, use: 150, ...f });
      const ids: Record<string, string> = {
        active: await t({}),
        pastDue: await t({ pastDue: -2 * DAY }),
        restricted: await t({ pastDue: -20 * DAY }),
        shut: await t({ pastDue: -60 * DAY }),
        closed: await t({ status: 'closed' }),
        trialing: await t({ subs: [{ id: `sub_t_${uuid()}`, status: 'trialing' }] }),
        trialWithoutCard: await t({ trialEnds: 5 * DAY, subs: [] }),
        noSubscription: await t({ subs: [] }),
        endedSubscription: await t({ subs: [{ id: `sub_e_${uuid()}`, status: 'canceled' }] }),
        unpaidFirst: await t({ subs: [{ id: `sub_i_${uuid()}`, status: 'incomplete' }] }),
        subscriptionPastDue: await t({ subs: [{ id: `sub_p_${uuid()}`, status: 'past_due' }] }),
        noCustomer: await t({ subs: [{ id: `sub_n_${uuid()}`, customer: null }] }),
      };
      // The closed tenant was billed while it was active.
      await c.query(
        `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, owed)
         values ($1::uuid, 'ai_tokens', $2::text::date, 100, $3, 50)`,
        [ids.closed, await monthOf(c), key],
      );
      await open(c);
      const states = await c.query(
        `select x.k, b.state from unnest($1::text[], $2::uuid[]) as x(k, id)
          cross join lateral platform_api.billing_state(x.id) b`,
        [Object.keys(ids), Object.values(ids)],
      );
      expect(new Set(states.map((s) => s.state)), 'every state is planted').toEqual(
        new Set(['trialing', 'active', 'past_due', 'restricted', 'shut', 'closed']),
      );
      const listed = (await due(c, Object.values(ids))).map((r) => r.tenantId);
      expect(Object.keys(ids).filter((k) => listed.includes(String(ids[k])))).toEqual([
        'active',
        'pastDue',
        'subscriptionPastDue',
      ]);
    });
  });

  it('answers the newest current subscription and its customer; an older or an ended one is not taken', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, {
        plan: await plan(c, ON),
        use: 150,
        subs: [
          { id: 'sub_old', customer: 'cus_old', began: 40 },
          { id: 'sub_new', customer: 'cus_new', began: 3 },
          { id: 'sub_ended', customer: 'cus_ended', status: 'canceled', began: 1 },
        ],
      });
      await open(c);
      expect(await due(c, [id])).toMatchObject([
        { subscriptionId: 'sub_new', customerId: 'cus_new' },
      ]);
      // The newest current one has no customer: the older one does not step in.
      await c.query(
        `update auth.subscription set stripe_customer_id = null where stripe_subscription_id = 'sub_new'
            and reference_id = $1::uuid`,
        [id],
      );
      expect(await due(c, [id])).toEqual([]);
    });
  });

  it('at the allowance or below it only while the item is not known for this subscription and plan; one token above is due', async () => {
    await rolledBack(async (c) => {
      const [key, other] = [await plan(c, ON), await plan(c, ON)];
      const id = await tenant(c, { plan: key, use: 100 });
      const month = await monthOf(c);
      await open(c);
      expect(await due(c, [id])).toEqual([
        {
          tenantId: id,
          metric: 'ai_tokens',
          month,
          used: 100,
          allowance: 100,
          owed: 0,
          reported: 0,
          pending: null,
          planKey: key,
          live: true,
          itemKnown: false,
          customerId: `cus_${id}`,
          subscriptionId: subOf(id),
        },
      ]);
      await itemThere(c, id, key);
      expect(await due(c, [id])).toEqual([]);
      // One above: listed, with its item known.
      await use(c, id, 101);
      expect(await due(c, [id])).toMatchObject([{ owed: 1, itemKnown: true, live: true }]);
      await use(c, id, 40);
      expect(await due(c, [id])).toEqual([]);
      // The item of another subscription or of another plan is not this one.
      await itemNoted(c, id, month, `sub_other:${key}`);
      expect(await due(c, [id])).toMatchObject([{ owed: 0, itemKnown: false }]);
      await itemThere(c, id, key);
      await setPlan(c, id, other);
      await open(c);
      expect(await due(c, [id])).toMatchObject([{ owed: 0, itemKnown: false, planKey: other }]);
      await itemNoted(c, id, month, null);
      expect((await stored(c, id))[0]?.item_for).toBeNull();
    });
  });

  it('counts the AI tokens of the month only', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await use(c, id, 5000, 1);
      await c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         select $1::uuid, d.day, d.metric, d.value
           from (values ($2::text::date, 'requests', 7000),
                        ($2::text::date + 27, 'ai_tokens', 5),
                        (($2::text::date + interval '1 month')::date, 'ai_tokens', 900)) d(day, metric, value)`,
        [id, await monthOf(c)],
      );
      await open(c);
      expect(await due(c, [id])).toMatchObject([
        { month: await monthOf(c, 1), used: 5000 },
        { month: await monthOf(c), used: 155, owed: 55 },
      ]);
    });
  });

  it('INVALID_LIMIT for null and negative; 0 answers no row; meter_due is stable and works in a read-only transaction', async () => {
    for (const limit of [-1, null]) {
      const call = withConn('migrator', 'platform', (c) =>
        c.query('select * from platform_api.meter_due($1::int)', [limit]),
      );
      expect(await failureOf(call)).toBe('INVALID_LIMIT');
    }
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      expect(await due(c, undefined, 0)).toEqual([]);
      await c.query('set transaction read only');
      expect(await due(c, [id])).toHaveLength(1);
      const [fn] = await c.query(
        `select p.provolatile::text as v from pg_proc p
          where p.oid = 'platform_api.meter_due(int4,uuid)'::regprocedure`,
      );
      expect(fn?.v).toBe('s');
    });
  });
});

describe('the amount: reported, a changed allowance (0670)', () => {
  it('reported lowers what is due to the difference; a tenant fully reported is not listed', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const id = await tenant(c, { plan: key, use: 150 });
      const month = await monthOf(c);
      await open(c);
      await itemThere(c, id, key);
      expect(await claim(c, id, month, 50)).toMatchObject({ pending: 50 });
      await reported(c, id, month, 50);
      expect(await due(c, [id])).toEqual([]);
      await use(c, id, 180);
      expect(await due(c, [id])).toMatchObject([{ used: 180, owed: 80, reported: 50 }]);
    });
  });

  it('a lowered allowance bills only what is used after it is noted; a raised one credits nothing and is due again only beyond what was reported', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const id = await tenant(c, { plan: key, use: 150 });
      const month = await monthOf(c);
      await open(c);
      await itemThere(c, id, key);
      await claim(c, id, month, 50);
      await reported(c, id, month, 50);
      // Noted with the change; a look after it finds nothing to change.
      await override(c, id, { 'ai.tokens_month': 80 });
      expect(await due(c, [id])).toEqual([]);
      await open(c);
      expect(await due(c, [id])).toEqual([]);
      expect(await stored(c, id)).toMatchObject([{ allowance: 80, owed: 50, reported: 50 }]);
      await use(c, id, 160);
      expect(await due(c, [id])).toMatchObject([{ allowance: 80, owed: 60, reported: 50 }]);
      // Raised above where it began: the 100 used inside the first allowance take their place in
      // it (the 20 that were exempt while it was lower give nothing away), so 160 less 120 is owed.
      await override(c, id, { 'ai.tokens_month': 120 });
      await open(c);
      expect(await due(c, [id])).toEqual([]);
      expect(await stored(c, id)).toMatchObject([{ allowance: 120, owed: 40, reported: 50 }]);
      await use(c, id, 171);
      expect(await due(c, [id])).toMatchObject([{ owed: 51, reported: 50 }]);
    });
  });
});

describe('the states of a row (0670, contract section 3)', () => {
  it('meter_open creates a row once, notes allowance, plan and owed afresh, and writes only what differs', async () => {
    await rolledBack(async (c) => {
      const [key, other] = [await plan(c, ON), await plan(c, { ...ON, 'ai.tokens_month': 60 })];
      const id = await tenant(c, { plan: key, use: 150 });
      const month = await monthOf(c);
      await open(c);
      const row = {
        month,
        allowance: 100,
        plan_key: key,
        owed: 50,
        reported: 0,
        pending: null,
        item_for: null,
      };
      expect(await stored(c, id)).toEqual([row]);
      // Unchanged: not written again (the row's version stays).
      const version = async () =>
        (
          await c.query(
            `select ctid::text as v from platform.meter_reports
              where tenant_id = $1::uuid and updated_at <> 'epoch'`,
            [id],
          )
        )[0]?.v;
      const was = await version();
      await open(c);
      expect(await version()).toBe(was);
      await use(c, id, 170);
      await setPlan(c, id, other);
      await claim(c, id, month, 50);
      await open(c);
      // A smaller allowance: owed is what was beyond the one before.
      expect(await stored(c, id)).toEqual([
        { ...row, allowance: 60, plan_key: other, owed: 70, pending: 50 },
      ]);
    });
  });

  it('stopped: owed stays as it was when the limits changed and is due up to it, not beyond; open again: follows the use', async () => {
    await rolledBack(async (c) => {
      const [on, off] = [await plan(c, ON), await plan(c, { 'ai.tokens_month': 100 })];
      const id = await tenant(c, { plan: on, use: 150 });
      const month = await monthOf(c);
      await open(c);
      await itemThere(c, id, on);
      await use(c, id, 155);
      await setPlan(c, id, off);
      await use(c, id, 900);
      await open(c);
      // The 5 used since the last pass were made while overage was on.
      const stopped = { allowance: null, plan_key: on, owed: 55, reported: 0 };
      expect(await stored(c, id)).toMatchObject([stopped]);
      expect(await due(c, [id])).toMatchObject([
        { used: 900, allowance: null, owed: 55, live: false, planKey: on },
      ]);
      // Another pass leaves it as it is.
      await open(c);
      expect(await stored(c, id)).toMatchObject([stopped]);
      // Settled up to `owed`: never listed again, whatever is used, item known or not.
      await claim(c, id, month, 55);
      await reported(c, id, month, 55);
      await itemNoted(c, id, month, null);
      await use(c, id, 2000);
      await open(c);
      expect(await due(c, [id])).toEqual([]);
      // Both keys are back while the month runs: open, by the use made from now on.
      await setPlan(c, id, on);
      await open(c);
      expect(await stored(c, id)).toMatchObject([
        { allowance: 100, plan_key: on, owed: 55, reported: 55 },
      ]);
      await use(c, id, 2030);
      expect(await due(c, [id])).toMatchObject([{ owed: 85, reported: 55, live: true }]);
    });
  });

  it('stopped before the month ended: still due up to owed in the next month', async () => {
    await rolledBack(async (c) => {
      const [on, off] = [await plan(c, ON), await plan(c, {})];
      const id = await tenant(c, { plan: on, use: 150 });
      await open(c);
      await setPlan(c, id, off);
      await open(c);
      await monthEnds(c, id);
      await use(c, id, 5000);
      await open(c);
      expect(await due(c, [id])).toMatchObject([
        { month: await monthOf(c, 1), allowance: null, owed: 50, live: false },
      ]);
      expect(await stored(c, id)).toHaveLength(1);
    });
  });

  it('ended: due by the noted allowance and plan though both changed since, with the use that arrived later; the month before the previous one never', async () => {
    await rolledBack(async (c) => {
      const [first, second] = [
        await plan(c, ON),
        await plan(c, { ...ON, 'ai.tokens_month': 1000 }),
      ];
      const id = await tenant(c, { plan: first, use: 150 });
      await open(c);
      await itemThere(c, id, first);
      await monthEnds(c, id);
      const [month, previous] = [await monthOf(c), await monthOf(c, 1)];
      // Use written after the last pass of its month, a new plan, a new month.
      await use(c, id, 165, 1);
      await setPlan(c, id, second);
      await use(c, id, 1200);
      await open(c);
      const ended = {
        month: previous,
        allowance: 100,
        owed: 65,
        used: 165,
        planKey: first,
        live: false,
      };
      expect(await due(c, [id])).toMatchObject([
        ended,
        { month, allowance: 1000, owed: 200, used: 1200, planKey: second, live: true },
      ]);
      // `item_for` came along from the previous month: of the old plan, so not known for the new.
      expect((await stored(c, id)).map((r) => r.item_for)).toEqual([
        `${subOf(id)}:${first}`,
        `${subOf(id)}:${first}`,
      ]);
      expect((await due(c, [id])).map((r) => r.itemKnown)).toEqual([true, false]);
      // Overage switched off: the ended month stays as noted, the running one stops.
      await override(c, id, { 'ai.overage': 0 });
      await open(c);
      expect(await due(c, [id])).toMatchObject([ended, { month, owed: 200, live: false }]);
      // Another month passes: the first one is never listed again, a pending total included.
      await claim(c, id, previous, 65);
      await monthEnds(c, id);
      expect(await due(c, [id])).toMatchObject([{ month: previous, owed: 200 }]);
      expect(await stored(c, id)).toHaveLength(2);
    });
  });

  it('an ended row at or below its allowance is not listed for a missing item; a known item is known in the next month', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const [unknown, known] = [
        await tenant(c, { plan: key, use: 20 }),
        await tenant(c, { plan: key, use: 20 }),
      ];
      await open(c);
      await itemThere(c, known, key);
      for (const id of [unknown, known]) await monthEnds(c, id);
      expect(await due(c, [unknown, known])).toEqual([]);
      await open(c);
      expect(await due(c, [unknown, known])).toMatchObject([
        { tenantId: unknown, month: await monthOf(c), itemKnown: false },
      ]);
    });
  });

  it('a tenant without a row is never due; overage switched on later opens the running month only', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, { 'ai.tokens_month': 100 }), use: 900 });
      await use(c, id, 700, 1);
      await open(c);
      expect(await due(c, [id])).toEqual([]);
      expect(await stored(c, id)).toEqual([]);
      await override(c, id, { 'ai.overage': 1 });
      expect(await stored(c, id)).toMatchObject([{ allowance: 100, owed: 0 }]);
      await open(c);
      // Listed for its item only: the use so far is free and takes nothing of the allowance.
      const month = await monthOf(c);
      expect(await due(c, [id])).toMatchObject([{ month, owed: 0, itemKnown: false }]);
      await use(c, id, 1000);
      expect(await due(c, [id])).toMatchObject([{ month, owed: 0 }]);
      await use(c, id, 1030);
      expect(await due(c, [id])).toMatchObject([{ month, owed: 30 }]);
    });
  });

  it('a pending total is listed when the target is no longer above reported, open and stopped', async () => {
    await rolledBack(async (c) => {
      const [on, off] = [await plan(c, ON), await plan(c, {})];
      const ids = [
        await tenant(c, { plan: on, use: 150 }),
        await tenant(c, { plan: on, use: 150 }),
        await tenant(c, { plan: on, use: 150 }),
      ];
      const [raised, stopped, idle] = ids as [string, string, string];
      const month = await monthOf(c);
      await open(c);
      for (const id of ids) await itemThere(c, id, on);
      for (const id of [raised, stopped]) await claim(c, id, month, 50);
      await override(c, raised, { 'ai.tokens_month': 1000 });
      await override(c, idle, { 'ai.tokens_month': 1000 });
      // Stopped with nothing owed any more: the pass before the stop saw the raised allowance.
      await override(c, stopped, { 'ai.tokens_month': 1000 });
      await open(c);
      await override(c, stopped, {});
      await setPlan(c, stopped, off);
      await open(c);
      const rows = Object.fromEntries((await due(c, ids)).map((r) => [r.tenantId, r]));
      expect(rows[raised]).toMatchObject({ owed: 0, reported: 0, pending: 50, live: true });
      expect(rows[stopped]).toMatchObject({ owed: 0, reported: 0, pending: 50, live: false });
      expect(rows[idle]).toBeUndefined();
      // Settled: gone.
      for (const id of [raised, stopped]) await reported(c, id, month, 50);
      expect(await due(c, ids)).toEqual([]);
    });
  });

  it('a pending total waits while the tenant is restricted and is listed when it is past due or active again', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      await claim(c, id, await monthOf(c), 50);
      const pastDue = (days: number | null) =>
        c.query(
          `update platform.tenant_billing set past_due_since = now() - make_interval(days => $2::int)
            where tenant_id = $1::uuid`,
          [id, days],
        );
      await pastDue(20);
      expect(await due(c, [id])).toEqual([]);
      await pastDue(2);
      expect(await due(c, [id])).toMatchObject([{ pending: 50 }]);
      await pastDue(null);
      expect(await due(c, [id])).toMatchObject([{ pending: 50 }]);
    });
  });

  it('refuses a broken row: a month that is no first day, amounts below 0, a pending total not above reported or set in part', async () => {
    const insert = (columns: string, values: string) =>
      rolledBack((c) =>
        c
          .query(
            `insert into platform.meter_reports (tenant_id, metric, month${columns})
             values ('${uuid()}', 'ai_tokens', ${values})`,
          )
          .then(
            () => 'accepted',
            (e: { constraint_name?: string }) => String(e.constraint_name),
          ),
      );
    const first = `'2026-12-01'`;
    const set = `, now(), 'cus'`;
    const columns = ', reported, pending, pending_since, pending_customer';
    expect([
      await insert('', first),
      await insert('', `'2026-12-02'`),
      await insert(', reported', `${first}, -1`),
      await insert(', owed', `${first}, -1`),
      await insert(', exempt', `${first}, -1`),
      await insert(columns, `${first}, 5, 6${set}`),
      await insert(columns, `${first}, 5, 5${set}`),
      await insert(columns, `${first}, 5, 6, null, 'cus'`),
      await insert(columns, `${first}, 5, null${set}`),
      await insert(', exempt, free', `${first}, 5, 5`),
      await insert(', exempt, free', `${first}, 5, 6`),
      await insert(', exempt, free', `${first}, 5, -1`),
    ]).toEqual([
      'accepted',
      'meter_reports_month_check',
      'meter_reports_reported_check',
      'meter_reports_owed_check',
      'meter_reports_exempt_check',
      'accepted',
      'meter_reports_pending_check',
      'meter_reports_pending_set_check',
      'meter_reports_pending_set_check',
      'accepted',
      'meter_reports_free_check',
      'meter_reports_free_check',
    ]);
  });
});

describe('use that was not billable when it was made (0670, contract section 3)', () => {
  const only = async (c: SqlRunner, id: string) =>
    (await due(c, [id])).filter((r) => r.owed > r.reported);
  /** Opens again and answers what is owed in the running month, also after `more` tokens. */
  async function reopened(c: SqlRunner, id: string, now: number, more: number) {
    await open(c);
    const first = (await stored(c, id))[0]?.owed;
    await use(c, id, now + more);
    return [first, (await only(c, id)).at(-1)?.owed ?? 0];
  }

  it('a stopped row that opens again: the use meanwhile is free and takes nothing of the allowance; what was owed stays', async () => {
    // [what it used when noted last, while stopped, the allowance when it opens again,
    //  owed then, owed after 30 more]
    const cases: [number, number, number, number, number][] = [
      [150, 1150, 100, 50, 80],
      [50, 110, 100, 0, 0],
      [90, 600, 100, 0, 20],
      [150, 150, 100, 50, 80],
      // Raised meanwhile: counts at once. Lowered: bills nothing of the use so far.
      [150, 1150, 120, 30, 60],
      [150, 1150, 60, 50, 80],
      [50, 110, 20, 0, 30],
    ];
    await rolledBack(async (c) => {
      const on = await plan(c, ON);
      const got: unknown[] = [];
      for (const [noted, now, allowance] of cases) {
        const id = await tenant(c, { plan: on, use: noted });
        await open(c);
        await override(c, id, { 'ai.tokens_month': null });
        await open(c);
        await use(c, id, now);
        await open(c);
        await override(c, id, { 'ai.tokens_month': allowance });
        got.push([noted, now, allowance, ...(await reopened(c, id, now, 30))]);
      }
      expect(got).toEqual(cases);
    });
  });

  it('stopped and open twice: each time only the use between is free', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      for (const [now, owed] of [
        [400, 50],
        [700, 60],
      ] as const) {
        await override(c, id, { 'ai.overage': 0 });
        await open(c);
        await use(c, id, now);
        await override(c, id, {});
        expect(await reopened(c, id, now, 10)).toEqual([owed, owed + 10]);
        await open(c);
      }
    });
  });

  for (const [what, trial] of [
    ['without a card', () => ({ trialEnds: 5 * DAY, subs: [] })],
    ['with a subscription', () => ({ subs: [{ id: `sub_t_${uuid()}`, status: 'trialing' }] })],
  ] as [string, () => Partial<Fixture>][]) {
    /** The tenant subscribes: it is `active` from now on. */
    const pays = async (c: SqlRunner, id: string) => {
      await c.query('delete from auth.subscription where reference_id = $1::uuid', [id]);
      await subscribe(c, id, { id: subOf(id) });
    };

    it(`a trial ${what}: its use is never billed, whatever plan it had, and the allowance begins with the paid use`, async () => {
      await rolledBack(async (c) => {
        const [on, off] = [await plan(c, ON), await plan(c, {})];
        for (const first of [on, off]) {
          const id = await tenant(c, { plan: first, use: 900, ...trial() });
          await open(c);
          await use(c, id, 950);
          await open(c);
          expect(await due(c, [id])).toEqual([]);
          await setPlan(c, id, on);
          await pays(c, id);
          expect(await reopened(c, id, 950, 100)).toEqual([0, 0]);
          await use(c, id, 1070);
          expect(await only(c, id)).toMatchObject([{ owed: 20, used: 1070, live: true }]);
        }
      });
    });

    it(`a trial ${what} that ended before its first pass of the month, or that no pass saw`, async () => {
      await rolledBack(async (c) => {
        const on = await plan(c, ON);
        const seen = await tenant(c, { plan: on, use: 900, ...trial() });
        await open(c);
        await monthEnds(c, seen);
        const unseen = await tenant(c, { plan: on, ...trial() });
        for (const id of [seen, unseen]) {
          await use(c, id, 300);
          await c.query(
            `update auth.subscription set status = 'active' where reference_id = $1::uuid`,
            [id],
          );
          if (what === 'without a card') await pays(c, id);
          expect(await reopened(c, id, 300, 130)).toEqual([0, 30]);
        }
        // Nothing of the month of the trial either.
        expect(await due(c, [seen])).toMatchObject([{ month: await monthOf(c), owed: 30 }]);
      });
    });
  }

  it('stopped at the end of a month: the use of the new month is free until it opens again', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      await override(c, id, { 'ai.overage': 0 });
      await open(c);
      await monthEnds(c, id);
      await use(c, id, 400);
      await open(c);
      await override(c, id, {});
      expect(await reopened(c, id, 400, 130)).toEqual([0, 30]);
      expect(await due(c, [id])).toMatchObject([
        { month: await monthOf(c, 1), owed: 50 },
        { month: await monthOf(c), owed: 30 },
      ]);
    });
  });

  it('a lowered allowance: the use so far that was inside the old one is free, what was owed stays owed', async () => {
    // [the allowances one after another, each noted at a use; owed then], ...
    const cases: [string, [allowance: number, use: number, owed: number][]][] = [
      [
        'the example: 200 of the 200 used after it',
        [
          [1000, 700, 0],
          [100, 700, 0],
          [100, 900, 200],
        ],
      ],
      [
        'still below the new one: its rest is left',
        [
          [1000, 60, 0],
          [100, 60, 0],
          [100, 130, 30],
        ],
      ],
      [
        'use beyond the old one is owed, also since the pass before',
        [
          [500, 700, 200],
          [100, 750, 250],
          [100, 800, 300],
        ],
      ],
      [
        'twice',
        [
          [1000, 700, 0],
          [500, 800, 0],
          [100, 900, 100],
          [100, 950, 150],
        ],
      ],
      [
        'raised, then lowered',
        [
          [100, 90, 0],
          [1000, 700, 0],
          [100, 700, 0],
          [100, 900, 200],
        ],
      ],
      [
        'lowered, raised, lowered again',
        [
          [1000, 700, 0],
          [100, 700, 0],
          [100, 800, 100],
          [2000, 900, 0],
          [100, 950, 0],
          [100, 1000, 50],
        ],
      ],
    ];
    await rolledBack(async (c) => {
      const got: typeof cases = [];
      for (const [name, steps] of cases) {
        // Every other step changes the plan, the others an override of the tenant's.
        const id = await tenant(c, {
          plan: await plan(c, { ...ON, 'ai.tokens_month': steps[0]?.[0] }),
        });
        const owed: (typeof cases)[number][1] = [];
        for (const [n, [allowance, used]] of steps.entries()) {
          await use(c, id, used);
          const limits = { ...ON, 'ai.tokens_month': allowance };
          if (n % 2 === 1) await override(c, id, limits);
          else {
            // The plan first: without the override the one before would be in force between.
            await setPlan(c, id, await plan(c, limits));
            await override(c, id, {});
          }
          await open(c);
          // A second pass changes nothing.
          await open(c);
          owed.push([allowance, used, Number((await stored(c, id))[0]?.owed)]);
        }
        got.push([name, owed]);
      }
      expect(got).toEqual(cases);
    });
  });

  it('lowered and raised again gives nothing away: the use made inside the old allowance takes its place in the new one', async () => {
    // [the allowances one after another, each noted at a use; owed then], ...
    const cases: [string, [allowance: number, use: number, owed: number][]][] = [
      [
        'back to what it was: the allowance is used up, as it was',
        [
          [1000, 1000, 0],
          [100, 1000, 0],
          [1000, 1000, 0],
          [1000, 1100, 100],
        ],
      ],
      [
        'again and again: what was owed under the low one stays owed, and no round adds free use',
        [
          [1000, 1000, 0],
          [100, 1000, 0],
          [1000, 1900, 900],
          [100, 1900, 900],
          [1000, 2800, 1800],
          [100, 2800, 1800],
          [1000, 2830, 1830],
        ],
      ],
      [
        'raised to between the two: only the difference is taken off what is owed',
        [
          [1000, 700, 0],
          [100, 700, 0],
          [100, 900, 200],
          [800, 900, 100],
          [800, 1000, 200],
        ],
      ],
      [
        'raised above all the use: nothing owed, and the rest of the new allowance is left, no more',
        [
          [1000, 700, 0],
          [100, 700, 0],
          [100, 900, 200],
          [1200, 900, 0],
          [1200, 1200, 0],
          [1200, 1250, 50],
        ],
      ],
    ];
    await rolledBack(async (c) => {
      const got: typeof cases = [];
      for (const [name, steps] of cases) {
        const id = await tenant(c, {
          plan: await plan(c, { ...ON, 'ai.tokens_month': steps[0]?.[0] }),
        });
        const owed: (typeof cases)[number][1] = [];
        for (const [n, [allowance, used]] of steps.entries()) {
          await use(c, id, used);
          const limits = { ...ON, 'ai.tokens_month': allowance };
          if (n % 2 === 1) await override(c, id, limits);
          else {
            // The plan first: without the override the one before would be in force between.
            await setPlan(c, id, await plan(c, limits));
            await override(c, id, {});
          }
          await open(c);
          await open(c);
          owed.push([allowance, used, Number((await stored(c, id))[0]?.owed)]);
        }
        got.push([name, owed]);
      }
      expect(got).toEqual(cases);
    });
  });

  it('use that was free (a stopped row, a trial) stays free through a lowered and a raised allowance; use inside a lowered one does not', async () => {
    const parts = async (c: SqlRunner, id: string) => {
      const [row] = await c.query(
        `select exempt::float8 as exempt, free::float8 as free, counted::float8 as counted,
                owed::float8 as owed
           from platform.meter_reports
          where tenant_id = $1::uuid and updated_at <> 'epoch' order by month desc limit 1`,
        [id],
      );
      return row;
    };
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 0, free: 0, counted: 150, owed: 50 });
      // 250 tokens while overage is off: free for good.
      await override(c, id, { 'ai.overage': 0 });
      await open(c);
      await use(c, id, 400);
      await override(c, id, {});
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 250, free: 250, counted: 150, owed: 50 });
      // Lowered: the 80 that were inside the old allowance are exempt while it is lower.
      await override(c, id, { 'ai.tokens_month': 20 });
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 330, free: 250, counted: 70, owed: 50 });
      // Stopped and open again in that state: the 60 meanwhile are free too.
      await override(c, id, { 'ai.tokens_month': 20, 'ai.overage': 0 });
      await open(c);
      await use(c, id, 460);
      await override(c, id, { 'ai.tokens_month': 20 });
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 390, free: 310, counted: 70, owed: 50 });
      // Raised back: the free use stays free, the 100 inside take the whole allowance again.
      await override(c, id, {});
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 310, free: 310, counted: 150, owed: 50 });
      await use(c, id, 490);
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 310, free: 310, counted: 180, owed: 80 });
      // Raised above the use that counts: nothing is owed, and 820 of the 1,000 are left.
      await override(c, id, { 'ai.tokens_month': 1000 });
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 310, free: 310, counted: 180, owed: 0 });
      await use(c, id, 1320);
      await open(c);
      expect(await parts(c, id)).toEqual({ exempt: 310, free: 310, counted: 1010, owed: 10 });
    });
  });

  it('the first row of a tenant: the use so far is free, but not when the previous month was billable to its end', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const fresh = await tenant(c, { plan: key, use: 150, first: true });
      const goesOn = await tenant(c, { plan: key, use: 150 });
      // Lowered at the change of the month: judged by what the previous month allowed.
      const lowered = await tenant(c, { plan: key, use: 150 });
      await override(c, lowered, { 'ai.tokens_month': 20 });
      const older = await tenant(c, { plan: key });
      await monthEnds(c, older);
      await use(c, older, 150);
      await open(c);
      const owed = async () =>
        Promise.all(
          [fresh, goesOn, lowered, older].map(async (id) => (await stored(c, id))[0]?.owed),
        );
      expect(await owed()).toEqual([0, 50, 50, 0]);
      for (const id of [fresh, goesOn, lowered, older]) await use(c, id, 270);
      await open(c);
      expect(await owed()).toEqual([20, 170, 170, 20]);
    });
  });

  it('not billable when the month begins, though the previous one was to its end: the use until it is again is free', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const id = await tenant(c, { plan: key, use: 150, override: { 'ai.overage': 1 } });
      await unnoted(c, id, () => override(c, id, { 'ai.overage': 0 }));
      await open(c);
      expect(await stored(c, id)).toMatchObject([{ allowance: null, plan_key: null, owed: 0 }]);
      await use(c, id, 400);
      await open(c);
      expect(await due(c, [id])).toEqual([]);
      await override(c, id, {});
      expect(await reopened(c, id, 400, 130)).toEqual([0, 30]);
      // Changed in the new month, before its first pass: the month had gone on until then.
      const later = await tenant(c, { plan: key, use: 150 });
      await override(c, later, { 'ai.overage': 0 });
      expect(await stored(c, later)).toMatchObject([{ allowance: null, plan_key: key, owed: 50 }]);
      await use(c, later, 400);
      await override(c, later, {});
      expect(await reopened(c, later, 400, 30)).toEqual([50, 80]);
    });
  });

  it('past_due and restricted change nothing: the use goes on counting', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const ids = [
        await tenant(c, { plan: key, use: 150, pastDue: -2 * DAY }),
        await tenant(c, { plan: key, use: 150, pastDue: -20 * DAY }),
      ];
      await open(c);
      for (const id of ids) await use(c, id, 190);
      await open(c);
      for (const id of ids) {
        expect(await stored(c, id)).toMatchObject([{ allowance: 100, owed: 90 }]);
        await c.query(
          'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
          [id],
        );
      }
      await open(c);
      expect((await due(c, ids)).map((r) => r.owed)).toEqual([90, 90]);
    });
  });
});

describe('meter_claim: the limits in force at the claim decide (0670)', () => {
  it('never above what they allow now, though the row notes another allowance; the previous month by its own', async () => {
    await rolledBack(async (c) => {
      const [on, large, off] = [
        await plan(c, ON),
        await plan(c, { ...ON, 'ai.tokens_month': 1000 }),
        await plan(c, {}),
      ];
      const month = await monthOf(c);
      type Change = (id: string) => Promise<unknown>;
      // Noted: 150 used, 50 owed. Now 700 are used and `meter_due` said 600.
      const cases: [string, Change, number | null][] = [
        ['nothing changed', async () => {}, 600],
        ['raised above the use', (id) => override(c, id, { 'ai.tokens_month': 1000 }), null],
        ['a larger plan', (id) => setPlan(c, id, large), null],
        ['raised to below the use', (id) => override(c, id, { 'ai.tokens_month': 680 }), 20],
        ['lowered', (id) => override(c, id, { 'ai.tokens_month': 10 }), 600],
        ['overage off', (id) => override(c, id, { 'ai.overage': 0 }), 50],
        ['a plan without', (id) => setPlan(c, id, off), 50],
        [
          'a trial',
          (id) =>
            c.query(
              `update auth.subscription set status = 'trialing', trial_end = now() + interval '1 day'
                where reference_id = $1::uuid`,
              [id],
            ),
          50,
        ],
        [
          'restricted',
          (id) =>
            c.query(
              `update platform.tenant_billing set past_due_since = now() - interval '20 days'
                where tenant_id = $1::uuid`,
              [id],
            ),
          600,
        ],
      ];
      const got: [string, unknown][] = [];
      for (const [name, change] of cases) {
        const id = await tenant(c, { plan: on, use: 150 });
        await open(c);
        await use(c, id, 700);
        await unnoted(c, id, () => change(id));
        const answer = await claim(c, id, month, 600);
        got.push([name, answer?.pending]);
        // The claim stored what it answered, and nothing else.
        expect(await stored(c, id)).toMatchObject([
          { allowance: 100, owed: 50, reported: 0, pending: answer?.pending ?? null },
        ]);
      }
      expect(got).toEqual(cases.map(([name, , pending]) => [name, pending]));

      const ended = await tenant(c, { plan: on, use: 700 });
      await open(c);
      await monthEnds(c, ended);
      await override(c, ended, { 'ai.tokens_month': 1000 });
      expect(await claim(c, ended, await monthOf(c, 1), 600)).toMatchObject({ pending: 600 });
    });
  });

  it('never above what the allowance noted last allows either: a lowering that is not noted bills nothing', async () => {
    await rolledBack(async (c) => {
      const month = await monthOf(c);
      const id = await tenant(c, { plan: await plan(c, { ...ON, 'ai.tokens_month': 1000 }) });
      await use(c, id, 700);
      await open(c);
      // A total reckoned by another allowance than the row's, as a listing overtaken by a pass has it.
      await unnoted(c, id, () => override(c, id, { 'ai.tokens_month': 100 }));
      expect(await claim(c, id, month, 600)).toMatchObject({ pending: null });
      expect(await stored(c, id)).toMatchObject([{ allowance: 1000, owed: 0, pending: null }]);
      await open(c);
      await use(c, id, 760);
      expect(await claim(c, id, month, 600)).toMatchObject({ pending: 60 });
    });
  });

  it('a row stopped while its allowance was lowered: the claim is what the next pass notes', async () => {
    await rolledBack(async (c) => {
      const month = await monthOf(c);
      const id = await tenant(c, { plan: await plan(c, { ...ON, 'ai.tokens_month': 1000 }) });
      await use(c, id, 700);
      await open(c);
      await override(c, id, { 'ai.tokens_month': 100 });
      await open(c);
      await use(c, id, 900);
      await open(c);
      await override(c, id, { 'ai.tokens_month': 100, 'ai.overage': 0 });
      await open(c);
      await use(c, id, 2000);
      // Back, with 250: the 700 inside the first allowance are above it, the 200 owed stay owed.
      await unnoted(c, id, () => override(c, id, { 'ai.tokens_month': 250 }));
      expect(await claim(c, id, month, 1900)).toMatchObject({ pending: 200 });
      await open(c);
      expect(await stored(c, id)).toMatchObject([{ allowance: 250, owed: 200, pending: 200 }]);
    });
  });

  it('a stopped row: up to what it owed, less when the limits are back with a raised allowance; exempt use never', async () => {
    await rolledBack(async (c) => {
      const month = await monthOf(c);
      const key = await plan(c, ON);
      const t = async (limits: Limits) => {
        const id = await tenant(c, { plan: key, use: 150 });
        await open(c);
        await override(c, id, { 'ai.overage': 0 });
        await open(c);
        await use(c, id, 900);
        await unnoted(c, id, () => override(c, id, limits));
        return id;
      };
      expect(await claim(c, await t({ 'ai.overage': 0 }), month, 800)).toMatchObject({
        pending: 50,
      });
      expect(await claim(c, await t({}), month, 800)).toMatchObject({ pending: 50 });
      expect(await claim(c, await t({ 'ai.tokens_month': 130 }), month, 800)).toMatchObject({
        pending: 20,
      });
      const again = await t({});
      await open(c);
      await use(c, again, 910);
      expect(await claim(c, again, month, 800)).toMatchObject({ pending: 60 });
    });
  });
});

describe('a change of the limits is noted at once (0670, step T06DR03)', () => {
  /** Changes the plan as `billing.change` and the webhook do. */
  const toPlan = (c: SqlRunner, id: string, key: string) =>
    c.query('select platform_api.tenant_set_plan($1::uuid, $2)', [id, key]);
  const row = async (c: SqlRunner, id: string) =>
    (
      await c.query(
        `select allowance::float8 as allowance, owed::float8 as owed, exempt::float8 as exempt,
                free::float8 as free
           from platform.meter_reports where tenant_id = $1::uuid and month = $2::text::date`,
        [id, await monthOf(c)],
      )
    )[0];
  const LARGE: Limits = { ...ON, 'ai.tokens_month': 1000 };

  it('beyond the allowance, a plan without overage, a pass, and back, three times: 15,000 owed, none of it free', async () => {
    await rolledBack(async (c) => {
      const [on, off] = [await plan(c, LARGE), await plan(c, { 'ai.tokens_month': 1000 })];
      const id = await tenant(c, { plan: on, use: 1000 });
      await open(c);
      for (const round of [1, 2, 3]) {
        await use(c, id, 1000 + round * 5000);
        await toPlan(c, id, off);
        await open(c);
        expect(await row(c, id)).toMatchObject({ allowance: null, owed: round * 5000 });
        await toPlan(c, id, on);
        await open(c);
      }
      expect(await row(c, id)).toEqual({ allowance: 1000, owed: 15_000, exempt: 0, free: 0 });
    });
  });

  it('its mirror: overage on, a burst, a pass, off again: each burst is owed', async () => {
    await rolledBack(async (c) => {
      const [on, off] = [await plan(c, LARGE), await plan(c, { 'ai.tokens_month': 1000 })];
      const id = await tenant(c, { plan: off, use: 1000 });
      await open(c);
      for (const round of [1, 2, 3]) {
        await toPlan(c, id, on);
        await use(c, id, 1000 + round * 5000);
        await open(c);
        await toPlan(c, id, off);
        await open(c);
      }
      // The 1,000 used without overage are free and take nothing of the allowance, which the first
      // 1,000 after it fill: what is left of the 15,000 is owed.
      expect(await row(c, id)).toEqual({ allowance: null, owed: 14_000, exempt: 1000, free: 1000 });
    });
  });

  it('raised, used inside it and lowered again between two passes, by plan or by an override: nothing is owed, then only what is used after it', async () => {
    await rolledBack(async (c) => {
      const [small, large, none] = [
        await plan(c, ON),
        await plan(c, LARGE),
        await plan(c, { 'ai.tokens_month': 1000 }),
      ];
      const ways: [string, (id: string) => Promise<unknown>, (id: string) => Promise<unknown>][] = [
        ['a plan', (id) => toPlan(c, id, large), (id) => toPlan(c, id, small)],
        ['a plan without overage', (id) => toPlan(c, id, none), (id) => toPlan(c, id, small)],
        ['an override', (id) => override(c, id, LARGE), (id) => override(c, id, {})],
        [
          'an override deleted',
          (id) => override(c, id, LARGE),
          (id) => c.query('delete from platform.tenant_overrides where tenant_id = $1::uuid', [id]),
        ],
      ];
      for (const [name, raise, lower] of ways) {
        const id = await tenant(c, { plan: small, use: 100 });
        await open(c);
        await raise(id);
        await use(c, id, 900);
        await lower(id);
        await open(c);
        expect(await row(c, id), name).toMatchObject({ allowance: 100, owed: 0, exempt: 800 });
        await use(c, id, 930);
        await open(c);
        expect(await row(c, id), name).toMatchObject({ allowance: 100, owed: 30 });
      }
    });
  });

  it("a plan's limit changed: every tenant on it is noted, before and after; tenants of other plans are not touched", async () => {
    await rolledBack(async (c) => {
      const [key, other] = [await plan(c, ON), await plan(c, ON)];
      const [a, b, own, apart] = [
        await tenant(c, { plan: key, use: 150 }),
        await tenant(c, { plan: key, use: 20 }),
        await tenant(c, { plan: key, use: 20, override: { 'ai.tokens_month': 50 } }),
        await tenant(c, { plan: other, use: 150 }),
      ];
      const all = [a, b, own, apart];
      await open(c);
      const limit = (n: number) =>
        c.query(
          `update platform.plans set limits = limits || jsonb_build_object('ai.tokens_month', $2::int8)
            where key = $1`,
          [key, n],
        );
      const owed = () => Promise.all(all.map(async (id) => (await row(c, id))?.owed));
      for (const id of all) await use(c, id, 300);
      await limit(1000);
      for (const id of all) await use(c, id, 700);
      await limit(100);
      // Inside the 1,000 of its time, but for the one with an allowance of its own. The one on the
      // other plan stands as the pass left it.
      expect(await owed()).toEqual([0, 0, 650, 50]);
      await open(c);
      expect(await owed()).toEqual([0, 0, 650, 600]);
      for (const id of all) await use(c, id, 710);
      await open(c);
      expect(await owed()).toEqual([10, 10, 660, 610]);
    });
  });

  it('between a trial and a paid tenant: the paid use up to the change is owed, that of the trial is free from its first token', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const trialing = (id: string, on: boolean) =>
        c.query('update auth.subscription set status = $2 where reference_id = $1::uuid', [
          id,
          on ? 'trialing' : 'active',
        ]);
      const id = await tenant(c, { plan: key, use: 150 });
      await trialing(id, true);
      expect(await row(c, id)).toMatchObject({ allowance: null, owed: 50 });
      await use(c, id, 900);
      await trialing(id, false);
      expect(await row(c, id)).toMatchObject({ allowance: 100, owed: 50, free: 750 });
      await use(c, id, 930);
      await open(c);
      expect(await row(c, id)).toMatchObject({ owed: 80 });

      // A card-less trial that is paid: a subscription is added, as the webhook saves it.
      const paid = await tenant(c, { plan: key, use: 900, trialEnds: DAY, subs: [] });
      const save = (status: string) =>
        c.query('select platform_api.auth_subscription_save($1::text::jsonb)', [
          JSON.stringify({
            id: uuid(),
            plan: 'standard',
            reference_id: paid,
            stripe_subscription_id: subOf(paid),
            stripe_customer_id: `cus_${paid}`,
            status,
          }),
        ]);
      await save('incomplete');
      expect(await row(c, paid)).toBeUndefined();
      await save('active');
      expect(await row(c, paid)).toMatchObject({ allowance: 100, owed: 0, free: 900 });
      await use(c, paid, 1030);
      await open(c);
      expect(await row(c, paid)).toMatchObject({ owed: 30 });
      // Deleted: the trial by its date again. Overdue: no trial any more.
      await use(c, paid, 1040);
      await c.query('delete from auth.subscription where reference_id = $1::uuid', [paid]);
      expect(await row(c, paid)).toMatchObject({ allowance: null, owed: 40 });
      await use(c, paid, 1500);
      await c.query('select platform_api.billing_set_past_due($1::uuid, now())', [paid]);
      expect(await row(c, paid)).toMatchObject({ allowance: 100, owed: 40, free: 1360 });
    });
  });

  it('a new tenant whose plan is billed beyond has its row from the start; one without overage none, whatever changes', async () => {
    await rolledBack(async (c) => {
      const [on, off, other] = [
        await plan(c, ON),
        await plan(c, { 'ai.tokens_month': 100 }),
        await plan(c, { 'ai.tokens_month': 500 }),
      ];
      const made = async (key: string) => {
        const id = uuid();
        await c.query(
          `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           values ($1::uuid, 'BM', $2, 'active', 'eu', 'main', $3)`,
          [id, `bm${id.replaceAll('-', '').slice(-14)}`, key],
        );
        return id;
      };
      expect(await row(c, await made(on))).toEqual({ allowance: 100, owed: 0, exempt: 0, free: 0 });
      const id = await made(off);
      await use(c, id, 900);
      await toPlan(c, id, other);
      await override(c, id, { 'ai.tokens_month': 50 });
      await override(c, id, {});
      await c.query('select platform_api.billing_set_past_due($1::uuid, now())', [id]);
      expect(await stored(c, id)).toEqual([]);
      // Closed: nothing is noted any more.
      const closed = await tenant(c, { plan: on, use: 150, status: 'closed' });
      await override(c, closed, { 'ai.tokens_month': 50 });
      expect(await stored(c, closed)).toEqual([]);
    });
  });

  it('one tenant changed: no other row is written, not even one whose use has grown', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const [a, b] = [
        await tenant(c, { plan: key, use: 150 }),
        await tenant(c, { plan: key, use: 150 }),
      ];
      const late = await tenant(c, { plan: key, use: 150 });
      await open(c);
      await c.query('delete from platform.meter_reports where tenant_id = $1::uuid', [late]);
      const others = () =>
        c.query(
          `select ctid::text as version, m.* from platform.meter_reports m
            where tenant_id <> $1::uuid order by tenant_id, month`,
          [a],
        );
      await use(c, b, 400);
      const before = await others();
      await override(c, a, { 'ai.tokens_month': 60 });
      await toPlan(c, a, await plan(c, LARGE));
      await override(c, a, { 'ai.overage': 0 });
      expect(await others()).toEqual(before);
      expect(await row(c, a)).toMatchObject({ allowance: null });
    });
  });

  it('a change that cannot be noted is not made', async () => {
    await rolledBack(async (c) => {
      const [key, large] = [await plan(c, ON), await plan(c, LARGE)];
      const id = await tenant(c, { plan: key, use: 150 });
      // More than the column of the sum holds.
      await use(c, id, 9e18);
      await c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::text::date + 1, 'ai_tokens', 9000000000000000000)`,
        [id, await monthOf(c)],
      );
      await c.query('savepoint before');
      expect(await failureOf(toPlan(c, id, large))).toMatch(/out of range/);
      await c.query('rollback to before');
      const [tenantRow] = await c.query(
        'select plan_key from platform.tenants where id = $1::uuid',
        [id],
      );
      expect(tenantRow?.plan_key).toBe(key);
    });
  });
});

describe('meter_subscribed (0670)', () => {
  const [paid, free] = [{ id: 'sub_1' }, { id: 'sub_2', customer: null }];
  it.each<{ name: string; subs: Sub[]; answer: boolean }>([
    { name: 'one with a customer', subs: [paid], answer: true },
    { name: 'none', subs: [], answer: false },
    { name: 'an ended one', subs: [{ ...paid, status: 'canceled' }], answer: false },
    { name: 'past due', subs: [{ ...paid, status: 'past_due' }], answer: true },
    { name: 'without a customer', subs: [free], answer: false },
    { name: 'with an empty customer', subs: [{ ...free, customer: '' }], answer: false },
    { name: 'without a subscription id', subs: [{ id: null }], answer: false },
    { name: 'with an empty subscription id', subs: [{ id: '' }], answer: false },
    { name: 'the newest without a customer', subs: [{ ...paid, began: 9 }, free], answer: false },
    { name: 'an older one without a customer', subs: [paid, { ...free, began: 9 }], answer: true },
    {
      name: 'the newest without a customer ended',
      subs: [
        { ...paid, began: 9 },
        { ...free, status: 'canceled' },
      ],
      answer: true,
    },
  ])('$name: $answer, as meter_due lists the tenant', async ({ subs, answer }) => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150, subs });
      await open(c);
      expect(await due(c, [id])).toHaveLength(answer ? 1 : 0);
      const [row] = await c.query('select platform_api.meter_subscribed($1::uuid) as r', [id]);
      expect(row).toEqual({ r: answer });
    });
  });

  it('an unknown tenant and null: false; also through platformApi()', async () => {
    const rows = await withConn('client', 'platform', (c) =>
      c.query('select platform_api.meter_subscribed(null) as r'),
    );
    expect(rows).toEqual([{ r: false }]);
    expect(await platformApi().meter_subscribed(uuid())).toBe(false);
  });
});

describe('meter_due page by page (0670)', () => {
  it('p_after and a limit of 1 reach every tenant, both months of a tenant on one page, by tenant, then month', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push(await tenant(c, { plan: key, use: 150 }));
      // Not due: it must not end the walk.
      const quiet = await tenant(c, { plan: key, use: 150, subs: [] });
      await open(c);
      for (const id of [...ids, quiet]) {
        await monthEnds(c, id);
        await use(c, id, 130);
      }
      await open(c);
      const months = [await monthOf(c, 1), await monthOf(c)];
      const seen: string[] = [];
      let after: string | null = null;
      for (let page = 0; page < 10_000; page += 1) {
        const rows: Due[] = await due(c, undefined, 1, after);
        if (rows.length === 0) break;
        const tenants = [...new Set(rows.map((r) => r.tenantId))];
        expect(tenants).toHaveLength(1);
        const id = String(tenants[0]);
        if (after !== null) expect(id > after).toBe(true);
        after = id;
        if (!ids.includes(id)) continue;
        seen.push(id);
        expect(rows.map((r) => r.month)).toEqual(months);
      }
      expect(seen).toEqual(ids.slice().sort());
      // One page of all: the same order.
      expect((await due(c, ids)).map((r) => `${r.tenantId} ${r.month}`)).toEqual(
        ids
          .slice()
          .sort()
          .flatMap((id) => months.map((m) => `${id} ${m}`)),
      );
    });
  });
});

describe('meter_claim, meter_reported and meter_item_noted (0670)', () => {
  it('without a row: no answer, and none is created', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150, first: true });
      const month = await monthOf(c);
      expect(await claim(c, id, month, 50)).toBeNull();
      await reported(c, id, month, 50);
      await itemNoted(c, id, month, 'sub:plan');
      expect(await stored(c, id)).toEqual([]);
      await open(c);
      expect(await claim(c, id, await monthOf(c, 1), 50)).toBeNull();
      expect(await stored(c, id)).toHaveLength(1);
    });
  });

  it('the first total stays while it is pending, also against a larger or a smaller one; at or below reported nothing is claimed', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 190 });
      const month = await monthOf(c);
      await open(c);
      const none = { stale: false, other_customer: false };
      const nothing = { reported: 0, pending: null, customer_id: null, ...none };
      expect(await claim(c, id, month, 0)).toEqual(nothing);
      const first = { reported: 0, pending: 50, customer_id: 'cus_1', ...none };
      expect(await claim(c, id, month, 50)).toEqual(first);
      expect(await claim(c, id, month, 90, 'cus_2')).toEqual(first);
      expect(await claim(c, id, month, 10, 'cus_2')).toEqual(first);
      await reported(c, id, month, 50);
      expect(await claim(c, id, month, 50)).toEqual({ ...nothing, reported: 50 });
      expect(await claim(c, id, month, 90, 'cus_2')).toEqual({
        reported: 50,
        pending: 90,
        customer_id: 'cus_2',
        stale: false,
        other_customer: true,
      });
    });
  });

  it('works for the previous month as for the running one, each row on its own', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      await monthEnds(c, id);
      await use(c, id, 130);
      await open(c);
      const [month, previous] = [await monthOf(c), await monthOf(c, 1)];
      expect(await claim(c, id, previous, 50)).toMatchObject({ pending: 50 });
      expect(await claim(c, id, month, 30)).toMatchObject({ pending: 30 });
      await reported(c, id, previous, 50);
      expect(await stored(c, id)).toMatchObject([
        { month, reported: 0, pending: 30 },
        { month: previous, reported: 50, pending: null },
      ]);
    });
  });

  it('stale: pending for 23 hours or more, never before', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 160 });
      const month = await monthOf(c);
      await open(c);
      await claim(c, id, month, 50);
      const age = (text: string) =>
        c.query(
          `update platform.meter_reports set pending_since = now() - $2::text::interval
            where tenant_id = $1::uuid and pending is not null`,
          [id, text],
        );
      await age('22 hours 59 minutes');
      expect(await claim(c, id, month, 60)).toMatchObject({ pending: 50, stale: false });
      await age('23 hours');
      expect(await claim(c, id, month, 60)).toMatchObject({ pending: 50, stale: true });
      await reported(c, id, month, 50);
      expect(await claim(c, id, month, 50)).toMatchObject({ pending: null, stale: false });
      expect(await claim(c, id, month, 60)).toMatchObject({ pending: 60, stale: false });
    });
  });

  it('INVALID_METER: an unknown metric, a month that is no first day or still to come, a negative total, no customer', async () => {
    const months = await withConn('migrator', 'platform', async (c) => ({
      now: await monthOf(c),
      next: await monthOf(c, -1),
    }));
    const { now, next } = months;
    type Args = [string | null, number | null, string | null, string | null];
    const cases: Record<string, Args> = {
      metric: [now, 5, 'cus', 'ai_calls'],
      noMetric: [now, 5, 'cus', null],
      secondDay: [`${now.slice(0, 8)}02`, 5, 'cus', 'ai_tokens'],
      nextMonth: [next, 5, 'cus', 'ai_tokens'],
      secondDayOfAnOldMonth: ['2020-01-02', 5, 'cus', 'ai_tokens'],
      noMonth: [null, 5, 'cus', 'ai_tokens'],
      negative: [now, -1, 'cus', 'ai_tokens'],
      noTotal: [now, null, 'cus', 'ai_tokens'],
      emptyCustomer: [now, 5, '', 'ai_tokens'],
      noCustomer: [now, 5, null, 'ai_tokens'],
    };
    for (const [name, [month, total, customer, metric]] of Object.entries(cases)) {
      const call = withConn('migrator', 'platform', (c) =>
        claim(c, uuid(), month as string, total, customer, metric),
      );
      expect(await failureOf(call), name).toBe('INVALID_METER');
    }
  });

  it('a month before the previous one, listed just before the month ended: no answer, its row stays as it is', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 150 });
      await open(c);
      await monthEnds(c, id);
      const was = await stored(c, id);
      const previous = await monthOf(c, 1);
      expect(await claim(c, id, previous, 50)).toMatchObject({ pending: 50 });
      await monthEnds(c, id);
      expect(await claim(c, id, await monthOf(c, 2), 50)).toBeNull();
      expect(await stored(c, id)).toEqual([{ ...was[0], month: await monthOf(c, 2), pending: 50 }]);
      expect(await claim(c, uuid(), '2020-01-01', 5)).toBeNull();
    });
  });

  it('knows whether all of reported went to the customer of the pending total', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 900 });
      const month = await monthOf(c);
      await open(c);
      const next = async (total: number, customer: string) => {
        const answer = await claim(c, id, month, total, customer);
        expect(answer).toMatchObject({ pending: total, customer_id: customer });
        await reported(c, id, month, total);
        return answer?.other_customer;
      };
      // Nothing was reported yet; then all of it to one; then a part to another.
      expect(await next(50, 'cus_1')).toBe(false);
      expect(await next(100, 'cus_1')).toBe(false);
      expect(await next(150, 'cus_2')).toBe(true);
      // Both have a part now: neither one's sum tells.
      expect(await next(200, 'cus_2')).toBe(true);
      expect(await next(250, 'cus_1')).toBe(true);
    });
  });

  it('a total set by hand: that of the pending customer when one is pending, else of nobody known', async () => {
    await rolledBack(async (c) => {
      const key = await plan(c, ON);
      const [id, bare] = [
        await tenant(c, { plan: key, use: 900 }),
        await tenant(c, { plan: key, use: 900 }),
      ];
      const month = await monthOf(c);
      await open(c);
      // Stripe's sum lay between `reported` and the pending total (docs/RUNBOOK.md).
      await claim(c, id, month, 100, 'cus_1');
      await reported(c, id, month, 70);
      expect(await claim(c, id, month, 100, 'cus_1')).toMatchObject({
        reported: 70,
        pending: 100,
        other_customer: false,
      });
      // After a restore, without a pending total: known only where the row knew it.
      await reported(c, id, month, 100);
      await reported(c, id, month, 120);
      expect(await claim(c, id, month, 130, 'cus_1')).toMatchObject({ other_customer: false });
      await reported(c, bare, month, 70);
      expect(await claim(c, bare, month, 100, 'cus_1')).toMatchObject({ other_customer: true });
    });
  });

  it('meter_reported never lowers, clears a pending total at or below it and leaves one above it', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { plan: await plan(c, ON), use: 300 });
      const month = await monthOf(c);
      await open(c);
      const row = async () => {
        const [r] = await c.query(
          `select reported::float8 as reported, pending::float8 as pending,
                  pending_since is not null as since, pending_customer as customer
             from platform.meter_reports where tenant_id = $1::uuid and updated_at <> 'epoch'`,
          [id],
        );
        return r;
      };
      const settled = (n: number) => ({ reported: n, pending: null, since: false, customer: null });
      await claim(c, id, month, 100);
      const pending = { pending: 100, since: true, customer: 'cus_1' };
      await reported(c, id, month, 0);
      expect(await row()).toEqual({ reported: 0, ...pending });
      await reported(c, id, month, 60);
      expect(await row()).toEqual({ reported: 60, ...pending });
      await reported(c, id, month, 40);
      expect(await row()).toEqual({ reported: 60, ...pending });
      await reported(c, id, month, 100);
      expect(await row()).toEqual(settled(100));
      await reported(c, id, month, 90);
      expect(await row()).toEqual(settled(100));
      await claim(c, id, month, 150);
      await reported(c, id, month, 200);
      expect(await row()).toEqual(settled(200));
    });
  });
});

/** Waits until the backend `pid` waits for a lock (at most 10 s). */
async function waitsForLock(pid: number): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (let i = 0; i < 500; i += 1) {
      const [row] = await c.query(
        'select exists (select 1 from pg_locks where pid = $1::int and not granted) as waits',
        [pid],
      );
      if (row?.waits) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`backend ${pid} never waited for a lock`);
  });
}
const pidOf = async (c: SqlRunner): Promise<number> =>
  Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);

/** Deletes tenants and everything `committed` made for them, as `tenants.delete` does. */
async function deleteTenants(c: SqlRunner, ids: string[]): Promise<void> {
  for (const [table, column] of [
    ['auth.subscription', 'reference_id'],
    ['auth.organization', 'id'],
    ['platform.usage_daily', 'tenant_id'],
    ['platform.tenant_billing', 'tenant_id'],
    ['platform.tenant_overrides', 'tenant_id'],
    ['platform.meter_reports', 'tenant_id'],
    ['platform.tenants', 'id'],
  ]) {
    await c.query(`delete from ${table} where ${column} = any($1::uuid[])`, [ids]);
  }
}

interface Committed {
  ids: string[];
  plan: string;
  month: string;
}
/** `count` committed tenants, 50 tokens beyond their allowance, each with its open row. */
async function committed(count: number, fn: (t: Committed) => Promise<void>): Promise<void> {
  const own: string[] = [];
  let key = '';
  try {
    const month = await withConn('migrator', 'platform', async (c) => {
      const m = await monthOf(c);
      key = await plan(c, ON);
      await c.query('begin');
      for (let i = 0; i < count; i += 1) own.push(await tenant(c, { plan: key, use: 150 }));
      await c.query(
        `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, owed)
         select x, 'ai_tokens', $2::text::date, 100, $3, 50 from unnest($1::uuid[]) x`,
        [own, m, key],
      );
      await c.query('commit');
      return m;
    });
    await fn({ ids: own.slice().sort(), plan: key, month });
  } finally {
    await withConn('migrator', 'platform', async (c) => {
      await deleteTenants(c, own);
      await c.query('delete from platform.plans where key = $1', [key]);
    });
  }
}

/**
 * Runs `first` in an open transaction of one connection, starts `second` on another, waits until
 * that one waits for a lock, does `meanwhile`, commits the first and gives both answers.
 */
async function overlapping<A, B>(
  first: (c: SqlRunner) => Promise<A>,
  second: (c: SqlRunner) => Promise<B>,
  meanwhile: () => Promise<unknown> = async () => {},
  firstAs: 'client' | 'migrator' = 'client',
  secondAs: 'client' | 'migrator' = 'client',
  /** The rest of the first transaction, once the second waits. */
  then: (c: SqlRunner) => Promise<unknown> = async () => {},
): Promise<[A, B]> {
  return withConn(firstAs, 'platform', (one) =>
    withConn(secondAs, 'platform', async (two) => {
      const pid = await pidOf(two);
      await one.query('begin');
      const a = await first(one);
      const running = second(two);
      try {
        await waitsForLock(pid);
        await meanwhile();
        await then(one);
      } finally {
        await one.query('commit');
      }
      return [a, await running];
    }),
  );
}

/** Two connections, each in a transaction that is rolled back. */
const rolledBackPair = (fn: (one: SqlRunner, two: SqlRunner) => Promise<void>): Promise<void> =>
  rolledBack((one) => rolledBack((two) => fn(one, two)));

describe('two connections (0670)', () => {
  it('two claims at once with different totals and customers get the same answer', async () => {
    await committed(1, async ({ ids: [id = ''], month }) => {
      const answer = {
        reported: 0,
        pending: 50,
        customer_id: 'cus_a',
        stale: false,
        other_customer: false,
      };
      const both = await overlapping(
        (c) => claim(c, id, month, 50, 'cus_a'),
        (c) => claim(c, id, month, 75, 'cus_b'),
      );
      expect(both).toEqual([answer, answer]);
      // The same with many at once and no order given.
      await withConn('migrator', 'platform', async (c) => {
        await reported(c, id, month, 50);
        await use(c, id, 190);
      });
      const many = await Promise.all(
        [60, 61, 62, 63, 64, 65].map((total) =>
          withConn('client', 'platform', (c) => claim(c, id, month, total, `cus_${total}`)),
        ),
      );
      expect(new Set(many.map((m) => JSON.stringify(m))).size).toBe(1);
      expect(many[0]?.customer_id).toBe(`cus_${many[0]?.pending}`);
    });
  });

  it('a claim that waits for meter_reported starts from what it stored', async () => {
    await committed(1, async ({ ids: [id = ''], month }) => {
      await withConn('client', 'platform', (c) => claim(c, id, month, 50));
      await withConn('migrator', 'platform', (c) => use(c, id, 180));
      const [, answer] = await overlapping(
        (c) => reported(c, id, month, 50),
        (c) => claim(c, id, month, 80, 'cus_b'),
      );
      expect(answer).toEqual({
        reported: 50,
        pending: 80,
        customer_id: 'cus_b',
        stale: false,
        other_customer: true,
      });
    });
  });

  it('a claim that waits for a change of the allowance is decided by the new one', async () => {
    await committed(1, async ({ ids: [id = ''], month }) => {
      const [, answer] = await overlapping(
        (c) => override(c, id, { 'ai.tokens_month': 130 }),
        (c) => claim(c, id, month, 50),
        undefined,
        'migrator',
      );
      expect(answer).toMatchObject({ reported: 0, pending: 20 });
    });
  });

  it('meter_open waits for a claim that holds the row and leaves its pending total', async () => {
    await committed(1, async ({ ids: [id = ''], month }) => {
      // `meter_open` acts on every tenant: its transaction is rolled back.
      const [, row] = await withConn('client', 'platform', (one) =>
        withConn('migrator', 'platform', async (two) => {
          const pid = await pidOf(two);
          await one.query('begin');
          const claimed = await claim(one, id, month, 50, 'cus_a');
          // Only now: no `meter_open` may note it before the row is held.
          await withConn('migrator', 'platform', (c) => use(c, id, 190));
          await two.query('begin');
          const running = open(two);
          try {
            await waitsForLock(pid);
          } finally {
            await one.query('commit');
          }
          await running;
          const [after] = await stored(two, id);
          await two.query('rollback');
          return [claimed, after];
        }),
      );
      expect(row).toMatchObject({ allowance: 100, owed: 90, pending: 50, reported: 0 });
    });
  });

  it('two meter_open at once: the second waits for the first and reads only then', async () => {
    await committed(1, async ({ ids: [id = ''] }) => {
      await withConn('migrator', 'platform', (one) =>
        withConn('migrator', 'platform', async (two) => {
          const pid = await pidOf(two);
          await one.query('begin');
          await open(one);
          await two.query('begin');
          const running = open(two);
          try {
            await waitsForLock(pid);
            // Used while the second call waits. (A change of the limits would wait as well: below.)
            await withConn('migrator', 'platform', (c) =>
              c.query(
                `insert into platform.usage_daily (tenant_id, day, metric, value)
                 values ($1::uuid, date_trunc('month', now() at time zone 'utc')::date + 1,
                         'ai_tokens', 7)`,
                [id],
              ),
            );
          } finally {
            await one.query('rollback');
          }
          await running;
          expect(await stored(two, id)).toMatchObject([{ allowance: 100, owed: 57 }]);
          await two.query('rollback');
        }),
      );
    });
  });

  it('a change waits for a pass, and a pass for a change; each works with what the other left', async () => {
    await committed(1, async ({ ids: [id = ''] }) => {
      const noted = async () =>
        withConn('migrator', 'platform', async (c) => (await stored(c, id))[0]);
      // The pass first: the change is judged by the use of its own moment.
      await withConn('migrator', 'platform', (c) => use(c, id, 170));
      await overlapping(
        (c) => open(c),
        (c) => override(c, id, { 'ai.tokens_month': 1000 }),
        () => withConn('migrator', 'platform', (c) => use(c, id, 700)),
        'migrator',
        'migrator',
      );
      expect(await noted()).toMatchObject({ allowance: 1000, owed: 0 });
      // The change first: the pass does not note the limits that were there when it was called.
      await overlapping(
        (c) => override(c, id, { 'ai.tokens_month': 100 }),
        (c) => open(c),
        () => withConn('migrator', 'platform', (c) => use(c, id, 740)),
        'migrator',
      );
      expect(await noted()).toMatchObject({ allowance: 100, owed: 40 });
      // A change taken back leaves nothing behind.
      await rolledBack((c) => override(c, id, { 'ai.overage': 0 }));
      expect(await noted()).toMatchObject({ allowance: 100, owed: 40 });
    });
  });

  it('two changes of one tenant at once: the second is judged by what the first left', async () => {
    await committed(1, async ({ ids: [id = ''], plan: key }) => {
      const large = await withConn('migrator', 'platform', (c) =>
        plan(c, { ...ON, 'ai.tokens_month': 1000 }),
      );
      const to = (c: SqlRunner, planKey: string) =>
        c.query('select platform_api.tenant_set_plan($1::uuid, $2)', [id, planKey]);
      try {
        await overlapping(
          (c) => to(c, large),
          (c) => to(c, key),
          () => withConn('migrator', 'platform', (c) => use(c, id, 900)),
        );
        const [row] = await withConn('migrator', 'platform', (c) => stored(c, id));
        expect(row).toMatchObject({ allowance: 100, plan_key: key, owed: 0 });
      } finally {
        await withConn('migrator', 'platform', async (c) => {
          await setPlan(c, id, key);
          await c.query('delete from platform.plans where key = $1', [large]);
        });
      }
    });
  });

  it('a change without overage does not wait for a pass and makes no row', async () => {
    await rolledBackPair(async (one, two) => {
      const [off, other] = [
        await plan(two, { 'ai.tokens_month': 100 }),
        await plan(two, { 'ai.tokens_month': 500 }),
      ];
      const id = await tenant(two, { plan: off, use: 900 });
      await open(one);
      await two.query(`set local lock_timeout = '1s'`);
      await setPlan(two, id, other);
      await override(two, id, { 'ai.tokens_month': 50 });
      expect(await stored(two, id)).toEqual([]);
      // With overage it does wait.
      expect(await failureOf(override(two, id, ON))).toMatch(/lock timeout/);
    });
  });

  it('a tenant put on a plan whose limit is being changed: neither waits for the other for ever', async () => {
    await committed(2, async ({ ids: [id = '', there = ''], plan: key }) => {
      const other = await withConn('migrator', 'platform', (c) => plan(c, ON));
      try {
        // A tenant is on it already, so the change of its limit is noted, under the lock of the meter.
        await withConn('migrator', 'platform', (c) => setPlan(c, there, other));
        await overlapping(
          // As `plans.setLimit` of the staff server: the plan's row is locked, then changed.
          (c) => c.query('select 1 from platform.plans where key = $1 for update', [other]),
          (c) => setPlan(c, id, other),
          undefined,
          'migrator',
          'migrator',
          (c) =>
            c.query(
              `update platform.plans set limits = limits || '{"ai.tokens_month": 40}' where key = $1`,
              [other],
            ),
        );
        const [row] = await withConn('migrator', 'platform', (c) => stored(c, id));
        expect(row).toMatchObject({ allowance: 40, plan_key: other, owed: 50 });
      } finally {
        await withConn('migrator', 'platform', async (c) => {
          for (const each of [id, there]) await setPlan(c, each, key);
          await c.query('delete from platform.plans where key = $1', [other]);
        });
      }
    });
  });

  it('two writers of one billing row or subscription, the one an insert that meets the row: neither waits for the other for ever', async () => {
    await committed(1, async ({ ids: [id = ''] }) => {
      const save = (c: SqlRunner, status: string) =>
        c.query('select platform_api.auth_subscription_save($1::text::jsonb)', [
          JSON.stringify({
            id: uuid(),
            plan: 'standard',
            reference_id: id,
            stripe_subscription_id: subOf(id),
            stripe_customer_id: `cus_${id}`,
            status,
          }),
        ]);
      const ways: [string, (c: SqlRunner) => Promise<unknown>, string][] = [
        [
          'platform.tenant_billing where tenant_id',
          (c) => c.query('select platform_api.billing_set_past_due($1::uuid, now())', [id]),
          `update platform.tenant_billing set trial_ends_at = now() + interval '1 day'
            where tenant_id = $1::uuid`,
        ],
        [
          'auth.subscription where reference_id',
          (c) => save(c, 'past_due'),
          `update auth.subscription set status = 'trialing' where reference_id = $1::uuid`,
        ],
      ];
      for (const [row, insert, update] of ways) {
        await overlapping(
          (c) => c.query(`select 1 from ${row} = $1::uuid for update`, [id]),
          insert,
          undefined,
          'migrator',
          'client',
          (c) => c.query(update, [id]),
        );
      }
      const [row] = await withConn('migrator', 'platform', (c) => stored(c, id));
      expect(row).toMatchObject({ allowance: 100, owed: 50 });
    });
  });

  it('a tenant deleted between two meter_due calls does not fail the second and is gone from it', async () => {
    await committed(3, async ({ ids }) => {
      const [a = '', b = '', third = ''] = ids;
      await withConn('client', 'platform', async (c) => {
        expect((await due(c, ids)).map((r) => r.tenantId)).toEqual([a, b, third]);
        await withConn('migrator', 'platform', (m) => deleteTenants(m, [b]));
        expect((await due(c, ids)).map((r) => r.tenantId)).toEqual([a, third]);
        // Also as the start of the next page.
        expect((await due(c, ids, BIG, b)).map((r) => r.tenantId)).toEqual([third]);
      });
    });
  });

  it('a row left without its tenant is never due', async () => {
    await committed(1, async ({ ids: [id = ''], plan: key, month }) => {
      await rolledBack(async (c) => {
        await deleteTenants(c, [id]);
        await c.query(
          `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key)
           values ($1::uuid, 'ai_tokens', $2::text::date, 1, $3)`,
          [id, month, key],
        );
        await use(c, await tenant(c, { plan: key }), 1);
        expect(await due(c, [id])).toEqual([]);
      });
    });
  });

  /**
   * Begins a transaction that holds the lock of `meter_note` and all of `tenant_overrides`. The deletion
   * needs the first while it holds the second. Other work goes on at the same time: `meter_open` holds the
   * first and reads the table, a writer of an override holds the table and asks for the first. So it
   * never waits for one while it holds the other. No code of the product locks this whole table.
   */
  async function holdOverrides(c: SqlRunner): Promise<void> {
    for (let i = 0; i < 500; i += 1) {
      await c.query('begin');
      await c.query(`set local lock_timeout = '10s'`);
      await c.query(
        `select pg_advisory_xact_lock(hashtextextended('platform.meter_reports:open', 0))`,
      );
      try {
        await c.query('lock table platform.tenant_overrides in access exclusive mode nowait');
        return;
      } catch (error) {
        await c.query('rollback');
        if ((error as { code?: string }).code !== '55P03') throw error;
        await new Promise((r) => setTimeout(r, 10));
      }
    }
    throw new Error('platform.tenant_overrides was never free');
  }

  it('tenants deleted and committed while meter_due waits inside billing_state do not fail it', async () => {
    await committed(3, async ({ ids, month }) => {
      const gone = ids.slice(0, 2);
      await withConn('migrator', 'platform', (deleter) =>
        withConn('client', 'platform', async (reader) => {
          const pid = await pidOf(reader);
          // Read by `billing_state` only, not by `meter_due`'s own query.
          await holdOverrides(deleter);
          await deleteTenants(deleter, gone);
          const running = due(reader, ids).then(
            (rows) => ({ rows, error: null as string | null }),
            (e: { message?: string }) => ({ rows: [] as Due[], error: String(e.message ?? e) }),
          );
          try {
            await waitsForLock(pid);
          } finally {
            await deleter.query('commit');
          }
          const out = await running;
          expect(out.error).toBeNull();
          // It read the snapshot of its start; the claim then finds no row of a deleted tenant.
          expect(out.rows.map((r) => r.tenantId)).toEqual(ids);
          expect(await claim(reader, String(gone[0]), month, 50)).toBeNull();
          expect((await due(reader, ids)).map((r) => r.tenantId)).toEqual(ids.slice(2));
        }),
      );
    });
  });
});

describe('through platformApi() (0670)', () => {
  it('the five methods, as erp_client: numbers as numbers, the month as YYYY-MM-DD, the errors as PlatformApiError', async () => {
    await committed(2, async ({ ids, plan: key, month }) => {
      const pa = platformApi('client');
      const [a = '', b = ''] = ids;
      const code = (p: Promise<unknown>) =>
        p.then(
          () => 'resolved',
          (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
        );
      const mine = async (after?: string | null) =>
        (await pa.meter_due(BIG, after)).filter((r) => ids.includes(r.tenantId));
      await pa.meter_open();
      const row = (id: string): MeterDue => ({
        tenantId: id,
        metric: 'ai_tokens',
        month,
        used: 150,
        allowance: 100,
        owed: 50,
        reported: 0,
        pending: null,
        planKey: key,
        live: true,
        itemKnown: false,
        customerId: `cus_${id}`,
        subscriptionId: subOf(id),
      });
      expect(await mine()).toEqual([row(a), row(b)]);
      expect(await mine(null)).toEqual([row(a), row(b)]);
      expect(await mine(a)).toEqual([row(b)]);
      await pa.meter_item_noted(a, 'ai_tokens', month, `${subOf(a)}:${key}`);
      const pending = {
        reported: 0,
        pending: 50,
        customerId: `cus_${a}`,
        stale: false,
        otherCustomer: false,
      };
      expect(await pa.meter_claim(a, 'ai_tokens', month, 50, `cus_${a}`)).toEqual(pending);
      expect(await pa.meter_claim(a, 'ai_tokens', month, 99, 'cus_other')).toEqual(pending);
      expect((await mine())[0]).toEqual({ ...row(a), pending: 50, itemKnown: true });
      await pa.meter_reported(a, 'ai_tokens', month, 50);
      expect(await pa.meter_claim(a, 'ai_tokens', month, 50, `cus_${a}`)).toEqual({
        reported: 50,
        pending: null,
        customerId: null,
        stale: false,
        otherCustomer: false,
      });
      expect((await mine()).map((r) => r.tenantId)).toEqual([b]);
      expect(await pa.meter_claim(uuid(), 'ai_tokens', month, 50, 'cus')).toBeNull();
      expect(await code(pa.meter_due(-1))).toBe('INVALID_LIMIT');
      expect(await pa.meter_due(0)).toEqual([]);
      expect(await pa.meter_claim(a, 'ai_tokens', '2020-01-01', 5, 'cus')).toBeNull();
      expect(await code(pa.meter_claim(a, 'ai_tokens', '2020-01-02', 5, 'cus'))).toBe(
        'INVALID_METER',
      );
    });
  });
});

describe('0670 grants and settings', () => {
  it('the helpers and the function of the triggers are executable by no app role', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
                has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin
           from pg_proc p
          where p.oid in ('platform.meter_allowance(jsonb)'::regprocedure,
                          'platform.meter_note(uuid[])'::regprocedure,
                          'platform_api.meter_limits_changed()'::regprocedure)
          order by 1`,
      ),
    );
    expect(rows).toEqual(
      ['meter_allowance', 'meter_limits_changed', 'meter_note'].map((name) => ({
        name,
        client: false,
        admin: false,
      })),
    );
  });

  it('the triggers stand on every table the limits and the trial are read from, before and after a change', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select t.tgrelid::regclass::text as on_table, t.tgname::text as name, t.tgenabled::text as enabled
           from pg_trigger t where t.tgfoid = 'platform_api.meter_limits_changed()'::regprocedure
          order by 1, 2`,
      ),
    );
    expect(rows).toEqual(
      [
        'auth.subscription',
        'platform.plans',
        'platform.tenant_billing',
        'platform.tenant_overrides',
        'platform.tenants',
      ].flatMap((on_table) =>
        ['meter_note_after', 'meter_note_before'].map((name) => ({ on_table, name, enabled: 'O' })),
      ),
    );
  });

  it('every function is security definer with pg_temp last, executable by the two app roles only; the table by no client', async () => {
    const names = [
      'meter_claim',
      'meter_due',
      'meter_item_noted',
      'meter_open',
      'meter_reported',
      'meter_subscribed',
    ];
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prosecdef as definer,
                replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
                has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
                has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
                has_function_privilege('public', p.oid, 'EXECUTE') as public
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname = any($1::text[])
          order by 1`,
        [names],
      ),
    );
    expect(rows).toEqual(
      names.map((name) => ({
        name,
        definer: true,
        config: 'search_path=pg_catalog,platform,pg_temp',
        client: true,
        admin: true,
        public: false,
      })),
    );
    const [table] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select has_table_privilege('erp_client', 'platform.meter_reports',
                  'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as client`,
      ),
    );
    expect(table).toEqual({ client: false });
  });
});

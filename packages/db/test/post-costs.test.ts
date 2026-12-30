// The ceiling of what posting costs the owner's company (TPO1S04b, migration 5804,
// docs/design/part-58.md sections 4 and 8 "Costs"): one ceiling for all tenants together, per purpose
// and month. Two callers never pass it together, a lost answer never lowers what is booked, and the
// month is the one after the last wait. The whole test database shares the ceiling, so this file holds
// the lock of post-costs-lock.ts; of the ledger it deletes the rows of its own tenants only.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type DbRole,
  PlatformApiError,
  type PostCostPurpose,
  type SqlRunner,
} from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';
import { withPostCosts } from './post-costs-lock.ts';

const CHECK = '23514';
const DENIED = '42501';
const INPUT = 'POST_COST_INPUT';
const TAKEN = 'POST_COST_TAKEN';
const TABLES = ['post_cost_limits', 'post_costs'];
const BEGIN = 'select platform_api.post_cost_begin($1::uuid, $2::uuid, $3::text, $4::bigint) as id';
const END = 'select platform_api.post_cost_end($1::uuid, $2::uuid, $3::bigint) as settled';
/** The lock of a purpose, in the words of the migration; staff's change (TPO1S10) takes it too. */
const LOCK = `select pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('platform.post_costs:' || $1::text, 0))`;

const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
/** An int8, which arrives as text. */
const whole = (value: unknown): number => {
  const n = Number(value);
  if (value === null || !Number.isSafeInteger(n)) throw new Error(`no whole number: ${value}`);
  return n;
};

const made: string[] = [];
async function tenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  return tenantId;
}

let release: (() => Promise<void>) | undefined;
let a = '';
let b = '';
beforeAll(async () => {
  release = await withPostCosts();
  [a, b] = [await tenant(), await tenant()];
}, 120_000);
beforeEach(() => sql('delete from platform.post_cost_limits'));
afterAll(async () => {
  try {
    await sql('delete from platform.post_costs where tenant_id = any($1::uuid[])', [made]);
  } finally {
    await release?.();
  }
});

/** The first day of the UTC month `months` after the one now. */
const monthOf = (months = 0, now = new Date()): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, 1))
    .toISOString()
    .slice(0, 10);
/** Writes the row of a month; without `at` with the time of now. */
const setCeiling = (
  ceiling: number | null,
  over: { purpose?: string; month?: string; used?: number; rev?: number; setBy?: string } = {},
) =>
  sql(
    `insert into platform.post_cost_limits
       (purpose, month, ceiling_micro_usd, used_micro_usd, rev, set_by)
     values ($1, $2::date, $3::bigint, $4::bigint, $5::bigint, $6::uuid)
     on conflict (purpose, month) do update
       set ceiling_micro_usd = excluded.ceiling_micro_usd, used_micro_usd = excluded.used_micro_usd`,
    [
      over.purpose ?? 'x',
      over.month ?? monthOf(),
      ceiling,
      over.used ?? 0,
      over.rev ?? 1,
      over.setBy ?? newId(),
    ],
  );
interface Limit {
  month: string;
  ceiling: number | null;
  used: number;
  rev: number;
}
/** The rows of a purpose, the oldest month first. */
async function limits(purpose = 'x', c?: SqlRunner): Promise<Limit[]> {
  const text = `select month::text as month, ceiling_micro_usd as ceiling, used_micro_usd as used, rev
                  from platform.post_cost_limits where purpose = $1 order by post_cost_limits.month`;
  const rows = await (c ? c.query(text, [purpose]) : sql(text, [purpose]));
  return rows.map((r) => ({
    month: String(r.month),
    ceiling: r.ceiling === null ? null : whole(r.ceiling),
    used: whole(r.used),
    rev: whole(r.rev),
  }));
}
/** What is used of a purpose in a month; fails when the month has no row. */
const used = async (purpose = 'x', month = monthOf()): Promise<number> =>
  whole((await limits(purpose)).find((l) => l.month === month)?.used ?? null);
/** A row of the ledger, its times in micro-seconds. */
async function entry(id: string, c?: SqlRunner) {
  const text = `select purpose, month::text as month, tenant_id, reserved_micro_usd as reserved,
                       cost_micro_usd as cost, excess_micro_usd as excess,
                       (extract(epoch from at) * 1000000)::float8 as at,
                       (extract(epoch from ended_at) * 1000000)::float8 as ended
                  from platform.post_costs where id = $1::uuid`;
  const [r] = await (c ? c.query(text, [id]) : sql(text, [id]));
  if (!r) return null;
  return {
    purpose: r.purpose,
    month: r.month,
    tenantId: r.tenant_id,
    reserved: whole(r.reserved),
    cost: r.cost === null ? null : whole(r.cost),
    excess: whole(r.excess),
    at: Number(r.at),
    ended: r.ended === null ? null : Number(r.ended),
  };
}

const begin = (
  amount: number,
  over: { id?: string; tenantId?: string; purpose?: PostCostPurpose } = {},
) => pa().post_cost_begin(over.id ?? newId(), over.tenantId ?? a, over.purpose ?? 'x', amount);
const end = (id: string, amount: number, tenantId = a) => pa().post_cost_end(id, tenantId, amount);
/** A reservation that must be booked; answers its id. */
async function booked(amount: number, over: Parameters<typeof begin>[1] = {}): Promise<string> {
  const id = over.id ?? newId();
  expect(await begin(amount, { ...over, id })).toBe(id);
  return id;
}

const pidOf = async (c: SqlRunner) =>
  (await c.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid as number;
/**
 * Waits until one connection of `role` waits for a lock that `pid` holds. Asked as that role: a role
 * reads what its own connections wait for, not those of another.
 */
const waitedFor = (pid: number, role: DbRole = 'client') =>
  expect
    .poll(
      () =>
        sql(
          `select wait_event_type as t from pg_stat_activity
            where $1::int = any(pg_blocking_pids(pid))`,
          [pid],
          role,
        ),
      { timeout: 10_000, interval: 20 },
    )
    .toEqual([{ t: 'Lock' }]);
/** The micro-seconds of the database's clock. */
const clock = async (c: SqlRunner): Promise<number> =>
  Number(
    (await c.query('select (extract(epoch from clock_timestamp()) * 1000000)::float8 as now'))[0]
      ?.now,
  );
/**
 * Holds what `hold` locks in an open transaction, starts `call`, sees it wait, and ends the
 * transaction. Answers what the call came to and the time right before it could go on.
 */
async function whileHeld<T>(
  hold: (c: SqlRunner) => Promise<unknown>,
  call: () => Promise<T>,
  how: 'commit' | 'rollback',
  role: DbRole = 'migrator',
): Promise<{ answer: T; released: number }> {
  let waiting: Promise<T> | undefined;
  const released = await withConn(role, 'platform', async (c) => {
    await c.query('begin');
    await hold(c);
    waiting = call();
    waiting.catch(() => {});
    await waitedFor(await pidOf(c));
    const now = await clock(c);
    await c.query(how);
    return now;
  });
  return { answer: await (waiting as Promise<T>), released };
}
const beginOn = (c: SqlRunner, id: string, tenantId: string, amount: number, purpose = 'x') =>
  c.query(BEGIN, [id, tenantId, purpose, amount]);

/** Staff's change of the ceiling of the month now, as `posts.costs.set` makes it (TPO1S10). */
async function staffSets(c: SqlRunner, ceiling: number, month = monthOf()): Promise<void> {
  await c.query(LOCK, ['x']);
  await c.query(
    `insert into platform.post_cost_limits
       (purpose, month, ceiling_micro_usd, used_micro_usd, rev, set_by, at)
     select purpose, $1::date, ceiling_micro_usd, 0, rev, set_by, at from platform.post_cost_limits
      where purpose = 'x' and month < $1::date order by month desc limit 1
     on conflict (purpose, month) do nothing`,
    [month],
  );
  await c.query(
    `update platform.post_cost_limits set ceiling_micro_usd = $2::bigint, rev = rev + 1
      where purpose = 'x' and month = $1::date`,
    [month, ceiling],
  );
}

describe('the rights and the tables', () => {
  it('both functions are security definer with pg_temp last, granted to erp_client alone; nobody may call post_month', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              array(select a.grantee::regrole::text from aclexplode(p.proacl) a
                     where a.grantee <> p.proowner order by 1) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('platform', 'platform_api') and p.proname like 'post\\_%'
          and p.proname in ('post_month', 'post_cost_begin', 'post_cost_end')
        order by 1`,
    );
    const same = {
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog, platform, pg_temp',
    };
    expect(rows).toEqual([
      { name: 'post_cost_begin', definer: true, volatile: 'v', grantees: ['erp_client'], ...same },
      { name: 'post_cost_end', definer: true, volatile: 'v', grantees: ['erp_client'], ...same },
      { name: 'post_month', definer: false, volatile: 'i', grantees: [], ...same },
    ]);
  });

  it('erp_admin gets 42501 for each function, and so does erp_client for post_month', async () => {
    expect(await failure(pa('admin').post_cost_begin(newId(), a, 'x', 1))).toBe(DENIED);
    expect(await failure(pa('admin').post_cost_end(newId(), a, 1))).toBe(DENIED);
    for (const role of ['admin', 'client'] as const) {
      expect(await failure(sql('select platform.post_month(now())', [], role))).toBe(DENIED);
    }
  });

  it.each(TABLES)('erp_client gets 42501 for the four verbs on platform.%s', async (table) => {
    for (const text of [
      `select 1 from platform.${table}`,
      `insert into platform.${table} default values`,
      `update platform.${table} set at = now()`,
      `delete from platform.${table}`,
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe(DENIED);
    }
  });

  it('erp_admin reads and changes the ceiling and the ledger', async () => {
    await setCeiling(100);
    const id = await booked(60);
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      await staffSets(c, 50);
      await c.query('commit');
      expect(await limits('x', c)).toEqual([{ month: monthOf(), ceiling: 50, used: 60, rev: 2 }]);
      const drop = 'delete from platform.post_costs where id = $1::uuid returning id';
      expect(await c.query(drop, [id])).toEqual([{ id }]);
    });
    // Below what is used: nothing more, and what is used stays.
    expect(await begin(1)).toBeNull();
    expect(await used()).toBe(60);
  });

  it('the tables refuse a wrong purpose, a day inside a month, an amount below 0 or too large, and half a settlement', async () => {
    const limit = `insert into platform.post_cost_limits
      (purpose, month, ceiling_micro_usd, used_micro_usd, rev, set_by)
      values ($1, $2::date, $3::bigint, $4::bigint, $5::bigint, $6::uuid)`;
    const cost = `insert into platform.post_costs
      (id, purpose, month, tenant_id, reserved_micro_usd, cost_micro_usd, excess_micro_usd, at, ended_at)
      values ($1::uuid, $2, $3::date, $4::uuid, $5::bigint, $6::bigint, $7::bigint, now(), $8::timestamptz)`;
    const day = '2020-01-01';
    const over = '9007199254740992';
    for (const [why, args] of Object.entries({
      purpose: ['k1', day, 1, 0, 1],
      day: ['x', '2020-01-02', 1, 0, 1],
      'ceiling below 0': ['x', day, -1, 0, 1],
      'ceiling 2^53': ['x', day, over, 0, 1],
      'used below 0': ['x', day, 1, -1, 1],
      'used 2^53': ['x', day, 1, over, 1],
      'rev 0': ['x', day, 1, 0, 0],
      'rev 2^53': ['x', day, 1, 0, over],
    })) {
      expect(await failure(sql(limit, [...args, newId()])), why).toBe(CHECK);
    }
    const now = '2020-01-02T00:00:00Z';
    for (const [why, args] of Object.entries({
      purpose: ['k1', day, a, 1, null, 0, null],
      day: ['x', '2020-01-02', a, 1, null, 0, null],
      'nothing reserved': ['x', day, a, 0, null, 0, null],
      'too much reserved': ['x', day, a, 1_000_000_001, null, 0, null],
      'cost below 0': ['x', day, a, 1, -1, 0, now],
      'cost too large': ['x', day, a, 1, 1_000_000_000_001, 1_000_000_000_000, now],
      'a cost without its time': ['x', day, a, 1, 1, 0, null],
      'a time without its cost': ['x', day, a, 1, null, 0, now],
      'a wrong excess': ['x', day, a, 60, 90, 0, now],
      'an excess of nothing': ['x', day, a, 60, null, 1, null],
    })) {
      expect(await failure(sql(cost, [newId(), ...args])), why).toBe(CHECK);
    }
  });
});

describe('the month', () => {
  it.each([null, 'Pacific/Kiritimati', 'Etc/GMT+12'])(
    'is the UTC month, with %s as the zone of the session',
    async (zone) => {
      const id = newId();
      await setCeiling(100);
      await withConn('migrator', 'platform', async (c) => {
        if (zone) await c.query(`select set_config('TimeZone', $1, false)`, [zone]);
        const month = async (at: string) =>
          (await c.query('select platform.post_month($1::timestamptz)::text as m', [at]))[0]?.m;
        expect(await month('2026-12-31T23:59:59.999Z')).toBe('2026-12-01');
        expect(await month('2027-01-01T00:00:00Z')).toBe('2027-01-01');
        expect(await month('2028-02-29T12:00:00Z')).toBe('2028-02-01');
        expect(await beginOn(c, id, a, 10)).toEqual([{ id }]);
      });
      expect(await entry(id)).toMatchObject({ month: monthOf() });
      expect(await limits()).toHaveLength(1);
    },
  );

  // In the transaction of the waiting connection alone, `post_month` answers December of 2099 while
  // the other one holds a lock that stands for "before midnight", then January. So the month turns
  // while the call waits; what it came to is read before everything is undone.
  const [DECEMBER, JANUARY] = ['2099-12-01', '2100-01-01'];
  const BEFORE_MIDNIGHT = '5804000002';
  async function overMidnight(
    call: { id: string; amount: number },
    hold: (c: SqlRunner) => Promise<unknown>,
    how: 'commit' | 'rollback',
  ) {
    return withConn('migrator', 'platform', (waiter) =>
      withConn('migrator', 'platform', async (holder) => {
        await holder.query('begin');
        await holder.query('select pg_advisory_lock($1::int8)', [BEFORE_MIDNIGHT]);
        await waiter.query('begin');
        await waiter.query(
          `create or replace function platform.post_month(p_at pg_catalog.timestamptz)
             returns pg_catalog.date language sql volatile
             set search_path = pg_catalog, platform, pg_temp
             as $fn$
               select case when exists (
                 select 1 from pg_catalog.pg_locks l
                  where l.locktype = 'advisory' and l.pid = ${await pidOf(holder)}
                    and (l.classid::pg_catalog.int8 << 32) + l.objid::pg_catalog.int8 = ${BEFORE_MIDNIGHT}
               ) then '${DECEMBER}'::pg_catalog.date else '${JANUARY}'::pg_catalog.date end
             $fn$`,
        );
        const month = 'select platform.post_month(now())::text as m';
        expect(await waiter.query(month)).toEqual([{ m: DECEMBER }]);
        await hold(holder);
        const waiting = beginOn(waiter, call.id, a, call.amount);
        waiting.catch(() => {});
        await waitedFor(await pidOf(holder), 'migrator');
        await holder.query('select pg_advisory_unlock($1::int8)', [BEFORE_MIDNIGHT]);
        const released = await clock(holder);
        await holder.query(how);
        const [row] = await waiting;
        const came = {
          answer: row?.id,
          released,
          entry: await entry(call.id, waiter),
          limits: (await limits('x', waiter)).filter((l) => l.month >= DECEMBER),
        };
        await waiter.query('rollback');
        return came;
      }),
    );
  }

  it.each([
    ['the lock of the purpose', (c: SqlRunner) => c.query(LOCK, ['x']), 'commit' as const],
    [
      'the row of December',
      (c: SqlRunner) =>
        c.query('select 1 from platform.post_cost_limits where month = $1::date for update', [
          DECEMBER,
        ]),
      'commit' as const,
    ],
    [
      'the same id for the other purpose, which is undone',
      (c: SqlRunner, id: string) => beginOn(c, id, b, 40, 'pictures'),
      'rollback' as const,
    ],
    [
      'the row of the ledger with its id, which is deleted',
      (c: SqlRunner, id: string) =>
        c.query('delete from platform.post_costs where id = $1::uuid', [id]),
      'commit' as const,
    ],
  ])(
    'a begin that waits over midnight for %s counts in January, with a time from after the wait',
    async (what, hold, how) => {
      await setCeiling(100, { month: DECEMBER, used: 90, rev: 7 });
      await setCeiling(100, { purpose: 'pictures' });
      const id = newId();
      if (what.includes('ledger')) {
        await sql(
          `insert into platform.post_costs (id, purpose, month, tenant_id, reserved_micro_usd, at)
         values ($1::uuid, 'x', '2020-01-01', $2::uuid, 60, now())`,
          [id, b],
        );
      }
      const came = await overMidnight({ id, amount: 60 }, (c) => hold(c, id), how);
      expect(came.answer).toBe(id);
      expect(came.entry).toMatchObject({ month: JANUARY, purpose: 'x', tenantId: a, reserved: 60 });
      expect(came.entry?.at).toBeGreaterThan(came.released);
      expect(came.limits).toEqual([
        { month: DECEMBER, ceiling: 100, used: 90, rev: 7 },
        { month: JANUARY, ceiling: 100, used: 60, rev: 7 },
      ]);
    },
  );

  it('a 0 that staff set in the last moment of December holds in January', async () => {
    await setCeiling(100, { month: DECEMBER, rev: 7 });
    const id = newId();
    const came = await overMidnight({ id, amount: 1 }, (c) => staffSets(c, 0, DECEMBER), 'commit');
    expect(came).toMatchObject({ answer: null, entry: null });
    expect(came.limits).toEqual([
      { month: DECEMBER, ceiling: 0, used: 0, rev: 8 },
      { month: JANUARY, ceiling: 0, used: 0, rev: 8 },
    ]);
  });

  it('the first begin of a month carries on the ceiling, its rev and who set it, with nothing used', async () => {
    const setBy = newId();
    await setCeiling(7, { month: monthOf(-3), used: 7, rev: 2 });
    await setCeiling(100, { month: monthOf(-2), used: 95, rev: 5, setBy });
    await setCeiling(1, { month: monthOf(1), rev: 9 });
    await setCeiling(1, { month: monthOf(-1), purpose: 'pictures' });
    await booked(100);
    expect(await limits()).toEqual([
      { month: monthOf(-3), ceiling: 7, used: 7, rev: 2 },
      { month: monthOf(-2), ceiling: 100, used: 95, rev: 5 },
      { month: monthOf(), ceiling: 100, used: 100, rev: 5 },
      { month: monthOf(1), ceiling: 1, used: 0, rev: 9 },
    ]);
    const [row] = await sql(
      `select n.set_by, n.at = o.at as same_time
         from platform.post_cost_limits n join platform.post_cost_limits o using (purpose)
        where purpose = 'x' and n.month = $1::date and o.month = $2::date`,
      [monthOf(), monthOf(-2)],
    );
    expect(row).toEqual({ set_by: setBy, same_time: true });
  });

  it('staff set 0 while only the row of last month is there: a begin waits, then gets nothing', async () => {
    await setCeiling(100, { month: monthOf(-1), used: 40, rev: 3 });
    const { answer } = await whileHeld(
      (c) => staffSets(c, 0),
      () => begin(10),
      'commit',
      'admin',
    );
    expect(answer).toBeNull();
    expect(await limits()).toEqual([
      { month: monthOf(-1), ceiling: 100, used: 40, rev: 3 },
      { month: monthOf(), ceiling: 0, used: 0, rev: 4 },
    ]);
  });
});

describe('the ceiling', () => {
  it('without a row, with null and with 0 every begin gets nothing', async () => {
    expect(await begin(1)).toBeNull();
    expect(await limits()).toEqual([]);
    for (const ceiling of [null, 0]) {
      await setCeiling(ceiling);
      const id = newId();
      expect(await begin(1, { id })).toBeNull();
      expect(await entry(id)).toBeNull();
      expect(await used()).toBe(0);
    }
  });

  it('what is just left passes, one more does not; each purpose has its own', async () => {
    await setCeiling(100_000);
    await setCeiling(50, { purpose: 'pictures' });
    const id = await booked(60_000);
    expect(await entry(id)).toMatchObject({
      purpose: 'x',
      month: monthOf(),
      tenantId: a,
      reserved: 60_000,
      cost: null,
      excess: 0,
      ended: null,
    });
    expect(await begin(40_001, { tenantId: b })).toBeNull();
    await booked(40_000, { tenantId: b });
    expect(await begin(1)).toBeNull();
    expect(await used()).toBe(100_000);
    await booked(50, { purpose: 'pictures' });
    expect(await begin(1, { purpose: 'pictures' })).toBeNull();
    expect(await used('pictures')).toBe(50);
  });

  it.each([
    ['commit', null, 60_000],
    ['rollback', 'id', 60_000],
  ] as const)(
    'a second begin waits for the first and decides after its %s',
    async (how, expected, sum) => {
      await setCeiling(100_000);
      const [first, second] = [newId(), newId()];
      const { answer, released } = await whileHeld(
        (c) => beginOn(c, first, a, 60_000),
        () => begin(60_000, { id: second, tenantId: b }),
        how,
      );
      expect(answer).toBe(expected === null ? null : second);
      expect(await used()).toBe(sum);
      const row = await entry(second);
      if (expected === null) expect(row).toBeNull();
      else expect(row?.at).toBeGreaterThan(released);
    },
  );

  it('50 callers of 15,000 at once under 120,000: exactly 8 ids', async () => {
    await setCeiling(120_000);
    // Twenty connections, all waiting for the same lock before the first of them decides.
    const lanes = Array.from({ length: 20 }, (_, i) =>
      Array.from({ length: i < 10 ? 3 : 2 }, () => newId()),
    );
    let answers: Promise<unknown[][]> | undefined;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(LOCK, ['x']);
      answers = Promise.all(
        lanes.map((ids, i) =>
          withConn('client', 'platform', async (own) => {
            const got: unknown[] = [];
            for (const id of ids) {
              got.push((await beginOn(own, id, i % 2 ? a : b, 15_000))[0]?.id);
            }
            return got;
          }),
        ),
      );
      answers.catch(() => {});
      await expect
        .poll(
          async () =>
            (
              await sql(
                `select 1 from pg_locks where locktype = 'advisory' and not granted
                    and (classid, objid) in (select classid, objid from pg_locks
                                              where locktype = 'advisory' and granted and pid = $1::int)`,
                [await pidOf(c)],
              )
            ).length,
          { timeout: 20_000, interval: 20 },
        )
        .toBe(20);
      await c.query('commit');
    });
    const all = ((await answers) ?? []).flat();
    expect(all).toHaveLength(50);
    const ids = all.filter((id) => id !== null);
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
    expect(await used()).toBe(120_000);
    const [row] = await sql(
      `select count(*)::int as n from platform.post_costs where id = any($1::uuid[])`,
      [lanes.flat()],
    );
    expect(row?.n).toBe(8);
  });

  it('a tenant that used all of it is deleted: its rows are gone, the ceiling stays used', async () => {
    await setCeiling(100);
    const gone = await tenant();
    const [open, settled] = [
      await booked(60, { tenantId: gone }),
      await booked(40, { tenantId: gone }),
    ];
    expect(await end(settled, 40, gone)).toBe(true);
    // As `deleteTenant` does it: the tenant's own row, then what names it. An end waits for it.
    const { answer } = await whileHeld(
      async (c) => {
        await c.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [gone]);
        await c.query('delete from platform.tenants where id = $1::uuid', [gone]);
        await c.query('delete from platform.post_costs where tenant_id = $1::uuid', [gone]);
      },
      () => failure(end(open, 0, gone)),
      'commit',
    );
    expect(answer).toBe('TENANT_NOT_FOUND');
    expect([await entry(open), await entry(settled)]).toEqual([null, null]);
    expect(await used()).toBe(100);
    expect(await begin(1, { tenantId: b })).toBeNull();
    expect(await failure(begin(1, { tenantId: gone }))).toBe('TENANT_NOT_FOUND');
  });

  it('a begin and an end under way hold off the deletion of the tenant, and nothing weaker', async () => {
    await setCeiling(100);
    const id = await booked(10);
    for (const [text, params] of [
      [BEGIN, [newId(), a, 'x', 10]],
      [END, [id, a, 10]],
    ] as const) {
      await withConn('client', 'platform', async (c) => {
        await c.query('begin');
        await c.query(text, params);
        const lock = 'select 1 from platform.tenants where id = $1::uuid for';
        expect(await failure(sql(`${lock} update nowait`, [a]))).toBe('55P03');
        expect(await failure(sql(`${lock} no key update nowait`, [a]))).toBe('resolved');
        await c.query('rollback');
      });
    }
  });
});

describe('the same call again', () => {
  it('answers the same id and counts once while it is not settled, also when nothing is left', async () => {
    await setCeiling(60);
    const id = await booked(60);
    expect(await begin(60, { id })).toBe(id);
    await setCeiling(0, { used: 60 });
    expect(await begin(60, { id })).toBe(id);
    expect(await used()).toBe(60);
  });

  it.each(['commit', 'rollback'] as const)(
    'two at once count once, the first ends with a %s',
    async (how) => {
      await setCeiling(1000);
      const id = newId();
      const { answer } = await whileHeld(
        (c) => beginOn(c, id, a, 60),
        () => begin(60, { id }),
        how,
      );
      expect(answer).toBe(id);
      expect(await used()).toBe(60);
    },
  );

  it.each([0, 60])('raises once the reservation is settled at %i', async (cost) => {
    await setCeiling(1000);
    const id = await booked(60);
    expect(await end(id, cost)).toBe(true);
    expect(await failure(begin(60, { id }))).toBe(TAKEN);
    expect(await used()).toBe(cost);
    expect(await entry(id)).toMatchObject({ cost, reserved: 60 });
  });

  it('raises with another tenant, purpose or amount, and changes nothing', async () => {
    await setCeiling(1000);
    await setCeiling(1000, { purpose: 'pictures' });
    const id = await booked(60);
    const row = await entry(id);
    expect(await failure(begin(60, { id, tenantId: b }))).toBe(TAKEN);
    expect(await failure(begin(60, { id, purpose: 'pictures' }))).toBe(TAKEN);
    expect(await failure(begin(61, { id }))).toBe(TAKEN);
    expect(await entry(id)).toEqual(row);
    expect([await used(), await used('pictures')]).toEqual([60, 0]);
    // At once too: the second waits for the first, not inside its own insert.
    const both = newId();
    const { answer } = await whileHeld(
      (c) => beginOn(c, both, a, 60),
      () => failure(begin(60, { id: both, purpose: 'pictures' })),
      'commit',
    );
    expect(answer).toBe(TAKEN);
    expect([await used(), await used('pictures')]).toEqual([120, 0]);
  });
});

describe('what raises', () => {
  it('a purpose outside the two, no id and an unknown tenant: no row', async () => {
    await setCeiling(1000);
    for (const purpose of ['picture', null, 'X', '', 'x ', `k1-${a}`]) {
      const id = newId();
      const wrong = purpose as PostCostPurpose;
      expect(await failure(pa().post_cost_begin(id, a, wrong, 1)), String(purpose)).toBe(INPUT);
      expect(await entry(id)).toBeNull();
    }
    expect(await failure(pa().post_cost_begin(null as unknown as string, a, 'x', 1))).toBe(INPUT);
    expect(await failure(pa().post_cost_end(null as unknown as string, a, 1))).toBe(INPUT);
    for (const nobody of [newTenantId(), null as unknown as string]) {
      expect(await failure(pa().post_cost_begin(newId(), nobody, 'x', 1))).toBe('TENANT_NOT_FOUND');
      expect(await failure(pa().post_cost_end(newId(), nobody, 1))).toBe('TENANT_NOT_FOUND');
    }
    expect(await used()).toBe(0);
    // Before any lock: it does not wait for who holds the purpose.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(LOCK, ['X']);
      expect(await failure(begin(1, { purpose: 'X' as PostCostPurpose }))).toBe(INPUT);
      await c.query('rollback');
    });
  });

  it('begin: null, 0, below 0, a fraction and one above 1,000,000,000; the limit itself passes', async () => {
    await setCeiling(2_000_000_000);
    const id = newId();
    for (const amount of [null, 0, -1, 1_000_000_001]) {
      expect(await failure(begin(amount as number, { id })), String(amount)).toBe(INPUT);
    }
    for (const amount of [0.5, Number.NaN, 2 ** 70]) {
      expect(await failure(begin(amount, { id })), String(amount)).not.toBe('resolved');
    }
    expect(await entry(id)).toBeNull();
    expect(await used()).toBe(0);
    await booked(1_000_000_000, { id });
    expect(await used()).toBe(1_000_000_000);
  });

  it('end: null, below 0 and one above 1,000,000,000,000 change nothing; the limit itself passes', async () => {
    await setCeiling(1000);
    const id = await booked(60);
    for (const amount of [null, -1, 1_000_000_000_001]) {
      expect(await failure(end(id, amount as number)), String(amount)).toBe(INPUT);
    }
    expect(await entry(id)).toMatchObject({ cost: null, excess: 0, ended: null });
    expect(await used()).toBe(60);
    expect(await end(id, 1_000_000_000_000)).toBe(true);
    expect(await used()).toBe(1_000_000_000_000);
    expect(await entry(id)).toMatchObject({ excess: 999_999_999_940 });
  });

  it('end without the row of its month raises and settles nothing', async () => {
    await setCeiling(1000);
    const id = await booked(60);
    await sql('delete from platform.post_cost_limits');
    expect(await failure(end(id, 10))).toBe('P0002');
    expect(await entry(id)).toMatchObject({ cost: null });
  });
});

describe('the settlement', () => {
  it('books what it cost: less gives the rest back, more is booked in full past the ceiling', async () => {
    await setCeiling(100);
    const [less, nothing, more] = [await booked(20), await booked(20), await booked(60)];
    expect(await end(less, 5)).toBe(true);
    expect(await used()).toBe(85);
    expect(await end(nothing, 0)).toBe(true);
    expect(await used()).toBe(65);
    const other = await booked(35);
    expect(await end(more, 90)).toBe(true);
    expect(await used()).toBe(130);
    expect(await entry(more)).toMatchObject({ reserved: 60, cost: 90, excess: 30 });
    expect(await entry(less)).toMatchObject({ reserved: 20, cost: 5, excess: 0 });
    expect(await begin(1)).toBeNull();
    expect(await end(other, 0)).toBe(true);
    expect(await used()).toBe(95);
    await booked(5);
  });

  it('a cost of 90 on a reservation of 60 adds 90 in all', async () => {
    await setCeiling(1000, { used: 7 });
    const id = await booked(60);
    expect(await end(id, 90)).toBe(true);
    expect(await used()).toBe(97);
    expect(await entry(id)).toMatchObject({ excess: 30 });
  });

  it('works once: a second end, another tenant and an unknown id answer false', async () => {
    await setCeiling(1000);
    const [id, ofB] = [await booked(60), await booked(50, { tenantId: b })];
    expect(await end(ofB, 0)).toBe(false);
    expect(await end(newId(), 0)).toBe(false);
    expect(await entry(ofB)).toMatchObject({ cost: null });
    expect(await used()).toBe(110);
    expect(await end(id, 10)).toBe(true);
    const row = await entry(id);
    expect(await end(id, 0)).toBe(false);
    expect(await end(id, 60)).toBe(false);
    expect(await entry(id)).toEqual(row);
    expect(await used()).toBe(60);
  });

  it.each([
    ['commit', false, 10],
    ['rollback', true, 25],
  ] as const)(
    'two ends at once: the second waits and settles only after a rollback (%s)',
    async (how, second, sum) => {
      await setCeiling(1000);
      const id = await booked(60);
      const { answer, released } = await whileHeld(
        (c) => c.query(END, [id, a, 10]),
        () => end(id, 25),
        how,
      );
      expect(answer).toBe(second);
      expect(await used()).toBe(sum);
      const row = await entry(id);
      expect(row?.cost).toBe(sum);
      if (second) expect(row?.ended).toBeGreaterThan(released);
      else expect(row?.ended).toBeLessThan(released);
    },
  );

  it('over the new year each cost stands in the month of its reservation', async () => {
    const last = monthOf(-1);
    await setCeiling(100);
    const old = await booked(60);
    // As if it had been made last month.
    await sql(
      `update platform.post_costs set month = $2::date, at = at - interval '1 month'
        where id = $1::uuid`,
      [old, last],
    );
    await sql(`update platform.post_cost_limits set month = $1::date where purpose = 'x'`, [last]);
    const now = await booked(100);
    expect([await used('x', last), await used()]).toEqual([60, 100]);
    expect(await end(old, 75)).toBe(true);
    expect([await used('x', last), await used()]).toEqual([75, 100]);
    expect(await end(now, 30)).toBe(true);
    expect([await used('x', last), await used()]).toEqual([75, 30]);
    expect(await entry(old)).toMatchObject({ month: last, excess: 15 });
  });

  it('40 pairs of begin and end in opposite order on two connections end in no deadlock', async () => {
    await setCeiling(1_000_000);
    const PAIRS = 40;
    const olds = await withConn('client', 'platform', async (c) => {
      const ids = Array.from({ length: 2 * PAIRS }, () => newId());
      for (const [i, id] of ids.entries()) await beginOn(c, id, i % 2 ? a : b, 100);
      return ids;
    });
    expect(await used()).toBe(2 * PAIRS * 100);
    const lane = (which: 0 | 1) =>
      withConn('client', 'platform', async (c) => {
        const tenantId = which ? a : b;
        for (let i = 0; i < PAIRS; i += 1) {
          const settle = () => c.query(END, [olds[2 * i + which], tenantId, 40]);
          const reserve = () => beginOn(c, newId(), tenantId, 7);
          await c.query('begin');
          for (const step of which ? [settle, reserve] : [reserve, settle]) {
            const [row] = await step();
            expect(row?.settled ?? row?.id).toBeTruthy();
          }
          await c.query('commit');
        }
      });
    await Promise.all([lane(0), lane(1)]);
    expect(await used()).toBe(2 * PAIRS * (40 + 7));
  });
});

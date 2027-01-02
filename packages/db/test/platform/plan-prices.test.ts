// Migration platform/4220 (TOF2S02, Q42.201 to Q42.203): prices as lines. O1: the amount of a line
// never changes. O2: one price per plan, currency and interval is in use, set in a transaction the
// caller gives. Most cases run in a transaction that is rolled back. A line cannot be deleted, so the
// cases that commit use plan keys of their own, never one another file knows.
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, Row, SqlRunner } from '../../src/contract.ts';
import { platformApi } from '../../src/platform-api.ts';
import { createTestTenant, pollUntil, newTenantId as uuid, withConn } from '../../src/testing.ts';

const RUN = uuid().replaceAll('-', '').slice(-10);
const PLAN = `ppr_${RUN}`;
const OTHER = `ppr_${RUN}_o`;
const TWENTY = `ppr_${RUN}_t`;
const LOCKS = `ppr_${RUN}_l`;
const CLIENT = `ppr_${RUN}_c`;
const CLIENT_OTHER = `ppr_${RUN}_d`;

const NEW_PLAN = `insert into platform.plans (key, name) values ($1, 'Prices')`;
const migrator = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Runs `fn` as `role` with the plans `PLAN` and `OTHER`, always rolled back. */
const rolledBack = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      for (const key of [PLAN, OTHER]) await c.query(NEW_PLAN, [key]);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

/** What a statement is refused with (its SQLSTATE, or the code a function raises); else `accepted`. */
async function outcome(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (error) {
    await c.query('rollback to savepoint attempt');
    const e = error as { code: string; message: string };
    return e.code === 'P0001' ? e.message : e.code;
  }
}

/**
 * As `outcome`, for a statement that locks whole tables every file of this database uses: when it was
 * ended for a deadlock with one of them it said nothing yet and is asked again. The fifth 40P01 is the answer.
 */
async function outcomePastDeadlocks(c: SqlRunner, text: string): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const said = await outcome(c, text);
    if (said !== '40P01' || attempt === 5) return said;
  }
}

interface Line {
  id?: string;
  plan?: string;
  seller?: string;
  live?: boolean;
  currency?: string;
  amount?: number | string;
  interval?: string;
  tax?: string;
  by?: string | null;
}
const ADD = `select * from platform_api.plan_price_add(
  $1::uuid, $2::text, $3::text, $4::bool, $5::text, $6::int8, $7::text, $8::text, $9::uuid)`;
const BY = uuid();
const values = (l: Line, id: string) => [
  id,
  l.plan ?? PLAN,
  l.seller ?? 'us',
  l.live ?? false,
  l.currency ?? 'EUR',
  l.amount ?? 900,
  l.interval ?? 'month',
  l.tax ?? 'exclusive',
  l.by === undefined ? BY : l.by,
];
/** A line that was only made. */
async function draft(c: SqlRunner, l: Line = {}): Promise<string> {
  const id = l.id ?? uuid();
  await c.query(ADD, values(l, id));
  return id;
}
const READY = 'select * from platform_api.plan_price_ready($1::uuid, $2::text)';
const USE = 'select * from platform_api.plan_price_use($1::uuid)';
const STOP = 'select * from platform_api.plan_price_stop($1::uuid)';
const HOLD = 'select platform_api.plan_price_hold_started($1::uuid) as n';
/** A line that is ready, not in use. */
async function ready(c: SqlRunner, l: Line = {}): Promise<string> {
  const id = await draft(c, l);
  await c.query(READY, [id, `price_${id}`]);
  return id;
}
async function used(c: SqlRunner, l: Line = {}): Promise<string> {
  const id = await ready(c, l);
  await c.query(USE, [id]);
  return id;
}
const lineOf = async (c: SqlRunner, id: string): Promise<Row> =>
  (await c.query('select * from platform.plan_prices where id = $1::uuid', [id]))[0] as Row;
const inUse = async (c: SqlRunner, plan = PLAN) =>
  (
    await c.query(
      'select id from platform.plan_prices where plan_key = $1 and in_use order by id',
      [plan],
    )
  ).map((r) => r.id);
const currencyOf = async (c: SqlRunner, plan = PLAN) =>
  (await c.query('select sale_currency from platform.plans where key = $1', [plan]))[0]
    ?.sale_currency;

async function signup(
  c: SqlRunner,
  s: { plan?: string; status?: string; tenant?: string | null; price?: string | null } = {},
): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, price_id)
     values ($1::uuid, $2, $3::uuid, 'Prices', $4, $5, 1, $6, $7::uuid, $8::uuid)`,
    [
      id,
      `p-${id}@example.test`,
      uuid(),
      `p${id.replaceAll('-', '').slice(-14)}`,
      s.plan ?? PLAN,
      s.status ?? 'started',
      s.tenant ?? null,
      s.price ?? null,
    ],
  );
  return id;
}
async function company(c: SqlRunner, plan = PLAN): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.tenants (id, subdomain, name, region, database_id, plan_key)
     values ($1::uuid, $2, 'Prices', 'eu', 'main', $3)`,
    [id, `p${id.replaceAll('-', '').slice(-14)}`, plan],
  );
  return id;
}
async function subscribe(c: SqlRunner, tenant: string, status: string): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Prices', $2, now()) on conflict (id) do nothing`,
    [tenant, `ppr-${tenant}`],
  );
  await c.query(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
     values ($1::uuid, $2, $3::uuid, $4, $5, 1)`,
    [id, PLAN, tenant, `sub_${id}`, status],
  );
  return id;
}
const priceOf = async (c: SqlRunner, id: string) =>
  (await c.query('select price_id from platform.signups where id = $1::uuid', [id]))[0]?.price_id;

describe('a line is a record (4220)', () => {
  it('O1: the amount of a line, and everything else it says, never changes, for the owner either', async () => {
    await rolledBack('migrator', async (c) => {
      const id = await used(c);
      const before = await lineOf(c, id);
      const changes = [
        'id = gen_random_uuid()',
        `plan_key = '${OTHER}'`,
        `seller = 'second'`,
        'livemode = true',
        `currency = 'USD'`,
        'amount_minor = amount_minor + 1',
        'amount_minor = 1',
        `"interval" = 'year'`,
        `tax = 'inclusive'`,
        'created_by = null',
        'created_by = gen_random_uuid()',
        `created_at = created_at - interval '1 second'`,
        `stripe_price_id = 'price_other'`,
        'stripe_price_id = null',
        'in_use = false, used_from = null',
      ];
      await c.query(
        `insert into platform.sellers (key, name, country) values ('second', 'B', 'DE')`,
      );
      for (const change of changes) {
        const text = `update platform.plan_prices set ${change} where id = $1::uuid`;
        expect(await outcome(c, text, [id]), change).toBe('23001');
      }
      // A maker that is null (taken over from Stripe) is not filled in later.
      const adopted = await draft(c, { by: null, currency: 'USD' });
      const maker =
        'update platform.plan_prices set created_by = gen_random_uuid() where id = $1::uuid';
      expect(await outcome(c, maker, [adopted])).toBe('23001');
      expect(await lineOf(c, id)).toEqual(before);
    });
  });

  it('O1: no line is removed: not by delete, by truncate, by a cascade or with its plan', async () => {
    await rolledBack('migrator', async (c) => {
      const lines = [await used(c), await draft(c)];
      for (const id of lines) {
        const gone = 'delete from platform.plan_prices where id = $1::uuid';
        expect(await outcome(c, gone, [id])).toBe('23001');
      }
      expect(await outcomePastDeadlocks(c, 'truncate platform.plan_prices cascade')).toBe('23001');
      expect(await outcomePastDeadlocks(c, 'truncate platform.sellers cascade')).toBe('23001');
      for (const text of [
        'delete from platform.plans where key = $1',
        `update platform.plans set key = key || 'x' where key = $1`,
      ]) {
        expect(await outcome(c, text, [PLAN])).toBe('23503');
      }
      expect(await outcome(c, `delete from platform.sellers where key = 'us'`)).toBe('23503');
      for (const id of lines) expect(await lineOf(c, id)).toBeDefined();
    });
  });

  it('O1: erp_admin reads both tables and writes neither', async () => {
    await rolledBack('admin', async (c) => {
      const id = await used(c);
      for (const text of [
        `update platform.plan_prices set amount_minor = 1 where id = '${id}'`,
        `update platform.plan_prices set in_use = false where id = '${id}'`,
        `delete from platform.plan_prices where id = '${id}'`,
        'truncate platform.plan_prices',
        `insert into platform.plan_prices (id, plan_key, livemode, currency, amount_minor, "interval")
         values (gen_random_uuid(), '${PLAN}', false, 'EUR', 1, 'month')`,
        `insert into platform.sellers (key, name, country) values ('x', 'X', 'DE')`,
        `update platform.sellers set name = 'X'`,
        'delete from platform.sellers',
        'truncate platform.sellers cascade',
      ]) {
        expect(await outcome(c, text), text).toBe('42501');
      }
      expect(await lineOf(c, id)).toMatchObject({ amount_minor: '900', in_use: true });
      expect(await c.query('select * from platform.sellers')).toEqual([
        { key: 'us', name: 'Vanyre Group LLC', country: 'US', active: true },
      ]);
    });
  });

  it('refuses a line that is none, and one in use without a Stripe price', async () => {
    await rolledBack('migrator', async (c) => {
      const bad: [Line, string][] = [
        [{ amount: 0 }, '23514'],
        [{ amount: -1 }, '23514'],
        [{ amount: '9007199254740992' }, '23514'],
        [{ currency: 'eur' }, '23514'],
        [{ currency: 'EURO' }, '23514'],
        [{ interval: 'week' }, '23514'],
        [{ tax: 'unspecified' }, '23514'],
        [{ plan: `${PLAN}_none` }, '23503'],
        [{ seller: 'none' }, '23503'],
      ];
      for (const [line, code] of bad) {
        expect(await outcome(c, ADD, values(line, uuid())), JSON.stringify(line)).toBe(code);
      }
      const most = await draft(c, { amount: '9007199254740991' });
      expect((await platformApiLine(c, most)).amount_minor).toBe('9007199254740991');
      const force =
        'update platform.plan_prices set in_use = true, used_from = now() where id = $1::uuid';
      expect(await outcome(c, force, [most])).toBe('23514');
      // A second one in use, past the function: the index.
      await used(c);
      expect(await outcome(c, force, [await ready(c, { amount: 950 })])).toBe('23505');
    });
  });
});

const platformApiLine = async (c: SqlRunner, id: string): Promise<Row> =>
  (await c.query('select * from platform_api.plan_price_get($1::uuid)', [id]))[0] as Row;

describe.each(['migrator', 'admin'] as const)('the functions of staff, as erp_%s', (role) => {
  it('plan_price_add: the same id and content is the same line; other content is refused', async () => {
    await rolledBack(role, async (c) => {
      const id = uuid();
      const [first] = await c.query(ADD, values({}, id));
      expect(first).toMatchObject({
        id,
        plan_key: PLAN,
        amount_minor: '900',
        created_by: BY,
        stripe_price_id: null,
        in_use: false,
        used_from: null,
      });
      expect(await c.query(ADD, values({}, id))).toEqual([first]);
      // A colleague who finishes it: the same line, and who made it stays.
      expect(await c.query(ADD, values({ by: uuid() }, id))).toEqual([first]);
      for (const other of [
        { plan: OTHER },
        { seller: 'none' },
        { live: true },
        { currency: 'USD' },
        { amount: 901 },
        { interval: 'year' },
        { tax: 'inclusive' },
      ] satisfies Line[]) {
        const code = await outcome(c, ADD, values(other, id));
        expect(code, JSON.stringify(other)).toBe('PRICE_EXISTS');
      }
      expect(await lineOf(c, id)).toEqual(first);
    });
  });

  it('plan_price_ready: once; the same id again changes nothing, another or a taken one is refused', async () => {
    await rolledBack(role, async (c) => {
      const id = await draft(c);
      const [first] = await c.query(READY, [id, `price_${id}`]);
      expect(first).toMatchObject({ id, stripe_price_id: `price_${id}`, in_use: false });
      expect(await c.query(READY, [id, `price_${id}`])).toEqual([first]);
      expect(await outcome(c, READY, [id, 'price_other'])).toBe('PRICE_EXISTS');
      const second = await draft(c);
      expect(await outcome(c, READY, [second, `price_${id}`])).toBe('PRICE_EXISTS');
      expect(await outcome(c, READY, [second, null])).toBe('PRICE_NOT_READY');
      expect(await outcome(c, READY, [second, ''])).toBe('23514');
      expect(await outcome(c, READY, [uuid(), 'price_x'])).toBe('PRICE_NOT_FOUND');
    });
  });

  it('plan_price_use: not before it is ready; the old line goes out as the new one comes in; twice changes nothing', async () => {
    await rolledBack(role, async (c) => {
      const old = await draft(c);
      expect(await outcome(c, USE, [old])).toBe('PRICE_NOT_READY');
      expect(await outcome(c, USE, [uuid()])).toBe('PRICE_NOT_FOUND');
      await c.query(READY, [old, `price_${old}`]);
      const [first] = await c.query(USE, [old]);
      expect(first).toMatchObject({ in_use: true, used_from: expect.any(Date), used_until: null });
      expect(await c.query(USE, [old])).toEqual([first]);

      const next = await ready(c, { amount: 1200 });
      const [now] = await c.query(USE, [next]);
      expect(await inUse(c)).toEqual([next]);
      const out = await lineOf(c, old);
      expect(out).toMatchObject({ in_use: false, used_from: first?.used_from });
      expect(out.used_until).toEqual(now?.used_from);

      // Each other plan, mode, currency and interval has one of its own.
      const beside = [
        await used(c, { live: true }),
        await used(c, { currency: 'USD' }),
        await used(c, { interval: 'year' }),
      ];
      expect(await inUse(c)).toEqual([next, ...beside].sort());
      await used(c, { plan: OTHER });
      expect(await inUse(c)).toEqual([next, ...beside].sort());
      // A line that was in use before can come back.
      await c.query(USE, [old]);
      expect(await inUse(c)).toEqual([old, ...beside].sort());
      expect((await lineOf(c, old)).used_until).toBeNull();
    });
  });

  it('plan_price_stop: a draft and a ready line stay as they are; one in use goes out, once', async () => {
    await rolledBack(role, async (c) => {
      for (const id of [await draft(c), await ready(c)]) {
        const before = await lineOf(c, id);
        expect(await c.query(STOP, [id])).toEqual([before]);
        expect(await lineOf(c, id)).toEqual(before);
      }
      const id = await used(c);
      const [stopped] = await c.query(STOP, [id]);
      expect(stopped).toMatchObject({ in_use: false, used_until: expect.any(Date) });
      expect(await c.query(STOP, [id])).toEqual([stopped]);
      expect(await inUse(c)).toEqual([]);
      expect(await outcome(c, STOP, [uuid()])).toBe('PRICE_NOT_FOUND');
    });
  });

  it('everInUse: not for a draft or a ready line; for a line in use and a stopped one, in its mode only', async () => {
    await rolledBack(role, async (c) => {
      const ever = async (live = false) => {
        const rows = await c.query('select * from platform_api.plan_prices_in_use($1, $2)', [
          PLAN,
          live,
        ]);
        return [rows[0]?.ever_in_use, rows.filter((r) => r.id !== null).map((r) => r.id)];
      };
      expect(await ever()).toEqual([false, []]);
      const id = await draft(c);
      expect(await ever()).toEqual([false, []]);
      await c.query(READY, [id, `price_${id}`]);
      expect(await ever()).toEqual([false, []]);
      await c.query(USE, [id]);
      expect(await ever()).toEqual([true, [id]]);
      expect(await ever(true)).toEqual([false, []]);
      await c.query(STOP, [id]);
      expect(await ever()).toEqual([true, []]);
    });
  });

  it.each([false, true])(
    'the sale currency follows the lines in use of the mode (livemode %s)',
    async (live) => {
      await rolledBack(role, async (c) => {
        expect(await currencyOf(c)).toBeNull();
        const eur = await used(c, { live });
        expect(await currencyOf(c)).toBe('EUR');
        // A second currency does not change what a visitor is shown.
        const usd = await used(c, { live, currency: 'USD' });
        const gbp = await used(c, { live, currency: 'GBP' });
        expect(await currencyOf(c)).toBe('EUR');
        // Another line of the same currency: it stays. So it does while one of it is left.
        const dearer = await used(c, { live, amount: 1200 });
        const year = await used(c, { live, interval: 'year' });
        await c.query(STOP, [dearer]);
        expect(await currencyOf(c)).toBe('EUR');
        // None of it left: that of the line in use since the longest.
        await c.query(STOP, [year]);
        expect(await currencyOf(c)).toBe('USD');
        // It does not go back by itself.
        await c.query(USE, [eur]);
        expect(await currencyOf(c)).toBe('USD');
        await c.query(STOP, [usd]);
        expect(await currencyOf(c)).toBe('GBP');
        // None in use: it stays.
        await c.query(STOP, [eur]);
        await c.query(STOP, [gbp]);
        expect(await inUse(c)).toEqual([]);
        expect(await currencyOf(c)).toBe('GBP');
        expect(await currencyOf(c, OTHER)).toBeNull();
      });
    },
  );

  it('the sale currency: a line in use of the other mode does not hold it', async () => {
    await rolledBack(role, async (c) => {
      await used(c, { currency: 'USD' });
      expect(await currencyOf(c)).toBe('USD');
      await used(c, { live: true });
      expect(await currencyOf(c)).toBe('EUR');
    });
  });

  it('plan_price_hold_started: every signup of the plan without a price whose company never subscribed', async () => {
    await rolledBack(role, async (c) => {
      const kept = await used(c);
      const line = await used(c, { amount: 1200 });
      const of = async (...states: string[]) => {
        const tenant = await company(c);
        for (const state of states) await subscribe(c, tenant, state);
        return signup(c, { status: 'provisioned', tenant });
      };
      const gets = {
        'without a company': await signup(c),
        'paid, not provisioned': await signup(c, { status: 'paid' }),
        'a trial': await of(),
        'a trial whose first payment never came': await of(
          'incomplete',
          'incomplete_expired',
          'paused',
        ),
      };
      const stays = {
        'a payer': await of('active'),
        'a payer in a trial': await of('trialing'),
        'a former payer': await of('canceled'),
        'one that tried twice': await of('incomplete', 'past_due'),
        'another plan': await signup(c, { plan: OTHER }),
      };
      const has = await signup(c, { price: kept });
      expect(await c.query(HOLD, [line])).toEqual([{ n: Object.keys(gets).length }]);
      for (const [name, id] of Object.entries(gets)) expect(await priceOf(c, id), name).toBe(line);
      for (const [name, id] of Object.entries(stays)) expect(await priceOf(c, id), name).toBeNull();
      expect(await priceOf(c, has)).toBe(kept);
      expect(await c.query(HOLD, [line])).toEqual([{ n: 0 }]);
      // Only a line in use is given.
      expect(await outcome(c, HOLD, [kept])).toBe('PRICE_NOT_IN_USE');
      expect(await outcome(c, HOLD, [uuid()])).toBe('PRICE_NOT_FOUND');
    });
  });
});

describe('at the same moment', () => {
  /** Resolves when the session `pid` waits for a lock. */
  const waits = (pid: number) =>
    withConn('migrator', 'platform', (c) =>
      pollUntil(
        async () =>
          (await c.query('select cardinality(pg_blocking_pids($1::int)) > 0 as waits', [pid]))[0]
            ?.waits as boolean,
      ),
    );
  const pidOf = async (c: SqlRunner) =>
    (await c.query('select pg_backend_pid() as pid'))[0]?.pid as number;

  it('O2: twenty plan_price_use at once, each on its own connection, leave exactly one in use, and never none or two', async () => {
    const ids = await withConn('admin', 'platform', async (c) => {
      await c.query(NEW_PLAN, [TWENTY]);
      await used(c, { plan: TWENTY });
      const made: string[] = [];
      for (let i = 0; i < 20; i += 1) made.push(await ready(c, { plan: TWENTY, amount: 1000 + i }));
      return made;
    });
    let done = false;
    const seen = new Set<number>();
    const watching = withConn('migrator', 'platform', async (c) => {
      while (!done) seen.add((await inUse(c, TWENTY)).length);
    });
    try {
      await Promise.all(ids.map((id) => withConn('admin', 'platform', (c) => c.query(USE, [id]))));
    } finally {
      done = true;
      await watching;
    }
    const lines = await migrator('select * from platform.plan_prices where plan_key = $1', [
      TWENTY,
    ]);
    expect(lines.filter((l) => l.in_use)).toHaveLength(1);
    expect(ids).toContain(lines.find((l) => l.in_use)?.id);
    expect([...seen]).toEqual([1]);
    // Each was in use once, one after the other: none ends before it began.
    expect(lines.filter((l) => l.used_from !== null)).toHaveLength(21);
    const [wrong] = await migrator(
      `select count(*)::int as n from platform.plan_prices
        where plan_key = $1 and used_until < used_from`,
      [TWENTY],
    );
    expect(wrong?.n).toBe(0);
  });

  it('O2: it lives and dies with the transaction it is given: rolled back, the old price stays in use', async () => {
    const [old] = await withConn('admin', 'platform', (c) => inUse(c, TWENTY));
    const before = await withConn('admin', 'platform', (c) => lineOf(c, old as string));
    await withConn('admin', 'platform', async (c) => {
      const next = await ready(c, { plan: TWENTY, amount: 5000 });
      await c.query('begin');
      await c.query(USE, [next]);
      expect(await inUse(c, TWENTY)).toEqual([next]);
      await c.query('rollback');
      expect(await inUse(c, TWENTY)).toEqual([old]);
      expect(await lineOf(c, old as string)).toEqual(before);
    });
  });

  it('a change of price holds up no new signup, and signup_set_price sees it before or after, never in between', async () => {
    await migrator(NEW_PLAN, [LOCKS]);
    await withConn('admin', 'platform', async (c) => {
      const old = await used(c, { plan: LOCKS });
      const next = await ready(c, { plan: LOCKS, amount: 1200 });
      for (const [end, stored] of [
        ['rollback', true],
        ['commit', false],
      ] as const) {
        await c.query('begin');
        await c.query(USE, [next]);
        const answer = await withConn('admin', 'platform', async (other) => {
          await other.query(`set lock_timeout = '10s'`);
          const id = await signup(other, { plan: LOCKS });
          const pid = await pidOf(other);
          const asked = other.query(
            'select platform_api.signup_set_price($1::uuid, $2::uuid) as stored',
            [id, old],
          );
          await waits(pid);
          await c.query(end);
          return (await asked)[0]?.stored;
        });
        expect(answer, end).toBe(stored);
      }
    });
  });

  it('taking over a first price while a signup asks for it: both end, and the signup has it', async () => {
    const plan = `${LOCKS}2`;
    await migrator(NEW_PLAN, [plan]);
    await withConn('admin', 'platform', async (c) => {
      const line = await ready(c, { plan });
      const id = await signup(c, { plan });
      await c.query('begin');
      await c.query(USE, [line]);
      await withConn('admin', 'platform', async (other) => {
        const pid = await pidOf(other);
        const asked = other.query(
          'select platform_api.signup_set_price($1::uuid, $2::uuid) as stored',
          [id, line],
        );
        await waits(pid);
        expect(await c.query(HOLD, [line])).toEqual([{ n: 1 }]);
        await c.query('commit');
        expect(await asked).toEqual([{ stored: true }]);
      });
      expect(await priceOf(c, id)).toBe(line);
    });
  });

  it('plan_price_hold_started waits for a signup that is being provisioned, and passes over one that then subscribed', async () => {
    const plan = `${LOCKS}3`;
    await migrator(NEW_PLAN, [plan]);
    await withConn('admin', 'platform', async (c) => {
      const line = await used(c, { plan });
      const id = await signup(c, { plan, status: 'paid' });
      await c.query('begin');
      await c.query('select 1 from platform.signups where id = $1::uuid for update', [id]);
      const tenant = await company(c, plan);
      await c.query(
        `update platform.signups set tenant_id = $2::uuid, status = 'provisioned' where id = $1::uuid`,
        [id, tenant],
      );
      await subscribe(c, tenant, 'active');
      await withConn('admin', 'platform', async (other) => {
        const pid = await pidOf(other);
        const asked = other.query(HOLD, [line]);
        await waits(pid);
        await c.query('commit');
        expect(await asked).toEqual([{ n: 0 }]);
      });
      expect(await priceOf(c, id)).toBeNull();
    });
  });
});

describe('the functions of the client, as erp_client', () => {
  const api = platformApi('client');
  const fx = { old: '', now: '', year: '', draft: '', other: '' };
  const admin = <T>(fn: (c: SqlRunner) => Promise<T>) => withConn('admin', 'platform', fn);

  beforeAll(async () => {
    await admin(async (c) => {
      for (const key of [CLIENT, CLIENT_OTHER]) await c.query(NEW_PLAN, [key]);
      fx.old = await used(c, { plan: CLIENT });
      fx.now = await used(c, { plan: CLIENT, amount: 1200, tax: 'inclusive' });
      fx.year = await used(c, { plan: CLIENT, amount: 9900, interval: 'year' });
      fx.draft = await draft(c, { plan: CLIENT, amount: 1300 });
      fx.other = await used(c, { plan: CLIENT_OTHER });
    });
  });

  const now = () => ({
    id: fx.now,
    planKey: CLIENT,
    seller: 'us',
    sellerName: 'Vanyre Group LLC',
    livemode: false,
    currency: 'EUR',
    amountMinor: 1200,
    interval: 'month',
    tax: 'inclusive',
    stripePriceId: `price_${fx.now}`,
    inUse: true,
    usedFrom: expect.any(Date),
  });

  it('plan_prices_in_use, plan_price_get and plan_price_by_stripe answer lines, never who made them', async () => {
    const sale = await api.plan_prices_in_use(CLIENT, false);
    expect(sale).toMatchObject({ everInUse: true, saleCurrency: 'EUR' });
    expect(sale.prices).toHaveLength(2);
    expect(sale.prices[0]).toEqual(now());
    expect(sale.prices[1]).toMatchObject({ id: fx.year, interval: 'year', amountMinor: 9900 });
    expect(await api.plan_prices_in_use(CLIENT, true)).toEqual({
      everInUse: false,
      saleCurrency: 'EUR',
      prices: [],
    });
    expect(await api.plan_prices_in_use(`${CLIENT}_none`, false)).toEqual({
      everInUse: false,
      saleCurrency: null,
      prices: [],
    });
    expect(await api.plan_price_get(fx.now)).toEqual(now());
    expect(await api.plan_price_by_stripe(`price_${fx.now}`)).toEqual(now());
    expect(await api.plan_price_get(fx.old)).toMatchObject({ inUse: false, amountMinor: 900 });
    expect(await api.plan_price_get(fx.draft)).toMatchObject({
      stripePriceId: null,
      inUse: false,
      usedFrom: null,
    });
    expect(await api.plan_price_get(uuid())).toBeNull();
    expect(await api.plan_price_by_stripe('price_none')).toBeNull();
    const raw = await withConn('client', 'platform', async (c) => [
      ...(await c.query('select * from platform_api.plan_prices_in_use($1, false)', [CLIENT])),
      await platformApiLine(c, fx.now),
      ...(await c.query('select * from platform_api.plan_price_by_stripe($1)', [
        `price_${fx.now}`,
      ])),
    ]);
    expect(raw).toHaveLength(4);
    for (const row of raw) expect(Object.keys(row)).not.toContain('created_by');
    expect(JSON.stringify(raw)).not.toContain(BY);
  });

  it('signup_set_price: a price in use of its plan, once; every refusal writes nothing', async () => {
    const make = (s: Parameters<typeof signup>[1] = {}) =>
      admin((c) => signup(c, { plan: CLIENT, ...s }));
    const id = await make();
    expect(await api.signup_get(id)).not.toHaveProperty('priceId');
    for (const [name, price] of [
      ['a line that is no longer in use', fx.old],
      ['a line that was only made', fx.draft],
      ['a line of another plan', fx.other],
      ['no line', uuid()],
    ] as const) {
      expect(await api.signup_set_price(id, price), name).toBe(false);
      expect((await api.signup_get(id))?.priceId, name).toBeUndefined();
    }
    expect(await api.signup_set_price(uuid(), fx.now)).toBe(false);
    for (const status of ['paid', 'trial', 'provisioned']) {
      const later = await make({ status });
      expect(await api.signup_set_price(later, fx.now), status).toBe(false);
      expect((await api.signup_get(later))?.priceId, status).toBeUndefined();
    }
    expect(await api.signup_set_price(id, fx.now)).toBe(true);
    expect((await api.signup_get(id))?.priceId).toBe(fx.now);
    // The same again; another one.
    expect(await api.signup_set_price(id, fx.now)).toBe(true);
    expect(await api.signup_set_price(id, fx.year)).toBe(false);
    expect((await api.signup_get(id))?.priceId).toBe(fx.now);
    // It has the price it was shown, also when that is no longer in use.
    const early = await make({ price: fx.old });
    expect(await api.signup_set_price(early, fx.old)).toBe(true);
    expect(await api.signup_set_price(early, fx.now)).toBe(false);
  });

  it('tenant_held_price: until the company subscribes, of its present plan and of the mode', async () => {
    const { tenantId } = await createTestTenant({ planKey: CLIENT });
    expect(await api.tenant_held_price(tenantId, false)).toBeNull();
    await admin((c) =>
      signup(c, { plan: CLIENT, status: 'provisioned', tenant: tenantId, price: fx.old }),
    );
    const held = { id: fx.old, inUse: false, amountMinor: 900, planKey: CLIENT };
    expect(await api.tenant_held_price(tenantId, false)).toMatchObject(held);
    expect(await api.tenant_held_price(tenantId, true)).toBeNull();
    expect(await api.tenant_held_price(uuid(), false)).toBeNull();
    // Another plan: not its price; back on the first one: again.
    await api.tenant_set_plan(tenantId, CLIENT_OTHER);
    expect(await api.tenant_held_price(tenantId, false)).toBeNull();
    await api.tenant_set_plan(tenantId, CLIENT);
    expect(await api.tenant_held_price(tenantId, false)).toMatchObject(held);
    // A first payment that never came is no subscription; anything else is, also when it ended.
    for (const status of ['incomplete', 'incomplete_expired', 'paused']) {
      await admin((c) => subscribe(c, tenantId, status));
      expect(await api.tenant_held_price(tenantId, false), status).toMatchObject(held);
    }
    for (const status of ['active', 'trialing', 'past_due', 'unpaid', 'canceled']) {
      const id = await admin((c) => subscribe(c, tenantId, status));
      expect(await api.tenant_held_price(tenantId, false), status).toBeNull();
      await admin((c) => c.query('delete from auth.subscription where id = $1::uuid', [id]));
    }
    expect(await api.tenant_held_price(tenantId, false)).toMatchObject(held);
    await admin(async (c) => {
      await c.query('delete from auth.subscription where reference_id = $1::uuid', [tenantId]);
      await c.query('delete from auth.organization where id = $1::uuid', [tenantId]);
    });
  });

  it('tenant_price_note: keeps the copy, with or without a billing row, and takes it away', async () => {
    const { tenantId } = await createTestTenant({ planKey: CLIENT });
    const copy = async () =>
      (
        await migrator('select price_id from platform.tenant_billing where tenant_id = $1::uuid', [
          tenantId,
        ])
      )[0]?.price_id;
    for (const price of [fx.now, fx.now, fx.old, null]) {
      expect(await api.tenant_price_note(tenantId, price)).toBeUndefined();
      expect(await copy()).toBe(price);
    }
    await expect(api.tenant_price_note(uuid(), fx.now)).rejects.toMatchObject({
      code: 'TENANT_NOT_FOUND',
    });
    await expect(api.tenant_price_note(tenantId, uuid())).rejects.toMatchObject({
      code: 'PRICE_NOT_FOUND',
    });
  });

  it('billing_price_differs: one open alert per line, with the plan key and the reason, no amount', async () => {
    const key = `billing_price_differs:${fx.now}`;
    const alerts = () =>
      migrator(
        `select rule, code, severity, subject_kind, subject_id, params,
                resolved_at is not null as resolved
           from platform.alerts where key = $1 order by first_seen_at`,
        [key],
      );
    const alert = {
      rule: 'billing_price_differs',
      code: 'billing_price_differs',
      severity: 'critical',
      subject_kind: 'platform',
      subject_id: fx.now,
      params: { planKey: CLIENT, reason: 'archived' },
      resolved: false,
    };
    try {
      await api.billing_price_differs(fx.now, 'archived');
      expect(await alerts()).toEqual([alert]);
      await api.billing_price_differs(fx.now, 'missing');
      const again = { ...alert, params: { planKey: CLIENT, reason: 'missing' } };
      expect(await alerts()).toEqual([again]);
      await migrator('update platform.alerts set resolved_at = now() where key = $1', [key]);
      await api.billing_price_differs(fx.now, 'differs');
      expect((await alerts()).map((a) => a.resolved)).toEqual([true, false]);
      for (const reason of ['because', '', null]) {
        await expect(api.billing_price_differs(fx.now, reason as never)).rejects.toMatchObject({
          code: 'INVALID_PRICE_REASON',
        });
      }
      await expect(api.billing_price_differs(uuid(), 'differs')).rejects.toMatchObject({
        code: 'PRICE_NOT_FOUND',
      });
    } finally {
      await migrator('delete from platform.alerts where key = $1', [key]);
    }
  });

  it('the functions of staff and both tables are refused', async () => {
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      for (const text of [
        'select * from platform.plan_prices',
        'select * from platform.sellers',
        `update platform.plan_prices set amount_minor = 1`,
        'delete from platform.plan_prices',
        'truncate platform.plan_prices',
        `insert into platform.sellers (key, name, country) values ('x', 'X', 'DE')`,
      ]) {
        expect(await outcome(c, text), text).toBe('42501');
      }
      expect(await outcome(c, ADD, values({ plan: CLIENT }, uuid()))).toBe('42501');
      expect(await outcome(c, READY, [fx.draft, 'price_x'])).toBe('42501');
      for (const text of [USE, STOP, HOLD]) {
        expect(await outcome(c, text, [fx.now]), text).toBe('42501');
      }
      await c.query('rollback');
    });
  });
});

describe('every function of 4220', () => {
  it('is security definer with a fixed search_path, granted by name', async () => {
    const staff = ['add', 'hold_started', 'ready', 'stop', 'use'].map((n) => `plan_price_${n}`);
    const client = [
      'billing_price_differs',
      'plan_price_by_stripe',
      'plan_price_get',
      'plan_prices_in_use',
      'signup_set_price',
      'tenant_held_price',
      'tenant_price_note',
    ];
    const rows = await migrator(
      `select p.proname::text as name, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config,
              (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
                 from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
         from pg_proc p
        where p.pronamespace = 'platform_api'::regnamespace and p.proname = any($1::text[])`,
      [`{${[...staff, ...client].join(',')}}`],
    );
    const want = (name: string, grantees: string) => ({
      name,
      definer: true,
      config: 'search_path=pg_catalog, platform, pg_temp',
      grantees,
    });
    const byName = (a: Row, b: Row) => (String(a.name) < String(b.name) ? -1 : 1);
    expect([...rows].sort(byName)).toEqual(
      [
        ...staff.map((n) => want(n, 'erp_admin')),
        ...client.map((n) => want(n, 'erp_admin,erp_client')),
      ].sort(byName),
    );
  });
});

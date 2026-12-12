// The reference rates (docs/design/part-14.md 3.1, Q14.11): platform.fx_rates, written and read
// only through platform_api.fx_rates_put and fx_rates_on, called here as erp_client. Every
// refusal of the put is INVALID_BATCH for the whole batch and stores nothing; a stored day is
// never changed; no app role reaches the table itself.
//
// erp_test is shared and lasts across runs; fx_rates has no tenant column. This file owns the
// codes QA? and the weekdays 40 to 70 days back (UTC): before and after its cases it deletes, as
// the migrator, its codes on any day and every row on a day of its band.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, FxRateItem } from '../../src/contract.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { withConn, withTempObjects } from '../../src/testing.ts';

const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
const api = platformApi('client');
/** The PlatformApiError code a call fails with, otherwise 'resolved' or what it threw. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
  );
const sqlState = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: unknown }) => String(e.code),
  );

const DAY_MS = 86_400_000;
const shift = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const isoDow = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
const weekday = (day: string): boolean => isoDow(day) < 6;

const BAND = { from: 70, to: 40 };
let today = '';
/** The weekdays of the band, oldest first. */
const w: string[] = [];

const OWN_ROWS = `
  select x.provider, x.day::text as day, x.base, x.currency, x.rate::text as rate,
         x.fetched_at::text as fetched_at
    from platform.fx_rates x where x.currency like 'QA_' order by x.day, x.currency`;
const ownRows = () => sql(OWN_ROWS);
const cleanUp = () =>
  sql(`delete from platform.fx_rates x where x.currency like 'QA_' or x.day between $1 and $2`, [
    shift(today, -BAND.from),
    shift(today, -BAND.to),
  ]);
const put = (batch: unknown, provider: unknown = 'ecb') =>
  api.fx_rates_put(provider as 'ecb', batch as FxRateItem[]);

beforeAll(async () => {
  const [row] = await sql(`select (now() at time zone 'utc')::date::text as today`);
  today = String(row?.today);
  for (let back = BAND.from; back >= BAND.to; back--) {
    const day = shift(today, -back);
    if (weekday(day)) w.push(day);
  }
  expect(w.length).toBeGreaterThanOrEqual(20);
  await cleanUp();
});
afterAll(cleanUp);

describe('fx_rates_put refuses the whole batch (INVALID_BATCH), storing nothing', () => {
  // An otherwise valid batch on a band day nothing else stores; each case changes one thing.
  const D = () => w[4] as string;
  const valid = (): Record<string, unknown>[] => [
    { day: D(), currency: 'QAA', rate: '1.0876' },
    { day: D(), currency: 'QAB', rate: '2' },
  ];
  /** The batch with its last item changed by `over` (a key set to undefined is removed). */
  const lastItem = (over: Record<string, unknown>) => {
    const batch = valid();
    const item = { ...batch[1], ...over };
    for (const k of Object.keys(item)) if (item[k] === undefined) delete item[k];
    return [batch[0], item];
  };
  const future = () => {
    let day = shift(today, 3);
    while (!weekday(day)) day = shift(day, 1);
    return day;
  };
  const inBandDow = (dow: number) => {
    let day = shift(today, -50);
    while (isoDow(day) !== dow) day = shift(day, 1);
    return day;
  };
  /** The newest weekday at least 121 days back. */
  const tooOld = () => {
    let day = shift(today, -121);
    while (!weekday(day)) day = shift(day, -1);
    return day;
  };

  const cases: [string, () => { provider?: unknown; batch: unknown }][] = [
    ['a null provider', () => ({ provider: null, batch: valid() })],
    ['another provider (fed)', () => ({ provider: 'fed', batch: valid() })],
    ['the provider in another case (ECB)', () => ({ provider: 'ECB', batch: valid() })],
    ['a JSON null as batch', () => ({ batch: null })],
    ['an object as batch', () => ({ batch: valid()[0] })],
    ['an item that is not an object', () => ({ batch: [valid()[0], 'QAB'] })],
    ['an item that is an array', () => ({ batch: [valid()[0], ['x']] })],
    ['an item without rate', () => ({ batch: lastItem({ rate: undefined }) })],
    ['an extra key', () => ({ batch: lastItem({ note: 'x' }) })],
    ['Day as key', () => ({ batch: lastItem({ day: undefined, Day: D() }) })],
    ['a JSON number as rate', () => ({ batch: lastItem({ rate: 2 }) })],
    ['a null rate', () => ({ batch: lastItem({ rate: null }) })],
    ['a null day', () => ({ batch: lastItem({ day: null }) })],
    ['a null currency', () => ({ batch: lastItem({ currency: null }) })],
    ['a two-digit year', () => ({ batch: lastItem({ day: D().slice(2) }) })],
    ['a day without dashes', () => ({ batch: lastItem({ day: D().replaceAll('-', '') }) })],
    ['a day with a time', () => ({ batch: lastItem({ day: `${D()}T00:00:00Z` }) })],
    ['2026-02-30', () => ({ batch: lastItem({ day: '2026-02-30' }) })],
    ['a future weekday', () => ({ batch: lastItem({ day: future() }) })],
    ['a Saturday', () => ({ batch: lastItem({ day: inBandDow(6) }) })],
    ['a Sunday', () => ({ batch: lastItem({ day: inBandDow(7) }) })],
    ['the newest weekday 121 days back', () => ({ batch: lastItem({ day: tooOld() }) })],
    ['usd', () => ({ batch: lastItem({ currency: 'usd' }) })],
    ['a two-letter currency', () => ({ batch: lastItem({ currency: 'QA' }) })],
    ['a currency with a newline', () => ({ batch: lastItem({ currency: 'QAB\n' }) })],
    ['the base currency EUR', () => ({ batch: lastItem({ currency: 'EUR' }) })],
    ['+1.5', () => ({ batch: lastItem({ rate: '+1.5' }) })],
    ['-1.5', () => ({ batch: lastItem({ rate: '-1.5' }) })],
    ['1.', () => ({ batch: lastItem({ rate: '1.' }) })],
    ['.5', () => ({ batch: lastItem({ rate: '.5' }) })],
    ['1e3', () => ({ batch: lastItem({ rate: '1e3' }) })],
    ['1,5', () => ({ batch: lastItem({ rate: '1,5' }) })],
    ['a rate with a space', () => ({ batch: lastItem({ rate: ' 1.5' }) })],
    ['13 integer digits', () => ({ batch: lastItem({ rate: '1234567890123' }) })],
    ['13 decimals', () => ({ batch: lastItem({ rate: '1.1234567890123' }) })],
    ['a rate of 0', () => ({ batch: lastItem({ rate: '0' }) })],
    ['0.000000000000', () => ({ batch: lastItem({ rate: '0.000000000000' }) })],
    ['5,001 items', () => ({ batch: Array.from({ length: 5001 }, () => valid()[0]) })],
  ];

  it.each(cases)('%s', async (_name, make) => {
    const { provider = 'ecb', batch } = make();
    const before = await ownRows();
    expect(await failure(put(batch, provider))).toBe('INVALID_BATCH');
    expect(await ownRows()).toEqual(before);
  });

  it('a null batch (SQL null), as erp_client', async () => {
    const call = `select platform_api.fx_rates_put('ecb', null::jsonb)`;
    const error = await sql(call, [], 'client').then(
      () => null,
      (e: { code?: string; message?: string }) => [e.code, e.message],
    );
    expect(error).toEqual(['P0001', 'INVALID_BATCH']);
  });

  it('the valid batch itself is accepted (the control), and 5,000 items are', async () => {
    expect(await put(valid())).toBe(2);
    const many = Array.from({ length: 5000 }, () => ({
      day: w[12] as string,
      currency: 'QAJ',
      rate: '3',
    }));
    expect(await put(many)).toBe(1);
    await sql(`delete from platform.fx_rates x where x.currency in ('QAA', 'QAB', 'QAJ')`);
  });

  it('the oldest weekday at most 120 days back is accepted', async () => {
    let day = shift(today, -120);
    while (!weekday(day)) day = shift(day, 1);
    expect(await put([{ day, currency: 'QAZ', rate: '7.5' }])).toBe(1);
    const rows = await sql(
      `select x.day::text as day, x.base, x.rate::text as rate
         from platform.fx_rates x where x.currency = 'QAZ'`,
    );
    expect(rows).toEqual([{ day, base: 'EUR', rate: '7.500000000000' }]);
    await sql(`delete from platform.fx_rates x where x.currency = 'QAZ'`);
  });
});

describe('fx_rates_put: the 50 % rule', () => {
  it('refuses a rate more than 50 % off the latest earlier day; exactly 50 % passes', async () => {
    const [d6, d7] = [w[6] as string, w[7] as string];
    expect(await put([{ day: d6, currency: 'QAC', rate: '1.0' }])).toBe(1);
    const before = await ownRows();
    for (const rate of ['1.6', '0.49']) {
      expect(await failure(put([{ day: d7, currency: 'QAC', rate }]))).toBe('INVALID_BATCH');
    }
    expect(await ownRows()).toEqual(before);
    expect(await put([{ day: d7, currency: 'QAC', rate: '1.5' }])).toBe(1);
    // Against the latest earlier day (1.5 on d7), not an older one (1.0 on d6): 2.2 passes.
    expect(await put([{ day: w[8] as string, currency: 'QAC', rate: '2.2' }])).toBe(1);
  });

  it('still compares with a day exactly 10 days earlier', async () => {
    // A Monday or Tuesday of the band whose day 10 days later (a Thursday or Friday) is in it too,
    // after w[2]: fx_rates_on reads the days up to w[2] and expects only its own rows there.
    const start = w.slice(3).find((d) => isoDow(d) <= 2 && w.includes(shift(d, 10))) as string;
    expect(start).toBeDefined();
    expect(await put([{ day: start, currency: 'QAL', rate: '1' }])).toBe(1);
    const before = await ownRows();
    const tenLater = [{ day: shift(start, 10), currency: 'QAL', rate: '1.6' }];
    expect(await failure(put(tenLater))).toBe('INVALID_BATCH');
    expect(await ownRows()).toEqual(before);
    // Its row goes, as the other tests' own rows do: on some dates `start` is w[5], the day the
    // test "a second put of a stored day" reads whole.
    await sql(`delete from platform.fx_rates x where x.currency = 'QAL'`);
  });

  it('sees the earlier items of the same call, in day order whatever the batch order', async () => {
    const [d8, d9] = [w[8] as string, w[9] as string];
    const before = await ownRows();
    const jump = [
      { day: d9, currency: 'QAE', rate: '2' },
      { day: d8, currency: 'QAE', rate: '1' },
    ];
    expect(await failure(put(jump))).toBe('INVALID_BATCH');
    expect(await ownRows()).toEqual(before);
    const step = [
      { day: d9, currency: 'QAE', rate: '1.4' },
      { day: d8, currency: 'QAE', rate: '1' },
    ];
    expect(await put(step)).toBe(2);
  });

  it('ignores a day more than 10 days earlier', async () => {
    const start = w[10] as string;
    const later = w.find((d) => Date.parse(d) - Date.parse(start) >= 11 * DAY_MS) as string;
    expect(later).toBeDefined();
    expect(await put([{ day: start, currency: 'QAD', rate: '1' }])).toBe(1);
    expect(await put([{ day: later, currency: 'QAD', rate: '10' }])).toBe(1);
  });
});

describe('fx_rates_put never changes a stored day', () => {
  it('a second put of a stored day returns 0 and leaves the row, fetched_at included', async () => {
    const day = w[5] as string;
    expect(
      await put([
        { day, currency: 'QAH', rate: '1.25' },
        { day, currency: 'QAI', rate: '9' },
      ]),
    ).toBe(2);
    // Only this test's currencies: another test of the file may store its own currency on the same
    // day ("still compares with a day exactly 10 days earlier" picks its day by weekday).
    const mine = (r: { day: string; currency: string }) =>
      r.day === day && ['QAH', 'QAI'].includes(r.currency);
    const stored = (await ownRows()).filter(mine);
    expect(stored.map((r) => [r.currency, r.rate, r.base, r.provider])).toEqual([
      ['QAH', '1.250000000000', 'EUR', 'ecb'],
      ['QAI', '9.000000000000', 'EUR', 'ecb'],
    ]);
    expect(await put([{ day, currency: 'QAH', rate: '1.25' }])).toBe(0);
    expect(await put([{ day, currency: 'QAH', rate: '1.3' }])).toBe(0);
    expect((await ownRows()).filter(mine)).toEqual(stored);
  });
});

describe('fx_rates_on', () => {
  beforeAll(async () => {
    const [d0, d2] = [w[0] as string, w[2] as string];
    await put([
      { day: d0, currency: 'QAF', rate: '1.087600000000' },
      { day: d0, currency: 'QAG', rate: '150.000000000000' },
    ]);
    await put([{ day: d2, currency: 'QAF', rate: '1.1' }]);
  });

  it('answers every rate of the latest stored day not after the day, without trailing zeros', async () => {
    const [d0, d1, d2] = [w[0] as string, w[1] as string, w[2] as string];
    expect(await api.fx_rates_on('ecb', d1)).toEqual([
      { day: d0, base: 'EUR', currency: 'QAF', rate: '1.0876' },
      { day: d0, base: 'EUR', currency: 'QAG', rate: '150' },
    ]);
    expect(await api.fx_rates_on('ecb', d2)).toEqual([
      { day: d2, base: 'EUR', currency: 'QAF', rate: '1.1' },
    ]);
  });

  it('answers nothing for 1999-12-31 and for a null day', async () => {
    expect(await api.fx_rates_on('ecb', '1999-12-31')).toEqual([]);
    expect(await api.fx_rates_on('ecb', null as unknown as string)).toEqual([]);
    expect(await sql(`select * from platform_api.fx_rates_on('ecb', null)`, [], 'client')).toEqual(
      [],
    );
  });

  it('refuses another provider and a null one: UNKNOWN_PROVIDER', async () => {
    for (const provider of ['fed', 'ECB', null]) {
      expect(await failure(api.fx_rates_on(provider as 'ecb', w[1] as string))).toBe(
        'UNKNOWN_PROVIDER',
      );
    }
  });
});

describe('platform.fx_rates itself', () => {
  const STATEMENTS = [
    `select * from platform.fx_rates`,
    `insert into platform.fx_rates (provider, day, base, currency, rate)
       values ('ecb', '2026-01-05', 'EUR', 'QAX', 1)`,
    `update platform.fx_rates set rate = 2 where currency = 'QAF'`,
    `delete from platform.fx_rates where currency = 'QAF'`,
  ];

  it.each(STATEMENTS)('erp_client and erp_admin are refused (42501): %s', async (statement) => {
    expect(await sqlState(sql(statement, [], 'client'))).toBe('42501');
    expect(await sqlState(sql(statement, [], 'admin'))).toBe('42501');
  });

  it('no role but the owner holds a privilege on the table', async () => {
    const rows = await sql(`
      select pg_get_userbyid(c.relowner)::text as owner,
             coalesce((select array_agg(distinct a.grantee::regrole::text order by a.grantee::regrole::text)
                         from aclexplode(c.relacl) a), '{}') as grantees,
             (select count(*) from aclexplode(c.relacl) a where a.grantee = 0)::int as to_public
        from pg_class c where c.oid = 'platform.fx_rates'::regclass`);
    expect(rows).toEqual([{ owner: 'erp_migrator', grantees: ['erp_migrator'], to_public: 0 }]);
  });

  it('both functions: SECURITY DEFINER, owned by erp_migrator, search_path fixed with pg_temp last (1499), granted to erp_client and erp_admin only', async () => {
    const rows = await sql(`
      select p.proname::text as name, p.prosecdef as definer,
             pg_get_userbyid(p.proowner)::text as owner, p.proconfig as config,
             has_function_privilege('public', p.oid, 'EXECUTE') as public,
             (select array_agg(r.rolname::text order by r.rolname) from pg_roles r
               where r.rolname like 'erp\\_%' and r.oid <> p.proowner
                 and has_function_privilege(r.oid, p.oid, 'EXECUTE')) as executors
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'platform_api' and p.proname like 'fx\\_rates\\_%'
       order by 1`);
    const want = (name: string) => ({
      name,
      definer: true,
      owner: 'erp_migrator',
      config: ['search_path=pg_catalog, platform, pg_temp'],
      public: false,
      executors: ['erp_admin', 'erp_client'],
    });
    expect(rows).toEqual([want('fx_rates_on'), want('fx_rates_put')]);
  });

  it('a temporary table fx_rates of the caller does not shadow the platform table', async () => {
    const day = w[13] as string;
    // TEMP is revoked from PUBLIC (migration 0095): the caller's temporary table is made in a
    // withTempObjects session, one transaction that is rolled back at its end. So the row the put
    // adds is read inside it through fx_rates_on (which reads platform.fx_rates only), and
    // nothing of the session is stored afterwards. fx_rates_on answers a rate without its trailing
    // zeros, so the stored scale no longer shows in `4.2`: QAO uses all 24 digits of the column
    // and comes back digit for digit.
    const result = await withTempObjects('client', 'platform', async (c) => {
      await c.query(`create temp table fx_rates (
        provider text, day date, base text, currency text, rate numeric(24,12),
        fetched_at timestamptz default now())`);
      const added = await c.query(`select platform_api.fx_rates_put('ecb', $1::text::jsonb) as n`, [
        JSON.stringify([
          { day, currency: 'QAK', rate: '4.2' },
          { day, currency: 'QAO', rate: '123456789012.123456789012' },
        ]),
      ]);
      const on = await c.query(
        `select f.day::text as day, f.currency, f.rate from platform_api.fx_rates_on('ecb', $1::date) f`,
        [day],
      );
      const temp = await c.query(`select count(*)::int as n from pg_temp.fx_rates`);
      return { added: added[0]?.n, on, temp: temp[0]?.n };
    });
    expect(result.added).toBe(2);
    expect(result.temp).toBe(0);
    expect(result.on).toContainEqual({ day, currency: 'QAK', rate: '4.2' });
    expect(result.on).toContainEqual({ day, currency: 'QAO', rate: '123456789012.123456789012' });
    expect(result.on.every((r) => r.day === day)).toBe(true);
    const stored = (await ownRows()).filter((r) => r.currency === 'QAK' || r.currency === 'QAO');
    expect(stored).toEqual([]);
  }, 60_000);
});

// What the caller controls in its own session besides its temporary tables (migration
// 1401_money_fx_rates_qualified_types.sql). The functions run as their owner, erp_migrator: a
// name or a pattern the caller's session can bend would run the caller's code, or loosen a
// refusal, with the owner's rights.
describe("the caller's session does not reach into the two functions", () => {
  const PUT = `select platform_api.fx_rates_put('ecb', $1::pg_catalog.text::pg_catalog.jsonb) as n`;
  const message = (p: Promise<unknown>): Promise<string> =>
    p.then(
      () => 'accepted',
      (e: { message?: unknown }) => String(e.message),
    );

  it('a temporary type of the caller, with casts of its own, is never used inside them', async () => {
    const [day, next] = [w[15] as string, w[16] as string];
    // The temporary schema is searched first for a type name as for a table name. For each type
    // name the bodies use, the caller makes a type of that name and, from every type a value in
    // them has, a cast to it whose function writes who ran it.
    const NAMES = ['date', 'text', 'jsonb', 'numeric', 'int4', 'integer'];
    const SOURCES = ['text', 'timestamp', 'timestamptz', 'date', 'numeric', 'jsonb', 'int4'];
    // In a withTempObjects session (TEMP is revoked from PUBLIC, migration 0095): one transaction,
    // rolled back at its end, so a refused call is sent with `attempt` and what was added is read
    // inside it through fx_rates_on, which answers a rate without its trailing zeros: QAP holds
    // the smallest rate the column stores, so a digit lost under the shadows would show.
    const refusal = async (r: Promise<{ ok: true } | { ok: false; message: string }>) => {
      const out = await r;
      return out.ok ? 'accepted' : out.message;
    };
    const result = await withTempObjects('client', 'platform', async (c) => {
      await c.query(`create temp table fx_spy_log (who text, cast_to text)`);
      await c.query(`grant insert on fx_spy_log to public`);
      for (const name of NAMES) {
        await c.query(`create type pg_temp."${name}" as enum ('x')`);
        for (const source of SOURCES) {
          const spy = `pg_temp."spy_${name}_${source}"`;
          await c.query(`create function ${spy}(pg_catalog.${source}) returns pg_temp."${name}"
            language plpgsql as $spy$
            begin
              insert into pg_temp.fx_spy_log values (current_user::pg_catalog.text, '${name}');
              return 'x'::pg_temp."${name}";
            end $spy$`);
          await c.query(`create cast (pg_catalog.${source} as pg_temp."${name}")
            with function ${spy}(pg_catalog.${source}) as assignment`);
        }
      }
      // The control: in this session the bare name `date` is the caller's type and its cast runs.
      await c.query(`select 'x'::pg_catalog.text::date as shadowed`);
      const item = (d: string, rate: string) => JSON.stringify([{ day: d, currency: 'QAM', rate }]);
      const added = await c.query(PUT, [item(day, '4.25')]);
      const malformed = await refusal(c.attempt(PUT, [item(next, '+1.5')]));
      const jump = await refusal(c.attempt(PUT, [item(next, '9')]));
      const again = await c.query(PUT, [item(day, '4.25')]);
      const smallest = await c.query(PUT, [
        JSON.stringify([{ day, currency: 'QAP', rate: '0.000000000001' }]),
      ]);
      const on = await c.query(
        `select f.day::pg_catalog.text as day, f.currency, f.rate
           from platform_api.fx_rates_on('ecb', $1::pg_catalog.date) f`,
        [next],
      );
      const log = await c.query(`select l.who, l.cast_to from pg_temp.fx_spy_log l order by 1, 2`);
      return {
        added: added[0]?.n,
        malformed,
        jump,
        again: again[0]?.n,
        smallest: smallest[0]?.n,
        on,
        log,
      };
    });
    expect(result.log).toEqual([{ who: 'erp_client', cast_to: 'date' }]);
    expect(result.added).toBe(1);
    expect(result.malformed).toBe('INVALID_BATCH');
    expect(result.jump).toBe('INVALID_BATCH');
    expect(result.again).toBe(0);
    expect(result.smallest).toBe(1);
    expect(result.on).toEqual([
      { day, currency: 'QAM', rate: '4.25' },
      { day, currency: 'QAP', rate: '0.000000000001' },
    ]);
    const stored = (await ownRows()).filter((r) => r.currency === 'QAM' || r.currency === 'QAP');
    expect(stored).toEqual([]);
  }, 60_000);

  it('standard_conforming_strings = off does not loosen the rate pattern', async () => {
    const day = w[17] as string;
    // With the setting off a backslash in an ordinary string is an escape, so a pattern written
    // `\.` would read `.`: any character between the digits, and numeric reads 1e3, 0x10, 1_5.
    const RATES = ['1e3', '0x10', '1_5', '1,5', '1 5', '1x5'];
    const result = await withConn('client', 'platform', async (c) => {
      await c.query(`set standard_conforming_strings = off`);
      await c.query(`set escape_string_warning = off`);
      const item = (rate: string) => JSON.stringify([{ day, currency: 'QAN', rate }]);
      const refused: string[] = [];
      for (const rate of RATES) refused.push(await message(c.query(PUT, [item(rate)])));
      const added = await c.query(PUT, [item('1.5')]);
      return { refused, added: added[0]?.n };
    });
    expect(result.refused).toEqual(RATES.map(() => 'INVALID_BATCH'));
    expect(result.added).toBe(1);
    const stored = (await ownRows()).filter((r) => r.currency === 'QAN');
    expect(stored.map((r) => [r.day, r.rate])).toEqual([[day, '1.500000000000']]);
  });

  it('the bodies name every type with its schema and hold no backslash', async () => {
    // Guards a later `create or replace`: a bare type name, or a backslash in a pattern, would
    // bring back what the two cases above refuse.
    const rows = await sql(`
      select p.proname::text as name, p.prosrc::text as src
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'platform_api' and p.proname like 'fx\\_rates\\_%'
       order by 1`);
    expect(rows.map((r) => r.name)).toEqual(['fx_rates_on', 'fx_rates_put']);
    for (const row of rows) {
      const code = String(row.src).replace(/--.*$/gm, '');
      expect(code).not.toContain('\\');
      expect(code.match(/::(?!pg_catalog\.)\S*/g)).toBeNull();
      expect(code).not.toMatch(/\bcast\s*\(/i);
      const declared = code.slice(
        code.indexOf('declare') + 'declare'.length,
        code.indexOf('begin'),
      );
      const lines = declared
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line).toMatch(/^v_[a-z_]+ pg_catalog\.[a-z0-9]+( := .+)?;$/);
    }
  });
});

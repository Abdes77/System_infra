// TADSS05b: the limits of advertising over all tenants (platform migration 4117,
// docs/design/part-41.md 4.9, Q41.1117, Q41.1136 and Q41.1137): the state of a platform, the ceiling
// on the exposure, the breaker. The functions are called as erp_client through `platformApi`. The
// file has a scratch database of its own: it commits a ceiling, stops and breakers, and the sum of
// the exposure and the count of failures take every tenant. Attack cases A8-1 to A8-4.
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attackCase } from '../../server/test/advertising/attacks/cases.ts';
import { ADS_BREAKER_REASONS, ADS_PLATFORM_KEYS, type AdsPlatformKey } from '../src/ads-lists.ts';
import type { PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DENIED = '42501';
const BIGGEST = Number.MAX_SAFE_INTEGER;
const TABLES = ['ads_platforms', 'ads_exposure', 'ads_failures'] as const;
const dbs = scratchDatabases('erp_tads_state_');
let db: ScratchDb;
let api: PlatformApi;
let owner: postgres.Sql;
/** How many values each row of `ads_platforms` had filled before the first test. */
let made: number[];

beforeAll(async () => {
  db = await dbs.createMigrated();
  api = platformApi('client', db.env);
  owner = db.connect('migrator');
  await owner`insert into platform.plans (key, name) values ('ads', 'Testing')`;
  await owner`insert into platform.databases (id, region) values ('one', 'eu')`;
  const rows = await owner`
    select num_nonnulls(stopped_at, stopped_by, reason, sealed_at, breaker_until, breaker_reason,
                        exposure_max_usd_cents) as filled from platform.ads_platforms`;
  made = rows.map((r) => Number(r.filled));
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await owner`delete from platform.ads_exposure`;
  await owner`delete from platform.ads_failures`;
  await owner`
    update platform.ads_platforms
       set stopped_at = null, stopped_by = null, reason = null, sealed_at = null,
           breaker_until = null, breaker_reason = null, exposure_max_usd_cents = null`;
});

/** `n` tenants of the scratch database. */
async function tenants(n: number, status = 'active'): Promise<string[]> {
  const ids = Array.from({ length: n }, () => newId());
  await owner`
    insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
    select id, 'State', 's' || replace(id::text, '-', ''), ${status}, 'eu', 'one', 'ads'
      from unnest(${ids}::uuid[]) id`;
  return ids;
}
async function tenant(status = 'active'): Promise<string> {
  return (await tenants(1, status))[0] as string;
}

const ceiling = (usdCents: number | null) =>
  owner`update platform.ads_platforms set exposure_max_usd_cents = ${usdCents} where platform = 'all'`;

/** Plants the exposure of a tenant as the owner. */
const hold = (id: string, worst: number, budget = 0) =>
  owner`insert into platform.ads_exposure values (${id}, ${worst}, ${budget})`;

/** Plants `n` failures of a tenant at a time. */
const fail = (id: string, n: number, at: string, platform: AdsPlatformKey = 'google') =>
  owner`
    insert into platform.ads_failures (platform, tenant_id, at)
    select ${platform}, ${id}, ${at} from generate_series(1, ${n}::int)`;

/** The row of a tenant, as [exposure, hint]; null without one. */
async function held(id: string): Promise<[number, number] | null> {
  const [r] = await owner`select * from platform.ads_exposure where tenant_id = ${id}`;
  return r ? [Number(r.worst_usd_cents), Number(r.budget_usd_cents)] : null;
}

/** The sum of all exposure. */
async function sum(): Promise<number> {
  const [r] = await owner`select coalesce(sum(worst_usd_cents), 0) as s from platform.ads_exposure`;
  return Number(r?.s);
}

/** The breaker of a platform: when it ends (ISO text, or `infinity`), why, and `updated_at` in ms. */
async function breakerOf(platform: string) {
  const [r] = await owner`
    select breaker_until, breaker_until = 'infinity' as forever, breaker_reason, updated_at
      from platform.ads_platforms where platform = ${platform}`;
  return {
    until: r?.forever ? 'infinity' : ((r?.breaker_until as Date | null)?.toISOString() ?? null),
    reason: r?.breaker_reason as string | null,
    updatedAt: Number(r?.updated_at),
  };
}

/** Every row of the three tables as text, to compare what a call wrote. */
async function everything(): Promise<string[]> {
  const rows = await owner`
    select x::text as r from platform.ads_platforms x
    union all select x::text from platform.ads_exposure x
    union all select x::text from platform.ads_failures x order by 1`;
  return rows.map((r) => String(r.r));
}

const fromNow = (ms: number, base = Date.now()): string => new Date(base + ms).toISOString();

/** `resolved`, or how a call was refused: the constraint, the code of our own, or the SQLSTATE. */
async function outcome(call: PromiseLike<unknown>): Promise<string> {
  try {
    await call;
    return 'resolved';
  } catch (e) {
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name ?? code ?? String(e);
  }
}

describe('the tables', () => {
  it('the migration makes one row for each platform and `all`, with every value null: no ceiling', async () => {
    const rows = await owner`select platform from platform.ads_platforms`;
    expect(rows.map((r) => String(r.platform)).sort()).toEqual(
      [...ADS_PLATFORM_KEYS, 'all'].sort(),
    );
    expect(made).toEqual(Array(7).fill(0));
  });

  it('the lists of ads-lists.ts are those the database checks', async () => {
    const listed = async (name: string) => {
      const [c] = await owner`
        select pg_get_constraintdef(oid) as def from pg_constraint where conname = ${name}`;
      return [...String(c?.def).matchAll(/'([^']*)'/g)].map((m) => m[1]);
    };
    expect(await listed('ads_platforms_platform_check')).toEqual([...ADS_PLATFORM_KEYS, 'all']);
    expect(await listed('ads_failures_platform_check')).toEqual([...ADS_PLATFORM_KEYS]);
    expect(await listed('ads_platforms_breaker_reason_check')).toEqual([...ADS_BREAKER_REASONS]);
  });

  const set = (columns: string, platform = 'google') =>
    owner.unsafe(`update platform.ads_platforms set ${columns} where platform = '${platform}'`);
  const failure = (id: string, platform = 'google', rowId = newId()) =>
    owner`insert into platform.ads_failures values (${rowId}, ${platform}, ${id}, now())`;

  /** Constraint -> the statements it refuses, each of them alone. */
  const REFUSED: Record<string, (id: string) => PromiseLike<unknown>[]> = {
    ads_platforms_pkey: () => [
      owner`insert into platform.ads_platforms (platform) values ('google')`,
    ],
    ads_platforms_platform_check: () => [
      owner`insert into platform.ads_platforms (platform) values ('Google')`,
    ],
    ads_platforms_breaker_reason_check: () => [
      set(`breaker_until = 'infinity', breaker_reason = 'free_text'`),
    ],
    ads_platforms_breaker_check: () => [
      set(`breaker_until = 'infinity'`),
      set(`breaker_reason = 'failures'`),
    ],
    ads_platforms_exposure_max_check: () => [
      set('exposure_max_usd_cents = 1'),
      set('exposure_max_usd_cents = -1', 'all'),
      set(`exposure_max_usd_cents = ${BIGGEST} + 1::bigint`, 'all'),
    ],
    ads_platforms_updated_at_check: () => [set(`updated_at = 'infinity'`)],
    ads_exposure_pkey: (id) => [
      owner`insert into platform.ads_exposure values (${id}, 1), (${id}, 2)`,
    ],
    ads_exposure_tenant_id_fkey: () => [hold(newId(), 1)],
    ads_exposure_worst_usd_cents_check: (id) => [
      hold(id, -1),
      owner.unsafe(`insert into platform.ads_exposure values ('${id}', ${BIGGEST} + 1::bigint)`),
    ],
    ads_exposure_budget_usd_cents_check: (id) => [
      hold(id, 0, -1),
      owner.unsafe(`insert into platform.ads_exposure values ('${id}', 0, ${BIGGEST} + 1::bigint)`),
    ],
    ads_failures_pkey: (id) => [
      owner`
        insert into platform.ads_failures
        select ${newId()}::uuid, 'google', ${id}, now() from generate_series(1, 2)`,
    ],
    ads_failures_platform_check: (id) => [failure(id, 'all'), failure(id, 'x')],
    ads_failures_tenant_id_fkey: () => [failure(newId())],
  };

  it('every constraint of the catalog has a case here', async () => {
    const found = await owner`
      select conname::text as name from pg_constraint
       where conrelid in ('platform.ads_platforms'::regclass, 'platform.ads_exposure'::regclass,
                          'platform.ads_failures'::regclass)
         and contype <> 'n'`;
    expect(found.map((r) => String(r.name)).sort()).toEqual(Object.keys(REFUSED).sort());
  });

  it.each(Object.keys(REFUSED))('%s refuses its wrong rows', async (name) => {
    const before = await everything();
    for (const statement of REFUSED[name]?.(await tenant()) ?? []) {
      expect(await outcome(statement)).toBe(name);
    }
    expect(await everything()).toEqual(before);
  });

  it('the client role is refused on the three tables, the admin role is not', async () => {
    const id = await tenant();
    const verbs = (table: (typeof TABLES)[number]) =>
      ({
        ads_platforms: [
          'select * from platform.ads_platforms',
          `insert into platform.ads_platforms (platform) values ('google') on conflict do nothing`,
          `update platform.ads_platforms set exposure_max_usd_cents = 5 where platform = 'all'`,
          `delete from platform.ads_platforms where platform = 'none'`,
        ],
        ads_exposure: [
          'select * from platform.ads_exposure',
          `insert into platform.ads_exposure values ('${id}', 1)`,
          'update platform.ads_exposure set worst_usd_cents = 0',
          'delete from platform.ads_exposure',
        ],
        ads_failures: [
          'select * from platform.ads_failures',
          `insert into platform.ads_failures (platform, tenant_id, at) values ('google', '${id}', now())`,
          `update platform.ads_failures set platform = 'meta'`,
          'delete from platform.ads_failures',
        ],
      })[table];
    const [client, admin] = [db.connect('client'), db.connect('admin')];
    for (const table of TABLES) {
      for (const text of verbs(table)) {
        expect(await outcome(client.unsafe(text)), `client: ${text}`).toBe(DENIED);
        expect(await outcome(admin.unsafe(text)), `admin: ${text}`).toBe('resolved');
      }
    }
  });
});

describe('updated_at of ads_platforms', () => {
  it('two writes with one time, one with an earlier time and one that names none all move it forward', async () => {
    const admin = db.connect('admin');
    const at = fromNow(MINUTE);
    const seen: number[] = [];
    for (const time of [at, at, fromNow(-DAY), null]) {
      if (time) {
        await admin`update platform.ads_platforms set updated_at = ${time} where platform = 'meta'`;
      } else {
        await admin`update platform.ads_platforms set reason = 'x' where platform = 'meta'`;
      }
      seen.push((await breakerOf('meta')).updatedAt);
    }
    const first = Date.parse(at);
    expect(seen).toEqual([first, first + 1, first + 2, first + 3]);
  });

  it('a second trip of a breaker that is open for ever answers false and moves it', async () => {
    const id = await tenant();
    const at = fromNow(0);
    expect(await api.ads_breaker_open('tiktok', id, 'over_limit', at)).toBe(true);
    const once = await breakerOf('tiktok');
    expect(once).toMatchObject({ until: 'infinity', reason: 'over_limit' });
    expect(await api.ads_breaker_open('tiktok', id, 'over_limit', at)).toBe(false);
    expect(await breakerOf('tiktok')).toEqual({ ...once, updatedAt: once.updatedAt + 1 });
  });
});

describe('ads_platform_state', () => {
  const NONE = { stopped: false, sealed: false, breaker: false };
  const everyState = async (now: string | null = null) =>
    Object.fromEntries(
      await Promise.all(
        [...ADS_PLATFORM_KEYS, 'all' as const].map(
          async (p) => [p, await api.ads_platform_state(p, now)] as const,
        ),
      ),
    );

  it.each([
    ['stopped', 'stopped_at = now()'],
    ['sealed', 'sealed_at = now()'],
    ['breaker', `breaker_until = 'infinity', breaker_reason = 'over_limit'`],
  ])('%s: of the platform alone, or of every platform by the row `all`', async (key, columns) => {
    const none = Object.fromEntries([...ADS_PLATFORM_KEYS, 'all'].map((p) => [p, NONE]));
    expect(await everyState()).toEqual(none);
    await owner.unsafe(`update platform.ads_platforms set ${columns} where platform = 'meta'`);
    expect(await everyState()).toEqual({ ...none, meta: { ...NONE, [key]: true } });
    await owner.unsafe(`update platform.ads_platforms set ${columns} where platform = 'all'`);
    const every = Object.keys(none).map((p) => [p, { ...NONE, [key]: true }]);
    expect(await everyState()).toEqual(Object.fromEntries(every));
  });

  it('a breaker ends at its time, for the platform and for `all`', async () => {
    const end = Date.now() + MINUTE;
    for (const platform of ['google', 'all']) {
      await owner`
        update platform.ads_platforms
           set breaker_until = ${fromNow(0, end)}, breaker_reason = 'failures'
         where platform = ${platform}`;
      const state = (ms: number) => api.ads_platform_state('google', fromNow(ms, end));
      expect((await state(-1)).breaker, platform).toBe(true);
      expect((await state(0)).breaker, platform).toBe(false);
      await owner`update platform.ads_platforms set breaker_until = null, breaker_reason = null`;
    }
  });

  it('an unknown platform and a missing row `all` are refused, never "not stopped"', async () => {
    for (const platform of ['', 'Google', 'none', null]) {
      expect(await outcome(api.ads_platform_state(platform as never, null))).toBe(
        'UNKNOWN_PLATFORM',
      );
    }
    await owner`begin`;
    await owner`delete from platform.ads_platforms where platform = 'all'`;
    const call = owner`select * from platform_api.ads_platform_state('google', null)`;
    await expect(call).rejects.toThrow('UNKNOWN_PLATFORM');
    await owner`rollback`;
  });
});

describe('the exposure', () => {
  const crowd = attackCase('A8-1');
  it(`${crowd.id} ${crowd.title}: seven fit, and the sum never passes the ceiling`, async () => {
    await ceiling(700_000);
    const ids = await tenants(50);
    const conns = ids.map(() => db.connect('client'));
    try {
      await Promise.all(conns.map((c) => c`select 1`));
      const round = async () => {
        const answers = await Promise.all(
          conns.map(
            (c, i) => c`select platform_api.ads_exposure_put(${ids[i] as string}, 100000) as fits`,
          ),
        );
        return ids.filter((_, i) => answers[i]?.[0]?.fits === true).sort();
      };
      const fit = await round();
      expect(fit).toHaveLength(7);
      const rows =
        await owner`select tenant_id, worst_usd_cents::int as c from platform.ads_exposure`;
      expect(rows.map((r) => String(r.tenant_id)).sort()).toEqual(fit);
      expect(rows.map((r) => r.c)).toEqual(Array(7).fill(100_000));
      expect(await sum()).toBe(700_000);
      const before = await everything();
      expect(await round()).toEqual(fit);
      expect(await everything()).toEqual(before);
    } finally {
      await Promise.all(conns.map((c) => c.end()));
    }
  });

  const greedy = attackCase('A8-2');
  it(`${greedy.id} ${greedy.title}: the refused wish blocks nobody, and no ceiling means no`, async () => {
    const [t1, t2, t3] = (await tenants(3)) as [string, string, string];
    await ceiling(700_000);
    await hold(t2, 100_000);
    await hold(t1, 300_000);
    for (const wish of [1_000_000_000_000, 600_001, BIGGEST]) {
      expect(await api.ads_exposure_put(t1, wish), String(wish)).toBe(false);
      expect(await held(t1)).toEqual([300_000, 0]);
    }
    expect(await api.ads_exposure_put(t1, 100_000)).toBe(true);
    expect(await held(t1)).toEqual([300_000, 0]);
    expect(await api.ads_exposure_put(t3, 100_000)).toBe(true);
    await ceiling(null);
    expect(await api.ads_exposure_put(t3, 100_001)).toBe(false);
    expect(await held(t3)).toEqual([100_000, 0]);
    expect(await sum()).toBe(500_000);
  });

  it('to the cent: the whole rest fits, one cent more does not; a ceiling of 0 allows 0 only', async () => {
    const [a, c] = (await tenants(2)) as [string, string];
    await ceiling(1000);
    expect(await api.ads_exposure_put(a, 400)).toBe(true);
    expect(await api.ads_exposure_put(c, 601)).toBe(false);
    expect(await held(c)).toBeNull();
    expect(await api.ads_exposure_put(c, 600)).toBe(true);
    await ceiling(0);
    await owner`delete from platform.ads_exposure`;
    expect(await api.ads_exposure_put(a, 0)).toBe(true);
    expect(await api.ads_exposure_put(a, 1)).toBe(false);
  });

  it('the higher value stays, and counts: under a lowered ceiling a small wish does not pass', async () => {
    const id = await tenant();
    await ceiling(1000);
    expect(await api.ads_exposure_put(id, 900)).toBe(true);
    expect(await api.ads_exposure_put(id, 100)).toBe(true);
    expect(await held(id)).toEqual([900, 0]);
    await ceiling(500);
    expect(await api.ads_exposure_put(id, 100)).toBe(false);
    expect(await held(id)).toEqual([900, 0]);
    expect(await api.ads_exposure_put(id, 100, true)).toBe(true);
    expect(await api.ads_exposure_put(id, 500)).toBe(true);
    expect(await held(id)).toEqual([500, 0]);
  });

  it('exact lowers whatever the ceiling, and never raises past it', async () => {
    const [a, c] = (await tenants(2)) as [string, string];
    await hold(a, 400);
    await hold(c, 500);
    await ceiling(1000);
    expect(await api.ads_exposure_put(a, 501, true)).toBe(false);
    expect(await held(a)).toEqual([400, 0]);
    expect(await api.ads_exposure_put(a, 500, true)).toBe(true);
    for (const [max, value] of [
      [600, 450],
      [10, 440],
      [null, 430],
      [null, 430],
    ] as const) {
      await ceiling(max);
      expect(await api.ads_exposure_put(a, value, true), String(max)).toBe(true);
      expect(await held(a)).toEqual([value, 0]);
      expect(await api.ads_exposure_put(a, value + 1, true), String(max)).toBe(false);
      expect(await held(a)).toEqual([value, 0]);
    }
    // No third argument in SQL is no `exact`, and so is null.
    await owner`select platform_api.ads_exposure_put(${a}, 1)`;
    await owner`select platform_api.ads_exposure_put(${a}, 1, null)`;
    expect(await held(a)).toEqual([430, 0]);
    expect(await held(c)).toEqual([500, 0]);
  });

  it('no ceiling: false for any value, and nothing is written', async () => {
    const id = await tenant();
    for (const exact of [false, true]) {
      expect(await api.ads_exposure_put(id, 1, exact)).toBe(false);
    }
    expect(await api.ads_exposure_put(id, 0)).toBe(false);
    expect(await held(id)).toBeNull();
  });

  it('a hint of any size changes no answer, and a call for one tenant writes no other', async () => {
    const [a, c, other] = (await tenants(3)) as [string, string, string];
    await hold(other, 200, 7);
    /** The same calls with and without hints; the answers and the exposure of all. */
    const play = async (hint: number | null) => {
      const answers: boolean[] = [];
      await owner`delete from platform.ads_exposure where tenant_id <> ${other}`;
      const note = async (id: string) => {
        if (hint !== null) await api.ads_budget_note(id, hint);
      };
      for (const [max, id, value, exact] of [
        [1000, a, 500, false],
        [1000, c, 301, false],
        [1000, c, 300, false],
        [1000, a, 100, true],
        [1000, c, 700, false],
        [1000, c, 701, false],
        [null, c, 1, false],
        [null, c, 1, true],
      ] as const) {
        await ceiling(max);
        await note(a);
        await note(c);
        answers.push(await api.ads_exposure_put(id, value, exact));
      }
      return { answers, worst: [(await held(a))?.[0], (await held(c))?.[0]] };
    };
    const plain = await play(null);
    expect(plain).toEqual({
      answers: [true, false, true, true, true, false, false, true],
      worst: [100, 1],
    });
    for (const hint of [0, 1, BIGGEST]) {
      expect(await play(hint), String(hint)).toEqual(plain);
      expect(await held(a)).toEqual([100, hint]);
    }
    expect(await held(other)).toEqual([200, 7]);
  });

  it('a hint alone makes a row without exposure, keeps the exposure, and does not wait for the row `all`', async () => {
    const id = await tenant();
    await ceiling(100);
    const other = db.connect('migrator');
    await other`begin`;
    await other`select 1 from platform.ads_platforms where platform = 'all' for update`;
    await api.ads_budget_note(id, 5000);
    expect(await held(id)).toEqual([0, 5000]);
    await other`rollback`;
    expect(await api.ads_exposure_put(id, 100)).toBe(true);
    await api.ads_budget_note(id, 0);
    expect(await held(id)).toEqual([100, 0]);
  });

  it('a closed and an unknown tenant write nothing; an amount that is none is refused', async () => {
    const [closed, open] = [await tenant('closed'), await tenant()];
    await ceiling(1000);
    await hold(closed, 50, 60);
    const before = await everything();
    for (const id of [closed, newId()]) {
      for (const exact of [false, true]) {
        expect(await api.ads_exposure_put(id, 10, exact)).toBe(false);
      }
      await api.ads_budget_note(id, 10);
    }
    for (const [amount, code] of [
      [-1, 'INVALID_AMOUNT'],
      [BIGGEST + 1, 'INVALID_AMOUNT'],
      [null, 'INVALID_AMOUNT'],
      [1.5, '22P02'],
      [Number.NaN, '22P02'],
    ] as const) {
      expect(await outcome(api.ads_exposure_put(open, amount as number)), `${amount}`).toBe(code);
      expect(await outcome(api.ads_budget_note(open, amount as number)), `${amount}`).toBe(code);
    }
    expect(await everything()).toEqual(before);
  });

  it('the exposure of a closed tenant still counts: its campaigns may go on spending', async () => {
    const [closing, open] = (await tenants(2)) as [string, string];
    await ceiling(1000);
    expect(await api.ads_exposure_put(closing, 300)).toBe(true);
    await owner`update platform.tenants set status = 'closed' where id = ${closing}`;
    expect(await api.ads_exposure_put(closing, 0, true)).toBe(false);
    expect(await api.ads_exposure_put(open, 701)).toBe(false);
    expect(await api.ads_exposure_put(open, 700)).toBe(true);
    expect(await held(closing)).toEqual([300, 0]);
    expect(await sum()).toBe(1000);
  });

  it('beside a deletion of the tenant it waits, writes nothing and lets the next one in', async () => {
    const [gone, next] = (await tenants(2)) as [string, string];
    await ceiling(1000);
    await hold(gone, 100);
    // The statements of `tenants.delete`, in its order, with the put arriving between them.
    const [admin, client] = [db.connect('admin'), db.connect('client')];
    const [backend] = await client`select pg_backend_pid() as pid`;
    await admin`begin`;
    await admin`delete from platform.ads_exposure where tenant_id = ${gone}`;
    const put = client`select platform_api.ads_exposure_put(${gone}, 500) as fits`.execute();
    const waits = async () =>
      (await owner`select cardinality(pg_blocking_pids(${backend?.pid})) as n`)[0]?.n === 1;
    await expect.poll(waits, { interval: 10 }).toBe(true);
    const behind = api.ads_exposure_put(next, 1000);
    await admin`delete from platform.ads_failures where tenant_id = ${gone}`;
    await admin`delete from platform.tenants where id = ${gone}`;
    await admin`commit`;
    expect((await put)[0]?.fits).toBe(false);
    expect(await behind).toBe(true);
    expect(await sum()).toBe(1000);
  });

  it('a transaction with one snapshot is refused: it would not see what others committed', async () => {
    const id = await tenant();
    await ceiling(1000);
    const client = db.connect('client');
    for (const call of [
      `select platform_api.ads_exposure_put('${id}', 1)`,
      `select platform_api.ads_failure_note('google', '${id}', null)`,
    ]) {
      await client`begin isolation level repeatable read`;
      await expect(client.unsafe(call)).rejects.toThrow('needs a read committed transaction');
      await client`rollback`;
    }
  });
});

describe('the breaker', () => {
  const endless = attackCase('A8-3');
  it(`${endless.id} ${endless.title}: the third tenant's seventh failure opens it, for 60 minutes`, async () => {
    const [t1, t2, t3] = (await tenants(3)) as [string, string, string];
    /** `n` calls of one tenant, one after the other, on one connection. */
    const note = async (id: string, n: number) => {
      const rows = await db.connect('client')`
        select platform_api.ads_failure_note('google', ${id}, null) as opened
          from generate_series(1, ${n}::int)`;
      return rows.map((r) => r.opened);
    };
    expect(new Set(await note(t1, 1000))).toEqual(new Set([false]));
    expect(await note(t2, 7)).toEqual(Array(7).fill(false));
    expect((await breakerOf('google')).until).toBeNull();
    expect(await note(t3, 6)).toEqual(Array(6).fill(false));
    const before = Date.now();
    expect(await api.ads_failure_note('google', t3, null)).toBe(true);
    const opened = await breakerOf('google');
    expect(opened.reason).toBe('failures');
    const length = Date.parse(opened.until ?? '') - before;
    expect(Math.abs(length - 60 * MINUTE)).toBeLessThan(MINUTE / 2);
    for (const platform of ADS_PLATFORM_KEYS) {
      const { breaker } = await api.ads_platform_state(platform, null);
      expect(breaker, platform).toBe(platform === 'google');
    }
    const [r] = await owner`select count(*)::int as n from platform.ads_failures`;
    expect(r?.n).toBe(1014);
  });

  const noReason = attackCase('A8-4');
  it(`${noReason.id} ${noReason.title}: nothing is written, and one open for ever is not shortened`, async () => {
    const [t1, t2] = (await tenants(2)) as [string, string];
    const t3 = await tenant('closed');
    expect(await api.ads_breaker_open('google', t1, 'over_limit', null)).toBe(true);
    const before = await everything();
    expect(await api.ads_breaker_open('meta', t3, 'over_limit', null)).toBe(false);
    for (const reason of ['free_text', 'failures', null]) {
      const call = api.ads_breaker_open('meta', t1, reason as never, null);
      expect(await outcome(call), String(reason)).toBe('INVALID_REASON');
    }
    expect(await api.ads_breaker_open('meta', newId(), 'over_limit', null)).toBe(false);
    expect(await everything()).toEqual(before);
    expect((await api.ads_platform_state('meta', null)).breaker).toBe(false);

    const once = await breakerOf('google');
    for (const id of [t1, t2, await tenant()]) {
      for (let n = 0; n < 7; n += 1) {
        expect(await api.ads_failure_note('google', id, null)).toBe(false);
      }
    }
    expect(await breakerOf('google')).toEqual({ ...once, until: 'infinity', reason: 'over_limit' });
  });

  it('counts the 10 minutes before the time given, of its platform only', async () => {
    const [a, c, d] = (await tenants(3)) as [string, string, string];
    const now = Date.now();
    const at = (ms: number) => fromNow(ms, now);
    await fail(a, 7, at(0));
    await fail(c, 7, at(1 - 10 * MINUTE));
    await fail(d, 5, at(0));
    // Neither counts: a moment too old, and another platform.
    await fail(d, 5, at(-10 * MINUTE));
    await fail(d, 5, at(0), 'meta');
    expect(await api.ads_failure_note('google', d, at(0))).toBe(false);
    expect(await api.ads_failure_note('google', d, at(0))).toBe(true);
    expect(await breakerOf('google')).toMatchObject({ until: at(60 * MINUTE), reason: 'failures' });
    // More failures while it is open move its end, and open nothing anew.
    expect(await api.ads_failure_note('google', d, at(1))).toBe(false);
    expect((await breakerOf('google')).until).toBe(at(60 * MINUTE));
    await fail(await tenant(), 7, at(0));
    expect(await api.ads_failure_note('google', d, at(1))).toBe(false);
    expect((await breakerOf('google')).until).toBe(at(60 * MINUTE + 1));
    // It has ended: the next one opens it again. An over-limit makes it endless, just now.
    await owner`
      update platform.ads_platforms set breaker_until = ${at(1)} where platform = 'google'`;
    expect(await api.ads_failure_note('google', d, at(1))).toBe(true);
    expect(await api.ads_breaker_open('google', a, 'over_limit', at(1))).toBe(true);
    expect(await breakerOf('google')).toMatchObject({ until: 'infinity', reason: 'over_limit' });
  });

  it('of 21 failures at one moment on 21 connections exactly one opens it', async () => {
    const ids = await tenants(21);
    const conns = ids.map(() => db.connect('client'));
    try {
      await Promise.all(conns.map((c) => c`select 1`));
      const now = Date.now();
      const answers = await Promise.all(
        conns.map(
          (c, i) => c`
            select platform_api.ads_failure_note(
              'linkedin', ${ids[i] as string}, ${fromNow(-i * 1000, now)}::timestamptz) as opened`,
        ),
      );
      expect(answers.filter((r) => r[0]?.opened === true)).toHaveLength(1);
      expect((await api.ads_platform_state('linkedin', null)).breaker).toBe(true);
    } finally {
      await Promise.all(conns.map((c) => c.end()));
    }
  });

  it('a failure that waits for another, not yet committed one counts it, though its time is earlier', async () => {
    const [a, c, d] = (await tenants(3)) as [string, string, string];
    const now = Date.now();
    await fail(a, 7, fromNow(-MINUTE, now));
    await fail(c, 7, fromNow(-MINUTE, now));
    await fail(d, 5, fromNow(-MINUTE, now));
    const note = `select platform_api.ads_failure_note('google', $1, $2::timestamptz) as opened`;
    const [one, two] = [db.connect('client'), db.connect('client')];
    const [backend] = await two`select pg_backend_pid() as pid`;
    await one`begin`;
    expect((await one.unsafe(note, [d, fromNow(0, now)]))[0]?.opened).toBe(false);
    const second = two.unsafe(note, [d, fromNow(-2000, now)]).execute();
    const waits = async () =>
      (await owner`select cardinality(pg_blocking_pids(${backend?.pid})) as n`)[0]?.n === 1;
    await expect.poll(waits, { interval: 10 }).toBe(true);
    await one`commit`;
    expect((await second)[0]?.opened).toBe(true);
  });

  it('a row older than a day goes, at most 100 per call, and one that somebody holds is passed by', async () => {
    const [a, c] = (await tenants(2)) as [string, string];
    const now = Date.now();
    await fail(a, 150, fromNow(-DAY - 1, now), 'meta');
    await fail(c, 1, fromNow(-DAY - 2, now), 'google');
    await fail(a, 3, fromNow(-DAY, now));
    const left = async () => {
      const [r] = await owner`
        select count(*)::int as n, count(*) filter (where tenant_id = ${c})::int as held
          from platform.ads_failures`;
      return [r?.n, r?.held];
    };
    const deletion = db.connect('admin');
    await deletion`begin`;
    await deletion`delete from platform.ads_failures where tenant_id = ${c}`;
    await api.ads_failure_note('google', a, fromNow(0, now));
    await deletion`rollback`;
    expect(await left()).toEqual([1 + 50 + 3 + 1, 1]);
    await api.ads_failure_note('google', a, fromNow(0, now));
    expect(await left()).toEqual([3 + 2, 0]);
  });

  it('a closed or unknown tenant notes nothing; `all` and an unknown platform are refused', async () => {
    const [closed, open] = [await tenant('closed'), await tenant()];
    await fail(open, 1, fromNow(-2 * DAY));
    const before = await everything();
    for (const id of [closed, newId(), null as never]) {
      expect(await api.ads_failure_note('google', id, null)).toBe(false);
    }
    for (const platform of ['all', 'x', null] as never[]) {
      expect(await outcome(api.ads_failure_note(platform, open, null))).toBe('UNKNOWN_PLATFORM');
      expect(await outcome(api.ads_breaker_open(platform, open, 'over_limit', null))).toBe(
        'UNKNOWN_PLATFORM',
      );
    }
    expect(await everything()).toEqual(before);
  });
});

describe('the time a caller names', () => {
  it('4 minutes pass, 6 minutes and infinity are refused by every function that takes one', async () => {
    const id = await tenant();
    const calls = {
      state: (now: string) => api.ads_platform_state('google', now),
      failure: (now: string) => api.ads_failure_note('google', id, now),
      breaker: (now: string) => api.ads_breaker_open('google', id, 'over_limit', now),
    };
    const before = await everything();
    for (const [name, call] of Object.entries(calls)) {
      for (const now of [fromNow(6 * MINUTE), fromNow(-6 * MINUTE), 'infinity', '-infinity']) {
        expect(await outcome(call(now)), `${name} ${now}`).toBe('ADS_CLOCK');
      }
    }
    expect(await everything()).toEqual(before);
    for (const [name, call] of Object.entries(calls)) {
      for (const now of [fromNow(4 * MINUTE), fromNow(-4 * MINUTE)]) {
        expect(await outcome(call(now)), `${name} ${now}`).toBe('resolved');
      }
    }
  });
});

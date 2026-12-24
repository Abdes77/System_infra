// TADSS05a: which tenants are due for a run of advertising (`platform.ads_due`, platform migration
// 4115, docs/design/part-41.md 7, Q41.1106 and Q41.1117) and the check of the time a caller names
// (`platform.ads_checked_now`, `platform.ads_test_clock`). The functions are called as erp_client
// through `platformApi`. The file has a scratch database of its own: a claim takes every tenant
// that is due, and the row of the test clock may stand in no shared database. The cases of the
// real clock come first; the simulated ones put the row in and take it out again.
import type postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attackCase } from '../../server/test/advertising/attacks/cases.ts';
import { ADS_DUE_KINDS, type AdsDueKind } from '../src/ads-lists.ts';
import type { PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi, withinLimits } from '../src/platform-api.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DENIED = '42501';
const dbs = scratchDatabases('erp_tads_due_');
let db: ScratchDb;
let api: PlatformApi;
let owner: postgres.Sql;

beforeAll(async () => {
  db = await dbs.createMigrated();
  api = platformApi('client', db.env);
  owner = db.connect('migrator');
  await owner`insert into platform.plans (key, name) values ('ads', 'Testing')`;
  await owner`insert into platform.databases (id, region) values ('one', 'eu'), ('two', 'eu')`;
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await owner`delete from platform.ads_due`;
});

/** The connections of the running test. Kept to the end of the file they were 34 of the server's 100. */
const opened: postgres.Sql[] = [];
function open(role: Parameters<ScratchDb['connect']>[0]): postgres.Sql {
  const sql = db.connect(role);
  opened.push(sql);
  return sql;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((sql) => sql.end({ timeout: 5 })));
});

/** A tenant of the scratch database. */
async function tenant(databaseId = 'one', status = 'active'): Promise<string> {
  const id = newId();
  await owner`
    insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
    values (${id}, 'Due', ${`d${id.replaceAll('-', '')}`}, ${status}, 'eu', ${databaseId}, 'ads')`;
  return id;
}

/** Plants a row as the owner: due at `dueAt`, not woken. */
async function plant(id: string, dueAt: string, kind: AdsDueKind = 'watch'): Promise<void> {
  await owner`insert into platform.ads_due values (${id}, ${kind}, ${dueAt}, false)`;
}

/** The row of a tenant: its time as ISO text, and `woken`; null without one. */
async function rowOf(id: string, kind: AdsDueKind = 'watch') {
  const [r] = await owner`
    select due_at, woken from platform.ads_due where tenant_id = ${id} and kind = ${kind}`;
  return r ? { due: (r.due_at as Date).toISOString(), woken: r.woken as boolean } : null;
}

const fromNow = (ms: number): string => new Date(Date.now() + ms).toISOString();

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
  it('the test clock is made empty', async () => {
    expect(await owner`select * from platform.ads_test_clock`).toEqual([]);
  });

  it('ADS_DUE_KINDS is the list the database checks, and each kind is accepted', async () => {
    const [check] = await owner`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'ads_due_kind_check'`;
    const listed = [...String(check?.def).matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(listed).toEqual([...ADS_DUE_KINDS]);
    const id = await tenant();
    for (const kind of ADS_DUE_KINDS) await api.ads_due_put(id, kind, fromNow(DAY));
    expect(await owner`select 1 from platform.ads_due where tenant_id = ${id}`).toHaveLength(9);
  });

  /** Constraint -> the statements it refuses, run one after the other; the last one is refused. */
  const REFUSED: Record<string, (id: string) => postgres.PendingQuery<postgres.Row[]>[]> = {
    ads_due_kind_check: (id) => [
      owner`insert into platform.ads_due values (${id}, 'Watch', now(), true)`,
    ],
    ads_due_pkey: (id) => [
      owner`insert into platform.ads_due values (${id}, 'watch', now(), true)`,
      owner`insert into platform.ads_due values (${id}, 'watch', now(), false)`,
    ],
    ads_due_tenant_id_fkey: () => [
      owner`insert into platform.ads_due values (${newId()}, 'watch', now(), true)`,
    ],
    ads_test_clock_only_row_check: () => [
      owner`insert into platform.ads_test_clock values (false)`,
    ],
    ads_test_clock_pkey: () => [owner`insert into platform.ads_test_clock values (true), (true)`],
  };

  it('every constraint of the catalog has a case here', async () => {
    const found = await owner`
      select conname::text as name from pg_constraint
       where conrelid in ('platform.ads_due'::regclass, 'platform.ads_test_clock'::regclass)
         and contype <> 'n'`;
    expect(found.map((r) => String(r.name)).sort()).toEqual(Object.keys(REFUSED).sort());
  });

  it.each(Object.keys(REFUSED))('%s refuses its wrong row', async (name) => {
    const statements = REFUSED[name]?.(await tenant()) ?? [];
    const outcomes: string[] = [];
    for (const statement of statements) outcomes.push(await outcome(statement));
    expect(outcomes.pop()).toBe(name);
    expect(outcomes.every((o) => o === 'resolved')).toBe(true);
  });

  it('the client role is refused on ads_due, the admin role is not', async () => {
    const id = await tenant();
    await plant(id, fromNow(DAY));
    const verbs = [
      'select * from platform.ads_due',
      `insert into platform.ads_due values ('${id}', 'figures', now(), false)`,
      'update platform.ads_due set woken = true',
      'delete from platform.ads_due',
    ];
    const [client, admin] = [open('client'), open('admin')];
    for (const text of verbs) {
      expect(await outcome(client.unsafe(text)), `client: ${text}`).toBe(DENIED);
      expect(await outcome(admin.unsafe(text)), `admin: ${text}`).toBe('resolved');
    }
    expect(await owner`select * from platform.ads_due`).toEqual([]);
  });

  it('neither app role has a right on the test clock or may run the check of the time', async () => {
    for (const role of ['client', 'admin'] as const) {
      const sql = open(role);
      for (const text of [
        'insert into platform.ads_test_clock values (true)',
        'select * from platform.ads_test_clock',
        'update platform.ads_test_clock set only_row = true',
        'delete from platform.ads_test_clock',
        'truncate platform.ads_test_clock',
        'grant insert on platform.ads_test_clock to current_user',
        'select platform.ads_checked_now(null)',
      ]) {
        expect(await outcome(sql.unsafe(text)), `${role}: ${text}`).toBe(DENIED);
      }
      const rights = await owner`
        select p from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references',
                                   'trigger']) p
         where has_table_privilege(${`erp_${role}`}, 'platform.ads_test_clock', p)`;
      expect(rights).toEqual([]);
    }
    expect(await owner`select * from platform.ads_test_clock`).toEqual([]);
  });
});

describe('the time a caller names, without the row of the test clock', () => {
  it('null and 4 minutes pass, 6 minutes, 40 days and infinity are refused and move nothing', async () => {
    const id = await tenant();
    await plant(id, fromNow(-DAY));
    const planted = await rowOf(id);
    for (const now of [
      fromNow(6 * MINUTE),
      fromNow(-6 * MINUTE),
      fromNow(40 * DAY),
      fromNow(-40 * DAY),
      'infinity',
      '-infinity',
    ]) {
      expect(await outcome(api.ads_due_tenants('watch', 1, 'one', now)), now).toBe('ADS_CLOCK');
    }
    expect(await rowOf(id)).toEqual(planted);
    for (const now of [null, fromNow(4 * MINUTE), fromNow(-4 * MINUTE)]) {
      await owner`update platform.ads_due set due_at = now() - interval '1 day'`;
      const before = Date.now();
      expect(await api.ads_due_tenants('watch', 1, 'one', now), String(now)).toEqual([id]);
      const base = now === null ? before : Date.parse(now);
      const moved = Date.parse((await rowOf(id))?.due ?? '') - base;
      expect(Math.abs(moved - 10 * MINUTE)).toBeLessThan(MINUTE / 2);
    }
  });

  it('no setting opens the check', async () => {
    const sql = open('client');
    await sql`select set_config('ads.test_clock', 'on', false)`;
    await sql`set timezone = 'Pacific/Kiritimati'`;
    const far = fromNow(40 * DAY);
    expect(
      await outcome(
        sql`select * from platform_api.ads_due_tenants('watch', 1, 'one', ${far}::timestamptz)`,
      ),
    ).toBe('P0001');
  });
});

describe('the claim', () => {
  it('limits 1 and 1,000 pass, 0, 1,001 and none are refused', async () => {
    const ids = [await tenant(), await tenant()].sort();
    for (const id of ids) await plant(id, '2020-01-01T00:00:00Z');
    for (const limit of [0, 1001, -1, null as never]) {
      expect(await outcome(api.ads_due_tenants('watch', limit, 'one', null)), `${limit}`).toBe(
        'INVALID_LIMIT',
      );
    }
    expect(await api.ads_due_tenants('watch', 1, 'one', null)).toEqual([ids[0]]);
    expect(await api.ads_due_tenants('watch', 1000, 'one', null)).toEqual([ids[1]]);
  });

  it('30 tenants with mixed times, some equal, come in the order of the time, then of the id, over three calls', async () => {
    const minuteOf = (i: number) => (i * 11) % 7;
    const due: { id: string; minute: number }[] = [];
    for (let i = 0; i < 30; i += 1) due.push({ id: await tenant(), minute: minuteOf(i) });
    // Stored in the opposite order of their ids.
    for (const { id, minute } of [...due].reverse()) {
      await plant(id, new Date(Date.UTC(2020, 0, 1, 0, minute)).toISOString());
    }
    const notYet = await tenant();
    await plant(notYet, fromNow(MINUTE));
    const expected = due
      .sort((x, y) => x.minute - y.minute || (x.id < y.id ? -1 : 1))
      .map((d) => d.id);
    const named: string[] = [];
    for (let call = 0; call < 3; call += 1) {
      const some = await api.ads_due_tenants('watch', 10, 'one', null);
      expect(some).toHaveLength(10);
      named.push(...some);
    }
    expect(named).toEqual(expected);
    expect(await api.ads_due_tenants('watch', 10, 'one', null)).toEqual([]);
  });

  it('names the active tenants of its database and kind only; a closed one is named once it is active', async () => {
    const [one, two, closed] = [await tenant(), await tenant('two'), await tenant('one', 'closed')];
    for (const id of [one, two, closed]) await api.ads_due_put(id, 'watch', fromNow(-MINUTE));
    await api.ads_due_put(two, 'figures', fromNow(-MINUTE));
    expect(await api.ads_due_tenants('watch', 200, 'none', null)).toEqual([]);
    expect(await api.ads_due_tenants('figures', 200, 'one', null)).toEqual([]);
    expect(await api.ads_due_tenants('watch', 200, 'one', null)).toEqual([one]);
    expect(await api.ads_due_tenants('watch', 200, 'two', null)).toEqual([two]);
    expect(await api.ads_due_tenants('figures', 200, 'two', null)).toEqual([two]);
    await owner`update platform.tenants set status = 'active' where id = ${closed}`;
    expect(await api.ads_due_tenants('watch', 200, 'one', null)).toEqual([closed]);
  });

  it('fifty callers on ten connections take each tenant once', async () => {
    await owner`
      insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
      select gen_random_uuid(), 'Fifty', 'fifty' || n, 'active', 'eu', 'one', 'ads'
        from generate_series(1, 120) n`;
    await owner`
      insert into platform.ads_due
      select id, 'watch', now() - interval '1 hour', true from platform.tenants where name = 'Fifty'`;
    const callers = Array.from({ length: 10 }, () => open('client'));
    const answers = await Promise.all(
      Array.from(
        { length: 50 },
        (_, i) =>
          (callers[i % 10] as postgres.Sql)<{ tenant_id: string }[]>`
          select * from platform_api.ads_due_tenants('watch', 5, 'one', null)`,
      ),
    );
    const named = answers.flat().map((r) => r.tenant_id);
    expect(named).toHaveLength(120);
    expect(new Set(named).size).toBe(120);
  });
});

describe('the time limit of the claim', () => {
  it('behind a table lock it throws within 5 s and moves nothing; the connection is usable and the next call names the tenants', async () => {
    const id = await tenant();
    await plant(id, '2020-01-01T00:00:00Z');
    const planted = await rowOf(id);
    const holder = open('migrator');
    // One connection only, so that what follows runs on the one whose statement was stopped.
    const single = open('client');
    await holder`begin`;
    await holder`lock table platform.ads_due in access exclusive mode`;
    const started = Date.now();
    const refused = await Promise.all([
      outcome(api.ads_due_tenants('watch', 200, 'one', null)),
      outcome(
        withinLimits(
          single,
          (tx) => tx`select * from platform_api.ads_due_tenants('watch', 200, 'one', null)`,
        ),
      ),
    ]);
    expect(Date.now() - started).toBeLessThan(5000);
    // query_canceled: the server's own limit, so the statement no longer runs there.
    expect(refused).toEqual(['57014', '57014']);
    expect((await single`select current_setting('statement_timeout') as t`)[0]?.t).toBe('0');
    await holder`rollback`;
    expect(await rowOf(id)).toEqual(planted);
    expect(await api.ads_due_tenants('watch', 200, 'one', null)).toEqual([id]);
  });

  it('a connection that never comes, and an answer after the limit, reject and move nothing', async () => {
    const id = await tenant();
    await plant(id, '2020-01-01T00:00:00Z');
    const planted = await rowOf(id);
    const single = open('client');
    const claim = (tx: postgres.TransactionSql) =>
      tx`select * from platform_api.ads_due_tenants('watch', 200, 'one', null)`;
    const limits = { statementMs: 1000, totalMs: 100 };

    const held = await single.reserve();
    let asked = false;
    const waiting = withinLimits(
      single,
      (tx) => {
        asked = true;
        return claim(tx);
      },
      limits,
    );
    await expect(waiting).rejects.toThrow('did not answer within 100 ms');
    held.release();
    // Queued behind the given-up transaction, which has ended when this answers.
    await single`select 1`;
    expect(asked).toBe(false);

    const late = withinLimits(
      single,
      async (tx) => {
        const rows = await claim(tx);
        await tx`select pg_sleep(0.2)`;
        return rows;
      },
      limits,
    );
    await expect(late).rejects.toThrow('did not answer within 100 ms');
    await single`select 1`;
    expect(await rowOf(id)).toEqual(planted);
  });
});

describe('put wakes, begin takes, done moves later', () => {
  const T0 = Date.UTC(2031, 0, 1);
  /** The simulated time, `minutes` after the start. */
  const at = (minutes: number): string => new Date(T0 + minutes * MINUTE).toISOString();
  const claim = (minutes: number) => api.ads_due_tenants('watch', 200, 'one', at(minutes));
  const put = (id: string, minutes: number) => api.ads_due_put(id, 'watch', at(minutes));
  const begin = (id: string) => api.ads_due_begin(id, 'watch');
  const done = (id: string, minutes: number) => api.ads_due_done(id, 'watch', at(minutes));

  beforeAll(async () => {
    await owner`insert into platform.ads_test_clock values (true)`;
  });
  afterAll(async () => {
    await owner`delete from platform.ads_test_clock`;
  });

  it('with the row of the test clock a time 40 days ahead passes, and without it no longer', async () => {
    const id = await tenant();
    const far = fromNow(40 * DAY);
    await plant(id, fromNow(39 * DAY));
    expect(await api.ads_due_tenants('watch', 1, 'one', far)).toEqual([id]);
    expect((await rowOf(id))?.due).toBe(new Date(Date.parse(far) + 10 * MINUTE).toISOString());
    await owner`delete from platform.ads_test_clock`;
    expect(await outcome(api.ads_due_tenants('watch', 1, 'one', far))).toBe('ADS_CLOCK');
    await owner`insert into platform.ads_test_clock values (true)`;
  });

  it('a put keeps the earlier time and wakes; begin and done without a row, an unknown tenant or kind', async () => {
    const id = await tenant();
    await begin(id);
    expect(await rowOf(id)).toBeNull();
    await put(id, 60);
    expect(await rowOf(id)).toEqual({ due: at(60), woken: true });
    await begin(id);
    await put(id, 90);
    expect(await rowOf(id)).toEqual({ due: at(60), woken: true });
    await put(id, 30);
    expect(await rowOf(id)).toEqual({ due: at(30), woken: true });
    // A run that had no row gets its next time stored.
    const other = await tenant();
    await done(other, 180);
    expect(await rowOf(other)).toEqual({ due: at(180), woken: false });

    expect(await outcome(put(newId(), 0))).toBe('TENANT_NOT_FOUND');
    expect(await outcome(done(newId(), 0))).toBe('TENANT_NOT_FOUND');
    await begin(newId());
    expect(await outcome(api.ads_due_put(id, 'other' as AdsDueKind, at(0)))).toBe(
      'ads_due_kind_check',
    );
    expect(await outcome(api.ads_due_put(id, 'watch', null as never))).toBe('23502');
    expect(await outcome(api.ads_due_done(id, 'watch', null as never))).toBe('23502');
  });

  it('a function touches only the row of its tenant and kind', async () => {
    const [a, b] = [await tenant(), await tenant()];
    for (const id of [a, b])
      for (const kind of ['watch', 'figures'] as const) {
        await api.ads_due_put(id, kind, at(5));
      }
    const others = async () => [
      await rowOf(a, 'figures'),
      await rowOf(b),
      await rowOf(b, 'figures'),
    ];
    const before = await others();
    await put(a, 1);
    await begin(a);
    await done(a, 500);
    expect(await rowOf(a)).toEqual({ due: at(500), woken: false });
    expect(await others()).toEqual(before);
  });

  it('a next time of 180 minutes stays: the tenant is not named before, and is then', async () => {
    const id = await tenant();
    await put(id, 0);
    expect(await claim(0)).toEqual([id]);
    await begin(id);
    await done(id, 180);
    expect(await claim(179)).toEqual([]);
    expect(await claim(180)).toEqual([id]);
  });

  it('a run that dies is asked for again after 10 minutes', async () => {
    const id = await tenant();
    await put(id, 0);
    expect(await claim(0)).toEqual([id]);
    await begin(id);
    expect(await claim(9)).toEqual([]);
    expect(await claim(10)).toEqual([id]);
  });

  it('a wake-up before the claim is taken by the run', async () => {
    const id = await tenant();
    await done(id, 180);
    await put(id, 5);
    expect(await claim(4)).toEqual([]);
    expect(await claim(5)).toEqual([id]);
    expect((await rowOf(id))?.woken, 'the claim leaves the mark').toBe(true);
    await begin(id);
    await done(id, 185);
    expect(await rowOf(id)).toEqual({ due: at(185), woken: false });
  });

  it('a wake-up between claim and begin is taken by that run', async () => {
    const id = await tenant();
    await done(id, 0);
    expect(await claim(0)).toEqual([id]);
    await put(id, 1);
    expect(await rowOf(id)).toEqual({ due: at(1), woken: true });
    await begin(id);
    await done(id, 180);
    expect(await rowOf(id)).toEqual({ due: at(180), woken: false });
  });

  it('a wake-up during a run stays, whatever the run says at its end', async () => {
    const id = await tenant();
    await put(id, 0);
    await claim(0);
    await begin(id);
    await put(id, 2);
    await done(id, 180);
    expect(await rowOf(id)).toEqual({ due: at(2), woken: true });
    expect(await claim(3)).toEqual([id]);
  });

  it('a wake-up after a run brings the next one forward', async () => {
    const id = await tenant();
    await put(id, 0);
    await claim(0);
    await begin(id);
    await done(id, 180);
    await put(id, 4);
    expect(await claim(4)).toEqual([id]);
  });

  const lostSend = attackCase('A7-11');
  it(`${lostSend.id} ${lostSend.title}: it is due again within 10 minutes`, async () => {
    const [id, calm] = [await tenant(), await tenant()];
    for (const t of [id, calm]) await put(t, 0);
    await claim(0);
    for (const t of [id, calm]) await begin(t);
    await put(id, 1);
    // The claim names the tenant, but the queue drops the send: the run still goes on.
    expect(await claim(1)).toEqual([id]);
    for (const t of [id, calm]) await done(t, 180);
    expect(await claim(10)).toEqual([]);
    expect(await claim(11)).toEqual([id]);
    await begin(id);
    await done(id, 191);
    expect(await rowOf(id)).toEqual({ due: at(191), woken: false });
    // Without a wake-up during its run the other one is due after its 180 minutes, not before.
    expect(await claim(179)).toEqual([]);
    expect(await claim(180)).toEqual([calm]);
    expect(await claim(189)).toEqual([]);
    expect(await claim(191)).toEqual([calm, id]);
  });

  describe('on two connections, the first not yet committed', () => {
    const CALLS = {
      put: `select platform_api.ads_due_put($1, 'watch', $2::timestamptz)`,
      begin: `select platform_api.ads_due_begin($1, 'watch') where $2::text is not null`,
      done: `select platform_api.ads_due_done($1, 'watch', $2::timestamptz)`,
    };

    /** Runs `first` in an open transaction, `second` until it waits for it, then commits. */
    async function together(
      id: string,
      first: [keyof typeof CALLS, number],
      second: [keyof typeof CALLS, number],
    ): Promise<void> {
      const [one, two] = [open('client'), open('client')];
      const [backend] = await two`select pg_backend_pid() as pid`;
      await one`begin`;
      await one.unsafe(CALLS[first[0]], [id, at(first[1])]);
      const waiting = two.unsafe(CALLS[second[0]], [id, at(second[1])]).execute();
      const waits = async () =>
        (await owner`select cardinality(pg_blocking_pids(${backend?.pid})) as n`)[0]?.n === 1;
      await expect.poll(waits, { interval: 10 }).toBe(true);
      await one`commit`;
      await waiting;
    }

    it('a done that waits for a put leaves the wake-up; a put that waits for a done wakes', async () => {
      const [a, b] = [await tenant(), await tenant()];
      for (const id of [a, b]) await plant(id, at(10));
      await together(a, ['put', 1], ['done', 180]);
      expect(await rowOf(a)).toEqual({ due: at(1), woken: true });
      await together(b, ['done', 180], ['put', 1]);
      expect(await rowOf(b)).toEqual({ due: at(1), woken: true });
    });

    it('a begin beside an open put does not take it; a put that waits for a begin stays', async () => {
      const [a, b] = [await tenant(), await tenant()];
      for (const id of [a, b]) await plant(id, at(10));
      // The begin neither sees nor awaits a put that is not committed: one run too many, none lost.
      const one = open('client');
      await one`begin`;
      await one.unsafe(CALLS.put, [a, at(1)]);
      await begin(a);
      await one`commit`;
      await done(a, 180);
      expect(await rowOf(a)).toEqual({ due: at(1), woken: true });

      await owner`update platform.ads_due set woken = true where tenant_id = ${b}`;
      await together(b, ['begin', 0], ['put', 1]);
      await done(b, 180);
      expect(await rowOf(b)).toEqual({ due: at(1), woken: true });
    });

    it('two first puts at once, and a first put beside a first done, keep the wake-up', async () => {
      const [a, b, c] = [await tenant(), await tenant(), await tenant()];
      await together(a, ['put', 5], ['put', 1]);
      expect(await rowOf(a)).toEqual({ due: at(1), woken: true });
      await together(b, ['put', 1], ['done', 180]);
      expect(await rowOf(b)).toEqual({ due: at(1), woken: true });
      await together(c, ['done', 180], ['put', 1]);
      expect(await rowOf(c)).toEqual({ due: at(1), woken: true });
    });

    it('a claim passes a row by that a put holds, and names it at the next call; a put beside a claim stays', async () => {
      const [a, b] = [await tenant(), await tenant()];
      for (const id of [a, b]) await plant(id, at(0));
      const one = open('client');
      await one`begin`;
      await one.unsafe(CALLS.put, [a, at(0)]);
      expect(await claim(1)).toEqual([b]);
      await one`commit`;
      expect(await claim(1)).toEqual([a]);

      await owner`update platform.ads_due set due_at = ${at(0)}, woken = false`;
      await one`begin`;
      await one`select * from platform_api.ads_due_tenants('watch', 200, 'one', ${at(2)}::timestamptz)`;
      const waking = put(a, 3);
      await one`commit`;
      await waking;
      expect(await rowOf(a)).toEqual({ due: at(3), woken: true });
      expect(await rowOf(b)).toEqual({ due: at(12), woken: false });
    });
  });
});

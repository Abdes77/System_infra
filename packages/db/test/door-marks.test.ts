// The door's own table (TWS18S09, autobuild/SPEC.md Q45.1806): `platform.door_marks` with the
// three functions of platform migration 4578 and `door_count_all` of 4579. The rights are read from the catalog of the run's
// platform database; everything else runs in a scratch database of this file, since `door_clean`
// deletes whatever is past its end, of any test that runs beside this one.
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PlatformApiError, PlatformTimeout } from '../src/contract.ts';
import { platformApi } from '../src/platform-api.ts';
import { pollUntil, withConn } from '../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const HOUR = 3_600_000;
const FUNCTIONS = ['door_clean', 'door_count', 'door_count_all', 'door_use'];

const scratch = scratchDatabases('erp_door_');
let db: ScratchDb;
let owner: postgres.Sql;
let api: ReturnType<typeof platformApi>;
/** Sees what the functions' callers run; `erp_migrator` is not shown it. */
let watcher: postgres.Sql;
beforeAll(async () => {
  db = await scratch.createMigrated();
  owner = db.connect('migrator');
  api = platformApi('client', db.env);
  watcher = db.connect('client');
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await owner`truncate platform.door_marks`;
});

/** Ten connections of one case, for calls at one moment. */
let ten: postgres.Sql[] = [];
const tenConnections = (): postgres.Sql[] => {
  ten = Array.from({ length: 10 }, () => db.connect('client'));
  return ten;
};
// Closed with their case: left open until the file ends, the 30 of three cases took a third of the
// server's 97 slots from the files beside this one. In a run whose slots were all taken ("remaining
// connection slots are reserved", 31 December 2026) a case of another file waited past its 5 s.
afterEach(async () => {
  await Promise.all(ten.splice(0).map((c) => c.end()));
});

let seq = 0;
const newKey = (): string => `door:test:counter:${++seq}`;
/** Writes a row as the table's owner; `seconds` from now, below 0 for one that is past. */
const plant = (key: string, seconds: number, count = 7) =>
  owner`insert into platform.door_marks (key, count, expires_at)
        values (${key}, ${count}, now() + make_interval(secs => ${seconds}))`;
const rowOf = async (key: string) => {
  const [row] = await owner`select count, expires_at,
      extract(epoch from expires_at - now())::float8 as left
    from platform.door_marks where key = ${key}`;
  return row as { count: number; expires_at: Date; left: number } | undefined;
};
const rowCount = async (): Promise<number> =>
  (await owner`select count(*)::int as n from platform.door_marks`)[0]?.n as number;
/** The connections that run or wait in a function of the door now. */
const running = async (): Promise<number> =>
  (
    await watcher`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and state = 'active' and pid <> pg_backend_pid()
        and query like '%platform_api.door_%'`
  )[0]?.n as number;

describe('the rights of the door’s table (docs/contracts/tenancy.md section 3)', () => {
  it('the functions are security definer of erp_migrator, pg_temp last, and erp_client’s alone', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prosecdef as definer,
                pg_get_userbyid(p.proowner)::text as owner,
                array_to_string(p.proconfig, ';') as config,
                array(select case when a.grantee = 0 then 'public'
                                  else pg_get_userbyid(a.grantee)::text end
                        from aclexplode(p.proacl) a
                       where a.grantee <> p.proowner order by 1) as granted,
                array(select r.rolname::text from pg_roles r
                       where r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
                         and has_function_privilege(r.oid, p.oid, 'EXECUTE') order by 1) as may
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname like 'door\\_%' order by 1`,
      ),
    );
    expect(rows.map((r) => r.name)).toEqual(FUNCTIONS);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        granted: ['erp_client'],
        may: ['erp_client'],
      });
    }
  });

  it('nobody but its owner holds a privilege on the table or a column of it', async () => {
    const [table] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select pg_get_userbyid(t.relowner)::text as owner, t.relpersistence::text as kind,
                (select count(*)::int from aclexplode(t.relacl) a where a.grantee <> t.relowner)
                  as granted,
                (select count(*)::int from pg_attribute a
                  where a.attrelid = t.oid and a.attacl is not null) as columns
           from pg_class t where t.oid = 'platform.door_marks'::regclass`,
      ),
    );
    // `p`: a table that survives a crash, not `u` (unlogged).
    expect(table).toEqual({ owner: 'erp_migrator', kind: 'p', granted: 0, columns: 0 });
    const held = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select r.role, v.verb
           from unnest(array['erp_client', 'erp_admin', 'erp_dispatch', 'public']) r(role)
          cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                  'REFERENCES', 'TRIGGER']) v(verb)
          where has_table_privilege(r.role, 'platform.door_marks', v.verb)`,
      ),
    );
    expect(held).toEqual([]);
  });

  it('erp_admin is refused each function, and a row without an end is an error', async () => {
    const admin = platformApi('admin', db.env);
    for (const call of [
      () => admin.door_count(newKey(), 60),
      () => admin.door_count_all([{ key: newKey(), seconds: 60, max: 1 }]),
      () => admin.door_use(randomUUID(), new Date()),
      () => admin.door_clean(1),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      owner`insert into platform.door_marks (key, count) values (${newKey()}, 1)`,
    ).rejects.toMatchObject({ code: '23502' });
  });
});

describe('door_count', () => {
  it('counts 50 calls at once to 50, over 10 connections', async () => {
    const key = newKey();
    const conns = tenConnections();
    const counts = await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        const sql = conns[i % conns.length] as postgres.Sql;
        const [r] = await sql`select count from platform_api.door_count(${key}, 60)`;
        return r?.count as number;
      }),
    );
    expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect((await rowOf(key))?.count).toBe(50);
  });

  it('keeps the end of a window while it runs, and starts again with 1 when it is over', async () => {
    const key = newKey();
    const one = await api.door_count(key, 60);
    const two = await api.door_count(key, 86_400);
    expect(one?.count).toBe(1);
    expect(two).toEqual({ count: 2, expiresAt: one?.expiresAt });
    await owner`update platform.door_marks set expires_at = now() - interval '1 ms', count = 900
                 where key = ${key}`;
    const again = await api.door_count(key, 120);
    expect(again?.count).toBe(1);
    const left = (await rowOf(key))?.left ?? 0;
    expect(left).toBeGreaterThan(100);
    expect(left).toBeLessThanOrEqual(120);
    expect(await api.door_count(key, 120)).toEqual({ count: 2, expiresAt: again?.expiresAt });
  });

  it('answers null and writes nothing for a key or a window it refuses', async () => {
    const id = randomUUID();
    const refused: [string | null, number | null][] = [
      [null, 60],
      ['', 60],
      ['k'.repeat(15), 60],
      ['k'.repeat(201), 60],
      [id, 60],
      [id.toUpperCase(), 60],
      [newKey(), null],
      [newKey(), 0],
      [newKey(), -1],
      [newKey(), 86_401],
    ];
    for (const [key, seconds] of refused) {
      expect(await api.door_count(key as string, seconds as number), `${key} ${seconds}`).toBe(
        null,
      );
    }
    expect(await rowCount()).toBe(0);
    // The borders are let in, and so is a hash in hex, which is no ticket's id.
    for (const [key, seconds] of [
      ['k'.repeat(16), 1],
      ['k'.repeat(200), 86_400],
      [id.replaceAll('-', ''), 60],
    ] as const) {
      expect((await api.door_count(key, seconds))?.count, `${key} ${seconds}`).toBe(1);
    }
  });

  it('never ends in an error, however far it has counted', async () => {
    const key = newKey();
    await plant(key, 60, 2_147_483_647);
    expect((await api.door_count(key, 60))?.count).toBe(2_147_483_647);
  });
});

describe('door_count_all', () => {
  const counter = (key = newKey(), max = 3, seconds = 60) => ({ key, seconds, max });
  /** What is counted under each key; undefined where there is no row. */
  const countsOf = (counters: { key: string }[]) =>
    Promise.all(counters.map(async ({ key }) => (await rowOf(key))?.count));

  it('counts as door_count does, and what one counted the other goes on from', async () => {
    const all = [
      counter(newKey(), 9, 60),
      counter(newKey(), 9, 3600),
      counter(newKey(), 9, 86_400),
    ];
    const [one, two, three] = all.map(({ key }) => key) as [string, string, string];
    const first = await api.door_count_all(all);
    expect(first.map(({ count }) => count)).toEqual([1, 1, 1]);
    const lefts = await Promise.all([one, two, three].map(async (key) => (await rowOf(key))?.left));
    for (const [i, seconds] of [60, 3600, 86_400].entries()) {
      expect(lefts[i]).toBeGreaterThan(seconds - 20);
      expect(lefts[i]).toBeLessThanOrEqual(seconds);
    }
    // The end of a window stays while it runs, whichever of the two counts.
    const alone = await api.door_count(two, 60);
    expect(alone).toEqual({ count: 2, expiresAt: first[1]?.expiresAt });
    // One that is over starts again with 1 and a new end; one at the top stays there.
    await owner`update platform.door_marks set expires_at = now() - interval '1 ms', count = 900
                 where key = ${one}`;
    await owner`update platform.door_marks set count = 2147483647 where key = ${three}`;
    const top = all.map((c) => ({ ...c, max: Number.MAX_SAFE_INTEGER }));
    const again = await api.door_count_all(top);
    expect(again.map(({ count }) => count)).toEqual([1, 3, 2_147_483_647]);
    expect(again[0]?.expiresAt.getTime()).toBeGreaterThan(first[0]?.expiresAt.getTime() ?? 0);
    expect(again[1]).toEqual({ count: 3, expiresAt: first[1]?.expiresAt });
  });

  it('counts nothing behind the first that is over its limit, which is counted itself', async () => {
    const all = [counter(newKey(), 9), counter(newKey(), 2), counter(newKey(), 9)];
    for (const [answer, stored] of [
      [
        [1, 1, 1],
        [1, 1, 1],
      ],
      [
        [2, 2, 2],
        [2, 2, 2],
      ],
      [
        [3, 3],
        [3, 3, 2],
      ],
      [
        [4, 4],
        [4, 4, 2],
      ],
    ]) {
      expect((await api.door_count_all(all)).map(({ count }) => count)).toEqual(answer);
      expect(await countsOf(all)).toEqual(stored);
    }
    // A limit of 0 is over with the first count.
    const none = [counter(newKey(), 0), counter()];
    expect(await api.door_count_all(none)).toHaveLength(1);
    expect(await countsOf(none)).toEqual([1, undefined]);
  });

  it('answers nothing and counts nothing when one of them is what door_count refuses', async () => {
    const good = counter();
    const id = randomUUID();
    const bad = [
      ...['', 'k'.repeat(15), 'k'.repeat(201), id, id.toUpperCase()].map((key) => counter(key)),
      ...[0, -1, 86_401].map((seconds) => counter(newKey(), 3, seconds)),
      ...[-1, 1.5, 1e16].map((max) => counter(newKey(), max)),
      { ...counter(), key: null as never },
      { ...counter(), key: 1e19 as never },
      { ...counter(), seconds: 1.5 },
      { ...counter(), seconds: null as never },
      { ...counter(), max: null as never },
    ];
    for (const one of bad) {
      expect(await api.door_count_all([good, one]), JSON.stringify(one)).toEqual([]);
    }
    expect(await api.door_count_all([])).toEqual([]);
    const many = Array.from({ length: 9 }, () => counter());
    expect(await api.door_count_all(many)).toEqual([]);
    // What is no list of lists.
    const client = db.connect('client');
    for (const text of [null, 'null', '{}', '"x"', '5', '[null]', '["x"]', '[{}]', '[[]]']) {
      const rows = await client`select * from platform_api.door_count_all(${text}::text::jsonb)`;
      expect([...rows], String(text)).toEqual([]);
    }
    expect(await rowCount()).toBe(0);
    expect(await api.door_count_all(many.slice(1))).toHaveLength(8);
  });

  it('that fails at a later counter leaves none of them counted', async () => {
    const all = [counter(), counter(), counter()];
    await api.door_count_all(all);
    const holder = db.connect('client');
    await holder.begin(async (tx) => {
      await tx`select platform_api.door_count(${all[2]?.key ?? ''}, 60)`;
      await expect(api.door_count_all(all, 300)).rejects.toMatchObject({
        code: 'PLATFORM_TIMEOUT',
      });
      await pollUntil(async () => (await running()) === 0, 5000);
    });
    // One by one the first two would have been counted twice: a state a failure at the first of
    // them leaves as well. The third is the holder's.
    expect(await countsOf(all)).toEqual([1, 1, 2]);
    expect((await api.door_count_all(all, 5000)).map(({ count }) => count)).toEqual([2, 2, 3]);
  });

  it('never deadlocks and loses no count when many share the last key', async () => {
    const conns = tenConnections();
    const [shared, network] = [newKey(), [newKey(), newKey()]];
    await Promise.all(
      Array.from({ length: 200 }, (_, i) => {
        const keys = [`door:test:own:key:${i % 5}`, network[i % 2] ?? '', shared];
        const sql = conns[i % conns.length] as postgres.Sql;
        const all = JSON.stringify(keys.map((key) => [key, 60, 1000]));
        return sql`select * from platform_api.door_count_all(${all}::text::jsonb)`;
      }),
    );
    expect(await countsOf([shared, ...network].map((key) => ({ key })))).toEqual([200, 100, 100]);
  });
});

describe('door_use', () => {
  it('is true once among 20 uses of one ticket at once', async () => {
    const ticket = randomUUID();
    const conns = tenConnections();
    const answers = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const sql = conns[i % conns.length] as postgres.Sql;
        const [r] = await sql`select platform_api.door_use(${ticket}, now() + interval '1 day')
          as first`;
        return r?.first as boolean;
      }),
    );
    expect(answers.filter(Boolean)).toHaveLength(1);
    expect(await api.door_use(ticket, new Date(Date.now() + HOUR))).toBe(false);
  });

  it('is false for a mark that ran out and is not cleaned yet', async () => {
    const ticket = randomUUID();
    await plant(ticket, -HOUR, 1);
    expect(await api.door_use(ticket, new Date(Date.now() + HOUR))).toBe(false);
    expect(await api.door_use(ticket.toUpperCase(), new Date(Date.now() + HOUR))).toBe(false);
    expect((await rowOf(ticket))?.left).toBeLessThan(0);
  });

  it('is false and writes nothing for a null', async () => {
    const client = db.connect('client');
    const [r] = await client`select platform_api.door_use(null, now()) as a,
      platform_api.door_use(${randomUUID()}, null) as b`;
    expect(r).toEqual({ a: false, b: false });
    expect(await rowCount()).toBe(0);
  });

  it('cuts an end to 26 hours, lifts one that is past to one hour, and keeps any other', async () => {
    const leftOf = async (until: string): Promise<number> => {
      const ticket = randomUUID();
      const client = db.connect('client');
      const [r] = await client`select platform_api.door_use(${ticket}, ${until}) as first`;
      expect(r?.first, until).toBe(true);
      return Math.round(((await rowOf(ticket))?.left ?? 0) / 60);
    };
    const inMs = (ms: number): string => new Date(Date.now() + ms).toISOString();
    expect(await leftOf(inMs(40 * HOUR))).toBe(26 * 60);
    expect(await leftOf('infinity')).toBe(26 * 60);
    expect(await leftOf(inMs(-1000))).toBe(60);
    expect(await leftOf('-infinity')).toBe(60);
    expect(await leftOf(inMs(24 * HOUR))).toBe(24 * 60);
    expect(await leftOf(inMs(HOUR / 6))).toBe(10);
  });
});

describe('what a commit waits for', () => {
  it('door_count, door_count_all and door_use do not wait for the disk, and only for their own transaction', async () => {
    const client = db.connect('client');
    const setting = async (sql: postgres.Sql | postgres.TransactionSql) =>
      (await sql`show synchronous_commit`)[0]?.synchronous_commit;
    // The test server's own setting may be `off` (tools/db/throwaway.mjs), which would show nothing.
    await client`set synchronous_commit = on`;
    const before = await setting(client);
    expect(before).toBe('on');
    for (const call of [
      (sql: postgres.TransactionSql) => sql`select platform_api.door_count(${newKey()}, 60)`,
      (sql: postgres.TransactionSql) =>
        sql`select platform_api.door_count_all(${JSON.stringify([[newKey(), 60, 1]])}::text::jsonb)`,
      (sql: postgres.TransactionSql) => sql`select platform_api.door_use(${randomUUID()}, now())`,
    ]) {
      const inside = await client.begin(async (tx) => {
        await call(tx);
        return setting(tx);
      });
      expect(inside).toBe('off');
      expect(await setting(client)).toBe(before);
    }
  });
});

describe('what a flood leaves in the table (TWS18-F11)', () => {
  it('weighs no more than docs/DECISIONS.md says: 200 bytes a used ticket, 280 a counter, under 4 GiB after a day of 200 sendings a second', async () => {
    const rows = 100_000;
    /** The bytes a row takes, the indexes included. */
    const weight = async (insert: postgres.PendingQuery<postgres.Row[]>): Promise<number> => {
      await owner`truncate platform.door_marks`;
      await insert;
      await owner`vacuum analyze platform.door_marks`;
      const [size] = await owner`
        select pg_total_relation_size('platform.door_marks')::float8 as bytes`;
      return Number(size?.bytes) / rows;
    };
    // As `door_use` notes a ticket, and a counter under the 64 hex of its stored key.
    const ticket = await weight(owner`insert into platform.door_marks (key, count, expires_at)
      select gen_random_uuid()::text, 1, now() + interval '25 hours'
        from generate_series(1, ${rows})`);
    const counter = await weight(owner`insert into platform.door_marks (key, count, expires_at)
      select encode(sha256(g::text::bytea), 'hex'), 3, now() + interval '1 hour'
        from generate_series(1, ${rows}) g`);
    expect(ticket).toBeLessThanOrEqual(200);
    expect(counter).toBeLessThanOrEqual(280);
    // A used ticket stays 25 hours; the two counters of an address its window, here an hour.
    const day = 200 * 90_000 * ticket + 200 * 3600 * 2 * counter;
    expect(day / 2 ** 30).toBeLessThan(4);
  }, 60_000);
});

describe('door_clean', () => {
  /** 25,000 rows past their end, `old-1` the oldest, and 1,000 live ones. */
  const flood = async (): Promise<void> => {
    await owner`insert into platform.door_marks (key, count, expires_at)
      select 'door:old-' || g, 1, now() - interval '1 hour' + g * interval '1 ms'
        from generate_series(1, 25000) g`;
    await owner`insert into platform.door_marks (key, count, expires_at)
      select 'door:live-' || g, 1, now() + interval '1 hour' from generate_series(1, 1000) g`;
  };

  it('deletes 25,000 expired rows in three calls, the oldest first; 1,000 live ones stay', async () => {
    await flood();
    expect(await api.door_clean(10_000)).toBe(10_000);
    const [left] = await owner`select min(split_part(key, '-', 2)::int) as oldest
      from platform.door_marks where key like 'door:old-%'`;
    expect(left?.oldest).toBe(10_001);
    expect(await api.door_clean(10_000)).toBe(10_000);
    expect(await api.door_clean(10_000)).toBe(5_000);
    expect(await api.door_clean(10_000)).toBe(0);
    const [stay] = await owner`select count(*)::int as n,
        count(*) filter (where key like 'door:live-%')::int as live from platform.door_marks`;
    expect(stay).toEqual({ n: 1000, live: 1000 });
  });

  it('finds the rows by the index of their end and deletes them by their place', async () => {
    await flood();
    await owner`analyze platform.door_marks`;
    // The very statement of the function, so that the plan is the one it gets.
    const [f] = await owner`select prosrc from pg_proc
      where oid = 'platform_api.door_clean(int)'::regprocedure`;
    const statement = /delete from [^;]+/.exec(String(f?.prosrc))?.[0].replace('p_limit', '10000');
    const plan = (await owner.unsafe(`explain ${statement}`))
      .map((r) => String(r['QUERY PLAN']))
      .join('\n');
    expect(plan).toContain('door_marks_expires_idx');
    expect(plan).toContain('Tid Scan on door_marks');
    expect(plan).not.toContain('Seq Scan');
  });

  it('refuses a limit outside 1 to 10,000', async () => {
    await plant(newKey(), -5);
    for (const limit of [0, -1, 10_001, null]) {
      await expect(api.door_clean(limit as number), String(limit)).rejects.toEqual(
        new PlatformApiError('INVALID_LIMIT'),
      );
    }
    expect(await rowCount()).toBe(1);
    expect(await api.door_clean(1)).toBe(1);
  });

  it('skips a row that is locked, at once, and takes it the next time', async () => {
    const [a, held, b] = [newKey(), newKey(), newKey()];
    for (const key of [a, held, b]) await plant(key, -60);
    const other = db.connect('migrator');
    await other.begin(async (tx) => {
      await tx`select 1 from platform.door_marks where key = ${held} for update`;
      // Were it to wait for the lock, this transaction would never end.
      expect(await api.door_clean(10_000)).toBe(2);
    });
    expect((await rowOf(held))?.count).toBe(7);
    expect(await api.door_clean(10_000)).toBe(1);
  });

  it('leaves a row whose window a sending is starting again', async () => {
    const key = newKey();
    await plant(key, -60);
    const sender = db.connect('client');
    await sender.begin(async (tx) => {
      await tx`select platform_api.door_count(${key}, 60)`;
      expect(await api.door_clean(10_000)).toBe(0);
    });
    expect(await api.door_clean(10_000)).toBe(0);
    expect((await rowOf(key))?.count).toBe(1);
  });

  it('loses no count that falls at any moment of a clean', async () => {
    const [sender, cleaner] = [db.connect('client'), db.connect('client')];
    for (let round = 0; round < 40; round++) {
      const key = newKey();
      // 2,000 older rows first, so that the clean reaches `key` while the count is on its way.
      await owner`insert into platform.door_marks (key, count, expires_at)
        select ${`door:round-${round}-`} || g, 1, now() - interval '1 hour'
          from generate_series(1, 2000) g`;
      await plant(key, -1);
      const cleaning = cleaner`select platform_api.door_clean(10000)`.execute();
      await new Promise((done) => setTimeout(done, round % 8));
      const [counted] = await sender`select count from platform_api.door_count(${key}, 60)`;
      await cleaning;
      // Before, during or after the clean: the window starts again with this count and stays.
      expect(counted?.count, `round ${round}`).toBe(1);
      expect((await rowOf(key))?.count, `round ${round}`).toBe(1);
      expect(await api.door_count(key, 60)).toMatchObject({ count: 2 });
    }
  });
});

describe('the time limit of door_count and door_use', () => {
  let holder: postgres.Sql;
  // The cases measure what a call does with a connection, so all of them are open before a case
  // starts: the holder's, the watcher's and the four of the pool, kept busy at once by a lock. Beside
  // other tests the server can have no slot left ("remaining connection slots are reserved"), and
  // the driver then asks again and again; that wait took the case's 5 s once (25 December 2026).
  beforeEach(async () => {
    holder ??= db.connect('client');
    const key = newKey();
    let opening: Promise<unknown> = Promise.resolve();
    await holder.begin(async (tx) => {
      await tx`select platform_api.door_count(${key}, 60)`;
      opening = Promise.all(Array.from({ length: 4 }, () => api.door_count(key, 60)));
      await Promise.race([
        opening, // only an error ends it here: the lock is held
        pollUntil(async () => (await running()) === 4, SCRATCH_TIMEOUT_MS),
      ]);
    });
    await opening;
  }, SCRATCH_TIMEOUT_MS);

  it('cancels the query and gives its connection back, for more calls than the pool has', async () => {
    const [key, ticket] = [newKey(), randomUUID()];
    await holder.begin(async (tx) => {
      await tx`select platform_api.door_count(${key}, 60)`;
      await tx`select platform_api.door_use(${ticket}, now() + interval '1 hour')`;
      const started = Date.now();
      // The pool has 4 connections: some of these wait for a lock, the others for a connection.
      const calls = Array.from({ length: 12 }, (_, i) =>
        i % 2 === 0
          ? api.door_count(key, 60, 300)
          : api.door_use(ticket, new Date(Date.now() + HOUR), 300),
      );
      const ends = await Promise.allSettled(calls);
      expect(Date.now() - started).toBeLessThan(2000);
      for (const end of ends) {
        expect(end.status).toBe('rejected');
        const { reason } = end as PromiseRejectedResult;
        expect(reason).toBeInstanceOf(PlatformTimeout);
        expect(reason).toMatchObject({ code: 'PLATFORM_TIMEOUT', limitMs: 300 });
        expect(String(reason)).not.toContain(key);
        // Told when the call holds no connection any more, whether it ever had one or not.
        await reason.released;
      }
      // The lock is still held, and no query of theirs waits for it any more.
      await pollUntil(async () => (await running()) === 0, 5000);
      // Every connection of the pool answers again.
      const other = newKey();
      const counts = await Promise.all(
        Array.from({ length: 8 }, () => api.door_count(other, 60, 5000)),
      );
      expect(Math.max(...counts.map((c) => c?.count ?? 0))).toBe(8);
    });
    // What was cancelled was not counted.
    expect((await api.door_count(key, 60, 5000))?.count).toBe(2);
    expect(await api.door_use(ticket, new Date(Date.now() + HOUR), 5000)).toBe(false);
  });

  it('passes an error of the database on, and answers as usual within the limit', async () => {
    const key = newKey();
    expect((await api.door_count(key, 60, 5000))?.count).toBe(1);
    expect(await api.door_count('short', 60, 5000)).toBeNull();
    expect(await api.door_use(randomUUID(), new Date(Date.now() + HOUR), 5000)).toBe(true);
    await expect(
      api.door_use('no ticket', new Date(Date.now() + HOUR), 5000),
    ).rejects.toMatchObject({ code: '22P02' });
    await expect(platformApi('admin', db.env).door_count(key, 60, 5000)).rejects.toMatchObject({
      code: '42501',
    });
  });
});

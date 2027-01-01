// The queue of what a region must be told (migration platform/3122, track TS7E, step TS7ES02a, Q31.61;
// docs/design/part-31.md 2.24 and 3.4): who may claim which row and when, that nothing is settled
// that was not sent, and the order. The sender's calls go as erp_client through `PlatformApi`;
// transactions that overlap are held open on connections of their own. Instead of sleeping, a case
// moves the times of the rows back. Everything lies in a database of this file, and each case begins
// with an empty queue.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformApi, RegionKind, RegionPending, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { closeConnections, pollUntil, withConn } from '../../src/testing.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const NOBODY = '00000000-0000-0000-0000-000000000000';
const PLAN = 'queue_test';
let db: RegionScratch;
let api: PlatformApi;

beforeAll(async () => {
  db = await regionScratch();
  api = platformApi('client', db.env);
  await db.sql(`insert into platform.plans (key, name) values ($1, 'Queue')`, [PLAN]);
  await db.sql(
    `insert into platform.regions (id, serving_region) values ('ap', 'ap') on conflict do nothing`,
  );
  await db.sql(`insert into platform.databases (id, region) values ('na1', 'na'), ('ca1', 'ca')`);
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await db.sql(`delete from platform.tenants`);
  await db.sql(`delete from platform.region_revocations`);
  await clear();
});

const clear = async (): Promise<void> => {
  await db.sql(`delete from platform.region_marks`);
  await db.sql(`delete from platform.region_pending`);
};

/** A tenant of the region; it leaves a mark `tenant` unless the queue is cleared after it. */
async function tenant(region: string): Promise<string> {
  const id = newId();
  await db.sql(
    `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
     values ($1::uuid, 'Queue', $2, $3, $4, $5)`,
    [
      id,
      `q${id.replaceAll('-', '').slice(-14)}`,
      region,
      region === 'eu' ? 'main' : `${region}1`,
      PLAN,
    ],
  );
  return id;
}

/** A committed mark, made `ago` seconds ago. */
const mark = (id: string, kind: RegionKind, region = 'na', ago = 0) =>
  db.sql(
    `insert into platform.region_marks (tenant_id, kind, region, marked_at)
     values ($1::uuid, $2, $3, clock_timestamp() - $4::float8 * interval '1 second')`,
    [id, kind, region, ago],
  );

/** `n` rows of the round for `n` tenants nobody else names, tried `attempts` times. */
const roundRows = (n: number, region = 'na', attempts = 0) =>
  db.sql(
    `insert into platform.region_pending
            (tenant_id, kind, region, first_marked_at, round, attempts)
     select gen_random_uuid(), 'tenant', $2, now() - interval '50 minutes', true, $3::int
       from generate_series(1, $1::int)`,
    [n, region, attempts],
  );

interface PendingRow {
  tenant_id: string;
  kind: string;
  region: string;
  marked_at: string;
  age: number;
  round: boolean;
  attempts: number;
  due: boolean;
  wait: number;
  last_error: string | null;
}
/** The rows of the queue as they lie there, by tenant, kind and region. */
const queue = (id?: string) =>
  db.sql<PendingRow>(
    `select tenant_id, kind, region, marked_at::text as marked_at, round, attempts, last_error,
            next_at <= now() as due, round(extract(epoch from next_at - now()))::int as wait,
            floor(extract(epoch from now() - first_marked_at))::int as age
       from platform.region_pending where $1::uuid is null or tenant_id = $1::uuid
      order by tenant_id, kind, region`,
    [id ?? null],
  );
/** As if `seconds` had gone by: every lease and back-off ends that much sooner. */
const later = (seconds: number) =>
  db.sql(`update platform.region_pending set next_at = next_at - $1::int * interval '1 second'`, [
    seconds,
  ]);
const unfolded = async (): Promise<number> =>
  (await db.sql<{ n: number }>('select count(*)::int as n from platform.region_marks'))[0]
    ?.n as number;
const settle = (row: RegionPending | undefined, ids: string[] | null = null) => {
  if (!row) throw new Error('nothing was claimed');
  return api.region_pending_done(row.tenantId, row.kind, row.region, row.markedAt, ids);
};
/** `seconds`, or up to 30 more: the machine may be busy between two statements. */
const about = (seconds: number) => ({
  asymmetricMatch: (value: unknown) =>
    typeof value === 'number' && value >= seconds && value <= seconds + 30,
  toString: () => `about ${seconds}`,
});
const kinds = (rows: RegionPending[]) => rows.map((r) => r.kind);
const codeOf = (call: Promise<unknown>) =>
  call.then(
    () => 'resolved',
    (error) => (error instanceof PlatformApiError ? error.code : error),
  );

/** `n` connections of the migrator at once; an open transaction is rolled back at the end. */
function connections<T>(n: number, fn: (...conns: SqlRunner[]) => Promise<T>): Promise<T> {
  const open = (left: number, conns: SqlRunner[]): Promise<T> =>
    left === 0
      ? fn(...conns)
      : withConn('migrator', 'platform', (c) => open(left - 1, [...conns, c]), db.env);
  return open(n, []);
}
const pidOf = async (c: SqlRunner): Promise<number> =>
  (await c.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid as number;
/** Until the connection waits for a lock of this kind of another one. */
const waitsFor = (pid: number, event: string) =>
  pollUntil(async () => {
    const [row] = await db.sql<{ event: string | null }>(
      `select wait_event as event from pg_stat_activity where pid = $1::int and wait_event_type = 'Lock'`,
      [pid],
    );
    return row?.event === event;
  });
const markOn = (c: SqlRunner, id: string, kind: RegionKind) =>
  c.query(
    `insert into platform.region_marks (tenant_id, kind, region) values ($1::uuid, $2, 'na')`,
    [id, kind],
  );

describe('claiming', () => {
  it('a change is claimed with its key, and is gone once it is settled by the same time', async () => {
    const t = await tenant('ca');
    const [row, ...rest] = await api.region_pending_claim(50);
    expect(rest).toEqual([]);
    expect(row).toEqual({
      tenantId: t,
      kind: 'tenant',
      region: 'na',
      markedAt: expect.any(String),
      attempts: 0,
    });
    // To the microsecond: a `Date` would have lost three digits, and nothing would be settled.
    expect(row?.markedAt).toBe((await queue())[0]?.marked_at);
    expect(await unfolded()).toBe(0);
    expect(await settle(row)).toBe(true);
    expect(await queue()).toEqual([]);
    // Once more, as a second worker after the end of its lease: nothing waits, nothing is raised.
    expect(await settle(row)).toBe(true);
  });

  it('two claimers never get the same row, also at the same moment', async () => {
    await roundRows(60);
    for (let i = 0; i < 20; i += 1) await mark(newId(), 'tenant');
    const got = (await Promise.all([1, 2, 3, 4].map(() => api.region_pending_claim(20)))).flat();
    expect(got).toHaveLength(80);
    expect(new Set(got.map((r) => r.tenantId)).size).toBe(80);
    expect(await api.region_pending_claim(20)).toEqual([]);
  });

  it('a lease that ran out is claimed again: the worker was killed half-way', async () => {
    const t = newId();
    await mark(t, 'members');
    const [first] = await api.region_pending_claim(1);
    const wait = (await queue(t))[0]?.wait;
    expect(wait).toBeGreaterThan(15);
    expect(wait).toBeLessThanOrEqual(30);
    await later(15);
    expect(await api.region_pending_claim(1)).toEqual([]);
    await later(15);
    expect(await api.region_pending_claim(1)).toEqual([first]);
  });

  it('refuses a limit outside 1 to 200, and one of the round outside 1 to 1000', async () => {
    for (const limit of [0, -1, 201, null]) {
      expect(await codeOf(api.region_pending_claim(limit as number))).toBe('INVALID_LIMIT');
    }
    for (const limit of [0, 1001, null]) {
      expect(await codeOf(api.region_reconcile_mark(null, limit as number))).toBe('INVALID_LIMIT');
    }
  });

  it('20,001 marks: the first claim leaves one, the next folds it, none is lost', async () => {
    await db.sql(
      `insert into platform.region_marks (tenant_id, kind, region)
       select gen_random_uuid(), 'tenant', 'na' from generate_series(1, 20001)`,
    );
    await api.region_pending_claim(1);
    expect(await unfolded()).toBe(1);
    await api.region_pending_claim(1);
    expect(await unfolded()).toBe(0);
    expect(await queue()).toHaveLength(20_001);
  });
});

describe('claiming what waits for one tenant', () => {
  it('takes it under a lease and in back-off, in the order of the queue, and only the kinds asked for', async () => {
    const t = newId();
    const other = newId();
    for (const kind of ['sessions', 'members', 'tenant', 'revocations', 'removed'] as const) {
      await mark(t, kind);
      await mark(other, kind);
    }
    await api.region_pending_claim(200);
    await api.region_pending_failed(t, 'tenant', 'na', 'timeout');
    expect(
      await api.region_pending_claim_tenant(t, ['members', 'tenant', 'revocations', 'databases']),
    ).toMatchObject([
      { tenantId: t, kind: 'revocations', attempts: 0 },
      { tenantId: t, kind: 'tenant', attempts: 1 },
      { tenantId: t, kind: 'members', attempts: 0 },
    ]);
    // It holds them now: a sweep gets none of them.
    expect((await queue(t)).filter((r) => r.kind === 'tenant')[0]?.wait).toBeGreaterThan(15);
    expect(await api.region_pending_claim_tenant(t, [])).toEqual([]);
  });

  it('folds the marks of this tenant alone', async () => {
    const t = newId();
    await mark(t, 'tenant');
    await mark(t, 'members');
    await mark(newId(), 'tenant');
    await mark(NOBODY, 'databases');
    expect(kinds(await api.region_pending_claim_tenant(t, ['tenant']))).toEqual(['tenant']);
    expect(await unfolded()).toBe(2);
    expect((await queue()).map((r) => r.kind)).toEqual(['members', 'tenant']);
  });

  it('finds `removed` of a deleted tenant, with the region it was in', async () => {
    const t = await tenant('ca');
    await db.sql('delete from platform.tenants where id = $1::uuid', [t]);
    expect(await api.region_pending_claim_tenant(t, ['removed', 'databases'])).toMatchObject([
      { tenantId: t, kind: 'removed', region: 'na' },
    ]);
  });

  it('means by `databases` the row of the region that serves the tenant', async () => {
    const t = await tenant('ca');
    const eu = await tenant('eu');
    await mark(NOBODY, 'databases', 'na');
    await mark(NOBODY, 'databases', 'ap');
    expect(await api.region_pending_claim_tenant(eu, ['databases'])).toEqual([]);
    expect(await api.region_pending_claim_tenant(t, ['databases'])).toMatchObject([
      { tenantId: NOBODY, kind: 'databases', region: 'na' },
    ]);
    expect(await api.region_pending_claim_tenant(NOBODY, ['databases'])).toEqual([]);
  });
});

describe('settling', () => {
  it('keeps a row that was marked again meanwhile, due at once and as young as the new mark', async () => {
    const t = newId();
    await mark(t, 'members', 'na', 400);
    const [row] = await api.region_pending_claim(1);
    await api.region_pending_failed(t, 'members', 'na', 'timeout');
    await mark(t, 'members');
    await api.region_pending_claim_tenant(t, ['removed']);
    expect(await settle(row)).toBe(false);
    expect(await queue(t)).toMatchObject([
      { attempts: 0, last_error: null, due: true, age: about(0) },
    ]);
    const [again] = await api.region_pending_claim(1);
    expect(again?.markedAt).not.toBe(row?.markedAt);
    expect(await settle(again)).toBe(true);
    expect(await queue(t)).toEqual([]);
  });

  it('a mark committed between claim and settling by a transaction that began earlier is delivered next', async () => {
    const t = newId();
    await connections(1, async (a) => {
      await a.query('begin');
      await markOn(a, t, 'members');
      await mark(t, 'members');
      const [row] = await api.region_pending_claim(50);
      await a.query('commit');
      expect(await settle(row)).toBe(true);
      const [next, ...rest] = await api.region_pending_claim(50);
      expect(rest).toEqual([]);
      expect(next).toMatchObject({ tenantId: t, kind: 'members' });
    });
  });

  it('a late mark that is older than the row moves the row on all the same', async () => {
    const t = newId();
    await connections(1, async (a) => {
      await a.query('begin');
      await markOn(a, t, 'members');
      await mark(t, 'members');
      const [row] = await api.region_pending_claim(50);
      await a.query('commit');
      // Another claim of the tenant folds A's mark before the first is settled.
      expect(await api.region_pending_claim_tenant(t, ['removed'])).toEqual([]);
      expect(await unfolded()).toBe(0);
      expect(await settle(row)).toBe(false);
      expect(await api.region_pending_claim(50)).toMatchObject([{ tenantId: t, kind: 'members' }]);
    });
  });

  it('waits longer after each failure, 300 seconds at most, and keeps a code only', async () => {
    const t = newId();
    await mark(t, 'tenant');
    await api.region_pending_claim(1);
    const waits: unknown[] = [];
    for (let i = 0; i < 11; i += 1) {
      // In one transaction, whose `now()` stands still.
      await db.sql('begin');
      await db.sql(
        `select platform_api.region_pending_failed($1::uuid, 'tenant', 'na', 'http_500')`,
        [t],
      );
      waits.push((await queue(t))[0]?.wait);
      await db.sql('commit');
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 300, 300]);
    expect(await queue(t)).toMatchObject([{ attempts: 11, last_error: 'http_500' }]);
    expect(await api.region_pending_claim(1)).toEqual([]);
    await later(300);
    expect(await api.region_pending_claim(1)).toMatchObject([{ attempts: 11 }]);
    for (const text of ['<html>Bad gateway', 'Timeout', '', 'a'.repeat(61), 'two\nlines', null]) {
      await api.region_pending_failed(t, 'tenant', 'na', text as string);
      expect((await queue(t))[0]?.last_error, String(text)).toBe('unknown');
    }
    // A row that is settled meanwhile comes back by no failure.
    await api.region_pending_failed(newId(), 'tenant', 'na', 'timeout');
    expect(await queue()).toHaveLength(1);
  });
});

describe('sessions that ended', () => {
  /** Notes `n` ended sessions, each a microsecond after the one before, as the trigger does. */
  const end = (id: string, n: number, region = 'na') =>
    db.sql(
      `with r as (
         insert into platform.region_revocations (tenant_id, session_id, region, revoked_at)
         select $1::uuid, gen_random_uuid(), $3, now() + i * interval '1 microsecond'
           from generate_series(1, $2::int) i returning 1)
       insert into platform.region_marks (tenant_id, kind, region)
       select $1::uuid, 'revocations', $3 from (select count(*) from r) x`,
      [id, n, region],
    );
  /** What a delivery carries: the oldest 2,000 of the tenant and region. */
  const snapshot = async (id: string, region = 'na') =>
    (
      await db.sql<{ id: string }>(
        `select session_id as id from platform.region_revocations
          where tenant_id = $1::uuid and region = $2 order by revoked_at, session_id limit 2000`,
        [id, region],
      )
    ).map((r) => r.id);

  it('4,500 of one tenant go out in three rounds, each id once', async () => {
    const t = await tenant('na');
    await clear();
    await end(t, 4500);
    const sent: string[][] = [];
    for (const last of [false, false, true]) {
      const [row, ...rest] = await api.region_pending_claim(50);
      expect(rest).toEqual([]);
      const ids = await snapshot(t);
      sent.push(ids);
      expect(await settle(row, ids)).toBe(last);
    }
    expect(sent.map((ids) => ids.length)).toEqual([2000, 2000, 500]);
    expect(new Set(sent.flat()).size).toBe(4500);
    expect(await queue()).toEqual([]);
    expect(await snapshot(t)).toEqual([]);
  });

  it('one committed between snapshot and settling by an older transaction is still there and sent next', async () => {
    const t = await tenant('na');
    const user = newId();
    await db.sql(`insert into auth."user" (id, name, email) values ($1::uuid, 'Ann', $2)`, [
      user,
      `${user}@example.test`,
    ]);
    const [early, late] = [newId(), newId()];
    await db.sql(
      `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
       select i, i::text, $2::uuid, $3::uuid, now(), now() from unnest($1::uuid[]) i`,
      [`{${early},${late}}`, user, t],
    );
    await clear();
    await connections(1, async (a) => {
      await a.query('begin');
      await a.query('delete from auth.session where id = $1::uuid', [early]);
      await db.sql('delete from auth.session where id = $1::uuid', [late]);
      const [row] = await api.region_pending_claim(50);
      const ids = await snapshot(t);
      expect(ids).toEqual([late]);
      await a.query('commit');
      expect(await settle(row, ids)).toBe(false);
      const [next] = await api.region_pending_claim(50);
      const more = await snapshot(t);
      expect(more).toEqual([early]);
      expect(await settle(next, more)).toBe(true);
      // Its mark was folded with the last claim, so nothing is left of it.
      expect([await queue(), await unfolded()]).toEqual([[], 0]);
    });
  });

  it('settles the sessions of this tenant and region alone', async () => {
    const [t, other] = [await tenant('na'), await tenant('na')];
    await clear();
    await end(t, 1);
    await end(other, 1);
    await end(t, 1, 'ap');
    const all = [...(await snapshot(t)), ...(await snapshot(other)), ...(await snapshot(t, 'ap'))];
    const mine = (await api.region_pending_claim(50)).find(
      (r) => r.tenantId === t && r.region === 'na',
    );
    expect(await settle(mine, all)).toBe(true);
    expect(await snapshot(t)).toEqual([]);
    expect(await snapshot(other)).toHaveLength(1);
    expect(await snapshot(t, 'ap')).toHaveLength(1);
    expect(await queue()).toHaveLength(2);
  });

  it('does not wait for a deletion of the tenant that is under way, and loses nothing when it is undone', async () => {
    const t = await tenant('na');
    await clear();
    await end(t, 3);
    const [row] = await api.region_pending_claim(50);
    const ids = await snapshot(t);
    await connections(1, async (a) => {
      await a.query('begin');
      await a.query('delete from platform.tenants where id = $1::uuid', [t]);
      expect(await settle(row, ids)).toBe(false);
      await a.query('rollback');
    });
    const [next] = await api.region_pending_claim(50);
    expect(await settle(next, await snapshot(t))).toBe(true);
  });
});

describe('two connections at once', () => {
  const sweep = 'select * from platform_api.region_pending_claim(50)';
  const claim = 'select * from platform_api.region_pending_claim_tenant($1::uuid, $2::text[])';

  it('one that sweeps and one that claims a tenant never wait for each other, with marks of three tenants', async () => {
    const tenants = [newId(), newId(), newId()];
    const all: RegionKind[] = ['removed', 'revocations', 'tenant', 'members', 'sessions'];
    const settled = new Set<string>();
    for (let round = 0; round < 25; round += 1) {
      for (const t of tenants) for (const kind of all) await mark(t, kind);
      const got = await Promise.all([
        api.region_pending_claim(50),
        ...tenants.map((t) => api.region_pending_claim_tenant(t, all)),
      ]);
      for (const row of got.flat())
        if (await settle(row)) settled.add(`${row.tenantId} ${row.kind}`);
    }
    expect(settled.size).toBe(15);
    expect([await queue(), await unfolded()]).toEqual([[], 0]);
  });

  it('nor when the sweep stands still half-way through the rows of the tenant', async () => {
    const t = newId();
    await mark(t, 'members');
    await mark(t, 'sessions');
    await api.region_pending_claim(50);
    for (const kind of ['members', 'sessions', 'tenant'] as const) await mark(t, kind);
    await connections(3, async (one, two, holder) => {
      await holder.query('begin');
      await holder.query(
        `select 1 from platform.region_pending where tenant_id = $1::uuid and kind = 'sessions' for update`,
        [t],
      );
      const [onePid, twoPid] = [await pidOf(one), await pidOf(two)];
      // It has written `members` and waits for the holder's `sessions`.
      const swept = one.query(sweep);
      await waitsFor(onePid, 'transactionid');
      await mark(t, 'tenant');
      const claimed = two.query(claim, [t, '{tenant,members}']);
      // Without the lock of the queue it would have written `tenant`, which the sweep writes next,
      // and wait for `members`: a deadlock as soon as the holder lets go.
      await pollUntil(async () => {
        const [row] = await db.sql<{ waits: boolean }>(
          `select wait_event_type = 'Lock' as waits from pg_stat_activity where pid = $1::int`,
          [twoPid],
        );
        return row?.waits === true;
      });
      await holder.query('commit');
      const [a, b] = await Promise.all([swept, claimed]);
      expect(a.map((r) => r.kind)).toEqual(['tenant', 'members', 'sessions']);
      expect(b.map((r) => r.kind)).toEqual(['tenant', 'members']);
    });
    expect(await unfolded()).toBe(0);
  });
});

describe('the order and the ages', () => {
  it('a new removal, revocation and member change go before 1,500 rows of the round, also out of a back-off', async () => {
    const t = newId();
    for (const kind of ['members', 'revocations', 'removed', 'tenant'] as const) {
      await mark(t, kind);
    }
    await api.region_pending_claim_tenant(t, ['members', 'revocations', 'removed', 'tenant']);
    for (let i = 0; i < 9; i += 1) await api.region_pending_failed(t, 'members', 'na', 'timeout');
    expect((await queue(t))[0]).toMatchObject({ kind: 'members', due: false });
    await roundRows(1500);
    for (const kind of ['members', 'revocations', 'removed'] as const) await mark(t, kind);
    const rows = await api.region_pending_claim(50);
    expect(rows).toHaveLength(50);
    // The one that failed goes last of the changes, and before the round.
    expect(rows.slice(0, 3)).toMatchObject([
      { tenantId: t, kind: 'removed' },
      { tenantId: t, kind: 'revocations' },
      { tenantId: t, kind: 'members', attempts: 9 },
    ]);
    expect(rows.slice(3).some((r) => r.tenantId === t)).toBe(false);
  });

  it('by kind, then the one that waits longest', async () => {
    const [young, old] = [newId(), newId()];
    await mark(NOBODY, 'databases');
    for (const kind of ['sessions', 'members', 'tenant', 'revocations', 'removed'] as const) {
      await mark(young, kind, 'na', 10);
      await mark(old, kind, 'na', 20);
    }
    const got = (await api.region_pending_claim(50)).map((r) => [r.kind, r.tenantId]);
    expect(got).toEqual([
      ['removed', old],
      ['removed', young],
      ['revocations', old],
      ['revocations', young],
      ['databases', NOBODY],
      ['tenant', old],
      ['tenant', young],
      ['members', old],
      ['members', young],
      ['sessions', old],
      ['sessions', young],
    ]);
  });

  it('a region that fails does not delay another, neither its changes nor its round', async () => {
    const t = newId();
    for (let i = 0; i < 60; i += 1) await mark(newId(), 'removed', 'ap', 600);
    for (const row of await api.region_pending_claim(200)) {
      await api.region_pending_failed(row.tenantId, row.kind, row.region, 'timeout');
    }
    await roundRows(60, 'ap', 3);
    await roundRows(60, 'na');
    await later(300);
    await mark(t, 'sessions');
    const first = await api.region_pending_claim(50);
    expect(first[0]).toMatchObject({ tenantId: t, region: 'na' });
    // The changes that failed, then the round of the region that answers, then that of the other.
    const regions = [...first, ...(await api.region_pending_claim(200))].map((r) => r.region);
    expect(regions).toEqual([
      'na',
      ...Array(60).fill('ap'),
      ...Array(60).fill('na'),
      ...Array(60).fill('ap'),
    ]);
  });

  it('says how long the oldest waits, unfolded marks among the changes', async () => {
    const none: object = { changeS: 0, roundS: 0, untriedChangeS: 0, untriedRound: 0 };
    expect(await api.region_pending_oldest()).toEqual(none);
    const t = newId();
    await mark(t, 'tenant', 'na', 100);
    expect(await api.region_pending_oldest()).toEqual({
      ...none,
      changeS: about(100),
      untriedChangeS: about(100),
    });
    await api.region_pending_claim(50);
    expect(await api.region_pending_oldest()).toEqual({
      ...none,
      changeS: about(100),
      untriedChangeS: about(100),
    });
    await roundRows(3);
    await roundRows(2, 'ap', 1);
    await api.region_pending_failed(t, 'tenant', 'na', 'timeout');
    expect(await api.region_pending_oldest()).toMatchObject({
      changeS: about(100),
      untriedChangeS: 0,
      untriedRound: 3,
    });
    expect((await api.region_pending_oldest()).roundS).toBeGreaterThanOrEqual(3000);
  });

  it('a row that fails and is marked again every minute keeps its first age', async () => {
    const t = newId();
    for (let minute = 10; minute > 0; minute -= 1) {
      await mark(t, 'sessions', 'na', minute * 60);
      // Folded out of its back-off and tried again at once.
      expect(kinds(await api.region_pending_claim(50))).toEqual(['sessions']);
      await api.region_pending_failed(t, 'sessions', 'na', 'timeout');
    }
    await mark(t, 'sessions', 'na', 50);
    expect(await api.region_pending_oldest()).toMatchObject({
      changeS: about(600),
      untriedChangeS: 0,
    });
    // Marked again during a delivery that was good: as old as that mark, and not failed any more.
    const [row] = await api.region_pending_claim(50);
    await mark(t, 'sessions');
    await api.region_pending_claim_tenant(t, []);
    expect(await settle(row)).toBe(false);
    const age = await api.region_pending_oldest();
    expect(age).toMatchObject({ changeS: about(0), untriedChangeS: about(0) });
  });

  it('a change folded into a row of the round that waited 50 minutes has the age of the change', async () => {
    await roundRows(1);
    const t = (await queue())[0]?.tenant_id as string;
    await mark(t, 'tenant', 'na', 20);
    await api.region_pending_claim(50);
    expect(await queue()).toMatchObject([{ tenant_id: t, round: false, age: about(20) }]);
    expect(await api.region_pending_oldest()).toEqual({
      changeS: about(20),
      roundS: 0,
      untriedChangeS: about(20),
      untriedRound: 0,
    });
  });
});

describe('the hourly round', () => {
  it('marks every regional tenant page by page, and the databases of each serving region once', async () => {
    const ids = [await tenant('na'), await tenant('eu'), await tenant('ca'), await tenant('na')];
    await clear();
    const regional = [ids[0], ids[2], ids[3]].sort() as string[];
    const first = await api.region_reconcile_mark(null, 2);
    expect(first).toEqual(regional.slice(0, 2));
    const rows = await queue();
    expect(rows.every((r) => r.round && r.due && r.attempts === 0)).toBe(true);
    // `na` and `ap` serve themselves; never `ca`, never the control plane's.
    expect(rows.filter((r) => r.tenant_id === NOBODY).map((r) => `${r.kind} ${r.region}`)).toEqual([
      'databases ap',
      'databases na',
    ]);
    expect(
      rows.filter((r) => r.tenant_id === first[0]).map((r) => `${r.kind} ${r.region}`),
    ).toEqual(['members na', 'sessions na', 'tenant na']);
    await clear();
    expect(await api.region_reconcile_mark(first[1] as string, 2)).toEqual([regional[2]]);
    expect(await queue()).toHaveLength(3);
    expect(await api.region_reconcile_mark(regional[2] as string, 2)).toEqual([]);
    expect(await queue()).toHaveLength(3);
  });

  it('of one region: its tenants and its databases alone', async () => {
    const t = await tenant('ca');
    await clear();
    const marked = async (region: string) => {
      await clear();
      const ids = await api.region_reconcile_mark(null, 10, region);
      return [ids, (await queue()).map((r) => `${r.kind} ${r.region}`).sort()];
    };
    expect(await marked('na')).toEqual([
      [t],
      ['databases na', 'members na', 'sessions na', 'tenant na'],
    ]);
    expect(await marked('ap')).toEqual([[], ['databases ap']]);
    expect(await marked('ca')).toEqual([[], []]);
    expect(await marked('eu')).toEqual([[], []]);
  });

  it('does not touch a row that is there', async () => {
    const t = await tenant('na');
    await clear();
    await mark(t, 'tenant', 'na', 90);
    await api.region_pending_claim(50);
    await api.region_pending_failed(t, 'tenant', 'na', 'timeout');
    const before = (await queue(t))[0];
    await api.region_reconcile_mark(null, 10);
    const after = await queue(t);
    expect(after.find((r) => r.kind === 'tenant')).toMatchObject({
      marked_at: before?.marked_at,
      round: false,
      attempts: 1,
      last_error: 'timeout',
    });
    expect(after.filter((r) => r.round).map((r) => r.kind)).toEqual(['members', 'sessions']);
  });
});

describe('the rights', () => {
  it('erp_admin executes the three functions of one tenant, erp_client all, nobody else any', async () => {
    const rows = await db.sql<{ name: string; roles: string[] }>(
      `select p.proname::text as name,
              array(select r.rolname::text from pg_roles r
                     where not r.rolsuper and r.oid <> p.proowner
                       and has_function_privilege(r.oid, p.oid, 'execute') order by 1) as roles
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('platform', 'platform_api')
          and p.proname ~ '^(region_pending_|region_reconcile_|region_queue_|regions_serving_)'
        order by 1`,
    );
    const both = ['erp_admin', 'erp_client'];
    expect(Object.fromEntries(rows.map((r) => [r.name, r.roles]))).toEqual({
      region_pending_claim: ['erp_client'],
      region_pending_claim_tenant: both,
      region_pending_done: both,
      region_pending_failed: both,
      region_pending_oldest: ['erp_client'],
      region_queue_fold: [],
      region_queue_lock: [],
      region_reconcile_mark: ['erp_client'],
      regions_serving_fixed: [],
    });
  });

  it('the staff code claims and settles what one tenant waits for', async () => {
    const t = newId();
    await mark(t, 'removed');
    const admin = platformApi('admin', db.env);
    const [row] = await admin.region_pending_claim_tenant(t, ['removed']);
    await admin.region_pending_failed(t, 'removed', 'na', 'timeout');
    expect(await admin.region_pending_done(t, 'removed', 'na', row?.markedAt as string, null)).toBe(
      true,
    );
    expect(await queue()).toEqual([]);
  });
});

// The report that a limit refused an act (TAB3S02c, platform migration 4323), called as erp_client:
// `experiment_touch` counts it and, for a `never` limit of a platform test, takes the version out of
// use in the same transaction. Whatever happens at once, a version is dropped once, its share goes
// to `a`, and no count lands on another owner's row. That it does what `touchEffect` says stands in
// packages/server-admin/test/experiments/touch-parity.test.ts, and what the real deletion of a
// tenant leaves in packages/server-admin/test/export-delete/export-delete.test.ts, because this
// package may import neither.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';
import { tenantRows } from './tenant-rows.ts';

const NIL = '00000000-0000-0000-0000-000000000000';
/** Every test and touch of this file has this kind. */
const KIND = `touch.${newId().replaceAll('-', '')}`;
const pa = platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
/**
 * What a call answers, or the code it fails with: the one the function raised, through the wrapper
 * or on a connection of its own, or the SQLSTATE of another error.
 */
const outcome = (p: Promise<unknown>): Promise<string> =>
  p.then(String, (e: unknown) => {
    if (e instanceof PlatformApiError) return e.code;
    const { code, message } = e as { code?: string; message?: string };
    return String(code === 'P0001' ? message : (code ?? e));
  });
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();

const made: string[] = [];
afterAll(async () => {
  await sql('delete from platform.experiment_touches where kind = $1', [KIND]);
  await sql('delete from platform.experiment_units where test_id = any($1::uuid[])', [made]);
  await sql('delete from platform.experiment_events where test_id = any($1::uuid[])', [made]);
  await sql('delete from platform.experiments where id = any($1::uuid[])', [made]);
});

type Key = 'a' | 'b' | 'c' | 'd';
interface Version {
  key: Key;
  ref: string;
  content: unknown;
  droppedAt: string | null;
  dropCode: string | null;
}
const version = (key: Key, over: Partial<Version> = {}): Version => ({
  key,
  ref: `ref-${key}`,
  content: { text: key, price: 9.5 },
  droppedAt: null,
  dropCode: null,
  ...over,
});
interface Stage {
  no: number;
  from: string;
  shares: Partial<Record<Key, number>>;
}
const versionsFor = (shares: Stage['shares']) =>
  (Object.keys(shares) as Key[]).map((key) => version(key));

/** A platform test with `shares` in its first stage and `over` set on it; answers its id. */
async function createTest(
  over: JsonObject = {},
  shares: Stage['shares'] = { a: 5000, b: 5000 },
): Promise<string> {
  const { tenant_id: _, ...row } = tenantRows.experiments?.(newTenantId()).row ?? {};
  const test = {
    ...row,
    kind: KIND,
    intake_until: at(86_400_000),
    versions: versionsFor(shares),
    stages: [{ no: 1, from: '2026-01-01T10:00:00.000Z', shares }],
    ...over,
  };
  const columns = Object.keys(test).join(', ');
  await sql(
    `insert into platform.experiments (${columns})
     select ${columns} from jsonb_populate_record(null::platform.experiments, $1::jsonb)`,
    [JSON.stringify(test)],
  );
  made.push(String((test as JsonObject).id));
  return String((test as JsonObject).id);
}
const DRAFT = { state: 'draft', started_at: null, intake_until: null };
const ENDED = { state: 'ended', ended_at: at(0), outcome: 'stopped' };
const watched = (winner: Key) => ({ state: 'watching', winner });

interface TestRow extends Record<string, unknown> {
  versions: Version[];
  stages: Stage[];
  rev: number;
  return_wanted: string | null;
}
const testOf = async (id: string): Promise<TestRow> =>
  (await sql('select * from platform.experiments where id = $1::uuid', [id]))[0] as TestRow;
/** What a touch may change of a test, taken out. */
const restOf = ({ versions, stages, rev, return_wanted, updated_at, ...rest }: TestRow) => rest;
const eventsOf = (id: string) =>
  sql(
    `select event, detail, origin, staff_id from platform.experiment_events
      where test_id = $1::uuid order by at, id`,
    [id],
  );
const touchesOf = (test: string) =>
  sql(
    `select version, code, tenant_id, count::int as n from platform.experiment_touches
      where kind = $1 and test_id = $2::uuid order by day, version, code`,
    [KIND, test],
  );
const countOf = async (test: string): Promise<number> =>
  (await touchesOf(test)).reduce((sum, row) => sum + Number(row.n), 0);
const sumOf = (stage: Stage | undefined) =>
  Object.values(stage?.shares ?? {}).reduce((sum, share) => sum + share, 0);

interface Touch {
  test: string | null;
  version?: string;
  code?: string;
  never?: boolean;
  tenant?: string | null;
}
const argsOf = ({ test, version: v = 'b', code = 'floor', never = true, tenant = null }: Touch) =>
  [KIND, test, v, code, never, tenant] as const;
const touch = (t: Touch) => pa.experiment_touch(...argsOf(t));
/** The same call on a connection of the test's own. */
const touchOn = async (c: SqlRunner, t: Touch) =>
  (
    await c.query(
      `select platform_api.experiment_touch(
         $1::text, $2::uuid, $3::text, $4::text, $5::bool, $6::uuid) as effect`,
      [...argsOf(t)],
    )
  )[0]?.effect;

type Role = 'client' | 'admin' | 'migrator';
/**
 * Runs `first` in an open transaction, starts `second` on another connection, waits until it waits
 * for the first (or, with `free`, has ended without waiting), and commits. Answers what each said.
 */
async function overlap<A>(
  first: (c: SqlRunner) => Promise<A>,
  second: (c: SqlRunner) => Promise<unknown>,
  { free = false, roles = ['client', 'client'] }: { free?: boolean; roles?: [Role, Role] } = {},
): Promise<[A, string]> {
  return withConn(roles[0], 'platform', (one) =>
    withConn(roles[1], 'platform', async (two) => {
      const [{ pid } = {}] = await two.query('select pg_backend_pid() as pid');
      await one.query('begin');
      const a = await first(one);
      let ended = false;
      const running = outcome(second(two)).finally(() => {
        ended = true;
      });
      await expect
        .poll(
          async () => {
            const [row] = await sql('select cardinality(pg_blocking_pids($1::int)) > 0 as waits', [
              pid,
            ]);
            return free ? ended : row?.waits;
          },
          { timeout: 10_000, interval: 20 },
        )
        .toBe(true);
      await one.query('commit');
      return [a, await running];
    }),
  );
}

/** Every touch at the same moment, each on a connection that is open already. */
async function atOnce(touches: Touch[]): Promise<unknown[]> {
  let open = 0;
  let go: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    go = resolve;
  });
  return Promise.all(
    touches.map((t) =>
      withConn('client', 'platform', async (c) => {
        await c.query('select 1');
        open += 1;
        if (open === touches.length) go();
        await ready;
        return touchOn(c, t);
      }),
    ),
  );
}

it('is security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
  const rows = await sql(
    `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
            pg_get_userbyid(p.proowner)::text as owner,
            array_to_string(p.proconfig, ';') as config,
            (select string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'public'), ' '
                               order by a.grantee::regrole::text)
               from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'platform_api' and p.proname = 'experiment_touch'`,
  );
  expect(rows).toEqual([
    {
      name: 'experiment_touch',
      definer: true,
      volatile: 'v',
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog, platform, pg_temp',
      grantees: 'erp_admin erp_client',
    },
  ]);
});

describe('a refused act of a platform test', () => {
  it('of a "never" limit drops the version: its share goes to `a` in a new stage', async () => {
    const id = await createTest({ rev: 4 }, { a: 6000, b: 3000, c: 1000 });
    const before = await testOf(id);
    const start = Date.now();
    expect(await touch({ test: id })).toBe('dropped');
    const after = await testOf(id);

    const from = after.stages[1]?.from ?? '';
    expect(new Date(from).toISOString()).toBe(from);
    expect(Math.abs(new Date(from).getTime() - start)).toBeLessThan(60_000);
    expect(after.stages).toEqual([
      ...before.stages,
      { no: 2, from, shares: { a: 9000, b: 0, c: 1000 } },
    ]);
    expect(after.versions).toEqual([
      version('a'),
      version('b', { droppedAt: from, dropCode: 'floor' }),
      version('c'),
    ]);
    expect(after).toMatchObject({ rev: 5, return_wanted: null });
    expect((after.updated_at as Date).toISOString()).toBe(from);
    expect(restOf(after)).toEqual(restOf(before));
    expect(await eventsOf(id)).toEqual([
      {
        event: 'dropped',
        detail: { rev: 5, stage: 2, version: 'b', code: 'floor' },
        origin: 'watch',
        staff_id: null,
      },
    ]);
    expect(await touchesOf(id)).toEqual([{ version: 'b', code: 'floor', tenant_id: null, n: 1 }]);
    // Every process reads the mark, and nothing went into the audit of the staff side.
    const open = (await pa.experiments_open()).find((t) => t.id === id);
    expect(open?.versions[1]).toMatchObject({ droppedAt: from, dropCode: 'floor' });
    expect(
      await sql('select 1 from platform.staff_audit where target like $1', [`%${id}%`]),
    ).toEqual([]);
  });

  it('drops a version while the test waits, and one that has no share yet', async () => {
    const waits = await createTest({ state: 'waits', winner: 'b' });
    expect(await touch({ test: waits })).toBe('dropped');
    expect(await testOf(waits)).toMatchObject({ state: 'waits', winner: 'b', rev: 2 });
    const unused = await createTest({}, { a: 5000, b: 5000, c: 0 });
    expect(await touch({ test: unused, version: 'c' })).toBe('dropped');
    const { stages } = await testOf(unused);
    expect(stages.map((s) => s.shares)).toEqual([
      { a: 5000, b: 5000, c: 0 },
      { a: 5000, b: 5000, c: 0 },
    ]);
  });

  it('wants the watched winner back, once: the first code stays', async () => {
    const id = await createTest(watched('b'), { a: 1000, b: 9000 });
    const before = await testOf(id);
    expect(await touch({ test: id })).toBe('return_wanted');
    expect(await touch({ test: id, code: 'ceiling' })).toBe('return_wanted');
    expect(await testOf(id)).toEqual({
      ...before,
      return_wanted: 'floor',
      rev: 2,
      updated_at: expect.any(Date),
    });
    expect(await eventsOf(id)).toEqual([
      {
        event: 'return_wanted',
        detail: { rev: 2, version: 'b', code: 'floor' },
        origin: 'watch',
        staff_id: null,
      },
    ]);
    expect(await countOf(id)).toBe(2);
    expect((await pa.experiments_open()).find((t) => t.id === id)?.returnWanted).toBe('floor');
  });

  it('is only counted when it moves nothing', async () => {
    const out = version('b', { droppedAt: at(-1000), dropCode: 'shares' });
    const cases: [what: string, id: string, over?: Partial<Touch>][] = [
      ['a limit that is no "never"', await createTest(), { never: false }],
      ['a version that is dropped already', await createTest({ versions: [version('a'), out] })],
      ['the version in use', await createTest(), { version: 'a' }],
      ['a version the test does not have', await createTest(), { version: 'd' }],
      ['a draft', await createTest(DRAFT)],
      ['an ended test', await createTest(ENDED)],
      ['a kind that watches itself', await createTest({ watched_by: 'kind' })],
      ['a watched winner that is `a`', await createTest(watched('a')), { version: 'a' }],
      ['a loser while the winner is watched', await createTest(watched('a'))],
      [
        'a watched winner of a kind of its own',
        await createTest({ ...watched('b'), watched_by: 'kind' }),
      ],
    ];
    for (const [what, id, over] of cases) {
      const before = await testOf(id);
      expect(await touch({ test: id, ...over }), what).toBe('counted');
      expect(await testOf(id), what).toEqual(before);
      expect(await eventsOf(id), what).toEqual([]);
      expect(await countOf(id), what).toBe(1);
    }
  });

  it('of an unknown test, and of none, is counted: the latter under the nil uuid', async () => {
    const unknown = newId();
    expect(await touch({ test: unknown })).toBe('counted');
    expect(await touchesOf(unknown)).toEqual([
      { version: 'b', code: 'floor', tenant_id: null, n: 1 },
    ]);
    expect(await touch({ test: null })).toBe('counted');
    expect(await touch({ test: NIL })).toBe('counted');
    expect(await touchesOf(NIL)).toEqual([{ version: 'b', code: 'floor', tenant_id: null, n: 2 }]);
  });

  it('of a tenant’s test, or under a tenant’s id, is refused; a test of the platform is looked for first', async () => {
    const { tenantId } = await createTestTenant();
    const theirs = newId();
    const index = (id: string) => pa.experiment_index_put(tenantId, id, KIND, 'running', null, 1);
    try {
      await index(theirs);
      for (const never of [true, false]) {
        for (const test of [theirs, tenantId]) {
          expect(await outcome(touch({ test, never }))).toBe('TEST_TAKEN');
          expect(await touchesOf(test)).toEqual([]);
        }
        // An index row that is wrong: the test is the platform's.
        const own = await createTest();
        await index(own);
        expect(await touch({ test: own, never })).toBe(never ? 'dropped' : 'counted');
      }
      expect(await touch({ test: theirs, tenant: tenantId })).toBe('counted');
      expect(await touch({ test: null, tenant: tenantId })).toBe('counted');
    } finally {
      await sql('delete from platform.experiment_index where tenant_id = $1::uuid', [tenantId]);
    }
  });

  it('one of three challengers after another: the shares sum to 10,000 and `a` has the rest', async () => {
    const id = await createTest({}, { a: 4000, b: 2500, c: 2000, d: 1500 });
    expect(await touch({ test: id, version: 'c' })).toBe('dropped');
    expect(await touch({ test: id, version: 'b', code: 'ceiling' })).toBe('dropped');
    const { stages, versions } = await testOf(id);
    expect(stages.map((s) => s.no)).toEqual([1, 2, 3]);
    expect(stages[1]?.shares).toEqual({ a: 6000, b: 2500, c: 0, d: 1500 });
    expect(stages[2]?.shares).toEqual({ a: 8500, b: 0, c: 0, d: 1500 });
    expect(stages.map(sumOf)).toEqual([10_000, 10_000, 10_000]);
    expect(versions.map((v) => v.dropCode)).toEqual([null, 'ceiling', 'floor', null]);
  });

  it('on two days has a row for each, today by UTC', async () => {
    const id = await createTest();
    await touch({ test: id, never: false });
    await sql(
      `update platform.experiment_touches
          set day = day - 1, last_at = last_at - interval '1 day' where test_id = $1::uuid`,
      [id],
    );
    await touch({ test: id, never: false });
    await touch({ test: id, never: false });
    const rows = await sql(
      `select count::int as n, day = (last_at at time zone 'utc')::date as same,
              now() - last_at < interval '1 hour' as fresh
         from platform.experiment_touches where test_id = $1::uuid order by day`,
      [id],
    );
    expect(rows[0]).toEqual({ n: 1, same: true, fresh: false });
    // Two rows, or three when midnight passed between the last two calls.
    expect(rows.slice(1).reduce((sum, r) => sum + Number(r.n), 0)).toBe(2);
    expect(rows.slice(1).every((r) => r.same === true && r.fresh === true)).toBe(true);
  });
});

describe('at the same moment', () => {
  it('ten calls on one version: ten counts, one drop, one stage, one event', async () => {
    const id = await createTest();
    const answers = await atOnce(Array.from({ length: 10 }, () => ({ test: id })));
    expect(answers.filter((a) => a === 'dropped')).toHaveLength(1);
    expect(answers.filter((a) => a === 'counted')).toHaveLength(9);
    expect(await countOf(id)).toBe(10);
    const after = await testOf(id);
    expect(after.stages).toHaveLength(2);
    expect(after.rev).toBe(2);
    expect(await eventsOf(id)).toHaveLength(1);
  });

  it('ten calls on a watched winner: ten counts, one mark, one event', async () => {
    const id = await createTest(watched('b'));
    const answers = await atOnce(
      Array.from({ length: 10 }, (_, i) => ({ test: id, code: `code_${i}` })),
    );
    expect(new Set(answers)).toEqual(new Set(['return_wanted']));
    expect(await countOf(id)).toBe(10);
    const { rev, return_wanted } = await testOf(id);
    expect(rev).toBe(2);
    expect(await eventsOf(id)).toMatchObject([{ detail: { code: return_wanted } }]);
  });

  it('touches of all challengers: each is dropped once, no stage is lost', async () => {
    const id = await createTest({}, { a: 4000, b: 2500, c: 2000, d: 1500 });
    const answers = await atOnce(
      ['b', 'c', 'd', 'b', 'c', 'd'].map((v) => ({ test: id, version: v })),
    );
    expect(answers.filter((a) => a === 'dropped')).toHaveLength(3);
    const { stages, rev } = await testOf(id);
    expect(rev).toBe(4);
    expect(stages.map((s) => s.no)).toEqual([1, 2, 3, 4]);
    expect(stages.map(sumOf)).toEqual(stages.map(() => 10_000));
    expect(stages.at(-1)?.shares).toEqual({ a: 10_000, b: 0, c: 0, d: 0 });
  });

  /** The locks and writes of a move of the staff side: its row, then a compare-and-set on `rev`. */
  const moveOn = async (c: SqlRunner, id: string, set: string, params: unknown[] = []) => {
    const [row] = await c.query(
      'select rev from platform.experiments where id = $1::uuid for update',
      [id],
    );
    const done = await c.query(
      `update platform.experiments set ${set}, rev = rev + 1
        where id = $1::uuid and rev = $2::int returning rev`,
      [id, row?.rev, ...params],
    );
    return done.length;
  };
  const NEW_STAGE = 'stages = stages || $3::text::jsonb';
  const staffFirst = { roles: ['admin', 'client'] as [Role, Role] };
  const touchFirst = { roles: ['client', 'admin'] as [Role, Role] };

  it('a new stage first, its clock ahead: the drop comes after it, from its shares', async () => {
    const id = await createTest();
    const ahead = at(9_000);
    const stage = { no: 2, from: ahead, shares: { a: 7000, b: 3000 } };
    const [, answer] = await overlap(
      (c) => moveOn(c, id, NEW_STAGE, [JSON.stringify(stage)]),
      (c) => touchOn(c, { test: id }),
      staffFirst,
    );
    expect(answer).toBe('dropped');
    const after = await testOf(id);
    expect(after.rev).toBe(3);
    // It begins no earlier than the stage it follows.
    expect(after.stages.slice(1)).toEqual([
      stage,
      { no: 3, from: ahead, shares: { a: 10_000, b: 0 } },
    ]);
  });

  it('the touch first: the new stage waits and sees the drop', async () => {
    const id = await createTest();
    const [effect, answer] = await overlap(
      (c) => touchOn(c, { test: id }),
      async (c) => {
        const [row] = await c.query(
          'select rev, stages from platform.experiments where id = $1::uuid for update',
          [id],
        );
        return JSON.stringify([row?.rev, (row?.stages as Stage[] | undefined)?.length]);
      },
      touchFirst,
    );
    expect([effect, answer]).toEqual(['dropped', '[2,2]']);
  });

  it('a stop first: the touch is counted and the ended test stays as it is', async () => {
    const id = await createTest();
    const [, answer] = await overlap(
      (c) => moveOn(c, id, `state = 'ended', ended_at = now(), outcome = 'stopped'`),
      (c) => touchOn(c, { test: id }),
      staffFirst,
    );
    expect(answer).toBe('counted');
    const after = await testOf(id);
    expect(after).toMatchObject({ state: 'ended', rev: 2 });
    expect(after.stages).toHaveLength(1);
    expect(await countOf(id)).toBe(1);
  });

  it('the touch first: a stop waits and ends the test with the drop in it', async () => {
    const id = await createTest();
    const [effect, moved] = await overlap(
      (c) => touchOn(c, { test: id }),
      (c) => moveOn(c, id, `state = 'ended', ended_at = now(), outcome = 'stopped'`),
      touchFirst,
    );
    // The staff side read the row after the drop, so its compare-and-set holds.
    expect([effect, moved]).toEqual(['dropped', '1']);
    expect(await testOf(id)).toMatchObject({ state: 'ended', rev: 3 });
  });

  it('a start of another test: neither waits for the other, about another thing', async () => {
    const [id, draft] = [await createTest(), await createTest(DRAFT)];
    const start = `state = 'running', started_at = now(), intake_until = now() + interval '1 day'`;
    const [moved, answer] = await overlap(
      (c) => moveOn(c, draft, start),
      (c) => touchOn(c, { test: id }),
      { ...staffFirst, free: true },
    );
    expect([moved, answer]).toEqual([1, 'dropped']);
    expect(await testOf(draft)).toMatchObject({ state: 'running', rev: 2 });
    expect((await testOf(draft)).stages).toHaveLength(1);
  });

  it('a stop and the start of the next test of the same thing: the touch finds the old one ended', async () => {
    const subject = newId();
    const [id, next] = [await createTest({ subject }), await createTest({ ...DRAFT, subject })];
    const start = `state = 'running', started_at = now(), intake_until = now() + interval '1 day'`;
    const [, answer] = await overlap(
      async (c) => {
        await moveOn(c, id, `state = 'ended', ended_at = now(), outcome = 'stopped'`);
        return moveOn(c, next, start);
      },
      (c) => touchOn(c, { test: id }),
      staffFirst,
    );
    expect(answer).toBe('counted');
    expect(await testOf(next)).toMatchObject({ state: 'running', rev: 2 });
    expect((await testOf(next)).stages).toHaveLength(1);
  });

  it('a unit that is noted: it does not wait, and the version it was drawn is out', async () => {
    const id = await createTest();
    const note = async (c: SqlRunner, unit: string, stage: number, share: number) =>
      (
        await c.query(
          `select version, stage from platform_api.experiment_unit_note(
             $1::uuid, $2::text, null, 'b', $3::int, $4::int, null)`,
          [id, unit, stage, share],
        )
      )
        .map((r) => `${r.version}${r.stage}`)
        .join();
    const [effect, noted] = await overlap(
      (c) => touchOn(c, { test: id }),
      (c) => note(c, 'visitor:at-once', 1, 5000),
      { free: true },
    );
    // Its row names the stage it was drawn in; every process that reads it sees that `b` is out.
    expect([effect, noted]).toEqual(['dropped', 'b1']);
    const open = (await pa.experiments_open()).find((t) => t.id === id);
    expect(open?.versions[1]?.droppedAt).not.toBeNull();
    // Nobody is drawn `b` in the new stage.
    const late = withConn('client', 'platform', (c) => note(c, 'visitor:late', 2, 0));
    await expect(late).rejects.toThrow('INVALID_DRAW');
  });
});

describe('a refused act of a tenant', () => {
  const tenantPair = async () =>
    [(await createTestTenant()).tenantId, (await createTestTenant()).tenantId] as const;
  const indexed = async (tenant: string, test = newId()) => {
    await pa.experiment_index_put(tenant, test, KIND, 'running', null, 1);
    return test;
  };

  it('is counted with its tenant and nothing else, with a test and without one', async () => {
    const [a] = await tenantPair();
    const test = await indexed(a);
    // The index may be late, so a test it does not know is taken.
    for (const id of [test, newId()]) {
      expect(await touch({ test: id, tenant: a })).toBe('counted');
      expect(await touch({ test: id, tenant: a, never: false })).toBe('counted');
      expect(await touchesOf(id)).toEqual([{ version: 'b', code: 'floor', tenant_id: a, n: 2 }]);
      expect(await eventsOf(id)).toEqual([]);
    }
    expect(await touch({ test: null, tenant: a })).toBe('counted');
    expect(await touchesOf(a)).toEqual([{ version: 'b', code: 'floor', tenant_id: a, n: 1 }]);
    const yesterday = at(-86_400_000).slice(0, 10);
    expect(await pa.experiment_touch_counts(a, test, yesterday)).toEqual([
      { version: 'b', code: 'floor', refused: 2 },
    ]);
  });

  it('never reaches a test of the platform: TEST_TAKEN, before and after its own touch', async () => {
    const [a] = await tenantPair();
    const id = await createTest();
    const before = await testOf(id);
    expect(await outcome(touch({ test: id, tenant: a }))).toBe('TEST_TAKEN');
    expect(await touchesOf(id)).toEqual([]);
    expect(await testOf(id)).toEqual(before);
    expect(await touch({ test: id, never: false })).toBe('counted');
    expect(await outcome(touch({ test: id, tenant: a }))).toBe('TEST_TAKEN');
    expect(await touchesOf(id)).toEqual([{ version: 'b', code: 'floor', tenant_id: null, n: 1 }]);
  });

  it('never counts as an act of the platform without a test, whoever comes first', async () => {
    const [a] = await tenantPair();
    const own = { test: null, code: 'nil' };
    const count = async () => (await touchesOf(NIL)).filter((r) => r.code === 'nil');
    const planted = { test: NIL, tenant: a, code: 'nil' };
    expect(await outcome(touch(planted))).toBe('TEST_TAKEN');
    expect(await count()).toEqual([]);
    expect(await touch(own)).toBe('counted');
    expect(await outcome(touch(planted))).toBe('TEST_TAKEN');
    expect(await count()).toMatchObject([{ tenant_id: null, n: 1 }]);
  });

  it('never counts on another tenant, with its test or its id, whoever comes first', async () => {
    const [a, b] = await tenantPair();
    for (const theirs of [await indexed(b), b]) {
      expect(await outcome(touch({ test: theirs, tenant: a }))).toBe('TEST_TAKEN');
      expect(await touchesOf(theirs)).toEqual([]);
      expect(await touch({ test: theirs, tenant: b })).toBe('counted');
      expect(await outcome(touch({ test: theirs, tenant: a }))).toBe('TEST_TAKEN');
      expect(await touchesOf(theirs)).toEqual([
        { version: 'b', code: 'floor', tenant_id: b, n: 1 },
      ]);
    }
    // A test that no index row names yet belongs to whoever touches it first.
    for (const [first, second] of [
      [a, b],
      [a, null],
      [null, a],
    ]) {
      const late = newId();
      expect(await touch({ test: late, tenant: first })).toBe('counted');
      expect(await outcome(touch({ test: late, tenant: second }))).toBe('TEST_TAKEN');
      expect(await touchesOf(late)).toMatchObject([{ tenant_id: first, n: 1 }]);
    }
  });

  it('two owners with one new test id at once: one is counted, the other refused', async () => {
    const [a, b] = await tenantPair();
    const id = newId();
    const [first, second] = await overlap(
      (c) => touchOn(c, { test: id, tenant: a }),
      (c) => touchOn(c, { test: id, tenant: b }),
    );
    expect([first, second]).toEqual(['counted', 'TEST_TAKEN']);
    expect(await touchesOf(id)).toMatchObject([{ tenant_id: a, n: 1 }]);
  });

  /** The order of `deleteTenant`: the tenant's own row, then the touches. */
  const deletion = async (c: SqlRunner, tenant: string) => {
    for (const table of ['tenant_billing', 'tenant_domains']) {
      await c.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenant]);
    }
    await c.query('delete from platform.tenants where id = $1::uuid', [tenant]);
    return (
      await c.query(
        'delete from platform.experiment_touches where tenant_id = $1::uuid returning 1',
        [tenant],
      )
    ).length;
  };
  const left = (tenant: string) =>
    sql('select 1 from platform.experiment_touches where tenant_id = $1::uuid', [tenant]);

  it('a touch, then the deletion of its tenant: the deletion waits and takes the row', async () => {
    const [a] = await tenantPair();
    const [effect, deleted] = await overlap(
      (c) => touchOn(c, { test: newId(), tenant: a }),
      async (c) => {
        await c.query('begin');
        const n = await deletion(c, a);
        await c.query('commit');
        return n;
      },
      { roles: ['client', 'migrator'] },
    );
    expect([effect, deleted]).toEqual(['counted', '1']);
    expect(await left(a)).toEqual([]);
  });

  it('the deletion first: the touch waits and is refused', async () => {
    const [a] = await tenantPair();
    const [, answer] = await overlap(
      (c) => deletion(c, a),
      (c) => touchOn(c, { test: newId(), tenant: a }),
      { roles: ['migrator', 'client'] },
    );
    expect(answer).toBe('TENANT_NOT_FOUND');
    expect(await left(a)).toEqual([]);
  });
});

describe('what is refused before anything is written', () => {
  it('a kind, a code or a version that is none, and a null', async () => {
    const id = await createTest();
    const before = await testOf(id);
    const good = [KIND, id, 'b', 'floor', true, null] as unknown[];
    const cases: [what: string, place: number, value: unknown][] = [
      ['an empty kind', 0, ''],
      ['a kind of 81 characters', 0, 'k'.repeat(81)],
      ['a kind with a hyphen', 0, 'my-kind'],
      ['no kind', 0, null],
      ['an empty code', 3, ''],
      ['a code of 81 characters', 3, 'c'.repeat(81)],
      ['no code', 3, null],
      ['a version "e"', 2, 'e'],
      ['an empty version', 2, ''],
      ['no version', 2, null],
      ['nothing about `never`', 4, null],
    ];
    for (const [what, place, value] of cases) {
      const args = good.with(place, value) as Parameters<typeof pa.experiment_touch>;
      expect(await outcome(pa.experiment_touch(...args)), what).toBe('INVALID_TOUCH');
    }
    expect(await testOf(id)).toEqual(before);
    expect(await touchesOf(id)).toEqual([]);
    // 80 characters are a code, whatever their bytes.
    const longest = '\u{1f600}'.repeat(80);
    expect(await touch({ test: id, code: longest })).toBe('dropped');
    expect((await testOf(id)).versions[1]?.dropCode).toBe(longest);
  });

  it('an unknown tenant', async () => {
    const [test, tenant] = [newId(), newTenantId()];
    expect(await outcome(touch({ test, tenant }))).toBe('TENANT_NOT_FOUND');
    expect(await touchesOf(test)).toEqual([]);
  });
});

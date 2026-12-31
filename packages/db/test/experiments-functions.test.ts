// What a tenant's process may do with the tests of the platform (TAB1S04, docs/design/part-43.md
// 7.5): the four functions of platform migrations 4303 and 4304, called as erp_client. The stored row of a
// unit always wins over a new draw, also with two calls at once; the staff index takes only a
// higher rev; a switch is answered as one yes or no; the tables themselves stay closed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExperimentRow, ExperimentUnitRow, JsonObject, SqlRunner } from '../src/contract.ts';
import { PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const DENIED = '42501';
const HOUR = 3_600_000;
const NAMES = [
  'experiment_index_put',
  'experiment_off',
  'experiment_unit_note',
  'experiments_open',
];
/**
 * Every table `platform.experiment*` with the rights of `erp_client` on it, on the table or on a
 * column. A new table gets one line; none of them has a right without a reason in its migration.
 */
const EXPERIMENT_TABLE_RIGHTS: Readonly<Record<string, readonly string[]>> = {
  experiment_ai_settings: [],
  experiment_ai_use: [],
  experiment_applies: [],
  experiment_events: [],
  experiment_index: [],
  experiment_kinds: [],
  experiment_limit_history: [],
  experiment_proposals: [],
  experiment_switches: [],
  experiment_touches: [],
  experiment_totals: [],
  experiment_units: [],
  experiments: [],
};
const pa = platformApi('client');
const sql = (text: string, params: unknown[] = [], role: 'migrator' | 'client' = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
const time = (d: unknown): number => (d as Date).getTime();
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();

const made: string[] = [];
afterAll(async () => {
  await sql('delete from platform.experiment_units where test_id = any($1::uuid[])', [made]);
  await sql('delete from platform.experiments where id = any($1::uuid[])', [made]);
});

/** A platform test that takes units, with `over` set on it; answers its id. */
async function createTest(over: JsonObject = {}): Promise<string> {
  const { tenant_id: _, ...row } = tenantRows.experiments?.(newTenantId()).row ?? {};
  const test: JsonObject = { ...row, intake_until: at(24 * HOUR), ...over };
  const columns = Object.keys(test).join(', ');
  await sql(
    `insert into platform.experiments (${columns})
     select ${columns} from jsonb_populate_record(null::platform.experiments, $1::jsonb)`,
    [JSON.stringify(test)],
  );
  made.push(String(test.id));
  return String(test.id);
}
const DRAFT = { state: 'draft', started_at: null, intake_until: null };
const ENDED = { state: 'ended', ended_at: at(0), outcome: 'stopped' };
const setTest = (id: string, set: string) =>
  sql(`update platform.experiments set ${set} where id = $1::uuid`, [id]);
const closeIntake = (id: string) => setTest(id, `intake_until = now() - interval '1 second'`);
/** The last day of intake is over, or the test waits for a decision: no new unit either way. */
const CLOSED_TO_NEW = {
  'after the last day of intake': closeIntake,
  'while it waits': (id: string) => setTest(id, `state = 'waits'`),
};

interface UnitRow extends Record<string, unknown> {
  unit: string;
  version: string;
  stage: number;
  share: number;
  counted: boolean;
  user_id: string | null;
  seen_at: Date;
  goals_done: number;
  due_at: Date | null;
}
const unitsOf = async (test: string): Promise<UnitRow[]> =>
  (await sql('select * from platform.experiment_units where test_id = $1::uuid order by unit', [
    test,
  ])) as unknown as UnitRow[];
const unitOf = async (test: string, unit: string): Promise<UnitRow | undefined> =>
  (await unitsOf(test)).find((r) => r.unit === unit);

interface Note {
  unit: string;
  before?: string;
  version?: string;
  stage?: number;
  share?: number;
  user?: string;
}
const noteArgs = (n: Note) =>
  [
    n.unit,
    n.before ?? null,
    n.version ?? 'a',
    n.stage ?? 1,
    n.share ?? 5000,
    n.user ?? null,
  ] as const;
const note = (test: string, n: Note): Promise<ExperimentUnitRow | null> =>
  pa.experiment_unit_note(test, ...noteArgs(n));
/** The same call on a connection of the test's own. */
const noteOn = async (c: SqlRunner, test: string, n: Note) =>
  (
    await c.query(
      `select * from platform_api.experiment_unit_note(
         $1::uuid, $2::text, $3::text, $4::text, $5::int, $6::int, $7::uuid)`,
      [test, ...noteArgs(n)],
    )
  )[0] ?? null;
const visitorName = () => `visitor:${newId()}`;
const person = () => {
  const user = newId();
  return { unit: `user:${user}`, user };
};

/**
 * Runs `first` in an open transaction, starts `second` on another connection, waits until the
 * second one waits for the first (or, with `free`, has ended without waiting), and commits.
 */
async function overlap(
  test: string,
  first: Note,
  second: Note,
  { free = false }: { free?: boolean } = {},
) {
  return withConn('client', 'platform', (one) =>
    withConn('client', 'platform', async (two) => {
      const [{ pid } = {}] = await two.query('select pg_backend_pid() as pid');
      await one.query('begin');
      const a = await noteOn(one, test, first);
      let ended = false;
      const running = noteOn(two, test, second).finally(() => {
        ended = true;
      });
      running.catch(() => {});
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
      return [a, await running] as const;
    }),
  );
}

/** Every note at the same moment, each on a connection that is open already. */
async function atOnce(test: string, notes: Note[]) {
  let open = 0;
  let go: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    go = resolve;
  });
  return Promise.all(
    notes.map((n) =>
      withConn('client', 'platform', async (c) => {
        await c.query('select 1');
        open += 1;
        if (open === notes.length) go();
        await ready;
        return noteOn(c, test, n);
      }),
    ),
  );
}

describe('the rights', () => {
  it('each function is security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), true) as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[]) order by 1`,
      [NAMES],
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        volatile: ['experiments_open', 'experiment_off'].includes(String(r.name)) ? 's' : 'v',
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
  });

  it('erp_client has no right on any platform.experiment* table', async () => {
    const tables = await sql(
      `select c.relname::text as name,
              array(
                select p.name from unnest($1::text[]) with ordinality p(name, place)
                 where has_table_privilege('erp_client', c.oid, p.name)
                    or case when p.name in ('select', 'insert', 'update', 'references')
                            then has_any_column_privilege('erp_client', c.oid, p.name) end
                 order by p.place
              ) as rights
         from pg_class c
        where c.relnamespace = 'platform'::regnamespace and c.relkind = 'r'
          and c.relname like 'experiment%' order by 1`,
      [['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']],
    );
    // A table without a line in the list fails here, and so does a line without its table.
    expect(Object.fromEntries(tables.map((t) => [t.name, t.rights]))).toEqual(
      EXPERIMENT_TABLE_RIGHTS,
    );
    for (const [name, rights] of Object.entries(EXPERIMENT_TABLE_RIGHTS)) {
      for (const [right, statement] of [
        ['select', `select 1 from platform.${name}`],
        ['delete', `delete from platform.${name}`],
      ] as const) {
        if (rights.includes(right)) continue;
        expect(await failure(sql(statement, [], 'client')), statement).toBe(DENIED);
      }
    }
  });
});

describe('experiments_open', () => {
  it('answers every open test by id, no draft and no ended one, with times as UTC text', async () => {
    const watched = '2031-05-06T07:08:09.123Z';
    const running = await createTest({ intake_until: '2031-02-03T04:05:06Z' });
    const waits = await createTest({ state: 'waits' });
    const watching = await createTest({
      state: 'watching',
      winner: 'b',
      watched_until: watched,
      limits_rev: 4,
      waived: ['max_share'],
      rev: 7,
      return_wanted: 'floor',
    });
    const closed = [await createTest(DRAFT), await createTest(ENDED)];

    const open = await pa.experiments_open();
    const ids = open.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([running, waits, watching]));
    for (const id of closed) expect(ids).not.toContain(id);
    expect(ids).toEqual([...ids].sort());
    const byId = (id: string) => open.find((t) => t.id === id) as ExperimentRow;
    const [stored] = await sql('select * from platform.experiments where id = $1::uuid', [
      watching,
    ]);
    expect(byId(watching)).toEqual({
      id: watching,
      kind: 'test.kind',
      subject: stored?.subject,
      state: 'watching',
      delivery: 'drawn',
      watchedBy: 'engine',
      versions: stored?.versions,
      stages: stored?.stages,
      goals: stored?.goals,
      winner: 'b',
      intakeUntil: new Date(time(stored?.intake_until)).toISOString(),
      watchedUntil: watched,
      limitsRev: 4,
      waived: ['max_share'],
      rev: 7,
      returnWanted: 'floor',
    });
    expect(byId(running)).toMatchObject({
      state: 'running',
      intakeUntil: '2031-02-03T04:05:06.000Z',
      watchedUntil: null,
      winner: null,
      limitsRev: null,
      waived: [],
      returnWanted: null,
    });
    expect(byId(waits).state).toBe('waits');
  });

  it('the function itself answers these columns and no other', async () => {
    const id = await createTest();
    const rows = await sql('select * from platform_api.experiments_open()', [], 'client');
    const row = rows.find((r) => r.id === id) ?? {};
    expect(Object.keys(row).join(' ')).toBe(
      'id kind subject state delivery watched_by versions stages goals winner intake_until ' +
        'watched_until limits_rev waived rev return_wanted',
    );
  });
});

describe('experiment_unit_note, one call after the other', () => {
  it('stores a new unit with the clock of the database and the first goal’s time', async () => {
    const goals = [
      { key: 'late', afterHours: 336 },
      { key: 'first', afterHours: 1.5 },
      { key: 'later', afterHours: 24 },
    ];
    const test = await createTest({ goals });
    const p = person();
    const [before] = await sql('select clock_timestamp() as t');
    const got = await note(test, { ...p, version: 'b' });
    const [after] = await sql('select clock_timestamp() as t');
    const row = (await unitOf(test, p.unit)) as UnitRow;
    expect(got).toEqual({
      version: 'b',
      stage: 1,
      share: 5000,
      counted: true,
      seenAt: row.seen_at.toISOString(),
      added: true,
    });
    expect(row).toMatchObject({ user_id: p.user, goals_done: 0, counted: true });
    expect(row.seen_at.getTime()).toBeGreaterThanOrEqual(time(before?.t));
    expect(row.seen_at.getTime()).toBeLessThanOrEqual(time(after?.t));
    expect(time(row.due_at) - row.seen_at.getTime()).toBe(1.5 * HOUR);
  });

  it('answers the stored row whatever is drawn, also a draw the test does not have', async () => {
    const test = await createTest();
    const unit = visitorName();
    const first = await note(test, { unit, version: 'b' });
    const was = await unitsOf(test);
    const again = { ...first, added: false };
    expect(await note(test, { unit, version: 'a' })).toEqual(again);
    expect(await note(test, { unit, version: 'x', stage: 9, share: -1 })).toEqual(again);
    // A unit with a row needs no user, not even with `before`.
    expect(await note(test, { unit, before: visitorName() })).toEqual(again);
    for (const close of Object.values(CLOSED_TO_NEW)) {
      await close(test);
      expect(await note(test, { unit })).toEqual(again);
    }
    await setTest(test, `state = 'watching'`);
    expect(await note(test, { unit })).toEqual(again);
    expect(await unitsOf(test)).toEqual(was);
  });

  it('answers no row at all for an ended, an unknown and a draft test', async () => {
    const test = await createTest();
    const [unit, visitor] = [visitorName(), visitorName()];
    await note(test, { unit });
    await note(test, { unit: visitor });
    await setTest(test, `state = 'ended', ended_at = now(), outcome = 'stopped'`);
    const draft = await createTest(DRAFT);
    await sql(
      `insert into platform.experiment_units (test_id, unit, version, stage, share, seen_at)
       values ($1::uuid, $2, 'a', 1, 5000, now())`,
      [draft, unit],
    );
    for (const id of [test, draft, newId()]) {
      const was = await unitsOf(id);
      expect(await note(id, { unit })).toBeNull();
      expect(await note(id, person())).toBeNull();
      expect(await note(id, { ...person(), before: visitor })).toBeNull();
      expect(await note(id, { unit: visitorName(), before: visitor })).toBeNull();
      expect(await unitsOf(id)).toEqual(was);
    }
  });

  it('takes new units only while it runs before the last day of intake, or is watched', async () => {
    for (const [when, close] of Object.entries(CLOSED_TO_NEW)) {
      const test = await createTest();
      await close(test);
      expect(await note(test, person()), when).toBeNull();
      // Nothing is looked at beyond that, not even a wrong draw.
      expect(await note(test, { unit: '', version: 'x' }), when).toBeNull();
      expect(await unitsOf(test), when).toEqual([]);
    }
    const watching = await createTest({ state: 'watching', winner: 'b' });
    await closeIntake(watching);
    expect(await note(watching, { ...person(), version: 'b' })).toMatchObject({
      version: 'b',
      added: true,
    });
  });

  it('INVALID_DRAW unless the stage exists and gives the version exactly that share', async () => {
    const test = await createTest({
      stages: [
        { no: 1, from: at(-HOUR), shares: { a: 9000, b: 1000 } },
        { no: 2, from: at(0), shares: { a: 10_000, b: 0 } },
      ],
    });
    const unit = visitorName();
    const wrong: Note[] = [
      { unit, stage: 3, version: 'a', share: 10_000 },
      { unit, stage: 0, version: 'a', share: 9000 },
      { unit, stage: 1, version: 'c', share: 1000 },
      { unit, stage: 1, version: 'a', share: 1000 },
      { unit, stage: 1, version: 'b', share: 9000 },
      { unit, stage: 1, version: 'b', share: 0 },
      // A version whose share in the stage is 0 is never given.
      { unit, stage: 2, version: 'b', share: 0 },
      { unit, stage: 2, version: 'a', share: 9000 },
    ];
    for (const n of wrong) {
      expect(await failure(note(test, n)), JSON.stringify(n)).toBe('INVALID_DRAW');
    }
    for (const i of [2, 3, 4]) {
      const args: unknown[] = [test, unit, null, 'a', 1, 9000, null];
      args[i + 1] = null;
      expect(
        await failure(
          pa.experiment_unit_note(...(args as Parameters<typeof pa.experiment_unit_note>)),
        ),
        `null at ${i + 1}`,
      ).toBe('INVALID_DRAW');
    }
    expect(await unitsOf(test)).toEqual([]);
    // An older stage is still one: the page may have drawn before the new one began.
    expect(await note(test, { unit, stage: 1, version: 'b', share: 1000 })).toMatchObject({
      stage: 1,
      share: 1000,
      added: true,
    });
  });

  it('INVALID_UNIT unless the unit has 1 to 120 characters, also when it takes a visitor over', async () => {
    const test = await createTest();
    const visitor = visitorName();
    await note(test, { unit: visitor });
    const was = await unitsOf(test);
    for (const unit of ['', 'x'.repeat(121), null as unknown as string]) {
      expect(await failure(note(test, { unit }))).toBe('INVALID_UNIT');
      expect(await failure(note(test, { unit, before: visitor, user: newId() }))).toBe(
        'INVALID_UNIT',
      );
    }
    expect(await unitsOf(test)).toEqual(was);
    expect(await note(test, { unit: 'ü'.repeat(120) })).toMatchObject({ added: true });
  });
});

describe('experiment_unit_note, a visitor who becomes a person', () => {
  it('refuses `before` without the user, and draws nothing anew', async () => {
    const test = await createTest();
    const visitor = visitorName();
    await note(test, { unit: visitor });
    const was = await unitsOf(test);
    expect(await failure(note(test, { unit: person().unit, before: visitor }))).toBe(
      'USER_REQUIRED',
    );
    expect(await failure(note(test, { unit: person().unit, before: visitorName() }))).toBe(
      'USER_REQUIRED',
    );
    expect(await unitsOf(test)).toEqual(was);
  });

  const moments = {
    'while it runs': async () => {},
    ...CLOSED_TO_NEW,
    'while it is watched': (id: string) => setTest(id, `state = 'watching', winner = 'a'`),
  };
  it.each(Object.entries(moments))(
    'the person keeps the visitor’s row, which stops counting, %s',
    async (_when, move) => {
      const test = await createTest();
      const visitor = visitorName();
      const p = person();
      await note(test, { unit: visitor, version: 'b' });
      // A visitor whose first goal was read and whose next one is due on another day.
      await sql(
        `update platform.experiment_units
            set goals_done = 1, due_at = '2031-01-01T00:00:00Z', seen_at = '2026-01-05T00:00:00Z'
          where test_id = $1::uuid`,
        [test],
      );
      const [was] = await unitsOf(test);
      await move(test);
      const got = await note(test, { ...p, before: visitor, version: 'a' });
      expect(got).toEqual({
        version: 'b',
        stage: 1,
        share: 5000,
        counted: true,
        seenAt: '2026-01-05T00:00:00.000Z',
        added: true,
      });
      expect(await unitOf(test, p.unit)).toEqual({ ...was, unit: p.unit, user_id: p.user });
      expect(await unitOf(test, visitor)).toEqual({
        ...was,
        user_id: p.user,
        counted: false,
        due_at: null,
      });
      // Again, with and without the visitor: the same row.
      const all = await unitsOf(test);
      expect(await note(test, { ...p, before: visitor })).toEqual({ ...got, added: false });
      expect(await note(test, p)).toEqual({ ...got, added: false });
      expect(await note(test, { unit: visitor })).toMatchObject({ version: 'b', counted: false });
      expect(await unitsOf(test)).toEqual(all);
    },
  );

  it.each(Object.entries(moments))(
    'a visitor noted with the person’s own id is taken over like any other, %s',
    async (_when, move) => {
      const test = await createTest();
      const visitor = visitorName();
      const p = person();
      await note(test, { unit: visitor, version: 'b', user: p.user });
      const [was] = await unitsOf(test);
      expect(was).toMatchObject({ user_id: p.user, counted: true });
      await move(test);
      const got = await note(test, { ...p, before: visitor, version: 'a' });
      expect(got).toMatchObject({ version: 'b', counted: true, added: true });
      expect(await unitOf(test, p.unit)).toEqual({ ...was, unit: p.unit });
      expect(await unitOf(test, visitor)).toEqual({ ...was, counted: false, due_at: null });
      expect(await note(test, { ...p, before: visitor })).toEqual({ ...got, added: false });
      expect((await unitsOf(test)).filter((r) => r.counted)).toHaveLength(1);
    },
  );

  it('a visitor noted with a person’s id gives its version to that person, once, and to nobody else', async () => {
    const test = await createTest();
    const visitor = visitorName();
    const [own, other, late] = [person(), person(), person()];
    await note(test, { unit: visitor, version: 'b', user: own.user });
    const was = await unitOf(test, visitor);
    // Another person is drawn anew and leaves the visitor as it was.
    expect(await note(test, { ...other, before: visitor, version: 'a' })).toMatchObject({
      version: 'a',
      added: true,
    });
    expect(await unitOf(test, visitor)).toEqual(was);
    expect(await note(test, { ...own, before: visitor, version: 'a' })).toMatchObject({
      version: 'b',
      added: true,
    });
    // So is a second unit of the same person, for whom the visitor counts no longer.
    const second = { unit: `second:${newId()}`, before: visitor, user: own.user };
    expect(await note(test, { ...second, version: 'a' })).toMatchObject({
      version: 'a',
      added: true,
    });
    const all = await unitsOf(test);
    await closeIntake(test);
    for (const n of [
      { ...late, before: visitor },
      { ...second, unit: `third:${newId()}` },
    ]) {
      expect(await note(test, n)).toBeNull();
    }
    expect(await unitsOf(test)).toEqual(all);
  });

  it('a visitor that names a person already is not taken over again', async () => {
    const test = await createTest();
    const visitor = visitorName();
    const [one, two, late] = [person(), person(), person()];
    await note(test, { unit: visitor, version: 'b' });
    await note(test, { ...one, before: visitor });
    const was = [await unitOf(test, visitor), await unitOf(test, one.unit)];
    // The second person gets a draw of their own, and none once the test takes no new units.
    expect(await note(test, { ...two, before: visitor, version: 'a' })).toMatchObject({
      version: 'a',
      counted: true,
      added: true,
    });
    expect(await failure(note(test, { ...late, before: visitor, version: 'x' }))).toBe(
      'INVALID_DRAW',
    );
    await closeIntake(test);
    expect(await note(test, { ...late, before: visitor })).toBeNull();
    expect([await unitOf(test, visitor), await unitOf(test, one.unit)]).toEqual(was);
    expect(await unitsOf(test)).toHaveLength(3);
  });

  it('an unknown visitor, or one of another test, gives a draw like any other', async () => {
    const [test, other] = [await createTest(), await createTest()];
    const visitor = visitorName();
    await note(other, { unit: visitor, version: 'b' });
    const was = await unitsOf(other);
    expect(await note(test, { ...person(), before: visitor, version: 'a' })).toMatchObject({
      version: 'a',
      added: true,
    });
    await closeIntake(test);
    expect(await note(test, { ...person(), before: visitor })).toBeNull();
    expect(await unitsOf(other)).toEqual(was);
  });

  it('a person who has a row leaves the visitor as it was', async () => {
    const test = await createTest();
    const visitor = visitorName();
    const p = person();
    await note(test, { ...p, version: 'a' });
    await note(test, { unit: visitor, version: 'b' });
    const was = await unitsOf(test);
    expect(await note(test, { ...p, before: visitor, version: 'b' })).toMatchObject({
      version: 'a',
      added: false,
    });
    expect(await unitsOf(test)).toEqual(was);
  });
});

const shape = (r: Record<string, unknown> | null) =>
  r && { version: r.version, stage: r.stage, share: r.share, seen: r.seen_at };

describe('experiment_unit_note, calls at once', () => {
  // The 20 connections are open before the case, and each has called the function already: to start
  // 20 server processes takes longer than the calls, and on a busy machine longer than a case may.
  let conns: SqlRunner[] = [];
  let leave: () => void = () => {};
  let ended: Promise<unknown> = Promise.resolve();
  beforeAll(async () => {
    const left = new Promise<void>((resolve) => {
      leave = resolve;
    });
    const nobody = { unit: visitorName() };
    const open: Promise<SqlRunner>[] = [];
    const runs = Array.from({ length: 20 }, () => {
      let run: Promise<void> = Promise.resolve();
      open.push(
        new Promise((resolve, reject) => {
          run = withConn('client', 'platform', async (c) => {
            await noteOn(c, newId(), nobody);
            resolve(c);
            await left;
          });
          run.catch(reject);
        }),
      );
      return run;
    });
    ended = Promise.allSettled(runs);
    conns = await Promise.all(open);
  }, 60_000);
  afterAll(async () => {
    leave();
    await ended;
  });

  it('20 calls of one unit on 20 connections: one row, one answer, stored once', async () => {
    const test = await createTest();
    const unit = visitorName();
    const answers = await Promise.all(
      conns.map((c, i) => noteOn(c, test, { unit, version: i % 2 ? 'a' : 'b' })),
    );
    expect(answers).toHaveLength(20);
    const rows = await unitsOf(test);
    expect(rows).toHaveLength(1);
    for (const a of answers) expect(shape(a)).toEqual(shape(rows[0] as UnitRow));
    expect(answers.filter((a) => a?.added)).toHaveLength(1);
  });
});

describe('experiment_unit_note, calls at once', () => {
  it('one unit twice: the second waits and answers the first one’s row', async () => {
    const test = await createTest();
    const unit = visitorName();
    const [a, b] = await overlap(test, { unit, version: 'b' }, { unit, version: 'a' });
    expect(a).toMatchObject({ version: 'b', added: true });
    expect(b).toEqual({ ...a, added: false });
    expect(await unitsOf(test)).toHaveLength(1);
  });

  it('two persons with one visitor: one takes over, the other draws', async () => {
    const test = await createTest();
    const visitor = visitorName();
    const [one, two] = [person(), person()];
    await note(test, { unit: visitor, version: 'b' });
    const [a, b] = await overlap(
      test,
      { ...one, before: visitor, version: 'a' },
      { ...two, before: visitor, version: 'a' },
    );
    expect(a).toMatchObject({ version: 'b', added: true });
    expect(b).toMatchObject({ version: 'a', added: true });
    expect(await unitOf(test, visitor)).toMatchObject({ user_id: one.user, counted: false });
    expect(await unitsOf(test)).toHaveLength(3);
  });

  it.each(['before', 'after'])(
    'one person twice with one visitor, %s the last day of intake: one takeover, one answer',
    async (when) => {
      const test = await createTest();
      const visitor = visitorName();
      const p = { ...person(), before: visitor };
      await note(test, { unit: visitor, version: 'b' });
      if (when === 'after') await closeIntake(test);
      const [a, b] = await overlap(test, { ...p, version: 'a' }, { ...p, version: 'a' });
      expect(a).toMatchObject({ version: 'b', counted: true, added: true });
      expect(b).toEqual({ ...a, added: false });
      expect((await unitsOf(test)).filter((r) => r.counted)).toHaveLength(1);
    },
  );

  it.each(['before', 'after'])(
    'one person through two visitors, %s the last day of intake: only one visitor is taken over',
    async (when) => {
      const test = await createTest();
      const [v1, v2] = [visitorName(), visitorName()];
      const p = person();
      await note(test, { unit: v1, version: 'b' });
      await note(test, { unit: v2, version: 'a' });
      if (when === 'after') await closeIntake(test);
      const was = await unitOf(test, v2);
      const [a, b] = await overlap(test, { ...p, before: v1 }, { ...p, before: v2 });
      expect(a).toMatchObject({ version: 'b', added: true });
      expect(b).toEqual({ ...a, added: false });
      expect(await unitOf(test, v1)).toMatchObject({ user_id: p.user, counted: false });
      expect(await unitOf(test, v2)).toEqual(was);
      expect(await unitsOf(test)).toHaveLength(3);
    },
  );

  it.each(['before', 'after'])(
    'a visitor noted with the person’s id, %s the last day of intake: one takeover among calls at once',
    async (when) => {
      const test = await createTest();
      const visitor = visitorName();
      const p = person();
      await note(test, { unit: visitor, version: 'b', user: p.user });
      if (when === 'after') await closeIntake(test);
      const own = { ...p, before: visitor, version: 'a' };
      const second = { ...own, unit: `second:${newId()}` };
      const [a, b] = await overlap(test, own, second);
      expect(a).toMatchObject({ version: 'b', counted: true, added: true });
      // The other unit of the person waited, and finds a visitor that is taken over.
      if (when === 'after') expect(b).toBeNull();
      else expect(b).toMatchObject({ version: 'a', added: true });
      const again = await atOnce(test, [own, own, { ...own, ...person() }, own]);
      for (const i of [0, 1, 3]) expect(again[i]).toEqual({ ...a, added: false });
      expect(await unitOf(test, visitor)).toMatchObject({ user_id: p.user, counted: false });
    },
  );

  // The two calls of one page at the same moment. The person's call sees the visitor's row or does
  // not see it yet; so what stands is what the two leave one after the other, in one order or in the
  // other, and never something between.
  it('a visitor and the person it names, noted at once: as if one of the two came first', async () => {
    for (let round = 0; round < 20; round += 1) {
      const test = await createTest();
      const visitor = visitorName();
      const p = person();
      const [v, u] = await atOnce(test, [
        { unit: visitor, version: 'b', user: p.user },
        { ...p, before: visitor, version: 'a' },
      ]);
      const [ofVisitor, ofPerson] = [await unitOf(test, visitor), await unitOf(test, p.unit)];
      expect([v?.version, v?.added, u?.added]).toEqual(['b', true, true]);
      expect(shape(u ?? null)).toEqual(shape(ofPerson as UnitRow));
      expect(ofPerson).toMatchObject({ counted: true, user_id: p.user });
      // Taken over, or drawn before anybody knew the visitor.
      expect(ofVisitor).toMatchObject({ version: 'b', counted: ofPerson?.version === 'a' });
      expect(await unitsOf(test)).toHaveLength(2);
    }
  });

  it('one person with and without `before`: the first call’s row is the answer of both', async () => {
    for (const takeoverFirst of [true, false]) {
      const test = await createTest();
      const visitor = visitorName();
      const p = person();
      await note(test, { unit: visitor, version: 'b' });
      const [taking, plain] = [{ ...p, before: visitor }, p];
      const [a, b] = takeoverFirst
        ? await overlap(test, taking, plain)
        : await overlap(test, plain, taking);
      expect(a).toMatchObject({ version: takeoverFirst ? 'b' : 'a', added: true });
      expect(b).toEqual({ ...a, added: false });
      expect(await unitOf(test, visitor)).toMatchObject(
        takeoverFirst ? { user_id: p.user, counted: false } : { user_id: null, counted: true },
      );
      expect(await unitsOf(test)).toHaveLength(2);
    }
  });

  it('two units do not wait for each other', async () => {
    const test = await createTest();
    const [a, b] = await overlap(test, person(), person(), { free: true });
    expect([a?.added, b?.added]).toEqual([true, true]);
  });

  it('a test that ends while a takeover waits answers no row', async () => {
    const test = await createTest();
    const visitor = visitorName();
    const p = person();
    await note(test, { unit: visitor });
    let waiting: Promise<unknown> = Promise.resolve();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(
        'select 1 from platform.experiment_units where test_id = $1::uuid and unit = $2 for update',
        [test, visitor],
      );
      const [{ pid } = {}] = await c.query('select pg_backend_pid() as pid');
      waiting = note(test, { ...p, before: visitor });
      waiting.catch(() => {});
      await expect
        .poll(
          async () =>
            (
              await sql(
                `select count(*)::int as n from pg_locks
                  where not granted and $1::int = any(pg_blocking_pids(pid))
                    -- not an index built concurrently by another file: it waits for all
                    and locktype <> 'virtualxid'`,
                [pid],
              )
            )[0]?.n,
          { timeout: 10_000, interval: 20 },
        )
        .toBe(1);
      await c.query(
        `update platform.experiments
            set state = 'ended', ended_at = now(), outcome = 'stopped' where id = $1::uuid`,
        [test],
      );
      await c.query('commit');
    });
    expect(await waiting).toBeNull();
    expect(await unitsOf(test)).toHaveLength(1);
  });

  it('all of these at one moment, again and again: no deadlock, no refusal, no second takeover', async () => {
    for (let round = 0; round < 12; round += 1) {
      const test = await createTest();
      const [v1, v2] = [visitorName(), visitorName()];
      const [one, two] = [person(), person()];
      await note(test, { unit: v1, version: 'b' });
      await note(test, { unit: v2, version: 'a' });
      const late = round % 2 === 1;
      if (late) await closeIntake(test);
      const notes: Note[] = [
        { ...one, before: v1 },
        { ...one, before: v1, version: 'b' },
        { ...one, before: v2 },
        { ...two, before: v1 },
        { ...two, before: v2, version: 'b' },
        { ...two, before: v2 },
        ...(late ? [] : [one, { ...two, version: 'b' }]),
      ];
      const answers = await atOnce(test, notes);
      const rows = await unitsOf(test);
      expect(new Set(rows.map((r) => r.unit)).size).toBe(rows.length);
      notes.forEach((n, i) => {
        // Late, a call may come while its visitor is gone and the person has no row yet: null.
        if (late && !answers[i]) return;
        const row = rows.find((r) => r.unit === n.unit) as UnitRow;
        expect(shape(answers[i] ?? null), `round ${round}, call ${i}`).toEqual(shape(row));
      });
      for (const p of [one, two]) {
        const taken = rows.filter((r) => r.user_id === p.user && r.unit !== p.unit);
        expect(taken.length).toBeLessThanOrEqual(1);
        // Whoever took a visitor over has the visitor's version and counts instead of it.
        for (const v of taken) {
          expect(v).toMatchObject({ counted: false, due_at: null });
          expect(rows.find((r) => r.unit === p.unit)).toMatchObject({
            version: v.version,
            counted: true,
          });
        }
      }
      if (late) {
        // Every row of a person comes from a visitor: nobody was drawn anew.
        const persons = rows.filter((r) => r.unit.startsWith('user:'));
        const taken = rows.filter((r) => r.unit.startsWith('visitor:') && r.user_id);
        expect(persons.length).toBe(taken.length);
        expect(persons.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('experiment_index_put', () => {
  const put = (
    tenant: string,
    test: string,
    rev: number,
    over: { state?: string; outcome?: string } = {},
  ) =>
    pa.experiment_index_put(
      tenant,
      test,
      'test.kind',
      over.state ?? 'running',
      over.outcome ?? null,
      rev,
    );
  const rowsOf = (tenant: string) =>
    sql('select * from platform.experiment_index where tenant_id = $1::uuid order by test_id', [
      tenant,
    ]);

  it('inserts, updates only from a lower rev, and leaves a same or higher one alone', async () => {
    const { tenantId } = await createTestTenant();
    const test = newId();
    expect(await put(tenantId, test, 3)).toBe(true);
    const [first] = await rowsOf(tenantId);
    expect(first).toMatchObject({
      tenant_id: tenantId,
      test_id: test,
      kind: 'test.kind',
      state: 'running',
      outcome: null,
      rev: 3,
    });
    for (const rev of [3, 2, -1]) {
      expect(await put(tenantId, test, rev, { state: 'ended', outcome: 'stopped' })).toBe(false);
    }
    expect(await rowsOf(tenantId)).toEqual([first]);
    // No limit on how far the rev jumps.
    expect(await put(tenantId, test, 2_000_000_000, { state: 'ended', outcome: 'stopped' })).toBe(
      true,
    );
    const [last] = await rowsOf(tenantId);
    expect(last).toMatchObject({ state: 'ended', outcome: 'stopped', rev: 2_000_000_000 });
    expect(time(last?.updated_at)).toBeGreaterThan(time(first?.updated_at));
  });

  it('TENANT_NOT_FOUND for an unknown tenant; a closed one is known', async () => {
    const [unknown, test] = [newTenantId(), newId()];
    expect(await failure(put(unknown, test, 1))).toBe('TENANT_NOT_FOUND');
    expect(await rowsOf(unknown)).toEqual([]);
    const closed = await createTestTenant({ status: 'closed' });
    expect(await put(closed.tenantId, test, 1)).toBe(true);
  });

  it('TEST_TAKEN when the test is another tenant’s, whatever the rev: nothing of anybody changes', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [mine, theirs] = [newId(), newId()];
    await put(a.tenantId, mine, 5);
    await put(b.tenantId, theirs, 5);
    const was = [await rowsOf(a.tenantId), await rowsOf(b.tenantId)];
    for (const rev of [1, 5, 1_000_000]) {
      expect(await failure(put(b.tenantId, mine, rev))).toBe('TEST_TAKEN');
      expect(await failure(put(a.tenantId, theirs, rev))).toBe('TEST_TAKEN');
    }
    expect([await rowsOf(a.tenantId), await rowsOf(b.tenantId)]).toEqual(was);
  });

  it('first writes of one test at once: no unique violation, the highest rev stays', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    for (let round = 0; round < 10; round += 1) {
      const test = newId();
      const revs = [4, 2, 5, 1, 3, 5];
      const own = await Promise.all(revs.map((rev) => failure(put(a.tenantId, test, rev))));
      expect(own).toEqual(revs.map(() => 'resolved'));
      const [row] = await sql(
        'select tenant_id, rev from platform.experiment_index where test_id = $1::uuid',
        [test],
      );
      expect(row).toEqual({ tenant_id: a.tenantId, rev: 5 });

      const contested = newId();
      const both = await Promise.all([a, b].map((t) => failure(put(t.tenantId, contested, 1))));
      expect(both.sort()).toEqual(['TEST_TAKEN', 'resolved']);
    }
  });

  it('the table refuses a value it does not know', async () => {
    const { tenantId } = await createTestTenant();
    const bad: [string, string, string | null][] = [
      ['Test Kind', 'running', null],
      ['test.kind', 'paused', null],
      ['test.kind', 'ended', 'won'],
    ];
    for (const [kind, state, outcome] of bad) {
      expect(
        await failure(pa.experiment_index_put(tenantId, newId(), kind, state, outcome, 1)),
        `${kind} ${state} ${outcome}`,
      ).toBe(CHECK);
    }
    expect(await rowsOf(tenantId)).toEqual([]);
  });
});

describe('experiment_off', () => {
  const run = newId().replaceAll('-', '');
  const kind = `off.k${run}`;
  const set = `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
    values ($1, $2::uuid, $3::boolean, 'a reason nobody hears', $4::uuid)
    on conflict (scope) do update set off = excluded.off`;

  it('each switch alone, all of them off, and on again', async () => {
    // In one transaction that is rolled back: `all` would switch testing off for the files that
    // run beside this one.
    await withConn('migrator', 'platform', async (c) => {
      const [t, other] = [newTenantId(), newTenantId()];
      const turn = (scope: string, off: boolean) =>
        c.query(set, [scope, scope.startsWith('tenant:') ? scope.slice(7) : null, off, newId()]);
      const asked: [string | null, string | null][] = [
        [kind, t],
        [kind, null],
        [`${kind}x`, t],
        [`${kind}x`, other],
        [`${kind}x`, null],
        [null, null],
      ];
      const answers = async (): Promise<unknown[]> => {
        const out: unknown[] = [];
        for (const args of asked) {
          const rows = await c.query(
            'select * from platform_api.experiment_off($1::text, $2::uuid)',
            args,
          );
          expect(rows).toHaveLength(1);
          expect(Object.keys(rows[0] ?? {})).toEqual(['experiment_off']);
          out.push(rows[0]?.experiment_off);
        }
        return out;
      };
      const none = asked.map(() => false);
      await c.query('begin');
      try {
        await turn('all', false);
        expect(await answers()).toEqual(none);
        await turn(`kind:${kind}`, true);
        expect(await answers()).toEqual([true, true, false, false, false, false]);
        await turn(`kind:${kind}`, false);
        await turn(`tenant:${t}`, true);
        expect(await answers()).toEqual([true, false, true, false, false, false]);
        await turn(`tenant:${t}`, false);
        expect(await answers()).toEqual(none);
        await turn('all', true);
        expect(await answers()).toEqual(asked.map(() => true));
        await turn(`kind:${kind}`, true);
        await turn(`tenant:${t}`, true);
        expect(await answers()).toEqual(asked.map(() => true));
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('the client role hears yes for a kind and for a tenant', async () => {
    const { tenantId } = await createTestTenant();
    const scopes = [`kind:${kind}`, `tenant:${tenantId}`];
    try {
      await sql(set, [scopes[0], null, true, newId()]);
      expect(await pa.experiment_off(kind, null)).toBe(true);
      await sql(set, [scopes[1], tenantId, true, newId()]);
      expect(await pa.experiment_off(`${kind}x`, tenantId)).toBe(true);
    } finally {
      await sql('delete from platform.experiment_switches where scope = any($1::text[])', [scopes]);
    }
  });
});

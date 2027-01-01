// The tables of tests with real visitors, companies or cases (TAB1S03, docs/design/part-43.md):
// the same three tables in schema `platform` (4300, 4304) and in schema `tenant` (4301, 4305), and the two
// platform tables of the switches and the staff index. Each check refuses a value that breaks
// only it; one open test per subject; what is tested stays as it was once a test has started;
// no program deletes a test; events are only added; the tables of the two homes do not drift apart.
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import * as drizzlePlatform from '../src/schema/platform.ts';
import {
  newTenantId,
  purgeTenant,
  tenantDatabases,
  unsafeDbEnv,
  withConn,
} from '../src/testing.ts';
import { DENIED, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
/** `restrict_violation`, the code of the two guards. */
const GUARD = '23001';

const SHARED = ['experiments', 'experiment_units', 'experiment_events'] as const;
const PLATFORM_ONLY = ['experiment_switches', 'experiment_index'] as const;
type Shared = (typeof SHARED)[number];
type Table = Shared | (typeof PLATFORM_ONLY)[number];
const OPEN = ['running', 'waits', 'watching'] as const;

interface Home {
  name: string;
  schema: 'platform' | 'tenant';
  target: DbTarget;
  /** The roles a program of the app signs in as. */
  apps: DbRole[];
  tables: readonly Table[];
}
const homes: Home[] = [
  {
    name: 'platform',
    schema: 'platform',
    target: 'platform',
    apps: ['admin'],
    tables: [...SHARED, ...PLATFORM_ONLY],
  },
  ...tenantDatabases().map(
    ({ id, target }): Home => ({
      name: `tenant database ${id}`,
      schema: 'tenant',
      target,
      apps: ['client', 'admin'],
      tables: SHARED,
    }),
  ),
];
const tenantHomes = homes.filter((h) => h.schema === 'tenant');

/** A valid row of `table` in `home`, with `over` set on it. */
function rowOf(home: Home, table: Table, tenant: string, over: JsonObject = {}): JsonObject {
  if (table === 'experiment_switches') {
    return { scope: 'all', off: true, reason: 'why', set_by: newId(), ...over };
  }
  if (table === 'experiment_index') {
    const row = { tenant_id: tenant, test_id: newId(), kind: 'test.kind', state: 'draft', rev: 1 };
    return { ...row, ...over };
  }
  const { tenant_id, ...row } = tenantRows[table]?.(tenant).row ?? {};
  return home.schema === 'tenant' ? { tenant_id, ...row, ...over } : { ...row, ...over };
}

const NOW = '2026-01-02T10:00:00Z';
/** What makes the factory's running test one in `state`. */
function inState(state: string): JsonObject {
  if (state === 'draft') return { state, started_at: null, intake_until: null };
  if (state === 'ended') return { state, ended_at: NOW, outcome: 'stopped' };
  return { state };
}

/** Runs one statement in a savepoint: the rows it reached, or `<SQLSTATE> <constraint>`. */
async function attempt(
  c: SqlRunner,
  text: string,
  params: readonly unknown[],
): Promise<number | string> {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(`with x as (${text} returning 1) select count(*)::int as n from x`, [
      ...params,
    ]);
    await c.query('release savepoint attempt');
    return Number(rows[0]?.n);
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name } = e as { code?: string; constraint_name?: string };
    return `${code ?? String(e)} ${constraint_name ?? ''}`.trim();
  }
}
// `::text::jsonb`: the parameter is the JSON text, whatever a client does with a jsonb parameter.
const columnsOf = (row: JsonObject) => Object.keys(row).map((k) => `"${k}"`);
const insert = (c: SqlRunner, home: Home, table: Table, row: JsonObject) => {
  const cols = columnsOf(row).join(', ');
  return attempt(
    c,
    `insert into ${home.schema}.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
};
/** Sets `change` on the row with this id. */
const update = (c: SqlRunner, home: Home, table: Shared, id: unknown, change: JsonObject) =>
  attempt(
    c,
    `update ${home.schema}.${table} t
        set ${columnsOf(change)
          .map((k) => `${k} = r.${k}`)
          .join(', ')}
       from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb) r where t.id = $2::uuid`,
    [JSON.stringify(change), id],
  );
const remove = (c: SqlRunner, home: Home, id: unknown, table: Shared = 'experiment_events') =>
  attempt(c, `delete from ${home.schema}.${table} where id = $1::uuid`, [id]);

/** One transaction as `role` with the tenant set (platform tables do not look at it), rolled back. */
const inHome = <T>(home: Home, role: DbRole, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant(role, home.target, tenant, fn);
const appOf = (home: Home): DbRole => home.apps[0] ?? 'client';

const version = (key: string, over: JsonObject = {}): JsonObject => ({
  key,
  ref: `ref-${key}`,
  content: { text: key },
  droppedAt: null,
  dropCode: null,
  ...over,
});
const times = <T>(n: number, one: T): T[] => Array.from({ length: n }, () => one);
const tenantScope = newTenantId();

/** Per check, the values that break it and no other check of the table. */
const BAD: Record<Table, Record<string, [string, JsonObject][]>> = {
  experiments: {
    experiments_key_len: [['a key of 121 characters', { key: 'k'.repeat(121) }]],
    experiments_kind_check: [
      ['a kind with a capital', { kind: 'Kind' }],
      ['a kind that starts with a digit', { kind: '1kind' }],
      ['a kind with a hyphen', { kind: 'my-kind' }],
      ['a kind that ends in a newline', { kind: 'kind\n' }],
      ['an empty kind', { kind: '' }],
    ],
    experiments_kind_len: [['a kind of 81 characters', { kind: 'k'.repeat(81) }]],
    experiments_subject_len: [
      ['an empty subject', { subject: '' }],
      ['a subject of 201 characters', { subject: 's'.repeat(201) }],
    ],
    experiments_name_len: [
      ['an empty name', { name: '' }],
      ['a name of 201 characters', { name: 'n'.repeat(201) }],
    ],
    experiments_delivery_check: [['an unknown delivery', { delivery: 'inside' }]],
    experiments_watched_by_check: [['an unknown watcher', { watched_by: 'staff' }]],
    experiments_state_check: [['an unknown state', { state: 'paused' }]],
    experiments_versions_check: [
      ['versions that are no list', { versions: { a: 1, b: 2 } }],
      ['one version', { versions: [version('a')] }],
      ['five versions', { versions: times(5, version('a')) }],
      ['a version that is a text', { versions: [version('a'), 'b'] }],
      ['a version that is a list', { versions: [version('a'), []] }],
    ],
    experiments_stages_check: [
      ['stages that are no list', { stages: { no: 1 } }],
      ['no stage', { stages: [] }],
      ['a stage that is a number', { stages: [1] }],
    ],
    experiments_goals_check: [
      ['goals that are no list', { goals: 'booked' }],
      ['no goal', { goals: [] }],
      ['five goals', { goals: times(5, { key: 'g' }) }],
      ['a goal that is null', { goals: [null] }],
    ],
    experiments_days_check: [
      ['no day at all', { min_days: 0 }],
      ['fewer days at most than at least', { min_days: 15, max_days: 14 }],
    ],
    experiments_waived_len: [['4,097 bytes of waived codes', { waived: ['w'.repeat(4095)] }]],
    experiments_winner_check: [['a winner "e"', { winner: 'e' }]],
    experiments_outcome_check: [
      ['an unknown outcome', { ...inState('ended'), outcome: 'cancelled' }],
    ],
    experiments_outcome_code_len: [
      ['an outcome code of 81 characters', { outcome_code: 'c'.repeat(81) }],
    ],
    experiments_origin_check: [['an origin only events have', { origin: 'watch' }]],
    experiments_draft_check: [
      ['a draft that has started', { state: 'draft' }],
      ['a running test that has not started', { started_at: null, intake_until: null }],
    ],
    experiments_intake_check: [
      ['a started test without a last day of intake', { intake_until: null }],
      ['a draft with a last day of intake', { ...inState('draft'), intake_until: NOW }],
    ],
    experiments_ended_at_check: [
      ['an ended test without its end', { ...inState('ended'), ended_at: null }],
      ['a running test with an end', { ended_at: NOW }],
    ],
    experiments_ended_outcome_check: [
      ['an ended test without an outcome', { ...inState('ended'), outcome: null }],
      ['a watched test with an outcome', { state: 'watching', outcome: 'applied' }],
    ],
    experiments_return_wanted_len: [
      ['an empty code of a return', { return_wanted: '' }],
      ['a code of a return of 81 characters', { return_wanted: 'c'.repeat(81) }],
    ],
  },
  experiment_units: {
    experiment_units_unit_len: [
      ['an empty unit', { unit: '' }],
      ['a unit of 121 characters', { unit: 'u'.repeat(121) }],
    ],
    experiment_units_version_check: [['a version "e"', { version: 'e' }]],
    experiment_units_stage_check: [['stage 0', { stage: 0 }]],
    experiment_units_share_check: [
      ['a share of -1', { share: -1 }],
      ['a share of 10,001', { share: 10001 }],
    ],
    experiment_units_goals_done_check: [['-1 goals read', { goals_done: -1 }]],
  },
  experiment_events: {
    experiment_events_event_check: [
      ['an event with a capital', { event: 'Started' }],
      ['an event with a digit', { event: 'stage2' }],
      ['an empty event', { event: '' }],
    ],
    experiment_events_event_len: [['an event of 41 characters', { event: 'e'.repeat(41) }]],
    experiment_events_detail_check: [['a detail that is a list', { detail: [] }]],
    experiment_events_detail_len: [['a detail of 4,097 bytes', { detail: detailOf(4097) }]],
    experiment_events_origin_check: [['an unknown origin', { origin: 'system' }]],
  },
  experiment_switches: {
    experiment_switches_scope_check: [
      ['an unknown scope', { scope: 'everything' }],
      ['a kind that is no kind', { scope: 'kind:My-Kind' }],
      ['a kind of 81 characters', { scope: `kind:${'k'.repeat(81)}` }],
    ],
    experiment_switches_tenant_check: [
      ['the scope of a tenant without its id', { scope: `tenant:${tenantScope}` }],
      ['the scope of another tenant', { scope: `tenant:${tenantScope}`, tenant_id: newTenantId() }],
      ['all, with a tenant', { tenant_id: tenantScope }],
      ['a kind, with a tenant', { scope: 'kind:k', tenant_id: tenantScope }],
    ],
    experiment_switches_reason_len: [
      ['a reason of 2 characters', { reason: 'no' }],
      ['a reason of 501 characters', { reason: 'r'.repeat(501) }],
    ],
  },
  experiment_index: {
    experiment_index_kind_check: [['a kind with a capital', { kind: 'Kind' }]],
    experiment_index_kind_len: [['a kind of 81 characters', { kind: 'k'.repeat(81) }]],
    experiment_index_state_check: [['an unknown state', { state: 'open' }]],
    experiment_index_outcome_check: [['an unknown outcome', { outcome: 'won' }]],
  },
};
/** `{"t": "..."}` of so many bytes as PostgreSQL writes it. */
function detailOf(bytes: number): JsonObject {
  return { t: 'x'.repeat(bytes - 9) };
}

/** Per table, the values at the limits of its checks. */
const GOOD: Record<Table, JsonObject[]> = {
  experiments: [
    { key: 'k'.repeat(120), kind: 'k'.repeat(80), subject: 's'.repeat(200), name: 'n'.repeat(200) },
    // A character is a character, whatever its bytes.
    { key: '\u{1f600}'.repeat(120), kind: 'a1_.:', subject: '\u{1f600}'.repeat(200), name: 'n' },
    { delivery: 'outside', watched_by: 'kind', origin: 'ai', min_days: 1, max_days: 1 },
    { origin: 'kind', versions: ['a', 'b', 'c', 'd'].map((k) => version(k)) },
    { goals: times(4, { key: 'g' }), stages: times(40, { no: 1 }), forecast: { days: 30 } },
    { waived: ['w'.repeat(4094)], waived_by: newId(), waived_rev: 3, limits_rev: 3 },
    ...['a', 'b', 'c', 'd'].map((winner) => ({ winner, state: 'waits' })),
    { state: 'watching', return_wanted: 'c' },
    { state: 'watching', return_wanted: '\u{1f600}'.repeat(80) },
    ...[
      'applied',
      'returned',
      'no_better',
      'no_difference',
      'undecided',
      'broken',
      'declined',
      'stopped',
    ].map((outcome) => ({ ...inState('ended'), outcome, outcome_code: 'c'.repeat(80) })),
    ...['draft', ...OPEN].map(inState),
  ],
  experiment_units: [
    { unit: 'u', version: 'b', stage: 1, share: 0 },
    { unit: 'u'.repeat(120), version: 'c', share: 10000, goals_done: 4, due_at: NOW },
    { version: 'd', counted: false },
  ],
  experiment_events: [
    { event: 'e'.repeat(40), detail: detailOf(4096), origin: 'ai' },
    { event: '_', origin: 'kind', staff_id: newId() },
    { origin: 'watch' },
  ],
  experiment_switches: [
    { scope: `kind:${'k'.repeat(80)}`, reason: 'r'.repeat(500) },
    { scope: `tenant:${tenantScope}`, tenant_id: tenantScope, off: false },
  ],
  experiment_index: [
    { kind: 'k'.repeat(80), state: 'ended', outcome: 'returned' },
    ...['draft', ...OPEN].map((state) => ({ state })),
  ],
};

/** The checks of a table with their conditions, from the catalog. */
const checksOf = (c: SqlRunner, home: Home, table: string) =>
  c.query<{ name: string; expr: string }>(
    `select o.conname::text as name, pg_get_expr(o.conbin, o.conrelid) as expr
       from pg_constraint o
      where o.conrelid = $1::regclass and o.contype = 'c' order by 1`,
    [`${home.schema}.${table}`],
  );

describe.each(homes)('the checks of the test tables in $name', (home) => {
  it.each(home.tables)('%s: each refuses the values that break only it', async (table) => {
    const tenant = newTenantId();
    const cases = Object.entries(BAD[table]).flatMap(([name, bad]) =>
      bad.map(([what, over]) => ({ name, what, over })),
    );
    await inHome(home, appOf(home), tenant, async (c) => {
      const checks = await checksOf(c, home, table);
      expect(Object.keys(BAD[table]).sort(), 'every check has a case').toEqual(
        checks.map((x) => x.name).sort(),
      );
      const broken = checks.map((x) => `case when (${x.expr}) is false then '${x.name}' end`);
      for (const { name, what, over } of cases) {
        const row = rowOf(home, table, tenant, over);
        const [found] = await c.query<{ broken: string }>(
          `select array_to_string(array[${broken.join(', ')}], ',') as broken
             from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb)`,
          [JSON.stringify(row)],
        );
        expect(found?.broken, what).toBe(name);
        expect(await insert(c, home, table, row), what).toBe(`${CHECK} ${name}`);
      }
    });
  });

  it.each(home.tables)('%s: they accept the values at their limits', async (table) => {
    const tenant = newTenantId();
    for (const role of home.apps) {
      await inHome(home, role, tenant, async (c) => {
        for (const over of GOOD[table]) {
          const got = await insert(c, home, table, rowOf(home, table, tenant, over));
          expect(got, `${role}: ${JSON.stringify(over).slice(0, 80)}`).toBe(1);
        }
      });
    }
  });

  it('a row gets the defaults of the design', async () => {
    const tenant = newTenantId();
    await inHome(home, appOf(home), tenant, async (c) => {
      const got: Record<string, JsonObject | undefined> = {};
      for (const table of SHARED) {
        const given = rowOf(home, table, tenant);
        const cols = columnsOf(given).join(', ');
        const [row] = await c.query<{ r: JsonObject }>(
          `insert into ${home.schema}.${table} as t (${cols})
           select ${cols} from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb)
           returning to_jsonb(t) as r`,
          [JSON.stringify(given)],
        );
        got[table] = row?.r;
      }
      expect(got.experiments).toMatchObject({ key: null, waived: [], rev: 1, winner: null });
      expect(got.experiments?.created_at).toEqual(got.experiments?.updated_at);
      expect(got.experiments?.created_at).toEqual(expect.any(String));
      expect(got.experiment_units).toMatchObject({ counted: true, goals_done: 0, due_at: null });
      expect(got.experiment_events).toMatchObject({ detail: {}, staff_id: null });
      expect(got.experiment_events?.at).toEqual(expect.any(String));
    });
  });
});

describe.each(homes)('one open test per subject in $name', (home) => {
  const pairs = OPEN.flatMap((first) => OPEN.map((second) => [first, second] as const));
  it.each(pairs)('a %s test refuses a second one that is %s', async (first, second) => {
    const tenant = newTenantId();
    const same = { kind: 'test.kind', subject: newId() };
    const add = (c: SqlRunner, over: JsonObject) =>
      insert(c, home, 'experiments', rowOf(home, 'experiments', tenant, over));
    await inHome(home, appOf(home), tenant, async (c) => {
      expect(await add(c, { ...same, ...inState(first) })).toBe(1);
      const busy = `${UNIQUE} experiments_open_idx`;
      expect(await add(c, { ...same, ...inState(second) })).toBe(busy);
      // Another kind or another subject is another thing to test.
      expect(await add(c, { ...same, kind: 'test.other', ...inState(second) })).toBe(1);
      expect(await add(c, { ...same, subject: newId(), ...inState(second) })).toBe(1);
      // Drafts and ended tests of the subject may be as many as you like.
      for (const state of ['draft', 'draft', 'ended', 'ended']) {
        expect(await add(c, { ...same, ...inState(state) }), state).toBe(1);
      }
      // A draft cannot become the second open one either.
      const draft = rowOf(home, 'experiments', tenant, { ...same, ...inState('draft') });
      expect(await insert(c, home, 'experiments', draft)).toBe(1);
      const start = { state: second, started_at: NOW, intake_until: NOW };
      expect(await update(c, home, 'experiments', draft.id, start)).toBe(busy);
    });
  });

  it('one key belongs to one test; tests without a key are as many as you like', async () => {
    const tenant = newTenantId();
    const add = (c: SqlRunner, key: string | null) =>
      insert(c, home, 'experiments', rowOf(home, 'experiments', tenant, { key }));
    const key = newId();
    await inHome(home, appOf(home), tenant, async (c) => {
      expect([
        await add(c, key),
        await add(c, key),
        await add(c, null),
        await add(c, null),
      ]).toEqual([1, `${UNIQUE} experiments_key_key`, 1, 1]);
    });
  });
});

it.each(tenantHomes)('another tenant has its own subjects and keys in $name', async (home) => {
  const same = { kind: 'test.kind', subject: newId(), key: newId() };
  const [a, b] = [newTenantId(), newTenantId()];
  // The migrator may name another tenant in the same transaction once the setting says so.
  await inHome(home, 'migrator', a, async (c) => {
    const row = (t: string) => rowOf(home, 'experiments', t, same);
    expect(await insert(c, home, 'experiments', row(a))).toBe(1);
    await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
    expect(await insert(c, home, 'experiments', row(b))).toBe(1);
  });
});

it('a test id stands in the staff index under one tenant only', async () => {
  const [home] = homes;
  if (!home) throw new Error('no platform home');
  await inHome(home, 'admin', newTenantId(), async (c) => {
    const row = rowOf(home, 'experiment_index', newTenantId());
    expect(await insert(c, home, 'experiment_index', row)).toBe(1);
    expect(await insert(c, home, 'experiment_index', { ...row, tenant_id: newTenantId() })).toBe(
      `${UNIQUE} experiment_index_test_key`,
    );
  });
});

const A = version('a');
const B = version('b');
/** Every change of what is tested, by what it does. */
const CHANGES: [string, JsonObject][] = [
  ['kind', { kind: 'test.other' }],
  ['subject', { subject: 'another' }],
  ['a goal', { goals: [{ key: 'g', afterHours: 25 }] }],
  ['one goal more', { goals: [{ key: 'g', afterHours: 24 }, { key: 'h' }] }],
  ['key', { key: 'another' }],
  ['no key', { key: null }],
  ['one version more', { versions: [A, B, version('c')] }],
  ['the order of the versions', { versions: [B, A] }],
  ['the key of a version', { versions: [A, { ...B, key: 'c' }] }],
  ['the ref of version a', { versions: [{ ...A, ref: 'x' }, B] }],
  ['the ref of version b', { versions: [A, { ...B, ref: 'x' }] }],
  ['the content of version a', { versions: [{ ...A, content: { text: 'x' } }, B] }],
  ['the content of version b', { versions: [A, { ...B, content: null }] }],
  ['the content beside a drop', { versions: [A, { ...B, content: {}, droppedAt: NOW }] }],
  ['a field that no version has', { versions: [A, { ...B, more: 1 }] }],
];
/** Changes a check refuses as well: after the start the guard comes first. */
const WORSE: [string, JsonObject][] = [
  ['one version less', { versions: [A] }],
  ['no version', { versions: [] }],
  ['versions that are no list', { versions: { a: A } }],
  ['a version that is no object', { versions: [A, 'b'] }],
  ['no start', { started_at: null }],
  ['back to a draft', inState('draft')],
];
const TESTED: JsonObject = {
  key: 'first',
  versions: [A, B],
  goals: [{ key: 'g', afterHours: 24 }],
};

describe.each(homes)('what is tested, in $name', (home) => {
  /** A fresh test in `state`; its id. */
  const testIn = async (c: SqlRunner, tenant: string, state: string): Promise<unknown> => {
    const over = { ...TESTED, key: newId(), subject: newId(), ...inState(state) };
    const row = rowOf(home, 'experiments', tenant, over);
    expect(await insert(c, home, 'experiments', row)).toBe(1);
    return row.id;
  };
  for (const role of [...home.apps, 'migrator'] as DbRole[]) {
    it.each([...OPEN, 'ended'])(
      `is refused a change as ${role} once the test is %s`,
      async (state) => {
        const tenant = newTenantId();
        await inHome(home, role, tenant, async (c) => {
          const id = await testIn(c, tenant, state);
          const more: [string, JsonObject][] = [
            ['the start', { started_at: NOW }],
            ['the id', { id: newId() }],
          ];
          for (const [what, change] of [...CHANGES, ...WORSE, ...more]) {
            expect(await update(c, home, 'experiments', id, change), what).toBe(GUARD);
          }
        });
      },
    );

    it(`may be changed as ${role} while the test is a draft, and the start sets the times`, async () => {
      const tenant = newTenantId();
      await inHome(home, role, tenant, async (c) => {
        const id = await testIn(c, tenant, 'draft');
        for (const [what, change] of CHANGES) {
          expect(await update(c, home, 'experiments', id, change), what).toBe(1);
        }
        const other = newId();
        expect(await update(c, home, 'experiments', id, { id: other })).toBe(1);
        const start = { state: 'running', started_at: NOW, intake_until: NOW };
        expect(await update(c, home, 'experiments', other, start)).toBe(1);
        expect(await update(c, home, 'experiments', other, { kind: 'test.third' })).toBe(GUARD);
        expect(await update(c, home, 'experiments', other, { id })).toBe(GUARD);
      });
    });

    it(`does not begin again as ${role} once the test has ended`, async () => {
      const tenant = newTenantId();
      await inHome(home, role, tenant, async (c) => {
        const id = await testIn(c, tenant, 'ended');
        for (const state of OPEN) {
          const open = { state, ended_at: null, outcome: null };
          expect(await update(c, home, 'experiments', id, open), state).toBe(GUARD);
          expect(await update(c, home, 'experiments', id, { state }), state).toBe(GUARD);
        }
        expect(await update(c, home, 'experiments', id, { state: 'ended', rev: 9 })).toBe(1);
      });
    });

    it(`leaves the life of a started test free as ${role}`, async () => {
      const tenant = newTenantId();
      await inHome(home, role, tenant, async (c) => {
        const id = await testIn(c, tenant, 'running');
        const dropped = { ...B, droppedAt: NOW, dropCode: 'no_share' };
        for (const [what, change] of [
          ['a version is dropped', { versions: [A, dropped], rev: 2 }],
          ['a dropped version comes back', { versions: [A, B] }],
          ['a new stage', { stages: [{ no: 1 }, { no: 2 }] }],
          ['the same values again', { goals: TESTED.goals ?? null, versions: [A, B] }],
          ['name and forecast', { name: 'Other', forecast: { days: 3 } }],
          ['the winner', { state: 'waits', winner: 'b', intake_until: '2026-01-05T10:00:00Z' }],
          ['the watch', { state: 'watching', watch_from: NOW, watched_until: NOW }],
          ['the end', { state: 'ended', ended_at: NOW, outcome: 'applied', outcome_code: 'x' }],
        ] as [string, JsonObject][]) {
          expect(await update(c, home, 'experiments', id, change), what).toBe(1);
        }
      });
    });
  }
});

describe.each(homes)('the deletion of a test in $name', (home) => {
  it.each(home.apps)('is refused to erp_%s, so nothing else takes its id', async (role) => {
    const tenant = newTenantId();
    await inHome(home, role, tenant, async (c) => {
      for (const state of ['draft', ...OPEN, 'ended']) {
        const row = rowOf(home, 'experiments', tenant, { subject: newId(), ...inState(state) });
        expect(await insert(c, home, 'experiments', row)).toBe(1);
        expect(await remove(c, home, row.id, 'experiments'), state).toBe(DENIED);
        const other = { ...row, subject: newId(), versions: [A, { ...B, content: { text: 'x' } }] };
        expect(await insert(c, home, 'experiments', other), state).toBe(
          `${UNIQUE} experiments_pkey`,
        );
      }
    });
  });

  it('is left to the owner of the table', async () => {
    const tenant = newTenantId();
    await inHome(home, 'migrator', tenant, async (c) => {
      const row = rowOf(home, 'experiments', tenant);
      expect(await insert(c, home, 'experiments', row)).toBe(1);
      expect(await remove(c, home, row.id, 'experiments')).toBe(1);
    });
  });
});

describe.each(homes)('an event in $name', (home) => {
  const eventIn = async (c: SqlRunner, tenant: string): Promise<unknown> => {
    const row = rowOf(home, 'experiment_events', tenant);
    expect(await insert(c, home, 'experiment_events', row)).toBe(1);
    return row.id;
  };

  it.each(home.apps)('is added by erp_%s and then neither changed nor deleted', async (role) => {
    const tenant = newTenantId();
    await inHome(home, role, tenant, async (c) => {
      const id = await eventIn(c, tenant);
      expect(await update(c, home, 'experiment_events', id, { event: 'other' })).toBe(DENIED);
      expect(await remove(c, home, id)).toBe(DENIED);
    });
  });

  it('is not changed by the owner of the table, who may delete it', async () => {
    const tenant = newTenantId();
    await inHome(home, 'migrator', tenant, async (c) => {
      const id = await eventIn(c, tenant);
      for (const change of [{ event: 'other' }, { detail: { n: 1 } }, { at: NOW }]) {
        expect(await update(c, home, 'experiment_events', id, change)).toBe(GUARD);
      }
      if (home.schema === 'tenant') {
        // The code of docs/contracts/tenancy.md 2.4, with or without another change beside it.
        const move = { tenant_id: newTenantId() };
        expect(await update(c, home, 'experiment_events', id, move)).toBe(DENIED);
        const both = { ...move, event: 'other' };
        expect(await update(c, home, 'experiment_events', id, both)).toBe(DENIED);
      }
      expect(await remove(c, home, id)).toBe(1);
    });
  });

  // The guard behind the rights: a superuser holds every right and does not own the table.
  it('is not changed or deleted by a role that has every right but does not own the table', async () => {
    const tenant = newTenantId();
    const env = unsafeDbEnv('superuser');
    const suffix = home.target.startsWith('tenant:')
      ? `_${home.target.slice(7).toUpperCase()}`
      : '';
    const url =
      home.schema === 'platform'
        ? env.ADMIN_PLATFORM_DATABASE_URL
        : env[`ADMIN_TENANT_DATABASE_URL${suffix}`];
    const sql = postgres(url ?? '', { max: 1, onnotice: () => {} });
    const c: SqlRunner = {
      query: async (text: string, params: readonly unknown[] = []) =>
        (await sql.unsafe(text, params as never[])) as never,
    };
    try {
      await c.query('begin');
      const id = await eventIn(c, tenant);
      expect(await update(c, home, 'experiment_events', id, { event: 'other' })).toBe(GUARD);
      expect(await remove(c, home, id)).toBe(GUARD);
      await c.query('rollback');
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
});

describe('the rights on the test tables', () => {
  const VERBS = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'];
  it.each(homes)('are the ones of the design in $name', async (home) => {
    const rows = await withConn('migrator', home.target, (c) =>
      c.query<{ t: string; role: string; verbs: string }>(
        `select t, r as role,
                coalesce((select string_agg(v, ',' order by array_position($4::text[], v))
                   from unnest($4::text[]) v
                  where has_table_privilege(r, format('%I.%I', $1::text, t), v)), '') as verbs
           from unnest($2::text[]) t, unnest($3::text[]) r`,
        [home.schema, [...home.tables], ['erp_client', 'erp_admin'], VERBS],
      ),
    );
    const all = 'select,insert,update,delete';
    const held = (t: string, role: string) => {
      if (home.schema === 'platform' && role === 'erp_client') return '';
      // A test is not deleted (4304, 4305), an event neither changed nor deleted.
      if (t === 'experiments') return 'select,insert,update';
      return t === 'experiment_events' ? 'select,insert' : all;
    };
    expect(rows).toHaveLength(home.tables.length * 2);
    for (const { t, role, verbs } of rows) expect(verbs, `${role} on ${t}`).toBe(held(t, role));
  });
});

describe('the shape of the test tables', () => {
  const shapeOf = (home: Home) =>
    withConn('migrator', home.target, async (c) => {
      const like = [home.schema, [...home.tables]];
      const columns = await c.query<{ t: string; name: string; def: string; opt: boolean }>(
        `select c.relname::text as t, a.attname::text as name, not a.attnotnull as opt,
                concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                          case when a.attnotnull then 'not null' end,
                          pg_get_expr(d.adbin, d.adrelid)) as def
           from pg_attribute a
           join pg_class c on c.oid = a.attrelid
           join pg_namespace n on n.oid = c.relnamespace
           left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
          where n.nspname = $1 and c.relname = any($2::text[]) and a.attnum > 0
          order by c.relname, a.attnum`,
        like,
      );
      const constraints = await c.query<{ t: string; kind: string; name: string; def: string }>(
        `select c.relname::text as t, o.contype::text as kind, o.conname::text as name,
                pg_get_constraintdef(o.oid) as def
           from pg_constraint o
           join pg_class c on c.oid = o.conrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = $1 and c.relname = any($2::text[]) order by 1, 3`,
        like,
      );
      const indexes = await c.query<{ name: string; def: string }>(
        `select indexname::text as name, indexdef::text as def from pg_indexes
          where schemaname = $1 and tablename = any($2::text[]) order by 1`,
        like,
      );
      const guards = await c.query<{ t: string; name: string; src: string; def: string }>(
        `select c.relname::text as t, g.tgname::text as name, p.prosrc as src,
                pg_get_triggerdef(g.oid) as def
           from pg_trigger g
           join pg_class c on c.oid = g.tgrelid
           join pg_namespace n on n.oid = c.relnamespace
           join pg_proc p on p.oid = g.tgfoid
          where n.nspname = $1 and c.relname = any($2::text[]) and not g.tgisinternal order by 1, 2`,
        like,
      );
      return { columns, constraints, indexes, guards };
    });

  it('is the same in both homes, but for the tenant and the person of a unit', async () => {
    const [platform, ...tenants] = await Promise.all(homes.map(shapeOf));
    if (!platform) throw new Error('no platform home');
    const shared = (t: string) => (SHARED as readonly string[]).includes(t);
    const plain = (rows: { t: string; name: string; def: string }[], leave: string[]) =>
      rows
        .filter((r) => shared(r.t) && !leave.includes(r.name))
        .map((r) => `${r.t}.${r.name} ${r.def.replaceAll(/\b(tenant|platform|tenant_fn)\./g, '')}`);
    const checks = (s: typeof platform) => s.constraints.filter((o) => o.kind === 'c');
    for (const tenant of tenants) {
      expect(plain(tenant.columns, ['tenant_id'])).toEqual(plain(platform.columns, ['user_id']));
      expect(plain(checks(tenant), [])).toEqual(plain(checks(platform), []));
      expect(plain(tenant.guards, [])).toEqual(plain(platform.guards, []));
      // The one difference: an event is not moved to another tenant (the test of the owner above).
      const moved = / {2}if tg_op = 'UPDATE' then\n.*?\n {2}end if;\n/s;
      expect(tenant.guards.filter((g) => moved.test(g.src)).map((g) => g.name)).toEqual([
        'experiment_events_guard',
      ]);
      expect(tenant.guards.map((g) => g.src.replace(moved, ''))).toEqual(
        platform.guards.map((g) => g.src),
      );
      expect(tenant.guards.map((g) => g.name)).toEqual([
        'experiment_events_guard',
        'experiments_guard',
      ]);
    }
  });

  it('has the keys and indexes of the design and no foreign key', async () => {
    const open = "WHERE (state = ANY (ARRAY['running'::text, 'waits'::text, 'watching'::text]))";
    /** The indexes of the three shared tables; `k` is what stands first in each. */
    const shared = (k: string) => ({
      experiments_pkey: `UNIQUE (${k}id)`,
      experiments_key_key: `UNIQUE (${k}key)`,
      experiments_open_idx: `UNIQUE (${k}kind, subject) ${open}`,
      experiments_list_idx: `(${k}created_at DESC, id DESC)`,
      experiments_ended_idx: `(${k}ended_at) WHERE (ended_at IS NOT NULL)`,
      experiment_units_pkey: `UNIQUE (${k}test_id, unit)`,
      experiment_units_due_idx: `(${k}test_id, due_at) WHERE (due_at IS NOT NULL)`,
      experiment_events_pkey: `UNIQUE (${k}id)`,
      experiment_events_test_idx: `(${k}test_id, at, id)`,
    });
    const wanted = {
      tenant: shared('tenant_id, '),
      platform: {
        ...shared(''),
        experiment_units_user_idx: '(user_id) WHERE (user_id IS NOT NULL)',
        experiment_units_count_idx:
          '(test_id, stage, goals_done) INCLUDE (seen_at, due_at) WHERE counted',
        experiment_units_split_idx:
          '(test_id, stage, seen_at, unit) INCLUDE (version) WHERE counted',
        experiment_switches_pkey: 'UNIQUE (scope)',
        experiment_index_pkey: 'UNIQUE (tenant_id, test_id)',
        experiment_index_test_key: 'UNIQUE (test_id)',
        experiment_index_open_idx: `(tenant_id) ${open}`,
        experiment_index_list_idx: '(updated_at DESC, test_id)',
      },
    };
    for (const home of homes) {
      const { indexes, constraints } = await shapeOf(home);
      const found = indexes.map(({ name, def }) => [
        name,
        `${def.startsWith('CREATE UNIQUE') ? 'UNIQUE ' : ''}${def.replace(/^.* USING btree /, '')}`,
      ]);
      expect(Object.fromEntries(found), home.name).toEqual(wanted[home.schema]);
      expect(constraints.filter((o) => o.kind === 'f')).toEqual([]);
    }
  });

  // The definitions of schema `tenant` are compared with the catalog by tenant/base-tables.test.ts.
  it('is what the Drizzle definitions of schema platform say', async () => {
    const [home] = homes;
    if (!home) throw new Error('no platform home');
    const { columns, constraints } = await shapeOf(home);
    const defined = Object.values(drizzlePlatform)
      .filter((t): t is PgTable => is(t, PgTable))
      .map((t) => getTableConfig(t))
      .filter((t) => (home.tables as readonly string[]).includes(t.name));
    expect(defined.map((t) => t.name).sort()).toEqual([...home.tables].sort());
    for (const t of defined) {
      const real = columns.filter((x) => x.t === t.name);
      expect(
        t.columns.map((x) => [x.name, x.notNull, x.getSQLType()]),
        t.name,
      ).toEqual(real.map((x) => [x.name, !x.opt, x.def.replace(/ not null.*$/, '')]));
      expect(
        t.columns.filter((x) => x.default !== undefined).map((x) => x.name),
        `${t.name}: defaults`,
      ).toEqual(real.filter((x) => / not null ./.test(x.def)).map((x) => x.name));
      expect(t.checks.map((x) => x.name).sort(), `${t.name}: checks`).toEqual(
        constraints.filter((o) => o.t === t.name && o.kind === 'c').map((o) => o.name),
      );
    }
  });
});

describe('the tests of two tenants', () => {
  it.each(tenantHomes)(
    'do not see each other, and purging one leaves the other, in $name',
    async (home) => {
      const [a, b] = [newTenantId(), newTenantId()];
      const seen = (role: DbRole, tenant: string) =>
        inHome(home, role, tenant, async (c) => {
          const out: number[] = [];
          for (const t of SHARED) {
            const [row] = await c.query(`select count(*)::int as n from tenant.${t}`);
            out.push(Number(row?.n));
          }
          return out;
        });
      try {
        for (const [tenant, events] of [
          [a, 3],
          [b, 2],
        ] as const) {
          await inTenant(
            'client',
            home.target,
            tenant,
            async (c) => {
              const test = rowOf(home, 'experiments', tenant);
              expect(await insert(c, home, 'experiments', test)).toBe(1);
              const of = { test_id: String(test.id) };
              const unit = rowOf(home, 'experiment_units', tenant, of);
              expect(await insert(c, home, 'experiment_units', unit)).toBe(1);
              for (let i = 0; i < events; i += 1) {
                const event = rowOf(home, 'experiment_events', tenant, of);
                expect(await insert(c, home, 'experiment_events', event)).toBe(1);
              }
            },
            true,
          );
        }
        for (const role of home.apps) {
          expect(await seen(role, a), role).toEqual([1, 1, 3]);
          expect(await seen(role, b), role).toEqual([1, 1, 2]);
          expect(await seen(role, newTenantId()), role).toEqual([0, 0, 0]);
          // A row that names another tenant is refused, not stored.
          await inHome(home, role, b, async (c) => {
            for (const t of SHARED) {
              expect(await insert(c, home, t, rowOf(home, t, a)), `${role}: ${t}`).toBe(DENIED);
            }
          });
        }
        await purgeTenant(a);
        expect(await seen('admin', a)).toEqual([0, 0, 0]);
        expect(await seen('admin', b)).toEqual([1, 1, 2]);
      } finally {
        for (const tenant of [a, b]) await purgeTenant(tenant);
      }
    },
  );
});

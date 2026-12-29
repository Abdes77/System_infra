// The figures of the tests with real visitors, companies or cases (TAB2S02b, docs/design/part-43.md):
// `experiment_totals` in schema `platform` (4310) and in schema `tenant` (4311). Each check refuses
// a value that breaks only it; both tables are what the Drizzle definitions say and differ only by
// the tenant; sums of money are exact; the client role has nothing on the platform's table; a
// tenant sees and changes only its own rows, and purging it removes them.
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { experimentTotals as platformTotals } from '../src/schema/platform.ts';
import { experimentTotals as tenantTotals } from '../src/schema/tenant.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

interface Home {
  name: string;
  schema: 'platform' | 'tenant';
  target: DbTarget;
  /** The roles a program of the app signs in as. */
  apps: DbRole[];
}
const platformHome: Home = {
  name: 'platform',
  schema: 'platform',
  target: 'platform',
  apps: ['admin'],
};
const tenantHomes = tenantDatabases().map(
  ({ id, target }): Home => ({
    name: `tenant database ${id}`,
    schema: 'tenant',
    target,
    apps: ['client', 'admin'],
  }),
);
const homes = [platformHome, ...tenantHomes];
const tableOf = (home: Home): string => `${home.schema}.experiment_totals`;

/** A valid row in `home`, with `over` set on it. */
function rowOf(home: Home, tenant: string, over: JsonObject = {}): JsonObject {
  const { tenant_id, ...row } = tenantRows.experiment_totals?.(tenant).row ?? {};
  return home.schema === 'tenant' ? { tenant_id, ...row, ...over } : { ...row, ...over };
}

/** Inserts `row` in a savepoint: 1, or `<SQLSTATE> <constraint>`. */
async function insert(c: SqlRunner, home: Home, row: JsonObject): Promise<number | string> {
  const columns = Object.keys(row).join(', ');
  await c.query('savepoint attempt');
  try {
    // `::text::jsonb`: the parameter is the JSON text, whatever a client does with a jsonb one.
    const rows = await c.query(
      `insert into ${tableOf(home)} (${columns})
       select ${columns} from jsonb_populate_record(null::${tableOf(home)}, $1::text::jsonb)
       returning 1`,
      [JSON.stringify(row)],
    );
    await c.query('release savepoint attempt');
    return rows.length;
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name } = e as { code?: string; constraint_name?: string };
    return `${code ?? String(e)} ${constraint_name ?? ''}`.trim();
  }
}

/** One transaction as `role` with the tenant set (the platform's table ignores it), rolled back. */
const inHome = <T>(home: Home, role: DbRole, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant(role, home.target, tenant, fn);

/** Per check, the values that break it and no other check. */
const BAD: Record<string, [string, JsonObject][]> = {
  experiment_totals_goal_len: [
    ['an empty goal', { goal: '' }],
    ['a goal of 81 characters', { goal: 'g'.repeat(81) }],
  ],
  experiment_totals_stage_check: [
    ['stage 0', { stage: 0 }],
    ['a stage below 0', { stage: -1 }],
  ],
  experiment_totals_version_check: [
    ['a fifth version', { version: 'e' }],
    ['a capital', { version: 'A' }],
    ['an empty version', { version: '' }],
  ],
  experiment_totals_source_len: [
    ['an empty source', { source: '' }],
    ['a source of 61 characters', { source: 's'.repeat(61) }],
  ],
  experiment_totals_n_check: [['n below 0', { n: -1, hits: 0 }]],
  experiment_totals_hits_check: [
    ['hits below 0', { hits: -1 }],
    ['more hits than units', { n: 3, hits: 4 }],
    ['a hit without a unit', { n: 0, hits: 1 }],
  ],
  experiment_totals_sum_check: [
    ['a sum below 0', { sum: '-0.0001' }],
    ['a sum of -Infinity', { sum: '-Infinity' }],
  ],
  experiment_totals_squares_check: [
    ['squares below 0', { squares: '-0.0001' }],
    ['squares of -Infinity', { squares: '-Infinity' }],
  ],
  experiment_totals_sum_finite: [
    ['a sum of NaN', { sum: 'NaN' }],
    ['a sum of Infinity', { sum: 'Infinity' }],
  ],
  experiment_totals_squares_finite: [
    ['squares of NaN', { squares: 'NaN' }],
    ['squares of Infinity', { squares: 'Infinity' }],
  ],
  experiment_totals_seq_check: [['seq below 0', { seq: -1 }]],
};
const BIGGEST = '9223372036854775807';
/** The values at the limits of the checks. */
const GOOD: JsonObject[] = [
  { goal: 'g', source: 's', stage: 1, n: 0, sum: 0, squares: 0, hits: 0, seq: 0 },
  // The longest key of a goal (F2) with the longer of the two endings.
  { goal: `${'g'.repeat(72)}:missing`, source: 's'.repeat(60) },
  { goal: '\u{1f600}'.repeat(80), source: '\u{1f600}'.repeat(60) },
  { n: 4, hits: 4 },
  { n: BIGGEST, hits: BIGGEST, seq: BIGGEST, stage: 2147483647 },
  { sum: '9'.repeat(60), squares: '9'.repeat(120) },
  { sum: '0.000000000000000000001', squares: '0.5' },
  ...['a', 'b', 'c', 'd'].map((version) => ({ version })),
];

describe.each(homes)('experiment_totals in $name', (home) => {
  const app = home.apps[0] ?? 'client';

  it('each check refuses the values that break only it', async () => {
    const tenant = newTenantId();
    await inHome(home, app, tenant, async (c) => {
      const checks = await c.query<{ name: string; expr: string }>(
        `select conname::text as name, pg_get_expr(conbin, conrelid) as expr
           from pg_constraint where conrelid = $1::regclass and contype = 'c' order by 1`,
        [tableOf(home)],
      );
      expect(Object.keys(BAD).sort(), 'every check has a case').toEqual(checks.map((x) => x.name));
      const broken = checks.map((x) => `case when (${x.expr}) is false then '${x.name}' end`);
      for (const [name, cases] of Object.entries(BAD)) {
        for (const [what, over] of cases) {
          const row = rowOf(home, tenant, over);
          const [found] = await c.query<{ broken: string }>(
            `select array_to_string(array[${broken.join(', ')}], ',') as broken
               from jsonb_populate_record(null::${tableOf(home)}, $1::text::jsonb)`,
            [JSON.stringify(row)],
          );
          expect(found?.broken, what).toBe(name);
          expect(await insert(c, home, row), what).toBe(`${CHECK} ${name}`);
        }
      }
    });
  });

  it.each(home.apps)('takes the values at the limits, as erp_%s', async (role) => {
    const tenant = newTenantId();
    await inHome(home, role, tenant, async (c) => {
      for (const over of GOOD) {
        expect(await insert(c, home, rowOf(home, tenant, over)), JSON.stringify(over)).toBe(1);
      }
    });
  });

  it('has one row per test, goal, stage, version and source, with seq 0 and a time', async () => {
    const tenant = newTenantId();
    await inHome(home, app, tenant, async (c) => {
      const row = rowOf(home, tenant);
      expect(await insert(c, home, row)).toBe(1);
      expect(await insert(c, home, { ...row, n: 11 })).toBe(`${UNIQUE} experiment_totals_pkey`);
      for (const other of [
        { test_id: newTenantId() },
        { goal: 'booked_14d:missing' },
        { stage: 2 },
        { version: 'b' },
        { source: 'ads' },
      ]) {
        expect(await insert(c, home, { ...row, ...other }), JSON.stringify(other)).toBe(1);
      }
      const [stored] = await c.query(
        `select seq::text as seq, updated_at = now() as fresh from ${tableOf(home)}
          where test_id = $1::uuid and goal = $2 and stage = 1 and version = 'a' and source = 'units'`,
        [row.test_id, row.goal],
      );
      expect(stored).toEqual({ seq: '0', fresh: true });
    });
  });

  it('adds up 10,000 amounts of 17 digits, and their squares, exactly', async () => {
    // Amounts of the whole range from 10^16 to 10^17, the same ones in every run.
    const amounts: bigint[] = [];
    let last = 20261223n;
    for (let i = 0; i < 10_000; i += 1) {
      last = (last * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
      amounts.push(10n ** 16n + (last % (9n * 10n ** 16n)));
    }
    expect(new Set(amounts.map((a) => String(a).length))).toEqual(new Set([17]));
    const sum = amounts.reduce((s, a) => s + a, 0n);
    const squares = amounts.reduce((s, a) => s + a * a, 0n);
    // A float loses digits here, so an exact answer proves the type.
    expect(BigInt(amounts.reduce((s, a) => s + Number(a), 0))).not.toBe(sum);

    const tenant = newTenantId();
    await inHome(home, app, tenant, async (c) => {
      const row = rowOf(home, tenant, { n: 0, sum: 0, squares: 0, hits: 0 });
      expect(await insert(c, home, row)).toBe(1);
      // In slices, as the engine adds them.
      for (let i = 0; i < amounts.length; i += 500) {
        await c.query(
          `update ${tableOf(home)} t
              set n = t.n + x.n, hits = t.hits + x.n, sum = t.sum + x.sum,
                  squares = t.squares + x.squares
             from (select count(*) as n, sum(v::numeric) as sum,
                          sum(v::numeric * v::numeric) as squares
                     from unnest(string_to_array($2::text, ',')) v) x
            where t.test_id = $1::uuid`,
          [row.test_id, amounts.slice(i, i + 500).join(',')],
        );
      }
      const [stored] = await c.query(
        `select n::text as n, hits::text as hits, sum::text as sum, squares::text as squares
           from ${tableOf(home)} where test_id = $1::uuid`,
        [row.test_id],
      );
      expect(stored).toEqual({
        n: '10000',
        hits: '10000',
        sum: String(sum),
        squares: String(squares),
      });
    });
  });
});

describe('the shape', () => {
  /** Columns in their order, constraints and indexes, as PostgreSQL prints them. */
  const shapeOf = async (c: SqlRunner, table: string) => ({
    columns: await c.query<{ name: string; def: string }>(
      `select a.attname::text as name,
              concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                        case when a.attnotnull then 'not null' end,
                        'default ' || pg_get_expr(d.adbin, d.adrelid)) as def
         from pg_attribute a
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped
        order by a.attnum`,
      [table],
    ),
    constraints: await c.query<{ kind: string; name: string; def: string }>(
      `select contype::text as kind, conname::text as name, pg_get_constraintdef(oid) as def
         from pg_constraint where conrelid = $1::regclass order by 1, 2`,
      [table],
    ),
    indexes: await c.query<{ name: string }>(
      `select x.relname::text as name from pg_index i join pg_class x on x.oid = i.indexrelid
        where i.indrelid = $1::regclass order by 1`,
      [table],
    ),
  });

  it.each(homes)('is what the Drizzle definition says, in $name', async (home) => {
    const t = getTableConfig(home.schema === 'platform' ? platformTotals : tenantTotals);
    expect([t.schema, t.name]).toEqual([home.schema, 'experiment_totals']);
    expect(t.indexes).toEqual([]);
    expect(t.foreignKeys).toEqual([]);
    // The definition is made into a temporary table, so PostgreSQL prints both the same way.
    const dialect = new PgDialect();
    const text = (part: Parameters<PgDialect['sqlToQuery']>[0]): string =>
      dialect.sqlToQuery(part).sql.replaceAll(`"${home.schema}"."experiment_totals".`, '');
    const defaultOf = (value: unknown): string => {
      if (value === undefined) return '';
      return ` default ${typeof value === 'number' ? value : text(value as Parameters<typeof text>[0])}`;
    };
    const parts = [
      ...t.columns.map(
        (c) =>
          `"${c.name}" ${c.getSQLType()}${c.notNull ? ' not null' : ''}${defaultOf(c.default)}`,
      ),
      ...t.primaryKeys.map((k) => `primary key (${k.columns.map((c) => c.name).join(', ')})`),
      ...t.checks.map((c) => `constraint "${c.name}" check (${text(c.value)})`),
    ];
    await withConn('migrator', home.target, async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `create temporary table experiment_totals (${parts.join(', ')}) on commit drop`,
        );
        expect(await shapeOf(c, tableOf(home))).toEqual(
          await shapeOf(c, 'pg_temp.experiment_totals'),
        );
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('is the same in both homes, but for the tenant', async () => {
    const [platform, ...tenants] = await Promise.all(
      homes.map((h) => withConn('migrator', h.target, (c) => shapeOf(c, tableOf(h)))),
    );
    expect(platform?.columns).toEqual([
      { name: 'test_id', def: 'uuid not null' },
      { name: 'goal', def: 'text not null' },
      { name: 'stage', def: 'integer not null' },
      { name: 'version', def: 'text not null' },
      { name: 'source', def: 'text not null' },
      { name: 'n', def: 'bigint not null' },
      { name: 'sum', def: 'numeric not null' },
      { name: 'squares', def: 'numeric not null' },
      { name: 'hits', def: 'bigint not null' },
      { name: 'seq', def: 'bigint not null default 0' },
      { name: 'updated_at', def: 'timestamp with time zone not null default now()' },
    ]);
    const key = platform?.constraints.find((o) => o.kind === 'p');
    expect(key?.def).toBe('PRIMARY KEY (test_id, goal, stage, version, source)');
    expect(tenants).toHaveLength(tenantHomes.length);
    for (const tenant of tenants) {
      expect(tenant.columns).toEqual([
        { name: 'tenant_id', def: 'uuid not null' },
        ...(platform?.columns ?? []),
      ]);
      expect(tenant.constraints).toEqual(
        platform?.constraints.map((o) =>
          o === key ? { ...o, def: o.def.replace('(', '(tenant_id, ') } : o,
        ),
      );
      expect(tenant.indexes).toEqual([{ name: 'experiment_totals_pkey' }]);
    }
  });
});

describe('the rights', () => {
  const VERBS = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'];
  const APPS = ['erp_client', 'erp_admin'];
  it.each(homes)(
    'are the four verbs in $name, and none for the client on the platform',
    async (home) => {
      const rows = await withConn('migrator', home.target, (c) =>
        c.query<{ role: string; verb: string }>(
          `select r as role, v as verb
           from unnest($2::text[]) with ordinality a(r, i), unnest($3::text[]) with ordinality b(v, j)
          where has_table_privilege(r, $1, v) order by i, j`,
          [tableOf(home), APPS, VERBS],
        ),
      );
      const roles = home.schema === 'platform' ? ['erp_admin'] : APPS;
      expect(rows).toEqual(
        roles.flatMap((role) => VERBS.slice(0, 4).map((verb) => ({ role, verb }))),
      );
    },
  );

  it('erp_client is refused every statement on the platform table', async () => {
    const tenant = newTenantId();
    await inHome(platformHome, 'client', tenant, async (c) => {
      for (const statement of [
        'select count(*)::int as n from platform.experiment_totals',
        'update platform.experiment_totals set n = 0',
        'delete from platform.experiment_totals',
      ]) {
        expect(await countOrCode(c, statement), statement).toBe(DENIED);
      }
      // Spelt out: `insert` above reads the row type of the table as well.
      const add = `insert into platform.experiment_totals
        (test_id, goal, stage, version, source, n, sum, squares, hits)
        values (gen_random_uuid(), 'g', 1, 'a', 'units', 0, 0, 0, 0)`;
      expect(await countOrCode(c, add)).toBe(DENIED);
    });
  });
});

describe.each(tenantHomes)('the totals of two tenants in $name', (home) => {
  it('one neither sees nor changes the other’s, and purging one leaves the other', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const count = (c: SqlRunner) =>
      countOrCode(c, 'select count(*)::int as n from tenant.experiment_totals');
    const figures = (tenant: string) =>
      inHome(home, 'admin', tenant, (c) =>
        c.query('select source, n::int as n from tenant.experiment_totals order by source'),
      );
    const ofA = [
      { source: 'ads', n: 10 },
      { source: 'units', n: 10 },
    ];
    try {
      const rows = [rowOf(home, a), rowOf(home, a, { source: 'ads' })];
      for (const [tenant, own] of [
        [a, rows],
        [b, [rowOf(home, b)]],
      ] as const) {
        await inTenant(
          'client',
          home.target,
          tenant,
          async (c) => {
            for (const row of own) expect(await insert(c, home, row)).toBe(1);
          },
          true,
        );
      }
      const testOfA = [String(rows[0]?.test_id)];
      for (const role of home.apps) {
        await inHome(home, role, newTenantId(), async (c) => expect(await count(c)).toBe(0));
        await inHome(home, role, b, async (c) => {
          expect(await count(c), role).toBe(1);
          const reached = (statement: string, params: unknown[] = testOfA) =>
            countOrCode(
              c,
              `with x as (${statement} returning 1) select count(*)::int as n from x`,
              params,
            );
          const where = 'where test_id = $1::uuid';
          expect(await reached(`update tenant.experiment_totals set n = 99 ${where}`)).toBe(0);
          expect(await reached(`delete from tenant.experiment_totals ${where}`)).toBe(0);
          // A row that names another tenant is refused, new or moved.
          expect(await insert(c, home, rowOf(home, a)), role).toBe(DENIED);
          expect(
            await reached('update tenant.experiment_totals set tenant_id = $1::uuid', [a]),
          ).toBe(DENIED);
          // The key begins with the tenant: the same test id is another row, not a clash.
          const same = rowOf(home, b, { test_id: testOfA[0] ?? null });
          expect(await insert(c, home, same), role).toBe(1);
        });
      }
      expect(await figures(a)).toEqual(ofA);
      await purgeTenant(b);
      expect(await figures(b)).toEqual([]);
      expect(await figures(a)).toEqual(ofA);
      await purgeTenant(a);
      expect(await figures(a)).toEqual([]);
    } finally {
      for (const tenant of [a, b]) await purgeTenant(tenant);
    }
  });
});

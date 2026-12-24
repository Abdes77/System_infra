// The tables of the brake of the test engine (TAB3S02a, design part 43): `platform.experiment_kinds`,
// `experiment_limit_history`, `experiment_applies` and `experiment_touches` (4320, 4325), and
// `tenant.experiment_applies` (4322). Each check refuses a value that breaks it alone: the insert
// names the constraint, and the same row goes into a copy of the table without that constraint.
// Then the defaults, the unique keys, the rights of both app roles verb by verb, and what the
// purge of a tenant removes. The deletion of a tenant's touches is proven in
// packages/server-admin/test/export-delete/export-delete.test.ts.
import { describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const UNIQUE = '23505';
const NOT_NULL = '23502';
const AT = '2030-01-07T09:00:00Z';
const VERBS = ['select', 'insert', 'update', 'delete'] as const;
const PLATFORM = [
  'experiment_applies',
  'experiment_kinds',
  'experiment_limit_history',
  'experiment_touches',
];

/** A kind no other test file and no other call uses. */
const newKind = (): string => `test.${newId().replaceAll('-', '')}`;
/** `{"text": "..."}` of exactly `bytes` bytes as `jsonb::text` prints it (12 bytes besides the text). */
const sized = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });

const applyRow = (tenant: string): JsonObject => {
  const make = tenantRows.experiment_applies;
  if (make === undefined) throw new Error('no row factory for experiment_applies');
  return make(tenant).row;
};
/** A valid row of a platform table: every column without a default, fresh keys. */
const rowOf: Record<string, () => JsonObject> = {
  experiment_kinds: () => ({ kind: newKind() }),
  experiment_limit_history: () => ({
    kind: newKind(),
    limits_rev: 1,
    limits: { floor: 100 },
    by: newId(),
    reason: 'the first list',
  }),
  experiment_applies: () => {
    const { tenant_id: _, ...row } = applyRow(newTenantId());
    return row;
  },
  experiment_touches: () => ({
    kind: newKind(),
    test_id: newId(),
    version: 'b',
    code: 'floor',
    day: '2030-01-07',
    count: 1,
    last_at: AT,
  }),
};
const valid = (table: string, over: JsonObject = {}): JsonObject => {
  const make = rowOf[table];
  if (make === undefined) throw new Error(`no row for ${table}`);
  return { ...make(), ...over };
};

/** One transaction on the platform database as `role`, rolled back. */
const onPlatform = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

/** Inserts `row` into `into` in a savepoint: 'ok', the name of the check it breaks, or the SQLSTATE. */
async function insert(
  c: SqlRunner,
  from: string,
  row: JsonObject,
  into: string = from,
): Promise<string> {
  const cols = Object.keys(row)
    .map((k) => `"${k}"`)
    .join(', ');
  await c.query('savepoint attempt');
  try {
    await c.query(
      `insert into ${into} (${cols})
       select ${cols} from jsonb_populate_record(null::${from}, $1::jsonb)`,
      [JSON.stringify(row)],
    );
    await c.query('release savepoint attempt');
    return 'ok';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const error = e as { code?: string; constraint_name?: string };
    return error.code === '23514' ? String(error.constraint_name) : String(error.code ?? e);
  }
}

/** The check `row` breaks, and what the same row gives in a copy of the table without that check. */
async function breaks(c: SqlRunner, table: string, row: JsonObject): Promise<[string, string]> {
  const broken = await insert(c, table, row);
  if (!broken.startsWith('experiment_')) return [broken, 'not refused by a check'];
  await c.query(`create temp table copy_of (like ${table} including all)`);
  await c.query(`alter table pg_temp.copy_of drop constraint "${broken}"`);
  const without = await insert(c, table, row, 'pg_temp.copy_of');
  await c.query('drop table pg_temp.copy_of');
  return [broken, without];
}

/** The names of the check constraints of a table, from the catalog. */
const checksOf = async (c: SqlRunner, table: string): Promise<string[]> =>
  (
    await c.query(
      `select conname::text as name from pg_constraint
        where conrelid = $1::regclass and contype = 'c' order by 1`,
      [table],
    )
  ).map((r) => String(r.name));

type Bad = [check: string, what: string, over: JsonObject];
const badKinds = (table: string): Bad[] => [
  [`${table}_kind_check`, 'an empty kind', { kind: '' }],
  [`${table}_kind_check`, 'a kind with a capital', { kind: 'Test' }],
  [`${table}_kind_check`, 'a kind that starts with a digit', { kind: '1test' }],
  [`${table}_kind_check`, 'a kind with a "-"', { kind: 'te-st' }],
  [`${table}_kind_check`, 'a kind ending in a newline', { kind: 'test\n' }],
  [`${table}_kind_check`, 'a kind of 81 characters', { kind: 'k'.repeat(81) }],
];
const BAD_KINDS: Bad[] = [
  ...badKinds('experiment_kinds'),
  ['experiment_kinds_family_check', 'an unknown family', { kind: 'family:mail' }],
  ['experiment_kinds_family_check', 'a family without a name', { kind: 'family:' }],
  ['experiment_kinds_family_check', 'more after a family', { kind: 'family:plan:a' }],
  ['experiment_kinds_mode_check', 'an unknown mode', { mode: 'off' }],
  ['experiment_kinds_limits_check', 'limits that are a list', { limits: [] }],
  ['experiment_kinds_limits_check', 'limits that are a text', { limits: 'floor' }],
  ['experiment_kinds_limits_size', 'limits of 16,385 bytes', { limits: sized(16_385) }],
  ['experiment_kinds_confirmed_check', 'confirmed at a time by nobody', { confirmed_at: AT }],
  [
    'experiment_kinds_confirmed_check',
    'confirmed by somebody at no time',
    { confirmed_by: newId() },
  ],
  [
    'experiment_kinds_family_limits_check',
    'a family with limits',
    { kind: 'family:plan', limits: { floor: 1 } },
  ],
  [
    'experiment_kinds_family_limits_check',
    'a family with a limits_rev',
    { kind: 'family:plan', limits_rev: 1 },
  ],
  [
    'experiment_kinds_family_limits_check',
    'a confirmed family',
    { kind: 'family:plan', confirmed_at: AT, confirmed_by: newId() },
  ],
];
const BAD_HISTORY: Bad[] = [
  ...badKinds('experiment_limit_history'),
  ['experiment_limit_history_limits_check', 'limits that are a list', { limits: [] }],
  ['experiment_limit_history_limits_size', 'limits of 16,385 bytes', { limits: sized(16_385) }],
  ['experiment_limit_history_reason_len', 'a reason of 2 characters', { reason: 'no' }],
  [
    'experiment_limit_history_reason_len',
    'a reason of 501 characters',
    { reason: 'r'.repeat(501) },
  ],
];
const UNDONE: JsonObject = { undone_at: AT, undone_by: 'watch', undo_code: 'worse' };
/** Put into use without a test, which staff alone do. */
const BY_STAFF: JsonObject = { test_id: null, by: 'staff', staff_id: newId() };
const BAD_APPLIES: Bad[] = [
  ...badKinds('experiment_applies'),
  ['experiment_applies_subject_len', 'an empty subject', { subject: '' }],
  ['experiment_applies_subject_len', 'a subject of 201 characters', { subject: 's'.repeat(201) }],
  ['experiment_applies_version_len', 'an empty version', { ...BY_STAFF, version: '' }],
  [
    'experiment_applies_version_len',
    'a version of 201 characters',
    { ...BY_STAFF, version: 'v'.repeat(201) },
  ],
  ['experiment_applies_before_size', 'a before of 65,537 bytes', { before: sized(65_537) }],
  ['experiment_applies_after_size', 'an after of 65,537 bytes', { after: sized(65_537) }],
  ['experiment_applies_by_check', 'an unknown by', { by: 'system' }],
  ['experiment_applies_staff_check', 'staff without a staff_id', { by: 'staff' }],
  ['experiment_applies_staff_check', 'a staff_id of the AI', { staff_id: newId() }],
  ['experiment_applies_reason_len', 'an empty reason', { reason: '' }],
  ['experiment_applies_reason_len', 'a reason of 501 characters', { reason: 'r'.repeat(501) }],
  // The undo columns, each without the ones it belongs to.
  ['experiment_applies_undone_check', 'undone_at alone', { ...UNDONE, undone_by: null }],
  ['experiment_applies_undone_check', 'undone_by alone', { undone_by: 'ai' }],
  ['experiment_applies_undone_staff_check', 'undone_staff_id alone', { undone_staff_id: newId() }],
  [
    'experiment_applies_undone_staff_check',
    'undone_staff_id with an undo of the watch',
    { ...UNDONE, undone_staff_id: newId() },
  ],
  [
    'experiment_applies_undone_staff_check',
    'undone_by staff without undone_staff_id',
    { ...UNDONE, undone_by: 'staff' },
  ],
  ['experiment_applies_undone_by_check', 'an unknown undone_by', { ...UNDONE, undone_by: 'job' }],
  ['experiment_applies_undo_code_check', 'an undo without a code', { ...UNDONE, undo_code: null }],
  ['experiment_applies_undo_code_check', 'undo_refused_at alone', { undo_refused_at: AT }],
  ['experiment_applies_undo_code_check', 'undo_code alone', { undo_code: 'worse' }],
  ['experiment_applies_undo_code_len', 'an empty undo_code', { ...UNDONE, undo_code: '' }],
  [
    'experiment_applies_undo_code_len',
    'an undo_code of 81 characters',
    { ...UNDONE, undo_code: 'c'.repeat(81) },
  ],
  ['experiment_applies_undo_reason_check', 'undo_reason alone', { undo_reason: 'it was worse' }],
  ['experiment_applies_undo_reason_len', 'an empty undo_reason', { ...UNDONE, undo_reason: '' }],
  [
    'experiment_applies_undo_reason_len',
    'an undo_reason of 501 characters',
    { ...UNDONE, undo_reason: 'r'.repeat(501) },
  ],
];
/** The two checks of 4325, which the table of the tenants does not have yet. */
const PLATFORM_APPLY_CHECKS = [
  'experiment_applies_test_by_check',
  'experiment_applies_test_version_check',
];
const BAD_PLATFORM_APPLIES: Bad[] = [
  ...(['ai', 'kind', 'watch'] as const).map(
    (by): Bad => [
      'experiment_applies_test_by_check',
      `an apply without a test by "${by}"`,
      { test_id: null, by },
    ],
  ),
  ...['a', 'e', 'B', 'ref-1'].map(
    (version): Bad => [
      'experiment_applies_test_version_check',
      `an apply of a test with the version "${version}"`,
      { version },
    ],
  ),
];
const BAD_TOUCHES: Bad[] = [
  ...badKinds('experiment_touches'),
  ['experiment_touches_version_check', 'version e', { version: 'e' }],
  ['experiment_touches_version_check', 'version A', { version: 'A' }],
  ['experiment_touches_code_len', 'an empty code', { code: '' }],
  ['experiment_touches_code_len', 'a code of 81 characters', { code: 'c'.repeat(81) }],
  ['experiment_touches_count_check', 'a count of 0', { count: 0 }],
];
const BAD: Record<string, Bad[]> = {
  experiment_kinds: BAD_KINDS,
  experiment_limit_history: BAD_HISTORY,
  experiment_applies: [...BAD_APPLIES, ...BAD_PLATFORM_APPLIES],
  experiment_touches: BAD_TOUCHES,
};

/** Rows of an applies table that stand at a limit, or show a state the design names. */
const GOOD_APPLIES: JsonObject[] = [
  {},
  { ...BY_STAFF, kind: 'k'.repeat(80), subject: 's'.repeat(200), version: 'v'.repeat(200) },
  { version: 'c' },
  { version: 'd', by: 'staff', staff_id: newId() },
  { before: sized(65_536), after: sized(65_536), reason: 'r'.repeat(500) },
  { by: 'kind' },
  { by: 'watch' },
  { by: 'staff', staff_id: newId() },
  { ...UNDONE, undo_code: 'c'.repeat(80), undo_reason: 'r'.repeat(500) },
  { ...UNDONE, undone_by: 'ai' },
  { ...UNDONE, undone_by: 'kind' },
  { ...UNDONE, undone_by: 'staff', undone_staff_id: newId(), undo_code: 'staff' },
  // The last undo was refused; then a later one worked and the time of the refusal stays.
  { undo_refused_at: AT, undo_code: 'changed_since' },
  { ...UNDONE, undo_refused_at: AT },
];

describe('the checks of the platform tables', () => {
  for (const [table, bad] of Object.entries(BAD)) {
    it.each(bad)(`${table}: %s alone refuses %s`, async (check, _what, over) => {
      const got = await onPlatform('migrator', (c) =>
        breaks(c, `platform.${table}`, valid(table, over)),
      );
      expect(got).toEqual([check, 'ok']);
    });

    it(`${table}: every check of the catalog has a value above`, async () => {
      const names = await onPlatform('migrator', (c) => checksOf(c, `platform.${table}`));
      expect([...new Set(bad.map(([check]) => check))].sort()).toEqual(names);
    });
  }

  it('accept every value at its limit', async () => {
    const good: [string, JsonObject][] = [
      ['experiment_kinds', { kind: `a_1.b:c${'k'.repeat(73)}` }],
      ['experiment_kinds', { mode: 'staff_first', limits: sized(16_384) }],
      ['experiment_kinds', { mode: 'ai_applies', confirmed_at: AT, confirmed_by: newId() }],
      ['experiment_limit_history', { reason: 'yes', limits: sized(16_384) }],
      ['experiment_limit_history', { reason: 'r'.repeat(500), limits: {} }],
      ...GOOD_APPLIES.map((over): [string, JsonObject] => ['experiment_applies', over]),
      ...['a', 'b', 'c', 'd'].map((version): [string, JsonObject] => [
        'experiment_touches',
        { version, code: 'c'.repeat(80), tenant_id: newTenantId() },
      ]),
      ['experiment_touches', { code: 'c', count: '9223372036854775807' }],
    ];
    const got = await onPlatform('migrator', async (c) => {
      const out: string[] = [];
      for (const [table, over] of good) {
        out.push(await insert(c, `platform.${table}`, valid(table, over)));
      }
      return out;
    });
    expect(got).toEqual(good.map(() => 'ok'));
  });

  it('accept a row of each of the six families with a mode', async () => {
    // Into a copy: the real rows are the same for every process that uses this database.
    const got = await onPlatform('migrator', async (c) => {
      await c.query(
        'create temp table copy_of (like platform.experiment_kinds including all) on commit drop',
      );
      const out: string[] = [];
      for (const family of ['plan', 'price', 'offer', 'text', 'site', 'automation']) {
        const row = { kind: `family:${family}`, mode: 'ai_applies', rev: 1 };
        out.push(await insert(c, 'platform.experiment_kinds', row, 'pg_temp.copy_of'));
      }
      return out;
    });
    expect(got).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  });

  it('give the defaults of the design', async () => {
    const got = await onPlatform('admin', async (c) => {
      const one = async (table: string, columns: string, key: string) => {
        const row = valid(table);
        expect(await insert(c, `platform.${table}`, row), table).toBe('ok');
        const [r] = await c.query(`select ${columns} from platform.${table} where ${key} = $1`, [
          row[key],
        ]);
        return r;
      };
      return {
        kinds: await one(
          'experiment_kinds',
          `mode, limits, limits_rev, confirmed_at, confirmed_by, rev, updated_at = now() as at`,
          'kind',
        ),
        history: await one('experiment_limit_history', 'at = now() as at', 'kind'),
        applies: await one(
          'experiment_applies',
          `staff_id, at = now() as at, undone_at, undone_by, undone_staff_id, undo_refused_at,
           undo_code, undo_reason`,
          'id',
        ),
        touches: await one('experiment_touches', 'tenant_id', 'kind'),
      };
    });
    expect(got).toEqual({
      kinds: {
        mode: null,
        limits: {},
        limits_rev: 0,
        confirmed_at: null,
        confirmed_by: null,
        rev: 0,
        at: true,
      },
      history: { at: true },
      applies: {
        staff_id: null,
        at: true,
        undone_at: null,
        undone_by: null,
        undone_staff_id: null,
        undo_refused_at: null,
        undo_code: null,
        undo_reason: null,
      },
      touches: { tenant_id: null },
    });
  });

  it('refuse a null in every column that has no null in the design', async () => {
    const required: Record<string, string[]> = {
      experiment_kinds: ['kind', 'limits', 'limits_rev', 'rev', 'updated_at'],
      experiment_limit_history: ['kind', 'limits_rev', 'limits', 'by', 'reason', 'at'],
      experiment_applies: words('id kind subject version before after by reason at'),
      experiment_touches: words('kind test_id version code day count last_at'),
    };
    await onPlatform('migrator', async (c) => {
      for (const [table, columns] of Object.entries(required)) {
        for (const column of columns) {
          const got = await insert(c, `platform.${table}`, valid(table, { [column]: null }));
          expect(got, `${table}.${column}`).toBe(NOT_NULL);
        }
      }
    });
  });
});

describe('the keys of the platform tables', () => {
  it('refuse a second apply of one test; two applies without a test stand', async () => {
    const test_id = newId();
    const got = await onPlatform('admin', async (c) => {
      const out: string[] = [];
      for (const over of [{ test_id }, { test_id }, { test_id: newId() }, BY_STAFF, BY_STAFF]) {
        out.push(await insert(c, 'platform.experiment_applies', valid('experiment_applies', over)));
      }
      return out;
    });
    expect(got).toEqual(['ok', UNIQUE, 'ok', 'ok', 'ok']);
  });

  it('refuse a second row of one kind, one limits_rev, and one touch of a day', async () => {
    const got = await onPlatform('admin', async (c) => {
      const out: Record<string, string[]> = {};
      const run = async (table: string, others: JsonObject[]) => {
        const row = valid(table);
        const codes: string[] = [];
        for (const over of [{}, {}, ...others]) {
          codes.push(await insert(c, `platform.${table}`, { ...row, ...over }));
        }
        out[table] = codes;
      };
      await run('experiment_kinds', [{ kind: newKind() }]);
      await run('experiment_limit_history', [{ limits_rev: 2 }]);
      // Each part of the key makes another row.
      await run('experiment_touches', [
        { kind: newKind() },
        { test_id: newId() },
        { version: 'c' },
        { code: 'ceiling' },
        { day: '2030-01-08' },
      ]);
      return out;
    });
    expect(got).toEqual({
      experiment_kinds: ['ok', UNIQUE, 'ok'],
      experiment_limit_history: ['ok', UNIQUE, 'ok'],
      experiment_touches: ['ok', UNIQUE, 'ok', 'ok', 'ok', 'ok', 'ok'],
    });
  });

  it('are the indexes of the design; no table has a foreign key', async () => {
    const { defs, keys } = await indexesOf('platform', 'platform');
    expect(defs).toEqual({
      experiment_applies_list_idx: 'btree (at DESC, id DESC)',
      experiment_applies_pkey: 'UNIQUE btree (id)',
      experiment_applies_refused_idx:
        'btree (undo_refused_at) WHERE ((undone_at IS NULL) AND (undo_refused_at IS NOT NULL))',
      experiment_applies_subject_idx: 'btree (kind, subject, at DESC)',
      experiment_applies_test_idx: 'UNIQUE btree (test_id) WHERE (test_id IS NOT NULL)',
      experiment_kinds_pkey: 'UNIQUE btree (kind)',
      experiment_limit_history_pkey: 'UNIQUE btree (kind, limits_rev)',
      experiment_touches_last_idx: 'btree (last_at)',
      experiment_touches_pkey: 'UNIQUE btree (kind, test_id, version, code, day)',
      experiment_touches_tenant_idx: 'btree (tenant_id) WHERE (tenant_id IS NOT NULL)',
    });
    expect(keys).toEqual(PLATFORM.map((name) => ({ name, fks: 0 })));
  });
});

describe('the rights on the platform tables', () => {
  it('erp_client holds none, erp_admin each verb but those taken away', async () => {
    expect(await rightsOf('platform', 'platform', PLATFORM)).toEqual({
      'erp_client experiment_applies': '',
      'erp_client experiment_kinds': '',
      'erp_client experiment_limit_history': '',
      'erp_client experiment_touches': '',
      'erp_admin experiment_applies': 'select insert update',
      'erp_admin experiment_kinds': 'select insert update',
      'erp_admin experiment_limit_history': 'select insert',
      'erp_admin experiment_touches': 'select insert update delete',
    });
  });

  it('each statement of each role answers as the rights say', async () => {
    const allowed: Record<string, readonly string[]> = {
      experiment_applies: ['select', 'insert', 'update'],
      experiment_kinds: ['select', 'insert', 'update'],
      experiment_limit_history: ['select', 'insert'],
      experiment_touches: VERBS,
    };
    for (const role of ['client', 'admin'] as const) {
      const got = await onPlatform(role, async (c) => {
        const out: Record<string, Record<string, number | string>> = {};
        for (const table of PLATFORM)
          out[table] = await statements(c, `platform.${table}`, valid(table));
        return out;
      });
      expect(got, role).toEqual(
        Object.fromEntries(
          PLATFORM.map((t) => [t, outcome(role === 'client' ? [] : (allowed[t] ?? []))]),
        ),
      );
    }
  });
});

describe('tenant.experiment_applies', () => {
  const T = 'tenant.experiment_applies';
  const tenantRow = (tenant: string, over: JsonObject = {}): JsonObject => ({
    ...applyRow(tenant),
    ...over,
  });

  it('has the columns, types, defaults and checks of the platform’s table but the two of 4325', async () => {
    const shape = (target: DbTarget, schema: string) =>
      withConn('migrator', target, async (c) => ({
        columns: await c.query(
          `select column_name::text as name, udt_name::text as type, is_nullable::text as nullable,
                  column_default::text as fallback
             from information_schema.columns
            where table_schema = $1 and table_name = 'experiment_applies'
              and column_name <> 'tenant_id' order by ordinal_position`,
          [schema],
        ),
        checks: await c.query(
          `select conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'c' order by 1`,
          [`${schema}.experiment_applies`],
        ),
      }));
    const platform = await shape('platform', 'platform');
    expect(platform.columns).toHaveLength(17);
    const isOwn = ({ name }: { name?: unknown }) => PLATFORM_APPLY_CHECKS.includes(String(name));
    expect(platform.checks.filter(isOwn)).toHaveLength(2);
    platform.checks = platform.checks.filter((check) => !isOwn(check));
    for (const { id, target } of tenantDatabases()) {
      expect(await shape(target, 'tenant'), id).toEqual(platform);
    }
  });

  it.each(BAD_APPLIES)('%s alone refuses %s', async (check, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('migrator', target, tenant, (c) =>
        breaks(c, T, tenantRow(tenant, over)),
      );
      expect(got, id).toEqual([check, 'ok']);
    }
  });

  it('accepts every value at its limit, a code of 80 characters among them', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const over of GOOD_APPLIES) out.push(await insert(c, T, tenantRow(tenant, over)));
        return out;
      });
      expect(got, id).toEqual(GOOD_APPLIES.map(() => 'ok'));
    }
  });

  it('refuses a second apply of one test of one tenant, not of another; without a test two stand', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const test_id = newId();
    for (const { id, target } of tenantDatabases()) {
      const run = (tenant: string) =>
        inTenant('migrator', target, tenant, async (c) => {
          // Both tenants' rows in one transaction: the first tenant's stand while the second writes.
          const out: string[] = [];
          for (const over of [{ test_id }, { test_id }, BY_STAFF, BY_STAFF]) {
            out.push(await insert(c, T, tenantRow(tenant, over)));
          }
          await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
          out.push(await insert(c, T, tenantRow(b, { test_id })));
          return out;
        });
      expect(await run(a), id).toEqual(['ok', UNIQUE, 'ok', 'ok', 'ok']);
    }
  });

  it('has the indexes of the design with the tenant first, no foreign key, restore kind keep', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { defs, keys } = await indexesOf(target, 'tenant');
      expect(defs, id).toEqual({
        experiment_applies_pkey: 'UNIQUE btree (tenant_id, id)',
        experiment_applies_subject_idx: 'btree (tenant_id, kind, subject, at DESC)',
        experiment_applies_test_idx:
          'UNIQUE btree (tenant_id, test_id) WHERE (test_id IS NOT NULL)',
      });
      expect(keys, id).toEqual([{ name: 'experiment_applies', fks: 0 }]);
    }
    expect(TENANT_TABLES.experiment_applies).toEqual({ restore: 'keep' });
  });

  it('gives both app roles every verb but delete', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      expect(await rightsOf(target, 'tenant', ['experiment_applies']), id).toEqual({
        'erp_client experiment_applies': 'select insert update',
        'erp_admin experiment_applies': 'select insert update',
      });
      for (const role of ['client', 'admin'] as const) {
        const got = await inTenant(role, target, tenant, (c) =>
          statements(c, T, tenantRow(tenant)),
        );
        expect(got, `${id}: ${role}`).toEqual(outcome(['select', 'insert', 'update']));
      }
    }
  });

  it('a second tenant sees and changes nothing; purge_tenant removes one tenant’s rows alone', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const seen = (role: DbRole, tenant: string) =>
        inTenant(role, target, tenant, async (c) =>
          (await c.query(`select x::text as r from ${T} x order by 1`)).map((r) => String(r.r)),
        );
      const purge = (tenant: string) =>
        withConn('admin', target, (c) =>
          c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
        );
      try {
        for (const [tenant, n] of [
          [a, 2],
          [b, 1],
        ] as const) {
          const codes = await inTenant(
            'client',
            target,
            tenant,
            async (c) => {
              const out: string[] = [];
              for (let i = 0; i < n; i++) out.push(await insert(c, T, tenantRow(tenant)));
              return out;
            },
            true,
          );
          expect(codes, id).toEqual(Array.from({ length: n }, () => 'ok'));
        }
        const ofB = await seen('client', b);
        expect(await seen('client', a), id).toHaveLength(2);
        expect(ofB, id).toHaveLength(1);
        expect(ofB.join(), id).not.toContain(a);
        // A third tenant, and no tenant at all: nothing.
        expect(await seen('client', newTenantId()), id).toEqual([]);
        // B cannot write a row of A, nor change one.
        const asB = await inTenant('client', target, b, async (c) => [
          await insert(c, T, tenantRow(a)),
          await countOrCode(
            c,
            `with u as (update ${T} set reason = 'x' where tenant_id = $1::uuid returning 1)
             select count(*)::int as n from u`,
            [a],
          ),
        ]);
        expect(asB, id).toEqual([DENIED, 0]);

        await purge(a);
        expect(await seen('client', a), id).toEqual([]);
        expect(await seen('client', b), id).toEqual(ofB);
      } finally {
        await purge(a);
        await purge(b);
      }
      expect(await seen('client', b), id).toEqual([]);
    }
  });
});

function words(text: string): string[] {
  return text.split(' ');
}

/** What each verb answers: 1 row where it is allowed, else 42501. */
function outcome(allowed: readonly string[]): Record<string, number | string> {
  return Object.fromEntries(VERBS.map((v) => [v, allowed.includes(v) ? 1 : DENIED]));
}

/** Runs insert, select, update and delete of `row` in `table` (the insert first). */
async function statements(
  c: SqlRunner,
  table: string,
  row: JsonObject,
): Promise<Record<string, number | string>> {
  const key = Object.hasOwn(row, 'id') ? 'id' : 'kind';
  const count = (cte: string) => `with x as (${cte} returning 1) select count(*)::int as n from x`;
  const at = [row[key]];
  const made = await insert(c, table, row);
  return {
    insert: made === 'ok' ? 1 : made,
    select: await countOrCode(c, `select count(*)::int as n from ${table} where ${key} = $1`, at),
    update: await countOrCode(c, count(`update ${table} set kind = kind where ${key} = $1`), at),
    delete: await countOrCode(c, count(`delete from ${table} where ${key} = $1`), at),
  };
}

/** The verbs both app roles hold on each table, from the catalog. */
async function rightsOf(
  target: DbTarget,
  schema: string,
  tables: string[],
): Promise<Record<string, string>> {
  const rows = await withConn('migrator', target, (c) =>
    c.query(
      `select r.role, t.name,
              (select coalesce(string_agg(v.verb, ' ' order by v.n), '')
                 from unnest($3::text[]) with ordinality v(verb, n)
                where has_table_privilege(r.role, format('%I.%I', $1::text, t.name), v.verb)) as verbs
         from unnest(array['erp_client', 'erp_admin']) r(role), unnest($2::text[]) t(name)`,
      [schema, tables, VERBS],
    ),
  );
  return Object.fromEntries(rows.map((r) => [`${r.role} ${r.name}`, String(r.verbs)]));
}

/** The indexes of this step's tables in a schema, and how many foreign keys each table has. */
async function indexesOf(target: DbTarget, schema: string) {
  const names = schema === 'platform' ? PLATFORM : ['experiment_applies'];
  return withConn('migrator', target, async (c) => {
    const rows = await c.query(
      `select indexname::text as name, indexdef::text as def from pg_indexes
        where schemaname = $1 and tablename = any($2::text[])`,
      [schema, names],
    );
    const keys = await c.query(
      `select c.relname::text as name,
              (select count(*)::int from pg_constraint o
                where o.conrelid = c.oid and o.contype = 'f') as fks
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = $1 and c.relkind = 'r' and c.relname = any($2::text[]) order by 1`,
      [schema, names],
    );
    const defs = Object.fromEntries(
      rows.map((r) => [
        String(r.name),
        String(r.def).replace(/^CREATE (UNIQUE )?.* USING /, (_, u?: string) => u ?? ''),
      ]),
    );
    return { defs, keys };
  });
}

// The table of scheduled imports (docs/design/part-09.md §3.4, migration 0950), the two columns
// it adds to `tenant.imports`, the index of 0952 and the eight sources of a connector call (3723).
// Writes run as erp_client inside a tenant context and are rolled back.
import { describe, expect, it } from 'vitest';
import type { JsonObject, JsonValue, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514'; // check_violation
const SET = `select set_config('app.tenant_id', $1, true)`;

const rowOf = (table: string, tenantId: string, change: JsonObject = {}): JsonObject => {
  const factory = tenantRows[table];
  if (!factory) throw new Error(`no row factory for ${table}`);
  return { ...factory(tenantId).row, ...change };
};
const schedule = (tenantId: string, change: JsonObject = {}): JsonObject =>
  rowOf('import_schedules', tenantId, change);

/** Inserts one row in a savepoint: 'accepted', or the SQLSTATE and the refusing constraint. */
async function refusedBy(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    // postgres.js names the constraint `constraint_name`.
    const { code, constraint_name } = e as {
      code?: unknown;
      constraint_name?: unknown;
    };
    return `${String(code ?? e)} ${String(constraint_name)}`;
  }
}

// jsonb prints `{"v": "…"}`: nine bytes around the value.
const json = (bytes: number): JsonObject => ({ v: 'x'.repeat(bytes - 9) });
const entries = (n: number): JsonValue[] =>
  Array.from({ length: n }, (_, i) => ({
    from: `column ${i}`,
    fieldId: newId(),
  }));

describe('tenant.import_schedules in the catalog', () => {
  it('F5-01 has the columns of the brief and a primary key that starts with tenant_id', async () => {
    const time = 'timestamp with time zone';
    // name, type, not null, default (null: none), in the order of the table.
    const columns: [string, string, boolean, string | null][] = [
      ['tenant_id', 'uuid', true, null],
      ['id', 'uuid', true, null],
      ['name', 'text', true, null],
      ['connection_id', 'uuid', true, null],
      ['connection_pin', 'text', true, null],
      ['operation', 'text', true, null],
      ['input', 'jsonb', true, "'{}'::jsonb"],
      ['rows', 'jsonb', true, null],
      ['mapping', 'jsonb', true, null],
      ['type_id', 'uuid', true, null],
      ['match_field_id', 'uuid', false, null],
      ['schedule', 'jsonb', true, null],
      ['owner_user_id', 'uuid', true, null],
      ['status', 'text', true, "'active'::text"],
      ['next_at', time, false, null],
      ['outbox_id', 'uuid', false, null],
      ['last_fired_at', time, false, null],
      ['last_import_id', 'uuid', false, null],
      ['last_code', 'text', false, null],
      ['manual_from', time, false, null],
      ['manual_count', 'integer', true, '0'],
      ['version', 'integer', true, '1'],
      ['created_at', time, true, 'now()'],
      ['updated_at', time, true, 'now()'],
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await withConn('migrator', target, async (c) => {
        const cols = await c.query<{
          name: string;
          type: string;
          nn: boolean;
          def: string | null;
        }>(
          `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
                  a.attnotnull as nn, pg_get_expr(d.adbin, d.adrelid) as def
             from pg_attribute a
             left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
            where a.attrelid = 'tenant.import_schedules'::regclass
              and a.attnum > 0 and not a.attisdropped
            order by a.attnum`,
        );
        const [key] = await c.query<{ def: string }>(
          `select pg_get_constraintdef(o.oid) as def from pg_constraint o
            where o.conrelid = 'tenant.import_schedules'::regclass and o.contype = 'p'`,
        );
        const [foreign] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_constraint o
            where o.conrelid = 'tenant.import_schedules'::regclass and o.contype = 'f'`,
        );
        return {
          columns: cols.map((r) => [r.name, r.type, r.nn, r.def]),
          key: key?.def,
          foreignKeys: foreign?.n,
        };
      });
      expect(got, id).toEqual({
        columns,
        key: 'PRIMARY KEY (tenant_id, id)',
        foreignKeys: 0,
      });
    }
  });

  it('F5-01 has row security forced', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ on: boolean; forced: boolean }>(
          `select relrowsecurity as on, relforcerowsecurity as forced from pg_class
            where oid = 'tenant.import_schedules'::regclass`,
        ),
      );
      expect(rows, id).toEqual([{ on: true, forced: true }]);
    }
  });

  it('F5-01 lets tenant A read, change, delete and add no row of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const row = schedule(b);
    const touch = (verb: string) =>
      `with x as (${verb} where tenant_id = $1::uuid returning 1) select count(*)::int as n from x`;
    const count =
      'select count(*)::int as n from tenant.import_schedules where tenant_id = $1::uuid';
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, b, async (c) => {
        const added = await refusedBy(c, 'import_schedules', row);
        const own = await countOrCode(c, count, [b]);
        await c.query(SET, [a]);
        const read = await countOrCode(c, count, [b]);
        const all = await countOrCode(c, 'select count(*)::int as n from tenant.import_schedules');
        const changed = await countOrCode(
          c,
          touch(`update tenant.import_schedules set status = 'paused'`),
          [b],
        );
        const deleted = await countOrCode(c, touch('delete from tenant.import_schedules'), [b]);
        const planted = await refusedBy(c, 'import_schedules', schedule(b));
        await c.query(SET, [b]);
        const after = await c.query<{ status: string }>(
          'select status from tenant.import_schedules where tenant_id = $1::uuid',
          [b],
        );
        return {
          added,
          own,
          read,
          all,
          changed,
          deleted,
          planted: planted.split(' ')[0],
          after,
        };
      });
      expect(got, id).toEqual({
        added: 'accepted',
        own: 1,
        read: 0,
        all: 0,
        changed: 0,
        deleted: 0,
        planted: DENIED,
        after: [{ status: 'active' }],
      });
    }
  });
});

const refusals: [string, string, JsonObject][] = [
  ['an empty name', 'name', { name: '' }],
  ['a name of 101 characters', 'name', { name: 'n'.repeat(101) }],
  ['an empty connection_pin', 'connection_pin', { connection_pin: '' }],
  ['a connection_pin of 65 characters', 'connection_pin', { connection_pin: 'p'.repeat(65) }],
  ['an input that is an array', 'input', { input: [1] }],
  ['an input that is a string', 'input', { input: 'a' }],
  ['an input of 16385 bytes', 'input', { input: json(16385) }],
  ['rows that are an array', 'rows', { rows: [] }],
  ['rows that are a string', 'rows', { rows: 'csv' }],
  ['an empty mapping', 'mapping', { mapping: [] }],
  ['a mapping of 101 entries', 'mapping', { mapping: entries(101) }],
  // Not the error of `jsonb_array_length`: the array test comes first.
  ['a mapping that is an object', 'mapping', { mapping: { from: 'a' } }],
  ['a mapping that is a string', 'mapping', { mapping: 'a' }],
  ['a mapping that is a number', 'mapping', { mapping: 1 }],
  ['a schedule that is an array', 'schedule', { schedule: [] }],
  ['a schedule that is a string', 'schedule', { schedule: 'day' }],
  ['an unknown status', 'status', { status: 'stopped' }],
  ['a last_code of 65 characters', 'last_code', { last_code: 'c'.repeat(65) }],
];

describe('the checks of tenant.import_schedules', () => {
  it.each(refusals)('F5-02 refuses %s', async (_what, column, change) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const refusal = await inTenant('client', target, tenant, (c) =>
        refusedBy(c, 'import_schedules', schedule(tenant, change)),
      );
      expect(refusal, id).toBe(`${CHECK} import_schedules_${column}_check`);
    }
  });

  it('F5-02 accepts each check at its bounds', async () => {
    const tenant = newTenantId();
    const bounds: JsonObject[] = [
      {
        name: 'n',
        connection_pin: 'p',
        mapping: entries(1),
        input: {},
        rows: {},
        schedule: {},
      },
      {
        name: 'é'.repeat(100),
        connection_pin: 'p'.repeat(64),
        mapping: entries(100),
        input: json(16384),
        rows: { format: 'csv' },
        status: 'paused',
        last_code: 'c'.repeat(64),
      },
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const change of bounds) {
          out.push(await refusedBy(c, 'import_schedules', schedule(tenant, change)));
        }
        return out;
      });
      expect(got, id).toEqual(bounds.map(() => 'accepted'));
    }
  });

  it('F5-02 has these eight checks and no other', async () => {
    const expected = [...new Set(refusals.map(([, column]) => `import_schedules_${column}_check`))];
    expect(expected).toHaveLength(8);
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o
            where o.conrelid = 'tenant.import_schedules'::regclass and o.contype = 'c'`,
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual([...expected].sort());
    }
  });
});

describe('tenant.imports with the columns of 0950', () => {
  const read = (c: SqlRunner, tenant: string) =>
    c.query('select schedule_id, match_field_id from tenant.imports where tenant_id = $1::uuid', [
      tenant,
    ]);

  it('F5-03 takes an insert without the new columns and leaves them null', async () => {
    const tenant = newTenantId();
    const row = rowOf('imports', tenant);
    expect(Object.keys(row)).not.toContain('schedule_id');
    expect(Object.keys(row)).not.toContain('match_field_id');
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => ({
        added: await refusedBy(c, 'imports', row),
        rows: await read(c, tenant),
      }));
      expect(got, id).toEqual({
        added: 'accepted',
        rows: [{ schedule_id: null, match_field_id: null }],
      });
    }
  });

  it('F5-03 keeps the schedule and the match field an import names', async () => {
    const tenant = newTenantId();
    const named = { schedule_id: newId(), match_field_id: newId() };
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => ({
        added: await refusedBy(c, 'imports', rowOf('imports', tenant, named)),
        rows: await read(c, tenant),
      }));
      expect(got, id).toEqual({ added: 'accepted', rows: [named] });
    }
  });

  it('F5-04 has the partial index imports_schedule_idx, valid, in every tenant database', async () => {
    const databases = tenantDatabases();
    expect(databases.length).toBeGreaterThan(0);
    for (const { id, target } of databases) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ valid: boolean; ready: boolean; def: string }>(
          `select i.indisvalid as valid, i.indisready as ready,
                  pg_get_indexdef(i.indexrelid) as def
             from pg_index i
             join pg_class x on x.oid = i.indexrelid
            where i.indrelid = 'tenant.imports'::regclass and x.relname = 'imports_schedule_idx'`,
        ),
      );
      expect(rows, id).toEqual([
        {
          valid: true,
          ready: true,
          def:
            'CREATE INDEX imports_schedule_idx ON tenant.imports USING btree ' +
            '(tenant_id, schedule_id, created_at DESC) WHERE (schedule_id IS NOT NULL)',
        },
      ]);
    }
  });
});

describe('the restore manifest', () => {
  it('F5-05 restores import_schedules with the configuration it names', () => {
    expect(TENANT_TABLES.import_schedules).toEqual({ restore: 'restore' });
    expect(TENANT_TABLES.imports).toEqual({ restore: 'restore' });
  });
});

describe('the source of a connector call after all migrations', () => {
  const SOURCES = [
    'test',
    'workflow',
    'datasource',
    'import',
    'script',
    'inbox',
    'integrations',
    'schedule',
  ];

  it('F5-06 takes each of the eight sources and refuses another', async () => {
    const tenant = newTenantId();
    const others = ['data_source', 'Import', ''];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, string> = {};
        for (const source of [...SOURCES, ...others]) {
          out[source] = await refusedBy(
            c,
            'connector_calls',
            rowOf('connector_calls', tenant, { source }),
          );
        }
        return out;
      });
      expect(got, id).toEqual({
        ...Object.fromEntries(SOURCES.map((s) => [s, 'accepted'])),
        ...Object.fromEntries(others.map((s) => [s, `${CHECK} connector_calls_source_check`])),
      });
    }
  });
});

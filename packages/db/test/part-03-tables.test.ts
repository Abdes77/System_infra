// T03S01: the seven side tables of part 03 (docs/design/part-03.md 3.1, migrations 0300 to 0305).
// Reads the catalog of every tenant database of the run (`pnpm test:split`: two of them), checks
// grants and row-level security on each table by plain SQL, and checks that every SECURITY
// DEFINER function in the schemas `tenant` and `tenant_fn` has a search_path that ends in pg_temp.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { tenantRows } from './tenant-rows.ts';

const DENIED = '42501';
const CHECK_VIOLATION = '23514';
const DBS = tenantDatabases();

/** [name, data_type, not null, default (null = none)] */
type Col = readonly [string, string, boolean, string | null];
interface Spec {
  columns: Col[];
  primaryKey: string[];
  /** Index name to the part of its definition after `USING btree`. */
  indexes: Record<string, string>;
  /** Check constraint name to its definition and a row override that must violate it. */
  checks: Record<string, readonly [definition: string, violation: JsonObject]>;
}

const UUID = 'uuid';
const TS = 'timestamp with time zone';

const SPECS: Record<string, Spec> = {
  record_versions: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['type_id', UUID, true, null],
      ['record_id', UUID, true, null],
      ['version', 'integer', true, null],
      ['action', 'text', true, null],
      ['changes', 'jsonb', true, "'{}'::jsonb"],
      ['base_version', 'integer', false, null],
      ['cause', 'jsonb', false, null],
      ['actor_user_id', UUID, false, null],
      ['actor_staff_id', UUID, false, null],
      ['command_id', UUID, false, null],
      ['at', TS, true, 'now()'],
    ],
    primaryKey: ['tenant_id', 'type_id', 'record_id', 'version'],
    indexes: {},
    checks: {
      record_versions_version_min: ['CHECK ((version >= 1))', { version: 0 }],
      record_versions_action_check: [
        `CHECK ((action = ANY (ARRAY['create'::text, 'update'::text, 'delete'::text])))`,
        { action: 'purge' },
      ],
      record_versions_changes_object: [
        `CHECK ((jsonb_typeof(changes) = 'object'::text))`,
        { changes: [] },
      ],
    },
  },
  record_links: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['from_type_id', UUID, true, null],
      ['from_record_id', UUID, true, null],
      ['field_id', UUID, true, null],
      ['to_record_id', UUID, true, null],
      ['created_at', TS, true, 'now()'],
    ],
    primaryKey: ['tenant_id', 'from_record_id', 'field_id', 'to_record_id'],
    indexes: { record_links_to_idx: '(tenant_id, to_record_id, field_id)' },
    checks: {},
  },
  record_unique_fields: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['field_id', UUID, true, null],
      ['type_id', UUID, true, null],
      ['state', 'text', true, null],
      ['duplicates', 'integer', true, '0'],
      ['sample', 'jsonb', true, "'[]'::jsonb"],
      ['cursor', UUID, false, null],
      ['started_at', TS, true, 'now()'],
      ['finished_at', TS, false, null],
    ],
    primaryKey: ['tenant_id', 'field_id'],
    indexes: {},
    checks: {
      record_unique_fields_state_check: [
        `CHECK ((state = ANY (ARRAY['building'::text, 'active'::text, 'failed'::text])))`,
        { state: 'done' },
      ],
    },
  },
  record_unique_keys: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['field_id', UUID, true, null],
      ['value_hash', 'text', true, null],
      ['type_id', UUID, true, null],
      ['record_id', UUID, true, null],
    ],
    primaryKey: ['tenant_id', 'field_id', 'value_hash'],
    indexes: { record_unique_keys_record_idx: '(tenant_id, record_id)' },
    checks: {},
  },
  record_counters: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['field_id', UUID, true, null],
      ['type_id', UUID, true, null],
      ['next_value', 'bigint', true, '1'],
    ],
    primaryKey: ['tenant_id', 'field_id'],
    indexes: {},
    checks: { record_counters_next_min: ['CHECK ((next_value >= 1))', { next_value: 0 }] },
  },
  command_log: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['command_id', UUID, true, null],
      ['actor_user_id', UUID, false, null],
      ['actor_staff_id', UUID, false, null],
      ['action', 'text', true, null],
      ['object_kind', 'text', true, null],
      ['object_id', 'text', true, null],
      ['result', 'jsonb', false, null],
      ['created_at', TS, true, 'now()'],
      ['actor_principal', 'text', false, null],
    ],
    primaryKey: ['tenant_id', 'command_id'],
    indexes: { command_log_created_idx: '(tenant_id, created_at)' },
    checks: {},
  },
  file_objects: {
    columns: [
      ['tenant_id', UUID, true, null],
      ['id', UUID, true, null],
      ['kind', 'text', true, null],
      ['name', 'text', true, null],
      ['content_type', 'text', true, null],
      ['size', 'bigint', true, null],
      ['sha256', 'text', false, null],
      ['status', 'text', true, null],
      ['scan_detail', 'text', false, null],
      ['scanned_at', TS, false, null],
      ['uploaded_by', UUID, false, null],
      ['type_id', UUID, false, null],
      ['record_id', UUID, false, null],
      ['field_id', UUID, false, null],
      ['attached_at', TS, false, null],
      ['detached_at', TS, false, null],
      ['created_at', TS, true, 'now()'],
      ['deleted_at', TS, false, null],
    ],
    primaryKey: ['tenant_id', 'id'],
    indexes: {
      file_objects_record_idx: '(tenant_id, record_id) WHERE (record_id IS NOT NULL)',
      file_objects_sweep_idx: '(tenant_id, status, created_at)',
    },
    checks: {
      file_objects_size_min: ['CHECK ((size >= 0))', { size: -1 }],
      file_objects_status_check: [
        `CHECK ((status = ANY (ARRAY['uploading'::text, 'scanning'::text, 'clean'::text, 'infected'::text, 'failed'::text])))`,
        { status: 'lost' },
      ],
    },
  },
};
const TABLES = Object.keys(SPECS);

/** Answers 'ok' or the SQLSTATE of `fn`, in one transaction that is always rolled back. */
async function attempt(
  role: 'client' | 'admin' | 'migrator',
  target: DbTarget,
  tenantId: string | null,
  fn: (conn: SqlRunner) => Promise<unknown>,
): Promise<string> {
  return withConn(role, target, async (conn) => {
    await conn.query('begin');
    if (tenantId !== null) {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    }
    const result = await fn(conn).then(
      () => 'ok',
      (e: { code?: string }) => e.code ?? String(e),
    );
    await conn.query('rollback');
    return result;
  });
}

/** Inserts the given columns only, so that column defaults apply to the others. */
const insertRow = (conn: SqlRunner, table: string, row: JsonObject) => {
  const cols = Object.keys(row)
    .map((c) => `"${c}"`)
    .join(', ');
  return conn.query(
    `insert into tenant.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::tenant.${table}, $1::jsonb)`,
    [JSON.stringify(row)],
  );
};

const factory = (table: string) => {
  const make = tenantRows[table];
  if (!make) throw new Error(`no row factory for ${table}`);
  return make;
};

describe.each(DBS.map((d) => [d.id, d] as const))(
  'part 03 side tables (database %s)',
  (_id, db) => {
    it.each(TABLES)(
      '%s: columns, primary key, indexes and checks are those of design 3.1',
      async (table) => {
        const spec = SPECS[table] as Spec;
        await withConn('migrator', db.target, async (conn) => {
          const cols = await conn.query(
            `select column_name::text as name, data_type::text as type, is_nullable = 'NO' as not_null,
                column_default::text as dflt
           from information_schema.columns
          where table_schema = 'tenant' and table_name = $1 order by ordinal_position`,
            [table],
          );
          expect(
            cols.map((c) => [c.name, c.type, c.not_null, c.dflt]),
            table,
          ).toEqual(spec.columns.map((c) => [...c]));

          const pk = await conn.query(
            `select pg_get_constraintdef(oid) as def from pg_constraint
          where conrelid = $1::regclass and contype = 'p'`,
            [`tenant.${table}`],
          );
          expect(pk.map((r) => r.def)).toEqual([`PRIMARY KEY (${spec.primaryKey.join(', ')})`]);

          const idx = await conn.query(
            `select c.relname::text as name, pg_get_indexdef(i.indexrelid) as def
           from pg_index i join pg_class c on c.oid = i.indexrelid
          where i.indrelid = $1::regclass and not i.indisprimary order by 1`,
            [`tenant.${table}`],
          );
          const expectedIdx = Object.entries(spec.indexes)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, rest]) => [
              name,
              `CREATE INDEX ${name} ON tenant.${table} USING btree ${rest}`,
            ]);
          expect(idx.map((r) => [r.name, r.def])).toEqual(expectedIdx);

          // The whole definition, so a check that allows more than design 3.1 says fails here.
          const checks = await conn.query(
            `select conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint
          where conrelid = $1::regclass and contype = 'c' order by 1`,
            [`tenant.${table}`],
          );
          expect(checks.map((r) => [r.name, r.def])).toEqual(
            Object.entries(spec.checks)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, [definition]]) => [name, definition]),
          );
        });
      },
    );

    it.each(TABLES)(
      '%s: every check constraint refuses a row that breaks it, a good row passes',
      async (table) => {
        const spec = SPECS[table] as Spec;
        const tenantId = newTenantId();
        const good = factory(table)(tenantId).row;
        expect(
          await attempt('migrator', db.target, tenantId, (c) => insertRow(c, table, good)),
        ).toBe('ok');
        for (const [name, [, override]] of Object.entries(spec.checks)) {
          const state = await attempt('migrator', db.target, tenantId, (c) =>
            insertRow(c, table, { ...good, ...override }),
          );
          expect(state, name).toBe(CHECK_VIOLATION);
        }
      },
    );

    it.each(TABLES)(
      '%s: row-level security is forced, one policy, no foreign key, no trigger',
      async (table) => {
        await withConn('migrator', db.target, async (conn) => {
          const [t] = await conn.query(
            `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
                (select count(*)::int from pg_constraint k where k.conrelid = c.oid and k.contype = 'f') as fks,
                (select count(*)::int from pg_constraint k where k.confrelid = c.oid and k.contype = 'f') as referenced,
                (select count(*)::int from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal) as triggers
           from pg_class c where c.oid = $1::regclass`,
            [`tenant.${table}`],
          );
          expect(t).toEqual({
            rls: true,
            forced: true,
            policies: 1,
            fks: 0,
            referenced: 0,
            triggers: 0,
          });
        });
      },
    );

    it('no foreign key points from or to any of the seven tables', async () => {
      await withConn('migrator', db.target, async (conn) => {
        const rows = await conn.query(
          `select conname::text as name from pg_constraint
          where contype = 'f' and (conrelid = any($1::regclass[]) or confrelid = any($1::regclass[]))`,
          [`{${TABLES.map((t) => `tenant.${t}`).join(',')}}`],
        );
        expect(rows).toEqual([]);
      });
    });

    it.each(['client', 'admin'] as const)(
      '%s: record_versions is append-only, file_objects cannot be deleted',
      async (role) => {
        const tenantId = newTenantId();
        const version = factory('record_versions')(tenantId).row;
        const file = factory('file_objects')(tenantId).row;
        // Allowed verbs work, so the refusals below are about the verb and not about the setup.
        expect(
          await attempt(role, db.target, tenantId, async (c) => {
            await insertRow(c, 'record_versions', version);
            await c.query('select * from tenant.record_versions');
            await insertRow(c, 'file_objects', file);
            await c.query(`update tenant.file_objects set status = 'scanning'`);
          }),
        ).toBe('ok');
        expect(
          await attempt(role, db.target, tenantId, (c) =>
            c.query(`update tenant.record_versions set version = version`),
          ),
        ).toBe(DENIED);
        expect(
          await attempt(role, db.target, tenantId, (c) =>
            c.query('delete from tenant.record_versions'),
          ),
        ).toBe(DENIED);
        expect(
          await attempt(role, db.target, tenantId, (c) =>
            c.query('delete from tenant.file_objects'),
          ),
        ).toBe(DENIED);
        // The other five tables keep all four verbs.
        for (const table of [
          'record_links',
          'record_unique_fields',
          'record_unique_keys',
          'record_counters',
          'command_log',
        ]) {
          const row = factory(table)(tenantId).row;
          expect(
            await attempt(role, db.target, tenantId, async (c) => {
              await insertRow(c, table, row);
              await c.query(`update tenant.${table} set tenant_id = tenant_id`);
              await c.query(`delete from tenant.${table}`);
            }),
            table,
          ).toBe('ok');
        }
      },
    );

    it.each(TABLES.flatMap((t) => (['client', 'admin'] as const).map((r) => [t, r] as const)))(
      '%s as %s: sees no row of another tenant and cannot insert one',
      async (table, role) => {
        const a = newTenantId();
        const b = newTenantId();
        const rowB = factory(table)(b).row;
        const rowA = factory(table)(a).row;
        // A row of B exists (written as the owner, whose rows RLS binds too) ...
        await withConn('migrator', db.target, async (conn) => {
          await conn.query('begin');
          await conn.query(`select set_config('app.tenant_id', $1, true)`, [b]);
          await insertRow(conn, table, rowB);
          // ... and tenant A set, the app role finds nothing, whatever it asks for.
          await conn.query('commit');
        });
        try {
          await withConn(role, db.target, async (conn) => {
            await conn.query('begin');
            await conn.query(`select set_config('app.tenant_id', $1, true)`, [a]);
            const own = await conn.query(`select count(*)::int as n from tenant.${table}`);
            expect(own).toEqual([{ n: 0 }]);
            const other = await conn.query(
              `select count(*)::int as n from tenant.${table} where tenant_id = $1`,
              [b],
            );
            expect(other).toEqual([{ n: 0 }]);
            await conn.query('rollback');
          });
          expect(await attempt(role, db.target, a, (c) => insertRow(c, table, rowB))).toBe(DENIED);
          expect(await attempt(role, db.target, a, (c) => insertRow(c, table, rowA))).toBe('ok');
        } finally {
          await withConn('migrator', db.target, async (conn) => {
            await conn.query('begin');
            await conn.query(`select set_config('app.tenant_id', $1, true)`, [b]);
            await conn.query(`delete from tenant.${table}`);
            await conn.query('commit');
          });
        }
      },
    );

    it('tenant_fn.purge_tenant removes the rows of all seven tables', async () => {
      const tenantId = newTenantId();
      const other = newTenantId();
      await withConn('migrator', db.target, async (conn) => {
        await conn.query('begin');
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        for (const table of TABLES) await insertRow(conn, table, factory(table)(other).row);
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        for (const table of TABLES) await insertRow(conn, table, factory(table)(tenantId).row);
        await conn.query('select tenant_fn.purge_tenant($1)', [tenantId]);
        for (const table of TABLES) {
          const rows = await conn.query(`select count(*)::int as n from tenant.${table}`);
          expect(rows, table).toEqual([{ n: 0 }]);
        }
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        for (const table of TABLES) {
          const rows = await conn.query(`select count(*)::int as n from tenant.${table}`);
          expect(rows, table).toEqual([{ n: 1 }]);
        }
        await conn.query('rollback');
      });
    });

    it('every SECURITY DEFINER function in tenant and tenant_fn has a search_path that ends in pg_temp', async () => {
      await withConn('migrator', db.target, async (conn) => {
        const fns = await conn.query(
          `select n.nspname::text || '.' || p.proname::text as name,
                (select substring(s from '^search_path=(.*)$') from unnest(p.proconfig) s
                  where s like 'search_path=%') as search_path
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname in ('tenant', 'tenant_fn') and p.prosecdef order by 1`,
        );
        expect(fns.map((f) => f.name)).toContain('tenant_fn.purge_tenant');
        for (const f of fns) {
          const path = String(f.search_path ?? '')
            .split(',')
            .map((s) => s.trim());
          expect(path.at(-1), `${f.name} search_path "${String(f.search_path)}"`).toBe('pg_temp');
        }
      });
    });
  },
);

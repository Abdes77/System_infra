// The tables of computed fields, of rollup links and of counters per scope (part 7, migrations
// 0740, 0741 and 0742; docs/design/part-07.md 3.3) as the client roles see them: the columns, primary keys and indexes
// of design 3.3, the state check, forced row-level security without foreign key or trigger, a row
// of the factory accepted, another tenant's rows neither seen nor written.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK_VIOLATION = '23514';
const NAME = 'computed_fields';
const tenant = newTenantId();
const other = newTenantId();
afterAll(async () => {
  await purgeTenant(tenant);
  await purgeTenant(other);
});

/** Runs `fn` as `role` with the tenant set, in a transaction that is rolled back. */
async function asRole<T>(
  role: DbRole,
  fn: (c: SqlRunner) => Promise<T>,
  tenantId: string = tenant,
): Promise<T[]> {
  const out: T[] = [];
  for (const { target } of tenantDatabases()) {
    out.push(
      await withConn(role, target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const r = await fn(c);
        await c.query('rollback');
        return r;
      }),
    );
  }
  return out;
}
const asClient = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T[]> => asRole('client', fn);

/** The SQLSTATE an insert fails with, or 'accepted'; the transaction stays usable. */
async function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  await c.query('savepoint attempt');
  try {
    const { text, params } = insertSql(table, row);
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

const base = (over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[NAME]?.(tenant).row ?? {}),
  ...over,
});

const TS = 'timestamp with time zone';
/** [name, data_type, not null, default (null = none)] in the order of design 3.3. */
const COLUMNS: [string, string, boolean, string | null][] = [
  ['tenant_id', 'uuid', true, null],
  ['field_id', 'uuid', true, null],
  ['type_id', 'uuid', true, null],
  ['formula_hash', 'text', true, null],
  ['state', 'text', true, null],
  ['cursor', 'uuid', false, null],
  ['done', 'bigint', true, '0'],
  ['total', 'bigint', false, null],
  ['error', 'text', false, null],
  ['started_at', TS, true, 'now()'],
  ['finished_at', TS, false, null],
];

describe('the table of computed fields', () => {
  it('has the columns, the primary key and the state check of design 3.3', async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('migrator', target, async (c) => {
        const cols = await c.query(
          `select column_name::text as name, data_type::text as type,
                  is_nullable = 'NO' as not_null, column_default::text as dflt
             from information_schema.columns
            where table_schema = 'tenant' and table_name = $1 order by ordinal_position`,
          [NAME],
        );
        expect(cols.map((r) => [r.name, r.type, r.not_null, r.dflt])).toEqual(COLUMNS);
        const pk = await c.query(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'p'`,
          [`tenant.${NAME}`],
        );
        expect(pk.map((r) => r.def)).toEqual(['PRIMARY KEY (tenant_id, field_id)']);
        const checks = await c.query(
          `select conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'c' order by 1`,
          [`tenant.${NAME}`],
        );
        expect(checks.map((r) => [r.name, r.def])).toEqual([
          [
            'computed_fields_state_check',
            `CHECK ((state = ANY (ARRAY['filling'::text, 'ready'::text, 'failed'::text])))`,
          ],
        ]);
        const idx = await c.query(
          `select count(*)::int as n from pg_index where indrelid = $1::regclass
              and not indisprimary`,
          [`tenant.${NAME}`],
        );
        expect(idx[0]?.n).toBe(0);
      });
    }
  });

  it('forces row-level security with one policy, no foreign key and no trigger', async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('migrator', target, async (c) => {
        const [t] = await c.query(
          `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
              (select count(*)::int from pg_constraint k
                where (k.conrelid = c.oid or k.confrelid = c.oid) and k.contype = 'f') as fks,
              (select count(*)::int from pg_trigger g
                where g.tgrelid = c.oid and not g.tgisinternal) as triggers
             from pg_class c where c.oid = $1::regclass`,
          [`tenant.${NAME}`],
        );
        expect(t).toEqual({ rls: true, forced: true, policies: 1, fks: 0, triggers: 0 });
      });
    }
  });

  it('takes the row of its factory, with the defaults of design 3.3', async () => {
    for (const r of await asClient(async (c) => {
      expect(await tryInsert(c, NAME, base())).toBe('accepted');
      return (
        await c.query(
          `select count(*)::int as n, min(done)::int as done, bool_and(started_at is not null) as started
             from ${tbl(NAME)}`,
        )
      )[0];
    })) {
      expect(r).toEqual({ n: 1, done: 0, started: true });
    }
  });

  it.each(['filling', 'ready', 'failed'])('accepts the state %s', async (state) => {
    const codes = await asClient((c) => tryInsert(c, NAME, base({ state })));
    expect(codes).toEqual(codes.map(() => 'accepted'));
  });

  it.each(['building', 'active', 'Ready', ''])('refuses the state %j', async (state) => {
    const codes = await asClient((c) => tryInsert(c, NAME, base({ state })));
    expect(codes).toEqual(codes.map(() => CHECK_VIOLATION));
  });

  it('refuses a second row for the same field of the same tenant', async () => {
    const out = await asClient(async (c) => {
      const row = base();
      return [await tryInsert(c, NAME, row), await tryInsert(c, NAME, { ...row, state: 'ready' })];
    });
    for (const r of out) expect(r).toEqual(['accepted', '23505']);
  });

  it('lets the client role change and delete a row', async () => {
    const out = await asClient(async (c) => {
      const row = base();
      await tryInsert(c, NAME, row);
      const upd = await countOrCode(
        c,
        `with u as (update ${tbl(NAME)} set state = 'ready', done = 5, finished_at = now()
                     where field_id = $1 returning 1) select count(*)::int as n from u`,
        [row.field_id],
      );
      const del = await countOrCode(
        c,
        `with d as (delete from ${tbl(NAME)} where field_id = $1 returning 1)
         select count(*)::int as n from d`,
        [row.field_id],
      );
      return [upd, del];
    });
    for (const r of out) expect(r).toEqual([1, 1]);
  });

  it('a row of another tenant is neither seen nor inserted', async () => {
    for (const { target } of tenantDatabases()) {
      const row = tenantRows[NAME]?.(other).row ?? {};
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        expect(await tryInsert(c, NAME, row)).toBe('accepted');
        await c.query('commit');
      });
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const seen = await countOrCode(
          c,
          `select count(*)::int as n from ${tbl(NAME)} where field_id = $1`,
          [row.field_id],
        );
        expect(seen).toBe(0);
        expect(await tryInsert(c, NAME, { ...base(), tenant_id: other })).toBe(DENIED);
        await c.query('rollback');
      });
    }
  });
});

const LINKS = 'formula_links';
const link = (over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[LINKS]?.(tenant).row ?? {}),
  ...over,
});

describe('the table of rollup links', () => {
  it('has the columns, the primary key and the target index of design 3.3', async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('migrator', target, async (c) => {
        const cols = await c.query(
          `select column_name::text as name, data_type::text as type,
                  is_nullable = 'NO' as not_null, column_default::text as dflt
             from information_schema.columns
            where table_schema = 'tenant' and table_name = $1 order by ordinal_position`,
          [LINKS],
        );
        expect(cols.map((r) => [r.name, r.type, r.not_null, r.dflt])).toEqual([
          ['tenant_id', 'uuid', true, null],
          ['field_id', 'uuid', true, null],
          ['source_record_id', 'uuid', true, null],
          ['target_record_id', 'uuid', true, null],
        ]);
        const pk = await c.query(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'p'`,
          [`tenant.${LINKS}`],
        );
        expect(pk.map((r) => r.def)).toEqual([
          'PRIMARY KEY (tenant_id, field_id, source_record_id)',
        ]);
        const checks = await c.query(
          `select count(*)::int as n from pg_constraint
            where conrelid = $1::regclass and contype = 'c'`,
          [`tenant.${LINKS}`],
        );
        expect(checks[0]?.n).toBe(0);
        const idx = await c.query(
          `select i.relname::text as name, pg_get_indexdef(x.indexrelid) as def
             from pg_index x join pg_class i on i.oid = x.indexrelid
            where x.indrelid = $1::regclass and not x.indisprimary order by 1`,
          [`tenant.${LINKS}`],
        );
        expect(idx.map((r) => r.name)).toEqual(['formula_links_target_idx']);
        expect(String(idx[0]?.def)).toContain('(tenant_id, field_id, target_record_id)');
      });
    }
  });

  it('forces row-level security with one policy, no foreign key and no trigger', async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('migrator', target, async (c) => {
        const [t] = await c.query(
          `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
              (select count(*)::int from pg_constraint k
                where (k.conrelid = c.oid or k.confrelid = c.oid) and k.contype = 'f') as fks,
              (select count(*)::int from pg_trigger g
                where g.tgrelid = c.oid and not g.tgisinternal) as triggers
             from pg_class c where c.oid = $1::regclass`,
          [`tenant.${LINKS}`],
        );
        expect(t).toEqual({ rls: true, forced: true, policies: 1, fks: 0, triggers: 0 });
      });
    }
  });

  it('takes the row of its factory', async () => {
    for (const n of await asClient(async (c) => {
      expect(await tryInsert(c, LINKS, link())).toBe('accepted');
      return (await c.query(`select count(*)::int as n from ${tbl(LINKS)}`))[0]?.n;
    })) {
      expect(n).toBe(1);
    }
  });

  it('refuses a second row for the same field and source; takes another field or source', async () => {
    const out = await asClient(async (c) => {
      const row = link();
      return [
        await tryInsert(c, LINKS, row),
        await tryInsert(c, LINKS, { ...row, target_record_id: newId() }),
        await tryInsert(c, LINKS, { ...row, field_id: newId() }),
        await tryInsert(c, LINKS, { ...row, source_record_id: newId() }),
      ];
    });
    for (const r of out) expect(r).toEqual(['accepted', '23505', 'accepted', 'accepted']);
  });

  it.each(['field_id', 'source_record_id', 'target_record_id'])(
    'refuses a row without %s',
    async (column) => {
      const codes = await asClient((c) => tryInsert(c, LINKS, link({ [column]: null })));
      expect(codes).toEqual(codes.map(() => '23502'));
    },
  );

  it('lets the client role repoint and delete a row', async () => {
    const out = await asClient(async (c) => {
      const row = link();
      await tryInsert(c, LINKS, row);
      const upd = await countOrCode(
        c,
        `with u as (update ${tbl(LINKS)} set target_record_id = $2
                     where field_id = $1 returning 1) select count(*)::int as n from u`,
        [row.field_id, newId()],
      );
      const del = await countOrCode(
        c,
        `with d as (delete from ${tbl(LINKS)} where field_id = $1 returning 1)
         select count(*)::int as n from d`,
        [row.field_id],
      );
      return [upd, del];
    });
    for (const r of out) expect(r).toEqual([1, 1]);
  });

  it('a row of another tenant is neither seen nor inserted', async () => {
    for (const { target } of tenantDatabases()) {
      const row = tenantRows[LINKS]?.(other).row ?? {};
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        expect(await tryInsert(c, LINKS, row)).toBe('accepted');
        await c.query('commit');
      });
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const seen = await countOrCode(
          c,
          `select count(*)::int as n from ${tbl(LINKS)} where field_id = $1`,
          [row.field_id],
        );
        expect(seen).toBe(0);
        expect(await tryInsert(c, LINKS, { ...link(), tenant_id: other })).toBe(DENIED);
        await c.query('rollback');
      });
    }
  });
});

const SCOPES = 'record_counter_scopes';
const scoped = (over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[SCOPES]?.(tenant).row ?? {}),
  ...over,
});

describe('the table of counters per scope (migration 0742)', () => {
  it('has the columns, the primary key and the two checks of design 3.3, no other index', async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('migrator', target, async (c) => {
        const cols = await c.query(
          `select column_name::text as name, data_type::text as type,
                  is_nullable = 'NO' as not_null, column_default::text as dflt
             from information_schema.columns
            where table_schema = 'tenant' and table_name = $1 order by ordinal_position`,
          [SCOPES],
        );
        expect(cols.map((r) => [r.name, r.type, r.not_null, r.dflt])).toEqual([
          ['tenant_id', 'uuid', true, null],
          ['field_id', 'uuid', true, null],
          ['scope', 'text', true, null],
          ['type_id', 'uuid', true, null],
          ['next_value', 'bigint', true, '1'],
        ]);
        const pk = await c.query(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'p'`,
          [`tenant.${SCOPES}`],
        );
        expect(pk.map((r) => r.def)).toEqual(['PRIMARY KEY (tenant_id, field_id, scope)']);
        const checks = await c.query(
          `select conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass and contype = 'c' order by 1`,
          [`tenant.${SCOPES}`],
        );
        expect(checks.map((r) => [r.name, r.def])).toEqual([
          ['record_counter_scopes_next_min', 'CHECK ((next_value >= 1))'],
          ['record_counter_scopes_scope_max', 'CHECK ((char_length(scope) <= 120))'],
        ]);
        const idx = await c.query(
          `select count(*)::int as n from pg_index where indrelid = $1::regclass
              and not indisprimary`,
          [`tenant.${SCOPES}`],
        );
        expect(idx[0]?.n).toBe(0);
      });
    }
  });

  it('forces row-level security with one policy, no foreign key and no trigger', async () => {
    for (const { target } of tenantDatabases()) {
      await withConn('migrator', target, async (c) => {
        const [t] = await c.query(
          `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
              (select count(*)::int from pg_constraint k
                where (k.conrelid = c.oid or k.confrelid = c.oid) and k.contype = 'f') as fks,
              (select count(*)::int from pg_trigger g
                where g.tgrelid = c.oid and not g.tgisinternal) as triggers
             from pg_class c where c.oid = $1::regclass`,
          [`tenant.${SCOPES}`],
        );
        expect(t).toEqual({ rls: true, forced: true, policies: 1, fks: 0, triggers: 0 });
      });
    }
  });

  it('takes the row of its factory, with next_value 1 by default', async () => {
    for (const r of await asClient(async (c) => {
      expect(await tryInsert(c, SCOPES, scoped())).toBe('accepted');
      return (
        await c.query(`select count(*)::int as n, min(next_value)::int as next from ${tbl(SCOPES)}`)
      )[0];
    })) {
      expect(r).toEqual({ n: 1, next: 1 });
    }
  });

  it('refuses a second row for the same field and scope; takes another scope or field', async () => {
    const out = await asClient(async (c) => {
      const row = scoped();
      return [
        await tryInsert(c, SCOPES, row),
        await tryInsert(c, SCOPES, { ...row, type_id: newId() }),
        await tryInsert(c, SCOPES, { ...row, scope: '2027|' }),
        await tryInsert(c, SCOPES, { ...row, field_id: newId() }),
      ];
    });
    for (const r of out) expect(r).toEqual(['accepted', '23505', 'accepted', 'accepted']);
  });

  it('takes a scope of 120 characters and the empty scope; refuses 121 characters', async () => {
    const out = await asClient(async (c) => [
      await tryInsert(c, SCOPES, scoped({ scope: 'x'.repeat(120) })),
      await tryInsert(c, SCOPES, scoped({ scope: '' })),
      await tryInsert(c, SCOPES, scoped({ scope: 'x'.repeat(121) })),
    ]);
    for (const r of out) expect(r).toEqual(['accepted', 'accepted', CHECK_VIOLATION]);
  });

  it.each([0, -1])('refuses next_value %d', async (next) => {
    const codes = await asClient((c) => tryInsert(c, SCOPES, scoped({ next_value: next })));
    expect(codes).toEqual(codes.map(() => CHECK_VIOLATION));
  });

  it.each(['field_id', 'scope', 'type_id'])('refuses a row without %s', async (column) => {
    const codes = await asClient((c) => tryInsert(c, SCOPES, scoped({ [column]: null })));
    expect(codes).toEqual(codes.map(() => '23502'));
  });

  it('lets the client role count on and delete a row', async () => {
    const out = await asClient(async (c) => {
      const row = scoped();
      await tryInsert(c, SCOPES, row);
      const upd = await countOrCode(
        c,
        `with u as (update ${tbl(SCOPES)} set next_value = next_value + 1
                     where field_id = $1 returning 1) select count(*)::int as n from u`,
        [row.field_id],
      );
      const del = await countOrCode(
        c,
        `with d as (delete from ${tbl(SCOPES)} where field_id = $1 returning 1)
         select count(*)::int as n from d`,
        [row.field_id],
      );
      return [upd, del];
    });
    for (const r of out) expect(r).toEqual([1, 1]);
  });

  it('a row of another tenant is neither seen nor inserted', async () => {
    for (const { target } of tenantDatabases()) {
      const row = tenantRows[SCOPES]?.(other).row ?? {};
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        expect(await tryInsert(c, SCOPES, row)).toBe('accepted');
        await c.query('commit');
      });
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const seen = await countOrCode(
          c,
          `select count(*)::int as n from ${tbl(SCOPES)} where field_id = $1`,
          [row.field_id],
        );
        expect(seen).toBe(0);
        expect(await tryInsert(c, SCOPES, { ...scoped(), tenant_id: other })).toBe(DENIED);
        await c.query('rollback');
      });
    }
  });
});

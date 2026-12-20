// T02BS02: `tenant.records_v2` and `tenant.record_index_v2` are twins of `tenant.records` and
// `tenant.record_index` (docs/design/part-02.md 2.14, section 3, `0251`, `0252`; records.md §1.1,
// §1.3): column by column, constraint by constraint, index by index. Runs in every tenant database.
import { describe, expect, it } from 'vitest';
import { tenantDatabases, withConn } from '../src/testing.ts';

type Column = {
  name: string;
  type: string;
  collation: string | null;
  notnull: boolean;
  default: string | null;
};
type Constraint = { name: string; kind: string; def: string };
type Index = { name: string; def: string; parts: number };

const COLUMNS = `
  select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
         (select co.collname::text from pg_collation co
           where co.oid = a.attcollation and a.attcollation <> t.typcollation) as collation,
         a.attnotnull as notnull, pg_get_expr(d.adbin, d.adrelid) as default
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_type t on t.oid = a.atttypid
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where n.nspname = 'tenant' and c.relname = $1 and a.attnum > 0 and not a.attisdropped
   order by a.attnum`;
const CONSTRAINTS = `
  select k.conname::text as name, k.contype::text as kind, pg_get_constraintdef(k.oid) as def
    from pg_constraint k join pg_class c on c.oid = k.conrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relname = $1 order by k.conname`;
const INDEXES = `
  select ic.relname::text as name, pg_get_indexdef(i.indexrelid) as def,
         (select count(*)::int from pg_inherits h where h.inhparent = i.indexrelid) as parts
    from pg_index i join pg_class ic on ic.oid = i.indexrelid
    join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relname = $1 and not i.indisprimary order by ic.relname`;

// `CREATE [UNIQUE] INDEX name ON [ONLY] tenant.table USING btree (...) WHERE ...`: the part that
// says which columns, collations and rows the index holds, and before it whether it is unique.
const shape = (def: string): string =>
  (def.startsWith('CREATE UNIQUE INDEX ') ? 'UNIQUE' : '') + def.slice(def.indexOf(' USING '));
const owner = (def: string): string => def.replace('owner_id)', 'owner_id, id)');

describe.each(tenantDatabases())('split record tables in tenant database $id', ({ target }) => {
  const catalog = <T>(text: string, table: string) =>
    withConn('migrator', target, (c) => c.query(text, [table]) as Promise<T[]>);

  it('has the columns of records, then data_long jsonb not null default {} (name, type, collation, nullability, default)', async () => {
    const [old, split] = [
      await catalog<Column>(COLUMNS, 'records'),
      await catalog<Column>(COLUMNS, 'records_v2'),
    ];
    expect(old).toHaveLength(11);
    expect(split).toEqual([
      ...old,
      {
        name: 'data_long',
        type: 'jsonb',
        collation: null,
        notnull: true,
        default: "'{}'::jsonb",
      },
    ]);
    expect(old.at(-1)).toEqual({ ...split[10], name: 'data' });
  });

  it('has exactly the columns of record_index (name, type, collation, nullability, default)', async () => {
    const [old, split] = [
      await catalog<Column>(COLUMNS, 'record_index'),
      await catalog<Column>(COLUMNS, 'record_index_v2'),
    ];
    expect(old).toHaveLength(9);
    expect(split).toEqual(old);
    expect(old.find((c) => c.name === 'v_text')?.collation).toBe('C');
  });

  it('has the check constraints and the primary key of records by definition, and one more for data_long', async () => {
    const [old, split] = [
      await catalog<Constraint>(CONSTRAINTS, 'records'),
      await catalog<Constraint>(CONSTRAINTS, 'records_v2'),
    ];
    expect(old.map((k) => k.kind).sort()).toEqual(['c', 'c', 'p']);
    const renamed = (k: Constraint) => ({ ...k, name: k.name.replace(/^records_/, 'records_v2_') });
    const long: Constraint = {
      name: 'records_v2_data_long_object',
      kind: 'c',
      def: "CHECK ((jsonb_typeof(data_long) = 'object'::text))",
    };
    expect(split.filter((k) => k.kind === 'c')).toEqual(
      [...old.filter((k) => k.kind === 'c').map(renamed), long].sort((a, b) =>
        a.name < b.name ? -1 : 1,
      ),
    );
    expect(split.filter((k) => k.kind === 'p').map((k) => k.def)).toEqual(
      old.filter((k) => k.kind === 'p').map((k) => k.def),
    );
    expect(split.map((k) => k.kind).sort()).toEqual(['c', 'c', 'c', 'p']);
  });

  it('has the constraints of record_index by definition', async () => {
    const [old, split] = [
      await catalog<Constraint>(CONSTRAINTS, 'record_index'),
      await catalog<Constraint>(CONSTRAINTS, 'record_index_v2'),
    ];
    expect(old.map((k) => k.kind)).toEqual(['p']);
    expect(split.map((k) => [k.kind, k.def])).toEqual(old.map((k) => [k.kind, k.def]));
  });

  it('gives every index of records its twin (same columns and predicate; the owner index gains id), and has the three named indexes', async () => {
    const [old, split] = [
      await catalog<Index>(INDEXES, 'records'),
      await catalog<Index>(INDEXES, 'records_v2'),
    ];
    expect(old.map((i) => i.name)).toEqual(['records_owner_idx', 'records_type_idx']);
    expect(split.map((i) => i.name)).toEqual(
      expect.arrayContaining([
        'records_v2_type_idx',
        'records_v2_owner_idx',
        'records_v2_created_idx',
      ]),
    );
    const byName = new Map(split.map((i) => [i.name, i]));
    for (const index of old) {
      const twin = byName.get(index.name.replace(/^records_/, 'records_v2_'));
      const want = index.name.includes('owner') ? owner(shape(index.def)) : shape(index.def);
      expect(twin && shape(twin.def), index.name).toBe(want);
    }
    expect(shape(byName.get('records_v2_created_idx')?.def ?? '')).toBe(
      ' USING btree (tenant_id, type_id, created_at, id) WHERE (deleted_at IS NULL)',
    );
    // Nothing else: the three, and every one of them is on all 32 parts.
    expect(split.map((i) => i.name).sort()).toEqual([
      'records_v2_created_idx',
      'records_v2_owner_idx',
      'records_v2_type_idx',
    ]);
    expect(split.map((i) => i.parts)).toEqual([32, 32, 32]);
  });

  it('gives every index of record_index its twin record_index_v2_v_<col>_idx (same columns, collation and predicate)', async () => {
    const [old, split] = [
      await catalog<Index>(INDEXES, 'record_index'),
      await catalog<Index>(INDEXES, 'record_index_v2'),
    ];
    expect(old.map((i) => i.name)).toEqual([
      'record_index_v_date_idx',
      'record_index_v_id_idx',
      'record_index_v_num_idx',
      'record_index_v_text_idx',
      'record_index_v_time_idx',
    ]);
    expect(split.map((i) => i.name)).toEqual(
      old.map((i) => i.name.replace(/^record_index_/, 'record_index_v2_')),
    );
    expect(split.map((i) => shape(i.def))).toEqual(old.map((i) => shape(i.def)));
    expect(split.map((i) => i.parts)).toEqual([32, 32, 32, 32, 32]);
  });

  it('has the primary key of record_index_v2 on (tenant_id, type_id, record_id, field_id)', async () => {
    const rows = await withConn('migrator', target, (c) =>
      c.query<{ cols: string }>(
        `select (select string_agg(a.attname::text, ', ' order by k.ord)
                   from unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
                   join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols
           from pg_index i join pg_class c on c.oid = i.indrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relname in ('record_index_v2', 'records_v2')
            and i.indisprimary order by c.relname`,
      ),
    );
    expect(rows.map((r) => r.cols)).toEqual([
      'tenant_id, type_id, record_id, field_id',
      'tenant_id, id',
    ]);
  });
});

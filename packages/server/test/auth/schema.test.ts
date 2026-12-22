// The tables of schema `auth` (docs/contracts/tenancy.md §1.3): the Drizzle definitions describe
// the real tables of the migration.
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import * as drizzleAuth from '../../../db/src/schema/auth.ts';
import { sql } from './support.ts';

const CATALOG = `
  select c.relname::text as name,
         (select json_agg(json_build_array(a.attname, format_type(a.atttypid, a.atttypmod),
                                           a.attnotnull, a.atthasdef) order by a.attname)
            from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)::text as columns,
         (select string_agg(a.attname::text, ',' order by k.pos)
            from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
            join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
           where i.indrelid = c.oid and i.indisprimary) as key,
         coalesce((select string_agg(x.relname::text, ',' order by x.relname)
                     from pg_index i join pg_class x on x.oid = i.indexrelid
                    where i.indrelid = c.oid and not i.indisprimary and not i.indisunique), '')
           as indexes,
         coalesce((select string_agg(a.attname || '>' || r.relname, ',' order by a.attname)
                     from pg_constraint o
                     join pg_attribute a on a.attrelid = o.conrelid and a.attnum = o.conkey[1]
                     join pg_class r on r.oid = o.confrelid
                    where o.conrelid = c.oid and o.contype = 'f'), '') as refs
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'auth' and c.relkind in ('r', 'p')`;

const defined = Object.values(drizzleAuth)
  .filter((t): t is PgTable => is(t, PgTable))
  .map((t) => getTableConfig(t));

describe('the Drizzle definitions of packages/db/src/schema/auth.ts', () => {
  it('cover the tables of the client instance, all in schema auth', () => {
    expect(defined.map((t) => t.name).sort()).toEqual([
      'account',
      'invitation',
      'member',
      'organization',
      'passkey',
      'session',
      'subscription',
      'two_factor',
      'user',
      'verification',
    ]);
    expect(defined.filter((t) => t.schema !== 'auth')).toEqual([]);
  });

  it('match the columns, keys, indexes and references of the real tables', async () => {
    const rows = await sql(CATALOG);
    for (const t of defined) {
      const real = rows.find((r) => r.name === t.name);
      expect(real, `auth.${t.name} does not exist`).toBeDefined();
      const described = {
        columns: t.columns
          .map((c) => [c.name, c.getSQLType(), c.notNull, c.default !== undefined])
          .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
        key: t.columns
          .filter((c) => c.primary)
          .map((c) => c.name)
          .join(','),
        indexes: t.indexes
          .map((i) => i.config.name)
          .sort()
          .join(','),
        refs: t.foreignKeys
          .map((f) => {
            const r = f.reference();
            return `${r.columns[0]?.name}>${getTableConfig(r.foreignTable).name}`;
          })
          .sort()
          .join(','),
      };
      const found = {
        columns: (JSON.parse(String(real?.columns ?? '[]')) as unknown[][]).sort((x, y) =>
          String(x[0]).localeCompare(String(y[0])),
        ),
        key: real?.key,
        indexes: real?.indexes,
        refs: real?.refs,
      };
      expect(described, `auth.${t.name}`).toEqual(found);
    }
  });
});

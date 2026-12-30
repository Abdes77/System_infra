// The registry of typed tables against the real tables (docs/design/part-15.md D3), both ways, on
// the shared test databases: the columns with their types and defaults, and the arguments of the
// guard triggers (which columns are the system's, which still change after posting). A table of
// system rows without a guard (the stock ledger, docs/design/part-16.md 3.1) is held by its grants.
import type { SqlRunner } from '@erp/db';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { guardArgs } from '../../../db/test/documents/support.ts';
import type { ColumnKind } from '../../src/contract.ts';
import { TYPED_TABLES, type TypedTableDef } from '../../src/model/index.ts';
import { stockSchema } from './stock-support.ts';
import { invoiceSchema, withServicePlace } from './support.ts';

/** The ten columns every record table starts with, and the values of fields without a column. */
const COMMON = [
  ...['tenant_id', 'id', 'type_id', 'owner_id', 'created_at', 'created_by'],
  ...['updated_at', 'updated_by', 'version', 'deleted_at', 'extra'],
];
const SQL_TYPE: Record<ColumnKind, string> = {
  text: 'text',
  numeric: 'numeric',
  money: 'bigint',
  date: 'date',
  timestamptz: 'timestamp with time zone',
  boolean: 'boolean',
  jsonb: 'jsonb',
  uuid: 'uuid',
};
/** Column names with the currency column of each amount. */
const real = (table: TypedTableDef, names: string[]) =>
  names.flatMap((n) => (table.columns[n]?.kind === 'money' ? [n, `${n}_currency`] : [n]));
const namesWhere = (table: TypedTableDef, flag: 'system' | 'operational') =>
  real(
    table,
    Object.keys(table.columns).filter((n) => table.columns[n]?.[flag] === true),
  ).sort();
const list = (text: string | undefined) => (text ?? '').split(',').sort();

interface Column {
  name: string;
  type: string;
  required: boolean;
  value: string | null;
}
const columnsOf = (c: SqlRunner, table: string) =>
  c.query<Column & Record<string, unknown>>(
    `select a.attname::text as name, format_type(a.atttypid, null) as type,
            a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as value
       from pg_attribute a
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = to_regclass('tenant.' || $1::text) and a.attnum > 0
        and not a.attisdropped`,
    [table],
  );

/** A table of system rows that is no document and no line table: no guard, its grants keep it. */
const systemRowsOnly = (t: TypedTableDef) =>
  t.rows === 'system' && t.document === undefined && t.parent === undefined;

for (const db of tenantDatabases()) {
  const run = (fn: (c: SqlRunner) => Promise<void>) => withConn('migrator', db.target, fn);

  describe(`the registry and the tables (${db.id})`, () => {
    it('registry triggers: every record table of a type is registered and exists', () =>
      run(async (c) => {
        const rows = await c.query<{ name: string }>(
          `select relname::text as name from pg_class
            where relnamespace = 'tenant'::regnamespace and relkind in ('r', 'p')
              and relname like 'rt\\_%'`,
        );
        expect(rows.map((r) => r.name).sort()).toEqual(TYPED_TABLES.map((t) => t.table).sort());
      }));

    it('registry triggers: the declared columns are those of the table, with their types', () =>
      run(async (c) => {
        for (const table of TYPED_TABLES) {
          const declared = Object.entries(table.columns).flatMap(([name, { kind }]) => [
            `${name} ${SQL_TYPE[kind]}`,
            ...(kind === 'money' ? [`${name}_currency text`] : []),
          ]);
          const found = (await columnsOf(c, table.table)).filter((x) => !COMMON.includes(x.name));
          expect(found.map((x) => `${x.name} ${x.type}`).sort(), table.table).toEqual(
            declared.sort(),
          );
        }
      }));

    it('registry triggers: a column may be left out, and a default is a value of its field', () =>
      run(async (c) => {
        const types = [...withServicePlace(invoiceSchema()).types, ...stockSchema().types];
        const defaults: Record<string, string> = {};
        for (const table of TYPED_TABLES) {
          const columns = (await columnsOf(c, table.table)).filter((x) => !COMMON.includes(x.name));
          // What the database refuses a row without is what the registry marks `required`, no more
          // and no less; an amount and its currency are one column there. The store never writes a
          // system column of a document or a line, so on every other table none may ask for a value.
          const asks = columns.filter((x) => x.required && x.value === null).map((x) => x.name);
          for (const [name, column] of Object.entries(table.columns)) {
            const asked = real(table, [name]).some((n) => asks.includes(n));
            expect(asked, `${table.table}.${name} asks for a value`).toBe(column.required === true);
            if (column.required) expect(systemRowsOnly(table), `${table.table}.${name}`).toBe(true);
          }
          if (!systemRowsOnly(table)) expect(asks, table.table).toEqual([]);
          for (const column of columns) {
            const at = `${table.table}.${column.name}`;
            if (column.value === null) continue;
            const value = /^'([^']*)'::text$/.exec(column.value)?.[1] ?? column.value;
            defaults[at] = value;
            // The registry names the default where a person can empty a column that is never empty.
            const { system, operational, default: named } = table.columns[column.name] ?? {};
            const never = column.required && !system && !operational;
            expect(named, at).toBe(never ? value : undefined);
            const field = types
              .find((t) => t.table === table.table)
              ?.fields.find((f) => f.column === column.name);
            // On a table of system rows a default may also stand on a field that has no options.
            if (systemRowsOnly(table) && field !== undefined && field.options === undefined)
              continue;
            expect(
              field?.options?.map((o) => o.id),
              at,
            ).toContain(value);
          }
        }
        expect(defaults).toEqual({
          'rt_invoice.kind': 'invoice',
          'rt_invoice.status': 'draft',
          'rt_invoice_line.service_place': 'supplier',
          'rt_invoice_line.supply': 'services',
          'rt_stock_move.kind': 'receipt',
          'rt_stock_move.status': 'draft',
          'rt_stock_entry.entry_type': 'move',
          'rt_stock_balance.on_hand': '0',
          'rt_stock_balance.value': '0',
          'rt_stock_balance.below_minimum': 'false',
        });
      }));

    it('registry triggers: the guards are given what the registry declares', () =>
      run(async (c) => {
        const guards = await c.query<{ table: string; guard: string }>(
          `select c.relname::text as table, p.proname::text as guard
             from pg_trigger t join pg_class c on c.oid = t.tgrelid
             join pg_proc p on p.oid = t.tgfoid
            where c.relnamespace = 'tenant'::regnamespace and c.relname like 'rt\\_%'
              and not t.tgisinternal`,
        );
        expect(guards.map((g) => `${g.table} ${g.guard}`).sort()).toEqual(
          TYPED_TABLES.filter((t) => t.document || t.parent)
            .map((t) => `${t.table} ${t.document ? 'document_guard' : 'document_line_guard'}`)
            .sort(),
        );
        for (const table of TYPED_TABLES) {
          const { document, parent } = table;
          expect(document && parent, table.table).toBeUndefined();
          if (!document && !parent) {
            const system = namesWhere(table, 'system');
            expect(namesWhere(table, 'operational'), table.table).toEqual([]);
            if (table.rows !== 'system') {
              expect(system, table.table).toEqual([]);
              expect(table.history, table.table).toBeUndefined();
              continue;
            }
            // Rows only the system writes, and no guard: every column is the system's, and the
            // grants keep what is written.
            expect(system, table.table).toEqual(real(table, Object.keys(table.columns)).sort());
            for (const role of ['erp_client', 'erp_admin']) {
              const [may] = await c.query<{ remove: boolean; change: boolean }>(
                `select has_table_privilege($1, to_regclass('tenant.' || $2::text), 'DELETE') as remove,
                        has_any_column_privilege($1, to_regclass('tenant.' || $2::text), 'UPDATE') as change`,
                [role, table.table],
              );
              expect({ ...may }, `${role} on ${table.table}`).toEqual({
                remove: false,
                change: table.history !== false,
              });
            }
            continue;
          }
          const args = await guardArgs(c, table.table);
          expect(args, table.table).toHaveLength(document ? 5 : 3);
          if (document) {
            const { area, dateColumn, entityColumn } = document;
            expect(args.slice(0, 3)).toEqual([area, dateColumn, entityColumn]);
            expect(table.columns).toHaveProperty('status.kind', 'text');
            expect(list(args[4])).toEqual(namesWhere(table, 'operational'));
          } else if (parent) {
            expect(args.slice(0, 2)).toEqual([parent.table, parent.column]);
            expect(TYPED_TABLES.find((t) => t.table === parent.table)?.document).toBeDefined();
            expect(table.columns[parent.column]?.kind).toBe('uuid');
            expect(namesWhere(table, 'operational')).toEqual([]);
          }
          const system = namesWhere(table, 'system');
          expect(list(args[document ? 3 : 2]), table.table).toEqual(system);
          expect(system).toEqual(expect.arrayContaining(namesWhere(table, 'operational')));
          // Rows only the system makes: every column is the system's.
          expect(table.rows === 'system', table.table).toBe(
            system.length === real(table, Object.keys(table.columns)).length,
          );
        }
      }));

    it('registry triggers: the keys are the unique indexes of the live rows of the system', () =>
      run(async (c) => {
        const tables = TYPED_TABLES.filter((t) => t.rows === 'system');
        const rows = await c.query<{ name: string }>(
          `select i.indrelid::regclass::text || ' ' ||
                  (select string_agg(coalesce(a.attname::text, '(expression)'), ',' order by k.at)
                     from unnest(i.indkey::int2[]) with ordinality as k(num, at)
                     left join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num
                    where k.at <= i.indnkeyatts) as name
             from pg_index i
            where i.indrelid = any ($1::regclass[]) and i.indisunique
              and pg_get_expr(i.indpred, i.indrelid) = '(deleted_at IS NULL)'`,
          [tables.map((t) => `tenant.${t.table}`)],
        );
        expect(rows.map((r) => r.name).sort()).toEqual(
          tables
            .flatMap((t) => (t.keys ?? []).map((k) => `tenant.${t.table} ${['tenant_id', ...k]}`))
            .sort(),
        );
        // A table of rows a user writes promises none.
        expect(TYPED_TABLES.filter((t) => t.rows !== 'system' && t.keys)).toEqual([]);
      }));
  });
}

// The registry of typed tables against the real tables (docs/design/part-15.md D3), both ways, on
// the shared test databases: the columns with their types and defaults, and the arguments of the
// guard triggers (which columns are the system's, which still change after posting).
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { guardArgs } from '../../../db/test/documents/support.ts';
import type { ColumnKind } from '../../src/contract.ts';
import {
  schemaIssues,
  TYPED_TABLES,
  type TypedTableDef,
  typedTable,
} from '../../src/model/index.ts';
import { invoiceSchema, withServicePlace } from './support.ts';

/** The ten columns every record table starts with, and the values of fields without a column. */
const COMMON = [
  ...['tenant_id', 'id', 'type_id', 'owner_id', 'created_at', 'created_by'],
  ...['updated_at', 'updated_by', 'version', 'deleted_at', 'extra'],
];
/**
 * The record tables no type can name yet: migrations 1602 and 1603 made them, step T16CS02b enters
 * them in the registry with their columns (docs/design/part-16.md 3.1) and empties this list. The
 * case below holds that they are closed until then. The first case compares the exact lists, so any
 * other table without an entry fails it, and so does an entry for one of these.
 */
const NOT_YET_REGISTERED = ['rt_stock_balance', 'rt_stock_entry', 'rt_stock_reorder'];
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

describe('a record table that is not in the registry yet', () => {
  it.each(NOT_YET_REGISTERED)('registry triggers: a type on %s is invalid_storage', (table) => {
    expect(typedTable(table)).toBeNull();
    const id = newId();
    const fields = [{ id: newId(), key: 'note', type: 'text' as const, column: 'note' }];
    const issues = schemaIssues({ types: [{ id, key: 'stock', storage: 'table', table, fields }] });
    expect(issues.map((i) => `${i.path} ${i.code}`)).toEqual([`types.${id} invalid_storage`]);
  });
});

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
        expect(rows.map((r) => r.name).sort()).toEqual(
          [...TYPED_TABLES.map((t) => t.table), ...NOT_YET_REGISTERED].sort(),
        );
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
        const defaults: Record<string, string> = {};
        for (const table of TYPED_TABLES) {
          for (const column of await columnsOf(c, table.table)) {
            if (COMMON.includes(column.name)) continue;
            const at = `${table.table}.${column.name}`;
            // The store never writes a system column, so none may ask for a value.
            expect(column.required && column.value === null, at).toBe(false);
            if (column.value === null) continue;
            const value = /^'([^']*)'::text$/.exec(column.value)?.[1] ?? column.value;
            defaults[at] = value;
            // The registry names the default where a person can empty a column that is never empty.
            const { system, operational, default: named } = table.columns[column.name] ?? {};
            const never = column.required && !system && !operational;
            expect(named, at).toBe(never ? value : undefined);
            const field = withServicePlace(invoiceSchema())
              .types.find((t) => t.table === table.table)
              ?.fields.find((f) => f.column === column.name);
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
            const flagged = [...namesWhere(table, 'system'), ...namesWhere(table, 'operational')];
            expect(flagged, table.table).toEqual([]);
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
  });
}

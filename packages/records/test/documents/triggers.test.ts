// The registry of typed tables against the real tables (docs/design/part-15.md D3), both ways, on
// the shared test databases: the columns with their types and defaults, and the arguments of the
// guard triggers (which columns are the system's, which still change after posting).
import type { SqlRunner } from '@erp/db';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { guardArgs } from '../../../db/test/documents/support.ts';
import type { ColumnKind } from '../../src/contract.ts';
import { TYPED_TABLES, type TypedTableDef } from '../../src/model/index.ts';
import { ledgerSchema } from '../ledger/support.ts';
import { invoiceSchema, withServicePlace } from './support.ts';

/** Every type on a table that the tests know. */
const TABLE_TYPES = [...withServicePlace(invoiceSchema()).types, ...ledgerSchema().types];
/** Columns the database wants a value for: a user column's field is `required`. */
const DEMANDED = {
  user: ['kind', 'name', 'number', 'report_line'].map((n) => `rt_ledger_account.${n}`),
  // Written by the system when it makes the account (docs/design/part-18.md, L3).
  system: ['rt_ledger_account.pack_id'],
};
/** The system columns of tables without a document guard: no trigger names them. */
const UNGUARDED: Record<string, string[]> = { rt_ledger_account: ['pack_id'] };
/** The triggers beside the document guards (migrations 1802 and 1804): table, name, function. */
const OTHER_TRIGGERS = [
  'rt_ledger_account rt_ledger_account_guard ledger_account_guard',
  'rt_ledger_account rt_ledger_account_tenant ledger_tenant_fixed',
  'rt_ledger_entry rt_ledger_entry_balances ledger_entry_balances',
  'rt_ledger_entry rt_ledger_entry_check ledger_entry_check',
  'rt_ledger_entry rt_ledger_entry_state ledger_entry_state',
  'rt_ledger_line rt_ledger_line_tenant ledger_tenant_fixed',
];
/** The document guard of a table: of an entry the first of its triggers, by its name (1802). */
const guardOf = ({ table, document }: TypedTableDef) =>
  `${table} ${table}${table === 'rt_ledger_entry' ? '_a' : ''}_guard ${
    document ? 'document_guard' : 'document_line_guard'
  }`;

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
        const defaults: Record<string, string> = {};
        const demanded: Record<'user' | 'system', string[]> = { user: [], system: [] };
        for (const table of TYPED_TABLES) {
          for (const column of await columnsOf(c, table.table)) {
            if (COMMON.includes(column.name)) continue;
            const at = `${table.table}.${column.name}`;
            const field = TABLE_TYPES.find((t) => t.table === table.table)?.fields.find(
              (f) => f.column === column.name,
            );
            if (column.value === null) {
              if (!column.required) continue;
              // The store refuses a user's save without it; the system must give its own.
              const system = table.columns[column.name]?.system === true;
              // A create of a person is refused by name when the server gave the column nothing.
              const missing = table.columns[column.name]?.missing;
              expect(missing !== undefined, at).toBe(system && table.rows !== 'system');
              demanded[system ? 'system' : 'user'].push(at);
              if (!system) expect(field?.required, at).toBe(true);
              continue;
            }
            const value = /^'([^']*)'::text$/.exec(column.value)?.[1] ?? column.value;
            defaults[at] = value;
            // The registry names the default where a person can empty a column that is never empty; the
            // catalog spells a boolean `true`.
            const { system, operational, default: named } = table.columns[column.name] ?? {};
            const never = column.required && !system && !operational;
            expect(named === undefined ? named : String(named), at).toBe(never ? value : undefined);
            if (table.columns[column.name]?.kind === 'boolean') {
              expect(field?.type, at).toBe('boolean');
              expect(['true', 'false'], at).toContain(value);
            } else if (value === '') {
              // An empty text: no value at all.
              expect(field?.type, at).toBe('text');
            } else {
              expect(
                field?.options?.map((o) => o.id),
                at,
              ).toContain(value);
            }
          }
        }
        expect(defaults).toEqual({
          'rt_invoice.kind': 'invoice',
          'rt_invoice.status': 'draft',
          'rt_invoice_line.service_place': 'supplier',
          'rt_invoice_line.supply': 'services',
          'rt_ledger_account.sru_code': '',
          'rt_ledger_account.active': 'true',
          'rt_ledger_entry.kind': 'manual',
          'rt_ledger_entry.status': 'draft',
          'rt_ledger_line.posted': 'false',
        });
        expect({ user: demanded.user.sort(), system: demanded.system }).toEqual(DEMANDED);
      }));

    it('registry triggers: the guards are given what the registry declares', () =>
      run(async (c) => {
        const guards = await c.query<{ table: string; name: string; guard: string }>(
          `select c.relname::text as table, t.tgname::text as name, p.proname::text as guard
             from pg_trigger t join pg_class c on c.oid = t.tgrelid
             join pg_proc p on p.oid = t.tgfoid
            where c.relnamespace = 'tenant'::regnamespace and c.relname like 'rt\\_%'
              and not t.tgisinternal`,
        );
        expect(guards.map((g) => `${g.table} ${g.name} ${g.guard}`).sort()).toEqual(
          [
            ...TYPED_TABLES.filter((t) => t.document || t.parent).map(guardOf),
            ...OTHER_TRIGGERS,
          ].sort(),
        );
        for (const table of TYPED_TABLES) {
          const { document, parent } = table;
          expect(document && parent, table.table).toBeUndefined();
          if (!document && !parent) {
            expect(namesWhere(table, 'system'), table.table).toEqual(UNGUARDED[table.table] ?? []);
            expect(namesWhere(table, 'operational'), table.table).toEqual([]);
            expect(table.rows ?? 'user', table.table).toBe('user');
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

// The registry of typed tables (docs/design/part-15.md D3; docs/contracts/records.md §1.5): every
// table a record type may name with `storage: 'table'`, with its columns. Migrations create the
// tables; `schemaIssues` holds each type to its entry here. Pure, frozen data, safe for the browser.
//
// A table's own ten system columns (`tenant_id` … `deleted_at`) and `extra` are not declared: no
// field may name them.
import {
  type ColumnKind,
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordTypeDef,
  type SchemaView,
  type ValuesPatch,
} from '../contract.ts';
import { INVENTORY_TABLES } from './typed-tables/inventory.ts';
import { INVOICING_TABLES } from './typed-tables/invoicing.ts';
import { SAMPLE_TABLES } from './typed-tables/sample.ts';

export interface TypedColumnDef {
  /** `money`: the amount column; `<column>_currency` beside it is implied and never named. */
  kind: ColumnKind;
  /** Written by the system alone. */
  system?: boolean;
  /** A system column that still changes after the document was posted (payment, delivery). */
  operational?: boolean;
  /**
   * Added after the first release of the table: a type need not map it, because a tenant pinned to
   * an older template version must still be able to publish.
   */
  optional?: boolean;
  /**
   * The default of the table, for a column that is never empty (`not null`): a value that is taken
   * away becomes this one (`withDefaults`).
   */
  default?: string;
  /**
   * The database refuses a row without it: `not null` and no default (of a `money` column: its
   * amount or its currency). Only on a table of system rows that is no document and no line table;
   * a user's row lacks what the store judges `required` with a readable answer.
   */
  required?: true;
}

export interface TypedTableDef {
  table: string;
  columns: Readonly<Record<string, TypedColumnDef>>;
  /** `system`: only the system makes and changes the rows. Default `user`. */
  rows?: 'user' | 'system';
  /**
   * A type on the table maps every column that is not `optional`, and only a template layer may
   * bring such a type (docs/contracts/configuration.md §4.2).
   */
  mapAll?: boolean;
  /** A document table: its rows are drafts, posted or reversed, by the column `status`. */
  document?: { area: string; dateColumn: string; entityColumn: string };
  /** A line table: each row belongs to a row of a document table. */
  parent?: { table: string; column: string };
  /**
   * `false`: the rows are written once and never changed (the app roles hold no `UPDATE` on such a
   * table), so there is no history to keep: no write adds a `record_versions` row, `history` of a
   * record returns no entry, and no background write ever locks or changes a row. Default `true`.
   */
  history?: boolean;
  /**
   * The column lists that are unique among the live rows: each is covered by a unique index of the
   * table `where deleted_at is null`.
   */
  keys?: readonly (readonly string[])[];
}

function freeze<T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) freeze(child);
  }
  return Object.freeze(value);
}

export const TYPED_TABLES: readonly TypedTableDef[] = freeze([
  ...SAMPLE_TABLES,
  ...INVOICING_TABLES,
  ...INVENTORY_TABLES,
]);

const BY_NAME: ReadonlyMap<string, TypedTableDef> = new Map(TYPED_TABLES.map((t) => [t.table, t]));

/** The entry of a table; null for a name that is no typed table. */
export function typedTable(name: string): TypedTableDef | null {
  return BY_NAME.get(name) ?? null;
}

/** The entry of the table a type is stored in; null for a `json` type and an unregistered table. */
export function typedTableOf(type: RecordTypeDef): TypedTableDef | null {
  return type.storage === 'table' && type.table !== undefined ? typedTable(type.table) : null;
}

/**
 * Whether the rows of the type are written once and never changed: its table is registered
 * `history: false`. Every other type keeps its history, one on an unregistered table too.
 */
export function writtenOnce(type: RecordTypeDef): boolean {
  return typedTableOf(type)?.history === false;
}

/** The column kind that holds a field type (records.md §2.1); null for an unknown type. */
export function columnKindOf(fieldType: FieldTypeKey): ColumnKind | null {
  return Object.hasOwn(FIELD_TYPES, fieldType) ? FIELD_TYPES[fieldType].kind : null;
}

/** What the type's table declares of the column a field names; null for a field in `extra`. */
export function columnDefOf(type: RecordTypeDef, field: FieldDef): TypedColumnDef | null {
  const columns = typedTableOf(type)?.columns;
  if (columns === undefined || field.column === undefined) return null;
  return Object.hasOwn(columns, field.column) ? (columns[field.column] ?? null) : null;
}

/** Whether the system alone writes the field: its column is a system or an operational one. */
export function isSystemField(type: RecordTypeDef, field: FieldDef): boolean {
  const column = columnDefOf(type, field);
  return column?.system === true || column?.operational === true;
}

/** `values` with the default of the table for each null of a field whose column is never empty. */
export function withDefaults(type: RecordTypeDef, values: ValuesPatch): ValuesPatch {
  const out: ValuesPatch = { ...values };
  for (const field of type.fields) {
    if (out[field.id] === null) out[field.id] = columnDefOf(type, field)?.default ?? null;
  }
  return out;
}

/** The type on a table; null without one. A sound schema has at most one, else the smallest id. */
export function documentTypeOf(schema: SchemaView, table: string): RecordTypeDef | null {
  let found: RecordTypeDef | null = null;
  for (const type of schema.types) {
    if (type.storage !== 'table' || type.table !== table) continue;
    if (found === null || type.id < found.id) found = type;
  }
  return found;
}

/** The field a column of the type's table is mapped by; null without one. */
export function fieldOfColumn(type: RecordTypeDef, column: string): FieldDef | null {
  if (type.storage !== 'table') return null;
  return type.fields.find((f) => f.column === column) ?? null;
}

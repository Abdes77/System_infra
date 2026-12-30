// The only place that turns a field into SQL (docs/contracts/records.md §5).
import { currentTenantStorage } from '@erp/db';
import {
  ExprError,
  FIELD_TYPES,
  type FieldDef,
  type FieldRef,
  type FieldSql,
  type RecordTypeDef,
  SYSTEM_FIELDS,
  type SystemFieldName,
} from '../contract.ts';
import { isFilling, placedType } from '../store/placement.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;

/**
 * True for a long-text field of a `json` type: the one kind of value `data_long` holds (2.20). A
 * long text of a moved type is in its column or in `extra` (records.md §1.10), so it is none here.
 */
export function isLongText(type: RecordTypeDef, field: { type: string }): boolean {
  return field.type === 'longText' && placedType(type).storage === 'json';
}

/** True when the type has a long-text field (the `data_long` column may hold a value of it). */
export function hasLongText(type: RecordTypeDef): boolean {
  return type.fields.some((f) => isLongText(type, f));
}

/**
 * True inside a tenant transaction whose records are in the `split` layout. Outside a tenant
 * transaction it is false, not an error: the SQL is then today's, which is exact for rows whose
 * values are all in `data` (docs/DECISIONS.md, T02BS05).
 */
function splitTransaction(): boolean {
  try {
    return currentTenantStorage().records === 'split';
  } catch {
    return false;
  }
}

/** SQL of the column of a field that names one, whatever `extra` holds of the field. */
export function columnSql(field: FieldDef, column: string): FieldSql {
  if (!UUID.test(field.id)) throw new ExprError('unknown_field', 'unknown field');
  if (!IDENT.test(column)) throw new ExprError('unknown_field', 'invalid column name');
  if (FIELD_TYPES[field.type].kind === 'money') {
    return {
      type: field.type,
      sql: `r."${column}"`,
      currencySql: `r."${column}_currency"`,
      field,
    };
  }
  return { type: field.type, sql: `r."${column}"`, field };
}

/**
 * SQL over the row alias `r` for a custom field or a system field of the type, as the running tenant
 * transaction places the type (`placedType`). A field whose column is `filling` is its column, or
 * `extra` while the column is empty: every write clears both, so a cleared value stays cleared.
 */
export function fieldSql(configured: RecordTypeDef, ref: FieldRef): FieldSql {
  const type = placedType(configured);
  if (Object.hasOwn(SYSTEM_FIELDS, ref)) {
    const system = SYSTEM_FIELDS[ref as SystemFieldName];
    const column = `r.${system.column}`;
    return { type: system.type, sql: ref === 'version' ? `${column}::numeric` : column };
  }
  const field = type.fields.find((f) => f.id === ref);
  if (!field || !UUID.test(field.id)) throw new ExprError('unknown_field', 'unknown field');
  const column = type.storage === 'table' ? field.column : undefined;
  if (column === undefined) return jsonSql(type, field);
  const own = columnSql(field, column);
  if (!isFilling(field)) return own;
  const extra = jsonSql(type, field);
  return {
    ...own,
    sql: `coalesce(${own.sql}, ${extra.sql})`,
    ...(own.currencySql
      ? { currencySql: `coalesce(${own.currencySql}, ${extra.currencySql})` }
      : {}),
  };
}

/** SQL of a field of the placed type `type` in `data` or `extra`. */
function jsonSql(type: RecordTypeDef, field: FieldDef): FieldSql {
  const kind = FIELD_TYPES[field.type].kind;
  const data = type.storage === 'table' ? 'r.extra' : 'r.data';
  switch (kind) {
    case 'text':
      // A long-text value of the split layout is in `data_long`; one saved before the split is
      // still in `data` until its record is saved again (design part-02 2.20).
      if (isLongText(type, field) && splitTransaction()) {
        return {
          type: field.type,
          sql: `coalesce(r.data_long->>'${field.id}', r.data->>'${field.id}')`,
          field,
        };
      }
      return { type: field.type, sql: `(${data}->>'${field.id}')`, field };
    case 'jsonb':
      return { type: field.type, sql: `(${data}->'${field.id}')`, field };
    case 'money':
      return {
        type: field.type,
        sql: `(${data}->'${field.id}'->>'amount')::bigint`,
        currencySql: `(${data}->'${field.id}'->>'currency')`,
        field,
      };
    default:
      return { type: field.type, sql: `(${data}->>'${field.id}')::${kind}`, field };
  }
}

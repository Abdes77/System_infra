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
import { isFilling, madeAs, placedType } from '../store/placement.ts';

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
 * SQL of a `timestamptz` as UTC text ending in `Z`: `MS` is the stored date-time form of §2.1,
 * milliseconds, which every row shows; `US` is the whole value, microseconds, for what is compared
 * with the column again (the cursor of `list`, `cursor.ts`).
 */
export const utcText = (sql: string, precision: 'MS' | 'US' = 'MS') =>
  `to_char(${sql} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.${precision}"Z"')`;

/** SQL of one field value in its stored JSON form (§2.1); `NULL` without a value. */
export function storedJson(f: FieldSql): string {
  switch (FIELD_TYPES[f.type].kind) {
    case 'money':
      return `jsonb_build_object('amount', ${f.sql}, 'currency', ${f.currencySql})`;
    case 'timestamptz':
      return `to_jsonb(${utcText(f.sql)})`;
    case 'jsonb':
      return f.sql;
    default:
      return `to_jsonb(${f.sql})`;
  }
}

/**
 * SQL over the row alias `r` for a custom field or a system field of the type, as the running tenant
 * transaction places the type (`placedType`). A field whose column is `filling` is its column, or
 * `extra` while the column is empty: every write clears both, so a cleared value stays cleared. A field
 * of another kind than its column is read from JSON: `extra`, with what the column holds over it.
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
  const made = madeAs(field);
  if (made) {
    const old = columnSql(made, column);
    const kept = `case when ${old.sql} is null then '{}'::jsonb else jsonb_build_object('${field.id}', ${storedJson(old)}) end`;
    return jsonSql(type, field, `(r.extra || ${kept})`);
  }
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

/** SQL of a field of the placed type `type` in `data` or `extra`, or in the JSON `data` names. */
function jsonSql(
  type: RecordTypeDef,
  field: FieldDef,
  data = type.storage === 'table' ? 'r.extra' : 'r.data',
): FieldSql {
  const kind = FIELD_TYPES[field.type].kind;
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

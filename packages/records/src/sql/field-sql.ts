// The only place that turns a field into SQL (docs/contracts/records.md §5).
import {
  ExprError,
  FIELD_TYPES,
  type FieldRef,
  type FieldSql,
  type RecordTypeDef,
  SYSTEM_FIELDS,
  type SystemFieldName,
} from '../contract.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;

/** SQL over the row alias `r` for a custom field or a system field of the type. */
export function fieldSql(type: RecordTypeDef, ref: FieldRef): FieldSql {
  if (Object.hasOwn(SYSTEM_FIELDS, ref)) {
    const system = SYSTEM_FIELDS[ref as SystemFieldName];
    const column = `r.${system.column}`;
    return { type: system.type, sql: ref === 'version' ? `${column}::numeric` : column };
  }
  const field = type.fields.find((f) => f.id === ref);
  if (!field || !UUID.test(field.id)) throw new ExprError('unknown_field', 'unknown field');
  const kind = FIELD_TYPES[field.type].kind;
  const column = type.storage === 'table' ? field.column : undefined;
  if (column !== undefined) {
    if (!IDENT.test(column)) throw new ExprError('unknown_field', 'invalid column name');
    if (kind === 'money') {
      return {
        type: field.type,
        sql: `r."${column}"`,
        currencySql: `r."${column}_currency"`,
        field,
      };
    }
    return { type: field.type, sql: `r."${column}"`, field };
  }
  const data = type.storage === 'table' ? 'r.extra' : 'r.data';
  switch (kind) {
    case 'text':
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

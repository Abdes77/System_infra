// Whether a record type holds anything, asked before a rollback of the configuration would take the
// type, a field or an option out of sight (docs/contracts/configuration.md §7.15; design part 48,
// D2). Only numbers of rows leave the database, never a value and no record id; the tenant is the
// first condition of every statement. Its own entry of the package (`@erp/records/presence`), which
// `packages/config` may import in `src/server/layer-data.ts` alone (.dependency-cruiser.cjs).
//
// Inside a tenant transaction only: the record tables are named by its storage state (`tableOf`).
import type { SqlRunner } from '@erp/db';
import type { FieldDef, RecordTypeDef, SchemaView } from './contract.ts';
import { fieldSql } from './sql/field-sql.ts';
import { valueStores } from './store/counts.ts';
import { indexTableOf, tableOf } from './store/get.ts';

/** A transaction of one tenant, as every question here needs it. */
export type PresenceTx = SqlRunner & { readonly tenantId: string };

export interface PresenceInput {
  typeId: string;
  /** True: live rows only, which the index of the type answers. False: deleted ones too. */
  live: boolean;
  /** Where counting stops; absent 1, which only says whether there is a row. */
  limit?: number;
}

/** The options of a choice field that count as a value of a layer. */
export interface ChoiceInput {
  fieldId: string;
  options: readonly string[];
}

export interface ValueCountInput {
  typeId: string;
  /** A record counts when one of these fields has a value, whatever it is. */
  fieldIds: readonly string[];
  /** It counts too when one of these fields holds one of its options. */
  choices?: readonly ChoiceInput[];
  /** Where counting stops. */
  limit: number;
}

const typeIn = (schema: SchemaView, typeId: string): RecordTypeDef => {
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) throw new Error('presence: the schema has no such record type');
  return type;
};

/** Counts the rows `from` (with its conditions) gives, at most `limit`; `$1` is the tenant. */
async function counted(
  tx: PresenceTx,
  from: string,
  limit: number,
  params: readonly unknown[],
): Promise<number> {
  const rows = await tx.query(
    `select count(*)::int as n from (select 1 from ${from} limit $${params.length + 2}::int) found`,
    [tx.tenantId, ...params, limit],
  );
  return Number(rows[0]?.n ?? 0);
}

/** The records of a type, at most `limit` of them. */
export async function presenceOf(
  tx: PresenceTx,
  schema: SchemaView,
  { typeId, live, limit = 1 }: PresenceInput,
): Promise<number> {
  const table = tableOf(typeIn(schema, typeId));
  return counted(
    tx,
    `${table} r where r.tenant_id = $1::uuid and r.type_id = $2::uuid${live ? ' and r.deleted_at is null' : ''}`,
    limit,
    [typeId],
  );
}

/**
 * The live records of a type that hold one of the options in the field, at most `limit`, as the
 * record index knows them: no record is read. 0 for a field the index does not keep or has not
 * filled yet; only `valueCount` answers for that one.
 */
export async function indexedChoiceCount(
  tx: PresenceTx,
  { typeId, fieldId, options, limit }: ChoiceInput & { typeId: string; limit: number },
): Promise<number> {
  if (options.length === 0) return 0;
  return counted(
    tx,
    `${indexTableOf()} e
      where e.tenant_id = $1::uuid and e.type_id = $2::uuid and e.field_id = $3::uuid
        and e.v_text = any($4::text[])
        and exists (select 1 from tenant.record_index_fields f
                     where f.tenant_id = $1::uuid and f.type_id = $2::uuid
                       and f.field_id = $3::uuid and f.ready)`,
    limit,
    [typeId, fieldId, options],
  );
}

/** Whether a record has a value in the field, wherever its storage keeps it. */
function hasValue(type: RecordTypeDef, field: FieldDef, param: (value: unknown) => string): string {
  if (type.storage === 'table' && field.column !== undefined) {
    return `${fieldSql(type, field.id).sql} is not null`;
  }
  const id = `${param(field.id)}::text`;
  // Not read as the field's type: a value of an earlier one is a value too.
  return valueStores(type)
    .map((store) => `coalesce(${store} -> ${id}, 'null') <> 'null'`)
    .join(' or ');
}

/**
 * The records of a type, deleted ones too (they can be restored), with a value in one of the fields
 * or one of the options in a choice field, each once, at most `limit`. It reads the records of the
 * type. A field the schema does not have is an error, never a "no".
 */
export async function valueCount(
  tx: PresenceTx,
  schema: SchemaView,
  { typeId, fieldIds, choices = [], limit }: ValueCountInput,
): Promise<number> {
  const type = typeIn(schema, typeId);
  const params: unknown[] = [typeId];
  const param = (value: unknown): string => `$${params.push(value) + 1}`;
  const conditions: string[] = [];
  for (const fieldId of fieldIds) {
    const field = type.fields.find((f) => f.id === fieldId);
    if (!field) throw new Error('presence: the record type has no such field');
    conditions.push(hasValue(type, field, param));
  }
  for (const { fieldId, options } of choices) {
    if (options.length === 0) continue;
    conditions.push(`${fieldSql(type, fieldId).sql} = any(${param(options)}::text[])`);
  }
  if (conditions.length === 0) return 0;
  return counted(
    tx,
    `${tableOf(type)} r where r.tenant_id = $1::uuid and r.type_id = $2::uuid
        and (${conditions.join(' or ')})`,
    limit,
    params,
  );
}

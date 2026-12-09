// The shared record index (docs/design/part-01.md §2.3, §3.2, §4.7): the one place that decides
// which fields are indexed and how. A row of the index table (`indexTableOf()`: `record_index`, or
// `record_index_v2` in the split layout of design part-02 2.15) holds the value of one field of
// one record in the typed column of the field's kind; a `tenant.record_index_fields` row says the
// index keeps that field. The entries are a copy of record data keyed by tenant, type and record
// id: a reader takes only ids from them and gets the rows from the record store.
//
// `maintainIndex` runs inside the write's transaction, after the row is written, and computes the
// entries from the stored row with `indexValueSql`, so they hold the value exactly as filters and
// sorting read it, for both storage settings. The fill of existing records, the agreement test
// and the perf seed use the same expression.
import type { TenantWriteTx } from '@erp/db';
import type { FieldDef, FieldTypeKey, RecordTypeDef } from '../contract.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { indexTableOf, tableOf } from './get.ts';

/** The value columns of the index table. */
export type IndexColumn = 'v_num' | 'v_date' | 'v_time' | 'v_text' | 'v_id';

const COLUMN_OF: Partial<Record<FieldTypeKey, IndexColumn>> = {
  number: 'v_num',
  date: 'v_date',
  dateTime: 'v_time',
  choice: 'v_text',
  reference: 'v_id',
  user: 'v_id',
};

/** The field types the index keeps; for every other type the `indexed` flag has no effect. */
export const INDEX_FIELD_TYPES: readonly FieldTypeKey[] = [
  'number',
  'date',
  'dateTime',
  'choice',
  'reference',
  'user',
];

/** The SQL type of each value column, for the typed nulls of the other columns. */
export const COLUMN_CAST: Record<IndexColumn, string> = {
  v_num: 'numeric',
  v_date: 'date',
  v_time: 'timestamptz',
  v_text: 'text',
  v_id: 'uuid',
};
const COLUMNS = Object.keys(COLUMN_CAST) as IndexColumn[];

/** The column that holds the field's value: the option id of a choice, the id of a reference or user. */
export function indexColumnOf(field: Pick<FieldDef, 'type'>): IndexColumn | null {
  return COLUMN_OF[field.type] ?? null;
}

/**
 * The value of the field over the row alias `r`, as filters and sorting read it (`fieldSql`). Only
 * for a field of `INDEX_FIELD_TYPES`.
 */
export function indexValueSql(type: RecordTypeDef, field: FieldDef): string {
  const column = indexColumnOf(field);
  if (column === null) throw new Error(`field ${field.key} has a type the index does not keep`);
  return `(${fieldSql(type, field.id).sql})::${COLUMN_CAST[column]}`;
}

/**
 * Keeps the index entries of one record after a write of the store, in the write's transaction.
 * The fields kept are the supported fields of the type that are flagged `indexed` or have a state
 * row; a flagged one without a state row gets one (`ready` false). Afterwards the record has an
 * entry exactly for each kept field with a value; a soft-deleted record has none. The entry of a
 * field that is no longer in the type is left alone while the record lives: its value cannot be
 * written while the field is gone and stays in the row, so the entry is still right when a
 * rollback brings the field back. A type without a supported field costs no query; otherwise at
 * most two statements, whatever the field count.
 */
export async function maintainIndex(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  recordId: string,
): Promise<void> {
  const fields = type.fields.filter((f) => indexColumnOf(f) !== null);
  if (fields.length === 0) return;
  const flagged = fields.filter((f) => f.indexed === true).map((f) => f.id);
  if (flagged.length > 0) {
    await tx.query(
      `insert into tenant.record_index_fields (tenant_id, type_id, field_id)
       select $1::uuid, $2::uuid, f.id from unnest($3::uuid[]) as f(id)
       on conflict (tenant_id, type_id, field_id) do nothing`,
      [tx.tenantId, type.id, flagged],
    );
  }

  const params: unknown[] = [tx.tenantId, type.id, recordId, flagged, fields.map((f) => f.id)];
  const rows = fields.map((field) => {
    params.push(field.id);
    const own = indexColumnOf(field) as IndexColumn;
    const values = COLUMNS.map((c) =>
      c === own ? indexValueSql(type, field) : `null::${COLUMN_CAST[c]}`,
    );
    return `($${params.length}::uuid, ${values.join(', ')})`;
  });
  const list = COLUMNS.join(', ');
  const index = indexTableOf();
  await tx.query(
    `with vals as (
       select v.field_id, ${COLUMNS.map((c) => `v.${c}`).join(', ')}
         from ${tableOf(type)} r
        cross join lateral (values ${rows.join(', ')}) as v(field_id, ${list})
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.id = $3::uuid
          and r.deleted_at is null
     ),
     kept as (
       select vals.* from vals
        where num_nonnulls(${COLUMNS.map((c) => `vals.${c}`).join(', ')}) > 0
          and (vals.field_id = any($4::uuid[])
               or exists (select 1 from tenant.record_index_fields s
                           where s.tenant_id = $1::uuid and s.type_id = $2::uuid
                             and s.field_id = vals.field_id))
     ),
     gone as (
       delete from ${index} i
        where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.record_id = $3::uuid
          and not exists (select 1 from kept where kept.field_id = i.field_id)
          and (i.field_id = any($5::uuid[]) or not exists (select 1 from vals))
     )
     insert into ${index} (tenant_id, type_id, record_id, field_id, ${list})
     select $1::uuid, $2::uuid, $3::uuid, kept.field_id, ${COLUMNS.map((c) => `kept.${c}`).join(', ')}
       from kept
     on conflict (tenant_id, type_id, record_id, field_id)
     do update set ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(', ')}`,
    params,
  );
}

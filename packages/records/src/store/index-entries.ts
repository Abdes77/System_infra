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
//
// A type whose records moved to a table of their own (docs/design/part-33.md 2.9) has the indexes of
// that table: nothing here writes an entry or a state row for it.
import type { TenantWriteTx } from '@erp/db';
import type { FieldDef, FieldTypeKey, RecordTypeDef } from '../contract.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { indexTableOf, tableOf } from './get.ts';
import { movedPlacement } from './placement.ts';

/** The value columns of the index table. */
export type IndexColumn = 'v_num' | 'v_date' | 'v_time' | 'v_text' | 'v_id';

const COLUMN_OF: Partial<Record<FieldTypeKey, IndexColumn>> = {
  number: 'v_num',
  date: 'v_date',
  dateTime: 'v_time',
  choice: 'v_text',
  reference: 'v_id',
  user: 'v_id',
  orgUnit: 'v_id',
  legalEntity: 'v_id',
  text: 'v_text',
  email: 'v_text',
  phone: 'v_text',
  url: 'v_text',
};

/** The field types the index keeps; for every other type the `indexed` flag has no effect. */
export const INDEX_FIELD_TYPES: readonly FieldTypeKey[] = [
  'number',
  'date',
  'dateTime',
  'choice',
  'reference',
  'user',
  'orgUnit',
  'legalEntity',
  'text',
  'email',
  'phone',
  'url',
];

/**
 * The text types the index keeps (design part-02 2.18). Their entry is the first
 * `TEXT_ENTRY_LENGTH` characters of the value: it serves `eq` and `in` only (a lookup takes the
 * entries equal to the first characters of each value, and the full filter runs on the rows), and
 * never sorting, because the store sorts text by an ICU collation and `v_text` sorts by bytes.
 */
export const TEXT_INDEX_TYPES: readonly FieldTypeKey[] = ['text', 'email', 'phone', 'url'];

/** The characters of a text value its entry keeps. */
export const TEXT_ENTRY_LENGTH = 200;

/** True for a field whose entry is the shortened text of `TEXT_INDEX_TYPES`. */
export const isTextIndexField = (field: Pick<FieldDef, 'type'>): boolean =>
  TEXT_INDEX_TYPES.includes(field.type);

/** The SQL type of each value column, for the typed nulls of the other columns. */
export const COLUMN_CAST: Record<IndexColumn, string> = {
  v_num: 'numeric',
  v_date: 'date',
  v_time: 'timestamptz',
  v_text: 'text',
  v_id: 'uuid',
};
const COLUMNS = Object.keys(COLUMN_CAST) as IndexColumn[];

/**
 * The column that holds the field's value: the option id of a choice, the id of a reference, user,
 * org unit or legal entity.
 */
export function indexColumnOf(field: Pick<FieldDef, 'type'>): IndexColumn | null {
  return COLUMN_OF[field.type] ?? null;
}

/**
 * The value of the field over the row alias `r`, as filters and sorting read it (`fieldSql`); for
 * a text type its first `TEXT_ENTRY_LENGTH` characters. Only for a field of `INDEX_FIELD_TYPES`.
 */
export function indexValueSql(type: RecordTypeDef, field: FieldDef): string {
  const column = indexColumnOf(field);
  if (column === null) throw new Error(`field ${field.key} has a type the index does not keep`);
  const value = `(${fieldSql(type, field.id).sql})::${COLUMN_CAST[column]}`;
  return isTextIndexField(field) ? `left(${value}, ${TEXT_ENTRY_LENGTH})` : value;
}

/**
 * Keeps the index entries of one record after a write of the store, in the write's transaction.
 * The fields kept are the supported fields of the type that are flagged `indexed` or have a state
 * row; a flagged one without a state row gets one (`ready` false). Afterwards the record has an
 * entry exactly for each kept field with a value; a soft-deleted record has none. The entry of a
 * field that is no longer in the type is left alone while the record lives: its value cannot be
 * written while the field is gone and stays in the row, so the entry is still right when a
 * rollback brings the field back. A type without a supported field costs no query, nor does one
 * whose records are in its own table; otherwise at most two statements, whatever the field count.
 */
export async function maintainIndex(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  recordId: string,
): Promise<void> {
  await keepEntries(tx, type, recordId, false);
}

/**
 * `maintainIndex` for several records of one type at once (the recalculation of computed values,
 * step T07DS14a): afterwards each record of `recordIds` has the entries `maintainIndex` would
 * leave it, in at most two statements for all of them. `recordIds` are distinct.
 */
export async function maintainIndexMany(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  recordIds: readonly string[],
): Promise<void> {
  if (recordIds.length === 0) return;
  if (recordIds.length === 1) {
    await keepEntries(tx, type, recordIds[0] as string, false);
    return;
  }
  await keepEntries(tx, type, [...recordIds], true);
}

/**
 * The statements of `maintainIndex` (`many` false, `ids` one record id) and of
 * `maintainIndexMany` (`many` true, `ids` distinct record ids): the same statement over `= $3`
 * or `= any($3)`, where each entry of `vals`, `kept` and the deletion is matched by its record.
 */
async function keepEntries(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  ids: string | string[],
  many: boolean,
): Promise<void> {
  if (movedPlacement(type.id)) return;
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

  const params: unknown[] = [tx.tenantId, type.id, ids, flagged, fields.map((f) => f.id)];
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
  if (!many) {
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
    return;
  }
  await tx.query(
    `with vals as (
       select r.id as record_id, v.field_id, ${COLUMNS.map((c) => `v.${c}`).join(', ')}
         from ${tableOf(type)} r
        cross join lateral (values ${rows.join(', ')}) as v(field_id, ${list})
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.id = any($3::uuid[])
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
        where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.record_id = any($3::uuid[])
          and not exists (select 1 from kept
                           where kept.record_id = i.record_id and kept.field_id = i.field_id)
          and (i.field_id = any($5::uuid[])
               or not exists (select 1 from vals where vals.record_id = i.record_id))
     )
     insert into ${index} (tenant_id, type_id, record_id, field_id, ${list})
     select $1::uuid, $2::uuid, kept.record_id, kept.field_id, ${COLUMNS.map((c) => `kept.${c}`).join(', ')}
       from kept
     on conflict (tenant_id, type_id, record_id, field_id)
     do update set ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(', ')}`,
    params,
  );
}

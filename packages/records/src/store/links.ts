// Links between records (docs/contracts/records.md §1.8, §6.10; design part 03, D7 and D9). For
// every `reference` and `multiReference` value the store keeps one `tenant.record_links` row per
// pointed-at id, in the transaction of the save. The record's own value stays the source: the
// rows only answer "who points at this record" when it is deleted, and no read path returns
// them. The target of a reference is not checked when it is set (records.md §6.8).
import type { TenantWriteTx } from '@erp/db';
import type { FieldValue, RecordTypeDef, SchemaView } from '../contract.ts';
import { tableOf, UUID } from './get.ts';

/** The field types whose values point at records. */
const LINK_TYPES: ReadonlySet<string> = new Set(['reference', 'multiReference']);

type Changes = Record<string, [FieldValue | null, FieldValue | null]>;

/** The record ids of a stored `reference` or `multiReference` value, each once. */
function idsOf(value: FieldValue | null): string[] {
  const list: unknown[] = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  return [...new Set(list.filter((v): v is string => typeof v === 'string' && UUID.test(v)))];
}

/**
 * Brings the link rows of record `id` of `type` in line with the new values of `changes` (field id
 * to `[old, new]`, stored forms): for each changed `reference` or `multiReference` field the rows
 * of ids that are no longer in the value are deleted and the ids of the value get a row
 * (`on conflict do nothing`). The rows are compared with the new value itself, not with the old
 * one, so a row that is missing or left over is put right by the next save of the field. Every
 * row carries the tenant id of the writing transaction.
 */
export async function syncLinks(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  changes: Changes,
): Promise<void> {
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const [fieldId, change] of Object.entries(changes)) {
    const field = fields.get(fieldId);
    if (!field || !LINK_TYPES.has(field.type)) continue;
    const ids = JSON.stringify(idsOf(change[1]));
    await tx.query(
      `delete from tenant.record_links
       where tenant_id = $1::uuid and from_record_id = $2::uuid and field_id = $3::uuid
         and to_record_id not in (select jsonb_array_elements_text($4::jsonb)::uuid)`,
      [tx.tenantId, id, field.id, ids],
    );
    await tx.query(
      `insert into tenant.record_links
         (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
       select $1::uuid, $2::uuid, $3::uuid, $4::uuid, e::uuid
       from jsonb_array_elements_text($5::jsonb) e
       on conflict do nothing`,
      [tx.tenantId, type.id, id, field.id, ids],
    );
  }
}

/**
 * Deletes the link rows of record `id` of `type`: those whose `from_type_id` and `from_record_id`
 * are the record's. A record id is unique within the table of its type only (records.md §6.8), so
 * the type is part of the key (§1.8): the rows of a record of another type that has the same id
 * stay.
 */
export async function removeLinks(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  await tx.query(
    `delete from tenant.record_links
     where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid`,
    [tx.tenantId, type.id, id],
  );
}

/**
 * True when a live record other than the record itself points at record `id` of `type` through a
 * field of the published `schema` whose `onDelete` is `block` and whose `targetTypeId` is `type`
 * (design D9). Whether the caller may read the pointing record does not matter, and the answer
 * names nothing of it. The pointing rows are looked up per pointing type through `tableOf`, so a
 * pointing record that is deleted, of a type or field no longer in the schema, or a field
 * without `block` never blocks. Only the record itself is left out: a record of another type that
 * has the same id (ids are unique per table only) blocks like any other.
 */
export async function blockedBy(
  tx: TenantWriteTx,
  schema: SchemaView,
  type: RecordTypeDef,
  id: string,
): Promise<boolean> {
  for (const from of schema.types) {
    const fields = from.fields
      .filter((f) => LINK_TYPES.has(f.type) && f.onDelete === 'block' && f.targetTypeId === type.id)
      .map((f) => f.id);
    if (fields.length === 0) continue;
    const notItself = from.id === type.id ? 'and l.from_record_id <> $2::uuid' : '';
    const rows = await tx.query(
      `select 1 from tenant.record_links l
       join ${tableOf(from)} r on r.tenant_id = l.tenant_id and r.id = l.from_record_id
       where l.tenant_id = $1::uuid and l.to_record_id = $2::uuid
         and l.field_id in (select jsonb_array_elements_text($3::jsonb)::uuid)
         and l.from_type_id = $4::uuid ${notItself}
         and r.type_id = $4::uuid and r.deleted_at is null
       limit 1`,
      [tx.tenantId, id, JSON.stringify(fields), from.id],
    );
    if (rows.length > 0) return true;
  }
  return false;
}

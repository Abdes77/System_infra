// Attachments (docs/design/part-03.md D14, section 4.2). The value of an `attachment` field is the
// list of its file ids, stored in the record like any value; a file belongs to exactly one field of
// one record, written on its `tenant.file_objects` row (`type_id`, `record_id`, `field_id`). So
// history, merge, hidden and read-only fields work for attachments without code of their own, and
// what is left is to keep the file rows in line with the values, in the write's own transaction:
//
// - a save claims every id newly added to an attachment value: the id must name an attachment of
//   this tenant uploaded by the saving user, held by no record, whose bytes are not deleted and whose
//   status is `scanning` or `clean`. Every other id is refused with one code, `unknown_file`, so the
//   refusal tells nothing about why (another user's or tenant's file, a held, deleted, infected or
//   failed file, a logo). The claim is an `update … where record_id is null returning`: of two
//   saves that claim one file at once, the second waits for the first and then finds it held.
// - an id that leaves a value, and every file of a deleted record, gets `detached_at`; the daily
//   sweep removes the bytes 30 days later. A record id is unique only within its type's table, so
//   the type is part of every match, as in `removeLinks` and `freeUniqueKeys`.
import { type TenantWriteTx, ValidationError, type ValidationIssue } from '@erp/db';
import type { FieldValue, RecordTypeDef } from '../contract.ts';

type Changes = Record<string, [FieldValue | null, FieldValue | null]>;

/** The ids of a stored attachment value: an array of lower-case UUIDs, or nothing. */
function idsOf(value: FieldValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((x): x is string => typeof x === 'string'))];
}

/**
 * Brings the file rows of record `id` of `type` in line with the changed `attachment` fields of
 * `changes` (field id to `[old, new]`, stored forms): the ids added to a value are claimed for that
 * field of the record, the ids that left it are marked detached. `actor.userId` is the saving user
 * (null for a system write, which may add no file). An added id that cannot be claimed is
 * `ValidationError` with `{ path: <field id>, code: 'unknown_file' }` for each such field, raised
 * after every field was tried; the caller's transaction then rolls every claim back.
 */
export async function claimFiles(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  actor: { userId: string | null },
  changes: Changes,
): Promise<void> {
  const issues: ValidationIssue[] = [];
  for (const field of type.fields) {
    if (field.type !== 'attachment' || !Object.hasOwn(changes, field.id)) continue;
    const [before, after] = changes[field.id] as Changes[string];
    const old = idsOf(before);
    const now = idsOf(after);
    const added = now.filter((f) => !old.includes(f));
    const removed = old.filter((f) => !now.includes(f));
    if (removed.length > 0) {
      await tx.query(
        `update tenant.file_objects set detached_at = now()
         where tenant_id = $1::uuid and id = any($2::uuid[]) and type_id = $3::uuid
           and record_id = $4::uuid and field_id = $5::uuid and detached_at is null`,
        [tx.tenantId, removed, type.id, id, field.id],
      );
    }
    if (added.length === 0) continue;
    // A write without a user (a system write) never adds a file.
    if (actor.userId === null) {
      issues.push({ path: field.id, code: 'unknown_file' });
      continue;
    }
    const claimed = await tx.query<{ id: string }>(
      `update tenant.file_objects
          set type_id = $3::uuid, record_id = $4::uuid, field_id = $5::uuid,
              attached_at = now(), detached_at = null
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
          and uploaded_by = $6::uuid and record_id is null and deleted_at is null
          and status in ('scanning', 'clean')
        returning id::text as id`,
      [tx.tenantId, added, type.id, id, field.id, actor.userId],
    );
    if (claimed.length !== added.length) issues.push({ path: field.id, code: 'unknown_file' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
}

/**
 * Marks every file of the deleted record `id` of `type` detached, of every field, matched by type
 * and record: a record id is unique within the table of its type only.
 */
export async function detachFiles(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  await tx.query(
    `update tenant.file_objects set detached_at = now()
     where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
       and detached_at is null`,
    [tx.tenantId, type.id, id],
  );
}

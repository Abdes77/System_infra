// The steps every write of the store takes after its row (design part 03, section 4.2): the search
// index, the record index, the link rows and the history row, in the write's own transaction.
// `create`, `update` and `remove` of `write.ts` and every system write (`applyDeleteRules` of
// `links.ts`) call these two functions and nothing of the four steps on their own, so a step added
// later (files) is added here once and runs on every path. An erasure (`erase.ts`)
// calls `afterErase`. T03S08 added the unique keys: a save
// writes the keys of its changed unique fields (and is refused with `not_unique` when another
// record holds the value), a delete frees the record's keys.
import { type TenantWriteTx, ValidationError } from '@erp/db';
import type { FieldValue, RecordTypeDef, Values } from '../contract.ts';
import { claimFiles, detachFiles, letFilesGo } from './attachments.ts';
import { indexTableOf } from './get.ts';
import { type VersionRow, writeVersion, writeVersions } from './history.ts';
import { maintainIndex, maintainIndexMany } from './index-entries.ts';
import { removeLinks, syncLinks, syncLinksMany } from './links.ts';
import { removeSearchIndex, syncSearchIndex, syncSearchIndexMany } from './search.ts';
import { freeKeysOf, freeUniqueKeys, syncUniqueKeys, syncUniqueKeysMany } from './unique.ts';

/** Field id to `[old, new]`, stored forms: the `changes` of the write's audit row. */
export type WriteChanges = Record<string, [FieldValue | null, FieldValue | null]>;

/**
 * After a create or an update wrote the row of record `id` of `type`: the search index and the
 * record index follow the stored values `raw.vals`, the link rows follow the changed `reference`
 * and `multiReference` fields of `changes`, the unique keys follow the changed fields with
 * `unique` (`ValidationError` `not_unique` when another live record holds a value), the file rows
 * follow the changed `attachment` fields (`ValidationError` `unknown_file` for an added id that
 * cannot be claimed: by `version.actorUserId`, the saving user, only their own uploads; by a
 * system write, with neither a user nor a staff member, only files with `uploaded_by` null; by a
 * staff write without a user, none), and `version` is written as the history row.
 *
 * `newRowAllowed` is the caller's permission check on the new row (permissions.md §4.2, §4.3 step
 * 4); a system write has none. It runs once the link rows follow the new values, so a link-rule
 * branch through a `multiReference` field sees them (design part 12, 2.9), and before the unique
 * keys and the files, which are refused only after the permission checks (records.md §6.8): a
 * caller who may not save this row learns nothing about the values or files of other records.
 */
export async function afterSave(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  raw: { vals?: Values | null },
  changes: WriteChanges,
  version: VersionRow,
  newRowAllowed?: () => Promise<void>,
): Promise<void> {
  await syncSearchIndex(tx, type, id, raw.vals ?? {});
  await maintainIndex(tx, type, id);
  await syncLinks(tx, type, id, changes);
  if (newRowAllowed) await newRowAllowed();
  await syncUniqueKeys(tx, type, id, changes);
  await claimFiles(
    tx,
    type,
    id,
    { userId: version.actorUserId ?? null, staffId: version.actorStaffId ?? null },
    changes,
  );
  await writeVersion(tx, version);
}

/** One row of a write of several: what `afterSave` takes for it. */
export interface SavedRow {
  id: string;
  raw: { vals?: Values | null };
  changes: WriteChanges;
  version: VersionRow;
}

/** The refusal `error` of one row of several, with the row's id as its `rowId`. */
export function ofRow<E>(error: E, rowId: string): E {
  return error instanceof Error ? Object.assign(error, { rowId }) : error;
}

/**
 * `afterSave` for the rows of one system write (distinct ids of one type): the same steps, each for
 * all rows at once, so the number of statements does not grow with the number of rows. Only the
 * files go row by row: a row that changes no `attachment` field sends no statement for them.
 * `refusal` is what the refusal of one row is thrown as, by default with its id (`ofRow`).
 */
export async function afterSaveMany(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  rows: readonly SavedRow[],
  refusal: (error: unknown, id: string) => unknown = ofRow,
): Promise<void> {
  await syncSearchIndexMany(
    tx,
    type,
    rows.map(({ id, raw }) => ({ id, values: raw.vals })),
  );
  await maintainIndexMany(
    tx,
    type,
    rows.map((r) => r.id),
  );
  await syncLinksMany(tx, type, rows);
  const refused = await syncUniqueKeysMany(tx, type, rows);
  if (refused) throw refusal(new ValidationError(refused.issues), refused.id);
  for (const { id, version, changes } of rows) {
    const actor = { userId: version.actorUserId ?? null, staffId: version.actorStaffId ?? null };
    await claimFiles(tx, type, id, actor, changes).catch((error: unknown) => {
      throw refusal(error, id);
    });
  }
  await writeVersions(
    tx,
    rows.map((r) => r.version),
  );
}

/**
 * After a remove set `deleted_at` on record `id` of `type`: its own link rows and unique keys are
 * released, its files are detached, its search row and index entries go (a soft-deleted record has none), and `version` is written as
 * the history row.
 */
export async function afterRemove(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  version: VersionRow,
): Promise<void> {
  await removeLinks(tx, type, id);
  await freeUniqueKeys(tx, type, id);
  await detachFiles(tx, type, id);
  await removeSearchIndex(tx, type.id, id);
  await maintainIndex(tx, type, id);
  await writeVersion(tx, version);
}

/** Fields whose values left a record. */
export interface ErasedFields {
  /** Fields by id, of the type or not. */
  ids: readonly string[];
  /** When given: every field that is not one of these too. */
  known: readonly string[] | null;
}

/**
 * After an erasure (`eraseRecordValues`) emptied `fields` of record `id` of `type`, live or deleted:
 * their link rows, unique keys and files are released and, with `index`, the search row and the index
 * entries follow the stored values `values` (`null`: a deleted record, which has neither). Resolves
 * to the ids of the files whose bytes are still stored. The history row is written by the caller: an
 * erasure that finds nothing writes none, and its side tables are brought in line all the same.
 */
export async function afterErase(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  change: { fields: ErasedFields; values: Values | null; index: boolean },
): Promise<string[]> {
  const { fields, values } = change;
  const params = [tx.tenantId, type.id, id, fields.ids, fields.known];
  await tx.query(
    `delete from tenant.record_links
      where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid
        and (field_id = any($4::uuid[]) or field_id <> all($5::uuid[]))`,
    params,
  );
  await freeKeysOf(tx, type, id, fields);
  const files = await letFilesGo(tx, type, id, fields);
  if (!change.index) return files;
  if (values === null) await removeSearchIndex(tx, type.id, id);
  else await syncSearchIndex(tx, type, id, values);
  // `maintainIndex` leaves the entry of a field the type no longer has; the other fields get theirs
  // again from the row.
  await tx.query(
    `delete from ${indexTableOf()}
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        and (field_id = any($4::uuid[]) or field_id <> all($5::uuid[]))`,
    params,
  );
  await maintainIndex(tx, type, id);
  return files;
}

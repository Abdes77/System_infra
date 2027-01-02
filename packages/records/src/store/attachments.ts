// Attachments (docs/design/part-03.md D14, section 4.2). The value of an `attachment` field is the
// list of its file ids, stored in the record like any value; a file belongs to exactly one field of
// one record, written on its `tenant.file_objects` row (`type_id`, `record_id`, `field_id`). So
// history, merge, hidden and read-only fields work for attachments without code of their own, and
// what is left is to keep the file rows in line with the values, in the write's own transaction:
//
// - a save claims every id newly added to an attachment value: the id must name an attachment of
//   this tenant uploaded by the saving user, held by no record, whose bytes are not deleted and whose
//   status is `scanning` or `clean`. A system write (neither a user nor a staff member) claims only
//   a file no user uploaded (`uploaded_by` null: written by the server's system-file writer, such
//   as an inbox picture), so a user never claims such a file and a system write never a user's; a
//   staff write without a user claims nothing. Every other id is refused with one code,
//   `unknown_file`, so the refusal tells nothing about why (another user's or tenant's file, a
//   held, deleted, infected or failed file, a logo). The claim is an
//   `update … where record_id is null returning`: of two saves that claim one file at once, the
//   second waits for the first and then finds it held.
// - an id that leaves a value, and every file of a deleted record, gets `detached_at`; the daily
//   sweep removes the bytes 30 days later. A record id is unique only within its type's table, so
//   the type is part of every match, as in `removeLinks` and `freeUniqueKeys`.
// - a file is read only through the record that holds it (`attachedFiles`, `fileForDownload`;
//   permissions.md §5.4): the record through the caller's own store, the field an `attachment`
//   field the caller sees, the id in that value, the row claimed for exactly that type, record
//   and field. The server's `files.info` and `files.download` and the permission matrix of part 03
//   use these two functions, so the matrix proves the gate the procedures run (step T03S21).
import {
  ForbiddenError,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import {
  type AccessPolicy,
  type FieldDef,
  type FieldValue,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../contract.ts';
import type { ErasedFields } from './after-write.ts';

type Changes = Record<string, [FieldValue | null, FieldValue | null]>;

/** The ids of a stored attachment value: an array of lower-case UUIDs, or nothing. */
function idsOf(value: FieldValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((x): x is string => typeof x === 'string'))];
}

/**
 * Brings the file rows of record `id` of `type` in line with the changed `attachment` fields of
 * `changes` (field id to `[old, new]`, stored forms): the ids added to a value are claimed for that
 * field of the record, the ids that left it are marked detached. `actor.userId` is the saving user,
 * who may add only files they uploaded; a system write (no user, no staff member) may add only
 * files with `uploaded_by` null, and a staff write without a user none. An added id that cannot
 * be claimed is `ValidationError` with `{ path: <field id>, code: 'unknown_file' }` for each such
 * field, raised after every field was tried; the caller's transaction then rolls every claim back.
 */
export async function claimFiles(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  actor: { userId: string | null; staffId?: string | null },
  changes: Changes,
): Promise<void> {
  const system = actor.userId === null && (actor.staffId ?? null) === null;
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
    // A staff write without a user never adds a file.
    if (actor.userId === null && !system) {
      issues.push({ path: field.id, code: 'unknown_file' });
      continue;
    }
    // A user claims only their own uploads; a system write only files no user uploaded
    // (`uploaded_by` null). `is not distinct from` keeps the two apart in one statement.
    const claimed = await tx.query<{ id: string }>(
      `update tenant.file_objects
          set type_id = $3::uuid, record_id = $4::uuid, field_id = $5::uuid,
              attached_at = now(), detached_at = null
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
          and uploaded_by is not distinct from $6::uuid and record_id is null
          and deleted_at is null and status in ('scanning', 'clean')
        returning id::text as id`,
      [tx.tenantId, added, type.id, id, field.id, system ? null : actor.userId],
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

/**
 * Detaches the files that `fields` of record `id` of `type` hold or held, those of a value of before
 * included, and answers the ids of those whose bytes are still stored, detached before or not.
 */
export async function letFilesGo(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  fields: ErasedFields,
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `update tenant.file_objects set detached_at = coalesce(detached_at, now())
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        and (field_id = any($4::uuid[]) or field_id <> all($5::uuid[])) and deleted_at is null
      returning id::text as id`,
    [tx.tenantId, type.id, id, fields.ids, fields.known],
  );
  return rows.map((r) => r.id).sort();
}

// ---------- reading a file through its record ----------

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a file read through its record needs: the caller's store, schema and policy, the tenant. */
export interface AttachmentAccess {
  db: TenantDb;
  /** The caller's own store: an unreadable record is no record, a hidden field has no value. */
  store: RecordStore;
  schema: SchemaView;
  policy: AccessPolicy;
}

/**
 * `scan_detail` of a `failed` file the scanner said it can never judge (a password-protected file,
 * for example). It stays with its record and keeps its bytes; it is never served.
 */
export const UNCHECKABLE_DETAIL = 'cannot be scanned';

/** A file row held by one field of one record. */
export interface HeldFile {
  id: string;
  name: string;
  size: number;
  contentType: string;
  status: string;
  createdAt: string;
  /** The bytes were removed (`deleted_at` set). */
  deleted: boolean;
  /** Stored, but the scanner cannot judge it (`UNCHECKABLE_DETAIL`). */
  uncheckable: boolean;
}

/** Why a file the caller may reach gets no link: not scanned yet, impossible to check, or refused. */
export type DownloadRefusal = 'file_not_ready' | 'file_not_checkable' | 'file_blocked';
export type DownloadCheck = { file: HeldFile } | { refused: DownloadRefusal };

interface Visible {
  type: RecordTypeDef;
  recordId: string;
  field: FieldDef;
  ids: string[];
}

/**
 * The file ids of field `fieldId` of a record as the caller sees it: the record read through the
 * caller's store, the field an `attachment` field of the type that is not hidden from the caller.
 * `NotFoundError` when there is no such record or field.
 */
async function visibleIds(
  access: AttachmentAccess,
  typeId: string,
  recordId: string,
  fieldId: string,
): Promise<Visible> {
  const { store, schema, policy } = access;
  // An unknown type is `NotFoundError`; an unreadable or deleted record is null; a type the caller
  // may not read at all is `ForbiddenError` from `get`, and `NOT_FOUND` here like every other
  // refusal (permissions.md §5.4: a record the caller may not read is `NOT_FOUND`).
  const row = await store.get(typeId, recordId).catch((e: unknown) => {
    if (e instanceof ForbiddenError) throw new NotFoundError('record not found');
    throw e;
  });
  if (!row) throw new NotFoundError('record not found');
  const type = schema.types.find((t) => t.id === row.typeId);
  const field = type?.fields.find((f) => f.id === fieldId && f.type === 'attachment');
  const rule: TypePolicy | undefined = type ? (policy.types[type.id] ?? policy.all) : undefined;
  if (!type || !field || (rule?.hidden ?? []).includes(field.id)) {
    throw new NotFoundError('unknown field');
  }
  const value = row.values[field.id];
  const ids = Array.isArray(value)
    ? value.filter((x): x is string => typeof x === 'string' && FILE_ID.test(x))
    : [];
  return { type, recordId: row.id, field, ids };
}

type HeldRow = {
  id: string;
  name: string;
  size: string | number;
  content_type: string;
  status: string;
  created_at: Date | string;
  deleted_at: Date | string | null;
  scan_detail: string | null;
};

/** The rows of `ids` claimed by exactly the field of the record, in the order of `ids`. */
async function heldFiles(db: TenantDb, seen: Visible, ids: readonly string[]): Promise<HeldFile[]> {
  if (ids.length === 0) return [];
  const rows = await db.read((tx) =>
    tx.query<HeldRow>(
      `select id::text as id, name, size, content_type, status, created_at, deleted_at,
              scan_detail
         from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
          and type_id = $3::uuid and record_id = $4::uuid and field_id = $5::uuid`,
      [tx.tenantId, ids, seen.type.id, seen.recordId, seen.field.id],
    ),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [
      {
        id: r.id,
        name: r.name,
        size: Number(r.size),
        contentType: r.content_type,
        status: r.status,
        createdAt: new Date(r.created_at).toISOString(),
        deleted: r.deleted_at !== null,
        uncheckable:
          r.status === 'failed' && r.deleted_at === null && r.scan_detail === UNCHECKABLE_DETAIL,
      },
    ];
  });
}

/**
 * The files of attachment field `fieldId` of record `recordId` of `typeId` as the caller sees the
 * record, in the order of the value. `NotFoundError` for an unreadable or unknown record and for
 * a field that is hidden from the caller or no attachment field.
 */
export async function attachedFiles(
  access: AttachmentAccess,
  typeId: string,
  recordId: string,
  fieldId: string,
): Promise<HeldFile[]> {
  const seen = await visibleIds(access, typeId, recordId, fieldId);
  return heldFiles(access.db, seen, seen.ids);
}

/**
 * Whether file `fileId` of attachment field `fieldId` of a record may be given a link: the file
 * as `attachedFiles` reaches it (`NotFoundError` when it does not), and only a `clean` file whose
 * bytes are stored. A file still `scanning` is `file_not_ready`, one the scanner
 * cannot judge `file_not_checkable`; any other file is `file_blocked`.
 */
export async function fileForDownload(
  access: AttachmentAccess,
  input: { typeId: string; recordId: string; fieldId: string; fileId: string },
): Promise<DownloadCheck> {
  const seen = await visibleIds(access, input.typeId, input.recordId, input.fieldId);
  const fileId = input.fileId.toLowerCase();
  if (!seen.ids.includes(fileId)) throw new NotFoundError('unknown file');
  const [file] = await heldFiles(access.db, seen, [fileId]);
  if (!file) throw new NotFoundError('unknown file');
  if (file.deleted) return { refused: 'file_blocked' };
  if (file.status === 'scanning') return { refused: 'file_not_ready' };
  if (file.uncheckable) return { refused: 'file_not_checkable' };
  if (file.status !== 'clean') return { refused: 'file_blocked' };
  return { file };
}

// Files a module holds outside any record (docs/design/part-50.md section 4 "Files" and "Guard";
// autobuild/SPEC.md Q50.107; records.md §1.8 and §6.8): the photos of a checklist, the files of a
// message. The row of `tenant.file_objects` stays what it is, a file of kind `attachment`, and its
// columns say who has it:
//
// - taken: `uploaded_by` null, `attached_at` set, `record_id` null. No record can claim it (the
//   claim asks for an empty `attached_at`), the sweep leaves it alone, and `files.info`,
//   `files.download` and `files.pending` know it as little as an unknown one;
// - let go: `detached_at` set too. Nobody can claim or take it again, and the next `files.sweep`
//   removes its bytes (its rule `released`). An upload link that still works could put them back;
//   the first sweep after the link has ended removes those too (`last_look`), and nothing can
//   write under that id from then on.
//
// Which thing holds the file, who uploaded it and who may see it is written in the tables of the
// module, never here: a module shows a file through a procedure of its own, which reads the subject
// first and signs only a `clean` one. None of these functions sets a record.
//
// Every function runs inside a change of the caller, which has asked for the right and writes the
// audit row and the event. The rows of the files are locked by id and last: whoever calls has
// taken every other lock before (records, then the module's own rows).
import { type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { cleanFileName } from './detect.ts';

/** The change of the caller. */
export interface FileChange {
  tx: TenantWriteTx;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One refusal for every reason, so it tells nothing about a file of somebody else. */
const unknownFile = (path: string): ValidationError =>
  new ValidationError([{ path, code: 'unknown_file' }]);

/** Holds the rows until the caller's change ends, in the order of their ids. */
const lockFiles = (tx: TenantWriteTx, ids: readonly string[]): Promise<unknown> =>
  tx.query(
    `select id from tenant.file_objects
      where tenant_id = $1::uuid and id = any($2::uuid[])
      order by id for update`,
    [tx.tenantId, ids],
  );

// ---------- who gives files up ----------

/** Something that keeps files until another module takes them (the uploads of a link). */
export interface FileHolder {
  /**
   * Gives up those of `fileIds` that the holder's thing `id` has and may hand on, in one conditional
   * update of the holder's own rows, and answers their ids: of two takers at once the second finds
   * nothing left. It runs in the change of the taker and is rolled back with it, and never touches
   * `tenant.file_objects`.
   */
  giveUp(tx: TenantWriteTx, i: { id: string; fileIds: readonly string[] }): Promise<string[]>;
}

const HOLDER_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const holders = new Map<string, FileHolder>();

/** Adds a holder. Answers what removes it again; a key twice is an error of the code. */
export function registerFileHolder(key: string, holder: FileHolder): () => void {
  if (!HOLDER_KEY.test(key)) throw new TypeError(`registerFileHolder: "${key}" is no key`);
  if (holders.has(key)) throw new Error(`registerFileHolder: "${key}" is there already`);
  holders.set(key, holder);
  return () => {
    if (holders.get(key) === holder) holders.delete(key);
  };
}

// ---------- taking and letting go ----------

/** Whose files are taken: the uploads of a person (their user id), or what a holder's thing has. */
export type TakenFrom = string | { holder: string; id: string };

export interface TakenFile {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** A file still `scanning` may be taken; it is shown to nobody before it is `clean`. */
  status: 'scanning' | 'clean';
}

/**
 * Takes the files into the keeping of the calling module and answers them in the order of
 * `fileIds`: the person's own uploads that nobody holds or held, or those the named holder gives
 * up. All or none: with one that cannot be taken, for whatever reason, and with an id named twice,
 * it is `ValidationError` `unknown_file` of `fileIds`, which rolls the caller's change back.
 */
export async function takeFiles(
  { tx }: FileChange,
  { fileIds, by }: { fileIds: readonly string[]; by: TakenFrom },
): Promise<TakenFile[]> {
  if (fileIds.length === 0) return [];
  const ids = fileIds.map((id) => id.toLowerCase());
  if (!ids.every((id) => UUID.test(id))) throw unknownFile('fileIds');
  let person: string | null = null;
  let given: string[] = [];
  if (typeof by === 'string') {
    person = by;
  } else {
    const holder = holders.get(by.holder);
    if (!holder) throw new Error(`takeFiles: no holder "${by.holder}" is registered`);
    // Before the files are locked: the holder locks its own rows.
    given = await holder.giveUp(tx, { id: by.id, fileIds: ids });
  }
  await lockFiles(tx, ids);
  const rows = await tx.query<{
    id: string;
    name: string;
    content_type: string;
    size: string | number;
    status: TakenFile['status'];
  }>(
    `update tenant.file_objects set uploaded_by = null, attached_at = now()
      where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
        and status in ('scanning', 'clean') and deleted_at is null
        and record_id is null and detached_at is null
        and ((attached_at is null and uploaded_by = $3::uuid)
          or (attached_at is not null and uploaded_by is null and id = any($4::uuid[])))
      returning id::text as id, name, content_type, size, status`,
    [tx.tenantId, ids, person, given],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (byId.size !== ids.length) throw unknownFile('fileIds');
  return ids.map((id) => {
    const row = byId.get(id);
    if (!row) throw unknownFile('fileIds');
    return {
      id,
      name: row.name,
      contentType: row.content_type,
      size: Number(row.size),
      status: row.status,
    };
  });
}

/**
 * Lets go of files a module holds, for good; answers how many. The caller names only files of its
 * own rows. One that was let go before, one a record holds and one nobody took are left as they
 * are, so it may be done again.
 */
export async function releaseFiles(
  { tx }: FileChange,
  { fileIds }: { fileIds: readonly string[] },
): Promise<number> {
  const ids = fileIds.map((id) => id.toLowerCase()).filter((id) => UUID.test(id));
  if (ids.length === 0) return 0;
  await lockFiles(tx, ids);
  const rows = await tx.query(
    `update tenant.file_objects set detached_at = now()
      where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
        and record_id is null and attached_at is not null and detached_at is null
      returning id`,
    [tx.tenantId, ids],
  );
  return rows.length;
}

// ---------- files the server makes ----------

/**
 * Writes the row of a file the server is about to make for the calling module (a small picture, a
 * report), held from the start; answers its id. The order is: this in one change, then the bytes
 * under that id, then `heldFileStored` in another change. A run killed in between leaves a row that
 * `files.sweep` makes `failed` after 24 hours and whose bytes, if any, it removes.
 */
export async function heldFile(
  { tx }: FileChange,
  i: { fileName: string; contentType: string; size: number; sha256: string },
): Promise<{ fileId: string }> {
  const fileId = newId();
  await tx.query(
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by, attached_at)
     values ($1::uuid, $2::uuid, 'attachment', $3, $4, $5::bigint, $6, 'uploading', null, now())`,
    [tx.tenantId, fileId, cleanFileName(i.fileName) || 'file', i.contentType, i.size, i.sha256],
  );
  return { fileId };
}

/**
 * The bytes of a `heldFile` are stored: it is `clean`, since the server made them itself. A file that
 * was let go or given up on meanwhile is `ValidationError` `unknown_file`: the caller's change is
 * rolled back, and the caller removes the bytes it wrote.
 */
export async function heldFileStored(tx: TenantWriteTx, fileId: string): Promise<void> {
  const rows = await tx.query(
    `update tenant.file_objects set status = 'clean'
      where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
        and status = 'uploading' and uploaded_by is null and deleted_at is null
        and record_id is null and attached_at is not null and detached_at is null
      returning id`,
    [tx.tenantId, fileId],
  );
  if (rows.length === 0) throw unknownFile('fileId');
}

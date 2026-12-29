// Files a job keeps for a person until a record takes them (docs/design/part-40-settings.md 4.2):
// `keepBytes` stores, `scanKept` judges, `dropKept` removes. A kept file has a kind of its own, so
// no procedure lists, serves or attaches it.
//
// The place of the bytes follows from the file id, so these rules keep bytes nobody scanned from
// standing under a file that is `clean`:
// - Size and hash of a row are written by its insert and by no update, and a row is never deleted.
//   Whoever writes to the store has compared them with his own bytes, a copy the caller cannot
//   change, so every write of one id, late or repeated, puts the same bytes there.
// - `scanKept` compares the stored bytes with the row before it asks the scanner.
// - A status only moves on (`uploading`, `scanning`, a verdict), and `deleted_at` is never taken
//   back. Every update names the status it leaves; one that finds no row writes nothing, and its
//   caller answers from the row as it is by then.
// Audit rows and events hold ids, size, type and status, never the name or the bytes.
import { createHash } from 'node:crypto';
import {
  type Actor,
  commitChange,
  type Json,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { type ObjectRef, type ObjectStore, objectStore } from '../adapters/object-store.ts';
import { type ScanResult, scanFile } from '../adapters/scan.ts';
import {
  ATTACHMENT_TYPES,
  cleanFileName,
  DETECT_BYTES,
  detectType,
  extensionOf,
  type FileStatus,
  MAX_ATTACHMENT_BYTES,
  nameFitsType,
} from '../files/detect.ts';
import { SCAN_GIVE_UP_SECONDS } from '../jobs/file-jobs.ts';

/** The kind of a kept file in `tenant.file_objects`, until `releaseForAttach` changes it. */
export const INTAKE_FILE_KIND = 'intake_file';
/** The kind `releaseForAttach` gives it. */
const ATTACHMENT_KIND = 'attachment';
/** Objects removed at the same time. */
const REMOVE_CONCURRENCY = 8;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type KeepResult =
  | { ok: true }
  | { ok: false; reason: 'file_type' | 'file_size' | 'empty' | 'taken' };

const TAKEN: KeepResult = { ok: false, reason: 'taken' };

/** The person the files belong to; a call without one is an error of the program. */
function personOf(actor: Actor): string {
  if (!actor.userId) throw new TypeError('kept-files: the actor must be a person');
  return actor.userId;
}

/** The active store, or an error: nothing is kept, judged or removed without one. */
function storeOf(): ObjectStore {
  const store = objectStore();
  if (!store) throw new Error('kept-files: no object store is configured');
  return store;
}

const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

// ---------- the row ----------

type KeptRow = {
  kind: string;
  status: FileStatus;
  content_type: string;
  size: string | number;
  sha256: string | null;
  uploaded_by: string | null;
  deleted: boolean;
  /** 24 hours or more since `created_at`, by the clock of the database that wrote it. */
  expired: boolean;
};

/** The file row of this workspace, whatever its kind and whoever's it is. */
async function rowOf(db: TenantDb, fileId: string): Promise<KeptRow | undefined> {
  const [row] = await db.read((tx: TenantReadTx) =>
    tx.query<KeptRow>(
      `select kind, status, content_type, size, sha256, uploaded_by::text as uploaded_by,
              deleted_at is not null as deleted,
              created_at <= now() - make_interval(secs => $3::int) as expired
         from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, fileId, SCAN_GIVE_UP_SECONDS],
    ),
  );
  return row;
}

/** Thrown inside a change that found no row to change: the change is rolled back. */
class NothingChanged extends Error {
  constructor() {
    super('kept-files: no row to change');
    this.name = 'NothingChanged';
  }
}

/**
 * Commits one change of kept files whose statement answers the ids it changed. Answers those ids;
 * when there are none, nothing is written, no audit row and no event either.
 */
async function change(
  db: TenantDb,
  actor: Actor,
  q: {
    action: string;
    topic: string;
    objectId: string;
    detail: (ids: string[]) => Json;
    run: (tx: TenantWriteTx) => Promise<{ id: string }[]>;
  },
): Promise<string[]> {
  try {
    return await commitChange(db, {
      actor,
      action: q.action,
      object: { kind: 'file', id: q.objectId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const rows = await q.run(tx);
        if (rows.length === 0) throw new NothingChanged();
        return rows.map((r) => r.id);
      },
      audit: q.detail,
      events: (ids) => [{ topic: q.topic, payload: q.detail(ids) }],
    });
  } catch (error) {
    if (error instanceof NothingChanged) return [];
    throw error;
  }
}

// ---------- keepBytes ----------

/** The attachment type the bytes are, when it is the one the name's extension stands for. */
async function typeOf(name: string, bytes: Uint8Array): Promise<string | null> {
  const extension = extensionOf(name);
  const claimed = ATTACHMENT_TYPES.find((t) => t.extensions.includes(extension));
  if (!claimed) return null;
  const found = await detectType(bytes.subarray(0, DETECT_BYTES), claimed.contentType, {
    whole: bytes.length <= DETECT_BYTES,
  });
  return found && nameFitsType(name, found) ? found : null;
}

/** Stores `f.bytes` under the id the caller gives; never replaces bytes that were judged. */
export async function keepBytes(
  db: TenantDb,
  actor: Actor,
  f: { fileId: string; name: string; bytes: Uint8Array },
): Promise<KeepResult> {
  const { fileId } = f;
  const userId = personOf(actor);
  if (!UUID.test(fileId)) throw new TypeError('kept-files: the file id must be a lower-case UUID');
  const size = f.bytes.byteLength;
  if (size === 0) return { ok: false, reason: 'empty' };
  if (size > MAX_ATTACHMENT_BYTES) return { ok: false, reason: 'file_size' };
  // A copy, before anything is awaited: a caller that reuses its buffer meanwhile would have other
  // bytes written than those judged and hashed here, under a file that may be `clean` by then.
  const bytes = new Uint8Array(f.bytes);
  const name = cleanFileName(f.name);
  const detected = await typeOf(name, bytes);
  if (!detected) return { ok: false, reason: 'file_type' };
  const store = storeOf();
  const sha256 = sha256Of(bytes);
  const ref: ObjectRef = { tenantId: db.tenantId, fileId };
  /** Whether the row is this person's, with the size and hash of these bytes. */
  const isOurs = (row: KeptRow): boolean =>
    row.uploaded_by === userId && Number(row.size) === size && row.sha256 === sha256;
  const isKept = (row: KeptRow): boolean =>
    !row.deleted && (row.status === 'scanning' || row.status === 'clean');

  // 1. The row, before any byte. Of two inserts of one id the second waits for the first's commit.
  const inserted = await change(db, actor, {
    action: 'file.keep.start',
    topic: 'files.kept.started',
    objectId: fileId,
    detail: () => ({ fileId, size, contentType: detected }),
    run: (tx) =>
      tx.query<{ id: string }>(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, $7, 'uploading', $8::uuid)
         on conflict do nothing
         returning id::text as id`,
        [tx.tenantId, fileId, INTAKE_FILE_KIND, name, detected, size, sha256, userId],
      ),
  });

  // 2. The id exists: only the same call, not finished, goes on.
  let contentType = detected;
  if (inserted.length === 0) {
    const row = await rowOf(db, fileId);
    if (!row || row.kind !== INTAKE_FILE_KIND || !isOurs(row)) return TAKEN;
    if (isKept(row)) return { ok: true };
    if (row.deleted || row.status !== 'uploading') return TAKEN;
    contentType = row.content_type;
  }

  // 3. The bytes, which are those of the row's hash.
  await store.write({ ...ref, contentType, bytes });

  // 4. Ready to be judged.
  const ready = await change(db, actor, {
    action: 'file.keep',
    topic: 'files.kept.stored',
    objectId: fileId,
    detail: () => ({ fileId, size, contentType, status: 'scanning' }),
    run: (tx) =>
      tx.query<{ id: string }>(
        `update tenant.file_objects set status = 'scanning'
          where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and uploaded_by = $4::uuid
            and status = 'uploading' and deleted_at is null
          returning id::text as id`,
        [tx.tenantId, fileId, INTAKE_FILE_KIND, userId],
      ),
  });
  if (ready.length > 0) return { ok: true };

  // The file went on without this call. Another run of it may have finished, and the file may be
  // released or held by a record since: its bytes stay. Judged or dropped: ours came too late.
  const row = await rowOf(db, fileId);
  const kinds = [INTAKE_FILE_KIND, ATTACHMENT_KIND];
  if (row && isOurs(row) && isKept(row) && kinds.includes(row.kind)) return { ok: true };
  if (!row || row.deleted || row.status === 'infected' || row.status === 'failed') {
    await store.remove(ref);
  }
  return TAKEN;
}

// ---------- scanKept ----------

/** What is wrong with the stored bytes of a `scanning` row, or null when they are the row's. */
async function differs(store: ObjectStore, ref: ObjectRef, row: KeptRow): Promise<string | null> {
  const stat = await store.stat(ref);
  if (!stat) return 'missing';
  if (stat.size !== Number(row.size)) return 'size';
  let sha256 = stat.sha256;
  if (!sha256) {
    // The store does not know the hash: it is taken from the bytes.
    const bytes = await store.read(ref);
    if (!bytes) return 'missing';
    sha256 = sha256Of(bytes);
  }
  return sha256 === row.sha256 ? null : 'hash';
}

/** An answer of the scanner, or `failed` when the file can have none. */
type Judgement = { verdict: ScanResult['verdict'] | 'failed'; detail?: string };

/** The verdict on the bytes of a `scanning` row, asked outside any transaction. */
async function judge(ref: ObjectRef, row: KeptRow): Promise<Judgement> {
  const store = storeOf();
  let result: ScanResult;
  try {
    const difference = await differs(store, ref, row);
    if (difference) return { verdict: 'failed', detail: `stored bytes: ${difference}` };
    result = await scanFile(ref);
  } catch (error) {
    if (!row.expired) throw error;
    result = { verdict: 'pending' };
  }
  if (result.verdict !== 'pending' || !row.expired) return result;
  const why = result.detail ? ` (${result.detail})` : '';
  return { verdict: 'failed', detail: `no verdict within 24 hours${why}` };
}

/** Removes the bytes of an `infected` or `failed` kept file, then sets `deleted_at`. */
async function finishRemoval(
  db: TenantDb,
  actor: Actor,
  userId: string,
  fileId: string,
  status: 'infected' | 'failed',
): Promise<void> {
  await storeOf().remove({ tenantId: db.tenantId, fileId });
  await change(db, actor, {
    action: 'file.keep.remove',
    topic: 'files.kept.removed',
    objectId: fileId,
    detail: () => ({ fileId, status }),
    run: (tx) =>
      tx.query<{ id: string }>(
        `update tenant.file_objects set deleted_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and uploaded_by = $4::uuid
            and status in ('infected', 'failed') and deleted_at is null
          returning id::text as id`,
        [tx.tenantId, fileId, INTAKE_FILE_KIND, userId],
      ),
  });
}

/** The verdict on a kept file; `pending` when it has to be asked for again. */
export async function scanKept(
  db: TenantDb,
  actor: Actor,
  fileId: string,
): Promise<'clean' | 'infected' | 'failed' | 'pending'> {
  const userId = personOf(actor);
  const row = UUID.test(fileId) ? await rowOf(db, fileId) : undefined;
  if (!row || row.uploaded_by !== userId) return 'failed';
  if (row.kind !== INTAKE_FILE_KIND) {
    // Released already, and the job runs again.
    const released = row.kind === ATTACHMENT_KIND && row.status === 'clean' && !row.deleted;
    return released ? 'clean' : 'failed';
  }
  if (row.deleted) return row.status === 'infected' ? 'infected' : 'failed';
  if (row.status === 'clean') return 'clean';
  if (row.status === 'infected' || row.status === 'failed') {
    await finishRemoval(db, actor, userId, fileId, row.status);
    return row.status;
  }

  const from = row.status;
  let result: Judgement;
  if (from === 'scanning') result = await judge({ tenantId: db.tenantId, fileId }, row);
  else if (row.expired) result = { verdict: 'failed', detail: 'not stored within 24 hours' };
  else result = { verdict: 'pending' };
  const { verdict, detail = null } = result;
  if (verdict === 'pending') return 'pending';

  const written = await change(db, actor, {
    action: 'file.keep.scan',
    topic: 'files.kept.scanned',
    objectId: fileId,
    detail: () => ({ fileId, status: verdict }),
    run: (tx) =>
      tx.query<{ id: string }>(
        `update tenant.file_objects set status = $5, scanned_at = now(), scan_detail = $6
          where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and uploaded_by = $4::uuid
            and status = $7 and deleted_at is null
          returning id::text as id`,
        [tx.tenantId, fileId, INTAKE_FILE_KIND, userId, verdict, detail, from],
      ),
  });
  // Dropped, judged or stored meanwhile: the row answers. It ends, as a status only moves on.
  if (written.length === 0) return scanKept(db, actor, fileId);
  if (verdict !== 'clean') await finishRemoval(db, actor, userId, fileId, verdict);
  return verdict;
}

// ---------- dropKept ----------

/** Marks the person's kept files deleted, then removes their bytes. */
export async function dropKept(db: TenantDb, actor: Actor, fileIds: string[]): Promise<void> {
  const userId = personOf(actor);
  const ids = [...new Set(fileIds.filter((id) => UUID.test(id)))];
  if (ids.length === 0) return;
  const store = storeOf();
  // An unfinished file becomes `failed`: `files.uploadStart` counts a person's `uploading` rows of
  // every kind, deleted ones too.
  const marked = await change(db, actor, {
    action: 'file.keep.drop',
    topic: 'files.kept.dropped',
    objectId: db.tenantId,
    detail: (dropped) => ({ fileIds: dropped }),
    run: (tx) =>
      tx.query<{ id: string }>(
        `update tenant.file_objects
            set deleted_at = now(),
                status = case when status = 'uploading' then 'failed' else status end
          where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = $3
            and uploaded_by = $4::uuid and deleted_at is null
          returning id::text as id`,
        [tx.tenantId, ids, INTAKE_FILE_KIND, userId],
      ),
  });
  // Files dropped or judged before, whose bytes a cut may have left. A file without `deleted_at`
  // is never taken from a read: it may be released, and held by a record, by now.
  const before = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text as id from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = $3
          and uploaded_by = $4::uuid and deleted_at is not null`,
      [tx.tenantId, ids, INTAKE_FILE_KIND, userId],
    ),
  );
  const gone = [...new Set([...marked, ...before.map((r) => r.id)])];
  const errors: unknown[] = [];
  for (let at = 0; at < gone.length; at += REMOVE_CONCURRENCY) {
    const results = await Promise.allSettled(
      gone
        .slice(at, at + REMOVE_CONCURRENCY)
        .map((fileId) => store.remove({ tenantId: db.tenantId, fileId })),
    );
    for (const r of results) if (r.status === 'rejected') errors.push(r.reason);
  }
  if (errors.length > 0) throw errors[0];
}

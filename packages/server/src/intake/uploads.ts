// The source files of a project (docs/design/part-40-core.md sections 3 and 4.3, decisions C15 and
// C16; autobuild/SPEC.md Q40.104, Q40.471): what a person uploads or pastes, and what the server adds
// itself.
//
// - A source file is a row of `tenant.file_objects` of a kind of its own, `intake_source`. The code
//   of attachments asks for `kind = 'attachment'` everywhere, so such a file never stands on a
//   record; no download link is ever signed for one, and no procedure answers the id of its file.
// - What arrives is what was announced: size and hash are compared with what the store holds. No
//   first bytes are judged and no job is queued here: the collect scans a file before it reads it.
// - A file goes one way only: `dropSourceFile` in the commit that drops it, then
//   `removeSourceBytes`.
// - The name is the customer's text. It stands in `intake_sources.name`, which goes with the source,
//   and nowhere else: not in the row of the file, which is never deleted, nor in an audit
//   entry, an event or a log line.
import { createHash } from 'node:crypto';
import { INTAKE_TEXT_MAX } from '@erp/api-contract';
import { intakeLimitsOf } from '@erp/config';
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { type ObjectStore, objectStore } from '../adapters/object-store.ts';
import { scrubError } from '../adapters/scrub.ts';
import { cleanFileName, extensionOf } from '../files/detect.ts';
import { checkQuota, type QuotaContext, STORAGE_BYTES } from '../limits/quota.ts';
import { UPLOAD_LINK_SECONDS } from '../procedures/files.ts';
import { deleteDocuments } from './document-store.ts';
import {
  change,
  IntakeConflictError,
  type IntakeSource,
  ownProject,
  ownProjectForUpdate,
  projectChanged,
  projectOwner,
  refuseActiveRun,
  refuseUnlessOpen,
  type SourceFile,
  sourceOfProject,
  touch,
} from './store.ts';

export interface SourceType {
  /** The first is the one a file is stored with. */
  mediaTypes: readonly string[];
  /**
   * Who reads it in the collect: as tables, or as documents. A project takes the latter only while the
   * workspace has `intake.documents`.
   */
  reader: 'tables' | 'documents';
}

/**
 * The files a project takes, by extension: the one list. How a file is read is decided by its bytes
 * in the collect, not here.
 */
export const SOURCE_TYPES: Readonly<Record<string, SourceType>> = {
  csv: { mediaTypes: ['text/csv'], reader: 'tables' },
  tsv: { mediaTypes: ['text/tab-separated-values'], reader: 'tables' },
  txt: { mediaTypes: ['text/plain'], reader: 'tables' },
  xlsx: {
    mediaTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    reader: 'tables',
  },
  vcf: { mediaTypes: ['text/vcard'], reader: 'tables' },
  json: { mediaTypes: ['application/json'], reader: 'tables' },
  zip: { mediaTypes: ['application/zip'], reader: 'tables' },
  pdf: { mediaTypes: ['application/pdf'], reader: 'documents' },
  docx: {
    mediaTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    reader: 'documents',
  },
  eml: { mediaTypes: ['message/rfc822'], reader: 'documents' },
  html: { mediaTypes: ['text/html'], reader: 'documents' },
  htm: { mediaTypes: ['text/html'], reader: 'documents' },
  jpg: { mediaTypes: ['image/jpeg'], reader: 'documents' },
  jpeg: { mediaTypes: ['image/jpeg'], reader: 'documents' },
  png: { mediaTypes: ['image/png'], reader: 'documents' },
  webp: { mediaTypes: ['image/webp'], reader: 'documents' },
  gif: { mediaTypes: ['image/gif'], reader: 'documents' },
};

/** The kind of a source file in `tenant.file_objects`. */
export const SOURCE_FILE_KIND = 'intake_source';
/** The most sources of one project, whatever their state. */
export const MAX_SOURCES = 20;

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);
const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function storeOrRefuse(): ObjectStore {
  const store = objectStore();
  if (!store) throw new IntakeConflictError('files_not_configured');
  return store;
}

// ---------- a new source ----------

/** A file that may come: its cleaned name, and the type it is stored with. */
interface Announced {
  name: string;
  contentType: string;
  size: number;
  /** Lower-case hex. */
  sha256: string;
}

/** What a caller says of the workspace; left out, a project takes no documents. */
interface Takes {
  /** The feature `intake.documents` is on. */
  documents?: boolean;
}
/** What a pasted text is read as (`intake_sources.read_as`), whichever reader its ending names. */
type ReadAs = 'text' | 'html';

/** The checks that need no database: type, size, a store. */
function announced(
  file: { name: string; size: number; sha256: string },
  limits: QuotaContext['limits'],
  { documents = false }: Takes,
): { file: Announced; store: ObjectStore } {
  const name = cleanFileName(file.name);
  const extension = extensionOf(name);
  const type = Object.hasOwn(SOURCE_TYPES, extension) ? SOURCE_TYPES[extension] : undefined;
  const contentType = type?.mediaTypes[0];
  if (contentType === undefined || (type?.reader === 'documents' && !documents))
    throw refuse('name', 'file_type');
  if (file.size < 1 || file.size > intakeLimitsOf(limits).fileBytes) {
    throw refuse('size', 'file_size');
  }
  const store = storeOrRefuse();
  return { file: { name, contentType, size: file.size, sha256: file.sha256.toLowerCase() }, store };
}

/** Writes the source and its file, both `uploading`; refused at `MAX_SOURCES`. */
async function insertSource(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
  file: Announced,
  readAs: ReadAs | null = null,
): Promise<SourceFile> {
  const { size, sha256 } = file;
  const id = newId();
  const fileId = newId();
  return commitChange(db, {
    ...change(actor, 'file.start', 'source', id),
    authorize: async () => {},
    apply: async (tx) => {
      // The project's row is locked, so of two starts at once the second counts the first.
      const project = await ownProjectForUpdate(tx, userId, projectId);
      refuseUnlessOpen(project);
      const [present] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.intake_sources
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [tx.tenantId, project.id],
      );
      if ((present?.n ?? 0) >= MAX_SOURCES) throw refuse('sources', 'too_many');
      await touch(tx, project.id);
      await tx.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
         values ($1::uuid, $2::uuid, $3, $3, $4, $5::bigint, $6, 'uploading', $7::uuid)`,
        [tx.tenantId, fileId, SOURCE_FILE_KIND, file.contentType, size, sha256, userId],
      );
      await tx.query(
        `insert into tenant.intake_sources (tenant_id, id, project_id, file_id, name, size, read_as)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::bigint, $7)`,
        [tx.tenantId, id, project.id, fileId, file.name, size, readAs],
      );
      return { id, projectId: project.id, fileId, size, sha256, state: 'uploading' as const };
    },
    audit: (source) => ({ projectId: source.projectId, sourceId: id, fileId }),
    events: (source) => [projectChanged(source.projectId)],
  });
}

/** `intake.files.start`: announces a file of the project of `userId`, and signs its upload link. */
export async function startSource(
  db: TenantDb,
  actor: Actor,
  userId: string,
  input: { projectId: string; name: string; size: number; sha256: string },
  quota: Omit<QuotaContext, 'tenantId'>,
  takes: Takes = {},
) {
  const project = await ownProject(db, userId, input.projectId);
  refuseUnlessOpen(project);
  const { file, store } = announced(input, quota.limits, takes);
  await checkQuota({ ...quota, tenantId: db.tenantId }, STORAGE_BYTES.key, file.size);
  const source = await insertSource(db, actor, userId, project.id, file);
  const { url, method, headers, expiresAt } = await store.signUpload({
    tenantId: db.tenantId,
    fileId: source.fileId,
    contentType: file.contentType,
    size: file.size,
    sha256: file.sha256,
    expiresInS: UPLOAD_LINK_SECONDS,
  });
  return { sourceId: source.id, upload: { url, method, headers }, expiresAt };
}

// ---------- the end of an upload ----------

/** Thrown inside a change when the source is no longer `uploading`: nothing is written. */
class Settled extends Error {
  constructor(readonly state: IntakeSource['state']) {
    super('intake: the upload has ended already');
    this.name = 'Settled';
  }
}

type Mismatch = 'missing' | 'size' | 'hash';

/** What the store holds against what was announced; null when it is the same. */
async function mismatchOf(
  store: ObjectStore,
  tenantId: string,
  source: SourceFile,
): Promise<Mismatch | null> {
  const ref = { tenantId, fileId: source.fileId };
  const stat = await store.stat(ref);
  if (!stat) return 'missing';
  if (stat.size !== source.size) return 'size';
  let { sha256 } = stat;
  if (sha256 === undefined) {
    // This store knows no hash, and nobody compares it later.
    const bytes = await store.read(ref);
    if (!bytes) return 'missing';
    sha256 = hashOf(bytes);
  }
  return sha256 === source.sha256 ? null : 'hash';
}

/** Ends an upload that is still open, one way or the other; `Settled` when it is not. */
async function settle(
  db: TenantDb,
  actor: Actor,
  userId: string,
  source: SourceFile,
  mismatch: Mismatch | null,
): Promise<void> {
  const ids = { projectId: source.projectId, sourceId: source.id, fileId: source.fileId };
  await commitChange(db, {
    ...change(actor, mismatch ? 'file.fail' : 'file.complete', 'source', source.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, source.projectId);
      const ended = await tx.query(
        `update tenant.intake_sources set state = $3, error_code = $4
          where tenant_id = $1::uuid and id = $2::uuid and state = 'uploading' returning 1`,
        [
          tx.tenantId,
          source.id,
          mismatch ? 'failed' : 'uploaded',
          mismatch ? 'file_content' : null,
        ],
      );
      if (ended.length === 0) {
        throw new Settled((await sourceOfProject(tx, project.id, source.id)).state);
      }
      refuseUnlessOpen(project);
      await touch(tx, project.id);
      if (mismatch) return dropSourceFile(tx, source.fileId);
      const kept = await tx.query(
        `update tenant.file_objects set status = 'scanning'
          where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and status = 'uploading'
          returning 1`,
        [tx.tenantId, source.fileId, SOURCE_FILE_KIND],
      );
      // Its file was dropped while the source stayed: there is nothing to read.
      if (kept.length === 0) throw new NotFoundError();
    },
    audit: () => (mismatch ? { ...ids, reason: mismatch } : ids),
    events: () => [projectChanged(source.projectId)],
  });
}

/**
 * `intake.files.complete`: the state of the source once its bytes were compared with what was
 * announced; `file_content` when they are not the same. A source whose upload has ended is
 * answered as it is, also when another call ended it at the same moment.
 */
export async function completeSource(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
  sourceId: string,
): Promise<IntakeSource['state']> {
  const project = await ownProject(db, userId, projectId);
  const source = await db.read((tx) => sourceOfProject(tx, project.id, sourceId));
  if (source.state !== 'uploading') return source.state;
  // Outside any transaction: what the store holds.
  const mismatch = await mismatchOf(storeOrRefuse(), db.tenantId, source);
  try {
    await settle(db, actor, userId, source, mismatch);
  } catch (error) {
    if (error instanceof Settled) return error.state;
    throw error;
  }
  if (mismatch === null) return 'uploaded';
  await removeSourceBytes(db, actor, source.fileId);
  throw refuse('sourceId', 'file_content');
}

/**
 * Adds a file the server holds (an attachment of an e-mail, a text) to a project, with the checks of
 * `startSource`; the source ends `uploaded`. An actor with a person adds to a project of that person
 * only; one without (a job) to any project of the tenant, in the name of the person who made it.
 */
export async function addSource(
  db: TenantDb,
  actor: Actor,
  input: {
    projectId: string;
    name: string;
    bytes: Uint8Array;
    /** The workspace's resolved limits. */
    limits: Readonly<Record<string, number>>;
    /** The request's counters, when there is a request. */
    usage?: QuotaContext['usage'];
    /** Set in the commit that writes the source. */
    readAs?: ReadAs;
  } & Takes,
): Promise<{ sourceId: string }> {
  const { bytes, limits, usage, documents, readAs } = input;
  const userId = actor.userId ?? (await projectOwner(db, input.projectId));
  const project = await ownProject(db, userId, input.projectId);
  refuseUnlessOpen(project);
  const { file, store } = announced(
    { name: input.name, size: bytes.byteLength, sha256: hashOf(bytes) },
    limits,
    { documents },
  );
  await checkQuota({ tenantId: db.tenantId, limits, usage }, STORAGE_BYTES.key, file.size);
  // The rows first: bytes without a row would be found by nobody when the process dies here.
  const source = await insertSource(db, actor, userId, project.id, file, readAs);
  try {
    await store.write({
      tenantId: db.tenantId,
      fileId: source.fileId,
      contentType: file.contentType,
      bytes,
    });
    await settle(db, actor, userId, source, null);
  } catch (error) {
    // Its person completed it once the bytes were there: it is in, and a run may read it already.
    if (error instanceof Settled && error.state !== 'failed') return { sourceId: source.id };
    // Nobody can go on with it: it goes, so that a caller that tries again does not fill the project.
    await discard(db, actor, source);
    throw error;
  }
  return { sourceId: source.id };
}

const TEXT_ENDINGS: Readonly<Record<ReadAs, string>> = { text: 'txt', html: 'html' };

/** `intake.documents.addText`: a pasted text becomes a file of the project of `userId`. */
export async function addText(
  db: TenantDb,
  actor: Actor,
  userId: string,
  input: { projectId: string; format: ReadAs; content: string; name?: string | undefined },
  on: Omit<QuotaContext, 'tenantId'> & {
    /** What the file is called when `name` leaves nothing. */
    unnamed: () => Promise<string>;
  },
): Promise<{ sourceId: string }> {
  const project = await ownProject(db, userId, input.projectId);
  refuseUnlessOpen(project);
  const { format, content } = input;
  if (content.length < 1 || content.length > INTAKE_TEXT_MAX) {
    throw refuse('content', 'text_length');
  }
  const ending = TEXT_ENDINGS[format];
  const name = cleanFileName(input.name ?? '') || (await on.unnamed());
  return addSource(db, actor, {
    projectId: project.id,
    name: extensionOf(name) === ending ? name : `${name}.${ending}`,
    bytes: new TextEncoder().encode(content),
    limits: on.limits,
    usage: on.usage,
    documents: true,
    readAs: format,
  });
}

// ---------- the way out ----------

/**
 * Deletes the row of a source with what was read of its document, and drops its file, inside a
 * transaction that holds the project.
 */
async function deleteSource(tx: TenantWriteTx, source: SourceFile): Promise<void> {
  const gone = await tx.query(
    `delete from tenant.intake_sources
      where tenant_id = $1::uuid and id = $2::uuid and project_id = $3::uuid returning 1`,
    [tx.tenantId, source.id, source.projectId],
  );
  if (gone.length === 0) throw new NotFoundError();
  await deleteDocuments(tx, { projectId: source.projectId, sourceId: source.id });
  await dropSourceFile(tx, source.fileId);
}

/** Takes back a source `addSource` could not finish; never throws, the sweep finds what is left. */
async function discard(db: TenantDb, actor: Actor, source: SourceFile): Promise<void> {
  try {
    await commitChange(db, {
      ...change(actor, 'file.discard', 'source', source.id),
      authorize: async () => {},
      apply: async (tx) => {
        await touch(tx, source.projectId);
        await deleteSource(tx, source);
      },
      audit: () => ({ projectId: source.projectId, sourceId: source.id, fileId: source.fileId }),
      events: () => [projectChanged(source.projectId)],
    });
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      console.error(`intake: source ${source.id} was not discarded`, scrubError(error));
    }
  }
  // Also when somebody else removed the source meanwhile: the write may have come after that.
  await removeSourceBytes(db, actor, source.fileId);
}

/** `intake.files.remove`: the source goes with its bytes, and its tables become `stale`. */
export async function removeSource(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
  sourceId: string,
): Promise<void> {
  const seen = await ownProject(db, userId, projectId);
  const source = await db.read((tx) => sourceOfProject(tx, seen.id, sourceId));
  await commitChange(db, {
    ...change(actor, 'file.remove', 'source', source.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.id);
      // A closed project may still lose a file; one on its way out is the sweep's.
      if (project.state === 'removing') throw new IntakeConflictError('project_removing');
      await refuseActiveRun(tx, project.id);
      await deleteSource(tx, source);
      await tx.query(
        `update tenant.intake_objects set state = 'stale'
          where tenant_id = $1::uuid and project_id = $2::uuid and source_id = $3::uuid`,
        [tx.tenantId, project.id, source.id],
      );
      await tx.query(
        `update tenant.intake_projects set preview_run_id = null, touched_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, project.id],
      );
    },
    audit: () => ({ projectId: seen.id, sourceId: source.id, fileId: source.fileId }),
    events: () => [projectChanged(seen.id)],
  });
  await removeSourceBytes(db, actor, source.fileId);
}

/**
 * Drops a source file, the first half: inside the commit that drops it, its status says that
 * nothing may use it any more. The caller calls `removeSourceBytes` after that commit; when it
 * does not come to that, the sweep does.
 */
export async function dropSourceFile(
  tx: TenantWriteTx,
  fileId: string,
  status: 'failed' | 'infected' = 'failed',
): Promise<void> {
  await tx.query(
    `update tenant.file_objects set status = $3
      where tenant_id = $1::uuid and id = $2::uuid and kind = $4
        and status not in ('failed', 'infected')`,
    [tx.tenantId, fileId, status, SOURCE_FILE_KIND],
  );
}

/**
 * The second half: removes the bytes of a dropped source file, then sets `deleted_at`, true when it
 * did. `deleted_at` says that no bytes are left, so it stays null within an hour of the
 * announcement, while the upload link may still put bytes back, and when the store fails: the sweep
 * then calls this again. A file that was not dropped is left alone. Never throws: the file is out of
 * use already.
 */
export async function removeSourceBytes(
  db: TenantDb,
  actor: Actor,
  fileId: string,
  /** The time the hour is measured from; default the database's (the sweep has a clock). */
  now?: Date,
): Promise<boolean> {
  const dropped = `tenant_id = $1::uuid and id = $2::uuid and kind = $3
    and status in ('failed', 'infected') and deleted_at is null`;
  try {
    // Asked before the bytes go: a link that ended after that would leave what it brought.
    const [file] = await db.read((tx) =>
      tx.query<{ settled: boolean }>(
        `select created_at < coalesce($4::timestamptz, now()) - interval '1 hour' as settled
           from tenant.file_objects where ${dropped}`,
        [tx.tenantId, fileId, SOURCE_FILE_KIND, now?.toISOString() ?? null],
      ),
    );
    if (!file) return false;
    await storeOrRefuse().remove({ tenantId: db.tenantId, fileId });
    if (!file.settled) return false;
    await commitChange(db, {
      ...change(actor, 'file.bytes_remove', 'file', fileId),
      authorize: async () => {},
      apply: (tx) =>
        tx.query(`update tenant.file_objects set deleted_at = now() where ${dropped}`, [
          tx.tenantId,
          fileId,
          SOURCE_FILE_KIND,
        ]),
      audit: () => ({ fileId }),
      events: () => [{ topic: 'intake.file.bytes_removed', payload: { fileId } }],
    });
    return true;
  } catch (error) {
    console.error(`intake: the bytes of file ${fileId} are left to the sweep`, scrubError(error));
    return false;
  }
}

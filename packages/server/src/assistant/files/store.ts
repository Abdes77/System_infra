// The files a user handed to the assistant (`tenant.assistant_files`; TAS9, design part 46 D13):
// who reaches which, reading them once, and every write. The one rule is `REACHABLE`: a file is
// reached only by its uploader, only while no record holds it and only for 24 hours. It is part of
// every statement here, also of those that write, so a file a record claims between two
// statements is reached by nobody from then on, whatever the assistant's own row says. What is not
// reached is `NotFoundError` without a reason. Audit rows and events hold the file id, state and
// code: never the name, a line or a notice.
import {
  commitChange,
  type Json,
  type TenantWriteTx,
  TransactionTimeoutError,
  ValidationError,
} from '@erp/db';
import { NotFoundError } from '@erp/records';
import { previewAsked } from '../../device/mode.ts';
import type { FileStatus } from '../../files/detect.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { documentFormat, mayBePage, readingFor, UNSETTLED_CODES } from './documents.ts';
import type { ContentLine } from './limits.ts';
import { type FileCode, kindOf } from './readers.ts';
import { readStored, storedSha256, storeOrThrow } from './stored.ts';

/** The most files a user may have with the assistant at a time. */
export const MAX_ASSISTANT_FILES = 20;

export type AssistantFileState = 'waiting' | 'ready' | 'unreadable';

/** What the functions here need of a request. */
export type FilesContext = Pick<
  TenantContext,
  'db' | 'user' | 'actor' | 'session' | 'headers' | 'features'
>;

export interface OwnFile {
  name: string;
  contentType: string;
  state: AssistantFileState;
  kind: ReturnType<typeof kindOf>;
  /** Why the file is `unreadable`; else null. */
  code: FileCode | 'file_blocked' | null;
  /** Null until read, and for a picture. */
  pages: number | null;
  /** Null until read, and for a picture. */
  lines: ContentLine[] | null;
  notices: string[];
  /** The hash of the stored original; null until read. */
  sha256: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The files (alias `f`) user `$3` may give to the assistant. The bytes of an `infected` or `failed`
 * file are removed at once (`deleted_at`); its uploader is still told that it is blocked.
 */
const REACHABLE = `f.kind = 'attachment' and f.uploaded_by = $3::uuid
  and f.record_id is null and f.attached_at is null
  and f.created_at > now() - interval '24 hours'
  and ((f.status in ('scanning', 'clean') and f.deleted_at is null)
       or f.status in ('infected', 'failed'))`;

/** The assistant's row (alias `a`) of file `$2` of user `$3`, with its reachable file. */
const GIVEN = `a.tenant_id = $1::uuid and a.file_id = $2::uuid and a.user_id = $3::uuid
  and a.expires_at > now() and f.tenant_id = a.tenant_id and f.id = a.file_id and ${REACHABLE}`;

/**
 * Whether files may be handed to the assistant at all in this request: both features, no support
 * session, no preview. The request path checks only the feature its procedure names.
 */
export function mayUseFiles(ctx: Pick<FilesContext, 'session' | 'headers' | 'features'>): boolean {
  return (
    ctx.features.includes('assistant.files') &&
    ctx.features.includes('files.attachments') &&
    !ctx.session.supportStaffId &&
    !previewAsked(ctx.headers)
  );
}

const unknownFile = () => new NotFoundError('unknown file');

/** What every call checks before it reads a row. */
function checkCall(ctx: FilesContext, fileId: string): void {
  if (!mayUseFiles(ctx) || !UUID.test(fileId)) throw unknownFile();
  storeOrThrow();
}

interface FoundRow {
  id: string;
  name: string;
  content_type: string;
  size: string | number;
  status: FileStatus;
  file_sha256: string | null;
  /** The columns of the assistant's row; null without one. */
  kind: OwnFile['kind'] | null;
  state: AssistantFileState | null;
  code: OwnFile['code'];
  pages: number | null;
  notices: string[] | null;
  sha256: string | null;
  lines: [page: number, text: string][] | null;
}

/** A reachable file with the assistant's row, if it has one that is not expired. */
async function find(ctx: FilesContext, fileId: string, withLines = false): Promise<FoundRow> {
  const [row] = await ctx.db.read((tx) =>
    tx.query<FoundRow & Record<string, unknown>>(
      `select f.id::text as id, f.name, f.content_type, f.size, f.status,
              f.sha256 as file_sha256, a.kind, a.state, a.code, a.pages, a.notices, a.sha256,
              ${withLines ? 'a.lines' : 'null::jsonb as lines'}
         from tenant.file_objects f
         left join tenant.assistant_files a
           on a.tenant_id = f.tenant_id and a.file_id = f.id and a.user_id = f.uploaded_by
          and a.expires_at > now()
        where f.tenant_id = $1::uuid and f.id = $2::uuid and ${REACHABLE}`,
      [tx.tenantId, fileId, ctx.user.id],
    ),
  );
  if (!row) throw unknownFile();
  return row;
}

/** Whether the file is a document: by its type and name, or a page kept as text that was read. */
const isDocument = (file: FoundRow): boolean =>
  documentFormat({ contentType: file.content_type, name: file.name }) !== null ||
  (mayBePage(file.content_type) && file.kind === 'document');

/** What sort of file it is, as far as it is known. */
const sortOf = (file: FoundRow): OwnFile['kind'] =>
  isDocument(file) ? 'document' : kindOf(file.content_type);

/** Thrown inside a change that has nothing to write, so that no audit row and event are written. */
class NothingToWrite extends Error {
  constructor() {
    super('assistant files: nothing to write');
    this.name = 'NothingToWrite';
  }
}

/** One change of a file; false when `apply` or `validate` found nothing to write. */
async function change(
  ctx: FilesContext,
  verb: 'add' | 'read' | 'remove',
  fileId: string,
  steps: {
    validate?: (tx: TenantWriteTx) => Promise<void>;
    /** The state and code written or removed; undefined when no row matched. */
    apply: (tx: TenantWriteTx) => Promise<Pick<OwnFile, 'state' | 'code'> | undefined>;
  },
): Promise<boolean> {
  const detail = (r: Pick<OwnFile, 'state' | 'code'>): Json => ({
    fileId,
    state: r.state,
    ...(r.code ? { code: r.code } : {}),
  });
  const topic = { add: 'added', read: 'read', remove: 'removed' }[verb];
  try {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: `assistantFiles.${verb}`,
      object: { kind: 'file', id: fileId },
      authorize: async () => {},
      validate: steps.validate ?? (async () => {}),
      apply: async (tx) => {
        const written = await steps.apply(tx);
        if (!written) throw new NothingToWrite();
        return written;
      },
      audit: detail,
      events: (r) => [{ topic: `assistantFiles.${topic}`, payload: detail(r) }],
    });
    return true;
  } catch (error) {
    if (error instanceof NothingToWrite) return false;
    throw error;
  }
}

/** Writes the assistant's row of a file; nothing when another call wrote it meanwhile. */
async function give(ctx: FilesContext, file: FoundRow): Promise<void> {
  await change(ctx, 'add', file.id, {
    validate: async (tx) => {
      // One `add` of a user at a time: the count below holds until this one is committed.
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
        `assistantFiles.add:${tx.tenantId}:${ctx.user.id}`,
      ]);
      const [row] = await tx.query<{ n: number; given: boolean }>(
        `select count(*) filter (where f.record_id is null and f.attached_at is null
                                   and f.deleted_at is null)::int as n,
                coalesce(bool_or(a.file_id = $3::uuid), false) as given
           from tenant.assistant_files a
           join tenant.file_objects f on f.tenant_id = a.tenant_id and f.id = a.file_id
          where a.tenant_id = $1::uuid and a.user_id = $2::uuid and a.expires_at > now()`,
        [tx.tenantId, ctx.user.id, file.id],
      );
      if (row?.given) throw new NothingToWrite();
      if (Number(row?.n ?? 0) >= MAX_ASSISTANT_FILES) {
        throw new ValidationError([{ path: '', code: 'too_many' }]);
      }
    },
    apply: async (tx) => {
      const [row] = await tx.query<Pick<OwnFile, 'state' | 'code'>>(
        `insert into tenant.assistant_files (tenant_id, file_id, user_id, kind, expires_at)
         select f.tenant_id, f.id, f.uploaded_by, $4, f.created_at + interval '24 hours'
           from tenant.file_objects f
          where f.tenant_id = $1::uuid and f.id = $2::uuid and ${REACHABLE}
         returning state, code`,
        [tx.tenantId, file.id, ctx.user.id, sortOf(file)],
      );
      return row;
    },
  });
}

/** What reading a file found, as the row keeps it: of a picture its size and bytes are not kept. */
interface Reading {
  kind: OwnFile['kind'];
  state: 'ready' | 'unreadable';
  code: OwnFile['code'];
  pages: number | null;
  lines: [page: number, text: string][] | null;
  notices: string[];
  sha256: string | null;
}

const isBlocked = (status: FileStatus): boolean => status === 'infected' || status === 'failed';

/** Reads a scanned file, outside any transaction. A store that fails throws. */
async function readingOf(ctx: FilesContext, file: FoundRow): Promise<Reading> {
  const nothing = {
    kind: sortOf(file),
    pages: null,
    lines: null,
    notices: [],
    sha256: file.file_sha256,
  };
  if (isBlocked(file.status)) return { ...nothing, state: 'unreadable', code: 'file_blocked' };
  const ref = { tenantId: ctx.db.tenantId, fileId: file.id };
  const stored = { contentType: file.content_type, name: file.name, size: Number(file.size) };
  const reading = await readStored(ref, stored, ctx.features);
  if (reading.isDocument) nothing.kind = 'document';
  const sha256 = file.file_sha256 ?? (await storedSha256(ref, reading));
  const { content } = reading;
  if (content.kind === 'other') {
    return { ...nothing, state: 'unreadable', code: content.code, sha256 };
  }
  if (content.kind === 'picture') return { ...nothing, state: 'ready', code: null, sha256 };
  return {
    kind: nothing.kind,
    state: 'ready',
    code: null,
    pages: content.pages,
    lines: content.lines.map((line) => [line.page, line.text]),
    notices: content.notices,
    sha256,
  };
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
const CONSTRAINT = /^[a-z0-9_]{1,63}$/;

/**
 * The database refused the statement that stores a reading. Its own error is not passed on: it
 * carries the parameters of the statement and may quote the row, and those are the lines of the
 * file. This one says only which rule refused.
 */
export class ReadingNotStoredError extends Error {
  /** The SQLSTATE of the database's error; null when it gave none. */
  readonly code: string | null;
  /** The constraint of `tenant.assistant_files` that refused the row; null for another failure. */
  readonly constraint: string | null;
  constructor(failure: unknown) {
    const { code, constraint_name: constraint } = (failure ?? {}) as Record<string, unknown>;
    const sqlState = typeof code === 'string' && SQLSTATE.test(code) ? code : null;
    const refusedBy =
      typeof constraint === 'string' && CONSTRAINT.test(constraint) ? constraint : null;
    super(
      `assistant files: the reading was not stored (${[sqlState ?? 'no SQLSTATE', refusedBy]
        .filter(Boolean)
        .join(', ')})`,
    );
    this.name = 'ReadingNotStoredError';
    this.code = sqlState;
    this.constraint = refusedBy;
  }
}

/**
 * Stores a reading unless another call was first, or the file is no longer as it was read. Of a
 * document a code of `UNSETTLED_CODES` is no last word: a later reading takes its place.
 */
async function keep(ctx: FilesContext, file: FoundRow, reading: Reading): Promise<void> {
  await change(ctx, 'read', file.id, {
    apply: async (tx) => {
      // The one statement here that is given text of a file.
      const stored = tx.query<Pick<OwnFile, 'state' | 'code'>>(
        `update tenant.assistant_files a
            set state = $4, code = $5, pages = $6::int, lines = $7::jsonb, notices = $8::jsonb,
                sha256 = $9, kind = $11
           from tenant.file_objects f
          where ${GIVEN} and f.status = $10
            and (a.state = 'waiting' or (a.state = 'unreadable' and a.code = any($12::text[])))
          returning a.state, a.code`,
        [
          tx.tenantId,
          file.id,
          ctx.user.id,
          reading.state,
          reading.code,
          reading.pages,
          reading.lines && JSON.stringify(reading.lines),
          JSON.stringify(reading.notices),
          reading.sha256,
          file.status,
          reading.kind,
          reading.kind === 'document' ? UNSETTLED_CODES : [],
        ],
      );
      const [row] = await stored.catch((failure: unknown) => {
        // The time limit's own error holds nothing of the statement.
        if (failure instanceof TransactionTimeoutError) throw failure;
        throw new ReadingNotStoredError(failure);
      });
      return row;
    },
  });
}

/** Whether a scanned file is to be read now: nobody read it, or a document's code was not final. */
function isUnread(ctx: FilesContext, file: FoundRow): boolean {
  if (file.state === 'waiting') return true;
  return (
    isDocument(file) &&
    UNSETTLED_CODES.some((code) => code === file.code) &&
    readingFor(ctx.features) !== undefined
  );
}

/** Whether nothing of what was read may be told: a document, while documents are off. */
const isSwitchedOff = (ctx: FilesContext, file: FoundRow): boolean =>
  isDocument(file) &&
  file.state !== 'waiting' &&
  file.code !== 'file_blocked' &&
  !readingFor(ctx.features);

/**
 * A file handed over before, read now when it is scanned and nobody read it yet. A document that was
 * read is given only while documents are on; its row stays for when they are on again.
 */
async function settled(ctx: FilesContext, fileId: string, withLines = false): Promise<OwnFile> {
  let file = await find(ctx, fileId, withLines);
  if (file.state && file.status !== 'scanning' && isUnread(ctx, file)) {
    const reading = await readingOf(ctx, file);
    // The same code again is nothing new to write.
    if (file.state === 'waiting' || reading.code !== file.code) await keep(ctx, file, reading);
    // Read again: the reading stored is the first one's, and a record may hold the file by now.
    file = await find(ctx, fileId, withLines);
  }
  if (!file.state) throw unknownFile();
  const known = {
    name: file.name,
    contentType: file.content_type,
    kind: sortOf(file),
    sha256: file.sha256,
  };
  if (isSwitchedOff(ctx, file)) {
    const nothing = { pages: null, lines: null, notices: [] };
    return { ...known, ...nothing, state: 'unreadable', code: 'reading_off' };
  }
  const lines = file.lines?.map(([page, text], i) => ({ n: i + 1, page, text })) ?? null;
  return {
    ...known,
    state: file.state,
    code: file.code,
    pages: file.pages,
    lines,
    notices: file.notices ?? [],
  };
}

/** Hands the caller's own upload to the assistant; a second time it answers the present state. */
export async function addFile(ctx: FilesContext, fileId: string): Promise<OwnFile> {
  checkCall(ctx, fileId);
  const file = await find(ctx, fileId);
  if (!file.state) await give(ctx, file);
  return settled(ctx, fileId);
}

/** As `ownFile`, without the lines: what the user is told about the file. */
export async function fileStatus(ctx: FilesContext, fileId: string): Promise<OwnFile> {
  checkCall(ctx, fileId);
  return settled(ctx, fileId);
}

/**
 * The caller's own file with its lines, handed over with `addFile` before and read now if it can
 * be. `NotFoundError` for every file the caller does not reach, `FilesNotConfiguredError` without
 * an object store.
 */
export async function ownFile(ctx: FilesContext, fileId: string): Promise<OwnFile> {
  checkCall(ctx, fileId);
  return settled(ctx, fileId, true);
}

/** Takes the file back from the assistant; the upload itself is left to `files.sweep`. */
export async function removeFile(ctx: FilesContext, fileId: string): Promise<void> {
  checkCall(ctx, fileId);
  const removed = await change(ctx, 'remove', fileId.toLowerCase(), {
    apply: async (tx) => {
      const [row] = await tx.query<Pick<OwnFile, 'state' | 'code'>>(
        `delete from tenant.assistant_files a using tenant.file_objects f
          where ${GIVEN} returning a.state, a.code`,
        [tx.tenantId, fileId, ctx.user.id],
      );
      return row;
    },
  });
  if (!removed) throw unknownFile();
}

// Outputs of print templates (design part 10, 2.19, 2.20 and section 3): one row of
// `tenant.print_outputs` per file a person asked for, with the state of its job, kept seven days
// for that person alone. The bytes are an object of the file store under the row's `file_id`,
// with a `tenant.file_objects` row of kind `print_output`, status `clean` (the platform made the
// file from scanned images and record values; there is nothing to scan) and a name without
// record data (`<file id>.pdf`, design 3).
//
// Every statement here names the tenant (`tenant_id = tx.tenantId`, on top of the row security
// of the tenant's database) and, wherever a person is the subject of the change, the person
// (`user_id`): a claim or a result of one person's job never lands on another person's row.
// Rows are never deleted (the cleanup changes their state). `outputForDownload` keeps the copy
// rule of permissions.md §5.2 (design 2.19, T10AS06): a file is given only to the person who
// asked, only while their `permissionsVersion` is the one it was made under, and, for a file
// about one record, only while their store still returns that record.
import { createHash } from 'node:crypto';
import {
  type Json,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { objectStore } from '../adapters/object-store.ts';
import { permissionsVersion } from '../context.ts';
import type { TenantContext } from '../middleware/context.ts';

/** How long an output is kept after it was asked for. */
export const OUTPUT_KEEP_DAYS = 7;
/** The file kind of a print output in `tenant.file_objects`. */
export const PRINT_OUTPUT_KIND = 'print_output';
/** The content type of a print output. */
export const PDF_CONTENT_TYPE = 'application/pdf';

export type OutputSource = 'print' | 'report';
export type OutputFormat = 'pdf' | 'xlsx';
export type OutputState = 'queued' | 'running' | 'done' | 'failed' | 'expired';

/** One row of `tenant.print_outputs`; times as ISO strings in UTC. */
export interface OutputRow {
  id: string;
  userId: string;
  source: OutputSource;
  format: OutputFormat;
  pageId: string;
  typeId: string | null;
  recordId: string | null;
  lang: string;
  timeZone: string;
  vars: Json;
  permVersion: number;
  state: OutputState;
  error: string | null;
  fileId: string | null;
  size: number | null;
  notices: Json;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  expiresAt: string;
  attachedAt: string | null;
}

/** What `createOutput` writes. */
export interface NewOutput {
  /** Default `newId()`. */
  id?: string | undefined;
  /** The person who asked: the only person who may download it. */
  userId: string;
  /** Default `print`. */
  source?: OutputSource | undefined;
  /** Default `pdf`. */
  format?: OutputFormat | undefined;
  pageId: string;
  typeId?: string | null | undefined;
  recordId?: string | null | undefined;
  lang: string;
  /** Default `UTC`. */
  timeZone?: string | undefined;
  /** A report's parameter values. */
  vars?: { [key: string]: Json } | undefined;
  /** `permissionsVersion` of the person when they asked (2.19). */
  permVersion: number;
  /** Catalog keys and counts only. */
  notices?: { key: string; count: number }[] | undefined;
}

/** The columns of an `OutputRow`, in the order of the interface. */
const COLUMNS = `id::text as id, user_id::text as user_id, source, format, page_id::text as page_id,
  type_id::text as type_id, record_id::text as record_id, lang, time_zone, vars,
  perm_version, state, error, file_id::text as file_id, size::text as size, notices,
  created_at, started_at, finished_at, expires_at, attached_at`;

type RawRow = Record<string, unknown>;

const iso = (value: unknown): string => new Date(value as string | Date).toISOString();
const isoOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : iso(value);
const textOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

function rowOf(r: RawRow): OutputRow {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    source: r.source as OutputSource,
    format: r.format as OutputFormat,
    pageId: String(r.page_id),
    typeId: textOrNull(r.type_id),
    recordId: textOrNull(r.record_id),
    lang: String(r.lang),
    timeZone: String(r.time_zone),
    vars: (r.vars ?? {}) as Json,
    permVersion: Number(r.perm_version),
    state: r.state as OutputState,
    error: textOrNull(r.error),
    fileId: textOrNull(r.file_id),
    size: r.size === null || r.size === undefined ? null : Number(r.size),
    notices: (r.notices ?? []) as Json,
    createdAt: iso(r.created_at),
    startedAt: isoOrNull(r.started_at),
    finishedAt: isoOrNull(r.finished_at),
    expiresAt: iso(r.expires_at),
    attachedAt: isoOrNull(r.attached_at),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Whether `value` is a UUID (an id of the payload, say). */
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

/**
 * Creates the output row in `tx` (state `queued`, `expires_at` = `created_at` + 7 days) and
 * answers it. The caller's change queues the job that makes the file.
 */
export async function createOutput(tx: TenantWriteTx, input: NewOutput): Promise<OutputRow> {
  const id = input.id ?? newId();
  const [row] = await tx.query(
    `insert into tenant.print_outputs
       (tenant_id, id, user_id, source, format, page_id, type_id, record_id, lang, time_zone,
        vars, perm_version, notices, state, created_at, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7::uuid, $8::uuid, $9, $10,
             $11::text::jsonb, $12::int, $13::text::jsonb, 'queued', now(),
             now() + make_interval(days => $14::int))
     returning ${COLUMNS}`,
    [
      tx.tenantId,
      id,
      input.userId,
      input.source ?? 'print',
      input.format ?? 'pdf',
      input.pageId,
      input.typeId ?? null,
      input.recordId ?? null,
      input.lang,
      input.timeZone ?? 'UTC',
      JSON.stringify(input.vars ?? {}),
      input.permVersion,
      JSON.stringify(input.notices ?? []),
      OUTPUT_KEEP_DAYS,
    ],
  );
  if (!row) throw new Error('createOutput: the row was not written');
  return rowOf(row);
}

/**
 * The output `outputId` of the tenant of `db`, or null (an id of another tenant, or no UUID,
 * finds nothing). With `userId`, only that person's row.
 */
export async function readOutput(
  db: TenantDb,
  outputId: string,
  userId?: string,
): Promise<OutputRow | null> {
  if (!isUuid(outputId) || (userId !== undefined && !isUuid(userId))) return null;
  return db.read((tx) => outputIn(tx, outputId, userId));
}

/** `readOutput` inside a transaction. */
export async function outputIn(
  tx: TenantReadTx | TenantWriteTx,
  outputId: string,
  userId?: string,
): Promise<OutputRow | null> {
  const rows = await tx.query(
    `select ${COLUMNS} from tenant.print_outputs
      where tenant_id = $1::uuid and id = $2::uuid
        and ($3::uuid is null or user_id = $3::uuid)`,
    [tx.tenantId, outputId, userId ?? null],
  );
  return rows[0] ? rowOf(rows[0]) : null;
}

/**
 * The claim of a job run: the person's row moves from `queued` (or `running`, a run before it
 * that ended without a result) to `running`, with `started_at` now and `file_id` chosen once
 * (kept when a run before chose it, so a run again writes the object under the same id).
 * Answers the claimed row, or null when it is not the person's or not `queued`/`running`.
 */
export async function claimOutput(
  tx: TenantWriteTx,
  input: { outputId: string; userId: string },
): Promise<OutputRow | null> {
  const rows = await tx.query(
    `update tenant.print_outputs
        set state = 'running', started_at = now(), file_id = coalesce(file_id, $4::uuid)
      where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
        and state in ('queued', 'running')
      returning ${COLUMNS}`,
    [tx.tenantId, input.outputId, input.userId, newId()],
  );
  return rows[0] ? rowOf(rows[0]) : null;
}

/** A file written by `storeOutputFile`: what its `file_objects` row records. */
export interface StoredOutputFile {
  fileId: string;
  name: string;
  contentType: string;
  size: number;
  /** Lower-case hex SHA-256 of the bytes. */
  sha256: string;
}

/**
 * The result of a run: the person's `running` row with this `file_id` becomes `done` with the
 * size and `finished_at`, and the file's `file_objects` row is written (kind `print_output`,
 * status `clean`, uploaded by the person; a row written by a run before stays as it is).
 * Answers the row, or null when it is no longer the person's running row with that file (then
 * nothing is written).
 */
export async function finishOutput(
  tx: TenantWriteTx,
  input: { outputId: string; userId: string; file: StoredOutputFile },
): Promise<OutputRow | null> {
  const { file } = input;
  const rows = await tx.query(
    `update tenant.print_outputs
        set state = 'done', size = $5::bigint, finished_at = now(), error = null
      where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
        and file_id = $4::uuid and state in ('queued', 'running')
      returning ${COLUMNS}`,
    [tx.tenantId, input.outputId, input.userId, file.fileId, file.size],
  );
  if (!rows[0]) return null;
  await tx.query(
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, $7, 'clean', $8::uuid)
     on conflict do nothing`,
    [
      tx.tenantId,
      file.fileId,
      PRINT_OUTPUT_KIND,
      file.name,
      file.contentType,
      file.size,
      file.sha256,
      input.userId,
    ],
  );
  return rowOf(rows[0]);
}

/**
 * A run that cannot give a file: the person's `queued` or `running` row becomes `failed` with the
 * code in `error` and `finished_at` now. Answers the row, or null when there was none to fail.
 */
export async function failOutput(
  tx: TenantWriteTx,
  input: { outputId: string; userId: string; code: string },
): Promise<OutputRow | null> {
  const rows = await tx.query(
    `update tenant.print_outputs
        set state = 'failed', error = left($4, 60), finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
        and state in ('queued', 'running')
      returning ${COLUMNS}`,
    [tx.tenantId, input.outputId, input.userId, input.code],
  );
  return rows[0] ? rowOf(rows[0]) : null;
}

/** No object store in this environment (production without `FILES_S3_BUCKET`). */
export class OutputStoreMissingError extends Error {
  readonly code = 'print_unavailable';
  constructor() {
    super('print outputs: no object store is configured');
    this.name = 'OutputStoreMissingError';
  }
}

/**
 * Writes the bytes of an output as the object `fileId` of `tenantId` (an overwrite of the same
 * id is harmless, so a job may run again) and answers what its `file_objects` row records. The
 * object store keeps no name: `name` is the row's. Throws `OutputStoreMissingError` without an
 * object store.
 */
export async function storeOutputFile(
  tenantId: string,
  fileId: string,
  bytes: Uint8Array,
  contentType: string,
  name: string,
): Promise<StoredOutputFile> {
  const store = objectStore();
  if (!store) throw new OutputStoreMissingError();
  await store.write({ tenantId, fileId, contentType, bytes });
  return {
    fileId,
    name,
    contentType,
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

/** Where a page of `listOutputs` ended: `created_at` to the microsecond (UTC) and the id. */
export interface OutputPosition {
  at: string;
  id: string;
}

/**
 * One page of the outputs of `userId`, newest first (`created_at`, then id, both descending),
 * after `after` when given; `limit` rows at most, and the position of the last row when there may
 * be more. Only that person's rows of the tenant of `db`.
 */
export async function listOutputs(
  db: TenantDb,
  userId: string,
  options: { after?: OutputPosition | null | undefined; limit: number },
): Promise<{ rows: OutputRow[]; next: OutputPosition | null }> {
  if (!isUuid(userId)) return { rows: [], next: null };
  const after = options.after ?? null;
  const raw = await db.read((tx) =>
    tx.query(
      `select ${COLUMNS},
              to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_us
         from tenant.print_outputs
        where tenant_id = $1::uuid and user_id = $2::uuid
          and ($3::timestamptz is null or (created_at, id) < ($3::timestamptz, $4::uuid))
        order by created_at desc, id desc
        limit $5::int`,
      [tx.tenantId, userId, after?.at ?? null, after?.id ?? null, options.limit + 1],
    ),
  );
  const more = raw.length > options.limit;
  const page = raw.slice(0, options.limit);
  const last = page[page.length - 1];
  return {
    rows: page.map(rowOf),
    next: more && last ? { at: String(last.at_us), id: String(last.id) } : null,
  };
}

/** A refusal of a download, on `outputId`. */
const downloadRefusal = (code: 'print_not_ready' | 'print_stale'): ValidationError =>
  new ValidationError([{ path: 'outputId', code }]);

/**
 * The copy rule of permissions.md §5.2 (design 2.19) for one output of the caller of `ctx`:
 *
 * - only the caller's own row (`user_id`): any other id, of another person or tenant, is
 *   `NotFoundError`;
 * - state `done` with a file and not past `expires_at`, else `ValidationError`
 *   `{ path: 'outputId', code: 'print_not_ready' }`;
 * - the row's `perm_version` equal to the caller's `permissionsVersion` now (their held roles and
 *   the configuration version of this request), and for a print of one record, the caller's
 *   `store.get` of that record still a row; else `{ path: 'outputId', code: 'print_stale' }`.
 *
 * Answers the row; the caller signs the download.
 */
export async function outputForDownload(ctx: TenantContext, outputId: string): Promise<OutputRow> {
  const { db, user, config, configVersion, store } = ctx;
  const row = await readOutput(db, outputId, user.id);
  if (!row || row.userId !== user.id) throw new NotFoundError('unknown output');
  if (row.state !== 'done' || !row.fileId || new Date(row.expiresAt).getTime() <= Date.now()) {
    throw downloadRefusal('print_not_ready');
  }
  if (row.permVersion !== permissionsVersion(config.heldRoleIds, configVersion)) {
    throw downloadRefusal('print_stale');
  }
  if (row.source === 'print' && row.typeId !== null && row.recordId !== null) {
    let record = null;
    try {
      record = await store.get(row.typeId, row.recordId);
    } catch {
      record = null;
    }
    if (!record) throw downloadRefusal('print_stale');
  }
  return row;
}

// Retained files (track T11F, docs/design/part-11.md 2.11 and 2.16): rows that must be kept after
// they leave the database (the audit log of a deleted tenant for `audit_keep_years`, owner B4;
// the archived audit months of `archive.ts`) are written as JSON lines to one gzip file of the
// ops store, `retained/<tenant>/<kind>/<name>.jsonl.gz` (the files of the posted documents, kind
// `documentfiles`, as `.tar.gz`; `documents.ts`), through the resumable writer of
// `writer.ts`, and registered in `platform.retained_archives` with its rows, bytes, SHA-256 and
// `expires_at`. One function, `writeRetainedFile`, writes and registers one such file across as
// many slices as it takes; no other copy of it exists.
//
// A file is written in pages of rows ordered by (time, id): after each page the writer
// checkpoints and the caller saves the file's cursor, so a stop at any point resumes from the
// last saved page and no row is written twice. A file is finished only right after a save that says
// so (`ended`): from then on no holder adds a row. A holder that slept past its lease stops at that save, and
// one that slept after it finishes with the same bytes, so a late finish never puts an older file
// over a newer one. A restart that finds the finished object knows its exact row count from the cursor
// and only registers it (the writer's `finish` is not repeated after the object exists).
import { AUDIT_LOG_SOURCE, authDb, getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { LifecycleError } from './operations.ts';
import { type OpsStore, PENDING_SUFFIX, retainedKey } from './ops-store.ts';
import { hashBack, openWriter, type WriterCursor } from './writer.ts';

/** Who wrote a retained file: a deletion (this step) or an archive run of old months (T11FS09). */
export type RetainedSourceKind = 'deletion' | 'archive';

/**
 * A plain tenant table whose rows a deletion keeps besides the audit log (design 2.11). The posted
 * financial documents are not listed here: `documents.ts` keeps them by the registry of the typed
 * tables, each with its lines and files. A new kind widens the `kind` check of
 * `platform.retained_archives` in its own migration. The rows of the tenant are written in
 * (`at`, `id`) order to one file per UTC month of `at`, under `retained/<tenant>/<kind>/`, before
 * the table is purged.
 */
export interface RetainedTable {
  /** The `kind` of the files (`retained_archives.kind` and the key's folder): lower-case letters. */
  kind: string;
  /** The table of schema `tenant`, unqualified. */
  table: string;
  /** Its `timestamptz` column whose UTC month names the file. */
  at: string;
  /** Its `uuid` column that orders rows of the same time. */
  id: string;
  /**
   * Its `timestamptz` column that every change of a row sets, also one in place (`kept-tables.ts`); null
   * while there was none. A new row needs no value in it: the number of rows tells of that.
   */
  changed: string;
  /** Books: the years count as those of a posted document (`countedFrom` of `documents.ts`). */
  books?: true;
}

const ADS_BOOKS = { at: 'created_at', id: 'id', changed: 'updated_at', books: true } as const;
/**
 * The plain tables a deletion keeps besides the audit log and the posted documents.
 *
 * Our own books of the advertising money customers paid in advance (track TADY), which no invoice at Stripe
 * replaces: what of each payment was media, fee and tax, what it was spent on, what went back and what was
 * lost. The ledger names the charge and the refund of a row, and only those tables name the invoice and the
 * credit note at Stripe. Settling comes before the line, so they are written as they end.
 *
 * The payments of the tenant's invoices (track T15I), voided ones too. A void is the one change migration 1520
 * lets happen to a payment, once, and `created_at` would miss it.
 */
export const RETAINED_ON_DELETION: readonly RetainedTable[] = [
  { kind: 'adsfunds', table: 'ads_funds', ...ADS_BOOKS },
  { kind: 'adscharges', table: 'ads_charges', ...ADS_BOOKS },
  { kind: 'adsrefunds', table: 'ads_refunds', ...ADS_BOOKS },
  {
    kind: 'payments',
    table: 'invoicing_payments',
    at: 'created_at',
    id: 'id',
    changed: 'voided_at',
    books: true,
  },
];

/** Where a page stopped: the time of its last row (ISO UTC, in microseconds) and its id. */
export interface RetainedPosition {
  at: string;
  id: string;
}

/** A source of rows to retain: an SQL relation with its time and id columns. */
export interface RetainedRowSource {
  kind: string;
  /** What follows `from` (a table or a sub-select), aliased `a` by the reader. */
  relation: string;
  at: string;
  id: string;
  /** As in `RetainedTable`. */
  books?: true;
}

/** The audit log of a tenant, both tables, a twin once (`AUDIT_LOG_SOURCE` of `@erp/db`). */
export const AUDIT_ROW_SOURCE: RetainedRowSource = Object.freeze({
  kind: 'audit',
  relation: AUDIT_LOG_SOURCE,
  at: 'at',
  id: 'id',
});

export const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const KIND = /^[a-z]{1,40}$/;

/** The row source of a table of `RETAINED_ON_DELETION`; a TypeError for a malformed entry. */
export function tableRowSource(entry: RetainedTable): RetainedRowSource {
  if (
    !KIND.test(entry.kind) ||
    ![entry.table, entry.at, entry.id, entry.changed].every((n) => IDENT.test(n))
  ) {
    throw new TypeError(`retained: the entry of ${String(entry.table)} is malformed`);
  }
  const { kind, at, id, books } = entry;
  return { kind, relation: `tenant."${entry.table}"`, at, id, ...(books ? { books } : {}) };
}

/** The time window of a read: every bound optional, `from` inclusive, `to` exclusive. */
export interface RetainedWindow {
  from?: string | null;
  to?: string | null;
  /** A second pair, so a caller can cut a month by a bound of its own. */
  alsoFrom?: string | null;
  alsoTo?: string | null;
}

/** One row read: its JSON line (without the line feed) and its position. */
export interface RetainedRow {
  line: string;
  at: string;
  id: string;
  /** The bytes of the row instead of `line`, for a file that is no JSON lines. */
  pieces?: readonly Uint8Array[];
}

/**
 * At most `limit` rows of the tenant from `source` after `after`, in (`at`, `id`) order, within
 * the window, in one read transaction by the reach of the database. Each line is `to_jsonb` of the row as
 * text, with times in UTC and every value exactly as stored (no number goes through JavaScript).
 */
export async function readRetainedRows(
  tenantId: string,
  source: RetainedRowSource,
  window: RetainedWindow,
  after: RetainedPosition | null,
  limit: number,
): Promise<RetainedRow[]> {
  if (![source.at, source.id].every((n) => IDENT.test(n))) {
    throw new TypeError('retained: the source names a malformed column');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) {
    throw new TypeError('retained: the page size must be 1 to 10,000');
  }
  const at = `a."${source.at}"`;
  const id = `a."${source.id}"`;
  return getTenantDb(tenantId).read(async (tx) => {
    // `to_jsonb` writes times in the session's zone: UTC, as every time is stored.
    await tx.query(`select set_config('TimeZone', 'UTC', true)`);
    const rows = await tx.query<{ line: string; at_key: string; id_key: string }>(
      `select to_jsonb(a)::text as line,
              to_char(${at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_key,
              ${id}::text as id_key
         from ${source.relation} a
        where a.tenant_id = $1::uuid
          and ($2::timestamptz is null or ${at} >= $2::timestamptz)
          and ($3::timestamptz is null or ${at} < $3::timestamptz)
          and ($4::timestamptz is null or ${at} >= $4::timestamptz)
          and ($5::timestamptz is null or ${at} < $5::timestamptz)
          and ($6::timestamptz is null or (${at}, ${id}) > ($6::timestamptz, $7::uuid))
        order by ${at}, ${id}
        limit $8`,
      [
        tenantId,
        window.from ?? null,
        window.to ?? null,
        window.alsoFrom ?? null,
        window.alsoTo ?? null,
        after?.at ?? null,
        after?.id ?? null,
        limit,
      ],
    );
    return rows.map((r) => ({ line: String(r.line), at: String(r.at_key), id: String(r.id_key) }));
  });
}

/** The UTC month of an ISO time: its name `YYYY-MM` and its bounds. */
export function monthOf(iso: string): { name: string; from: string; to: string } {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) throw new TypeError('retained: not a time');
  const from = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
  const to = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1));
  return { name: from.toISOString().slice(0, 7), from: from.toISOString(), to: to.toISOString() };
}

/** `expires_at` of a retained file: the end of its period plus `years` (design 2.11). */
export function expiresAfter(periodTo: string, years: number): string {
  const t = new Date(periodTo);
  t.setUTCFullYear(t.getUTCFullYear() + years);
  return t.toISOString();
}

/** Where a retained file being written stands: plain JSON, kept in its operation's cursor. */
export interface RetainedFileCursor {
  key: string;
  kind: string;
  source: RetainedSourceKind;
  /** The period the file covers (ISO, `to` exclusive): the month's bounds. */
  periodFrom: string;
  periodTo: string;
  expiresAt: string;
  /** From when the years of `expiresAt` count (ISO); null or absent: `periodTo`. */
  countedFrom?: string | null;
  /** Rows written up to the last saved page. */
  rows: number;
  /** The position of the last row written; null before the first page. */
  after: RetainedPosition | null;
  /** The writer's cursor at the last saved page; null before the first. */
  writer: WriterCursor | null;
  /** Every row and the tail are written, and saved: nothing but the finish is left. */
  ended?: true;
  /**
   * A finished object of an earlier copy stood under the key when this file was begun. It stays
   * until the finish of this one takes its place, so an object under the key proves nothing.
   */
  over?: true;
}

/** A retained file once registered: what a certificate or a run report names. */
export interface RetainedFile {
  id: string;
  key: string;
  kind: string;
  source: RetainedSourceKind;
  periodFrom: string;
  periodTo: string;
  expiresAt: string;
  countedFrom: string | null;
  rows: number;
  bytes: number;
  sha256: string;
}

/** A new retained file cursor of the tenant (the key is checked). */
export function newRetainedFile(input: {
  tenantId: string;
  kind: string;
  name: string;
  source: RetainedSourceKind;
  periodFrom: string;
  periodTo: string;
  expiresAt: string;
  countedFrom?: string;
  after: RetainedPosition | null;
}): RetainedFileCursor {
  return {
    key: retainedKey(input.tenantId, input.kind, input.name),
    kind: input.kind,
    source: input.source,
    periodFrom: input.periodFrom,
    periodTo: input.periodTo,
    expiresAt: input.expiresAt,
    ...(input.countedFrom ? { countedFrom: input.countedFrom } : {}),
    rows: 0,
    after: input.after,
    writer: null,
  };
}

export interface WriteRetainedFileInput {
  store: OpsStore;
  tenantId: string;
  file: RetainedFileCursor;
  /** The next page of rows of the file after `after` (empty when the file has them all). */
  readPage(after: RetainedPosition | null): Promise<RetainedRow[]>;
  /**
   * The most rows a page holds, when a page with fewer is always the last: the file is then
   * finished without one more read that answers nothing.
   */
  pageSize?: number;
  /** The bytes before the first row, asked for right before that one is written. */
  head?(): Promise<Uint8Array>;
  /** The bytes after the last row. */
  tail?(): Uint8Array;
  /** The bytes of the finished file after which it takes no further page, though there are more. */
  maxBytes?: number;
  /** False when no further page may start (the slice's budget). */
  room(): boolean;
  /** Keeps the file's cursor (the operation's checkpoint); a throw stops the writing. */
  save(file: RetainedFileCursor): Promise<void>;
  /** The platform connection of the registration; default `authDb('admin')`. */
  db?: SqlRunner;
  /** The archive run the file is of, with its lease as it is: only its holder registers the file. */
  holder?(): ArchiveHolder;
}

/** An archive run and the lease of the one who writes its files. */
export interface ArchiveHolder {
  databaseId: string;
  part: string;
  lease: string;
}

/**
 * Writes one retained file from its pages, resumable from `file`, and registers it once every
 * row is in. Answers `{ more }` with the file's cursor when the budget ended first (already
 * saved), or `{ done }` with the registered file.
 */
export async function writeRetainedFile(
  input: WriteRetainedFileInput,
): Promise<{ more: RetainedFileCursor } | { done: RetainedFile }> {
  const { store } = input;
  let file = input.file;
  const register = (finished: { bytes: number; sha256: string } | null) =>
    registerRetainedFile(input.tenantId, file, finished, input.db, store, input.holder?.());
  // A finish that completed before its cursor said so: the object holds exactly the saved rows.
  if (file.writer && !file.over && (await store.stat(file.key))) {
    if (!file.ended) {
      // Still the holder: one that is not any more would register the rows of its own, older cursor.
      file = { ...file, ended: true };
      await input.save(file);
    }
    // The finish may have stopped between the object and its pieces.
    await removePieces(store, file.key);
    return { done: await register(null) };
  }
  const writer = await openWriter(store, file.key, file.writer ?? undefined);
  let whole = file.ended === true;
  for (;;) {
    if (!input.room()) return { more: file };
    whole ||= input.maxBytes !== undefined && (file.writer?.bytes ?? 0) >= input.maxBytes;
    const page: RetainedRow[] = whole ? [] : await input.readPage(file.after);
    const last = page[page.length - 1];
    if (!last) {
      // Saved first, always: so a restart after the finish knows the file as finished, its tail
      // included, and only the holder finishes a file, one that nobody adds to any more.
      if (!file.ended) {
        if (input.tail) await writer.append(input.tail());
        file = { ...file, ended: true, writer: await writer.checkpoint() };
        await input.save(file);
      }
      const finished = await writer.finish();
      return { done: await register(finished) };
    }
    if (input.head && !file.writer) await writer.append(await input.head());
    if (last.pieces) {
      for (const row of page) for (const piece of row.pieces ?? []) await writer.append(piece);
    } else {
      await writer.append(Buffer.from(page.map((r) => `${r.line}\n`).join(''), 'utf8'));
    }
    // Known to be the last page: its save closes the file too, and spares the archive a second one.
    whole = input.pageSize !== undefined && page.length < input.pageSize;
    if (whole && input.tail) await writer.append(input.tail());
    file = {
      ...file,
      rows: file.rows + page.length,
      after: { at: last.at, id: last.id },
      writer: await writer.checkpoint(),
      ...(whole ? { ended: true as const } : {}),
    };
    await input.save(file);
  }
}

type ArchiveRow = {
  id: string;
  object_key: string;
  kind: string;
  source: RetainedSourceKind;
  period_from: string;
  period_to: string;
  expires_at: string;
  counted_from: string | null;
  rows: string | number;
  bytes: string | number;
  sha256: string;
};

const ISO = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${column}`;

/** A deletion's file stands in the registry with other facts than the finished file has. */
export class RetainedMismatchError extends Error {
  constructor() {
    super('retained: the registered file is not the finished one');
    this.name = 'RetainedMismatchError';
  }
}

/**
 * Registers a finished retained file in `platform.retained_archives` and answers the registered
 * row. A second call for a deletion's file finds the row and changes nothing (`RetainedMismatchError`
 * when it is of another content: the registry would vouch for a file that is not there); an archive's file may
 * be registered twice by one copy (`archive.ts`), so its row takes the facts of the last time.
 * `finished` is the writer's answer; null reads the object back for its size and SHA-256. With `holder`
 * the row is written only while that lease holds the run, in the same statement: one that slept would
 * bring back the row of a file a later copy took away (`lease_lost`).
 */
export async function registerRetainedFile(
  tenantId: string,
  file: RetainedFileCursor,
  finished: { bytes: number; sha256: string } | null,
  db: SqlRunner = authDb('admin'),
  store?: OpsStore,
  holder?: ArchiveHolder,
): Promise<RetainedFile> {
  let sum = finished;
  if (!sum) {
    if (!store) throw new TypeError('retained: a store is needed to read the file back');
    sum = await hashBack(store, file.key);
  }
  const columns = `id::text as id, object_key, kind, source, ${ISO('period_from')},
            ${ISO('period_to')}, ${ISO('expires_at')}, ${ISO('counted_from')}, rows, bytes, sha256`;
  const [written] = await db.query<ArchiveRow>(
    `with held as (
       select 1 from platform.archive_runs
        where database_id = $13::text and part = $14::text and lease_until = $15::timestamptz
          and state = 'running' for share)
     insert into platform.retained_archives
       (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
        expires_at, counted_from)
     select $1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::timestamptz, $7::timestamptz,
            $8::bigint, $9::bigint, $10::text, $11::timestamptz, $12::timestamptz
      where $13::text is null or exists (select 1 from held)
     on conflict (object_key) do update
       set period_from = excluded.period_from, period_to = excluded.period_to,
           rows = excluded.rows, bytes = excluded.bytes, sha256 = excluded.sha256,
           expires_at = excluded.expires_at, counted_from = excluded.counted_from,
           removed_at = null
     where retained_archives.source = 'archive'
     returning ${columns}`,
    [
      newId(),
      tenantId,
      file.kind,
      file.source,
      file.key,
      file.periodFrom,
      file.periodTo,
      file.rows,
      sum.bytes,
      sum.sha256,
      file.expiresAt,
      file.countedFrom ?? null,
      holder?.databaseId ?? null,
      holder?.part ?? null,
      holder?.lease ?? null,
    ],
  );
  if (!written && holder) throw new LifecycleError('lease_lost');
  // Nothing written: a deletion's file that is registered already.
  const [row] = written
    ? [written]
    : await db.query<ArchiveRow>(
        `select ${columns} from platform.retained_archives where object_key = $1`,
        [file.key],
      );
  if (!row) throw new Error('retained: the registered file is missing');
  if (
    Number(row.rows) !== file.rows ||
    Number(row.bytes) !== sum.bytes ||
    row.sha256 !== sum.sha256
  ) {
    throw new RetainedMismatchError();
  }
  return {
    id: row.id,
    key: row.object_key,
    kind: row.kind,
    source: row.source,
    periodFrom: row.period_from,
    periodTo: row.period_to,
    expiresAt: row.expires_at,
    countedFrom: row.counted_from,
    rows: Number(row.rows),
    bytes: Number(row.bytes),
    sha256: row.sha256,
  };
}

/**
 * Corrects `expires_at` of a file just registered to the years of now: `lifecycle.setRetention`
 * moves only the files registered when it runs, not one that is being written. Without a
 * retention row nobody changed the years (or the tenant is gone), and the file keeps its own.
 * The tenant's row is locked first, as `lifecycle.setRetention` locks it: a change of the years in
 * progress commits before the years are read here, and one that comes after finds the file
 * registered, so no file keeps the years of before.
 */
export async function correctExpiry(tenantId: string, file: RetainedFile): Promise<void> {
  await authDb('admin').transaction(async (tx) => {
    await tx.query('select 1 from platform.tenants where id = $1::uuid for share', [tenantId]);
    const [row] = await tx.query<{ years: number }>(
      'select audit_keep_years as years from platform.tenant_retention where tenant_id = $1::uuid',
      [tenantId],
    );
    if (!row) return;
    const expiresAt = expiresAfter(file.countedFrom ?? file.periodTo, Number(row.years));
    if (expiresAt === file.expiresAt) return;
    await tx.query(
      `update platform.retained_archives set expires_at = $2::timestamptz
        where id = $1::uuid and removed_at is null`,
      [file.id, expiresAt],
    );
  });
}

/**
 * Lets go of a file nobody writes on: one that was finished before the stop is registered, so that it
 * expires like the others, any other is aborted.
 */
export async function leaveRetainedFile(
  store: OpsStore,
  tenantId: string,
  file: RetainedFileCursor,
): Promise<void> {
  if (file.writer && (await store.stat(file.key))) {
    await correctExpiry(
      tenantId,
      await registerRetainedFile(tenantId, file, null, undefined, store),
    );
  } else {
    await abortRetainedFile(store, file);
  }
}

/**
 * Removes what an unfinished retained file left in the store: its pending object and (S3) every
 * unfinished upload of its key. A finished file is not touched, nor is the earlier one it was to
 * take the place of (`over`). Safe to repeat.
 */
export async function abortRetainedFile(store: OpsStore, file: RetainedFileCursor): Promise<void> {
  if (!file.over && (await store.stat(file.key))) return;
  await removePieces(store, file.key);
}

/** Removes the pieces of a file, not the file: its pending object and (S3) its unfinished uploads. */
export async function removePieces(store: OpsStore, key: string): Promise<void> {
  if (store.kind === 's3') await store.abortOtherUploads(key, null);
  await store.remove(`${key}${PENDING_SUFFIX}`);
}

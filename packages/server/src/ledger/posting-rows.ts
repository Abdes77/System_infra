// The rows of `tenant.ledger_postings`: what automatic posting did with each source (docs/design/
// part-18.md 3.2 and D16). This file is the only code that reads or writes the table. It keeps two
// promises, whatever repeats, races or is killed: one source has at most one row, and a posted row
// never changes. It knows nothing of invoices, payments or entries.
//
// LOCK ORDER, everywhere: the source (`lockSource`), then the document (`lockDocument`), then what
// posting takes (number counter, balances). Never the source after the document: two transactions
// that take them in different orders wait for each other until the database ends one of them.
//
// Both locks are advisory and end with the transaction, so a killed worker leaves neither a lock
// nor a row. The lock of a source exists before its row does; the unique key `(tenant_id, source,
// source_id)` is the second barrier, for a caller that did not take the lock. No function here
// opens a transaction for a write: the caller's `commitChange` does, with its audit row and events.
import {
  InvalidChangeError,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';

export type PostingState = 'posted' | 'failed' | 'skipped';

export interface PostingRow {
  id: string;
  /** The key of the source, e.g. `invoice`; with `sourceId` it is unique in the tenant. */
  source: string;
  sourceId: string;
  /** The document whose receivable the posting belongs to. */
  documentId: string | null;
  legalEntityId: string | null;
  /** `YYYY-MM-DD`. */
  sourceDate: string | null;
  state: PostingState;
  /** The entry made; null unless `posted`. */
  entryId: string | null;
  /** Signed effect on the receivable in minor units of the base currency; 0 unless `posted`. */
  receivableBase: number;
  /** The refusal code; empty when `posted`. */
  issue: string;
  detail: JsonObject;
  attempts: number;
  /** ISO 8601 in UTC, with milliseconds; `updatedAt` too. */
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
}

/** What one attempt came to. `id` is used when the source has no row yet; a row keeps its id. */
export type PostingOutcome = Pick<
  PostingRow,
  'id' | 'source' | 'sourceId' | 'documentId' | 'legalEntityId' | 'sourceDate' | 'updatedBy'
> &
  (
    | { state: 'posted'; entryId: string; receivableBase: number; detail?: JsonObject }
    | { state: 'failed' | 'skipped'; issue: string; detail?: JsonObject }
  );

/** The rows of one page of `listPostings`. */
export const POSTINGS_PAGE = 50;
/** The most ids one call of `sourcesWithRow` takes. */
export const MAX_SOURCE_IDS = 500;

type ReadTx = Pick<TenantReadTx, 'query' | 'tenantId'>;

const stampOf = (column: string, fraction: 'MS' | 'US'): string =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.${fraction}"Z"')`;

const COLUMNS = `id::text as id, source, source_id::text as "sourceId",
  document_id::text as "documentId", legal_entity_id::text as "legalEntityId",
  to_char(source_date, 'YYYY-MM-DD') as "sourceDate", state, entry_id::text as "entryId",
  receivable_base::text as "receivableBase", issue, detail, attempts,
  ${stampOf('created_at', 'MS')} as "createdAt", ${stampOf('updated_at', 'MS')} as "updatedAt",
  updated_by::text as "updatedBy"`;

/** A row as `COLUMNS` reads it: the amount is text, so no digit is lost before it is checked. */
type StoredRow = Omit<PostingRow, 'receivableBase'> & { receivableBase: string };

function rowOf(stored: StoredRow): PostingRow {
  const receivableBase = Number(stored.receivableBase);
  if (!Number.isSafeInteger(receivableBase)) {
    throw new RangeError(`posting ${stored.id}: receivable_base is not a safe integer`);
  }
  return { ...stored, receivableBase };
}

// ---------- locks ----------

// The ids go through `::uuid`, so an id in capitals takes the same lock. The key names the tenant:
// advisory locks are shared by the whole database.
const LOCK_SOURCE = `select pg_advisory_xact_lock(hashtextextended(
  'ledger.posting:' || ($1::uuid)::text || ':' || $2::text || ':' || ($3::uuid)::text, 0))`;
const LOCK_DOCUMENT = `select pg_advisory_xact_lock(hashtextextended(
  'ledger.document:' || ($1::uuid)::text || ':' || ($2::uuid)::text, 0))`;

/**
 * Takes the lock of one source until the transaction ends, then answers its row, locked too, or
 * null when it has none. Two statements: one that waits for a lock keeps the snapshot it took
 * before the wait, so only a later one sees the row the other transaction wrote.
 */
export async function lockSource(
  tx: TenantWriteTx,
  source: string,
  sourceId: string,
): Promise<PostingRow | null> {
  await tx.query(LOCK_SOURCE, [tx.tenantId, source, sourceId]);
  const [row] = await tx.query<StoredRow>(
    `select ${COLUMNS} from tenant.ledger_postings
      where tenant_id = $1::uuid and source = $2 and source_id = $3::uuid for update`,
    [tx.tenantId, source, sourceId],
  );
  return row ? rowOf(row) : null;
}

/** Takes the lock of one document until the transaction ends; always after `lockSource`. */
export async function lockDocument(tx: TenantWriteTx, documentId: string): Promise<void> {
  await tx.query(LOCK_DOCUMENT, [tx.tenantId, documentId]);
}

// ---------- the write ----------

/**
 * Writes what an attempt came to: inserts the source's row (`before` null, `attempts` 1) or updates
 * the one `lockSource` gave (`attempts` + 1). A failed or skipped row may become any state. A posted
 * row never changes: that, a second row of a source and a row that changed since it was read are
 * an `InvalidChangeError`, which undoes the caller's change.
 */
export async function savePosting(
  tx: TenantWriteTx,
  before: PostingRow | null,
  next: PostingOutcome,
): Promise<PostingRow> {
  const name = `posting ${next.source} ${next.sourceId}`;
  if (before?.state === 'posted') throw new InvalidChangeError(`${name}: already posted`);
  const made =
    next.state === 'posted'
      ? { entryId: next.entryId, receivableBase: next.receivableBase, issue: '' }
      : { entryId: null, receivableBase: 0, issue: next.issue };
  if (!Number.isSafeInteger(made.receivableBase)) {
    throw new InvalidChangeError(`${name}: receivableBase is not a safe integer`);
  }
  const values = [
    tx.tenantId,
    before?.id ?? next.id,
    next.source,
    next.sourceId,
    next.documentId,
    next.legalEntityId,
    next.sourceDate,
    next.state,
    made.entryId,
    made.receivableBase,
    made.issue,
    JSON.stringify(next.detail ?? {}),
    next.updatedBy,
  ];
  // `statement_timestamp()`, not `now()`: a transaction that waited for the lock began before the
  // one it waited for wrote its row, and the time of a row must not go back.
  const [row] = before
    ? await tx.query<StoredRow>(
        `update tenant.ledger_postings
            set document_id = $5::uuid, legal_entity_id = $6::uuid, source_date = $7::date,
                state = $8, entry_id = $9::uuid, receivable_base = $10::bigint, issue = $11,
                detail = $12::jsonb, updated_by = $13::uuid, attempts = attempts + 1,
                updated_at = statement_timestamp()
          where tenant_id = $1::uuid and id = $2::uuid and source = $3 and source_id = $4::uuid
            and state <> 'posted' and attempts = $14::int
          returning ${COLUMNS}`,
        [...values, before.attempts],
      )
    : await tx.query<StoredRow>(
        `insert into tenant.ledger_postings
           (tenant_id, id, source, source_id, document_id, legal_entity_id, source_date, state,
            entry_id, receivable_base, issue, detail, updated_by, attempts, created_at, updated_at)
         values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::uuid, $7::date, $8,
                 $9::uuid, $10::bigint, $11, $12::jsonb, $13::uuid, 1, statement_timestamp(),
                 statement_timestamp())
         on conflict do nothing
         returning ${COLUMNS}`,
        values,
      );
  if (!row) {
    throw new InvalidChangeError(
      before ? `${name}: changed since it was read` : `${name}: has a row already`,
    );
  }
  return rowOf(row);
}

// ---------- reads ----------

/** The rows of every source of one document, in the order they were made. */
export async function rowsOfDocument(tx: ReadTx, documentId: string): Promise<PostingRow[]> {
  const rows = await tx.query<StoredRow>(
    `select ${COLUMNS} from tenant.ledger_postings
      where tenant_id = $1::uuid and document_id = $2::uuid order by ledger_postings.id`,
    [tx.tenantId, documentId],
  );
  return rows.map(rowOf);
}

/** The row of one id; null when the tenant has none. */
export async function postingById(tx: ReadTx, id: string): Promise<PostingRow | null> {
  const [row] = await tx.query<StoredRow>(
    `select ${COLUMNS} from tenant.ledger_postings
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  return row ? rowOf(row) : null;
}

/** Those of `ids` (at most 500, else a `RangeError`) that have a row, in whatever state. */
export async function sourcesWithRow(
  tx: ReadTx,
  source: string,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length > MAX_SOURCE_IDS) {
    throw new RangeError(`sourcesWithRow: ${ids.length} ids, at most ${MAX_SOURCE_IDS}`);
  }
  if (ids.length === 0) return new Set();
  const rows = await tx.query<{ id: string }>(
    `select source_id::text as id from tenant.ledger_postings
      where tenant_id = $1::uuid and source = $2 and source_id = any($3::uuid[])`,
    [tx.tenantId, source, ids],
  );
  return new Set(rows.map((row) => row.id));
}

/** The failed postings of an entity whose source is dated `from` to `to`, both days included. */
export async function countFailed(
  tx: ReadTx,
  q: { legalEntityId: string; from: string; to: string },
): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.ledger_postings
      where tenant_id = $1::uuid and state = 'failed' and legal_entity_id = $2::uuid
        and source_date between $3::date and $4::date`,
    [tx.tenantId, q.legalEntityId, q.from, q.to],
  );
  return row?.n ?? 0;
}

// ---------- the paged list ----------

/** The place after a row: its keys in the order of the list of its state. */
interface Position {
  state: PostingState;
  /** `updated_at` with its microseconds, which a JavaScript date would lose; null for `posted`. */
  at: string | null;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** Whether `at` is a moment that exists; PostgreSQL has no year 0000. */
function isStamp(at: unknown): at is string {
  if (typeof at !== 'string' || !STAMP.test(at) || at.startsWith('0000')) return false;
  const toMillis = `${at.slice(0, 23)}Z`;
  const ms = Date.parse(toMillis);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === toMillis;
}

const encodeCursor = (p: Position): string =>
  Buffer.from(JSON.stringify([p.state, p.at, p.id]), 'utf8').toString('base64url');

/** The place a cursor names; anything `encodeCursor` did not write for `state` is refused. */
function decodeCursor(cursor: string, state: PostingState): Position {
  const refused = new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw refused;
  }
  if (!Array.isArray(parsed)) throw refused;
  const [of, at, id] = parsed as unknown[];
  if (of !== state || typeof id !== 'string' || !UUID.test(id)) throw refused;
  if (state === 'posted' ? at !== null : !isStamp(at)) throw refused;
  const position: Position = { state, at: at as string | null, id };
  // Only the exact text the server writes is read (no further member, no ignored characters).
  if (encodeCursor(position) !== cursor) throw refused;
  return position;
}

/**
 * One page of the tenant's postings of one state: `failed` and `skipped` by their last change,
 * oldest first; `posted` newest first. `nextCursor` is null on the last page.
 */
export async function listPostings(
  db: TenantDb,
  q: { state: PostingState; legalEntityId?: string; cursor?: string },
): Promise<{ rows: PostingRow[]; nextCursor: string | null }> {
  const after = q.cursor === undefined ? null : decodeCursor(q.cursor, q.state);
  const found = await db.read((tx) => {
    const params: unknown[] = [tx.tenantId, q.state];
    const param = (value: unknown): string => `$${params.push(value)}`;
    const where = ['tenant_id = $1::uuid', 'state = $2'];
    // Written out, not a parameter: only so can the planner use the partial index.
    if (q.state !== 'posted') where.push(`state <> 'posted'`);
    if (q.legalEntityId !== undefined) {
      where.push(`legal_entity_id = ${param(q.legalEntityId)}::uuid`);
    }
    if (after?.at != null) {
      // Through `::text`: the driver would make a date of it and lose the microseconds.
      where.push(
        `(updated_at, id) > (${param(after.at)}::text::timestamptz, ${param(after.id)}::uuid)`,
      );
    } else if (after) {
      where.push(`id < ${param(after.id)}::uuid`);
    }
    // Qualified: `id` alone would be the text of the select list.
    const order =
      q.state === 'posted'
        ? 'ledger_postings.id desc'
        : 'ledger_postings.updated_at, ledger_postings.id';
    return tx.query<StoredRow & { stamp: string }>(
      `select ${COLUMNS}, ${stampOf('updated_at', 'US')} as stamp
         from tenant.ledger_postings
        where ${where.join(' and ')}
        order by ${order}
        limit ${POSTINGS_PAGE + 1}`,
      params,
    );
  });
  const page = found.slice(0, POSTINGS_PAGE);
  const last = page.at(-1);
  return {
    rows: page.map(({ stamp: _, ...row }) => rowOf(row)),
    nextCursor:
      found.length > POSTINGS_PAGE && last
        ? encodeCursor({
            state: q.state,
            at: q.state === 'posted' ? null : last.stamp,
            id: last.id,
          })
        : null,
  };
}

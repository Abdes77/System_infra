// One end for every run (docs/design/part-40-core.md C3, C11 and 5.4; autobuild/SPEC.md Q40.116):
// what each row of the ledger (`tenant.intake_writes`) became, and with it the links, so that the
// next import knows every record that was written, however the run ended.
//
// Settling records what happened. It asks the history of the records (`writtenBy`), nothing of a
// person's rights, and answers numbers only, to jobs only. It works at any time later: after the
// command log forgot the ids and after staging was cleaned.
//
//   settleRun      a run that ends or has ended: every row whose write is over gets its end
//   settleImport   a load at work: its batch; a row nobody wrote or refused goes back to `open`
//   settleEarlier  before a preview or a load: the runs before it
//
// The history is asked first, then the errors of the import, by the line of the row. A write counts
// only when it is the import's own (`ownWrites`): a person can use a command id for theirs.
//
// Audit entries and events hold ids, codes and numbers; the ids of a source may be e-mail addresses.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { RUN_LIMIT_MS } from '@erp/jobs';
import {
  untouchedSince,
  versionActorOf,
  versionOfCommand,
  WRITTEN_BY_MAX,
  writtenBy,
} from '@erp/records';
import { SLICE_MS } from '../limits/bulk.ts';
import type { ImportError } from '../procedures/csv-import.ts';
import { closeLoad, unclosedLoads } from './report.ts';
import { ISSUES_MAX } from './rows.ts';
import { change, IntakeConflictError, type RunState, runChanged, UUID } from './store.ts';

/** A row of the ledger: a write a run asked for, and what became of it. */
export interface LedgerRow {
  commandId: string;
  /** From 1 in the order of the hand-over. */
  seq: number;
  /** The `tenant.imports` row it was handed over with, and its line there; null in passes 3 and 4. */
  importId: string | null;
  line: number | null;
  /** Where the row stood in staging. A later collect may have put another one there. */
  objectNo: number;
  rowNo: number;
  /** 1 the row, 2 its references to its own object, 3 owner or person field, 4 files. */
  pass: number;
  typeId: string;
  recordId: string;
  sourceObject: string;
  sourceKey: string;
  state: 'open' | 'handed' | 'written' | 'refused' | 'undone' | 'kept';
  action: 'create' | 'update' | null;
  version: number | null;
  undoCommandId: string | null;
  keptReason: string | null;
}
/** What names a row of the ledger and its staged row. */
export type RowPlace = Pick<
  LedgerRow,
  'commandId' | 'pass' | 'action' | 'objectNo' | 'rowNo' | 'sourceObject' | 'sourceKey'
>;
/** A row of the ledger the history knows. */
export type WrittenRow = LedgerRow & { action: 'create' | 'update'; version: number };

/** A staged row that is still the one the ledger names. */
export interface StagedRow {
  commandId: string;
  /** 1 the row, 2 its references to its own table. */
  pass: number;
  /** What the write did; in pass 2 always `update`. */
  action: 'create' | 'update';
  sourceObject: string;
  sourceKey: string;
  objectNo: number;
  rowNo: number;
  columns: string[];
  cells: (string | null)[];
  /** What the source says; null for files. As the database writes it: a `Date` loses microseconds. */
  sourceChangedAt: string | null;
}
export type Known = { contentHash: string | null; sourceOwner: string | null };
/**
 * What only the caller can work out of staged rows, by command id: the hash of the row (`contentHash`
 * of rows.ts) and the owner at the source (`knownOf` of known.ts). Called inside the transaction. A
 * row it leaves out gets neither: a null hash makes the next import write the record again. Of a row
 * with two passes the last one that is written brings the hash; the first says null until then.
 */
export type KnownOf = (
  rows: readonly StagedRow[],
  tx: TenantWriteTx,
) => Promise<ReadonlyMap<string, Known>>;

export interface SettleOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now`. */
  clock?: () => number;
  /** The work of one call in milliseconds; default `SLICE_MS`. */
  sliceMs?: number;
  /** Default: hash and owner stay null. */
  knownOf?: KnownOf;
}

/**
 * How long an import may still write after somebody else ended it: a cancel, its sweep (`expired`) or
 * a restore (`restored`). They set the status at once, while the slice of `records.import` at work
 * looks at it only when it begins and when it ends. The runner cuts a slice off after `RUN_LIMIT_MS`;
 * the rest is for the row it is writing then.
 */
export const CANCELLED_WRITES_MS = RUN_LIMIT_MS + 10_000;

// ---------- how an import ended ----------

/**
 * The codes with which `records.import` ends an import itself: the run that does so writes nothing
 * more. Any other end came from outside, and one of them leaves no code: `expired` is not added to a
 * list of errors that is full.
 */
const ENDED_BY_ITSELF: ReadonlySet<string | null> = new Set([
  'no_access',
  'not_found',
  'forbidden',
  'rows_missing',
  'duplicate_column',
  'unknown_column',
]);

type RowIssue = { field: string; code: string };
interface ImportEnd {
  code: string | null;
  rows: Map<number, RowIssue[]>;
}

/**
 * `tenant.imports.errors` read apart. The entry that says why a `failed` import ended stands at row 0
 * or 1, which speak of the whole file; only `rows_missing` names the row it stopped at. The others
 * are errors of rows, `row` counting from 2.
 */
function endOf(status: string, errors: readonly ImportError[]): ImportEnd {
  const ofFile = errors.find(({ row }) => row < 2);
  const ending =
    status === 'failed'
      ? (ofFile ?? errors.findLast(({ message }) => message === 'rows_missing'))
      : undefined;
  const rows: ImportEnd['rows'] = new Map();
  for (const error of errors) {
    if (error === ending || error.row < 2) continue;
    const issue = { field: error.field ?? '', code: error.message };
    const line = error.row - 2;
    const known = rows.get(line);
    if (known) known.push(issue);
    else rows.set(line, [issue]);
  }
  return { code: ending?.message ?? null, rows };
}

/**
 * Why an import ended, and the codes of each row it refused, by the `line` of the ledger. `code` is
 * null for one that did not fail, and for one that expired with its list of errors full. The list
 * keeps 100 entries, not rows: a row that is not named may have been refused all the same.
 */
export function errorsOfImport(
  status: string,
  errors: readonly ImportError[],
): { code: string | null; rows: Map<number, string[]> } {
  const { code, rows } = endOf(status, errors);
  return {
    code,
    rows: new Map([...rows].map(([line, issues]) => [line, issues.map((issue) => issue.code)])),
  };
}

type ImportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
interface ImportOf extends ImportEnd {
  status: ImportStatus;
  mode: string;
  /** It was ended a moment ago by somebody else and may still write a row. */
  waits: boolean;
}

/** These imports by id; one that is gone is not in it. */
async function importsOf(tx: TenantReadTx, ids: readonly string[]): Promise<Map<string, ImportOf>> {
  if (ids.length === 0) return new Map();
  // A cancel is judged by the start of the import when it has no end; every way to `failed` sets one.
  const found = await tx.query<
    Pick<ImportOf, 'status' | 'mode'> & { id: string; errors: unknown; recent: boolean }
  >(
    `select id::text as id, status, mode, errors,
            (case when status = 'cancelled' then coalesce(finished_at, created_at)
                  else finished_at end > now() - $3::int * interval '1 millisecond') is true as recent
       from tenant.imports where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [tx.tenantId, ids, CANCELLED_WRITES_MS],
  );
  return new Map(
    found.map(({ id, status, mode, errors, recent }) => {
      const end = endOf(status, Array.isArray(errors) ? (errors as ImportError[]) : []);
      const fromOutside =
        status === 'cancelled' || (status === 'failed' && !ENDED_BY_ITSELF.has(end.code));
      return [id, { ...end, status, mode, waits: recent && fromOutside }];
    }),
  );
}

// ---------- reading the ledger ----------

const COLUMNS = `w.command_id::text as "commandId", w.seq::float8 as seq,
  w.import_id::text as "importId", w.line, w.object_no as "objectNo", w.row_no as "rowNo", w.pass,
  w.type_id::text as "typeId", w.record_id::text as "recordId", w.source_object as "sourceObject",
  w.source_key as "sourceKey", w.state, w.action, w.written_version as version,
  w.undo_command_id::text as "undoCommandId", w.kept_reason as "keptReason"`;

/** The last row of the page before. */
type After = Pick<LedgerRow, 'seq' | 'commandId'> | undefined;
const AFTER = '($3::bigint is null or (w.seq, w.command_id) > ($3::bigint, $4::uuid))';

/** A page of a run's ledger in the order of the hand-over; `after` is the last row of the page before. */
export async function ledgerOf(
  db: TenantDb,
  runId: string,
  page: { after?: After; limit?: number } = {},
): Promise<LedgerRow[]> {
  if (!UUID.test(runId)) return [];
  return db.read((tx) =>
    tx.query<LedgerRow & Record<string, unknown>>(
      `select ${COLUMNS} from tenant.intake_writes w
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and ${AFTER}
        order by w.seq, w.command_id limit $5::int`,
      [
        tx.tenantId,
        runId,
        page.after?.seq ?? null,
        page.after?.commandId ?? null,
        page.limit ?? WRITTEN_BY_MAX,
      ],
    ),
  );
}

type Unsettled = LedgerRow & { projectId: string };

/**
 * The next rows without an end whose write is over: with an import, once that is neither queued nor
 * running, or gone; without one, once the run itself is not active. With their imports, whose end
 * does not change any more.
 */
const unsettledOf = (
  db: TenantDb,
  runId: string,
  after: After,
): Promise<{ page: Unsettled[]; imports: Map<string, ImportOf> }> =>
  db.read(async (tx) => {
    const page = await tx.query<Unsettled & Record<string, unknown>>(
      `select ${COLUMNS}, r.project_id::text as "projectId"
         from tenant.intake_writes w
         join tenant.intake_runs r on r.tenant_id = w.tenant_id and r.id = w.run_id
         left join tenant.imports i on i.tenant_id = w.tenant_id and i.id = w.import_id
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and ${AFTER}
          and w.state in ('open', 'handed')
          and case when w.import_id is null then r.state not in ('queued', 'running', 'paused')
                   else i.id is null or i.status not in ('queued', 'running') end
        order by w.seq, w.command_id limit $5::int`,
      [tx.tenantId, runId, after?.seq ?? null, after?.commandId ?? null, WRITTEN_BY_MAX],
    );
    const ids = new Set(page.flatMap(({ importId }) => importId ?? []));
    return { page, imports: await importsOf(tx, [...ids]) };
  });

// ---------- whose write it was ----------

/**
 * The rows of `rows` the history knows as the import's own writes, in their order; asked in the
 * caller's transaction. The rule is that of the import mark (mark.ts, TIMPS1-F3), by the same two
 * questions of `@erp/records`: the write is the first one of the record with the command id, by
 * anybody, and the first one of the project's owner, as whom an import writes; and what a batch of
 * new rows made is version 1. So a colleague's write with the id of a row that was never written is
 * not taken for the import's. A write nobody's name stands on is the system's, which takes no command
 * id from a person: it counts too.
 */
async function ownWrites(
  tx: TenantWriteTx,
  owner: string | null,
  rows: readonly LedgerRow[],
  imports: ReadonlyMap<string, ImportOf>,
): Promise<WrittenRow[]> {
  const found = new Map<string, { version: number; action: 'create' | 'update' }>();
  for (const typeId of new Set(rows.map((row) => row.typeId))) {
    const writes = rows.filter((row) => row.typeId === typeId);
    for (const [id, write] of await writtenBy({ read: (fn) => fn(tx) }, typeId, writes))
      found.set(id, write);
  }
  const known = rows.filter((row) => found.has(row.commandId));
  const byOwner = await versionOfCommand(
    tx,
    known.flatMap(({ commandId, typeId, recordId }) =>
      owner === null ? [] : [{ commandId, typeId, recordId, userId: owner }],
    ),
  );
  const inside: TenantDb = { tenantId: tx.tenantId, read: (fn) => fn(tx) };
  const own: WrittenRow[] = [];
  for (const row of known) {
    const write = found.get(row.commandId);
    if (!write) continue;
    const { typeId, recordId, commandId } = row;
    if (!byOwner.has(commandId)) {
      // One question a row, for the few whose write is not the owner's.
      const actor = await versionActorOf(inside, typeId, recordId, write.version);
      if (actor === null || actor.userId !== null || actor.staffId !== null) continue;
    } else if (byOwner.get(commandId) !== write.version) continue;
    const isNew = row.importId !== null && imports.get(row.importId)?.mode === 'create';
    if (!isNew || write.version === 1) own.push({ ...row, ...write });
  }
  return own;
}

// ---------- the staged rows ----------

/** The staged row `r` of a row of the ledger `g`, in its table `o`: see `setResults`. */
const STAGED_ROW = `g.command_id::text as "commandId", g.pass, g.action,
  g.source_object as "sourceObject", r.source_key as "sourceKey", r.object_no as "objectNo",
  r.row_no as "rowNo", o.columns, r.cells, r.source_changed_at::text as "sourceChangedAt"`;
const IS_ITS_ROW = `r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = g.object_no
        and r.row_no = g.row_no and r.source_key = g.source_key`;
const ITS_TABLE = `join tenant.intake_objects o on o.tenant_id = $1::uuid and o.project_id = $2::uuid
        and o.object_no = g.object_no and o.object_key = g.source_object and o.state = 'ready'`;

type Result = { result: 'created' | 'updated' } | { result: 'skipped'; reason: string };
/**
 * Writes `result` on the staged rows of `rows` and answers those that are still known. A place in a
 * table proves nothing, since a new collect puts other rows there: the row counts only when the key
 * of its table and its own key are the ledger's, in a table that is ready (a restore leaves tables
 * of another time behind, `stale`). A row that already has a result does not become `skipped`.
 */
async function setResults<R extends RowPlace>(
  tx: TenantWriteTx,
  projectId: string,
  rows: readonly R[],
  resultOf: (row: R) => Result,
): Promise<StagedRow[]> {
  // Pass 1 is the row itself; the later passes add to a record whose row has its result.
  const own = rows.filter((row) => row.pass === 1);
  if (own.length === 0) return [];
  const given = own.map((row) => {
    const { commandId, objectNo, rowNo, sourceObject, sourceKey } = row;
    const { result, ...more } = resultOf(row);
    return {
      ...{ command_id: commandId, pass: row.pass, action: row.action, object_no: objectNo },
      ...{ row_no: rowNo, source_object: sourceObject, source_key: sourceKey, result },
      reason: 'reason' in more ? more.reason : null,
    };
  });
  return tx.query<StagedRow & Record<string, unknown>>(
    `update tenant.intake_rows r
        set result = g.result, reason = coalesce(g.reason, r.reason)
       from jsonb_to_recordset($3::jsonb)
              as g(command_id uuid, pass int, action text, object_no int, row_no int,
                   source_object text, source_key text, result text, reason text)
       ${ITS_TABLE}
      where ${IS_ITS_ROW} and (g.result <> 'skipped' or r.result is null)
      returning ${STAGED_ROW}`,
    [tx.tenantId, projectId, JSON.stringify(given)],
  );
}

/** The staged rows of the second passes among `rows`, known by the rule of `setResults`. */
async function stagedLater(
  tx: TenantWriteTx,
  projectId: string,
  rows: readonly WrittenRow[],
): Promise<StagedRow[]> {
  const later = rows.filter((row) => row.pass === 2);
  if (later.length === 0) return [];
  return tx.query<StagedRow & Record<string, unknown>>(
    `select ${STAGED_ROW}
       from unnest($3::uuid[], $4::int[], $5::int[], $6::text[], $7::text[], $8::text[])
              as w(command_id, object_no, row_no, source_object, source_key, action)
      cross join lateral (select w.*, 2 as pass) g
       ${ITS_TABLE}
       join tenant.intake_rows r on ${IS_ITS_ROW}`,
    [
      tx.tenantId,
      projectId,
      later.map((row) => row.commandId),
      later.map((row) => row.objectNo),
      later.map((row) => row.rowNo),
      later.map((row) => row.sourceObject),
      later.map((row) => row.sourceKey),
      later.map((row) => row.action),
    ],
  );
}

/** Puts issues before those a staged row has, each once and `ISSUES_MAX` at most. */
export async function addIssues(
  tx: TenantWriteTx,
  projectId: string,
  rows: readonly { row: RowPlace; issues: readonly RowIssue[] }[],
): Promise<void> {
  // One entry a staged row: two passes of it may stand here.
  const places = new Map<string, { [key: string]: unknown; issues: RowIssue[] }>();
  for (const { row, issues } of rows) {
    if (issues.length === 0) continue;
    const { objectNo, rowNo, sourceObject, sourceKey } = row;
    const key = JSON.stringify([objectNo, rowNo, sourceObject, sourceKey]);
    const place = places.get(key);
    if (place) place.issues.push(...issues);
    else {
      places.set(key, {
        ...{ object_no: objectNo, row_no: rowNo, source_object: sourceObject },
        ...{ source_key: sourceKey, issues: [...issues] },
      });
    }
  }
  if (places.size === 0) return;
  await tx.query(
    `update tenant.intake_rows r
        set issues = (
              select coalesce(jsonb_agg(l.issue order by l.n), '[]') from (
                select e.issue, min(e.n) as n
                  from jsonb_array_elements(g.issues || r.issues) with ordinality as e(issue, n)
                 group by e.issue order by 2 limit ${ISSUES_MAX}) l)
       from jsonb_to_recordset($3::jsonb)
              as g(object_no int, row_no int, source_object text, source_key text, issues jsonb)
       ${ITS_TABLE}
      where ${IS_ITS_ROW}`,
    [tx.tenantId, projectId, JSON.stringify([...places.values()])],
  );
}

// ---------- the links ----------

/** The most characters of an owner a link takes (`intake_links_source_owner_check`). */
const OWNER_MAX = 254;
/** An owner that is too long is left out: half an address or id would name somebody else. */
const fittingOwner = (owner: string | null | undefined): string | null =>
  owner == null || [...owner].length > OWNER_MAX ? null : owner;

type Link = {
  source_object: string;
  source_key: string;
  type_id: string;
  record_id: string;
  record_version: number;
  content_hash: string | null;
  source_owner: string | null;
  source_changed_at: string | null;
  run_id: string;
};
const keyOf = (object: string, key: string): string => JSON.stringify([object, key]);

/**
 * Inserts or moves the links of written rows, which come in the order they were handed over. Answers
 * the rows whose record somebody else wrote since the link: the import went over that edit (C11).
 */
async function setLinks(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
  rows: readonly WrittenRow[],
  knownOf: KnownOf | undefined,
  staged: readonly StagedRow[],
): Promise<WrittenRow[]> {
  const present = await tx.query<Link>(
    `select l.source_object, l.source_key, l.type_id::text as type_id,
            l.record_id::text as record_id, l.record_version, l.content_hash, l.source_owner,
            l.source_changed_at::text as source_changed_at, l.run_id::text as run_id
       from tenant.intake_links l
      where l.tenant_id = $1::uuid and l.project_id = $2::uuid
        and (l.source_object, l.source_key) in (select * from unnest($3::text[], $4::text[]))
        for update`,
    [tx.tenantId, run.projectId, rows.map((r) => r.sourceObject), rows.map((r) => r.sourceKey)],
  );
  const links = new Map(present.map((l) => [keyOf(l.source_object, l.source_key), l]));
  const changedAt = new Map(staged.map((row) => [row.commandId, row.sourceChangedAt]));
  const known: ReadonlyMap<string, Known> =
    knownOf && staged.length > 0 ? await knownOf(staged, tx) : new Map();
  const moved = new Set<Link>();
  const changedDuring: WrittenRow[] = [];
  for (const row of rows) {
    const key = keyOf(row.sourceObject, row.sourceKey);
    // What the row itself brings; the later passes only add to the same record.
    const own = row.pass === 1 && {
      run_id: run.runId,
      content_hash: known.get(row.commandId)?.contentHash ?? null,
      source_owner: fittingOwner(known.get(row.commandId)?.sourceOwner),
      source_changed_at: changedAt.get(row.commandId) ?? null,
    };
    const link = links.get(key);
    if (!link) {
      if (!own) continue;
      const made: Link = {
        source_object: row.sourceObject,
        source_key: row.sourceKey,
        type_id: row.typeId,
        record_id: row.recordId,
        record_version: row.version,
        ...own,
      };
      links.set(key, made);
      moved.add(made);
      continue;
    }
    // The link of another record stays, and so does one that already tells of a later write.
    if (link.type_id !== row.typeId || link.record_id !== row.recordId) continue;
    if (row.version < link.record_version) continue;
    // Any other step leaves the version behind the record's: a change made here still shows.
    const next = row.version === link.record_version + 1;
    if (row.version > link.record_version + 1) changedDuring.push(row);
    // The last pass of the row this run wrote brings the hash of both.
    const hash =
      row.pass === 2 && link.run_id === run.runId ? known.get(row.commandId)?.contentHash : null;
    if (!next && !own && !hash) continue;
    if (next) link.record_version = row.version;
    if (own) Object.assign(link, own);
    if (hash) link.content_hash = hash;
    moved.add(link);
  }
  if (moved.size === 0) return changedDuring;
  // A restore between the write and now raised the record's version, with no row in the history: the
  // link of a record nobody wrote after it goes along, as `intake.stop` does for the settled ones.
  const all = [...moved];
  const untouched = await untouchedSince(
    tx,
    all.map((l) => ({ typeId: l.type_id, recordId: l.record_id, version: l.record_version })),
  );
  for (const [i, link] of all.entries()) link.record_version = untouched[i] ?? link.record_version;
  await tx.query(
    `insert into tenant.intake_links
       (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version,
        content_hash, source_owner, source_changed_at, run_id)
     select $1::uuid, $2::uuid, source_object, source_key, type_id, record_id, record_version,
            content_hash, source_owner, source_changed_at, run_id
       from jsonb_populate_recordset(null::tenant.intake_links, $3::jsonb)
     on conflict (tenant_id, project_id, source_object, source_key) do update
        set record_version = excluded.record_version, content_hash = excluded.content_hash,
            source_owner = excluded.source_owner, source_changed_at = excluded.source_changed_at,
            run_id = excluded.run_id`,
    [tx.tenantId, run.projectId, JSON.stringify(all)],
  );
  return changedDuring;
}

// ---------- the end of a row ----------

/**
 * The one place where rows of the ledger become `written`: the ledger, the result of the staged
 * rows and the links, in the caller's transaction, which holds the project's lock and that of the
 * rows. `rows` come in the order they were handed over. What else has to follow a written row in
 * the same commit is called from here.
 */
export async function afterWritten(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
  rows: readonly WrittenRow[],
  knownOf?: KnownOf,
): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(
    `update tenant.intake_writes w
        set state = 'written', action = g.action, written_version = g.version
       from unnest($2::uuid[], $3::text[], $4::int[]) as g(command_id, action, version)
      where w.tenant_id = $1::uuid and w.command_id = g.command_id`,
    [
      tx.tenantId,
      rows.map((row) => row.commandId),
      rows.map((row) => row.action),
      rows.map((row) => row.version),
    ],
  );
  const staged = await setResults(tx, run.projectId, rows, (row) => ({
    result: row.action === 'create' ? 'created' : 'updated',
  }));
  // Read only for what the caller works out of it.
  const later = knownOf ? await stagedLater(tx, run.projectId, rows) : [];
  const changedDuring = await setLinks(tx, run, rows, knownOf, [...staged, ...later]);
  const issues = [{ field: '', code: 'changed_during' }];
  await addIssues(
    tx,
    run.projectId,
    changedDuring.map((row) => ({ row, issues })),
  );
}

/** A row no write was made for, and why. */
export interface Refused {
  row: RowPlace;
  reason: string;
  issues: RowIssue[];
}

/**
 * Rows no write was made for: `refused`, no link, and their staged rows skipped with the reason and
 * its issues. In pass 2 the record is there: its row keeps its result and gets the issues only. A row
 * that was never handed over comes with a command id of its own, which no row of the ledger has.
 */
export async function setRefused(
  tx: TenantWriteTx,
  projectId: string,
  refused: readonly Refused[],
): Promise<void> {
  if (refused.length === 0) return;
  await tx.query(
    `update tenant.intake_writes set state = 'refused'
      where tenant_id = $1::uuid and command_id = any($2::uuid[])`,
    [tx.tenantId, refused.map(({ row }) => row.commandId)],
  );
  const reasons = new Map(refused.map(({ row, reason }) => [row.commandId, reason]));
  const skipped = await setResults(
    tx,
    projectId,
    refused.map(({ row }) => row),
    (row) => ({ result: 'skipped', reason: reasons.get(row.commandId) ?? 'not_reached' }),
  );
  const told = new Set(skipped.map(({ commandId }) => commandId));
  await addIssues(
    tx,
    projectId,
    refused.flatMap(({ row, reason, issues }) => {
      if (row.pass === 1) return told.has(row.commandId) ? [{ row, issues }] : [];
      return [{ row, issues: issues.length > 0 ? issues : [{ field: '', code: reason }] }];
    }),
  );
}

/**
 * Locks the project, which every writer of the intake does first, and answers its owner. Settling is
 * no use of the project: `touched_at`, from which the days of its raw data count, stays.
 */
async function lockProject(tx: TenantWriteTx, projectId: string): Promise<string | null> {
  const [project] = await tx.query<{ owner: string }>(
    `select owner_user_id::text as owner from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, projectId],
  );
  return project?.owner ?? null;
}

/** Locks `rows`; those still in one of `states`, which nobody handed over again since they were read. */
async function lockRows(
  tx: TenantWriteTx,
  rows: readonly LedgerRow[],
  states: readonly LedgerRow['state'][],
): Promise<LedgerRow[]> {
  const locked = await tx.query<{ id: string; import_id: string | null }>(
    `select command_id::text as id, import_id::text as import_id from tenant.intake_writes
      where tenant_id = $1::uuid and command_id = any($2::uuid[]) and state = any($3::text[])
      for update`,
    [tx.tenantId, rows.map((row) => row.commandId), states],
  );
  const importOf = new Map(locked.map((row) => [row.id, row.import_id]));
  return rows.filter((row) => importOf.get(row.commandId) === row.importId);
}

/**
 * What became of locked rows: the history first, then the errors of their imports; `rest` is what
 * neither knows. A row named `id_taken` that the history knows was written: the command log had
 * forgotten it. Their writes were over when the rows were read, so what the history lacks now it will
 * never have. Asked in the transaction, where no restore can come between: one takes writes back.
 */
async function endsOf(
  tx: TenantWriteTx,
  owner: string | null,
  rows: readonly LedgerRow[],
  imports: ReadonlyMap<string, ImportOf>,
): Promise<{ written: WrittenRow[]; refused: Refused[]; rest: LedgerRow[] }> {
  const written = await ownWrites(tx, owner, rows, imports);
  const known = new Set(written.map((row) => row.commandId));
  const refused: Refused[] = [];
  const rest: LedgerRow[] = [];
  for (const row of rows) {
    if (known.has(row.commandId)) continue;
    const of = row.importId === null ? undefined : imports.get(row.importId);
    const issues = row.line === null ? undefined : of?.rows.get(row.line);
    if (issues?.[0]) refused.push({ row, reason: issues[0].code, issues });
    else rest.push(row);
  }
  return { written, refused, rest };
}
const refusedAs = (reason: string, rows: readonly LedgerRow[]): Refused[] =>
  rows.map((row) => ({ row, reason, issues: [] }));

// ---------- a run that is over ----------

/** Settles one page of rows in one commit; a row somebody else settled or handed over again is left. */
async function settleBatch(
  db: TenantDb,
  actor: Actor,
  run: { projectId: string; runId: string },
  rows: readonly LedgerRow[],
  imports: ReadonlyMap<string, ImportOf>,
  knownOf: KnownOf | undefined,
): Promise<{ written: number; refused: number }> {
  const { counts } = await commitChange(db, {
    ...change(actor, 'run.settle', 'run', run.runId),
    authorize: async () => {},
    apply: async (tx) => {
      const owner = await lockProject(tx, run.projectId);
      const [now] = await tx.query<{ state: RunState }>(
        'select state from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, run.runId],
      );
      const ends = await endsOf(tx, owner, await lockRows(tx, rows, ['open', 'handed']), imports);
      const refused = [...ends.refused, ...refusedAs('not_reached', ends.rest)];
      await afterWritten(tx, run, ends.written, knownOf);
      await setRefused(tx, run.projectId, refused);
      return {
        state: now?.state ?? 'failed',
        counts: { written: ends.written.length, refused: refused.length },
      };
    },
    audit: (settled) => ({ ...run, ...settled.counts }),
    events: ({ state }) => [runChanged(run.projectId, run.runId, state)],
  });
  return counts;
}

/**
 * Gives every row of a run's ledger that is `open` or `handed` its end, `written` or `refused`, once
 * its write is over (`unsettledOf`), 1,000 rows a commit, for as long as a slice lasts. A refused row
 * has the reason its import names, else `not_reached`. Rows of an import still at work are left as
 * they are. A second call, or two at once, change nothing twice. For a run that ends or has ended:
 * one that goes on hands its `open` rows over again (`settleImport`).
 *
 * `done: false` means: call again. When it comes with nothing written and nothing refused, the rows
 * left are those of an import that a cancel, its sweep or a restore ended less than
 * `CANCELLED_WRITES_MS` ago: call again in some seconds, and take nothing for not written until then.
 * One that failed by itself is not waited for.
 */
export async function settleRun(
  db: TenantDb,
  actor: Actor,
  runId: string,
  options: SettleOptions = {},
): Promise<{ done: boolean; written: number; refused: number }> {
  const { clock = Date.now, sliceMs = SLICE_MS, knownOf } = options;
  const total = { written: 0, refused: 0 };
  if (!UUID.test(runId)) return { done: true, ...total };
  const started = clock();
  let waiting = false;
  let after: After;
  for (;;) {
    const { page, imports } = await unsettledOf(db, runId, after);
    const over = page.filter(
      ({ importId }) => importId === null || imports.get(importId)?.waits !== true,
    );
    if (over.length < page.length) waiting = true;
    const [first] = over;
    if (first) {
      const run = { projectId: first.projectId, runId };
      const settled = await settleBatch(db, actor, run, over, imports, knownOf);
      total.written += settled.written;
      total.refused += settled.refused;
    }
    if (page.length < WRITTEN_BY_MAX) return { done: !waiting, ...total };
    if (clock() - started >= sliceMs) return { done: false, ...total };
    after = page.at(-1);
  }
}

// ---------- the batch of a load at work ----------

export interface ImportSettled {
  /** False: the import is at work, or may still write. Nothing was settled: call again in some seconds. */
  done: boolean;
  /** The status of the import's row; null when it is gone. */
  status: ImportStatus | null;
  /** Why it failed (`errorsOfImport`). */
  code: string | null;
  written: number;
  refused: number;
  /** The rows that go into the next batch, with the command id they have. */
  open: number;
}

/**
 * Settles the batch of a load that goes on, in one commit, and leaves the run's `batch_import_id`.
 * A row the history knows is `written`; one the import names is `refused` with its first code, also as
 * `id_taken`, and never handed over again; any other goes back to `open` with its two ids, because the
 * import keeps 100 errors only (C9). A batch that ended `done` and settled nothing would come back for
 * ever: its open rows are closed in the same commit, as `not_written`.
 *
 * Called again it settles nothing twice and answers the same end of the import: the rows it left
 * `open` are not of the batch any more. Throws `run_ended` when the run is over or has another batch.
 */
export async function settleImport(
  db: TenantDb,
  actor: Actor,
  runId: string,
  importId: string,
  options: Pick<SettleOptions, 'knownOf'> = {},
): Promise<ImportSettled> {
  const none = { written: 0, refused: 0, open: 0 };
  if (!UUID.test(runId) || !UUID.test(importId)) throw new IntakeConflictError('run_ended');
  const { rows, imports } = await db.read(async (tx) => {
    // The import first: rows read after its end are all there is to settle.
    const imports = await importsOf(tx, [importId]);
    const rows = await tx.query<LedgerRow & Record<string, unknown>>(
      `select ${COLUMNS} from tenant.intake_writes w
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and w.import_id = $3::uuid
          and w.state = 'handed'
        order by w.seq, w.command_id limit $4::int`,
      [tx.tenantId, runId, importId, WRITTEN_BY_MAX],
    );
    return { rows, imports };
  });
  const of = imports.get(importId);
  const end = { status: of?.status ?? null, code: of?.code ?? null };
  if (of && (of.waits || of.status === 'queued' || of.status === 'running')) {
    return { done: false, ...end, ...none };
  }
  if (rows.length === 0) return { done: true, ...end, ...none };

  const { counts } = await commitChange(db, {
    ...change(actor, 'run.settle', 'run', runId),
    authorize: async () => {},
    apply: async (tx) => {
      const [at] = await tx.query<{ projectId: string }>(
        `select project_id::text as "projectId" from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, runId],
      );
      if (!at) throw new IntakeConflictError('run_ended');
      const run = { projectId: at.projectId, runId };
      const owner = await lockProject(tx, run.projectId);
      const [now] = await tx.query<{ state: RunState }>(
        `select state from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid and batch_import_id = $3::uuid
            and state in ('queued', 'running') for update`,
        [tx.tenantId, runId, importId],
      );
      if (!now) throw new IntakeConflictError('run_ended');
      const { written, refused, rest } = await endsOf(
        tx,
        owner,
        await lockRows(tx, rows, ['handed']),
        imports,
      );
      const isStuck = of?.status === 'done' && written.length + refused.length === 0;
      if (isStuck) refused.push(...refusedAs('not_written', rest));
      const open = isStuck ? [] : rest;
      await afterWritten(tx, run, written, options.knownOf);
      await setRefused(tx, run.projectId, refused);
      if (open.length > 0) {
        await tx.query(
          `update tenant.intake_writes set state = 'open'
            where tenant_id = $1::uuid and command_id = any($2::uuid[])`,
          [tx.tenantId, open.map((row) => row.commandId)],
        );
      }
      return {
        run,
        state: now.state,
        counts: { written: written.length, refused: refused.length, open: open.length },
      };
    },
    audit: ({ run, counts }) => ({ ...run, importId, ...counts }),
    events: ({ run, state }) => [runChanged(run.projectId, runId, state)],
  });
  return { done: true, ...end, ...counts };
}

// ---------- the runs before ----------

/** The ended runs of a project that have rows without an end, oldest first. */
const endedUnsettled = (db: TenantDb, projectId: string): Promise<{ id: string }[]> =>
  db.read((tx) =>
    tx.query<{ id: string }>(
      `select r.id::text as id from tenant.intake_runs r
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid
          and r.state not in ('queued', 'running', 'paused')
          and exists (select 1 from tenant.intake_writes w
                       where w.tenant_id = r.tenant_id and w.run_id = r.id
                         and w.state in ('open', 'handed'))
        order by r.created_at, r.id`,
      [tx.tenantId, projectId],
    ),
  );

/** Closes the loads of a project that ended and are settled by now (`closeLoad`), in a commit each. */
async function closeEarlier(db: TenantDb, actor: Actor, projectId: string): Promise<void> {
  const runs = await db.read((tx) => unclosedLoads(tx, { projectId, limit: CLOSED_AT_ONCE }));
  for (const { id: runId, state } of runs) {
    await commitChange(db, {
      ...change(actor, 'run.close', 'run', runId),
      authorize: async () => {},
      apply: async (tx) => {
        await lockProject(tx, projectId);
        return closeLoad(tx, { projectId, runId });
      },
      audit: (closed) => ({ projectId, runId, closed }),
      events: (closed) => (closed ? [runChanged(projectId, runId, state)] : []),
    });
  }
}
/** The most loads closed on the way to a preview or a load; the sweep closes the others. */
const CLOSED_AT_ONCE = 100;

/** Whether `settleEarlier` has something to do, now or later. */
export const hasEarlier = async (db: TenantDb, projectId: string): Promise<boolean> =>
  UUID.test(projectId) && (await endedUnsettled(db, projectId)).length > 0;

/**
 * Settles the runs of the project that ended before, for a preview or a load that begins: what they
 * wrote must have its link, or it would be created a second time. `wait`: some rows cannot be settled
 * yet, because their import is at work or may still write, or the slice is over; call again in some
 * seconds. `settled`: rows got their end in this call. `none`: there was nothing to settle. A load whose
 * last row has its end is closed too (`closeLoad`), which is nothing a caller has to know.
 *
 * A caller that decided on something before it (a load, by its preview) takes whatever follows a
 * `wait` for `settled`: that call, or the sweep, may have settled the rows meanwhile. So may a call
 * that was cut off: such a caller asks `hasEarlier` first and keeps the answer.
 *
 * The links get no hash and no owner, so the next import writes these records once more. A run may
 * have ended days ago: what a hash would be made of today (rights, members, options of a field) need
 * not be what was written then, and a hash that says more than the record holds hides it for good.
 */
export async function settleEarlier(
  db: TenantDb,
  actor: Actor,
  projectId: string,
  { clock = Date.now, sliceMs = SLICE_MS }: Pick<SettleOptions, 'clock' | 'sliceMs'> = {},
): Promise<'none' | 'settled' | 'wait'> {
  if (!UUID.test(projectId)) return 'none';
  const started = clock();
  const runs = await endedUnsettled(db, projectId);
  let some = false;
  for (const [i, { id }] of runs.entries()) {
    const left = sliceMs - (clock() - started);
    if (i > 0 && left <= 0) return 'wait';
    const settled = await settleRun(db, actor, id, { clock, sliceMs: Math.max(0, left) });
    some ||= settled.written + settled.refused > 0;
  }
  await closeEarlier(db, actor, projectId);
  // What is left waits for its import, whatever `settleRun` said of it.
  if (runs.length > 0 && (await endedUnsettled(db, projectId)).length > 0) return 'wait';
  return some ? 'settled' : 'none';
}

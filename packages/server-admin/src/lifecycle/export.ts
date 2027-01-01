// The export of one tenant (track T11F, docs/design/part-11.md 2.13 to 2.15 and 4.6): the runner
// of kind `export` of the lifecycle tick. It writes everything the tenant has as one `.tar.gz` of
// the ops store, `exports/<tenant>/<operation>.r<rule>.tar.gz` (`exportKeyOf`), across as many
// slices as it takes, with the resumable writer of `writer.ts` (each checkpoint closes a gzip
// member), and never holds one long read transaction: T02A's limits would end it on a large tenant.
//
// Phases, kept in `cursor.phase`, each resumable from its cursor after any stop:
//   source    where the tenant rows are read (`exportSource` of `branch.ts`, T11FS08): a Neon
//             branch made for the export when `exportSourceFor` of the tenant's database says
//             `branch` (the phase answers `more` while the branch is not ready), else the live
//             tenant database in pages (`liveSource`). It fixes the export's time, its key and
//             the list of tables; the manifest's `snapshot` says which source it was.
//   tables    the tables of schema `tenant` from the catalog in name order, leaving out what is
//             no tenant content (`DERIVED_TABLES`), the `TRANSIENT_TABLES` of `@erp/db` (the working
//             rows of a restore run, which the admin role may not read, and the stored totals,
//             which are derived from the records), `UNEXPORTED_PERSONAL_TABLES` (who has a
//             personal layer), the record table the tenant's layout does not use and every
//             table and column nobody named (`export-columns.ts`: secrets and the hashes of
//             tokens are out, the ids of staff are the word `staff`); keyset pages
//             of EXPORT_PAGE_ROWS rows on the primary key, each page its own read transaction,
//             into entries `tenant/<table>/<00001>.jsonl` of at most
//             EXPORT_ENTRY_ROWS rows. An entry is appended and checkpointed as one unit, so it is
//             complete inside one slice; an empty table has no entry (its count is 0). Each
//             page becomes bytes as it is read and its rows are let go (`LineBuffer`), and the
//             entry goes to the writer in pieces, so a slice holds the rows of one page and the
//             bytes of one entry (T11FS15ab).
//             Of the tables of single record types (`rt_m_...`, track TS10B) only those of this
//             tenant's types that moved to one are in, and the rows such a type left behind in the
//             shared table are out. The cursor keeps which types those were when the list of tables
//             was made, so a type that moves or moves back meanwhile is in the archive once. A
//             page read while rows of it were deleted starts the export over (`movedAway`).
//   files     the bytes of `tenant.files` as `files/<id>`, then those of the object store (T03)
//             of every `tenant.file_objects` row not deleted as `file_objects/<id>` (read after
//             the read transaction of their ids, under this tenant's prefix only; a missing object
//             has no entry; without an object store the rows are in and the bytes are not). Whatever
//             the scanner said of a file: the bytes are the tenant's own, so files being scanned and
//             files nobody can check are in too, though the platform never serves them. The manifest
//             counts them.
//   platform  the tenant's platform rows (`PLATFORM_TABLES`) and sign-in rows (`exportAuthRows`),
//             one entry per table, read live (small).
//   manifest  `manifest.json`: `{ format: 2, tenantId, exportedAt, snapshot, counts, entries,
//             notClean, movedTypes?, leftOut, replaced }`
//             (`counts`: rows per table; `entries`: tar entries per table and of each file kind;
//             `notClean`: the `file_objects` entries the scanner has not found clean, by status;
//             `movedTypes`: table and type id of each record type with a table of its own, absent
//             when there is none;
//             `leftOut`: the columns the database has and the archive has not, `column` null for a
//             whole table; `replaced`: the columns whose values are not all as stored).
//   finish    `writer.finish`; the result `{ key, bytes, sha256, fileName, rule }`. Then every other file
//             of the operation goes, such as one a release with another rule left.
// The archive is not complete in one point, on purpose (TAS3S05): kept voice recordings are for the
// person who spoke alone, so neither staff nor whoever gets the archive hears or reads of them. Left
// out are the table `voice_recordings`, the sound of every file of kind `voice_recording` and the
// rows about one: its `file_objects` row, its audit rows and its events (`ROWS_KEPT_OUT`).
// Nor does it tell what a member changed of the app for themselves (part 47, TUP5S09): the file goes
// to the customer, whose admin does not get these rows in the log either. Left out are the audit
// rows of `hiddenFromTenant`, the events `personal.*` and the rows `personal` of the change feed that
// name a member; the tables that say who has such a layer and hold the pages people made are out
// whole (`UNEXPORTED_PERSONAL_TABLES`).
//
// A deleted or unknown tenant fails `tenant_gone`; one that another region than the control plane's
// serves fails `other_region` (its files are not in this object store); no ops store fails `no_store`; a deletion of the
// tenant that is running (checked at every slice) fails it `deletion_running`. Its `cleanup`
// (an export that failed or was cancelled) aborts the writer's upload and removes the partial file.
//
// A worker that stood still while another one took the operation over touches no file (TS10BS28d): every
// write, cut and removal of the runner goes through `holding`, which first renews the lease, and so
// proves it, once half of it or more is over. That checkpoint keeps the position of the last whole unit.
//
// Whether a unit is written is decided by the data only, never by the time left (that is only
// looked at between units), so an export cut off and resumed writes the same bytes as one that
// ran through. The hourly part `exportExpiry` removes export files 7 days after they finished.
import {
  authDb,
  GENERATED_TABLE_PATTERN,
  getTenantDb,
  hiddenFromTenant,
  type TenantDb,
  type TenantReadTx,
  TRANSIENT_TABLES,
  UNEXPORTED_PERSONAL_TABLES,
} from '@erp/db';
import { VOICE_RECORDING_KIND } from '@erp/server';
import { type ObjectStore, objectStore } from '@erp/server/adapters';
import { exportAuthRows } from '../auth/tenant-data.ts';
import { exportSource } from './branch.ts';
import { withoutRestoreRun } from './delete.ts';
import { columnSql, EXPORT_RULE, isNamedColumn, isNamedTable } from './export-columns.ts';
import { jsonLines, LineBuffer } from './jsonl.ts';
import {
  type ClaimedOperation,
  deletionRunning,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecycleRunner,
  type Operation,
  OTHER_REGION,
  readOperationRow,
  type SliceAnswer,
  type SliceContext,
  servedElsewhere,
} from './operations.ts';
import { exportKey, type OpsStore, opsStore } from './ops-store.ts';
import { tarEnd, tarEntry, tarEntryPieces } from './tar.ts';
import { hashBack, type OpsWriter, openWriter, type WriterCursor } from './writer.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows of one read transaction of the tables phase. */
export const EXPORT_PAGE_ROWS = 1_000;
/** Rows of one tar entry of a table. */
export const EXPORT_ENTRY_ROWS = 10_000;
/** Ids of files read per unit of the files phase. */
export const EXPORT_FILES_PER_UNIT = 100;
/** A unit of the files phase ends once it appended this many bytes (or its ids ran out). */
export const EXPORT_UNIT_BYTES = 16 * 1024 * 1024;
/** No unit of the runner starts with less of the slice left. */
export const EXPORT_SLICE_RESERVE_MS = 2_500;
/** How long an export waits before it looks again whether the tenant's restore has ended. */
export const EXPORT_RESTORE_WAIT_MS = 60_000;
/** The lease of the tick (`LIFECYCLE_LEASE_MS` of `tick.ts`, which imports this file). */
export const EXPORT_LEASE_MS = 60_000;
/** Days an export's file is kept after it finished (design 2.15). */
export const EXPORT_KEEP_DAYS = 7;
export const EXPORT_KEEP_MS = EXPORT_KEEP_DAYS * 86_400_000;
/** The format of the archive this runner writes (format 1 was the stream of before T11FS07). */
export const EXPORT_FORMAT = 2;

/** The name a downloaded export is saved under. */
export const archiveName = (subdomain: string): string => `tenant-${subdomain}.tar.gz`;

/**
 * The platform tables of a tenant that the archive holds, with the column that names the tenant and
 * every column it holds: the archive goes to the customer, so a new column is left out until it is
 * named here. One that must stay out is named in `PLATFORM_COLUMNS_LEFT_OUT` with its reason.
 */
export const PLATFORM_TABLES = [
  {
    table: 'tenants',
    column: 'id',
    order: 'id',
    columns: [
      'id',
      'name',
      'subdomain',
      'status',
      'region',
      'database_id',
      'plan_key',
      'branding',
      'created_at',
      'closed_at',
    ],
  },
  {
    table: 'tenant_domains',
    column: 'tenant_id',
    order: 'hostname',
    columns: [
      'hostname',
      'tenant_id',
      'kind',
      'status',
      'verified_at',
      'requested_at',
      'checked_at',
      'failing_since',
    ],
  },
  {
    table: 'portal_domains',
    column: 'tenant_id',
    order: 'hostname',
    columns: [
      'hostname',
      'tenant_id',
      'status',
      'requested_at',
      'verified_at',
      'checked_at',
      'failing_since',
    ],
  },
  {
    table: 'tenant_overrides',
    column: 'tenant_id',
    order: 'tenant_id',
    columns: [
      'tenant_id',
      'features',
      'limits',
      'grace_days',
      'grace_until',
      'shut_days',
      'shut_until',
      'billing_policy',
      'override_at',
      'setting_preset',
    ],
  },
  {
    table: 'tenant_billing',
    column: 'tenant_id',
    order: 'tenant_id',
    columns: [
      'tenant_id',
      'billing_user_id',
      'past_due_since',
      'updated_at',
      'trial_ends_at',
      'trial_offer_id',
      'state',
      'state_since',
    ],
  },
  {
    table: 'usage_daily',
    column: 'tenant_id',
    order: 'day, metric',
    columns: ['tenant_id', 'day', 'metric', 'value'],
  },
] as const;

/** The columns of `PLATFORM_TABLES` that no archive holds: they are staff's, not the customer's. */
export const PLATFORM_COLUMNS_LEFT_OUT = [
  { table: 'tenant_overrides', column: 'override_reason', reason: 'a note staff wrote for staff' },
  { table: 'tenant_overrides', column: 'override_by', reason: 'the id of a staff member' },
  {
    table: 'tenant_billing',
    column: 'checkout_session_id',
    reason: 'the payment page that is open now, which whoever holds the id can ask Stripe about',
  },
  {
    table: 'tenant_billing',
    column: 'checkout_terms',
    reason: 'a hash of what that payment page sells',
  },
  {
    table: 'tenant_billing',
    column: 'checkout_version',
    reason: 'counts the changes of that payment page',
  },
  {
    table: 'tenant_billing',
    column: 'clock_event_at',
    reason: 'when the clock of non-payment was last written, to order the writes',
  },
] as const;

/** Tables derived from the records and rebuilt by the fill; the archive leaves both out together. */
export const DERIVED_TABLES: readonly string[] = [
  'record_index',
  'record_index_v2',
  'record_index_fields',
  // Bookkeeping of the move to the split table (design part-02 2.15), not tenant content; the
  // admin role may not read it.
  'records_copy_dirty',
];

/**
 * The record table the tenant's layout does not use (design part-02 2.15): `records` once its
 * records are `split`, `records_v2` while they are `legacy` or `copying`. Its rows of the tenant,
 * if any, are left over or not yet live, so the archive leaves the table out.
 */
function unusedRecordTable(storage: TenantReadTx['storage']): string {
  return storage.records === 'split' ? 'records' : 'records_v2';
}

/** The table of the kept voice recordings: only the person who spoke knows of one. */
export const RECORDINGS_TABLE = 'voice_recordings';

/** The rows about a kept voice recording in the tables that hold other rows too. */
const ABOUT_RECORDING = {
  file: `kind = '${VOICE_RECORDING_KIND}'`,
  audit: `object_kind = '${VOICE_RECORDING_KIND}'`,
  event: `topic like 'voice.recording%'`,
};
/**
 * The rows about what a member made of the app for themselves, in the tables that hold other rows
 * too, on the row `t` of a page: the audit rows a tenant's own readers do not get
 * (`hiddenFromTenant`, the one predicate of the log), the events of the personal layer, and the rows
 * of the change feed that tell one member of their own change. A row without a user is about the
 * workspace's setting and stays; the `coalesce` keeps the rows of records, which have no subject.
 */
const ABOUT_PERSONAL = {
  audit: hiddenFromTenant('t'),
  event: `t.topic like 'personal.%'`,
  feed: `t.user_id is not null and coalesce(t.subject, '') = 'personal'`,
};
const ROWS_KEPT_OUT: ReadonlyMap<string, string> = new Map([
  ['file_objects', ABOUT_RECORDING.file],
  ['audit_log', `${ABOUT_RECORDING.audit} or ${ABOUT_PERSONAL.audit}`],
  ['audit_log_v2', `${ABOUT_RECORDING.audit} or ${ABOUT_PERSONAL.audit}`],
  ['change_log', ABOUT_PERSONAL.feed],
  ['outbox', `${ABOUT_RECORDING.event} or ${ABOUT_PERSONAL.event}`],
  ['outbox_v2', `${ABOUT_RECORDING.event} or ${ABOUT_PERSONAL.event}`],
]);
/** The shared record table; the rows of the types an export reads from their own table are kept out. */
const SHARED_RECORDS = 'records_v2';
/** The condition of these rows on the row `t` of a page; `ids` is the parameter with the types. */
const ofMovedType = (ids: string): string => `t.type_id = any (${ids}::uuid[])`;

/** A record type whose records are in a table of its own. */
export interface MovedType {
  /** `rt_m_<40 hex>`, without the schema. */
  table: string;
  typeId: string;
  /** When it moved (seconds, as text): a type that moved back and moves again has another time. */
  movedAt: string | null;
}

/** Whether a type of the tenant has its records in a table of its own, as every transaction knows it. */
const anyMoved = ({ storage }: TenantReadTx): boolean =>
  Object.values(storage.types).some(({ state }) => state === 'moved' || state === 'reverting');

/**
 * The tenant's record types whose records are read from a table of their own: `moved` and `reverting`,
 * by the name of the table. In every other state all records are in the shared table, and the type's own
 * one is empty, only being filled, or left over.
 */
export async function exportMovedTypes(tx: TenantReadTx): Promise<MovedType[]> {
  if (!anyMoved(tx)) return [];
  const rows = await tx.query<{ table: string; typeId: string; movedAt: string | null }>(
    `select table_name as "table", type_id::text as "typeId",
            extract(epoch from moved_at)::text as "movedAt"
       from tenant.record_type_placements
      where tenant_id = $1::uuid and state in ('moved', 'reverting')
      order by table_name`,
    [tx.tenantId],
  );
  return rows.map(({ table, typeId, movedAt }) => ({ table, typeId, movedAt }));
}

/**
 * Whether the record tables an export with the types `moved` reads may lack rows, asked in the
 * transaction of each page of them: a type that moved since is being cleaned out of the shared table, or
 * moves back into it; or a type of `moved` went back, and its own table is emptied by a cancel or by its
 * next move.
 *
 * The export then starts over with the types as they are, for which this answers no. So it starts over at
 * most once for each time a type moved, or moved back, since it last began, never for a state that stays.
 */
async function movedAway(tx: TenantReadTx, moved: readonly MovedType[]): Promise<boolean> {
  if (moved.length === 0 && !anyMoved(tx)) return false;
  const rows = await tx.query(
    `select 1 as one
       from tenant.record_type_placements p
       left join unnest($2::uuid[], $3::text[]) m(type_id, moved_at) on m.type_id = p.type_id
      where p.tenant_id = $1::uuid
        and case when m.type_id is null
              then p.state = 'reverting'
                   or (p.state = 'moved'
                       and (p.cleaned_at is not null or p.progress ->> 'stage' = 'cleaning'))
              else p.state not in ('moved', 'reverting', 'reverted')
                   or extract(epoch from p.moved_at)::text is distinct from m.moved_at end
      limit 1`,
    [tx.tenantId, moved.map((m) => m.typeId), moved.map((m) => m.movedAt)],
  );
  return rows.length > 0;
}

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** The tables no archive of the tenant holds, whatever `export-columns.ts` names. */
const tablesLeftOut = (tx: TenantReadTx): string[] => [
  ...DERIVED_TABLES,
  ...TRANSIENT_TABLES,
  RECORDINGS_TABLE,
  ...UNEXPORTED_PERSONAL_TABLES,
  unusedRecordTable(tx.storage),
];

/** A table of a single record type that is none of `moved`: another tenant's, or not in use. */
const isForeign = (table: string, moved: readonly MovedType[]): boolean =>
  GENERATED_TABLE_PATTERN.test(table) && !moved.some((m) => m.table === table);

/** The tenant's own tables the archive holds, from the catalog, in name order. */
export async function exportTableNames(
  tx: TenantReadTx,
  types?: readonly MovedType[],
): Promise<string[]> {
  const moved = types ?? (await exportMovedTypes(tx));
  const tables = await tx.query<{ name: string }>(
    `select c.relname::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname <> all ($1::text[])
      order by c.relname`,
    [tablesLeftOut(tx)],
  );
  const names = tables.map((t) => t.name).filter((n) => isNamedTable(n) && !isForeign(n, moved));
  // Never an archive that lacks the records of a type and does not say so.
  const missing = moved.find((m) => !names.includes(m.table));
  if (missing) throw new Error(`export: the table of the moved type ${missing.typeId} is missing`);
  return names;
}

/** A column named by the manifest, or a whole table (`column` null). */
export interface ManifestColumn {
  table: string;
  column: string | null;
}

/**
 * What the archive does not hold as the database does, for the manifest: every table and column of
 * the catalog that was left out, decided or not, and every column whose values are replaced. The table
 * of a single record type that is none of `types` is not named: it can be another tenant's.
 */
export async function exportOmissions(
  tx: TenantReadTx,
  types?: readonly MovedType[],
): Promise<{ leftOut: ManifestColumn[]; replaced: ManifestColumn[] }> {
  const rows = await tx.query<{ name: string; columns: string[] }>(
    `select c.relname::text as name, array_agg(a.attname::text order by a.attnum) as columns
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname = 'tenant' and c.relkind in ('r', 'p')
      group by c.relname order by c.relname`,
  );
  const moved = types ?? (await exportMovedTypes(tx));
  const without = new Set(tablesLeftOut(tx));
  const leftOut: ManifestColumn[] = [];
  const replaced: ManifestColumn[] = [];
  for (const { name, columns } of rows) {
    const table = `tenant.${name}`;
    // Nobody but the speaker hears of kept recordings, so the manifest does not name the table.
    if (name === RECORDINGS_TABLE || isForeign(name, moved)) continue;
    if (without.has(name) || !isNamedTable(name)) {
      leftOut.push({ table, column: null });
      continue;
    }
    for (const column of columns) {
      if (!isNamedColumn(name, column)) leftOut.push({ table, column });
      else if (columnSql(name, column) !== `t.${quote(column)}`) replaced.push({ table, column });
    }
  }
  for (const { table, column } of PLATFORM_COLUMNS_LEFT_OUT) {
    leftOut.push({ table: `platform.${table}`, column });
  }
  return { leftOut, replaced };
}

/** A table's primary key columns (in key order) and the columns of its lines. */
export interface TableShape {
  key: string[];
  columns: string[];
}

/** The shape of table `tenant.<name>`: of its columns those that `export-columns.ts` names. */
export async function tableShape(tx: TenantReadTx, name: string): Promise<TableShape> {
  const key = await tx.query<{ column: string }>(
    `select a.attname::text as "column"
       from pg_index i
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indrelid = (quote_ident('tenant') || '.' || quote_ident($1))::regclass
        and i.indisprimary
      order by array_position(i.indkey::int2[], a.attnum)`,
    [name],
  );
  const columns = await tx.query<{ column: string }>(
    `select a.attname::text as "column"
       from pg_attribute a
      where a.attrelid = (quote_ident('tenant') || '.' || quote_ident($1))::regclass
        and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [name],
  );
  return {
    key: key.map((k) => k.column),
    columns: columns.map((c) => c.column).filter((column) => isNamedColumn(name, column)),
  };
}

// ---------- the source (the branch: `branch.ts`, T11FS08) ----------

/** What the manifest says the tenant rows were read from. */
export type ExportSnapshot = 'live' | 'branch';

/** Where the tenant rows of an export are read. */
export interface ExportSource {
  readonly snapshot: ExportSnapshot;
  /**
   * Makes the source ready, from the state it kept (`{}` at first): `ready` with the state the
   * other calls get (and the manifest's `snapshot` when the source chose it per operation, else
   * `snapshot` of the source), or `more` with the state to keep when it is not ready yet (the
   * tick asks again at its next slice).
   */
  open(
    operation: ClaimedOperation,
    ctx: SliceContext,
    state: Record<string, unknown>,
  ): Promise<
    | { ready: Record<string, unknown>; snapshot?: ExportSnapshot }
    | { more: Record<string, unknown> }
  >;
  /** The tenant database the rows are read from (read only). */
  tenantDb(tenantId: string, state: Record<string, unknown>): Pick<TenantDb, 'read'>;
  /**
   * Removes what `open` made; idempotent, also for a state of a source never opened.
   * `operationId` lets a source find what an `open` made whose state was never kept (a cancel
   * that came before the checkpoint).
   */
  close(tenantId: string, state: Record<string, unknown>, operationId: string): Promise<void>;
}

/** The live tenant database: pages of the tables phase, each its own read transaction. */
export const liveSource: ExportSource = {
  snapshot: 'live',
  async open() {
    return { ready: {} };
  },
  tenantDb: (tenantId) => getTenantDb(tenantId, 'admin'),
  async close() {},
};

// ---------- the cursor ----------

export type ExportPhase = 'source' | 'tables' | 'files' | 'platform' | 'manifest' | 'finish';
const PHASES: readonly ExportPhase[] = [
  'source',
  'tables',
  'files',
  'platform',
  'manifest',
  'finish',
];

/** The export's cursor (`platform.tenant_operations.cursor`). */
interface ExportCursor {
  phase: ExportPhase;
  /**
   * Set by the source phase: the rule (`EXPORT_RULE`) that what is written so far follows.
   * An export of another rule, or of a release without one, starts over.
   */
  rule: number | null;
  /** The ops store key of the file; set by the source phase. */
  key: string | null;
  subdomain: string | null;
  /** The export's time (ISO UTC), fixed by the source phase: the manifest's and every entry's. */
  exportedAt: string | null;
  snapshot: ExportSnapshot;
  /** The source's own state. */
  source: Record<string, unknown>;
  /** The writer's cursor at the last checkpoint; null before the first entry. */
  writer: WriterCursor | null;
  /** The tables of the tables phase, fixed when it began. */
  tables: string[];
  /**
   * The types read from a table of their own, fixed in the same read as `tables`: every page of the
   * shared record table leaves their rows out, whatever their state is by then.
   */
  moved: MovedType[];
  /** The index of the table being written. */
  table: number;
  /** The primary key (as text) of the last row written of that table; null before its first. */
  after: string[] | null;
  /** The number of that table's next entry, from 1. */
  entry: number;
  /** The files phase: `tenant.files` first, then the object store's files. */
  files: { part: 'files' | 'objects'; after: string | null };
  /** Rows per table: `tenant.<t>`, `platform.<t>`, `auth.<n>`. */
  counts: Record<string, number>;
  /** Tar entries per table, and `files` and `file_objects` (one entry per file). */
  entries: Record<string, number>;
  /** Of the `file_objects` entries, those whose file was not `clean`, by status. */
  notClean: Record<string, number>;
}

function cursorOf(raw: Record<string, unknown>): ExportCursor {
  const c = raw as Partial<ExportCursor>;
  return {
    phase: PHASES.includes(c.phase as ExportPhase) ? (c.phase as ExportPhase) : 'source',
    rule: typeof c.rule === 'number' ? c.rule : null,
    key: typeof c.key === 'string' ? c.key : null,
    subdomain: typeof c.subdomain === 'string' ? c.subdomain : null,
    exportedAt: typeof c.exportedAt === 'string' ? c.exportedAt : null,
    snapshot: c.snapshot === 'branch' ? 'branch' : 'live',
    source: c.source && typeof c.source === 'object' ? c.source : {},
    writer: c.writer ?? null,
    tables: Array.isArray(c.tables) ? c.tables : [],
    // A cursor of a release before the member read no table of a single type.
    moved: Array.isArray(c.moved) ? c.moved : [],
    table: Number.isSafeInteger(c.table) ? (c.table as number) : 0,
    after: Array.isArray(c.after) ? c.after : null,
    entry: Number.isSafeInteger(c.entry) && (c.entry as number) > 0 ? (c.entry as number) : 1,
    files: c.files ?? { part: 'files', after: null },
    counts: c.counts ?? {},
    entries: c.entries ?? {},
    notClean: c.notClean ?? {},
  };
}

const sumOf = (values: Iterable<number>): number => {
  let n = 0;
  for (const v of values) n += v;
  return n;
};

/**
 * The object with its keys in code-point order: the cursor is kept as `jsonb`, which does not keep
 * the order keys were added in, and the manifest must be the same however often it was resumed.
 */
const sortedKeys = (o: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));

/** Counts of the cursor: what staff see as the operation's progress (no record value). */
function progressOf(c: ExportCursor): Record<string, unknown> {
  const tenantRows = Object.entries(c.counts).filter(([k]) => k.startsWith('tenant.'));
  return {
    phase: c.phase,
    tables: c.tables.length,
    tablesDone: Math.min(c.table, c.tables.length),
    rows: sumOf(tenantRows.map(([, n]) => n)),
    files: (c.entries.files ?? 0) + (c.entries.file_objects ?? 0),
    bytes: c.writer?.bytes ?? 0,
  };
}

/** The tenant row the export checks at every slice; null when it is gone. */
async function tenantOf(tenantId: string): Promise<{ subdomain: string; region: string } | null> {
  if (!UUID.test(tenantId)) return null;
  const [row] = await authDb('admin').query<{ subdomain: string; region: string }>(
    'select subdomain, region from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return row ?? null;
}

type OperationIds = Pick<Operation, 'id' | 'tenantId'>;

/**
 * The ops store key of an export operation: with the rule in its name, so that a worker of a release
 * with another one never has this file in hand.
 */
export const exportKeyOf = (operation: OperationIds): string =>
  exportKey(operation.tenantId.toLowerCase(), operation.id.toLowerCase(), EXPORT_RULE);

/** Whether `key` is that of an export operation of this rule, or its name of before the rule was in it. */
export const isExportKeyOf = (key: unknown, operation: OperationIds): key is string =>
  key === exportKeyOf(operation) ||
  key === exportKey(operation.tenantId.toLowerCase(), operation.id.toLowerCase());

/** `store`, whose every write, cut and removal waits for `hold` first; reading does not. */
function holding(store: OpsStore, hold: () => Promise<void>): OpsStore {
  const held =
    <A extends unknown[], R>(change: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      await hold();
      return change(...args);
    };
  const both = {
    put: held(store.put),
    remove: held(store.remove),
    removeExport: held(store.removeExport),
  };
  return store.kind === 's3'
    ? {
        ...store,
        ...both,
        createMultipart: held(store.createMultipart),
        uploadPart: held(store.uploadPart),
        completeMultipart: held(store.completeMultipart),
        abortMultipart: held(store.abortMultipart),
        abortOtherUploads: held(store.abortOtherUploads),
      }
    : {
        ...store,
        ...both,
        resetPending: held(store.resetPending),
        writePending: held(store.writePending),
        promotePending: held(store.promotePending),
      };
}

/** Test seams of the runner; every one defaults to the real thing. */
export interface ExportRunnerOptions {
  /** Rows per read transaction of the tables phase (1 to 10,000); default EXPORT_PAGE_ROWS. */
  pageRows?: number;
  /** Rows per tar entry of a table; default EXPORT_ENTRY_ROWS. */
  entryRows?: number;
  /** Where the tenant rows are read; default `exportSource` (a branch or `live` per tenant). */
  source?: ExportSource;
  /** The ops store; default `opsStore()`. */
  store?: () => OpsStore | null;
  /** The object store of the tenant's files; default `objectStore()`. */
  objects?: () => ObjectStore | null;
  /**
   * Called after each unit's bytes were appended and before its checkpoint, with the phase and
   * the number of the unit of that phase in this slice (from 1); a throw stops the slice there,
   * as a process that died would.
   */
  afterAppend?: (phase: ExportPhase, unit: number, operationId: string) => void | Promise<void>;
}

/** The key column of a page's rows (the primary key as text), taken off before the line is made. */
const KEY = 'erp_export_key';

/**
 * Reads the next page of table `tenant.<name>` after the key `after` (null: the first), without
 * the rows of `ROWS_KEPT_OUT` and those the types `moved` left in the shared record table, in a read
 * transaction of its own and adds its lines to `entry`. Answers the rows it read and the key of
 * the last one. The rows become bytes as soon as they arrived, inside the transaction, and never
 * leave it: rows still referred to while the commit is awaited outlive the heap's short
 * collections, and their garbage adds up to hundreds of megabytes per slice (T11FS15ab).
 * Null: rows of a record table may be missing in it (`movedAway`), so the export must start over.
 */
function addPage(
  db: Pick<TenantDb, 'read'>,
  name: string,
  shape: TableShape,
  after: string[] | null,
  limit: number,
  entry: LineBuffer,
  moved: readonly MovedType[],
): Promise<{ rows: number; after: string[] | null } | null> {
  // The key by `t`, never by a bare name: `order by "x"` means the selected `x`, which may be replaced.
  const keyList = shape.key.map((k) => `t.${quote(k)}`).join(', ');
  const values = shape.columns.map((c) => `${columnSql(name, c)} as ${quote(c)}`).join(', ');
  const params: unknown[] = [...(after ?? []), limit];
  const limitParam = `$${params.length}`;
  let keptOut = ROWS_KEPT_OUT.get(name);
  if (name === SHARED_RECORDS && moved.length > 0) {
    params.push(moved.map((m) => m.typeId));
    keptOut = ofMovedType(`$${params.length}`);
  }
  const conditions = [
    ...(after ? [`(${keyList}) > (${after.map((_, i) => `$${i + 1}`).join(', ')})`] : []),
    ...(keptOut ? [`not (${keptOut})`] : []),
  ];
  const where = conditions.length > 0 ? `where ${conditions.join(' and ')}` : '';
  const text = `select ${values},
              array[${shape.key.map((k) => `t.${quote(k)}::text`).join(', ')}] as ${KEY}
         from tenant.${quote(name)} t ${where}
        order by ${keyList} limit ${limitParam}`;
  return db.read(async (tx) => {
    const page = await tx.query(text, params);
    const ofRecords = name === SHARED_RECORDS || GENERATED_TABLE_PATTERN.test(name);
    // After the rows: what was deleted before they were read is seen here.
    if (ofRecords && (await movedAway(tx, moved))) return null;
    let last = after;
    for (const row of page) {
      last = row[KEY] as string[];
      // Undefined, not deleted: the line leaves it out all the same, and the row stays compact.
      row[KEY] = undefined;
      entry.add(row);
    }
    return { rows: page.length, after: last };
  });
}

/** The runner of kind `export` with `options` (tests); the tick's default is `exportRunner`. */
export function createExportRunner(options: ExportRunnerOptions = {}): LifecycleRunner {
  const pageRows = options.pageRows ?? EXPORT_PAGE_ROWS;
  const entryRows = options.entryRows ?? EXPORT_ENTRY_ROWS;
  const source = options.source ?? exportSource;
  const storeOf = options.store ?? opsStore;
  const objectsOf = options.objects ?? objectStore;
  if (!Number.isSafeInteger(pageRows) || pageRows < 1 || pageRows > 10_000) {
    throw new TypeError('export: pageRows is 1 to 10,000');
  }
  if (!Number.isSafeInteger(entryRows) || entryRows < 1) {
    throw new TypeError('export: entryRows is a whole number from 1');
  }

  async function run(operation: ClaimedOperation, ctx: SliceContext): Promise<SliceAnswer> {
    // The tick's time moves with its budget. Taken before the first wait: `ctx.now` is the time of the
    // call, and a stop while the questions below are answered counts too.
    const startLeft = ctx.left();
    const at = () => ctx.now.getTime() + Math.max(0, startLeft - ctx.left());
    const tenantId = operation.tenantId;
    const store = storeOf();
    if (!store) return { failed: 'no_store' };
    const tenant = await tenantOf(tenantId);
    if (!tenant) return { failed: 'tenant_gone' };
    if (servedElsewhere(tenant.region)) return { failed: OTHER_REGION };
    // A deletion waits for an export already running, but one may have started first: the
    // export does not read a tenant while it is being deleted.
    if (await deletionRunning(tenantId)) return { failed: 'deletion_running' };

    let leaseUntil = Date.parse(operation.leaseUntil);
    /** What the operation's row holds: the position after the last whole unit. */
    let kept = { cursor: operation.cursor, progress: operation.progress };
    /** Writes `kept`, only while this worker still holds the operation, with a renewed lease. */
    const renew = async (): Promise<void> => {
      const until = at() + EXPORT_LEASE_MS;
      await ctx.checkpoint(kept.cursor, kept.progress);
      leaseUntil = until;
    };
    /**
     * Before anything of the file is touched, as `hold` of `archive.ts`: a worker that was stopped (half
     * its lease or more is over, or it knows of none) renews first, so one whose operation went to
     * another ends `lease_lost` here. Never the position of a unit that is only partly in the file.
     */
    const hold = async (): Promise<void> => {
      if (!(leaseUntil - at() > EXPORT_LEASE_MS / 2)) await renew();
    };
    const files = holding(store, hold);

    let c = cursorOf(operation.cursor);
    if (c.phase !== 'source' && c.rule !== EXPORT_RULE) {
      // Begun by a release of another rule: its file, finished or not, is not gone on with. It has
      // another name and stays until this export's own is finished. Under the name of this rule there
      // is a finished file only when a release of it had the operation before that one did, or when
      // another worker took it over and ended it. `finish` must not take the first for this export's,
      // so it goes; the second may not, so first a checkpoint proves that this one still holds the
      // operation. That keeps the position as it is: a stop before or after the removal finds the
      // other rule again, and comes back here.
      const key = exportKeyOf(operation);
      if (await store.stat(key)) {
        await renew();
        await files.remove(key);
      }
      c = cursorOf({ source: c.source });
    }
    const room = () => ctx.left() >= EXPORT_SLICE_RESERVE_MS;
    const save = (): Promise<void> => {
      // A copy: `c` moves on inside the next unit, before its bytes are kept.
      const cursor = structuredClone(c) as unknown as Record<string, unknown>;
      kept = { cursor, progress: progressOf(c) };
      return renew();
    };
    let writer: OpsWriter | null = null;
    const units: Partial<Record<ExportPhase, number>> = {};
    const opened = async (): Promise<OpsWriter> => {
      if (writer) return writer;
      // Also where the open only reads: a late worker would find the unfinished file of another.
      await hold();
      writer = await openWriter(files, c.key as string, c.writer ?? undefined);
      return writer;
    };
    const append = async (bytes: Uint8Array): Promise<void> => (await opened()).append(bytes);
    /** Ends a unit: the bytes appended are checkpointed and kept with the position. */
    const commit = async (phase: ExportPhase): Promise<void> => {
      units[phase] = (units[phase] ?? 0) + 1;
      await options.afterAppend?.(phase, units[phase], operation.id);
      if (writer) c.writer = await writer.checkpoint();
      await save();
    };
    const mtime = () => Math.floor(Date.parse(c.exportedAt as string) / 1000);
    const db = () => source.tenantDb(tenantId, c.source);
    const shapes = new Map<string, TableShape>();
    // The lines of the entry being made; its memory serves every entry of the slice.
    const entry = new LineBuffer();

    for (;;) {
      if (!room()) return { more: true };
      switch (c.phase) {
        case 'source': {
          // Read page by page, an export begun during a restore could hold tables from before and
          // from after its swap: it waits for the run's end (docs/DECISIONS.md F12-15).
          // From here on the operation is seen as reading by whoever starts a run (F12-19).
          if ((await withoutRestoreRun(tenantId, { real: true }, async () => null)).open) {
            return { wait: new Date(ctx.now.getTime() + EXPORT_RESTORE_WAIT_MS) };
          }
          const opened = await source.open(operation, ctx, c.source);
          if ('more' in opened) {
            c.source = opened.more;
            await save();
            return { more: true };
          }
          c.source = opened.ready;
          c.snapshot = opened.snapshot ?? source.snapshot;
          c.rule = EXPORT_RULE;
          c.key = exportKeyOf(operation);
          c.subdomain = tenant.subdomain;
          c.exportedAt = ctx.now.toISOString();
          [c.moved, c.tables] = await db().read(async (tx) => {
            const moved = await exportMovedTypes(tx);
            return [moved, await exportTableNames(tx, moved)] as const;
          });
          c.table = 0;
          c.after = null;
          c.entry = 1;
          c.phase = 'tables';
          await save();
          break;
        }
        case 'tables': {
          const name = c.tables[c.table];
          if (name === undefined) {
            c.phase = 'files';
            c.files = { part: 'files', after: null };
            await save();
            break;
          }
          if (!isNamedTable(name)) {
            // Listed by a newer release that named it: this one may not write it.
            c.table += 1;
            c.after = null;
            c.entry = 1;
            await save();
            break;
          }
          let shape = shapes.get(name);
          if (!shape) {
            const read = await db().read((tx) => tableShape(tx, name));
            shape = read;
            shapes.set(name, read);
          }
          if (shape.key.length === 0) return { failed: 'no_primary_key' };
          const countKey = `tenant.${name}`;
          c.counts[countKey] ??= 0;
          c.entries[countKey] ??= 0;
          let after = c.after;
          let ended = false;
          let away = false;
          entry.reset();
          while (entry.rows < entryRows && !ended) {
            const limit = Math.min(pageRows, entryRows - entry.rows);
            const page = await addPage(db(), name, shape, after, limit, entry, c.moved);
            if (page === null) {
              away = true;
              break;
            }
            after = page.after;
            ended = page.rows < limit;
          }
          if (away) {
            // Nothing is removed: a file under the key would be a finished one, of a worker that took
            // this operation over. The next writer begins the unfinished file afresh, and the end (or
            // the cleanup) aborts the uploads of this one.
            c = cursorOf({ source: c.source });
            await save();
            return { more: true };
          }
          if (entry.rows > 0) {
            const entryName = `tenant/${name}/${String(c.entry).padStart(5, '0')}.jsonl`;
            for (const piece of tarEntryPieces(entryName, entry.pieces(), mtime())) {
              await append(piece);
            }
            c.counts[countKey] = (c.counts[countKey] ?? 0) + entry.rows;
            c.entries[countKey] = (c.entries[countKey] ?? 0) + 1;
            c.entry += 1;
            c.after = after;
          }
          if (ended) {
            c.table += 1;
            c.after = null;
            c.entry = 1;
          }
          await commit('tables');
          break;
        }
        case 'files': {
          c.entries.files ??= 0;
          c.entries.file_objects ??= 0;
          if (c.files.part === 'files') {
            const after = c.files.after;
            const ids = await db().read((tx) =>
              tx.query<{ id: string; size: string | number }>(
                `select id::text as id, coalesce(octet_length(bytes), 0)::bigint as size
                   from tenant.files where ($1::uuid is null or id > $1::uuid)
                  order by id limit $2`,
                [after, EXPORT_FILES_PER_UNIT],
              ),
            );
            if (ids.length === 0) {
              c.files = { part: 'objects', after: null };
              await save();
              break;
            }
            // The first id always, then while the unit stays within EXPORT_UNIT_BYTES.
            const take: string[] = [];
            let size = 0;
            for (const f of ids) {
              const next = size + Number(f.size);
              if (take.length > 0 && next > EXPORT_UNIT_BYTES) break;
              take.push(f.id);
              size = next;
            }
            const files = await db().read((tx) =>
              tx.query<{ id: string; bytes: Uint8Array | null }>(
                'select id::text as id, bytes from tenant.files where id = any ($1::uuid[]) order by id',
                [take],
              ),
            );
            for (const file of files) {
              await append(tarEntry(`files/${file.id}`, Buffer.from(file.bytes ?? []), mtime()));
              c.entries.files += 1;
            }
            c.files = { part: 'files', after: take[take.length - 1] as string };
            await commit('files');
            break;
          }
          const objects = objectsOf();
          if (!objects) {
            // Without an object store the rows are in the archive and the bytes are not.
            c.phase = 'platform';
            await save();
            break;
          }
          const after = c.files.after;
          const ids = await db().read((tx) =>
            tx.query<{ id: string; status: string }>(
              `select id::text as id, status from tenant.file_objects
                where deleted_at is null and not (${ABOUT_RECORDING.file})
                  and ($1::uuid is null or id > $1::uuid)
                order by id limit $2`,
              [after, EXPORT_FILES_PER_UNIT],
            ),
          );
          if (ids.length === 0) {
            c.phase = 'platform';
            await save();
            break;
          }
          // Read after the read transaction, so a slow store holds no database connection; only
          // the exported tenant's objects: the key is `t/<this tenant>/<file>`.
          const owner = tenantId.toLowerCase();
          let size = 0;
          let last = after;
          for (const { id, status } of ids) {
            const bytes = await objects.read({ tenantId: owner, fileId: id });
            last = id;
            if (bytes !== null) {
              const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
              await append(tarEntry(`file_objects/${id}`, data, mtime()));
              c.entries.file_objects += 1;
              if (status !== 'clean') c.notClean[status] = (c.notClean[status] ?? 0) + 1;
              size += data.byteLength;
            }
            if (size >= EXPORT_UNIT_BYTES) break;
          }
          c.files = { part: 'objects', after: last };
          await commit('files');
          break;
        }
        case 'platform': {
          const platform = authDb('admin');
          for (const { table, column, order, columns } of PLATFORM_TABLES) {
            const rows = await platform.query(
              `select ${columns.map(quote).join(', ')} from platform.${table} where ${column} = $1::uuid order by ${order}`,
              [tenantId],
            );
            c.counts[`platform.${table}`] = rows.length;
            c.entries[`platform.${table}`] = 1;
            await append(tarEntry(`platform/${table}.jsonl`, jsonLines(rows), mtime()));
          }
          const auth = await exportAuthRows(platform, tenantId);
          for (const [name, rows] of Object.entries(auth)) {
            c.counts[`auth.${name}`] = rows.length;
            c.entries[`auth.${name}`] = 1;
            await append(tarEntry(`auth/${name}.jsonl`, jsonLines(rows), mtime()));
          }
          c.phase = 'manifest';
          await commit('platform');
          break;
        }
        case 'manifest': {
          const movedTypes = c.moved.map((m) => ({ table: `tenant.${m.table}`, typeId: m.typeId }));
          const manifest = {
            format: EXPORT_FORMAT,
            tenantId,
            exportedAt: c.exportedAt,
            snapshot: c.snapshot,
            counts: sortedKeys(c.counts),
            entries: sortedKeys(c.entries),
            notClean: sortedKeys(c.notClean),
            ...(movedTypes.length > 0 ? { movedTypes } : {}),
            ...(await db().read((tx) => exportOmissions(tx, c.moved))),
          };
          await append(
            tarEntry(
              'manifest.json',
              Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
              mtime(),
            ),
          );
          await append(tarEnd());
          c.phase = 'finish';
          await commit('manifest');
          break;
        }
        case 'finish': {
          const key = c.key as string;
          // A finish that completed before its cursor said so: the object is the whole file, of the
          // very length the last checkpoint wrote. One of another length is not this export's: a late
          // worker of another rule finished it after the start over above, and it is replaced.
          const there = c.writer ? await store.stat(key) : null;
          const finished =
            there && there.size === c.writer?.bytes
              ? await hashBack(store, key)
              : await (await opened()).finish();
          writer = null;
          // Now what another rule left can go, and what a worker that died did; what comes later
          // goes with the expiry.
          await files.removeExport(tenantId.toLowerCase(), operation.id.toLowerCase(), key);
          await source.close(tenantId, c.source, operation.id);
          return {
            done: {
              key,
              bytes: finished.bytes,
              sha256: finished.sha256,
              fileName: archiveName(c.subdomain ?? tenant.subdomain),
              rule: EXPORT_RULE,
            },
          };
        }
      }
    }
  }

  async function cleanup(operation: Operation): Promise<void> {
    const row = await readOperationRow(operation.id);
    if (!row || row.state === 'done') return;
    const c = cursorOf(row.cursor ?? {});
    // The keyset position is a row's primary key as text, which can be a value of the tenant
    // (the address or phone number of `inbox_identity_keys`): an export that ended before its end
    // keeps none of it in the platform row, which outlives the tenant's deletion.
    await authDb('admin').query(
      `update platform.tenant_operations set cursor = cursor - 'after'
        where id = $1::uuid and state in ('failed', 'cancelled')`,
      [operation.id],
    );
    try {
      const store = storeOf();
      if (store && UUID.test(operation.tenantId)) {
        // Every unfinished upload (the cursor's and any a holder that died started), the pending
        // object and a file whose finish completed before the end was written, of every rule.
        await store.removeExport(
          operation.tenantId.toLowerCase(),
          operation.id.toLowerCase(),
          null,
        );
      }
    } finally {
      // Also when the store fails: a cleanup is not tried again, and the branch is a copy of the
      // whole database.
      await source.close(operation.tenantId, c.source, operation.id);
    }
  }

  return { run, cleanup };
}

/** The runner of kind `export` (`LIFECYCLE_RUNNERS`). */
export const exportRunner: LifecycleRunner = createExportRunner();

// ---------- the hourly part: expiry ----------

/** Operations a run of `exportExpiry` reads at a time. */
const EXPIRY_BATCH = 100;
/** The part stops before a removal with less than this left. */
const EXPIRY_RESERVE_MS = 1_000;

/**
 * The hourly part `exportExpiry` (`LIFECYCLE_HOURLY`): the file of every export that finished
 * more than EXPORT_KEEP_DAYS before `ctx.now` is removed from the ops store, and its operation's
 * `result` notes `removedAt`. Without an ops store it does nothing.
 */
export function createExportExpiry(
  options: { store?: () => OpsStore | null } = {},
): (ctx: LifecyclePartContext) => Promise<LifecyclePartReport> {
  const storeOf = options.store ?? opsStore;
  return async (ctx): Promise<LifecyclePartReport> => {
    const store = storeOf();
    if (!store) return { ran: false, units: 0, detail: { skipped: 'no_store' } };
    const db = authDb('admin');
    const before = new Date(ctx.now.getTime() - EXPORT_KEEP_MS).toISOString();
    const only = ctx.tenantIds ? [...ctx.tenantIds] : null;
    let removed = 0;
    for (;;) {
      const due = await db.query<{ id: string; tenant_id: string }>(
        `select id::text as id, tenant_id::text as tenant_id
           from platform.tenant_operations
          where kind = 'export' and state = 'done' and finished_at < $1::timestamptz
            and result is not null and not (result ? 'removedAt')
            and ($2::uuid[] is null or tenant_id = any ($2::uuid[]))
          order by finished_at, id limit $3`,
        [before, only, EXPIRY_BATCH],
      );
      for (const op of due) {
        if (ctx.left() < EXPIRY_RESERVE_MS) {
          return { ran: true, units: removed, detail: { stopped: 'budget' } };
        }
        // Only the operation's own files, by its ids and never by the noted key; also one that a
        // late worker of another rule wrote after the end.
        await store.removeExport(op.tenant_id, op.id, null);
        await db.query(
          `update platform.tenant_operations
              set result = result || jsonb_build_object('removedAt', $2::text)
            where id = $1::uuid and not (result ? 'removedAt')`,
          [op.id, ctx.now.toISOString()],
        );
        removed += 1;
      }
      if (due.length < EXPIRY_BATCH) return { ran: true, units: removed };
    }
  };
}

/** The hourly part of LIFECYCLE_HOURLY. */
export const exportExpiry = createExportExpiry();

// The export of one tenant (track T11F, docs/design/part-11.md 2.13 to 2.15 and 4.6): the runner
// of kind `export` of the lifecycle tick. It writes everything the tenant has as one `.tar.gz` of
// the ops store, `exports/<tenant>/<operation>.tar.gz`, across as many slices as it takes, with
// the resumable writer of `writer.ts` (each checkpoint closes a gzip member), and never holds one
// long read transaction: T02A's limits would end it on a large tenant.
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
//             notClean, leftOut, replaced }`
//             (`counts`: rows per table; `entries`: tar entries per table and of each file kind;
//             `notClean`: the `file_objects` entries the scanner has not found clean, by status;
//             `leftOut`: the columns the database has and the archive has not, `column` null for a
//             whole table; `replaced`: the columns whose values are not all as stored).
//   finish    `writer.finish`; the row `tenant.exported` of an export that staff asked for (`logExported`);
//             the result `{ key, bytes, sha256, fileName, rule }`.
// The archive is not complete in one point, on purpose (TAS3S05): kept voice recordings are for the
// person who spoke alone, so neither staff nor whoever gets the archive hears or reads of them. Left
// out are the table `voice_recordings`, the sound of every file of kind `voice_recording` and the
// rows about one: its `file_objects` row, its audit rows and its events (`ROWS_KEPT_OUT`).
// Nor does it tell what a member changed of the app for themselves (part 47, TUP5S09): the file goes
// to the customer, whose admin does not get these rows in the log either. Left out are the audit
// rows of `hiddenFromTenant`, the events `personal.*` and the rows `personal` of the change feed that
// name a member; the tables that say who has such a layer, how they arranged the app and which pages
// they made are out
// whole (`UNEXPORTED_PERSONAL_TABLES`).
// Also out is a proposal of the assistant that stands in no conversation yet (TAS1S03d), and one of a
// procedure `personal.*`: its input is a member's own page, or what they wanted to change of it.
//
// An export that a staff member asked for leaves the row `staff_access.export` in the tenant's own log
// before anything of the tenant is read, whoever runs its first slice (`logAccess`; autobuild/SPEC.md Q12.119): once
// for the operation, whose id is the row's request id, however often the slice repeats. While the row cannot be
// written nothing is read, and the slice is tried again like any other.
//
// A deleted or unknown tenant fails `tenant_gone`; one that another region than the control plane's
// serves fails `other_region` (its files are not in this object store); no ops store fails `no_store`; a deletion of the
// tenant that is running (checked at every slice) fails it `deletion_running`, one that began to remove its data
// and failed `deletion_begun` when staff asked. Its `cleanup`
// (an export that failed or was cancelled) aborts the writer's upload and removes the partial file.
//
// Whether a unit is written is decided by the data only, never by the time left (that is only
// looked at between units), so an export cut off and resumed writes the same bytes as one that
// ran through. The hourly part `exportExpiry` removes export files 7 days after they finished.
import {
  AUDIT_LOG_SOURCE,
  authDb,
  commitChange,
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
import { accessOpened, writeAccessRow } from '../staff-tasks/access-log.ts';
import { exportSource } from './branch.ts';
import { withoutRestoreRun } from './delete.ts';
import { columnSql, EXPORT_RULE, isNamedColumn, isNamedTable } from './export-columns.ts';
import { jsonLines, LineBuffer } from './jsonl.ts';
import {
  type ClaimedOperation,
  DELETION_BEGUN,
  deletionRunning,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
  type LifecycleRunner,
  type Operation,
  OTHER_REGION,
  readOperationRow,
  type SliceAnswer,
  type SliceContext,
  servedElsewhere,
} from './operations.ts';
import { exportKey, type OpsStore, opsStore, PENDING_SUFFIX } from './ops-store.ts';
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
    table: 'site_domains',
    column: 'tenant_id',
    order: 'hostname',
    columns: [
      'hostname',
      'tenant_id',
      'site_id',
      'kind',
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
      'offer_taken_at',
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
  // Empty until the workspace is deleted (migration 6003).
  ...(['tenant_domains', 'portal_domains', 'site_domains'] as const).flatMap((table) => [
    { table, column: 'release_lease', reason: 'which run of a job takes the name off the hosting' },
    { table, column: 'release_until', reason: 'how long that run has the name for itself' },
  ]),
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
  {
    table: 'tenant_billing',
    column: 'price_id',
    reason: 'a copy for the lists of staff; it never decides a charge',
  },
  {
    table: 'tenant_billing',
    column: 'end_hold_for',
    reason:
      'the last paid day the hold of an ended workspace counts for; the day itself is Stripe’s',
  },
  {
    table: 'tenant_billing',
    column: 'end_hold_at',
    reason: 'when the server set that hold, to weigh it against a date staff gave',
  },
  {
    table: 'tenant_billing',
    column: 'end_hold_until',
    reason:
      'how long the server keeps an ended workspace open before it was told (infinity: no day yet)',
  },
  {
    table: 'tenant_billing',
    column: 'end_pressed_at',
    reason: 'the server’s own note beside a closing by staff; the press itself is in the audit log',
  },
  {
    table: 'tenant_billing',
    column: 'left_subscriptions',
    reason:
      'the server’s own note of which subscriptions were over when an offer was taken after them (migration 6190); the offer itself is in the audit log',
  },
  {
    table: 'tenant_overrides',
    column: 'gone_floor',
    reason: 'the server’s own note, so that a corrected date never brings the deletion forward',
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
 * (`hiddenFromTenant`, the one predicate of the log), the events of the personal layer, the rows of
 * the change feed that tell one member of their own change, and what the assistant proposed of it. A
 * row without a user is about the workspace's setting and stays; the `coalesce` keeps the rows of
 * records, which have no subject.
 */
const ABOUT_PERSONAL = {
  audit: hiddenFromTenant('t'),
  event: `t.topic like 'personal.%'`,
  feed: `t.user_id is not null and coalesce(t.subject, '') = 'personal'`,
  // A proposal of another kind names no procedure: the `coalesce` keeps it.
  proposal: `coalesce(t.procedure, '') like 'personal.%'`,
};
/** By table: the rows that no archive holds. */
const ROWS_KEPT_OUT: ReadonlyMap<string, string> = new Map([
  ['file_objects', ABOUT_RECORDING.file],
  ['audit_log', `${ABOUT_RECORDING.audit} or ${ABOUT_PERSONAL.audit}`],
  ['audit_log_v2', `${ABOUT_RECORDING.audit} or ${ABOUT_PERSONAL.audit}`],
  ['change_log', ABOUT_PERSONAL.feed],
  ['outbox', `${ABOUT_RECORDING.event} or ${ABOUT_PERSONAL.event}`],
  ['outbox_v2', `${ABOUT_RECORDING.event} or ${ABOUT_PERSONAL.event}`],
  // Of a turn of the assistant that has not ended: it goes with the turn, which stays out too.
  ['ai_proposals', `conversation_id is null or ${ABOUT_PERSONAL.proposal}`],
]);

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** The tables no archive of the tenant holds, whatever `export-columns.ts` names. */
const tablesLeftOut = (tx: TenantReadTx): string[] => [
  ...DERIVED_TABLES,
  ...TRANSIENT_TABLES,
  RECORDINGS_TABLE,
  ...UNEXPORTED_PERSONAL_TABLES,
  unusedRecordTable(tx.storage),
];

/** The tenant's own tables the archive holds, from the catalog, in name order. */
export async function exportTableNames(tx: TenantReadTx): Promise<string[]> {
  const tables = await tx.query<{ name: string }>(
    `select c.relname::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname <> all ($1::text[])
      order by c.relname`,
    [tablesLeftOut(tx)],
  );
  return tables.map((t) => t.name).filter(isNamedTable);
}

/** A column named by the manifest, or a whole table (`column` null). */
export interface ManifestColumn {
  table: string;
  column: string | null;
}

/**
 * What the archive does not hold as the database does, for the manifest: every table and column of
 * the catalog that was left out, decided or not, and every column whose values are replaced.
 */
export async function exportOmissions(
  tx: TenantReadTx,
): Promise<{ leftOut: ManifestColumn[]; replaced: ManifestColumn[] }> {
  const rows = await tx.query<{ name: string; columns: string[] }>(
    `select c.relname::text as name, array_agg(a.attname::text order by a.attnum) as columns
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname = 'tenant' and c.relkind in ('r', 'p')
      group by c.relname order by c.relname`,
  );
  const without = new Set(tablesLeftOut(tx));
  const leftOut: ManifestColumn[] = [];
  const replaced: ManifestColumn[] = [];
  for (const { name, columns } of rows) {
    const table = `tenant.${name}`;
    // Nobody but the speaker hears of kept recordings, so the manifest does not name the table.
    if (name === RECORDINGS_TABLE) continue;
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
  tenantDb(
    tenantId: string,
    state: Record<string, unknown>,
    operationId: string,
  ): Pick<TenantDb, 'read'>;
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
  tenantDb: (tenantId) => getTenantDb(tenantId),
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

/** The ops store key of an export operation. */
export const exportKeyOf = (operation: Pick<Operation, 'id' | 'tenantId'>): string =>
  exportKey(operation.tenantId.toLowerCase(), operation.id.toLowerCase());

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
 * the rows of `ROWS_KEPT_OUT`, in a read
 * transaction of its own and adds its lines to `entry`. Answers the rows it read and the key of
 * the last one. The rows become bytes as soon as they arrived, inside the transaction, and never
 * leave it: rows still referred to while the commit is awaited outlive the heap's short
 * collections, and their garbage adds up to hundreds of megabytes per slice (T11FS15ab).
 */
function addPage(
  db: Pick<TenantDb, 'read'>,
  name: string,
  shape: TableShape,
  after: string[] | null,
  limit: number,
  entry: LineBuffer,
): Promise<{ rows: number; after: string[] | null }> {
  // The key by `t`, never by a bare name: `order by "x"` means the selected `x`, which may be replaced.
  const keyList = shape.key.map((k) => `t.${quote(k)}`).join(', ');
  const values = shape.columns.map((c) => `${columnSql(name, c)} as ${quote(c)}`).join(', ');
  const keptOut = ROWS_KEPT_OUT.get(name);
  const conditions = [
    ...(after ? [`(${keyList}) > (${after.map((_, i) => `$${i + 1}`).join(', ')})`] : []),
    ...(keptOut ? [`not (${keptOut})`] : []),
  ];
  const where = conditions.length > 0 ? `where ${conditions.join(' and ')}` : '';
  const text = `select ${values},
              array[${shape.key.map((k) => `t.${quote(k)}::text`).join(', ')}] as ${KEY}
         from tenant.${quote(name)} t ${where}
        order by ${keyList} limit $${(after?.length ?? 0) + 1}`;
  return db.read(async (tx) => {
    const page = await tx.query(text, [...(after ?? []), limit]);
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

/**
 * The row in the tenant's own log of the staff member who asked for the export, written once; null when it
 * is there and the export may read, or when nobody asked. One whose deletion closed the log for good ends here.
 * Any other failure is thrown.
 */
async function logAccess({
  id,
  tenantId,
  requestedBy,
  createdAt,
}: ClaimedOperation): Promise<SliceAnswer | null> {
  if (!requestedBy) return null;
  const entry = {
    tenantId,
    access: 'export',
    role: 'reach',
    procedure: 'tenants.export',
    staffId: requestedBy,
    requestId: id,
  } as const;
  try {
    await writeAccessRow(getTenantDb(tenantId), entry, { onceSince: createdAt });
  } catch (error) {
    const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
    if (reason === DELETION_BEGUN) return { failed: DELETION_BEGUN };
    throw error;
  }
  // A deletion claimed since the slice began may have kept the log's tail before the row was there.
  if (await deletionRunning(tenantId)) return { failed: 'deletion_running' };
  accessOpened(entry);
  return null;
}

/** How much older than its operation a row of the tenant's log may say it is: two databases, two clocks. */
const CLOCKS_APART_MS = 3_600_000;
/** Thrown inside the change whose row is already there: nothing is written. */
class AlreadyTold extends Error {}

/**
 * Tells the tenant that staff have its data: the row `tenant.exported` in its own log and the event that
 * mails its admins (`packages/server/src/export-notice.ts`), in one change, once the file is whole. Nothing
 * of the file is named. Nobody is told of an export that no staff member asked for. The log itself says
 * whether the row is there, in the transaction that writes it, so a last slice that repeats adds none.
 */
async function logExported(
  { id, tenantId, requestedBy, createdAt }: ClaimedOperation,
  exportedAt: string,
): Promise<void> {
  if (!requestedBy) return;
  const action = 'tenant.exported';
  try {
    await commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: requestedBy, requestId: id },
      action,
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      validate: async (tx) => {
        // Two that write it at once come one after the other, and the second finds the row.
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `${action}:${id}`,
        ]);
        const rows = await tx.query(
          `select 1 as one from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.at >= $2::timestamptz
              and a.action = $3 and a.request_id = $4
            limit 1`,
          [
            tx.tenantId,
            new Date(Date.parse(createdAt) - CLOCKS_APART_MS).toISOString(),
            action,
            id,
          ],
        );
        if (rows.length > 0) throw new AlreadyTold();
      },
      apply: async () => null,
      audit: () => ({ operationId: id }),
      events: () => [{ topic: action, payload: { operationId: id, exportedAt } }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyTold)) throw error;
  }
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
    const tenantId = operation.tenantId;
    const store = storeOf();
    if (!store) return { failed: 'no_store' };
    const tenant = await tenantOf(tenantId);
    if (!tenant) return { failed: 'tenant_gone' };
    if (servedElsewhere(tenant.region)) return { failed: OTHER_REGION };
    // A deletion waits for an export already running, but one may have started first: the
    // export does not read a tenant while it is being deleted.
    if (await deletionRunning(tenantId)) return { failed: 'deletion_running' };

    let c = cursorOf(operation.cursor);
    if (c.phase !== 'source' && c.rule !== EXPORT_RULE) {
      // Begun by a release of another rule: its file, finished or not, is not gone on with.
      await store.remove(exportKeyOf(operation));
      c = cursorOf({ source: c.source });
    }
    const room = () => ctx.left() >= EXPORT_SLICE_RESERVE_MS;
    const save = () => ctx.checkpoint(c as unknown as Record<string, unknown>, progressOf(c));
    let writer: OpsWriter | null = null;
    const units: Partial<Record<ExportPhase, number>> = {};
    const append = async (bytes: Uint8Array): Promise<void> => {
      writer ??= await openWriter(store, c.key as string, c.writer ?? undefined);
      await writer.append(bytes);
    };
    /** Ends a unit: the bytes appended are checkpointed and kept with the position. */
    const commit = async (phase: ExportPhase): Promise<void> => {
      units[phase] = (units[phase] ?? 0) + 1;
      await options.afterAppend?.(phase, units[phase], operation.id);
      if (writer) c.writer = await writer.checkpoint();
      await save();
    };
    const mtime = () => Math.floor(Date.parse(c.exportedAt as string) / 1000);
    const db = () => source.tenantDb(tenantId, c.source, operation.id);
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
            // Kept before the wait: a place at the back of the claims, and whoever asked sees that it was looked at.
            await save();
            return { wait: new Date(ctx.now.getTime() + EXPORT_RESTORE_WAIT_MS) };
          }
          const refused = await logAccess(operation);
          if (refused) return refused;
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
          c.tables = await db().read((tx) => exportTableNames(tx));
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
          entry.reset();
          while (entry.rows < entryRows && !ended) {
            const limit = Math.min(pageRows, entryRows - entry.rows);
            const page = await addPage(db(), name, shape, after, limit, entry);
            after = page.after;
            ended = page.rows < limit;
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
          const manifest = {
            format: EXPORT_FORMAT,
            tenantId,
            exportedAt: c.exportedAt,
            snapshot: c.snapshot,
            counts: sortedKeys(c.counts),
            entries: sortedKeys(c.entries),
            notClean: sortedKeys(c.notClean),
            ...(await db().read((tx) => exportOmissions(tx))),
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
          // A finish that completed before its cursor said so: the object is the whole file.
          const finished =
            c.writer && (await store.stat(key))
              ? await hashBack(store, key)
              : await (writer ?? (await openWriter(store, key, c.writer ?? undefined))).finish();
          writer = null;
          await source.close(tenantId, c.source, operation.id);
          if (operation.requestedBy) {
            // Stops here when the export was cancelled, or another host took it over, since the last look.
            await save();
            await logExported(operation, c.exportedAt as string);
          }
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
        const key = exportKeyOf(operation);
        // Every unfinished upload of the key (the cursor's and any a holder that died started),
        // the pending object and a file whose finish completed before the end was written.
        if (store.kind === 's3') await store.abortOtherUploads(key, null);
        await store.remove(`${key}${PENDING_SUFFIX}`);
        await store.remove(key);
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
 * `result` notes `removedAt`. Without an ops store it does nothing, and the tick leaves its hour to a
 * host that has one.
 */
export function createExportExpiry(
  options: { store?: () => OpsStore | null } = {},
): LifecyclePartRun {
  const storeOf = options.store ?? opsStore;
  const run = async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const store = storeOf();
    if (!store) return { ran: false, units: 0, detail: { skipped: 'no_store' } };
    const db = authDb('admin');
    const before = new Date(ctx.now.getTime() - EXPORT_KEEP_MS).toISOString();
    const only = ctx.tenantIds ? [...ctx.tenantIds] : null;
    let removed = 0;
    for (;;) {
      const due = await db.query<{ id: string; tenant_id: string; key: string | null }>(
        `select id::text as id, tenant_id::text as tenant_id, result->>'key' as key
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
        // Only the operation's own file: a noted key of anything else removes nothing.
        if (op.key === exportKeyOf({ id: op.id, tenantId: op.tenant_id })) {
          await store.remove(op.key);
          await store.remove(`${op.key}${PENDING_SUFFIX}`);
        }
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
  return Object.assign(run, { ready: () => (storeOf() ? null : 'no_store') });
}

/** The hourly part of LIFECYCLE_HOURLY. */
export const exportExpiry = createExportExpiry();

// The projects and runs of the intake (docs/design/part-40-core.md sections 3, 4.2 and 4.3;
// autobuild/SPEC.md Q40.103): the only file that reads or writes their rows for the procedures.
//
// Whose a project is, is known here and nowhere else (C17): `ownProject` answers the project of the
// person who made it, and the same `NotFoundError` for an id that stands nowhere, a malformed one
// and somebody else's, the owner of the workspace and administrators included. The owner is part
// of the query, so nothing of another person's project is read, locked or waited for. Every
// procedure asks it before it reads anything else, and inside the write transaction again, with
// the row locked (`ownProjectForUpdate`). A run is read through its project (`ownRun`).
//
// Order of locks, for every writer of the intake, the jobs too: the project's row first (`touch`
// and `ownProjectForUpdate` take it), then the run's. The other way round two of them can wait
// for each other.
//
// Audit entries and events hold ids and codes only: never the name of a project, an option or a
// value of the source.
import { isDeepStrictEqual } from 'node:util';
import { type IntakeLimits, intakeLimitsOf } from '@erp/config';
import {
  type Actor,
  type Change,
  commitChange,
  type Json,
  type JsonObject,
  type OutboxEvent,
  type Row,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type {
  Cell,
  ColumnProfile,
  IntakePlan,
  OpenItem,
  PlanField,
  PlanObject,
  SourceTable,
} from '@erp/intake';
import { jobEvent } from '@erp/jobs';
import { isCurrency, isTimeZone } from '@erp/money';
import { NotFoundError } from '@erp/records';
import type { ToAsk } from './ai-map-request.ts';

// ---------- shapes (section 4.2) ----------

/** What an imported record may set off (C7). */
export type NoiseKind = 'workflows' | 'notifications' | 'webhooks' | 'integrations' | 'ai';

export interface ProjectOptions {
  /** Two capital letters; for phone numbers without a country. */
  defaultCountry?: string;
  /** ISO 4217. */
  defaultCurrency?: string;
  /** IANA; without one the workspace's, else `UTC`. */
  zone?: string;
  setsOff: NoiseKind[];
  onChangedHere: 'skip' | 'overwrite';
}
/** The options a call names; the others keep their value. */
export type OptionsInput = { [K in keyof ProjectOptions]?: ProjectOptions[K] | undefined };

/**
 * What a connected source reads (TIMPVW; this track only types it). `account` is the vendor
 * account behind the connection, written once, before the first page.
 */
export type SourceConfig = {
  source: string;
  params: JsonObject;
  objects: string[];
  account: { id: string; label: string } | null;
};

export type ProjectState = 'open' | 'closed' | 'removing';
export interface IntakeProject {
  id: string;
  name: string;
  /** Who made it; every run acts as this person. */
  ownerUserId: string;
  sourceKind: 'files' | 'connector';
  connectionId: string | null;
  /** Null for a project of files. */
  sourceConfig: SourceConfig | null;
  state: ProjectState;
  options: ProjectOptions;
  planVersion: number;
  previewRunId: string | null;
  createdAt: Date;
  touchedAt: Date;
}

export type RunKind =
  | 'collect'
  | 'preview'
  | 'load'
  | 'changes'
  | 'undo'
  | 'extract'
  | 'people'
  | 'files'
  | 'propose';
export type RunState = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled';

type ObjectCounts = {
  rows: number;
  create: number;
  update: number;
  unchanged: number;
  skip: number;
  created: number;
  updated: number;
  skipped: number;
  /** The code of a skip, and its rows. */
  reasons: Record<string, number>;
  /** The code of a dropped value, and its values. */
  issues: Record<string, number>;
  identicalRows: number;
};
export type RunCounts = {
  /** By the key of the table. */
  objects: Record<string, ObjectCounts>;
  totals: {
    object: string;
    fieldKey: string;
    currency: string;
    source: number;
    written: number | null;
  }[];
  noHome: {
    objects: { object: string; rows: number; reason: 'not_in_plan' | 'needs_new' }[];
    columns: {
      object: string;
      column: string;
      filled: number;
      reason: 'not_in_plan' | 'needs_new';
    }[];
    options: { object: string; column: string; distinct: number; count: number }[];
  };
  undo?: { removed: number; restored: number; kept: Record<string, number> };
  /** Of a proposal that failed as `too_wide`: what the rules would have had to compare. */
  tooWide?: TooWide;
};
export type TooWide = {
  /** The tables that can be imported, and the columns of all of them. */
  tables: number;
  headers: number;
  /** The fields of every record type the person may import into. */
  targetFields: number;
};

/**
 * A table whose rows a collect put others in place of. `signature`: the same columns; `file_name`:
 * other columns in a file of the same name.
 */
export type ReplacedTable = {
  /** Its key, which it keeps. */
  table: string;
  by: 'signature' | 'file_name';
  /** Its rows before the collect; 0 when it was not `ready`, since those counted no more. */
  rowsBefore: number;
  /** Its rows now; 0 until the new ones are read to their end, and when their file failed. */
  rowsAfter: number;
};
/** What a collect replaced: the number of all tables, and the first `REPLACED_SHOWN` of them. */
export interface Replaced {
  count: number;
  tables: ReplacedTable[];
}
/** The same as a run keeps it: in `progress` while it is active, in `counts` once it has ended. */
export type StoredReplaced = {
  tables: (ReplacedTable & { objectNo: number })[];
  /** The numbers of the tables beyond the first `REPLACED_SHOWN`. */
  more: number[];
};
/** The most replaced tables a run names. */
export const REPLACED_SHOWN = 200;

export interface IntakeRun {
  id: string;
  projectId: string;
  kind: RunKind;
  state: RunState;
  phase: string;
  cancelRequested: boolean;
  counts: RunCounts;
  replaced: Replaced;
  /** The whole numbers `done` and `total` of the cursor, null when it holds none. */
  cursorDone: number | null;
  cursorTotal: number | null;
  errorCode: string | null;
  undoneByRunId: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** A run as the procedures answer it. */
export interface RunView {
  id: string;
  kind: RunKind;
  state: RunState;
  phase: string;
  done: number;
  total: number;
  counts: RunCounts;
  replaced: Replaced;
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  undoneByRunId: string | null;
}

/** A state that does not allow the call: `CONFLICT` with `reason`. */
export class IntakeConflictError extends Error {
  constructor(readonly reason: string) {
    super(`intake conflict: ${reason}`);
    this.name = 'IntakeConflictError';
  }
}

/** The job that reads a source. */
export const COLLECT_JOB = 'intake.collect';
/** The job in which the rules propose a plan. */
export const PROPOSE_JOB = 'intake.propose';
/**
 * The job of each kind of run, by which a cancel and the sweep queue a run's own topic. A track
 * that builds the job of a kind adds its line; a run of a kind without one is ended at once.
 */
export const RUN_JOBS: Partial<Record<RunKind, string>> = {
  collect: COLLECT_JOB,
  propose: PROPOSE_JOB,
};
/** The job that clears a removed project away, and once a day what is no longer needed. */
export const SWEEP_JOB = 'intake.sweep';

/** The runs `getProject` answers, the newest. */
const RUNS_SHOWN = 50;
/** The most bytes of `cursor` and of `progress`, as the checks of the table measure them. */
export const RUN_STATE_MAX_BYTES = 1_048_576;

// ---------- rows ----------

/** The form of an id. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PROJECT_COLUMNS = `id::text as id, name, owner_user_id::text as owner_user_id, source_kind,
  connection_id::text as connection_id, source_config, state, options, version,
  preview_run_id::text as preview_run_id, created_at, touched_at`;

/** Of the cursor only its two numbers: it may be a megabyte, and no procedure answers it. */
const cursorNumber = (key: 'done' | 'total') =>
  `case when jsonb_typeof(cursor->'${key}') = 'number' then (cursor->>'${key}')::float8 end`;
const RUN_COLUMNS = `id::text as id, project_id::text as project_id, kind, state, phase,
  cancel_requested, counts, coalesce(counts->'replaced', progress->'replaced') as replaced,
  ${cursorNumber('done')} as cursor_done,
  ${cursorNumber('total')} as cursor_total, error_code, undone_by_run_id::text as undone_by_run_id,
  created_at, started_at, finished_at`;

/** `counts` as an ended run keeps them: with what it replaced, since `progress` is cleared later. */
export const COUNTS_AT_END = `counts || case when progress->'replaced' is null then '{}'::jsonb
  else jsonb_build_object('replaced', progress->'replaced') end`;

type Time = Date | string;
interface ProjectRow extends Row {
  id: string;
  name: string;
  owner_user_id: string;
  source_kind: IntakeProject['sourceKind'];
  connection_id: string | null;
  source_config: SourceConfig | Record<string, never>;
  state: ProjectState;
  options: Partial<ProjectOptions>;
  /** The plan's. */
  version: number;
  preview_run_id: string | null;
  created_at: Time;
  touched_at: Time;
}
interface RunRow extends Row {
  id: string;
  project_id: string;
  kind: RunKind;
  state: RunState;
  phase: string;
  cancel_requested: boolean;
  counts: { objects?: Record<string, Partial<ObjectCounts>> } & Partial<Omit<RunCounts, 'objects'>>;
  replaced: StoredReplaced | null;
  cursor_done: number | null;
  cursor_total: number | null;
  error_code: string | null;
  undone_by_run_id: string | null;
  created_at: Time;
  started_at: Time | null;
  finished_at: Time | null;
}

const dateOf = (at: Time | null): Date | null => (at === null ? null : new Date(at));

/** The options with their defaults; `zone` stays away, its default is the workspace's. */
const withDefaults = (options: Partial<ProjectOptions>): ProjectOptions => ({
  setsOff: [],
  onChangedHere: 'skip',
  ...options,
});

const projectOf = (row: ProjectRow): IntakeProject => ({
  id: row.id,
  name: row.name,
  ownerUserId: row.owner_user_id,
  sourceKind: row.source_kind,
  connectionId: row.connection_id,
  sourceConfig: 'source' in row.source_config ? (row.source_config as SourceConfig) : null,
  state: row.state,
  options: withDefaults(row.options),
  planVersion: row.version,
  previewRunId: row.preview_run_id,
  createdAt: new Date(row.created_at),
  touchedAt: new Date(row.touched_at),
});

const NO_COUNTS: ObjectCounts = {
  rows: 0,
  create: 0,
  update: 0,
  unchanged: 0,
  skip: 0,
  created: 0,
  updated: 0,
  skipped: 0,
  reasons: {},
  issues: {},
  identicalRows: 0,
};

/** The counts of a run whole: a run stores only the numbers it has come to. */
function countsOf(stored: RunRow['counts']): RunCounts {
  return {
    // `fromEntries`: a table may have any name, `__proto__` too.
    objects: Object.fromEntries(
      Object.entries(stored.objects ?? {}).map(([key, counts]) => [
        key,
        { ...NO_COUNTS, ...counts },
      ]),
    ),
    totals: stored.totals ?? [],
    noHome: { objects: [], columns: [], options: [], ...stored.noHome },
    ...(stored.undo ? { undo: stored.undo } : {}),
    ...(stored.tooWide ? { tooWide: stored.tooWide } : {}),
  };
}

const replacedOf = ({ tables, more }: StoredReplaced): Replaced => ({
  count: tables.length + more.length,
  tables: tables.map(({ objectNo: _, ...table }) => table),
});

const runOf = (row: RunRow): IntakeRun => ({
  id: row.id,
  projectId: row.project_id,
  kind: row.kind,
  state: row.state,
  phase: row.phase,
  cancelRequested: row.cancel_requested,
  counts: countsOf(row.counts),
  replaced: replacedOf(row.replaced ?? { tables: [], more: [] }),
  cursorDone: row.cursor_done,
  cursorTotal: row.cursor_total,
  errorCode: row.error_code,
  undoneByRunId: row.undone_by_run_id,
  createdAt: new Date(row.created_at),
  startedAt: dateOf(row.started_at),
  finishedAt: dateOf(row.finished_at),
});

const ACTIVE_STATES = `('queued', 'running', 'paused')`;
const isActive = (state: RunState): boolean =>
  state === 'queued' || state === 'running' || state === 'paused';

/** A whole number of 0 or more, else null. */
const whole = (n: number | null): number | null =>
  n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;

/**
 * A run as the procedures answer it, without its cursor, and of its progress only what it replaced.
 * `total` is the cursor's number of that name, else the rows the counts name; `done` the cursor's,
 * else all of them once the run is done and none before.
 */
export function runView(run: IntakeRun): RunView {
  const rows = Object.values(run.counts.objects).reduce((sum, o) => sum + o.rows, 0);
  const total = whole(run.cursorTotal) ?? rows;
  const done = whole(run.cursorDone) ?? (run.state === 'done' ? total : 0);
  return {
    id: run.id,
    kind: run.kind,
    state: run.state,
    phase: run.phase,
    done,
    total: Math.max(total, done),
    counts: run.counts,
    replaced: run.replaced,
    errorCode: run.errorCode,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    undoneByRunId: run.undoneByRunId,
  };
}

// ---------- whose it is ----------

/** An id as it is stored; anything that is no UUID stands nowhere. */
function idOf(id: string): string {
  if (!UUID.test(id)) throw new NotFoundError();
  return id.toLowerCase();
}

async function projectOfOwner(
  tx: SqlRunner & { tenantId: string },
  userId: string,
  projectId: string,
  lock: '' | 'for update',
): Promise<IntakeProject> {
  const [row] = await tx.query<ProjectRow>(
    `select ${PROJECT_COLUMNS} from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid and owner_user_id = $3::uuid ${lock}`,
    [tx.tenantId, idOf(projectId), userId],
  );
  if (!row) throw new NotFoundError();
  return projectOf(row);
}

/** The project `userId` made; `NotFoundError` for every other id alike. */
export function ownProject(
  db: TenantDb,
  userId: string,
  projectId: string,
): Promise<IntakeProject> {
  return db.read((tx) => projectOfOwner(tx, userId, projectId, ''));
}

/** `ownProject` inside a write transaction, with the project's row locked until it ends. */
export function ownProjectForUpdate(
  tx: TenantWriteTx,
  userId: string,
  projectId: string,
): Promise<IntakeProject> {
  return projectOfOwner(tx, userId, projectId, 'for update');
}

/**
 * Who made the project `projectId` of this tenant, for a caller without a person of its own (a
 * job). A caller that acts for a person asks `ownProject`.
 */
export async function projectOwner(db: TenantDb, projectId: string): Promise<string> {
  const id = idOf(projectId);
  const [row] = await db.read((tx) =>
    tx.query<{ owner: string }>(
      `select owner_user_id::text as owner from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  if (!row) throw new NotFoundError();
  return row.owner;
}

/** Refuses a project that takes no new data: one that is closed or on its way out. */
export function refuseUnlessOpen(project: IntakeProject): void {
  if (project.state !== 'open') throw new IntakeConflictError(`project_${project.state}`);
}

/** An uploaded file with what was announced of its bytes. */
export interface SourceFile {
  id: string;
  projectId: string;
  fileId: string;
  size: number;
  state: IntakeSource['state'];
  /** SHA-256 hex; null when the row of the file is gone. */
  sha256: string | null;
}

/** A source of the project; one of any other project is as unknown as none. */
export async function sourceOfProject(
  tx: SqlRunner & { tenantId: string },
  projectId: string,
  sourceId: string,
): Promise<SourceFile> {
  const [row] = await tx.query<Row & SourceFile>(
    `select s.id::text as id, s.project_id::text as "projectId", s.file_id::text as "fileId",
            s.size::float8 as size, s.state, f.sha256
       from tenant.intake_sources s
       left join tenant.file_objects f on f.tenant_id = s.tenant_id and f.id = s.file_id
      where s.tenant_id = $1::uuid and s.id = $2::uuid and s.project_id = $3::uuid`,
    [tx.tenantId, idOf(sourceId), projectId],
  );
  if (!row) throw new NotFoundError();
  return row;
}

/**
 * The next uploaded file of the project to read, the oldest first; `goOn`, the one a run is in the
 * middle of, before all others: a file that was announced earlier may have come in meanwhile.
 */
export async function nextSource(
  db: TenantDb,
  projectId: string,
  goOn: string | null,
): Promise<(SourceFile & { name: string }) | undefined> {
  const [row] = await db.read((tx) =>
    tx.query<Row & SourceFile & { name: string }>(
      `select s.id::text as id, s.project_id::text as "projectId", s.file_id::text as "fileId",
              s.size::float8 as size, s.state, f.sha256, s.name
         from tenant.intake_sources s
         left join tenant.file_objects f on f.tenant_id = s.tenant_id and f.id = s.file_id
        where s.tenant_id = $1::uuid and s.project_id = $2::uuid and s.state = 'uploaded'
        order by coalesce(s.id = $3::uuid, false) desc, s.created_at, s.id limit 1`,
      [tx.tenantId, projectId, goOn],
    ),
  );
  return row;
}

async function runOfProject(
  tx: SqlRunner & { tenantId: string },
  projectId: string,
  runId: string,
  lock: '' | 'for update',
): Promise<IntakeRun> {
  const [row] = await tx.query<RunRow>(
    `select ${RUN_COLUMNS} from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid and project_id = $3::uuid ${lock}`,
    [tx.tenantId, idOf(runId), projectId],
  );
  if (!row) throw new NotFoundError();
  return runOf(row);
}

/** A run of a project `userId` made; a run of any other project is as unknown as none. */
export async function ownRun(
  db: TenantDb,
  userId: string,
  projectId: string,
  runId: string,
): Promise<IntakeRun> {
  const project = await ownProject(db, userId, projectId);
  return db.read((tx) => runOfProject(tx, project.id, runId, ''));
}

// ---------- changes inside a transaction ----------

/** Moves `touched_at`, from which the 30 days of the raw data count (C20); locks the project. */
export async function touch(tx: TenantWriteTx, projectId: string): Promise<void> {
  const rows = await tx.query(
    `update tenant.intake_projects set touched_at = now()
      where tenant_id = $1::uuid and id = $2::uuid returning 1`,
    [tx.tenantId, projectId],
  );
  if (rows.length === 0) throw new NotFoundError();
}

/** The run of the project that is queued, running or paused; at most one is. */
export async function activeRunOf(
  tx: TenantReadTx | TenantWriteTx,
  projectId: string,
): Promise<IntakeRun | null> {
  const [row] = await tx.query<RunRow>(
    `select ${RUN_COLUMNS} from tenant.intake_runs
      where tenant_id = $1::uuid and project_id = $2::uuid and state in ${ACTIVE_STATES}`,
    [tx.tenantId, projectId],
  );
  return row ? runOf(row) : null;
}

/** `run_active` while a run of the project is queued, running or paused. */
export async function refuseActiveRun(tx: TenantWriteTx, projectId: string): Promise<void> {
  if (await activeRunOf(tx, projectId)) throw new IntakeConflictError('run_active');
}

export interface NewRun {
  projectId: string;
  kind: RunKind;
  /** A load keeps the plan it writes with. */
  plan?: { plan: JsonObject; version: number };
  /** A copy of the project's, so that a later change does not reach records on their way (C7). */
  setsOff?: readonly NoiseKind[];
  leaveOut?: boolean;
  undoesRunId?: string;
}

/**
 * Makes a run in state `queued` and answers its id; `run_active` while another one of the project
 * is queued, running or paused. The caller queues its job and writes `runChanged`.
 */
export async function startIntakeRun(tx: TenantWriteTx, run: NewRun): Promise<string> {
  await touch(tx, run.projectId); // locks the project: of two starts at once the second sees the first
  await refuseActiveRun(tx, run.projectId);
  const id = newId();
  await tx.query(
    `insert into tenant.intake_runs
       (tenant_id, id, project_id, kind, plan, plan_version, sets_off, leave_out, undoes_run_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6::int, $7::text[], $8, $9::uuid)`,
    [
      tx.tenantId,
      id,
      run.projectId,
      run.kind,
      run.plan ? JSON.stringify(run.plan.plan) : null,
      run.plan?.version ?? null,
      [...(run.setsOff ?? [])],
      run.leaveOut ?? false,
      run.undoesRunId ?? null,
    ],
  );
  return id;
}

// What may stand in `cursor`, `progress` and `counts` of a run: a JSON object of ids, numbers,
// codes, a vendor's cursors and marks, and names of tables and columns; never a value of a row or
// a text of a document. No procedure answers `cursor` or `progress`; `RunView` takes of the cursor
// the whole numbers `done` and `total`, and of the progress `replaced`, when a job keeps them there.

/**
 * Writes one of the two states of an active run and moves `progress_at` and `touched_at`; the run
 * moves, so the sweep's question whether it still does (`asked_at`) is answered. A value over `RUN_STATE_MAX_BYTES` is refused, measured as the table's check does: the text of a `jsonb`
 * has other spaces and numbers than `JSON.stringify` gives.
 */
async function saveState(
  tx: TenantWriteTx,
  column: 'cursor' | 'progress',
  run: { projectId: string; runId: string },
  value: JsonObject,
): Promise<void> {
  await touch(tx, run.projectId);
  const [saved] = await tx.query<{ bytes: number; written: number }>(
    `with given as (select $4::jsonb as value),
          measured as (select octet_length(value::text) as bytes from given),
          written as (
            update tenant.intake_runs r
               set ${column} = given.value, progress_at = now(), asked_at = null
              from given, measured
             where r.tenant_id = $1::uuid and r.id = $2::uuid and r.project_id = $3::uuid
               and r.state in ${ACTIVE_STATES} and measured.bytes <= $5::int
            returning 1)
     select bytes, (select count(*)::int from written) as written from measured`,
    [tx.tenantId, run.runId, run.projectId, JSON.stringify(value), RUN_STATE_MAX_BYTES],
  );
  if (!saved || saved.bytes > RUN_STATE_MAX_BYTES) {
    throw new ValidationError([{ path: column, code: 'too_large' }]);
  }
  // The caller's rows of the same transaction go too: nothing is written for a run that is over.
  if (saved.written === 0) throw new IntakeConflictError('run_ended');
}

/** Saves how far the reading of a source has come. */
export const saveProgress = (
  tx: TenantWriteTx,
  run: { projectId: string; runId: string; progress: JsonObject },
): Promise<void> => saveState(tx, 'progress', run, run.progress);

/** What `saveProgress` wrote last, for a caller that holds the project and changes a part of it. */
export async function progressOf(tx: TenantWriteTx, runId: string): Promise<JsonObject> {
  const [run] = await tx.query<{ progress: JsonObject }>(
    'select progress from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
    [tx.tenantId, runId],
  );
  if (!run) throw new NotFoundError();
  return run.progress;
}

/** What the run has replaced so far. */
export const replacedIn = (progress: JsonObject): StoredReplaced =>
  (progress.replaced as StoredReplaced | undefined) ?? { tables: [], more: [] };

/** `progress` with `rowsAfter` of the tables with these numbers, where they replaced one. */
export function withRowsAfter(
  progress: JsonObject,
  objectNos: readonly number[],
  rowsAfter: number,
): JsonObject {
  if (progress.replaced === undefined) return progress;
  const { tables, more } = replacedIn(progress);
  const replaced = {
    tables: tables.map((t) => (objectNos.includes(t.objectNo) ? { ...t, rowsAfter } : t)),
    more,
  };
  return { ...progress, replaced };
}

/** Saves where a run of the core goes on. */
export const saveCursor = (
  tx: TenantWriteTx,
  run: { projectId: string; runId: string; cursor: JsonObject },
): Promise<void> => saveState(tx, 'cursor', run, run.cursor);

/**
 * Marks everything that is staged in the workspace as out of date: every table `stale`, so that
 * nothing previews or loads it and the next sweep deletes its rows, and no preview counts any more.
 * For the erasure of one person (T12I): staged rows hold that person's data too. Files and what a
 * connected source says about itself are not touched.
 */
export async function markStagingStale(tx: TenantWriteTx): Promise<void> {
  // The projects first, as every writer of the intake, and always in the same order.
  await tx.query(
    'select 1 from tenant.intake_projects where tenant_id = $1::uuid order by id for update',
    [tx.tenantId],
  );
  await tx.query(
    `update tenant.intake_objects set state = 'stale'
      where tenant_id = $1::uuid and state <> 'stale'`,
    [tx.tenantId],
  );
  await tx.query(
    `update tenant.intake_projects set preview_run_id = null
      where tenant_id = $1::uuid and preview_run_id is not null`,
    [tx.tenantId],
  );
}

/**
 * Locks the project for a change of what is staged in it, before anything of its staging is read:
 * no preview counts any more and `touched_at` moves. `run_ended` unless a run of the project is
 * active, `runId` when it is given; a run of any other project is as unknown as none.
 */
export async function touchStaging(
  tx: TenantWriteTx,
  projectId: string,
  runId?: string,
): Promise<void> {
  const id = idOf(projectId);
  const rows = await tx.query(
    `update tenant.intake_projects set touched_at = now(), preview_run_id = null
      where tenant_id = $1::uuid and id = $2::uuid returning 1`,
    [tx.tenantId, id],
  );
  if (rows.length === 0) throw new NotFoundError();
  const run =
    runId === undefined ? await activeRunOf(tx, id) : await runOfProject(tx, id, runId, '');
  if (!run || !isActive(run.state)) throw new IntakeConflictError('run_ended');
}

/** For each table, what tells its rows apart below the project or the run: `deleteRows` goes by it. */
const ORDER = {
  intake_source_info: ['kind', 'object', 'seq'],
  intake_rows: ['object_no', 'row_no'],
  intake_keys: ['object_no', 'column_no', 'key_hash', 'row_no'],
  intake_objects: ['object_no'],
  intake_links: ['source_object', 'source_key'],
  intake_writes: ['seq', 'command_id'],
  intake_runs: ['id'],
  intake_projects: ['id'],
} as const;
export type SweptTable = keyof typeof ORDER;

/**
 * Deletes at most `limit` rows of `table` that `where` selects (over `t`; its parameters from `$3`)
 * and answers how many. In the order of the key, up to the last row that fits, so each row is
 * compared with that one row only. By a list of addresses, as `workflows-cleanup.ts` does with
 * fewer rows, each row may be compared with the whole list: the planner does that when it takes the
 * workspace for one with hardly any rows, and 20,000 of 250,000 then run past the limit of a
 * transaction (`test/intake/sweep.slow.test.ts`).
 */
export async function deleteRows(
  tx: TenantWriteTx,
  table: SweptTable,
  where: string,
  params: unknown[],
  limit: number,
): Promise<number> {
  if (limit <= 0) return 0;
  const key = (row: string) => ORDER[table].map((column) => `${row}.${column}`).join(', ');
  const [gone] = await tx.query<{ n: number }>(
    `with last as materialized (
       select ${key('t')} from tenant.${table} t
        where t.tenant_id = $1::uuid and ${where}
        order by ${key('t')} offset $2::int - 1 limit 1),
     gone as (
       delete from tenant.${table} t
        where t.tenant_id = $1::uuid and ${where}
          and not exists (select 1 from last where (${key('t')}) > (${key('last')}))
        returning 1)
     select count(*)::int as n from gone`,
    [tx.tenantId, limit, ...params],
  );
  return gone?.n ?? 0;
}

// ---------- a run at its job ----------

/** A run its job works on, with what only the job reads: the two states it goes on from. */
export interface RunAtWork {
  run: IntakeRun;
  project: IntakeProject;
  cursor: JsonObject;
  progress: JsonObject;
}

/**
 * The run `runId` names, when it is one of this tenant and of `kind` that waits for its job or is
 * at work; null for every other id, a malformed one too.
 */
export async function runAtWork(
  db: TenantDb,
  runId: unknown,
  kind: RunKind,
): Promise<RunAtWork | null> {
  if (typeof runId !== 'string' || !UUID.test(runId)) return null;
  return db.read(async (tx) => {
    const [row] = await tx.query<RunRow & { cursor: JsonObject; progress: JsonObject }>(
      `select ${RUN_COLUMNS}, cursor, progress from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid and kind = $3
          and state in ('queued', 'running')`,
      [tx.tenantId, runId, kind],
    );
    if (!row) return null;
    const [project] = await tx.query<ProjectRow>(
      `select ${PROJECT_COLUMNS} from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, row.project_id],
    );
    if (!project) return null;
    return {
      run: runOf(row),
      project: projectOf(project),
      cursor: row.cursor,
      progress: row.progress,
    };
  });
}

/** Where a job brings its run; `running` also says that it is still at work. */
export type RunMove =
  | { state: 'running' | 'done' | 'cancelled' }
  | { state: 'paused' | 'failed'; code: string; tooWide?: TooWide };

/**
 * Writes where the job of a run has brought it, with `progress_at`, and answers the run. Only a
 * run that is queued or running moves, else `run_ended` and nothing of the transaction is
 * written. A cancel wins: a run somebody asked to end becomes `cancelled` whatever else would have
 * ended or paused it.
 */
export async function moveRun(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
  to: RunMove,
): Promise<IntakeRun> {
  await touch(tx, run.projectId);
  const now = await runOfProject(tx, run.projectId, run.runId, 'for update');
  if (now.state !== 'queued' && now.state !== 'running') throw new IntakeConflictError('run_ended');
  const move: RunMove = now.cancelRequested && to.state !== 'running' ? { state: 'cancelled' } : to;
  const [row] = await tx.query<RunRow>(
    `update tenant.intake_runs
        set state = $3, error_code = $4, progress_at = now(), asked_at = null,
            started_at = case when $5 then coalesce(started_at, now()) else started_at end,
            finished_at = case when $6 then now() end,
            counts = case when $6 then ${COUNTS_AT_END} || $7::jsonb else counts end
      where tenant_id = $1::uuid and id = $2::uuid
      returning ${RUN_COLUMNS}`,
    [
      tx.tenantId,
      now.id,
      move.state,
      'code' in move ? move.code : null,
      move.state === 'running',
      !isActive(move.state),
      JSON.stringify('tooWide' in move ? { tooWide: move.tooWide } : {}),
    ],
  );
  return runOf(row as RunRow);
}

/**
 * What `asked_at` of a run holds once its event was dropped because the account was not open: no time
 * at which the sweep asked, so the run is due at once and is not ended for having been asked.
 */
export const EVENT_DROPPED = `'epoch'::timestamptz`;

/**
 * Notes on a queued or running run that its event was dropped, and answers its state; else
 * `run_ended`. No use of the project and no progress: neither `touched_at` nor `progress_at` moves.
 */
export async function noteEventDropped(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
): Promise<RunState> {
  await tx.query(
    `select 1 from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, run.projectId],
  );
  const [noted] = await tx.query<{ state: RunState }>(
    `update tenant.intake_runs set asked_at = ${EVENT_DROPPED}
      where tenant_id = $1::uuid and id = $2::uuid and project_id = $3::uuid
        and state in ('queued', 'running')
      returning state`,
    [tx.tenantId, run.runId, run.projectId],
  );
  if (!noted) throw new IntakeConflictError('run_ended');
  return noted.state;
}

// ---------- which row of a source a record is ----------

/** The row of a source a record came from, as the last write of the intake left it. */
export interface RecordLink {
  projectId: string;
  /** The key of the object (the table) the row stands in. */
  sourceObject: string;
  /** The row's id at the source; it may be an e-mail address, so it goes into no log or audit. */
  sourceKey: string;
  /** The record's version after the intake's last write. */
  recordVersion: number;
  /** When the source says the row changed; null for files. */
  sourceChangedAt: Date | null;
  /** The run that wrote it last. */
  runId: string;
}

/**
 * The link of a record, or null when no import made or changed it. More than one row may have become
 * the same record: then the one written last answers, always the same one. It says nothing about who
 * may see the record or the project: for jobs, never for a procedure's answer.
 */
export async function linkOf(
  db: TenantDb,
  typeId: string,
  recordId: string,
): Promise<RecordLink | null> {
  if (!UUID.test(typeId) || !UUID.test(recordId)) return null;
  const [row] = await db.read((tx) =>
    tx.query<{
      project_id: string;
      source_object: string;
      source_key: string;
      record_version: number;
      source_changed_at: Time | null;
      run_id: string;
    }>(
      `select project_id::text as project_id, source_object, source_key, record_version,
              source_changed_at, run_id::text as run_id
         from tenant.intake_links
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        order by record_version desc, project_id desc, source_object, source_key
        limit 1`,
      [tx.tenantId, typeId, recordId],
    ),
  );
  if (!row) return null;
  return {
    projectId: row.project_id,
    sourceObject: row.source_object,
    sourceKey: row.source_key,
    recordVersion: row.record_version,
    sourceChangedAt: row.source_changed_at === null ? null : new Date(row.source_changed_at),
    runId: row.run_id,
  };
}

// ---------- events ----------

export const projectChanged = (projectId: string): OutboxEvent => ({
  topic: 'intake.project.changed',
  payload: { projectId },
});
export const runChanged = (projectId: string, runId: string, state: RunState): OutboxEvent => ({
  topic: 'intake.run.changed',
  payload: { projectId, runId, state },
});

// ---------- what a person gives ----------

const NAME_MAX = 100;

/** The name without white space around it: 1 to 100 characters, none a control character. */
function nameOf(name: string): string {
  const clean = name.trim();
  // Code points, as the check of the table counts.
  const length = [...clean].length;
  if (length < 1 || length > NAME_MAX || /\p{Cc}/u.test(clean)) {
    throw new ValidationError([{ path: 'name', code: 'invalid_name' }]);
  }
  return clean;
}

/** `given` merged into `present`; a member that is absent or undefined keeps its value. */
function mergedOptions(present: ProjectOptions, given: OptionsInput): ProjectOptions {
  const issues: { path: string; code: string }[] = [];
  const check = (key: keyof ProjectOptions, ok: boolean, code = 'invalid') => {
    if (!ok) issues.push({ path: `options.${key}`, code });
  };
  const { defaultCountry, defaultCurrency, zone, setsOff } = given;
  if (defaultCountry !== undefined) check('defaultCountry', /^[A-Z]{2}$/.test(defaultCountry));
  if (defaultCurrency !== undefined) check('defaultCurrency', isCurrency(defaultCurrency));
  if (zone !== undefined) check('zone', isTimeZone(zone));
  if (setsOff !== undefined) {
    check('setsOff', new Set(setsOff).size === setsOff.length, 'repeated');
  }
  if (issues.length > 0) throw new ValidationError(issues);
  const named = Object.entries(given).filter(([, value]) => value !== undefined);
  return { ...present, ...(Object.fromEntries(named) as Partial<ProjectOptions>) };
}

/** Whether a preview made with `before` says nothing about `after`: any option but `setsOff`. */
const previewIsStale = (before: ProjectOptions, after: ProjectOptions): boolean =>
  (['defaultCountry', 'defaultCurrency', 'zone', 'onChangedHere'] as const).some(
    (key) => before[key] !== after[key],
  );

// ---------- what the procedures do ----------

/** The parts of a `commitChange` that are the same for every write of the intake's procedures. */
export const change = (
  actor: Actor,
  action: string,
  kind: 'project' | 'run' | 'source' | 'file',
  id: string,
) => ({
  actor,
  action: `intake.${action}`,
  object: { kind: `intake_${kind}`, id },
  validate: async () => {},
});

/** Makes a project of `userId` and answers its id; refused at the workspace's open projects. */
export async function createProject(
  db: TenantDb,
  actor: Actor,
  input: {
    userId: string;
    name: string;
    options?: OptionsInput | undefined;
    /** The workspace's resolved limits. */
    limits: Readonly<Record<string, number>>;
  },
): Promise<string> {
  const name = nameOf(input.name);
  const options = mergedOptions(withDefaults({}), input.options ?? {});
  const limits: IntakeLimits = intakeLimitsOf(input.limits);
  const id = newId();
  return commitChange(db, {
    ...change(actor, 'project.create', 'project', id),
    authorize: async () => {},
    apply: async (tx) => {
      // One create of a workspace at a time, so that two at once cannot both be the last allowed.
      await tx.query(
        `select pg_advisory_xact_lock(hashtextextended('tenant.intake_projects:' || $1, 0))`,
        [tx.tenantId],
      );
      const [open] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.intake_projects
          where tenant_id = $1::uuid and state = 'open'`,
        [tx.tenantId],
      );
      if ((open?.n ?? 0) >= limits.projects) {
        throw new ValidationError([{ path: 'projects', code: 'too_many_projects' }]);
      }
      await tx.query(
        `insert into tenant.intake_projects
           (tenant_id, id, name, owner_user_id, source_kind, options)
         values ($1::uuid, $2::uuid, $3, $4::uuid, 'files', $5::jsonb)`,
        [tx.tenantId, id, name, input.userId, JSON.stringify(options)],
      );
      return id;
    },
    audit: () => ({ projectId: id }),
    events: () => [projectChanged(id)],
  });
}

/** Renames a project, sets options or closes it. */
export async function updateProject(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
  given: { name?: string | undefined; options?: OptionsInput | undefined; close: boolean },
): Promise<void> {
  const seen = await ownProject(db, userId, projectId);
  const name = given.name === undefined ? undefined : nameOf(given.name);
  const parts = [
    ...(name === undefined ? [] : ['name']),
    ...(given.options === undefined ? [] : ['options']),
    ...(given.close ? ['state'] : []),
  ];
  if (parts.length === 0) return;
  await commitChange(db, {
    ...change(actor, 'project.update', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.id);
      const options = mergedOptions(project.options, given.options ?? {});
      // A closed project may still be renamed; one on its way out is not brought back.
      if (project.state === 'removing') throw new IntakeConflictError('project_removing');
      if (given.options !== undefined || given.close) await refuseActiveRun(tx, project.id);
      await tx.query(
        `update tenant.intake_projects
            set name = $3, options = $4::jsonb, state = $5, touched_at = now(),
                preview_run_id = case when $6 then null else preview_run_id end
          where tenant_id = $1::uuid and id = $2::uuid`,
        [
          tx.tenantId,
          project.id,
          name ?? project.name,
          JSON.stringify(options),
          given.close ? 'closed' : project.state,
          previewIsStale(project.options, options),
        ],
      );
    },
    audit: () => ({ projectId: seen.id, changed: parts }),
    events: () => [projectChanged(seen.id)],
  });
}

/** Sets a project to `removing` and queues the sweep that clears it away. */
export async function removeProject(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
): Promise<void> {
  const seen = await ownProject(db, userId, projectId);
  if (seen.state === 'removing') return;
  await commitChange(db, {
    ...change(actor, 'project.remove', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.id);
      await refuseActiveRun(tx, project.id);
      await tx.query(
        `update tenant.intake_projects set state = 'removing', touched_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, project.id],
      );
      return project;
    },
    // The plan's last version: no plan is saved from here on, and the sweep deletes the row. A tenant
    // restore that brings the project back reads it here (`REMOVALS`, docs/DECISIONS.md KR3-18).
    audit: ({ planVersion }) => ({ projectId: seen.id, version: planVersion }),
    events: () => [projectChanged(seen.id), jobEvent(SWEEP_JOB, { projectId: seen.id })],
  });
}

/**
 * Starts to read the source of a project and answers the run. A paused collect goes on as the
 * same run, from where it stands; any other active run is `run_active`. A project of files needs one that is
 * uploaded and not read yet, else `nothing_to_collect`.
 */
export async function startCollect(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
): Promise<string> {
  const seen = await ownProject(db, userId, projectId);
  const { runId } = await commitChange(db, {
    ...change(actor, 'collect.start', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.id);
      refuseUnlessOpen(project);
      const active = await activeRunOf(tx, project.id);
      if (active?.kind === 'collect' && active.state === 'paused') {
        await touch(tx, project.id);
        // A pause may last for weeks: from here on it counts as moving again, else the sweep would
        // take the run for one that is stuck before its job comes to it.
        await tx.query(
          `update tenant.intake_runs
              set state = 'queued', error_code = null, progress_at = now(), asked_at = null
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, active.id],
        );
        return { runId: active.id, resumed: true };
      }
      if (active) throw new IntakeConflictError('run_active');
      if (project.sourceKind === 'files') {
        const uploaded = await tx.query(
          `select 1 from tenant.intake_sources
            where tenant_id = $1::uuid and project_id = $2::uuid and state = 'uploaded' limit 1`,
          [tx.tenantId, project.id],
        );
        if (uploaded.length === 0) throw new IntakeConflictError('nothing_to_collect');
      }
      const id = await startIntakeRun(tx, { projectId: project.id, kind: 'collect' });
      // What was previewed, and what the model was still to be asked about, is of the old rows.
      await tx.query(
        `update tenant.intake_projects
            set preview_run_id = null, plan_to_ask = '[]', plan_checks = '[]'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, project.id],
      );
      return { runId: id, resumed: false };
    },
    audit: (started) => ({ projectId: seen.id, ...started }),
    events: ({ runId }) => [runChanged(seen.id, runId, 'queued'), jobEvent(COLLECT_JOB, { runId })],
  });
  return runId;
}

/** Thrown inside a change that has nothing to write: the proposal `runId` is already on its way. */
class ProposalActive extends Error {
  constructor(readonly runId: string) {
    super('a proposal of the project is active');
  }
}

/**
 * Starts the run in which the rules propose a plan in the place of the version `expectedVersion`,
 * and answers its id. While one is active every call answers that one and writes nothing.
 * `nothing_staged` when the project has no table that can be imported. The plan and what is open
 * stay as they are until the run ends; only what was still to ask and to check about the old plan
 * goes now. What a person settled stays with the plan, until the run puts another one in its place.
 */
export async function startPropose(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
  expectedVersion: number,
): Promise<string> {
  const seen = await ownProject(db, userId, projectId);
  try {
    return await commitChange(db, {
      ...change(actor, 'propose.start', 'project', seen.id),
      authorize: async () => {},
      apply: async (tx) => {
        const project = await ownProjectForUpdate(tx, userId, seen.id);
        const active = await activeRunOf(tx, project.id);
        if (active?.kind === 'propose') throw new ProposalActive(active.id);
        refusePlanChange({ project, hasActiveRun: active !== null }, expectedVersion);
        if ((await readyTables(tx, project.id)).length === 0) {
          throw new IntakeConflictError('nothing_staged');
        }
        const id = await startIntakeRun(tx, { projectId: project.id, kind: 'propose' });
        await tx.query(
          `update tenant.intake_projects set plan_to_ask = '[]', plan_checks = '[]'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, project.id],
        );
        return id;
      },
      audit: (runId) => ({ projectId: seen.id, runId }),
      events: (runId) => [runChanged(seen.id, runId, 'queued'), jobEvent(PROPOSE_JOB, { runId })],
    });
  } catch (error) {
    if (error instanceof ProposalActive) return error.runId;
    throw error;
  }
}

/**
 * Stops a run. A queued or running one is asked to end, and its own topic is queued again, so
 * that one whose event was lost ends too; a paused one, or one no job works on, ends here. A run
 * that is over stays as it is.
 */
export async function cancelRun(
  db: TenantDb,
  actor: Actor,
  userId: string,
  projectId: string,
  runId: string,
): Promise<IntakeRun> {
  const seen = await ownRun(db, userId, projectId, runId);
  if (!isActive(seen.state)) return seen;
  const job = RUN_JOBS[seen.kind];
  return commitChange(db, {
    ...change(actor, 'run.cancel', 'run', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.projectId);
      const run = await runOfProject(tx, project.id, seen.id, 'for update');
      // It ended since it was read: the entry and the event tell the state it ended in.
      if (!isActive(run.state)) return run;
      await touch(tx, project.id);
      const ends = run.state === 'paused' || job === undefined;
      const [row] = await tx.query<RunRow>(
        `update tenant.intake_runs
            set cancel_requested = true, state = case when $3 then 'cancelled' else state end,
                finished_at = case when $3 then now() end,
                counts = case when $3 then ${COUNTS_AT_END} else counts end
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${RUN_COLUMNS}`,
        [tx.tenantId, run.id, ends],
      );
      return runOf(row as RunRow);
    },
    audit: (run) => ({ projectId: run.projectId, runId: run.id, state: run.state }),
    events: (run) => [
      runChanged(run.projectId, run.id, run.state),
      ...(isActive(run.state) && job !== undefined ? [jobEvent(job, { runId: run.id })] : []),
    ],
  });
}

// ---------- what the procedures read ----------

export interface IntakeSource {
  id: string;
  name: string;
  size: number;
  state: 'uploading' | 'uploaded' | 'staged' | 'failed';
  errorCode: string | null;
  /** `ReadNotice[]` of the reader. */
  notices: { table?: string; code: string; count?: number; detail?: string }[];
  createdAt: Date;
}
export interface IntakeObject {
  key: string;
  name: string;
  columns: string[];
  rows: number;
  state: 'staging' | 'ready' | 'stale';
}

/** A project with its sources, tables and newest runs. */
export async function getProject(db: TenantDb, userId: string, projectId: string) {
  return db.read(async (tx) => {
    const project = await projectOfOwner(tx, userId, projectId, '');
    const mine = 'where tenant_id = $1::uuid and project_id = $2::uuid';
    const params = [tx.tenantId, project.id];
    const sources = await tx.query<
      Row &
        Omit<IntakeSource, 'createdAt' | 'errorCode'> & { error_code: string | null } & {
          created_at: Time;
        }
    >(
      `select id::text as id, name, size::float8 as size, state, error_code, notices, created_at
         from tenant.intake_sources ${mine} order by created_at, id`,
      params,
    );
    const objects = await tx.query<Row & IntakeObject>(
      `select object_key as key, name, columns, rows, state
         from tenant.intake_objects ${mine} order by object_no`,
      params,
    );
    const runs = await tx.query<RunRow>(
      `select ${RUN_COLUMNS} from tenant.intake_runs ${mine}
        order by created_at desc, id desc limit ${RUNS_SHOWN}`,
      params,
    );
    return {
      project,
      sources: sources.map(
        ({ error_code, created_at, ...source }): IntakeSource => ({
          ...source,
          errorCode: error_code,
          createdAt: new Date(created_at),
        }),
      ),
      objects: objects as IntakeObject[],
      runs: runs.map(runOf),
    };
  });
}

/** The most characters of a cell `getTable` answers: 20 rows of long texts are no answer to send. */
export const SHOWN_CELL_MAX = 500;

/**
 * A `ready` table of a project of `userId`: its columns, what each of them holds, and its first
 * `rows` rows, each with a cell for every column.
 */
export async function getTable(
  db: TenantDb,
  userId: string,
  projectId: string,
  objectKey: string,
  rows: number,
): Promise<{ columns: string[]; profiles: ColumnProfile[]; rows: Cell[][] }> {
  return db.read(async (tx) => {
    const project = await projectOfOwner(tx, userId, projectId, '');
    // No key holds a NUL, and the database takes no text with one.
    if (objectKey.includes('\0')) throw new NotFoundError();
    const [object] = await tx.query<{
      no: number;
      columns: string[];
      profiles: ColumnProfile[];
      state: IntakeObject['state'];
    }>(
      `select object_no as no, columns, profiles, state from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3`,
      [tx.tenantId, project.id, objectKey],
    );
    if (!object) throw new NotFoundError();
    const { no, columns, profiles, state } = object;
    if (state !== 'ready') throw new IntakeConflictError(`object_${state}`);
    const first = await tx.query<{ cells: Cell[] }>(
      `select (select coalesce(jsonb_agg(left(c.cell, $5::int) order by c.n), '[]')
                 from jsonb_array_elements_text(r.cells) with ordinality as c(cell, n)) as cells
         from tenant.intake_rows r
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = $3::int
        order by r.row_no limit $4::int`,
      [tx.tenantId, project.id, no, rows, SHOWN_CELL_MAX],
    );
    return {
      columns,
      profiles,
      rows: first.map(({ cells }) => columns.map((_, i) => cells[i] ?? null)),
    };
  });
}

/** A run in the list of projects. */
export interface RunBrief {
  id: string;
  kind: RunKind;
  state: RunState;
  errorCode: string | null;
  createdAt: string;
  finishedAt: string | null;
}
export interface ProjectListed {
  id: string;
  name: string;
  state: ProjectState;
  createdAt: Date;
  touchedAt: Date;
  activeRun: RunBrief | null;
  lastRun: RunBrief | null;
}

const BRIEF_COLUMNS = 'id, kind, state, error_code, created_at, finished_at';
/** `r` as a JSON object in the form of `RunBrief`, its times still the database's. */
const briefJson = (r: string) => `case when ${r}.id is not null then jsonb_build_object(
    'id', ${r}.id, 'kind', ${r}.kind, 'state', ${r}.state, 'errorCode', ${r}.error_code,
    'createdAt', ${r}.created_at, 'finishedAt', ${r}.finished_at) end`;

const briefOf = (run: RunBrief | null): RunBrief | null =>
  run && {
    ...run,
    createdAt: new Date(run.createdAt).toISOString(),
    finishedAt: run.finishedAt === null ? null : new Date(run.finishedAt).toISOString(),
  };

/** Where a page ended: `touched_at` in whole microseconds, as the database keeps it, and the id. */
const POSITION = /^(\d{1,16})\.([0-9a-f-]{36})$/;

function positionOf(cursor: string): { at: string; id: string } {
  const [, at, id] = POSITION.exec(Buffer.from(cursor, 'base64url').toString('latin1')) ?? [];
  if (at === undefined || id === undefined || !UUID.test(id)) {
    throw new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);
  }
  return { at, id };
}

/** The projects `userId` made, the last touched first, without those being removed. */
export async function listProjects(
  db: TenantDb,
  userId: string,
  page: { cursor?: string | undefined; limit: number },
): Promise<{ projects: ProjectListed[]; nextCursor: string | null }> {
  const after = page.cursor === undefined ? null : positionOf(page.cursor);
  const run = (which: string) => `lateral (
    select ${BRIEF_COLUMNS} from tenant.intake_runs r
     where r.tenant_id = p.tenant_id and r.project_id = p.id and r.state ${which} ${ACTIVE_STATES}
     order by r.created_at desc, r.id desc limit 1)`;
  const rows = await db.read((tx) =>
    tx.query<{
      id: string;
      name: string;
      state: ProjectState;
      created_at: Time;
      touched_at: Time;
      touched_us: string;
      active_run: RunBrief | null;
      last_run: RunBrief | null;
    }>(
      `select p.id::text as id, p.name, p.state, p.created_at, p.touched_at,
              (extract(epoch from p.touched_at) * 1000000)::bigint::text as touched_us,
              ${briefJson('active')} as active_run, ${briefJson('ended')} as last_run
         from tenant.intake_projects p
         left join ${run('in')} active on true
         left join ${run('not in')} ended on true
        where p.tenant_id = $1::uuid and p.owner_user_id = $2::uuid and p.state <> 'removing'
          and ($3::bigint is null or (p.touched_at, p.id) <
               (timestamptz 'epoch' + $3::bigint * interval '1 microsecond', $4::uuid))
        order by p.touched_at desc, p.id desc
        limit $5::int`,
      [tx.tenantId, userId, after?.at ?? null, after?.id ?? null, page.limit + 1],
    ),
  );
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  return {
    projects: shown.map((row) => ({
      id: row.id,
      name: row.name,
      state: row.state,
      createdAt: new Date(row.created_at),
      touchedAt: new Date(row.touched_at),
      activeRun: briefOf(row.active_run),
      lastRun: briefOf(row.last_run),
    })),
    nextCursor:
      rows.length > shown.length && last
        ? Buffer.from(`${last.touched_us}.${last.id}`, 'latin1').toString('base64url')
        : null,
  };
}

// ---------- the plan (sections 4.3 and 5.2) ----------

/**
 * A column of the plan a person should look at. `signs`: no cell proves the decimal or group sign of
 * the number; `unread`: none of the first filled cells gives a value as the column is read now.
 */
export type PlanCheck = { table: string; column: string; code: 'signs' | 'unread' };

/** A table of the plan (`column` null) or one of its columns. */
export type PlanPart = { table: string; column: string | null };
/** A part of the plan a person settled: the id of the user, and when, in UTC. It holds no cell. */
export type PlanSettled = PlanPart & { by: string; at: string };

/** The plan of a project with what it is held against. */
export interface PlanState {
  project: IntakeProject;
  /** As it was saved; null before the first. */
  plan: IntakePlan | null;
  /** What the proposal left open and nobody has settled since. */
  open: OpenItem[];
  /** What the model was not asked about yet, in a form only its own side knows; `[]`: done. */
  toAsk: Json[];
  /** The columns whose field the model made and no cell proves, until a person has looked. */
  checks: PlanCheck[];
  /** What a person settled: no turn of the model changes it. */
  settled: PlanSettled[];
  hasActiveRun: boolean;
  /** The tables that can be imported, in the order they were found. */
  ready: { key: string; columns: string[] }[];
}

type PlanRow = {
  plan: IntakePlan | null;
  open: OpenItem[];
  to_ask: Json[];
  checks: PlanCheck[];
  settled: PlanSettled[];
};
const PLAN_COLUMNS = `plan, plan_open as open, plan_to_ask as to_ask, plan_checks as checks,
  plan_settled as settled`;

/** The formats by which `plan` reads the column as a date. */
const dateFormats = (plan: IntakePlan | null, table: string, column: string): string[] =>
  fieldsOf(plan, table).flatMap(({ from, transform }) =>
    'format' in transform && readsColumn(from, column) ? [transform.format] : [],
  );
const fieldsOf = (plan: IntakePlan | null, table: string): PlanField[] =>
  plan?.objects.find(({ source }) => source === table)?.fields ?? [];
const readsColumn = (from: PlanField['from'], column: string): boolean =>
  'column' in from ? from.column === column : 'columns' in from && from.columns.includes(column);

/**
 * Of what was open, what `plan` leaves open, when it takes the place of `before`:
 * - a table without a type, until the plan has the table;
 * - a column without a place, until the plan uses it in its table;
 * - the order of day and month, as long as the plan reads the column by the format it had.
 * A question about a table or column that cannot be imported now is none: no plan could settle it,
 * since one that names such a table is refused. `tables` are the `ready` ones: a table whose file was
 * removed stays in the project as `stale`.
 */
export function stillOpen(
  open: readonly OpenItem[],
  plan: IntakePlan | null,
  before: IntakePlan | null,
  tables: readonly { key: string; columns: readonly string[] }[],
): OpenItem[] {
  const columnsOf = new Map(tables.map(({ key, columns }) => [key, new Set(columns)]));
  return open.filter((item) => {
    const { table } = item;
    const columns = columnsOf.get(table);
    if (!columns) return false;
    if (item.kind === 'type_unknown') {
      return !plan?.objects.some(({ source }) => source === table);
    }
    const { column } = item;
    if (!columns.has(column)) return false;
    if (item.kind === 'date_order') {
      const had = dateFormats(before, table, column);
      return dateFormats(plan, table, column).some((format) => had.includes(format));
    }
    const sourceId = plan?.objects.find(({ source }) => source === table)?.sourceId;
    return !(
      sourceId === column ||
      fieldsOf(plan, table).some(
        ({ from, transform }) =>
          readsColumn(from, column) ||
          (transform.kind === 'money' &&
            'column' in transform.currency &&
            transform.currency.column === column),
      )
    );
  });
}

/** A column of a table, as a person or the model's side names it. */
export interface ColumnAt {
  table: string;
  column: string;
}
const partId = ({ table, column }: PlanPart) => JSON.stringify([table, column]);
/** Whether a part is one of `parts`: both may be thousands. */
export function amongOf(parts: readonly PlanPart[]): (one: PlanPart) => boolean {
  const ids = new Set(parts.map(partId));
  return (one) => ids.has(partId(one));
}

/** What `plan` makes of a column: the type of its table and every field that reads it. */
function useOf(plan: IntakePlan | null, { table, column }: ColumnAt) {
  const target = plan?.objects.find(({ source }) => source === table)?.target;
  if (target === undefined) return null;
  const fields = fieldsOf(plan, table).filter(({ from }) => readsColumn(from, column));
  if (fields.length === 0) return null;
  // The label of a new type is no matter of its columns.
  return { target: 'newType' in target ? { newType: target.newType.key } : target, fields };
}

/**
 * Of the columns to look at those that stay when `plan` takes the place of `before`: the plan makes
 * of them what it did, and nobody said that they were looked at (`checked`). `added` are new ones.
 */
export function stillToCheck(
  checks: readonly PlanCheck[],
  plan: IntakePlan | null,
  before: IntakePlan | null,
  {
    checked = [],
    added = [],
  }: { checked?: readonly PlanPart[]; added?: readonly PlanCheck[] } = {},
): PlanCheck[] {
  const isSettled = amongOf([...checked, ...added]);
  const stay = checks.filter((check) => {
    if (isSettled(check)) return false;
    const use = useOf(plan, check);
    return use !== null && isDeepStrictEqual(use, useOf(before, check));
  });
  return [...stay, ...added.filter((check) => useOf(plan, check) !== null)];
}

// ---------- what a person settled ----------

/** The type a table becomes; the label of a new one is no matter of its columns. */
export const typeOf = ({ target }: PlanObject) =>
  'newType' in target ? { newType: target.newType.key } : target;

/** The column a field takes the currency of each row from. */
export const currencyColumn = ({ transform }: PlanField): string | undefined =>
  transform.kind === 'money' && 'column' in transform.currency
    ? transform.currency.column
    : undefined;

/**
 * Says what `plan` makes of a part of it, in a form to be compared; null: nothing. Every member of
 * `planSchema` is in the answer for one part at least, so no change of a plan goes unseen.
 *
 * - Of a column: the type of its table, every field that reads it, whole, whether it is the source's
 *   own id and whether it gives a currency. With a field that refers to a table goes the type of that
 *   table and, where it is found by it, its own id: with others the field leads elsewhere.
 * - Of a table: its type, by what records are matched, and the fields that read no column.
 *
 * A column that a field of another table finds records by is a matter of that field alone: what
 * becomes of the column itself stays the same.
 */
function readerOf(plan: IntakePlan | null): (part: PlanPart) => unknown {
  // As it is stored: a member that is there and undefined is none.
  const { objects } = JSON.parse(JSON.stringify(plan ?? { objects: [] })) as IntakePlan;
  const bySource = new Map(objects.map((object) => [object.source, object]));
  const withLead = (field: PlanField) => {
    if (field.transform.kind !== 'reference') return { field };
    const to = bySource.get(field.transform.object);
    const byId = field.transform.by === 'sourceId';
    return { field, to: to && { type: typeOf(to), ...(byId && { id: to.sourceId }) } };
  };
  return ({ table, column }) => {
    const object = bySource.get(table);
    if (object === undefined) return null;
    const { fields, sourceId, target, match } = object;
    // Sets: the order of the fields means nothing.
    if (column === null) {
      const constants = fields.filter(({ from }) => 'constant' in from);
      return { target, match, constants: new Set(constants.map(withLead)) };
    }
    const own = fields.filter(({ from }) => readsColumn(from, column));
    const isId = sourceId === column;
    const isCurrency = fields.some((field) => currencyColumn(field) === column);
    if (own.length === 0 && !isId && !isCurrency) return null;
    return { type: typeOf(object), isId, isCurrency, fields: new Set(own.map(withLead)) };
  };
}

/** Those of `parts` of which `plan` makes something else than `before` does. */
export function changedParts<P extends PlanPart>(
  parts: readonly P[],
  plan: IntakePlan | null,
  before: IntakePlan | null,
): P[] {
  const now = readerOf(plan);
  const was = readerOf(before);
  return parts.filter((part) => !isDeepStrictEqual(now(part), was(part)));
}

/**
 * Whether a column only lost its place because its table became another type: it filled a field or gave
 * the currency of one, does neither now, and was not made the own id instead. Who corrects a type has
 * left none of these out on purpose, and what they settled of them was about the old type.
 */
function freedByType(plan: IntakePlan, before: IntakePlan | null): (one: PlanPart) => boolean {
  const was = new Map(before?.objects.map((object) => [object.source, object]));
  const now = new Map(plan.objects.map((object) => [object.source, object]));
  const fills = ({ fields }: PlanObject, column: string) =>
    fields.some((field) => readsColumn(field.from, column) || currencyColumn(field) === column);
  return ({ table, column }) => {
    const [old, made] = [was.get(table), now.get(table)];
    if (column === null || !old || !made) return false;
    if (isDeepStrictEqual(typeOf(old), typeOf(made))) return false;
    const becameId = made.sourceId === column && old.sourceId !== column;
    return fills(old, column) && !fills(made, column) && !becameId;
  };
}

/**
 * Whether a column was settled by the same save as the entry of its table, so by the choice of its type
 * or by leaving the table out, not by itself: `savePlan` stamps all entries of a save with one time.
 */
export function settledWithTable(
  settled: PlanState['settled'],
): (one: PlanState['settled'][number]) => boolean {
  const tables = new Map(settled.flatMap((one) => (one.column === null ? [[one.table, one]] : [])));
  return ({ table, column, by, at }) => {
    const whole = tables.get(table);
    return column !== null && whole?.at === at && whole.by === by;
  };
}

/**
 * What a person settles with a save of `plan` in the place of `before`: what changed, but for the
 * columns a new type of their table freed, and what they looked at: a column, or a table, also one
 * without a type. Only of `tables`, the ones that can be imported now. `isKept`: whether something
 * settled earlier (`settled`) stays so.
 *
 * What they left open for the model (`leaves`) is not settled, nor does it stay so: a turn may change
 * nothing settled, so it could not answer. In a table without a type that is the type, with what this
 * save took out of its columns, or an earlier one that settled them with the table.
 */
function settledNow(
  plan: IntakePlan,
  before: IntakePlan | null,
  checked: readonly PlanPart[],
  tables: PlanState['ready'],
  leaves: readonly OpenItem[],
  settled: PlanState['settled'],
): { now: PlanPart[]; isKept: (one: PlanState['settled'][number]) => boolean } {
  const parts = tables.flatMap(({ key: table, columns }): PlanPart[] => [
    { table, column: null },
    ...columns.map((column) => ({ table, column })),
  ]);
  const isKnown = amongOf(parts);
  const isFreed = freedByType(plan, before);
  const changed = changedParts(parts, plan, before);
  const isChanged = amongOf(changed);
  const isNamed = amongOf(leaves.map(partOf));
  const planned = sourcesOf(plan);
  const typeless = new Set(leaves.map(({ table }) => table).filter((table) => !planned.has(table)));
  const isLeft = (one: PlanPart) =>
    isNamed(one) || (typeless.has(one.table) && (one.column === null || isChanged(one)));
  const isWithTable = settledWithTable(settled);
  const settles = [
    ...changed.filter((part) => !isFreed(part) && !isLeft(part)),
    ...checked.filter((part) => isKnown(part) && !isNamed(part)),
  ];
  // Once each: a header may be repeated, and a changed column may be in `checked` too.
  const now = [...new Map(settles.map((part) => [partId(part), part])).values()];
  const isNow = amongOf(now);
  const isLeftNow = (one: PlanState['settled'][number]) =>
    isLeft(one) || (typeless.has(one.table) && isWithTable(one));
  return { now, isKept: (one) => isKnown(one) && !isFreed(one) && !isLeftNow(one) && !isNow(one) };
}

// ---------- what a person leaves open ----------

const OPEN_KINDS: Readonly<Record<OpenItem['kind'], true>> = {
  type_unknown: true,
  column_unmatched: true,
  reference_unresolved: true,
  date_order: true,
};
/** The table or column a question is about. */
const partOf = (item: OpenItem): PlanPart => ({
  table: item.table,
  column: item.kind === 'type_unknown' ? null : item.column,
});
const openId = (item: OpenItem) => JSON.stringify([item.kind, partId(partOf(item))]);
/** The tables a plan imports. */
const sourcesOf = (plan: IntakePlan | null): ReadonlySet<string> =>
  new Set(plan?.objects.map(({ source }) => source));

/**
 * Says whether a column is a new field nobody settled: its only field in `plan` is a new one, and it has
 * no entry in `settled`, by itself or with a type. The rules make such a field of nearly every column
 * they cannot place, and the model is asked about each, though no question says so (`questionOf`).
 */
function newAndUnsettled(
  plan: IntakePlan | null,
  settled: readonly PlanPart[],
): (one: ColumnAt) => boolean {
  const isSettled = amongOf(settled);
  return ({ table, column }) => {
    const [only, second] = fieldsOf(plan, table).filter(({ from }) => readsColumn(from, column));
    const isNew = only !== undefined && second === undefined && 'newField' in only.to;
    return isNew && !isSettled({ table, column });
  };
}

/**
 * Whether a table still on the list of what the model may be asked (`toAsk`) has such a column. One that
 * cannot be imported now counts for nothing, nor does an entry of another form than `ToAsk`.
 */
function hasNewToAsk(
  toAsk: readonly Json[],
  plan: IntakePlan,
  settled: readonly PlanPart[],
  tables: PlanState['ready'],
): boolean {
  const columnsOf = new Map(tables.map(({ key, columns }) => [key, columns]));
  const isNew = newAndUnsettled(plan, settled);
  return toAsk.some((entry) => {
    const { table, from } = Object(entry) as { table?: unknown; from?: unknown };
    if (typeof table !== 'string' || !Number.isInteger(from)) return false;
    return (columnsOf.get(table) ?? []).some((column) => isNew({ table, column }));
  });
}

/**
 * The questions a person's save leaves open (`given`), each once; refused whole when one of them is
 * none. Each has to be true of `plan`, and either of something the save changes (of a table whose type
 * it changes, every column) or open already (`left`): then the model may try it once more. So it may a
 * new field nobody settled (`isNew`), named as `column_unmatched`, when the save changes nothing of it.
 */
function judgedOpen(
  given: readonly OpenItem[],
  plan: IntakePlan,
  before: IntakePlan | null,
  left: readonly OpenItem[],
  tables: PlanState['ready'],
  isNew: (one: ColumnAt) => boolean,
): OpenItem[] {
  const known = given.filter(({ kind }) => Object.hasOwn(OPEN_KINDS, kind));
  // By the plan alone: an order of day and month is one wherever a date is read.
  const isTrue = new Set(stillOpen(known, plan, plan, tables));
  const isChanged = amongOf(changedParts([...isTrue].map(partOf), plan, before));
  const was = new Map(before?.objects.map((object) => [object.source, typeOf(object)]));
  const now = new Map(plan.objects.map((object) => [object.source, typeOf(object)]));
  const isRetyped = (table: string) => !isDeepStrictEqual(was.get(table), now.get(table));
  const isOpen = new Set(left.map(openId));
  const importable = new Set(tables.map(({ key }) => key));
  const again = known.flatMap((item) =>
    item.kind === 'column_unmatched' && importable.has(item.table) && isNew(item) ? [item] : [],
  );
  const isAgain = new Set<OpenItem>(again);
  for (const item of changedParts(again, plan, before)) isAgain.delete(item);
  const issues = given.flatMap((item, n) => {
    const may =
      isAgain.has(item) ||
      (isTrue.has(item) &&
        (isChanged(partOf(item)) || isRetyped(item.table) || isOpen.has(openId(item))));
    return may ? [] : [{ path: `open.${n}`, code: 'unknown_open' }];
  });
  if (issues.length > 0) throw new ValidationError(issues);
  return [...new Map(given.map((item) => [openId(item), item])).values()].map((item) =>
    item.kind === 'type_unknown'
      ? { kind: item.kind, table: item.table }
      : { kind: item.kind, table: item.table, column: item.column },
  );
}

/**
 * What the model may still be asked (`stored`) after a person's save: the tables of `leaves` from their
 * first column on, those that were listed in their place, and none of `out`. The notes of the calls
 * before stay on the first entry, but for the answer to an order of day and month that is open again.
 *
 * `type` is what lets a table without a type be asked about at all (`candidatesOf`).
 */
function askedAnew(
  stored: readonly Json[],
  plan: IntakePlan,
  leaves: readonly OpenItem[],
  out: ReadonlySet<string>,
  tables: PlanState['ready'],
): Json[] {
  const again = new Set(leaves.map(({ table }) => table));
  if (again.size === 0 && out.size === 0) return [...stored];
  const planned = sourcesOf(plan);
  const anew = (table: string, before?: ToAsk): ToAsk => ({
    table,
    from: 0,
    ...((!planned.has(table) || before?.type === true) && { type: true as const }),
  });
  const entries = stored as unknown as readonly ToAsk[];
  const listed = new Set(entries.map(({ table }) => table));
  const [first, ...others] = [
    ...entries.flatMap((entry): ToAsk[] => {
      if (again.has(entry.table)) return [anew(entry.table, entry)];
      return out.has(entry.table) ? [] : [entry];
    }),
    ...[...again].filter((table) => !listed.has(table)).map((table) => anew(table)),
  ];
  if (first === undefined) return [];

  const columnsOf = new Map(tables.map(({ key, columns }) => [key, columns]));
  const isOpenDate = amongOf(leaves.filter(({ kind }) => kind === 'date_order').map(partOf));
  const { dates = [], ...notes } = entries[0]?.done ?? {};
  const answered = dates.flatMap(({ table, columns }) => {
    const stay = columns.filter(
      (at) => !isOpenDate({ table, column: columnsOf.get(table)?.[at] ?? null }),
    );
    return stay.length > 0 ? [{ table, columns: stay }] : [];
  });
  const done = { ...notes, ...(answered.length > 0 && { dates: answered }) };
  const { done: _, ...own } = first;
  const list = [Object.keys(done).length > 0 ? { ...own, done } : own, ...others];
  return list as unknown as Json[];
}

/**
 * What a person's save leaves to the model. `added`: the questions that join those still open; `leaves`:
 * all the save names that a turn may answer; `toAsk`: the list with their tables, and without those the
 * save takes out or leaves out on purpose (`checked` with `column` null, and no type). `isAgain`: it
 * names a new field nobody settled for another try. That is no question, so it is not in `added`.
 */
function leftByPerson(
  was: PlanRow,
  {
    plan,
    checked,
    leavesOpen,
  }: { plan: IntakePlan; checked: readonly PlanPart[]; leavesOpen: readonly OpenItem[] },
  tables: PlanState['ready'],
): { added: OpenItem[]; leaves: OpenItem[]; toAsk: Json[]; isAgain: boolean } {
  const left = stillOpen(was.open, plan, was.plan, tables);
  const isNew = newAndUnsettled(plan, was.settled);
  const named = judgedOpen(leavesOpen, plan, was.plan, left, tables, isNew);
  const isTry = (item: OpenItem) => item.kind === 'column_unmatched' && isNew(item);
  const isOpen = new Set(left.map(openId));
  const isChecked = amongOf(checked);
  const [had, planned] = [sourcesOf(was.plan), sourcesOf(plan)];
  const typeless = tables.map(({ key }) => key).filter((table) => !planned.has(table));
  const leftOut = new Set(typeless.filter((table) => isChecked({ table, column: null })));
  const leaves = named.filter(
    (item) => !leftOut.has(item.table) && !(item.kind === 'date_order' && isChecked(item)),
  );
  const out = new Set([...leftOut, ...typeless.filter((table) => had.has(table))]);
  return {
    added: named.filter((item) => !isOpen.has(openId(item)) && !isTry(item)),
    leaves,
    toAsk: askedAnew(was.to_ask, plan, leaves, out, tables),
    isAgain: named.some(isTry),
  };
}

// ---------- the tables ----------

/** A table that can be imported, by its size only. */
export interface ReadyTable {
  objectNo: number;
  key: string;
  headers: number;
  rows: number;
  bytes: number;
}

/** The tables `readyTables` answers, for a job that reads them one after the other. */
export const readySizes = (db: TenantDb, projectId: string): Promise<ReadyTable[]> =>
  db.read((tx) =>
    tx.query<ReadyTable & Row>(
      `select object_no as "objectNo", object_key as key, jsonb_array_length(columns) as headers,
              rows, bytes::float8 as bytes
         from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' order by object_no`,
      [tx.tenantId, projectId],
    ),
  );

/**
 * A table as the rules take it, named by its key as a plan names it, with its first `rows` rows;
 * null when it cannot be imported any more. For a job: whose the project is was asked before.
 */
export function readTable(
  db: TenantDb,
  projectId: string,
  objectNo: number,
  rows: number,
): Promise<{ table: SourceTable; profiles: ColumnProfile[] } | null> {
  return db.read(async (tx) => {
    const at = [tx.tenantId, projectId, objectNo];
    const own = 'tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int';
    const [object] = await tx.query<{
      key: string;
      columns: string[];
      profiles: ColumnProfile[];
    }>(
      `select object_key as key, columns, profiles from tenant.intake_objects
        where ${own} and state = 'ready'`,
      at,
    );
    if (!object) return null;
    const first =
      rows === 0
        ? []
        : await tx.query<{ cells: Cell[] }>(
            `select cells from tenant.intake_rows where ${own} order by row_no limit $4::int`,
            [...at, rows],
          );
    const { key: name, columns, profiles } = object;
    return { table: { name, columns, rows: first.map(({ cells }) => cells) }, profiles };
  });
}

/**
 * Every table that can be imported, as the model's side takes it: named by its key, with all of its
 * profiles and, of table number `n` of the answer, the first `rowsOf(sizes)[n]` rows. `rowsOf` knows the
 * average row only, and the first ones may be far larger: so their cells are never more than `bytesMax`
 * in all, and what is too much is taken off the tables with the most bytes.
 */
export async function tablesToAsk(
  db: TenantDb,
  projectId: string,
  rowsOf: RowsOf,
  bytesMax: number,
): Promise<{ table: SourceTable; profiles: ColumnProfile[] }[]> {
  const read = await firstRows(db, projectId, null, rowsOf, bytesMax);
  return read.map(({ table, profiles }) => ({ table, profiles }));
}

/** How many rows to read of each of the tables with these sizes. */
type RowsOf = (sizes: readonly Pick<ReadyTable, 'rows' | 'bytes'>[]) => number[];

/** What one call of `tablesToSuggest` read. */
export interface RowsRead {
  /** The keys of the tables. */
  tables: string[];
  rows: number;
  /** Of the cells, as JSON. */
  bytes: number;
}
/**
 * The same of the tables `keys` alone, those of them that can be imported, for a request about one
 * table (`suggest.ts`). `isWhole`: every row of the table is there. `count` is told what was read.
 */
export async function tablesToSuggest(
  db: TenantDb,
  projectId: string,
  keys: readonly string[],
  rowsOf: RowsOf,
  bytesMax: number,
  count?: (read: RowsRead) => void,
): Promise<{ table: SourceTable; profiles: ColumnProfile[]; isWhole: boolean }[]> {
  const read = await firstRows(db, projectId, keys, rowsOf, bytesMax);
  count?.({
    tables: read.map(({ table }) => table.name),
    rows: read.reduce((sum, { table }) => sum + table.rows.length, 0),
    bytes: read.reduce((sum, { table }) => sum + Buffer.byteLength(JSON.stringify(table.rows)), 0),
  });
  return read.map(({ table, profiles, rows }) => ({
    table,
    profiles,
    isWhole: table.rows.length >= rows,
  }));
}

/** `keys` null: every table. `rows`: how many the table has. */
function firstRows(
  db: TenantDb,
  projectId: string,
  keys: readonly string[] | null,
  rowsOf: RowsOf,
  bytesMax: number,
): Promise<{ table: SourceTable; profiles: ColumnProfile[]; rows: number }[]> {
  return db.read(async (tx) => {
    const at = [tx.tenantId, projectId];
    const objects = await tx.query<{
      no: number;
      key: string;
      columns: string[];
      profiles: ColumnProfile[];
      rows: number;
      bytes: number;
    }>(
      `select object_no as no, object_key as key, columns, profiles, rows, bytes::float8 as bytes
         from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready'
          and ($3::text[] is null or object_key = any($3::text[])) order by object_no`,
      [...at, keys],
    );
    const cells = new Map<number, Cell[][]>(objects.map(({ no }) => [no, []]));
    const read = await tx.query<{ no: number; cells: Cell[] }>(
      `with sized as (
         select w.no, r.row_no, r.size,
                sum(r.size) over (partition by w.no order by r.row_no) as own
           from unnest($3::int[], $4::int[]) as w(no, most)
           cross join lateral (
             select row_no, octet_length(cells::text) as size from tenant.intake_rows
              where tenant_id = $1::uuid and project_id = $2::uuid and object_no = w.no
              order by row_no limit w.most) r),
       summed as (select no, sum(size) over (order by own, no) as upto from sized),
       kept as (
         select no, count(*)::int as most from summed where upto <= $5::float8 group by no)
       select k.no, r.cells
         from kept k
         cross join lateral (
           select row_no, cells from tenant.intake_rows
            where tenant_id = $1::uuid and project_id = $2::uuid and object_no = k.no
            order by row_no limit k.most) r
        order by k.no, r.row_no`,
      [...at, objects.map(({ no }) => no), rowsOf(objects), bytesMax],
    );
    for (const row of read) cells.get(row.no)?.push(row.cells);
    return objects.map(({ no, key: name, columns, profiles, rows }) => ({
      // A row staged before its table grew has fewer cells.
      table: {
        name,
        columns,
        rows: (cells.get(no) ?? []).map((row) => columns.map((_, i) => row[i] ?? null)),
      },
      profiles,
      rows,
    }));
  });
}

/** The tables that can be imported, in the order they were found. */
const readyTables = (
  tx: TenantReadTx | TenantWriteTx,
  projectId: string,
): Promise<{ key: string; columns: string[] }[]> =>
  tx.query(
    `select object_key as key, columns from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' order by object_no`,
    [tx.tenantId, projectId],
  );

const planRowOf = async (tx: TenantReadTx | TenantWriteTx, projectId: string): Promise<PlanRow> => {
  const [row] = await tx.query<PlanRow>(
    `select ${PLAN_COLUMNS} from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, projectId],
  );
  if (!row) throw new NotFoundError();
  return row;
};

/** The plan of a project of `userId`. */
export async function ownPlan(db: TenantDb, userId: string, projectId: string): Promise<PlanState> {
  return db.read(async (tx) => {
    const project = await projectOfOwner(tx, userId, projectId, '');
    const { plan, open, to_ask, checks, settled } = await planRowOf(tx, project.id);
    const ready = await readyTables(tx, project.id);
    return {
      project,
      plan,
      open: stillOpen(open, plan, plan, ready),
      toAsk: to_ask,
      checks,
      settled,
      hasActiveRun: (await activeRunOf(tx, project.id)) !== null,
      ready,
    };
  });
}

/**
 * Whether the rules proposed a plan for the tables as the last collect left them. Until then nobody
 * was asked anything, and the empty `toAsk` of the project says nothing.
 */
export async function isProposed(db: TenantDb, projectId: string): Promise<boolean> {
  const [last] = await db.read((tx) =>
    tx.query<{ kind: RunKind }>(
      `select kind from tenant.intake_runs
        where tenant_id = $1::uuid and project_id = $2::uuid
          and (kind = 'collect' or (kind = 'propose' and state = 'done'))
        order by created_at desc, id desc limit 1`,
      [tx.tenantId, projectId],
    ),
  );
  return last?.kind === 'propose';
}

/**
 * Refuses to put a plan in the place of the one with the version `expectedVersion`: in a project
 * that is not open, while a run is active (`run_active`), and when it is not that version any more
 * (`version`).
 */
export function refusePlanChange(
  { project, hasActiveRun }: Pick<PlanState, 'project' | 'hasActiveRun'>,
  expectedVersion: number,
): void {
  refuseUnlessOpen(project);
  if (hasActiveRun) throw new IntakeConflictError('run_active');
  if (project.planVersion !== expectedVersion) throw new IntakeConflictError('version');
}

/**
 * Refuses what a turn of the model brought when the list it went by (`asked`) is not the project's any
 * more: another turn or a new collect came first, and neither has to move the plan's version.
 */
function refuseOtherList(now: readonly Json[], asked: readonly Json[]): void {
  if (!isDeepStrictEqual(now, asked)) throw new IntakeConflictError('version');
}

/**
 * Saves what is still to ask after a turn of the model that changed nothing of the plan: the plan,
 * its version and a preview stay. Refused as `savePlan` refuses.
 */
export async function saveToAsk(
  db: TenantDb,
  actor: Actor,
  userId: string,
  input: {
    projectId: string;
    expectedVersion: number;
    asked: readonly Json[];
    toAsk: readonly Json[];
  },
): Promise<void> {
  const seen = await ownProject(db, userId, input.projectId);
  await commitChange(db, {
    ...change(actor, 'plan.asked', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.id);
      const hasActiveRun = (await activeRunOf(tx, project.id)) !== null;
      refusePlanChange({ project, hasActiveRun }, input.expectedVersion);
      refuseOtherList((await planRowOf(tx, project.id)).to_ask, input.asked);
      await tx.query(
        `update tenant.intake_projects set plan_to_ask = $3::jsonb, touched_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, project.id, JSON.stringify(input.toAsk)],
      );
    },
    audit: () => ({ projectId: seen.id, planVersion: input.expectedVersion }),
    events: () => [projectChanged(seen.id)],
  });
}

/**
 * Saves a plan and answers its version: only in the place of the version `expectedVersion`, and
 * only into a project of the actor's person (an actor without one, a job, into any of the
 * tenant). **The plan is not judged here**: a caller saves what `checkPlan` found no error in. A
 * preview counts no more.
 *
 * `open`, when it is left out, is what the plan leaves of the questions there were; `toAsk`, when it
 * is left out, stays as it is, and is emptied when nothing is open any more and no table still on it has
 * a new field nobody settled, for the model is asked about those too (`hasNewToAsk`). The save that
 * answers the last open question empties it all the same, as it always did.
 *
 * `checked` are columns a person looked at: they need no look any more, and a guessed order of day and
 * month is agreed to. With `column` null it is a table, whose type is agreed to; one without a type is
 * left out on purpose, and no turn asks about it any more, nor about one the person takes out.
 * `turn` is of a turn of the model: the list it went by, which must still be the project's, and the
 * columns of its answer to look at.
 *
 * `leavesOpen`, of a person's save only: the questions they leave open (`judgedOpen`; `unknown_open`,
 * and nothing is written). They join `open`, none of them is settled, and their tables may be asked
 * about again. Two of them give way to `checked`: an order of day and month that was looked at, and
 * every question of a table that is left out on purpose. A new field nobody settled may be named there
 * too, for another try: it joins nothing, is not settled, and such a save never empties `toAsk`.
 *
 * What a person settled (`plan_settled`): without `turn` and `ends` the save is the person's, and what
 * it changes and `checked` are settled from now on, but no column that only lost its place because the
 * type of its table was corrected. A turn may change nothing of it: the caller puts it
 * back before (`keepSettled` in `plan.ts`), and one that did not is an error of our code. With `ends`
 * nothing is settled any more, for the person asked for a new start.
 *
 * `ends` is the run of a job that proposed the plan: the one run that may be active, and `done` in the
 * same commit. When it is not active any more (`run_ended`) or somebody asked it to end
 * (`run_cancelled`), nothing is written.
 */
export async function savePlan(
  db: TenantDb,
  actor: Actor,
  input: {
    projectId: string;
    expectedVersion: number;
    plan: IntakePlan;
    open?: readonly OpenItem[];
    toAsk?: readonly Json[];
    checked?: readonly PlanPart[];
    leavesOpen?: readonly OpenItem[];
    turn?: { asked: readonly Json[]; checks: readonly PlanCheck[] };
    ends?: { runId: string; commit: <T>(change: Change<T>) => Promise<T> };
  },
): Promise<number> {
  const { plan, expectedVersion, checked = [], turn, ends } = input;
  const userId = actor.userId ?? (await projectOwner(db, input.projectId));
  const seen = await ownProject(db, userId, input.projectId);
  const commit = ends?.commit ?? (<T>(plain: Change<T>) => commitChange(db, plain));
  const { planVersion } = await commit({
    ...change(actor, 'plan.save', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, userId, seen.id);
      const active = await activeRunOf(tx, project.id);
      const hasActiveRun = active !== null && active.id !== ends?.runId;
      refusePlanChange({ project, hasActiveRun }, expectedVersion);
      if (ends) {
        if (active?.cancelRequested) throw new IntakeConflictError('run_cancelled');
        await moveRun(tx, { projectId: project.id, runId: ends.runId }, { state: 'done' });
      }
      const was = await planRowOf(tx, project.id);
      if (turn) refuseOtherList(was.to_ask, turn.asked);
      if (turn && changedParts(was.settled, plan, was.plan).length > 0) {
        throw new Error('savePlan: a turn of the model changes what a person settled');
      }
      const tables = await readyTables(tx, project.id);
      let settled = ends ? [] : was.settled;
      let settles: number | undefined;
      let own: ReturnType<typeof leftByPerson> | undefined;
      if (!turn && !ends && actor.userId !== null) {
        own = leftByPerson(was, { plan, checked, leavesOpen: input.leavesOpen ?? [] }, tables);
        const { now, isKept } = settledNow(
          plan,
          was.plan,
          checked,
          tables,
          own.leaves,
          was.settled,
        );
        const by = { by: actor.userId, at: new Date().toISOString() };
        // An entry of a table that is gone goes too, so the list never outgrows the tables.
        settled = [...was.settled.filter(isKept), ...now.map((part) => ({ ...part, ...by }))];
        settles = now.length;
      }
      const left = input.open ?? stillOpen(was.open, plan, was.plan, tables);
      const isChecked = amongOf(checked);
      const open = [...left, ...(own?.added ?? [])].filter(
        (item) => item.kind !== 'date_order' || !isChecked(item),
      );
      const checks = stillToCheck(was.checks, plan, was.plan, {
        checked,
        ...(turn && { added: turn.checks }),
      });
      const list = own?.toAsk ?? was.to_ask;
      const hadOpen = stillOpen(was.open, was.plan, was.plan, tables).length > 0;
      const isListKept =
        open.length > 0 ||
        own?.isAgain === true ||
        (!hadOpen && hasNewToAsk(list, plan, settled, tables));
      const toAsk = input.toAsk ?? (isListKept ? list : []);
      await tx.query(
        `update tenant.intake_projects
            set plan = $3::jsonb, plan_open = $4::jsonb, plan_to_ask = $5::jsonb,
                plan_checks = $6::jsonb, plan_settled = $7::jsonb,
                version = version + 1, preview_run_id = null, touched_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [
          tx.tenantId,
          project.id,
          JSON.stringify(plan),
          JSON.stringify(open),
          JSON.stringify(toAsk),
          JSON.stringify(checks),
          JSON.stringify(settled),
        ],
      );
      return { planVersion: project.planVersion + 1, settles };
    },
    // Numbers only: a plan holds texts of the customer's file. `settled`: of a person's save, how many
    // tables and columns; who and when are the entry's own.
    audit: ({ planVersion, settles }) => ({
      projectId: seen.id,
      planVersion,
      ...(settles !== undefined && { settled: settles }),
      ...(ends && { runId: ends.runId }),
    }),
    events: () => [
      projectChanged(seen.id),
      ...(ends ? [runChanged(seen.id, ends.runId, 'done')] : []),
    ],
  });
  return planVersion;
}

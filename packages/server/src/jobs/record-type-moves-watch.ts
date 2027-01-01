// The job `recordTypeMoves.watch` (docs/design/part-33.md 2.7, 2.11, 2.13): it finds the record types
// that are due a table of their own, plans them, and answers the requests of staff. It moves nothing:
// the generated-migrations phase makes the tables and columns, `recordTypeMoves.run` copies and switches.
//
// `watchRecordTypeMoves` runs from two places: at the end of `records.counts`, every ten minutes, for a
// tenant with a large type or a placement, and from this job's own schedule, once an hour, for every
// tenant. The schedule does not wait for a sleeping database: a request comes from outside, and the
// cleaning from the calendar.
//
// One run is one read of the tenant and one call of the platform (`record_type_moves_for`). Only when
// those show something to do, or a placement that is not settled, it goes on: the published schema,
// then per type what `flagDecision` says, new cancels of types that only wait, columns for new
// fields of moved types, windows a dead run left open, a start of the mover, and the mirror of every
// open placement, changed or not, so that a report that was lost is repaired by the next run.
//
// Every decision is made again on the placement as it is under its row lock, so two runs at once do the
// work once. The answered requests are those of the reading the decision was made on, never of a later
// one: a cancel given in between is still new for the mover. What is unchanged is not written, so `rev`
// and `updated_at` stand still while a type waits.
//
// To the platform go ids, the type's short key, counts and codes, never a label or a value.
import { isDeepStrictEqual } from 'node:util';
import {
  type Change,
  commitChange,
  parseTypeTablePlan,
  platformApi,
  type RecordTypeMoveRequests,
  type RecordTypeMovesFor,
  reportPlacements,
  type TenantDb,
  type TenantWriteTx,
  type TypeTablePlan,
} from '@erp/db';
import { defineJob, defineSchedule, type JobContext, jobByName, jobEvent } from '@erp/jobs';
import {
  answersOf,
  type ColumnState,
  cancelMove,
  columnsOf,
  type FlagDecision,
  flagDecision,
  hasWork,
  isNewRequest,
  type MoveColumn,
  type MoveContext,
  type MoveProgress,
  moveLimits,
  type PlacementState,
  progressOf,
  type RecordTypeDef,
  readPlacement,
  requestFields,
  resetStaleWindow,
  type SchemaView,
  TYPE_MOVE_MAX_COLUMNS,
  type WorkColumn,
  windowIsStale,
} from '@erp/records';
import { defaultSchemaOf } from '../usage-sweep.ts';

export const RECORD_TYPE_MOVES_WATCH_JOB = 'recordTypeMoves.watch';
export const RECORD_TYPE_MOVES_WATCH_SCHEDULE = 'recordTypeMoves.watch';
/** The job that moves the types, slice by slice. */
export const RECORD_TYPE_MOVES_RUN_JOB = 'recordTypeMoves.run';
/** How often the schedule looks at each tenant; `records.counts` looks at the large ones more often. */
export const RECORD_TYPE_MOVES_WATCH_EVERY_SECONDS = 3_600;
/** A placement that has nothing left to do is reported for this long after its last change. */
export const RECORD_TYPE_MOVES_SETTLED_MS = 7 * 86_400_000;
/** The mover is at work when its last slice is younger than this. */
const MOVER_ALIVE_MS = 60_000;

/**
 * Per moved type the version of the published configuration this process last found no column missing
 * for. Only here and not on the placement: a restore compares that whole row (docs/DECISIONS.md, TS10B
 * plan, 25 December 2026). A new process compares once more and writes nothing.
 */
export type ComparedVersions = Map<string, number | null>;
const COMPARED: ComparedVersions = new Map();
const COMPARED_MAX = 10_000;

export interface WatchOptions {
  /** The record types of a tenant; default the published configuration (none when it has none). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** What this process compared before; tests give each "process" its own. */
  compared?: ComparedVersions;
}

export type WatchContext = Pick<JobContext, 'db' | 'actor' | 'signal' | 'remainingMs'>;

// ---------- the look ----------

export interface Placement {
  typeId: string;
  state: PlacementState;
  progress: MoveProgress;
  hasTable: boolean;
  readyAt: Date | null;
  switchStartedAt: Date | null;
  movedAt: Date | null;
  cleanedAt: Date | null;
  updatedAt: Date;
  /** The phase has a column or an index of its table to make. */
  requested: boolean;
  /** The column rows; of a `moved` type only. */
  columns: WorkColumn[];
}

interface Count {
  liveCount: number;
  countedAt: Date;
}

export interface Look {
  /** The tenant's records are in the split layout, where alone a type can move. */
  split: boolean;
  /** The database and the tenant, for `ComparedVersions`. */
  place: string;
  /** The published version of the configuration; null without one. */
  version: number | null;
  now: Date;
  counts: Map<string, Count>;
  placements: Map<string, Placement>;
}

const LOOK = `select current_database()::text as database, now() as now,
  (select s.published_version from tenant.config_state s where s.tenant_id = $1::uuid) as version,
  coalesce((select jsonb_agg(jsonb_build_object(
              'typeId', c.type_id, 'liveCount', c.live_count, 'countedAt', c.counted_at))
     from tenant.record_counts c where c.tenant_id = $1::uuid), '[]') as counts,
  coalesce((select jsonb_agg(jsonb_build_object(
              'typeId', p.type_id, 'state', p.state, 'progress', p.progress,
              'hasTable', p.table_name is not null, 'readyAt', p.ready_at,
              'switchStartedAt', p.switch_started_at, 'movedAt', p.moved_at,
              'cleanedAt', p.cleaned_at, 'updatedAt', p.updated_at,
              'requested', p.table_name is not null and exists (
                 select from tenant.record_type_columns c
                  where c.tenant_id = p.tenant_id and c.type_id = p.type_id
                    and (c.state = 'requested' or c.index_state = 'requested')),
              'columns', case when p.state = 'moved' then (
                 select jsonb_agg(jsonb_build_object(
                          'fieldId', c.field_id, 'state', c.state, 'updatedAt', c.updated_at))
                   from tenant.record_type_columns c
                  where c.tenant_id = p.tenant_id and c.type_id = p.type_id) end)
              order by p.type_id)
     from tenant.record_type_placements p where p.tenant_id = $1::uuid), '[]') as placements`;

interface LookRow {
  [column: string]: unknown;
  database: string;
  now: Date;
  version: string | number | null;
  counts: { typeId: string; liveCount: number; countedAt: string }[];
  placements: (Pick<Placement, 'typeId' | 'state' | 'hasTable' | 'requested'> & {
    progress: unknown;
    readyAt: string | null;
    switchStartedAt: string | null;
    movedAt: string | null;
    cleanedAt: string | null;
    updatedAt: string;
    columns: { fieldId: string; state: ColumnState; updatedAt: string }[] | null;
  })[];
}

const dateOf = (at: string | null): Date | null => (at === null ? null : new Date(at));

/** Everything a run of the watch or of the mover knows of the tenant, in one statement of one read. */
export function look(db: TenantDb): Promise<Look> {
  return db.read(async (tx) => {
    const [row] = await tx.query<LookRow>(LOOK, [tx.tenantId]);
    if (!row) throw new Error('recordTypeMoves.watch: the look answered nothing');
    return {
      split: tx.storage.records === 'split',
      place: `${row.database} ${tx.tenantId}`,
      version: row.version === null ? null : Number(row.version),
      now: new Date(row.now),
      counts: new Map(
        row.counts.map((c) => [
          c.typeId,
          { liveCount: c.liveCount, countedAt: new Date(c.countedAt) },
        ]),
      ),
      placements: new Map(
        row.placements.map((p) => [
          p.typeId,
          {
            ...p,
            progress: progressOf(p.progress),
            readyAt: dateOf(p.readyAt),
            switchStartedAt: dateOf(p.switchStartedAt),
            movedAt: dateOf(p.movedAt),
            cleanedAt: dateOf(p.cleanedAt),
            updatedAt: new Date(p.updatedAt),
            columns: (p.columns ?? []).map((c) => ({ ...c, updatedAt: new Date(c.updatedAt) })),
          },
        ]),
      ),
    };
  });
}

// ---------- what there is to do ----------

export const NO_REQUESTS: Omit<RecordTypeMoveRequests, 'typeId'> = {
  requestedAt: null,
  confirmedAt: null,
  cancelRequestedAt: null,
  retryRequestedAt: null,
};

/** The states in which a type is not on its way: `flagDecision` says what becomes of it. */
const AT_REST: ReadonlySet<PlacementState> = new Set<PlacementState>([
  'flagged',
  'cancelled',
  'reverted',
]);

/** One run: what it read, and what it needs to write. */
class Watch {
  readonly requests: ReadonlyMap<string, RecordTypeMoveRequests>;
  constructor(
    readonly ctx: WatchContext,
    readonly before: Look,
    readonly platform: RecordTypeMovesFor,
    readonly compared: ComparedVersions,
  ) {
    this.requests = new Map(platform.items.map((item) => [item.typeId, item]));
  }

  requestsOf(typeId: string): Omit<RecordTypeMoveRequests, 'typeId'> {
    return this.requests.get(typeId) ?? NO_REQUESTS;
  }

  comparedKey(typeId: string): string {
    return `${this.before.place} ${typeId}`;
  }

  /** The published configuration is another one than the columns were last compared with. */
  isUncompared(p: Placement): boolean {
    return (
      this.before.split &&
      p.state === 'moved' &&
      this.compared.get(this.comparedKey(p.typeId)) !== this.before.version
    );
  }

  /** The mover has something to do; in a tenant that is not `split` a cancel and its emptying alone. */
  hasWork(p: Placement, { split, now }: Look): boolean {
    const requests = this.requestsOf(p.typeId);
    if (!hasWork(p, p.columns, requests, this.platform.settings, now).work) return false;
    return (
      split ||
      p.state === 'cancelled' ||
      isNewRequest(requests.cancelRequestedAt, p.progress.answered.cancelAt)
    );
  }

  /** Not settled: on its way, waiting, with something left to do, or changed in the last days. */
  isOpen(p: Placement, at: Look): boolean {
    const settles =
      p.state === 'moved' ||
      p.state === 'failed' ||
      p.state === 'cancelled' ||
      p.state === 'reverted' ||
      (p.state === 'flagged' && p.progress.withdrawn !== undefined);
    return (
      !settles ||
      p.requested ||
      this.hasWork(p, at) ||
      this.isUncompared(p) ||
      at.now.getTime() - p.updatedAt.getTime() <= RECORD_TYPE_MOVES_SETTLED_MS
    );
  }

  /** A request nobody answered yet, for a type at rest or without a placement, that can be answered. */
  isAsked(typeId: string): boolean {
    const p = this.before.placements.get(typeId);
    if (p && !AT_REST.has(p.state)) return false;
    const { requestedAt, cancelRequestedAt } = this.requestsOf(typeId);
    if (!requestedAt || !isNewRequest(requestedAt, p?.progress.withdrawn?.at)) return false;
    return this.before.split || (cancelRequestedAt !== null && cancelRequestedAt >= requestedAt);
  }

  /** The types `flagDecision` is asked about: large ones, those asked for, and those that wait. */
  candidates(): string[] {
    const { split, counts, placements } = this.before;
    const { flagAt } = moveLimits();
    const large = [...counts].filter(
      ([id, c]) => split && c.liveCount >= flagAt && !placements.has(id),
    );
    const waiting = [...placements.values()].filter(
      (p) => p.state === 'flagged' && p.progress.withdrawn === undefined,
    );
    return [
      ...new Set([
        ...large.map(([id]) => id),
        ...waiting.map((p) => p.typeId),
        ...[...this.requests.keys()].filter((id) => this.isAsked(id)),
      ]),
    ];
  }
}

// ---------- planning, waiting, withdrawing ----------

/** Undoes a change that found nothing to write, its audit row too. */
class NothingToWrite extends Error {
  constructor() {
    super('nothing to write');
    this.name = 'NothingToWrite';
  }
}

/** Commits, or answers null when `apply` had nothing to write. */
async function commitIf<T>(db: TenantDb, change: Change<T>): Promise<T | null> {
  try {
    return await commitChange(db, change);
  } catch (error) {
    if (error instanceof NothingToWrite) return null;
    throw error;
  }
}

/** A placement as `decide` finds it under its lock. */
interface Locked {
  /** `none`: inserted by this change. */
  state: PlacementState | 'none';
  plan: unknown;
  progress: MoveProgress;
  lastError: unknown;
  hasTable: boolean;
}

async function lockPlacement(tx: TenantWriteTx, typeId: string): Promise<Locked | null> {
  const [row] = await tx.query<Locked & Record<string, unknown>>(
    `select p.state, p.plan, p.progress, p.last_error as "lastError",
            p.table_name is not null as "hasTable"
       from tenant.record_type_placements p
      where p.tenant_id = $1::uuid and p.type_id = $2::uuid for update`,
    [tx.tenantId, typeId],
  );
  return row ? { ...row, progress: progressOf(row.progress) } : null;
}

/** False when another run made the placement; this waited for it to commit. */
async function insertPlacement(tx: TenantWriteTx, typeId: string): Promise<boolean> {
  const made = await tx.query(
    `insert into tenant.record_type_placements (tenant_id, type_id, state, flagged_at)
     values ($1::uuid, $2::uuid, 'flagged', now())
     on conflict (tenant_id, type_id) do nothing returning 1 as made`,
    [tx.tenantId, typeId],
  );
  return made.length > 0;
}

/** The generated tables of this database, by the catalog: no mirror counts them right. */
async function countTables(tx: TenantWriteTx): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname ~ '^rt_m_[0-9a-f]{40}$'`,
  );
  return row?.n ?? 0;
}

interface PlanRow extends Pick<MoveColumn, 'fieldId' | 'kind' | 'text'> {
  [column: string]: unknown;
  state: ColumnState;
}

/**
 * The columns of the plan: those of the plan before keep their places, because an index is named by the
 * place of its column, then the new fields.
 * - A column that was made keeps its kind and its text flag; it is indexed only when the field asks
 *   for exactly that column. The values of a field that took another type stay in `extra`.
 * - One that was only asked for takes the kind the field has now.
 * - One of a field that left the configuration stays as it was.
 */
export function plannedColumns(
  before: readonly MoveColumn[],
  rows: readonly PlanRow[],
  type: RecordTypeDef,
  wanted: readonly MoveColumn[],
): MoveColumn[] {
  const rowOf = new Map(rows.map((r) => [r.fieldId, r]));
  const wantedOf = new Map(wanted.map((c) => [c.fieldId, c]));
  const known = new Set(type.fields.map((f) => f.id));
  const placed = new Set(before.map((c) => c.fieldId));
  const old: MoveColumn[] = [
    ...before,
    ...rows
      .filter((r) => !placed.has(r.fieldId))
      .map(({ fieldId, kind, text }) => ({ fieldId, kind, text, indexed: false })),
  ];
  const kept = old.map((column): MoveColumn => {
    const row = rowOf.get(column.fieldId);
    const now = wantedOf.get(column.fieldId);
    if (!known.has(column.fieldId)) return column;
    if (now && (!row || row.state === 'requested')) return now;
    const { kind, text } = row ?? column;
    const indexed = now?.indexed === true && now.kind === kind && now.text === text;
    return { fieldId: column.fieldId, kind, text, indexed };
  });
  const have = new Set(kept.map((c) => c.fieldId));
  const added = wanted.filter((c) => !have.has(c.fieldId));
  return [...kept, ...added.slice(0, Math.max(0, TYPE_MOVE_MAX_COLUMNS - kept.length))];
}

/** Writes the plan's column rows: new ones, and those whose column was never made as the plan has it. */
async function askForColumns(
  tx: TenantWriteTx,
  typeId: string,
  columns: readonly MoveColumn[],
): Promise<void> {
  if (columns.length === 0) return;
  await tx.query(
    `insert into tenant.record_type_columns as r
       (tenant_id, type_id, field_id, kind, text_class, state, index_state)
     select $1::uuid, $2::uuid, c."fieldId", c.kind, c.text, 'requested',
            case when c.indexed then 'requested' else 'none' end
       from jsonb_to_recordset($3::jsonb)
         as c("fieldId" uuid, kind text, text boolean, indexed boolean)
     on conflict (tenant_id, type_id, field_id) do update
        set kind = excluded.kind, text_class = excluded.text_class,
            index_state = excluded.index_state
      where r.state = 'requested'
        and (r.kind, r.text_class, r.index_state)
            is distinct from (excluded.kind, excluded.text_class, excluded.index_state)`,
    [tx.tenantId, typeId, JSON.stringify(columns)],
  );
}

/** The progress of a type at rest: nothing of an earlier move, only what was answered. */
const progressAtRest = (
  answered: MoveProgress['answered'],
  withdrawn?: MoveProgress['withdrawn'],
): MoveProgress => ({
  copied: 0,
  total: 0,
  copiedSeq: '0',
  verifiedSeq: '0',
  answered,
  ...(withdrawn ? { withdrawn } : {}),
});

/** What `decide` wrote, for the audit row, the event and the log. */
interface Decided {
  state: 'planned' | 'flagged';
  code?: string;
  /** Closed without a move. */
  withdrawn?: true;
  columns?: number;
  indexes?: number;
}

/**
 * Does what `flagDecision` says of one type, in one change; null when there is nothing to write. The
 * decision is made on the placement under its lock, with the requests this run read.
 */
async function decide(
  w: Watch,
  typeId: string,
  schema: SchemaView,
): Promise<{ typeId: string; liveCount: number } | null> {
  const type = schema.types.find((t) => t.id === typeId);
  const requests = w.requestsOf(typeId);
  const { requestedAt, cancelRequestedAt } = requests;
  const liveCount = w.before.counts.get(typeId)?.liveCount ?? 0;
  const { maxTablesPerDatabase: cap } = w.platform.settings;

  const judge = (
    at: Pick<Locked, 'state' | 'progress' | 'hasTable'> | null | undefined,
    split: boolean,
    tables: number,
  ): FlagDecision => {
    if (at && at.state !== 'none' && !AT_REST.has(at.state)) return { do: 'nothing' };
    const decision = flagDecision({
      split,
      known: type !== undefined,
      jsonType: type?.storage === 'json',
      liveCount,
      requestedAt,
      cancelRequestedAt,
      withdrawn: at?.progress.withdrawn,
      hasTable: at?.hasTable ?? false,
      tables,
      cap,
    });
    // `flagged` says nothing of rows that are left to be emptied, so the mover would never come back
    // to them: the answer waits until it is done. A plan needs no emptying, the copy begins with it.
    const emptying = at?.state === 'cancelled' && at.progress.emptying === true;
    return emptying && decision.do !== 'plan' ? { do: 'nothing' } : decision;
  };
  // Without a lock first: a large type that no longer exists is no change at every run.
  if (judge(w.before.placements.get(typeId), w.before.split, 0).do === 'nothing') return null;

  const answered = answersOf(requests);
  const written = await commitIf<Decided>(w.ctx.db, {
    actor: w.ctx.actor,
    action: 'recordTypeMoves.flag',
    object: { kind: 'record_type_move', id: typeId },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx) {
      const split = tx.storage.records === 'split';
      const tables = await countTables(tx);
      let at = await lockPlacement(tx, typeId);
      let decision = judge(at, split, tables);
      if (!at && decision.do !== 'nothing') {
        if (await insertPlacement(tx, typeId)) {
          at = {
            state: 'none',
            plan: null,
            progress: progressOf(null),
            lastError: null,
            hasTable: false,
          };
        } else {
          at = await lockPlacement(tx, typeId);
          decision = judge(at, split, tables);
        }
      }
      if (!at || decision.do === 'nothing') throw new NothingToWrite();
      if (decision.do === 'plan') {
        // `flagDecision` plans a type of the configuration alone.
        if (!type) throw new Error(`recordTypeMoves.watch: no type ${typeId} to plan`);
        return writePlan(tx, at, type, schema, answered);
      }
      return writeRest(tx, at, typeId, {
        withdrawn:
          decision.do === 'withdraw'
            ? {
                code: decision.code,
                // A time of the platform row: one of this database could make the next request look old.
                at: (
                  (decision.code === null ? cancelRequestedAt : requestedAt) ?? new Date(0)
                ).toISOString(),
              }
            : undefined,
        lastError: decision.do === 'wait' ? { code: decision.code } : null,
        answered,
      });
    },
    audit: (d) => ({ ...d, typeId }),
    events: (d) => [{ topic: 'recordTypeMoves.changed', payload: { ...d, typeId } }],
  });
  return written && !written.withdrawn ? { typeId, liveCount } : null;
}

/** `flagged`, or back to it, then `planned` with the plan and its column rows. */
async function writePlan(
  tx: TenantWriteTx,
  at: Locked,
  type: RecordTypeDef,
  schema: SchemaView,
  answered: MoveProgress['answered'],
): Promise<Decided> {
  const key = [tx.tenantId, type.id];
  const rows = await tx.query<PlanRow>(
    `select c.field_id::text as "fieldId", c.kind, c.text_class as text, c.state
       from tenant.record_type_columns c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid order by c.field_id`,
    key,
  );
  const before = at.plan === null ? [] : parseTypeTablePlan(at.plan).columns;
  const plan: TypeTablePlan = parseTypeTablePlan({
    v: 1,
    typeId: type.id,
    columns: plannedColumns(before, rows, type, columnsOf(type, schema)),
  });
  if (at.state === 'cancelled' || at.state === 'reverted') {
    await tx.query(
      `update tenant.record_type_placements set state = 'flagged', flagged_at = now()
        where tenant_id = $1::uuid and type_id = $2::uuid`,
      key,
    );
  }
  const made = new Set(rows.filter((r) => r.state !== 'requested').map((r) => r.fieldId));
  const asked = plan.columns.filter((c) => !made.has(c.fieldId));
  await askForColumns(tx, type.id, asked);
  await tx.query(
    `update tenant.record_type_placements
        set state = 'planned', plan = $3::jsonb, progress = $4::jsonb, last_error = null,
            failed_windows = 0, planned_at = now()
      where tenant_id = $1::uuid and type_id = $2::uuid`,
    [...key, JSON.stringify(plan), JSON.stringify(progressAtRest(answered))],
  );
  return {
    state: 'planned',
    columns: asked.length,
    indexes: asked.filter((c) => c.indexed).length,
  };
}

/** `flagged`: waiting at the cap, or withdrawn. Nothing is written when it says so already. */
async function writeRest(
  tx: TenantWriteTx,
  at: Locked,
  typeId: string,
  next: {
    withdrawn: MoveProgress['withdrawn'];
    lastError: { code: string } | null;
    answered: MoveProgress['answered'];
  },
): Promise<Decided> {
  const { withdrawn, lastError } = next;
  const progress = progressAtRest(next.answered, withdrawn);
  if (
    at.state === 'flagged' &&
    isDeepStrictEqual(at.progress, progress) &&
    isDeepStrictEqual(at.lastError, lastError)
  ) {
    throw new NothingToWrite();
  }
  await tx.query(
    `update tenant.record_type_placements
        set flagged_at = case when state = 'flagged' then flagged_at else now() end,
            state = 'flagged', progress = $3::jsonb, last_error = $4::jsonb
      where tenant_id = $1::uuid and type_id = $2::uuid`,
    [
      tx.tenantId,
      typeId,
      JSON.stringify(progress),
      lastError === null ? null : JSON.stringify(lastError),
    ],
  );
  const code = withdrawn ? withdrawn.code : lastError?.code;
  return {
    state: 'flagged',
    ...(code ? { code } : {}),
    ...(withdrawn ? { withdrawn: true } : {}),
  };
}

// ---------- the run ----------

/** A type that left the configuration, for the stages that need no more of it than its id. */
export const goneType = (id: string): RecordTypeDef => ({
  id,
  key: 'gone',
  storage: 'json',
  labelFieldId: id,
  fields: [],
});

function remember(compared: ComparedVersions, key: string, version: number | null): void {
  compared.delete(key);
  compared.set(key, version);
  for (const oldest of compared.keys()) {
    if (compared.size <= COMPARED_MAX) break;
    compared.delete(oldest);
  }
}

/** Mirrors one placement on the platform, with what only the tenant's jobs know of the type. */
export async function reportType(
  db: TenantDb,
  typeId: string,
  { counts }: Pick<Look, 'counts'>,
  schema: SchemaView,
): Promise<void> {
  const { liveCount = null, countedAt = null } = counts.get(typeId) ?? {};
  const typeKey = schema.types.find((t) => t.id === typeId)?.key ?? null;
  await reportPlacements(db, [{ typeId, typeKey, liveCount, countedAt }]);
}

/** The log line of a move that failed: the code and ids of its `last_error`. */
export function logFailed(tenantId: string, typeId: string, lastError: unknown): void {
  const { code, recordId, fieldId } = (lastError ?? {}) as Record<string, unknown>;
  const fields = { tenantId, typeId, code, recordId, fieldId };
  console.log(`typemove.failed ${JSON.stringify(fields)}`);
}

/** The mover, by an event in a change of its own. */
function startMover({ db, actor }: WatchContext): Promise<null> {
  return commitChange(db, {
    actor,
    action: 'recordTypeMoves.start',
    object: { kind: 'record_type_moves', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(RECORD_TYPE_MOVES_RUN_JOB, {})],
  });
}

/**
 * What a placement needs beside `decide` before the mover is asked: a new cancel of a type that only
 * waits, a window that a dead run left open, columns for the new fields of a moved type.
 */
async function tend(w: Watch, placement: Placement, schema: SchemaView): Promise<void> {
  const { ctx, before } = w;
  const { typeId, state, progress, switchStartedAt } = placement;
  const type = schema.types.find((t) => t.id === typeId);
  const stage: MoveContext = {
    db: ctx.db,
    type: type ?? goneType(typeId),
    actor: ctx.actor,
    budget: {
      remainingMs: () => ctx.remainingMs(),
      expired: () => ctx.signal.aborted || ctx.remainingMs() <= 0,
    },
  };
  const { cancelRequestedAt } = w.requestsOf(typeId);
  if (state === 'flagged' && cancelRequestedAt) {
    // What `decide` just answered or planned over is no longer new, and nothing is written.
    if (isNewRequest(cancelRequestedAt, progress.answered.cancelAt)) {
      await cancelMove(stage, cancelRequestedAt);
    }
  } else if (state === 'switching' && before.split) {
    const stale = !switchStartedAt || windowIsStale(switchStartedAt, before.now);
    if (stale && (await resetStaleWindow(stage))) {
      const at = await ctx.db.read((tx) => readPlacement(tx, typeId));
      if (at?.state === 'failed') logFailed(ctx.db.tenantId, typeId, at.lastError);
    }
  } else if (w.isUncompared(placement)) {
    // A type that left the configuration gets no new columns.
    if (type) await requestFields(stage, schema);
    remember(w.compared, w.comparedKey(typeId), before.version);
  }
}

/**
 * One look at the types of the tenant (see the head of this file). An error of one type does not keep
 * the others from their turn; the first one is thrown at the end, so the queue tries again.
 */
export async function watchRecordTypeMoves(
  ctx: WatchContext,
  options: WatchOptions = {},
): Promise<void> {
  const { db } = ctx;
  const before = await look(db);
  const platform = await platformApi().record_type_moves_for(db.tenantId);
  const w = new Watch(ctx, before, platform, options.compared ?? COMPARED);
  const candidates = w.candidates();
  const placements = [...before.placements.values()];
  const open = new Set(placements.filter((p) => w.isOpen(p, before)).map((p) => p.typeId));
  if (candidates.length === 0 && open.size === 0) return;

  const errors: unknown[] = [];
  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    if (ctx.signal.aborted) return;
    try {
      await run();
    } catch (error) {
      errors.push(error);
    }
  };

  const schema = await (options.schemaOf ?? defaultSchemaOf)(db.tenantId);
  const flagged: { typeId: string; liveCount: number }[] = [];
  for (const typeId of candidates) {
    await attempt(async () => {
      const done = await decide(w, typeId, schema);
      if (done) flagged.push(done);
    });
  }
  if (flagged.length > 0) {
    const log = { tenantId: db.tenantId, count: flagged.length, types: flagged };
    console.log(`typemove.flagged ${JSON.stringify(log)}`);
  }
  for (const p of placements) {
    if (open.has(p.typeId)) await attempt(() => tend(w, p, schema));
  }

  const after = await look(db);
  const now = [...after.placements.values()];
  // One mover serves every type of the tenant: a slice of any of them says that it is at work.
  const lastSlice = Math.max(...now.map((p) => Date.parse(p.progress.sliceAt ?? '') || 0));
  const asleep = after.now.getTime() - lastSlice > MOVER_ALIVE_MS;
  if (asleep && now.some((p) => w.hasWork(p, after))) await attempt(() => startMover(ctx));

  // Type by type: a report that fails ends its round.
  for (const p of now) {
    if (!open.has(p.typeId) && !w.isOpen(p, after)) continue;
    await attempt(() => reportType(db, p.typeId, after, schema));
  }
  if (errors.length > 0) throw errors[0];
}

/** Defines `recordTypeMoves.watch` and its schedule, unless this process knows the job already. */
export function registerRecordTypeMovesWatchJob(options: WatchOptions = {}): void {
  if (jobByName(RECORD_TYPE_MOVES_WATCH_JOB)) return;
  const job = defineJob({
    name: RECORD_TYPE_MOVES_WATCH_JOB,
    queue: 'bulk',
    feature: 'core',
    // It keeps derived storage right and writes no customer content. A move must be able to end, or a
    // type in its window would refuse saves for as long as the account is shut.
    account: 'records',
    handler: (ctx) => watchRecordTypeMoves(ctx, options),
  });
  // Without `mayWait`: requests of staff come from outside, the cleaning from the calendar.
  defineSchedule({
    name: RECORD_TYPE_MOVES_WATCH_SCHEDULE,
    job,
    everySeconds: RECORD_TYPE_MOVES_WATCH_EVERY_SECONDS,
  });
}

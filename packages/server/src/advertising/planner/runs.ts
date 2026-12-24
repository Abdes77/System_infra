// The runs of the campaign planner (autobuild/SPEC.md Q41.1401, Q41.1423, Q41.1430): rows of
// `tenant.ads_briefs`, at most one of them open per tenant. A store only: it knows no stage, cause
// or wait by name, asks no model, queues no job and takes the time as an argument.
//
// Who may write: `takeRun` gives one worker a lease (an id and a time). Every later write of that
// worker locks the row and needs the run open with this lease id on it; a run that another worker
// took, or that went on or ended since, answers `lost` and nothing is written. The time of a lease
// only says when another worker may take the run.
//
// Together with a run: `also` runs in the same commit, after the run's row was written, so a kill
// never leaves the run and what outlives it in disagreement. The run's row is locked first,
// `ads_planner_state` last.
//
// Audit rows and events hold ids and codes. Codes are checked here and not left to the table,
// whose refusal would put the whole row, texts included, into the error's detail.
import type { Actor, JsonObject, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assign,
  type Columns,
  instant,
  isId,
  jsonFor,
  NothingWritten,
  plannerChange,
} from './state.ts';

/** How long a worker has a run for itself. */
export const LEASE_SECONDS = 60;
/** How long a run may take, without its waits and the time in which nobody could work. */
export const RUN_HOURS = 48;
/** Idle time up to this is the run's own; longer than this nobody could work. */
export const IDLE_GRACE_SECONDS = 600;
/** The limit of the table, in bytes of `jsonb::text`; also of a summary. */
export const MAX_WORK_BYTES = 262_144;
/** Ended runs are kept this long, and this many are deleted at once. */
export const KEEP_DAYS = 90;
export const CLEAR_AT_ONCE = 1_000;

const SECOND = 1_000;
const HOUR = 3_600 * SECOND;

export type RunEnd = 'needs' | 'done' | 'failed' | 'dropped';

/** One row of `tenant.ads_briefs`; every time is a UTC instant in ISO form. */
export interface RunRow {
  id: string;
  status: 'open' | RunEnd;
  cause: string;
  causeMark: string | null;
  stage: string;
  /** What the stages gave, or the summary of a run that ended; anybody may have emptied it. */
  work: JsonObject;
  brief: JsonObject | null;
  briefHash: string | null;
  instructionHash: string | null;
  planId: string | null;
  planVersion: number | null;
  asks: number;
  attempt: number;
  leaseId: string | null;
  leaseUntil: string | null;
  waitingFor: string | null;
  waitingSince: string | null;
  waitUntil: string | null;
  wokenBy: string | null;
  error: string | null;
  startedAt: string;
  deadlineAt: string;
  progressAt: string;
  endedAt: string | null;
}

/** Runs in the same commit after the run's row was written; it throws: nothing is written. */
export type Also = (tx: TenantWriteTx, run: RunRow) => Promise<void>;
/** `lost`: the run is not open any more or not ours, and nothing was written. */
export type Written = 'stored' | 'lost';
/** The run and the lease a worker got from `takeRun`. */
export interface Held {
  runId: string;
  leaseId: string;
}
/** Columns a stage may set beside `work`; what is left out stays. */
export interface RunSet {
  brief?: JsonObject | null;
  briefHash?: string | null;
  instructionHash?: string | null;
  planId?: string | null;
  planVersion?: number | null;
}
export interface StageResult {
  /** The next stage. */
  stage: string;
  work: JsonObject;
  set?: RunSet;
}

// ---------- the row ----------

const COLUMNS = `id::text, status, cause, cause_mark::text, stage, work, brief, brief_hash,
  instruction_hash, plan_id::text, plan_version, asks, attempt, lease_id::text, lease_until,
  waiting_for, waiting_since, wait_until, woken_by::text, error, started_at, deadline_at,
  progress_at, ended_at`;

type RunSqlRow = {
  id: string;
  status: RunRow['status'];
  cause: string;
  cause_mark: string | null;
  stage: string;
  work: JsonObject;
  brief: JsonObject | null;
  brief_hash: string | null;
  instruction_hash: string | null;
  plan_id: string | null;
  plan_version: number | null;
  asks: number;
  attempt: number;
  lease_id: string | null;
  lease_until: Date | null;
  waiting_for: string | null;
  waiting_since: Date | null;
  wait_until: Date | null;
  woken_by: string | null;
  error: string | null;
  started_at: Date;
  deadline_at: Date;
  progress_at: Date;
  ended_at: Date | null;
};

const toRun = (r: RunSqlRow): RunRow => ({
  id: r.id,
  status: r.status,
  cause: r.cause,
  causeMark: r.cause_mark,
  stage: r.stage,
  work: r.work,
  brief: r.brief,
  briefHash: r.brief_hash,
  instructionHash: r.instruction_hash,
  planId: r.plan_id,
  planVersion: r.plan_version,
  asks: r.asks,
  attempt: r.attempt,
  leaseId: r.lease_id,
  leaseUntil: r.lease_until?.toISOString() ?? null,
  waitingFor: r.waiting_for,
  waitingSince: r.waiting_since?.toISOString() ?? null,
  waitUntil: r.wait_until?.toISOString() ?? null,
  wokenBy: r.woken_by,
  error: r.error,
  startedAt: r.started_at.toISOString(),
  deadlineAt: r.deadline_at.toISOString(),
  progressAt: r.progress_at.toISOString(),
  endedAt: r.ended_at?.toISOString() ?? null,
});

/** The tenant's one run that `rest` (which begins after `tenant_id = $1`) finds, or null. */
async function find(
  tx: TenantReadTx | TenantWriteTx,
  rest: string,
  params: unknown[] = [],
): Promise<RunRow | null> {
  const [row] = await tx.query<RunSqlRow>(
    `select ${COLUMNS} from tenant.ads_briefs where tenant_id = $1::uuid ${rest}`,
    [tx.tenantId, ...params],
  );
  return row === undefined ? null : toRun(row);
}

const OPEN = `and status = 'open'`;
// An open run is always the last one; `openRun` keeps `started_at` in the order of the runs.
const LAST = `order by (status = 'open') desc, started_at desc, id desc limit 1`;

/** Writes a run whose row the caller locked in this transaction. */
async function write(tx: TenantWriteTx, id: string, columns: Columns): Promise<RunRow> {
  const { sql, params } = assign(columns, 3);
  const [row] = await tx.query<RunSqlRow>(
    `update tenant.ads_briefs set ${sql} where tenant_id = $1::uuid and id = $2::uuid
     returning ${COLUMNS}`,
    [tx.tenantId, id, ...params],
  );
  return toRun(row as RunSqlRow);
}

const FREE: Columns = { lease_id: ['uuid', null], lease_until: ['timestamptz', null] };

const CODE = /^[a-z][a-z0-9_]{0,59}$/;
const HASH = /^[0-9a-f]{64}$/;
function shaped(value: string, shape: RegExp, what: string): string {
  if (typeof value !== 'string' || !shape.test(value)) throw new TypeError(`${what} has no shape`);
  return value;
}
const code = (value: string, what: string) => shaped(value, CODE, what);
function id(value: string, what: string): string {
  if (!isId(value)) throw new TypeError(`${what} is not an id`);
  return value.toLowerCase();
}
const orNull = <T>(value: T | null, check: (value: T) => T): T | null =>
  value === null ? null : check(value);

const workFor = (tx: TenantWriteTx, path: string, work: JsonObject): Promise<string> =>
  jsonFor(tx, path, work, { type: 'object', bytes: MAX_WORK_BYTES });

async function setColumns(tx: TenantWriteTx, set: RunSet = {}): Promise<Columns> {
  const columns: Columns = {};
  const { brief, briefHash, instructionHash, planId, planVersion } = set;
  if (brief !== undefined) {
    const text = brief === null ? null : await jsonFor(tx, 'brief', brief, { type: 'object' });
    columns.brief = ['jsonb', text];
  }
  if (briefHash !== undefined) {
    columns.brief_hash = ['text', orNull(briefHash, (v) => shaped(v, HASH, 'briefHash'))];
  }
  if (instructionHash !== undefined) {
    const hash = orNull(instructionHash, (v) => shaped(v, HASH, 'instructionHash'));
    columns.instruction_hash = ['text', hash];
  }
  if (planId !== undefined) columns.plan_id = ['uuid', orNull(planId, (v) => id(v, 'planId'))];
  if (planVersion !== undefined) columns.plan_version = ['int', planVersion];
  return columns;
}

// ---------- opening ----------

export interface OpenRun {
  cause: string;
  /** The entry of `ads_planner_state.pending` the run is for. */
  causeMark: string | null;
  stage: string;
  work?: JsonObject;
  now: string;
  /** Runs also when the run was open already (`opened` false). */
  also?: (tx: TenantWriteTx, run: RunRow, opened: boolean) => Promise<void>;
}

/** Opens a run, or gives back the open one as it is; also when two open at once. */
export function openRun(
  db: TenantDb,
  actor: Actor,
  input: OpenRun,
): Promise<{ run: RunRow; opened: boolean }> {
  const now = instant(input.now);
  const cause = code(input.cause, 'cause');
  const stage = code(input.stage, 'stage');
  const mark = orNull(input.causeMark, (v) => id(v, 'causeMark'));
  const deadline = new Date(Date.parse(now) + RUN_HOURS * HOUR).toISOString();
  const object = { kind: 'ads_run', id: newId() };
  return plannerChange<{ run: RunRow; opened: boolean }>(db, actor, {
    action: 'advertising.planner.open',
    object,
    apply: async (tx) => {
      const work = await workFor(tx, 'work', input.work ?? {});
      // The insert waits for another one that is not committed yet, and then finds its run open.
      // That run may end before the select locks it: then the next round opens one.
      for (let round = 0; round < 5; round++) {
        // A run starts after the one before it, also when that worker's clock was ahead.
        const [made] = await tx.query<RunSqlRow>(
          `insert into tenant.ads_briefs
             (tenant_id, id, cause, cause_mark, stage, work, started_at, deadline_at, progress_at)
           values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6::jsonb,
             greatest($7::timestamptz, (select max(started_at) + interval '1 millisecond'
                from tenant.ads_briefs where tenant_id = $1::uuid)),
             $8::timestamptz, $7::timestamptz)
           on conflict (tenant_id) where status = 'open' do nothing
           returning ${COLUMNS}`,
          [tx.tenantId, object.id, cause, mark, stage, work, now, deadline],
        );
        const run = made === undefined ? await find(tx, `${OPEN} for update`) : toRun(made);
        if (run === null) continue;
        const answer = { run, opened: made !== undefined };
        if (!answer.opened && input.also === undefined) throw new NothingWritten(answer);
        object.id = run.id;
        await input.also?.(tx, run, answer.opened);
        return answer;
      }
      throw new Error('openRun: the open run ended again and again');
    },
    audit: ({ run, opened }) => ({ opened, cause: run.cause, mark: run.causeMark }),
  });
}

// ---------- taking and waking ----------

export interface TakenRun {
  /** The run as it is now: with the new lease, and without its wait. */
  run: RunRow;
  leaseId: string;
  /** How long nobody worked on the run though somebody could have; its waits do not count. */
  idleSeconds: number;
}

const ms = (time: string): number => Date.parse(time);

/**
 * What an open run is at `now`: taken by nobody else (`free`), and then how long it waited for
 * something and lay idle, and whether its wait is still on, so that somebody can end it.
 * Workers' clocks differ: no time counts below zero, and none twice.
 */
function standing(run: RunRow, now: number) {
  if (run.leaseUntil !== null) {
    const over = ms(run.leaseUntil);
    return { free: over <= now, waiting: false, waited: 0, idle: Math.max(0, now - over) };
  }
  if (run.waitingSince === null) {
    const idle = Math.max(0, now - ms(run.progressAt));
    return { free: true, waiting: false, waited: 0, idle };
  }
  const since = ms(run.waitingSince);
  if (run.waitUntil === null) {
    return { free: true, waiting: true, waited: Math.max(0, now - since), idle: 0 };
  }
  const until = Math.max(since, ms(run.waitUntil));
  const free = ms(run.waitUntil) <= now;
  return { free, waiting: !free, waited: until - since, idle: Math.max(0, now - until) };
}

/**
 * Gives the open run to this worker for `LEASE_SECONDS`, when no other has it and it does not wait
 * for a time ahead. What the run waited, and idle time above `IDLE_GRACE_SECONDS`, moves the
 * deadline; `progress_at` is now, so no time counts again when this worker dies at once.
 */
export function takeRun(
  db: TenantDb,
  actor: Actor,
  input: { now: string },
): Promise<TakenRun | null> {
  const now = instant(input.now);
  const at = ms(now);
  const object = { kind: 'ads_run', id: '' };
  return plannerChange<TakenRun, null>(db, actor, {
    action: 'advertising.planner.take',
    object,
    apply: async (tx) => {
      const run = await find(tx, `${OPEN} for update`);
      if (run === null) throw new NothingWritten(null);
      const { free, waited, idle } = standing(run, at);
      if (!free) throw new NothingWritten(null);
      object.id = run.id;
      const leaseId = newId();
      const extra = waited + (idle > IDLE_GRACE_SECONDS * SECOND ? idle : 0);
      const taken = await write(tx, run.id, {
        lease_id: ['uuid', leaseId],
        lease_until: ['timestamptz', new Date(at + LEASE_SECONDS * SECOND).toISOString()],
        attempt: ['int', run.attempt + 1],
        waiting_for: ['text', null],
        waiting_since: ['timestamptz', null],
        wait_until: ['timestamptz', null],
        deadline_at: ['timestamptz', new Date(ms(run.deadlineAt) + extra).toISOString()],
        progress_at: ['timestamptz', now],
      });
      return { run: taken, leaseId, idleSeconds: Math.floor(idle / SECOND) };
    },
    audit: ({ run, leaseId }) => ({ stage: run.stage, lease: leaseId }),
  });
}

/**
 * Ends the wait of the open run for `waitingFor`, when it is still on: the next `takeRun` gives
 * the run. `mark` is the entry that ends it: an entry ends a wait once, the run's own never.
 */
export function wakeRun(
  db: TenantDb,
  actor: Actor,
  input: { waitingFor: string; mark: string; now: string },
): Promise<boolean> {
  const now = instant(input.now);
  const waitingFor = code(input.waitingFor, 'waitingFor');
  const mark = id(input.mark, 'mark');
  const object = { kind: 'ads_run', id: '' };
  return plannerChange<boolean>(db, actor, {
    action: 'advertising.planner.wake',
    object,
    apply: async (tx) => {
      const run = await find(tx, `${OPEN} for update`);
      if (
        run === null ||
        run.waitingFor !== waitingFor ||
        run.wokenBy === mark ||
        run.causeMark === mark ||
        !standing(run, ms(now)).waiting
      ) {
        throw new NothingWritten(false);
      }
      object.id = run.id;
      await write(tx, run.id, { wait_until: ['timestamptz', now], woken_by: ['uuid', mark] });
      return true;
    },
    audit: () => ({ waitingFor, mark }),
  });
}

// ---------- the writers of the worker that has the run ----------

/** One change of the run `held` names, its row locked; `lost` when it is not open or not ours. */
async function heldChange(
  db: TenantDb,
  actor: Actor,
  held: Held,
  action: string,
  apply: (tx: TenantWriteTx, run: RunRow) => Promise<RunRow>,
  audit: (run: RunRow) => JsonObject,
): Promise<Written> {
  const { runId, leaseId } = held;
  if (!isId(runId) || !isId(leaseId)) return 'lost';
  const run = await plannerChange<RunRow, null>(db, actor, {
    action: `advertising.planner.${action}`,
    object: { kind: 'ads_run', id: runId.toLowerCase() },
    apply: async (tx) => {
      const locked = await find(
        tx,
        `and id = $2::uuid and lease_id = $3::uuid ${OPEN} for update`,
        [runId, leaseId],
      );
      if (locked === null) throw new NothingWritten(null);
      return apply(tx, locked);
    },
    audit,
  });
  return run === null ? 'lost' : 'stored';
}

/** Decides the result under the run's lock, when it rests on rows the stage must lock. */
export type Decide = (tx: TenantWriteTx, run: RunRow) => Promise<StageResult>;

/** Stores what a stage gave, with the next stage; the lease goes and the attempts begin anew. */
export function storeStage(
  db: TenantDb,
  actor: Actor,
  input: Held & { now: string; also?: Also } & (StageResult | { decide: Decide }),
): Promise<Written> {
  const now = instant(input.now);
  return heldChange(
    db,
    actor,
    input,
    'store',
    async (tx, run) => {
      const result = 'decide' in input ? await input.decide(tx, run) : input;
      const after = await write(tx, run.id, {
        stage: ['text', code(result.stage, 'stage')],
        work: ['jsonb', await workFor(tx, 'work', result.work)],
        ...(await setColumns(tx, result.set)),
        attempt: ['int', 0],
        ...FREE,
        progress_at: ['timestamptz', now],
      });
      await input.also?.(tx, after);
      return after;
    },
    (run) => ({ stage: run.stage }),
  );
}

/** Gives the run back after an error: the lease goes, the attempt counts. */
export function freeRun(
  db: TenantDb,
  actor: Actor,
  input: Held & { now: string },
): Promise<Written> {
  const now = instant(input.now);
  return heldChange(
    db,
    actor,
    input,
    'free',
    (tx, run) => write(tx, run.id, { ...FREE, progress_at: ['timestamptz', now] }),
    (run) => ({ stage: run.stage }),
  );
}

/** Puts the run to wait, until a time or (`null`) until somebody looks; no attempt is counted. */
export function waitRun(
  db: TenantDb,
  actor: Actor,
  input: Held & { waitingFor: string; until: string | null; now: string; also?: Also },
): Promise<Written> {
  const now = instant(input.now);
  const waitingFor = code(input.waitingFor, 'waitingFor');
  const until = orNull(input.until, (v) => instant(v, 'until'));
  return heldChange(
    db,
    actor,
    input,
    'wait',
    async (tx, run) => {
      const after = await write(tx, run.id, {
        ...FREE,
        attempt: ['int', Math.max(0, run.attempt - 1)],
        waiting_for: ['text', waitingFor],
        waiting_since: ['timestamptz', now],
        wait_until: ['timestamptz', until],
        progress_at: ['timestamptz', now],
      });
      await input.also?.(tx, after);
      return after;
    },
    () => ({ waitingFor }),
  );
}

/**
 * Counts one AI request **before** it is made; false when the run is lost or had `most` already.
 * A kill after it costs one request of the count, never one that nobody counted.
 */
export async function countAsk(
  db: TenantDb,
  actor: Actor,
  input: Held & { most: number; now: string },
): Promise<boolean> {
  instant(input.now);
  const written = await heldChange(
    db,
    actor,
    input,
    'ask',
    (tx, run) => {
      if (!(run.asks < input.most)) throw new NothingWritten(null);
      return write(tx, run.id, { asks: ['int', run.asks + 1] });
    },
    (run) => ({ stage: run.stage }),
  );
  return written === 'stored';
}

/** Ends the run: `work` becomes the summary staff read, and what outlives it goes with `also`. */
export function endRun(
  db: TenantDb,
  actor: Actor,
  input: Held & {
    status: RunEnd;
    error: string | null;
    set?: RunSet;
    summary: JsonObject;
    now: string;
    also?: Also;
  },
): Promise<Written> {
  const now = instant(input.now);
  const status = shaped(input.status, /^(needs|done|failed|dropped)$/, 'status');
  const error = orNull(input.error, (v) => code(v, 'error'));
  return heldChange(
    db,
    actor,
    input,
    'end',
    async (tx, run) => {
      const after = await write(tx, run.id, {
        status: ['text', status],
        error: ['text', error],
        work: ['jsonb', await workFor(tx, 'summary', input.summary)],
        ...(await setColumns(tx, input.set)),
        ...FREE,
        ended_at: ['timestamptz', now],
      });
      await input.also?.(tx, after);
      return after;
    },
    () => ({ status, error }),
  );
}

// ---------- ended runs ----------

/**
 * Writes the summary of the tenant's last run anew, when that run has ended and its summary is
 * still `expected`: the one way to write a run that ended.
 */
export async function replaceSummary(
  db: TenantDb,
  actor: Actor,
  input: { runId: string; expected: JsonObject; summary: JsonObject; now: string },
): Promise<Written> {
  instant(input.now);
  if (!isId(input.runId)) return 'lost';
  return plannerChange<Written>(db, actor, {
    action: 'advertising.planner.summary',
    object: { kind: 'ads_run', id: input.runId.toLowerCase() },
    apply: async (tx) => {
      const expected = await workFor(tx, 'expected', input.expected);
      const summary = await workFor(tx, 'summary', input.summary);
      // Of two at once the second waits for the row and compares `work` as the first left it.
      const rows = await tx.query(
        `update tenant.ads_briefs set work = $4::jsonb, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and status <> 'open' and work = $3::jsonb
            and id = (select id from tenant.ads_briefs where tenant_id = $1::uuid ${LAST})
          returning 1`,
        [tx.tenantId, input.runId, expected, summary],
      );
      if (rows.length === 0) throw new NothingWritten('lost');
      return 'stored';
    },
    audit: () => ({}),
  });
}

/** The run, or null when this tenant has none with that id. */
export const readRun = async (db: TenantDb, runId: string): Promise<RunRow | null> =>
  isId(runId) ? db.read((tx) => find(tx, 'and id = $2::uuid', [runId])) : null;

/** The tenant's open run, or null. */
export const openRunOf = (db: TenantDb): Promise<RunRow | null> => db.read((tx) => find(tx, OPEN));

/** The tenant's last run, open or ended, or null. */
export const lastRun = (db: TenantDb): Promise<RunRow | null> => db.read((tx) => find(tx, LAST));

/** Deletes runs that ended over `KEEP_DAYS` ago, the oldest first; `more`: some are left. */
export function clearOldRuns(
  db: TenantDb,
  actor: Actor,
  input: { now: string },
): Promise<{ more: boolean }> {
  const before = new Date(ms(instant(input.now)) - KEEP_DAYS * 24 * HOUR).toISOString();
  let deleted = 0;
  return plannerChange<{ more: boolean }>(db, actor, {
    action: 'advertising.planner.clear',
    object: { kind: 'ads_planner', id: db.tenantId },
    apply: async (tx) => {
      const old = await tx.query<{ id: string }>(
        `select id::text from tenant.ads_briefs
          where tenant_id = $1::uuid and ended_at < $2::timestamptz
          order by ended_at, id limit $3::int for update skip locked`,
        [tx.tenantId, before, CLEAR_AT_ONCE + 1],
      );
      if (old.length === 0) throw new NothingWritten({ more: false });
      const ids = old.slice(0, CLEAR_AT_ONCE).map((run) => run.id);
      await tx.query(
        'delete from tenant.ads_briefs where tenant_id = $1::uuid and id = any($2::uuid[])',
        [tx.tenantId, ids],
      );
      deleted = ids.length;
      return { more: old.length > CLEAR_AT_ONCE };
    },
    audit: () => ({ runs: deleted }),
  });
}

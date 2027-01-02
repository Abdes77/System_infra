// The lifecycle tick (track T11F, docs/design/part-11.md 2.9 and 4.6): the work on one tenant
// that may take longer than a request (a deletion, an export) runs in bounded slices from rows of
// `platform.tenant_operations`, resumable after any stop. It follows the fleet tick's frame
// (`fleet/tick.ts`): a budget, a stop margin, parts, never a throw.
//
// One tick, in this order, never starting a unit with less than LIFECYCLE_STOP_MARGIN_MS left:
//   0 runs the cleanup of one ended operation that still owes it (below);
//   1 claims one due operation (queued and `not_before` passed, or running with an ended lease),
//     but no waiting automatic deletion that is paused or whose tenant's key is off,
//     the one whose last checkpoint (else its creation) is oldest, with the lease statement of
//     2.9, and runs one slice of its kind's runner, which leaves a quarter of the tick (at most
//     LIFECYCLE_PARTS_RESERVE_MS) to the parts below, so an operation that takes many ticks does
//     not hold back the notices, the expiries and the archive copies until it ends; one that only
//     holds (`hold`), or whose next unit needs more time than is left (`more` without a checkpoint), is
//     passed by and the next one due has its turn, HOLDING_LOOKS of them at most;
//   2 runs each part of LIFECYCLE_HOURLY whose own hour slot it claims (job cursor
//     `<prefix>.hourly.<name>`, one per part): before the archive copy, which takes nearly all it
//     finds and goes on at the next tick, while an hourly part cut short waits an hour. A part that
//     lacks here what it needs (`ready`) says so and claims nothing; one that opens tenant databases
//     (`ownClaims`) has a slot per database, with `:<id>` behind, for those reached from here;
//   3 runs each part of LIFECYCLE_PER_TICK.
//
// Leases and "due" are read on the clock of the platform database, which `not_before` of a request is
// written by too, so the clocks of the hosts do not matter (`now` of the options instead, in tests). The
// parts are told the time of this process, which those that decide something compare with the database's.
//
// The lease fences the holder: every write of a holder (checkpoint, end of slice, end of the
// operation) is one statement `where id = $1 and lease_until = <its lease> and state = 'running'`.
// A holder whose lease ended and was taken by another, or whose operation staff cancelled, writes
// nothing and stops at its next checkpoint. A slice that answers `more` releases the lease so the
// next tick goes on at once (and resets the attempts: the slice made progress). A slice that
// throws keeps its lease, so the operation is tried again only after the lease ended, from its
// last checkpoint; it counts as an attempt (the claim adds one), and after LIFECYCLE_MAX_ATTEMPTS
// the operation ends `failed` with the error's code. An operation that ends failed or cancelled
// in the tick gets its kind's `cleanup` (idempotent; its failure is reported, never thrown).
// An ended (`failed` or `cancelled`) operation whose `lease_until` is set still owes its cleanup:
// the tick that ends it keeps its lease until the cleanup ran, and `cancelOperation` keeps (or
// sets) one on a running operation. When nobody saw the end (a cancel between two slices, a
// holder that died), step 0 claims it once that lease ended, runs the cleanup and clears it. So it does
// with one whose cleanup says that it is still owed (`CleanupOwedError`), or could not even begin because
// the platform database gave no answer: that lease stays, and the cleanup comes again once it ended.
//
// An operation a staff member asked for is taken beside the tick too, by the pass of the staff tasks
// (`runAskedOperations`, `staff-tasks/asked.ts`): with the same claim, lease and slices, whatever
// `LIFECYCLE_TICKS` says.
//
// The runners and the parts open tenant databases by the reach of each one (T12H; `withTickReach`, set
// at the entry, `runLifecycleTick`, `runAskedOperations` or `runOperationInline`): they name no role. An operation whose
// database this process does not reach is not claimed, so it loses no attempt and never stands before
// the others; one whose database stops being reached after the claim gets its attempt back and its lease
// is released, whatever step it was at. `unreached` of the summary names the databases left out. The
// owed cleanup of step 0 runs for them too: what it must do is on the platform. Only the events that
// waited in a workspace it opens again need the database; where it is not reached they stay noted in the
// deletion, and the part `waitingEvents` of a host that reaches it sends them.
import { authDb, type SqlRunner, TenantReachOffError, withTickReach } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { fleetErrorCode } from '../fleet/budget.ts';
import { claimSlot, databaseCursor, giveBackSlot, readCursors, slotDue } from '../fleet/cursors.ts';
import {
  claimDatabases,
  databasesDue,
  type LeftOut,
  type ReachOf,
  unreachedIn,
  unreachedOf,
} from '../fleet/unreached.ts';
import { LIFECYCLE_HOURLY, LIFECYCLE_PER_TICK, LIFECYCLE_RUNNERS } from './index.ts';
import {
  type ClaimedOperation,
  CleanupOwedError,
  claimedOf,
  getOperation,
  LifecycleError,
  type LifecyclePart,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
  type LifecycleRunner,
  OPERATION_COLUMNS,
  type Operation,
  type OperationKind,
  type OperationRow,
  type OperationState,
  type PartClaims,
  readDatabaseNow,
  readOperationRow,
  type SliceAnswer,
  type SliceContext,
  switchedOffSql,
} from './operations.ts';
import { hourOf, type PartsTickOptions, partsTick } from './parts-tick.ts';
import { withNotedEventsSql } from './waiting-events.ts';

export const LIFECYCLE_STOP_MARGIN_MS = 2_000;
/** What the operation's slice leaves of a tick to the parts, at most (a quarter of the tick). */
export const LIFECYCLE_PARTS_RESERVE_MS = 5_000;
/** How long a claim or a checkpoint holds an operation. */
export const LIFECYCLE_LEASE_MS = 60_000;
/** Claims of an operation without a finished slice before it ends `failed`. */
export const LIFECYCLE_MAX_ATTEMPTS = 5;
export const LIFECYCLE_WORKER_EVERY_MS = 30_000;
export const LIFECYCLE_WORKER_BUDGET_MS = 20_000;
/** The code of an operation that used its attempts without a slice that ended or threw. */
export const TOO_MANY_ATTEMPTS = 'too_many_attempts';

/** Seams, so parallel test files never meet; every one defaults to the real thing. */
export interface LifecycleSeams {
  /** Job cursor prefix of the hourly parts; default `lifecycle`. */
  cursorPrefix?: string;
  /** Only operations of these tenants are claimed; only these go to the parts. */
  tenantIds?: readonly string[];
  /** Only these tenant databases go to the parts. */
  databaseIds?: readonly string[];
  runners?: Readonly<Partial<Record<OperationKind, LifecycleRunner>>>;
  perTick?: readonly LifecyclePart[];
  hourly?: Readonly<Record<string, LifecyclePartRun>>;
  /** The connection of the platform rows; default `authDb('admin')`. */
  db?: SqlRunner;
  /**
   * The database's time, handed to the parts and slices; default: asked of the database. Only a
   * caller in code can give it, never the environment: it decides when a tenant is deleted.
   */
  databaseNow?: () => Promise<Date>;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
}

export interface LifecycleTickOptions {
  budgetMs: number;
  /** The time at the start, for tests; default the platform database's (see the top of this file). */
  now?: Date;
  /** Milliseconds for the budget; default `performance.now`. The tick's time moves with it. */
  clock?: () => number;
  seams?: LifecycleSeams;
}

/**
 * How a slice of an operation ended for this holder; `unreached`: its database stopped being reached,
 * and the operation waits for a host that reaches it, no attempt used.
 */
export type SliceOutcome =
  | 'more'
  | 'waiting'
  | 'holding'
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'lease_lost'
  | 'retry'
  | 'unreached'
  | 'stopped';

export interface LifecycleTickSummary {
  /** The ended operation whose owed cleanup this tick ran; null when none. */
  cleanup: { kind: OperationKind } | null;
  /** The operation slice of this tick: its kind and outcome; null when none was claimed. */
  operation: { kind: OperationKind; outcome: SliceOutcome } | null;
  perTick: Record<string, LifecyclePartReport>;
  hourly: Record<string, LifecyclePartReport>;
  /** Work was left because less than LIFECYCLE_STOP_MARGIN_MS was free. */
  stoppedEarly: boolean;
  elapsedMs: number;
  /** Errors counted by code (never a message or a tenant value). */
  errors: Record<string, number>;
  /** The ids of the tenant databases left out: this process does not reach them. Absent: none. */
  unreached?: string[];
}

const STOPPED = { ran: false, units: 0, detail: { stopped: 'budget' } } as const;

const reportLifecycleError = (error: unknown, info: { requestId: string }) =>
  Promise.resolve(reportError(error, info)).then(() => undefined);

/** The running state shared by the functions of one tick or one inline run. */
interface Run {
  db: SqlRunner;
  /** The tick's time now (its start plus what the clock moved). */
  at(): Date;
  left(): number;
  databaseNow(): Promise<Date>;
  runners: Readonly<Partial<Record<OperationKind, LifecycleRunner>>>;
  tenantIds: readonly string[] | null;
  errors: Record<string, number>;
  /** The checkpoints kept by the slices of this run. */
  kept: { checkpoints: number };
  reachOf: ReachOf | undefined;
  /** The tenant databases left out. */
  unreached: Set<string>;
}

async function startRun(
  budgetMs: number,
  options: Omit<LifecycleTickOptions, 'budgetMs'>,
): Promise<Run & { elapsed(): number }> {
  const clock = options.clock ?? (() => performance.now());
  const started = clock();
  const budget = Number.isFinite(budgetMs) ? Math.max(0, budgetMs) : 0;
  const seams = options.seams ?? {};
  const db = seams.db ?? authDb('admin');
  const databaseNow = seams.databaseNow ?? (() => readDatabaseNow(db));
  let since = started;
  let base = options.now;
  if (!base) {
    // Without an answer nothing can be claimed either; the claim says so.
    base = await databaseNow().catch(() => new Date());
    since = clock();
  }
  const from = base.getTime();
  return {
    db,
    at: () => new Date(from + Math.max(0, clock() - since)),
    left: () => budget - (clock() - started),
    elapsed: () => Math.max(0, clock() - started),
    databaseNow,
    runners: seams.runners ?? LIFECYCLE_RUNNERS,
    tenantIds: seams.tenantIds ? [...seams.tenantIds] : null,
    errors: {},
    kept: { checkpoints: 0 },
    reachOf: seams.reachOf,
    unreached: new Set(),
  };
}

function countError(run: Run, where: string, error: unknown): string {
  const code = `${where}:${fleetErrorCode(error)}`;
  run.errors[code] = (run.errors[code] ?? 0) + 1;
  console.error(`lifecycle tick: ${code}`);
  throttledReport(
    reportLifecycleError,
    `lifecycle:${where}`,
    reportableError(error, `lifecycle tick: ${where} failed`),
    { requestId: 'lifecycle' },
  );
  return code;
}

const leaseFrom = (t: Date): string => new Date(t.getTime() + LIFECYCLE_LEASE_MS).toISOString();

/** Which of the due operations a claim is for; default: any. */
interface Pick {
  /** This one. */
  onlyId?: string;
  /** Those a staff member asked for. */
  asked?: true;
  /** None of these. */
  without?: readonly string[];
}

/**
 * Claims one due operation in one statement (design 2.9): of the kinds with a runner, of the
 * seam's tenants, `queued` with `not_before` passed or `running` with no lease or an ended one,
 * never a waiting automatic deletion its switch holds (`switchedOffSql`), the oldest checkpoint
 * (else creation) first; `pick` narrows it. None whose tenant lives in a database this
 * process does not reach: only the databases with an operation to claim are asked, right before. The
 * row lock of `for update skip locked` and the repeated condition decide between two claimers.
 */
async function claimOperation(run: Run, pick: Pick = {}): Promise<ClaimedOperation | null> {
  const kinds = Object.keys(run.runners).filter(
    (k) => run.runners[k as OperationKind] !== undefined,
  );
  if (kinds.length === 0) return null;
  const now = run.at();
  const due = `((o.state = 'queued' and o.not_before <= $1::timestamptz and not ${switchedOffSql('o')})
      or (o.state = 'running' and (o.lease_until is null or o.lease_until < $1::timestamptz)))`;
  const wanted = `o.kind = any($2::text[])
                 and ($3::uuid[] is null or o.tenant_id = any($3::uuid[]))
                 and ($4::uuid is null or o.id = $4::uuid)
                 and (not $5::boolean or o.requested_by is not null)
                 and not (o.id = any($6::uuid[]))
                 and ${due}`;
  const params = [
    now.toISOString(),
    kinds,
    run.tenantIds,
    pick.onlyId ?? null,
    pick.asked === true,
    [...(pick.without ?? [])],
  ];
  const databases = await run.db.query<{ id: string }>(
    `select distinct lower(t.database_id) as id
       from platform.tenant_operations o join platform.tenants t on t.id = o.tenant_id
      where ${wanted}`,
    params,
  );
  if (databases.length === 0 && pick.asked) return null;
  const off = await unreachedOf(
    databases.map((d) => d.id),
    run.reachOf,
  );
  for (const databaseId of off) run.unreached.add(databaseId);
  const rows = await run.db.query<OperationRow>(
    `update platform.tenant_operations o
        set state = 'running', lease_until = $7::timestamptz, attempts = attempts + 1,
            started_at = coalesce(started_at, $1::timestamptz)
      where o.id = (
              select o.id from platform.tenant_operations o
               where ${wanted}
                 and not exists (select 1 from platform.tenants t
                                  where t.id = o.tenant_id
                                    and lower(t.database_id) = any($8::text[]))
               order by coalesce(o.checkpoint_at, o.created_at), o.id
               limit 1
               for update skip locked)
        and ${due}
      returning ${OPERATION_COLUMNS}`,
    [...params, leaseFrom(now), off],
  );
  const row = rows[0];
  return row ? claimedOf(row) : null;
}

/** Ends or moves the held operation in one fenced statement (on `db`); false when the holder lost it. */
async function fenced(
  run: Run,
  held: { id: string; lease: string },
  set: string,
  params: unknown[],
  db: SqlRunner = run.db,
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `update platform.tenant_operations set ${set}
      where id = $1::uuid and lease_until = $2::timestamptz and state = 'running'
      returning id::text as id`,
    [held.id, held.lease, ...params],
  );
  return rows.length === 1;
}

/** Why a fenced write matched no row: staff cancelled it, or the lease went to another. */
async function stopReason(
  run: Run,
  id: string,
  db: SqlRunner = run.db,
): Promise<'cancelled' | 'lease_lost'> {
  const row = await readOperationRow(id, { db });
  return row?.state === 'cancelled' ? 'cancelled' : 'lease_lost';
}

/**
 * The kind's cleanup of an operation that ended without its runner finishing it, then its owed
 * lease cleared; never throws. A failed cleanup is reported and not tried again, but for one that is still
 * owed: its lease stays, so `claimCleanup` finds it when that ended.
 */
async function cleanUp(run: Run, runner: LifecycleRunner, claimed: ClaimedOperation) {
  try {
    const now: Operation | null = await getOperation(claimed.id, { db: run.db }).catch(
      (error: unknown) => {
        throw new CleanupOwedError(error);
      },
    );
    await runner.cleanup(now ?? claimed);
  } catch (error) {
    const owed = error instanceof CleanupOwedError;
    countError(run, `cleanup.${claimed.kind}`, owed ? error.cause : error);
    if (owed) return;
  }
  try {
    await run.db.query(
      `update platform.tenant_operations set lease_until = null
        where id = $1::uuid and state in ('failed', 'cancelled')`,
      [claimed.id],
    );
  } catch (error) {
    countError(run, `cleanup.${claimed.kind}`, error);
  }
}

/**
 * Claims one ended (`failed` or `cancelled`) operation that still owes its cleanup (its lease is
 * set and ended), of the kinds with a runner and the seam's tenants, with a new lease, so two
 * ticks never clean up the same one at once. `asked`: of those a staff member asked for.
 */
async function claimCleanup(run: Run, asked = false): Promise<ClaimedOperation | null> {
  const kinds = Object.keys(run.runners).filter(
    (k) => run.runners[k as OperationKind] !== undefined,
  );
  if (kinds.length === 0) return null;
  const now = run.at();
  const owed = `(state in ('failed', 'cancelled') and lease_until < $1::timestamptz)`;
  const rows = await run.db.query<OperationRow>(
    `update platform.tenant_operations set lease_until = $2::timestamptz
      where id = (
              select id from platform.tenant_operations
               where kind = any($3::text[])
                 and ($4::uuid[] is null or tenant_id = any($4::uuid[]))
                 and (not $5::boolean or requested_by is not null)
                 and ${owed}
               order by lease_until, id
               limit 1
               for update skip locked)
        and ${owed}
      returning ${OPERATION_COLUMNS}`,
    [now.toISOString(), leaseFrom(now), kinds, run.tenantIds, asked],
  );
  const row = rows[0];
  return row ? claimedOf(row) : null;
}

/**
 * Ends the held operation `state` with `code`, keeping its lease (the cleanup is owed until it
 * ran), then runs its cleanup when it was still held.
 */
async function endWith(
  run: Run,
  runner: LifecycleRunner,
  claimed: ClaimedOperation,
  held: { id: string; lease: string },
  state: 'failed' | 'cancelled',
  code: string,
): Promise<SliceOutcome> {
  const ended = await fenced(
    run,
    held,
    `state = $3, error_code = $4, finished_at = $5::timestamptz`,
    [state, code, run.at().toISOString()],
  );
  const outcome = ended ? state : await stopReason(run, held.id);
  if (outcome !== 'lease_lost') await cleanUp(run, runner, claimed);
  return outcome;
}

/** Runs one slice of a claimed operation and writes how it ended; never throws. */
async function runSlice(run: Run, claimed: ClaimedOperation): Promise<SliceOutcome> {
  const runner = run.runners[claimed.kind];
  const held = { id: claimed.id, lease: claimed.leaseUntil };
  try {
    if (!runner) return 'stopped';
    if (claimed.attempts > LIFECYCLE_MAX_ATTEMPTS) {
      // The earlier holders stopped without a word (a process ended): the operation ends here.
      const code = claimed.errorCode ?? TOO_MANY_ATTEMPTS;
      return await endWith(run, runner, claimed, held, 'failed', code);
    }
    // The fenced write of the position on `db`; what it answers takes over the renewed lease, once the
    // write is there for good (a rolled back one leaves the old lease in the row).
    const write: SliceContext['checkpointOn'] = async (db, cursor, progress) => {
      const now = run.at();
      const lease = leaseFrom(now);
      const ok = await fenced(
        run,
        held,
        `cursor = ${withNotedEventsSql('$3::text::jsonb')}, progress = $4::text::jsonb, checkpoint_at = $5::timestamptz,
         lease_until = $6::timestamptz`,
        [JSON.stringify(cursor), JSON.stringify(progress), now.toISOString(), lease],
        db,
      );
      if (!ok) throw new LifecycleError(await stopReason(run, held.id, db));
      return () => {
        held.lease = lease;
        run.kept.checkpoints += 1;
      };
    };
    const ctx: SliceContext = {
      now: run.at(),
      deadline: new Date(run.at().getTime() + Math.max(0, run.left())),
      left: () => run.left(),
      databaseNow: () => run.databaseNow(),
      checkpoint: async (cursor, progress) => (await write(run.db, cursor, progress))(),
      checkpointOn: write,
    };
    let answer: SliceAnswer;
    try {
      answer = await runner.run(claimed, ctx);
    } catch (error) {
      if (error instanceof LifecycleError && error.code === 'cancelled') {
        await cleanUp(run, runner, claimed);
        return 'cancelled';
      }
      if (error instanceof LifecycleError && error.code === 'lease_lost') {
        run.errors.lease_lost = (run.errors.lease_lost ?? 0) + 1;
        return 'lease_lost';
      }
      if (error instanceof TenantReachOffError) {
        run.unreached.add(error.databaseId);
        // From its last checkpoint, by whoever reaches the database: the claim is no attempt.
        const left = await fenced(
          run,
          held,
          'lease_until = null, attempts = greatest(attempts - 1, 0)',
          [],
        );
        if (left) return 'unreached';
        const reason = await stopReason(run, held.id);
        if (reason === 'cancelled') await cleanUp(run, runner, claimed);
        return reason;
      }
      countError(run, `operation.${claimed.kind}`, error);
      const code = fleetErrorCode(error);
      if (claimed.attempts >= LIFECYCLE_MAX_ATTEMPTS) {
        return await endWith(run, runner, claimed, held, 'failed', code);
      }
      // Kept leased: tried again after the lease ended, from the last checkpoint.
      const noted = await fenced(run, held, 'error_code = $3', [code]);
      if (noted) return 'retry';
      const reason = await stopReason(run, held.id);
      if (reason === 'cancelled') await cleanUp(run, runner, claimed);
      return reason;
    }
    if ('more' in answer) {
      if (await fenced(run, held, 'lease_until = null, attempts = 0, error_code = null', [])) {
        return 'more';
      }
    } else if ('wait' in answer) {
      const waited = await fenced(
        run,
        held,
        `state = 'queued', not_before = $3::timestamptz, lease_until = null, attempts = 0,
         error_code = null`,
        [answer.wait.toISOString()],
      );
      if (waited) return 'waiting';
    } else if ('hold' in answer) {
      const holds = await fenced(
        run,
        held,
        'lease_until = $3::timestamptz, attempts = 0, error_code = null',
        [answer.hold.toISOString()],
      );
      if (holds) return 'holding';
    } else if ('done' in answer) {
      const ok = await fenced(
        run,
        held,
        `state = 'done', result = $3::text::jsonb, error_code = null, finished_at = $4::timestamptz,
         lease_until = null`,
        [JSON.stringify(answer.done), run.at().toISOString()],
      );
      if (ok) return 'done';
      // The runner ended it itself, in the transaction of its last change (SliceAnswer).
      if ((await readOperationRow(held.id, { db: run.db }))?.state === 'done') return 'done';
    } else if ('cancelled' in answer) {
      return await endWith(run, runner, claimed, held, 'cancelled', answer.cancelled);
    } else {
      return await endWith(run, runner, claimed, held, 'failed', answer.failed);
    }
    const reason = await stopReason(run, held.id);
    if (reason === 'cancelled') await cleanUp(run, runner, claimed);
    return reason;
  } catch (error) {
    countError(run, `operation.${claimed.kind}`, error);
    return 'stopped';
  }
}

/** Runs the owed cleanup of one ended operation; its kind, or null when none was owed. Never throws. */
async function oweNothing(run: Run, asked = false): Promise<OperationKind | null> {
  try {
    const ended = await claimCleanup(run, asked);
    const runner = ended ? run.runners[ended.kind] : undefined;
    if (!ended || !runner) return null;
    await cleanUp(run, runner, ended);
    return ended.kind;
  } catch (error) {
    countError(run, 'claim', error);
    return null;
  }
}

/** The claims of the hour of `now` for the part whose slot is `slot`. */
function partClaims(run: Run, slot: string, now: Date, leftOut: LeftOut | undefined): PartClaims {
  const hour = hourOf(now);
  const before = hourOf(new Date(now.getTime() - 3_600_000));
  const { db } = run;
  return {
    platform: () => claimSlot(slot, hour, { db }),
    due: (ids, reachOf) => databasesDue(slot, hour, ids, { db, reachOf, leftOut }),
    take: (ids) => claimDatabases(slot, hour, ids, { db }),
    giveBack: (id) => giveBackSlot(databaseCursor(slot, id), hour, { db }),
    async takenLately(ids) {
      const held = await readCursors(
        ids.map((id) => databaseCursor(slot, id)),
        { db },
      );
      return ids.filter((id) => !slotDue(held.get(databaseCursor(slot, id)), before));
    },
  };
}

/** At most this many operations that hold, or need more time than is left, are looked at in one tick. */
export const HOLDING_LOOKS = 20;

/** One tick; see the top of this file. It never throws. */
export function runLifecycleTick(options: LifecycleTickOptions): Promise<LifecycleTickSummary> {
  return withTickReach(() => lifecycleTick(options));
}

async function lifecycleTick(options: LifecycleTickOptions): Promise<LifecycleTickSummary> {
  const run = await startRun(options.budgetMs, options);
  const seams = options.seams ?? {};
  const summary: LifecycleTickSummary = {
    cleanup: null,
    operation: null,
    perTick: {},
    hourly: {},
    stoppedEarly: false,
    elapsedMs: 0,
    errors: run.errors,
  };
  const ctx: LifecyclePartContext = {
    now: options.now ?? new Date(),
    left: () => run.left(),
    databaseNow: () => run.databaseNow(),
    cursorPrefix: seams.cursorPrefix ?? 'lifecycle',
    ...(seams.tenantIds ? { tenantIds: seams.tenantIds } : {}),
    ...(seams.databaseIds ? { databaseIds: seams.databaseIds } : {}),
    leftOut: (databaseId) => run.unreached.add(databaseId),
  };

  // 0. the owed cleanup of one ended operation
  if (run.left() >= LIFECYCLE_STOP_MARGIN_MS) {
    const kind = await oweNothing(run);
    if (kind) summary.cleanup = { kind };
  }

  // 1. one slice of one due operation
  if (run.left() < LIFECYCLE_STOP_MARGIN_MS) {
    summary.stoppedEarly = true;
  } else {
    try {
      const reserve = Math.min(LIFECYCLE_PARTS_RESERVE_MS, Math.max(0, options.budgetMs) / 4);
      const slice: Run = { ...run, left: () => run.left() - reserve };
      const passed: string[] = [];
      // A look that found its operation still holding, or one whose next unit needs more time than there is, is
      // no work: the next one due has its turn too, so that many of them slow down nothing.
      for (
        let looks = 0;
        looks < HOLDING_LOOKS && (looks === 0 || slice.left() >= LIFECYCLE_STOP_MARGIN_MS);
        looks += 1
      ) {
        const claimed = await claimOperation(run, { without: passed });
        if (!claimed) break;
        const before = run.kept.checkpoints;
        const outcome = await runSlice(slice, claimed);
        summary.operation = { kind: claimed.kind, outcome };
        const gotOn = run.kept.checkpoints > before;
        if (outcome !== 'holding' && (outcome !== 'more' || gotOn)) break;
        passed.push(claimed.id);
      }
    } catch (error) {
      countError(run, 'claim', error);
    }
  }

  // 2. the hourly parts, each on its own hour slot
  const hour = hourOf(ctx.now);
  for (const [name, partRun] of Object.entries(seams.hourly ?? LIFECYCLE_HOURLY)) {
    if (run.left() < LIFECYCLE_STOP_MARGIN_MS) {
      summary.hourly[name] = { ...STOPPED, detail: { ...STOPPED.detail } };
      summary.stoppedEarly = true;
      continue;
    }
    summary.hourly[name] = await runPart(run, `hourly.${name}`, async () => {
      const lacks = partRun.ready?.() ?? null;
      if (lacks !== null) return { ran: false, units: 0, detail: { skipped: lacks } };
      const slot = `${ctx.cursorPrefix}.hourly.${name}`;
      if (partRun.ownClaims) {
        return partRun({ ...ctx, claims: partClaims(run, slot, ctx.now, ctx.leftOut) });
      }
      if (!(await claimSlot(slot, hour, { db: run.db }))) return { ran: false, units: 0 };
      return partRun(ctx);
    });
    if (summary.hourly[name]?.detail?.stopped === 'budget') summary.stoppedEarly = true;
  }

  // 3. the parts of every tick
  for (const part of seams.perTick ?? LIFECYCLE_PER_TICK) {
    if (run.left() < LIFECYCLE_STOP_MARGIN_MS) {
      summary.perTick[part.name] = { ...STOPPED, detail: { ...STOPPED.detail } };
      summary.stoppedEarly = true;
      continue;
    }
    summary.perTick[part.name] = await runPart(run, `part.${part.name}`, () => part.run(ctx));
    if (summary.perTick[part.name]?.detail?.stopped === 'budget') summary.stoppedEarly = true;
  }

  summary.elapsedMs = run.elapsed();
  return { ...summary, ...unreachedIn(run.unreached) };
}

/** How long the look at the dated parts may begin a further database, after a worker's tick. */
const WORKER_PARTS_MS = 5_000;

/**
 * What the lifecycle loop of the staff worker runs: one tick, then the hourly look at the dated parts
 * of the databases this host reaches, which the cron route has too (`parts-tick.ts`). The look has a
 * time of its own, so a tick that used its budget never keeps it from its hour. It never throws.
 */
export async function runLifecycleWorkerTick(
  options: LifecycleTickOptions,
  parts: Partial<PartsTickOptions> = {},
): Promise<LifecycleTickSummary> {
  const summary = await runLifecycleTick(options);
  await partsTick({
    deadline: (parts.seams?.now?.() ?? new Date()).getTime() + WORKER_PARTS_MS,
    report: reportError,
    requestId: 'lifecycle',
    ...parts,
  });
  return summary;
}

async function runPart(
  run: Run,
  where: string,
  part: () => Promise<LifecyclePartReport>,
): Promise<LifecyclePartReport> {
  try {
    return await part();
  } catch (error) {
    const code = countError(run, where, error);
    return { ran: false, units: 0, detail: { error: code } };
  }
}

/** What a pass did with the operations staff asked for. */
export interface AskedOperations {
  /** How many slices ended how. */
  slices: Partial<Record<SliceOutcome, number>>;
  /** As in `LifecycleTickSummary`; absent: none was owed. */
  cleanup?: { kind: OperationKind };
  /** As in `LifecycleTickSummary`. */
  errors: Record<string, number>;
  unreached?: string[];
}

/**
 * Works on the due operations a staff member asked for, one slice after the other, until none is left
 * that gets further or the budget is spent: with the claim, the lease and the slices of the tick, so both
 * may run beside each other. An operation whose slice waits, holds, failed or found no room for a unit is
 * not taken again by this call. First the cleanup that one of them owes, for the ticks may be off everywhere.
 * It never throws.
 */
export function runAskedOperations(options: LifecycleTickOptions): Promise<AskedOperations> {
  return withTickReach(() => askedOperations(options));
}

async function askedOperations(options: LifecycleTickOptions): Promise<AskedOperations> {
  const run = await startRun(options.budgetMs, options);
  const slices: AskedOperations['slices'] = {};
  const cleaned = run.left() >= LIFECYCLE_STOP_MARGIN_MS ? await oweNothing(run, true) : null;
  const passed: string[] = [];
  let holding = 0;
  while (run.left() >= LIFECYCLE_STOP_MARGIN_MS && holding < HOLDING_LOOKS) {
    let claimed: ClaimedOperation | null;
    try {
      claimed = await claimOperation(run, { asked: true, without: passed });
    } catch (error) {
      countError(run, 'claim', error);
      break;
    }
    if (!claimed) break;
    const before = run.kept.checkpoints;
    const outcome = await runSlice(run, claimed);
    slices[outcome] = (slices[outcome] ?? 0) + 1;
    if (outcome === 'holding') holding += 1;
    if (outcome !== 'more' || run.kept.checkpoints === before) passed.push(claimed.id);
  }
  return {
    slices,
    ...(cleaned ? { cleanup: { kind: cleaned } } : {}),
    errors: run.errors,
    ...unreachedIn(run.unreached),
  };
}

/**
 * Claims operation `operationId` with the same lease as the tick and runs its slices until it
 * ends or the budget is spent: for tests and tools, as no request runs an operation itself (a slice that answers `more` releases its lease, so it is claimed
 * again for the next slice; one that kept no checkpoint found no room for a unit, so the rest is
 * the tick's). Answers its state then; null for an unknown id. It never throws for
 * a slice's error (counted like the tick's); a failed read of the row does throw. An operation whose
 * database is not reached from here stays as it is.
 */
export function runOperationInline(
  operationId: string,
  budgetMs: number,
  options: Omit<LifecycleTickOptions, 'budgetMs'> = {},
): Promise<OperationState | null> {
  return withTickReach(() => operationInline(operationId, budgetMs, options));
}

async function operationInline(
  operationId: string,
  budgetMs: number,
  options: Omit<LifecycleTickOptions, 'budgetMs'>,
): Promise<OperationState | null> {
  const run = await startRun(budgetMs, options);
  while (run.left() >= LIFECYCLE_STOP_MARGIN_MS) {
    let claimed: ClaimedOperation | null;
    try {
      claimed = await claimOperation(run, { onlyId: operationId });
    } catch (error) {
      countError(run, 'claim', error);
      break;
    }
    if (!claimed) break;
    const before = run.kept.checkpoints;
    if ((await runSlice(run, claimed)) !== 'more' || run.kept.checkpoints === before) break;
  }
  return (await getOperation(operationId, { db: run.db }))?.state ?? null;
}

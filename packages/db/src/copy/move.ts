// The runner of a tenant move (docs/design/part-30.md 2.17 to 2.21): from `scheduled` through its
// checks, the bulk copy and the catch-up rounds to `ready`, where it keeps the copy fresh until the
// window; then the window (window.ts) and the switch (switch.ts); in the end the cleaning, or before
// the switch the abort (clean.ts). Everything a run knows is in the move's row of
// `platform.tenant_moves`, so a run stopped anywhere is followed by another that goes on: each step may
// be done twice.
//
// One runner per move, by the session lock `erp:move:<id>` on the platform connection. That
// connection is a lane (open.ts): it is never replaced, so once it is lost every later statement on it
// fails, the lock is gone and the run ends. No transaction on the target commits before the lock was
// seen to be still held, nor does one that sets the source's hosting row, so the run writes nothing
// beside the one that takes over. Only a run that keeps the tenant from saving opens a new platform
// connection, takes the lock again and goes on from what is stored.
import { setTimeout as delay } from 'node:timers/promises';
import type { MoveState, SqlRunner } from '../contract.ts';
import { maintainDatedPartsOn } from '../dated-parts.ts';
import { commandEnv, type Env, loadReportingUrls } from '../env.ts';
import { TARGET_NOT_ACTIVE } from '../move-rules.ts';
import { databaseUrl } from '../registry.ts';
import { type CopyProgress, copiedTables, copyTenant, paceOf, type Throttle } from './bulk.ts';
import { catchUpRound, enough, readHorizon } from './catchup.ts';
import {
  abort,
  askIfGivenUp,
  askWhyToStop,
  clean,
  cleanupIsDue,
  giveUpIfClosed,
  isGivenUp,
  joinCopy,
  requestAbort,
} from './clean.ts';
import { GeneratedFailedError, replayGenerated } from './generated.ts';
import { hooksOf, type MoveHook, moveHooks } from './hooks.ts';
import {
  type HostingState,
  readHosting,
  readSettledHosting,
  type SetHostingOptions,
  setHosting,
} from './hosting.ts';
import { endLost } from './lost.ts';
import { openCopySide, openPlatformLane, withOwner } from './open.ts';
import type { TableName } from './policies.ts';
import { type DatabaseAsleep, fitsHosting, ONLINE_LOCK } from './preflight.ts';
import type { reportingCopySees } from './reporting-copy.ts';
import {
  ABORT,
  loadMove,
  MoveBusyError,
  type MoveRow,
  MoveStateError,
  saveCursor,
  saveError,
  saveStats,
  setState,
} from './rows.ts';
import { type CopySide, readTenant } from './session.ts';
import {
  finish,
  goBack,
  isFinished,
  markOpening,
  mayBeOpen,
  OutcomeUnknownError,
  refusedByPlatform,
  switchOver,
} from './switch.ts';
import {
  codeOf,
  codesOf,
  DAY,
  go,
  HOUR,
  isLost,
  later,
  MINUTE,
  pause,
  refusalsOf,
  type Turn,
} from './turn.ts';
import { verifyAndRepair } from './verify.ts';
import {
  type FinalRound,
  giveUp,
  keepsOut,
  LAST_TRIES,
  type MovePoint,
  opensNow,
  openWindow,
  openWindowAgain,
  shutTarget,
  WINDOW_LANES,
  WindowError,
  windowIsDue,
  windowRefusal,
} from './window.ts';

/** The change log keeps 13 days: rounds cannot start from a horizon near that age. */
const HORIZON_MAX_AGE = 12 * DAY;
/** The pause between two rounds in `ready`. */
const ROUND_EVERY = 10 * MINUTE;
/** The rounds end this long before the window. */
const WINDOW_LEAD = 2 * MINUTE;
const PASS_EVERY = 6 * HOUR;
/** The last online pass is made within this time before the window. */
const LAST_PASS = HOUR;
/** An online pass looks at its signal after so many rows of a large table, so within seconds. */
const PASS_RANGE = 100_000;
/** So many lost lanes in a row end a run. */
const MAX_LOSSES = 5;
const PARTS_TRIES = 5;
/** So often the window shows that its runner lives, and a run outside it asks for an abort. */
const BEAT = 10_000;
/** The longest pause between two tries of a run that keeps the tenant from saving. */
const LONGEST_PAUSE = 10_000;
/** So often such a run asks for the lock of its lost connection, which another run may have by now. */
const RELOCK_TRIES = 30;
/** The pause of an abort between two tries for the lock of a runner that is at work. */
const RUNNER_PAUSE = 1_000;

export interface MoveDeps {
  /** The migrator's URLs; default: the process environment. */
  env?: Env;
  /** Milliseconds since 1970. */
  clock?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
  log?: (line: string) => void;
  /** For everything that is copied; the check of an online pass has none. */
  throttle?: Throttle;
  /**
   * True (the default): the run goes on until the tenant is switched, or something stops it. False:
   * one unit of work; the window and the switch are one, and so are a cleaning and an abort.
   */
  wait?: boolean;
  /** The bulk copy ends its unit of work after this time, but copies something in each. */
  sliceMs?: number;
  /**
   * Ends the run between two batches; a later run goes on. In the window it is given up first, as is a
   * switch that has to compare its target again; any other switch is ended first.
   */
  signal?: AbortSignal;
  /** Opens the window as soon as the copy is ready; only for a move with `notice_hours` 0. */
  now?: boolean;
  /** How many days the old copy stays after the switch. Default 7. */
  keepDays?: number;
  /**
   * Writes the tenant's pointers in the queue of its present database again (`@erp/jobs`, which this
   * package may not import). No window opens without it.
   */
  rebuildPointers?: (options: { tenantId: string; role: 'client' | 'admin' }) => Promise<unknown>;
  /** Whether the target sleeps (`databaseAsleep` of `@erp/jobs`); without it that counts as not served. */
  databaseAsleep?: DatabaseAsleep;
  /** In place of the registered ones (`moveHooks()`); the region rule is asked before them always. */
  hooks?: readonly MoveHook[];
  /** Default: the function of that name. */
  reportingCopySees?: typeof reportingCopySees;
}

/** The limits of the waits, which a test makes shorter, and the places it can act at. */
export interface MoveLimits {
  /** For the lock of the hourly phase of the generated migrations. Default 60 s. */
  generatedLockMs?: number;
  /** For an owner tool that is writing the tenant. Default 10 s. */
  toolLockMs?: number;
  /** For one online pass. Default 30 minutes. */
  passMs?: number;
  /** For the writes of the tenant at each change of its hosting row in the window. */
  windowLock?: Pick<SetHostingOptions, 'lockMs' | 'pauseMs' | 'totalMs'>;
  /** Between two signs of life in the window, or two looks for an abort outside it. Default 10 s. */
  beatMs?: number;
  /** For the last lane of the copy to end, before an abort empties the target. Default 60 s. */
  copyEndMs?: number;
  /** Called before each part of the window, the switch, an abort and a cleaning. */
  at?: (point: MovePoint) => Promise<unknown> | undefined;
}

/**
 * What a move needs next. `window`: what comes after `ready`, at the time of the window; `finish`:
 * what is left to do after the switch; `abort`: the rest of an abort. A cleaning is no step: it is due
 * from `cleanup_after` on. One that is due and has to wait for an archive run answers `finish`.
 */
export type MoveStep = 'start' | 'copy' | 'round' | 'window' | 'finish' | 'abort';

/** Why a move does not go on: a `Refusal` of the engine, or the code of a hook. */
export interface MoveRefusal {
  code: string;
  message: string;
  detail?: readonly string[];
}

export interface MoveRun {
  /** The state the move has now; null when the run could not read it. */
  state: MoveState | null;
  /** Null: nothing, or not by this runner. */
  next: MoveStep | null;
  /** When; not after now means at once. */
  at: Date | null;
  /** The codes that are in the `error` column. */
  error: string | null;
  /** The refusals this run met. */
  refusals: readonly MoveRefusal[];
  /** `busy`: another runner has the move. `lock_lost`: another run may take over. */
  ended: 'busy' | 'lock_lost' | 'stopped' | null;
}

export interface MoveSides {
  source: CopySide;
  target: CopySide;
}

/** A move while this runner holds its lock: what the steps of the move share. */
export interface Move {
  readonly id: string;
  /** As loaded at the start of the present unit of work; its databases never change. */
  row: MoveRow;
  readonly env: Env;
  readonly deps: MoveDeps;
  readonly limits: MoveLimits;
  readonly platform: SqlRunner;
  now(): number;
  /** One line with the ids of the move; `detail` holds table names, codes and counts only. */
  log(event: string, detail?: object): void;
  /**
   * At least `lanes` lanes (default one) on each side, opened when they are needed first and again
   * after `closeSides`. No commit on the target without a look at the lock of this runner.
   */
  sides(lanes?: number): Promise<MoveSides>;
  closeSides(): Promise<void>;
  /**
   * Calls `fn` with a connection of its own to the source, with the same look before a commit. It
   * needs no target: a tenant must not stay read-only because that database is away.
   */
  onSource<T>(fn: (lane: SqlRunner) => Promise<T>): Promise<T>;
  /** The same to the target. It is no lane of the copy: `sides` has those. */
  onTarget<T>(fn: (lane: SqlRunner) => Promise<T>): Promise<T>;
  /** `setHosting` on the source, by `onSource`. */
  setSource(
    state: HostingState,
    movedTo?: string | null,
    options?: SetHostingOptions,
  ): Promise<void>;
  /** Takes the lock of `pnpm db:online` shared, once, until `letOnlineIn`; false when it is busy. */
  keepOnlineOut(): Promise<boolean>;
  letOnlineIn(): Promise<void>;
  readonly hooks: readonly MoveHook[];
  /** Aborted when the run is to stop, or when `lost`. */
  readonly signal: AbortSignal;
  /**
   * Aborted when staff asked to give up the move, or took its target out of service while it is copied,
   * which a run sees at each commit on the target, and at each beat. It ends a step of the copy between
   * two batches; the window ends by its own rules.
   */
  readonly givenUp: AbortSignal;
  /** The platform connection is gone, and with it the lock: this runner may write nothing more. */
  lost(): boolean;
  at(point: MovePoint): Promise<unknown> | undefined;
  /** This run has checked the databases and made the target ready. */
  prepared: boolean;
  /**
   * From the moment the tenant is kept from saving until the window is given up or everything after
   * the switch is done: with the platform connection lost, this runner opens another.
   */
  inWindow: boolean;
}

/** The key `copy` of the cursor; plain JSON. */
interface SavedCopy {
  /** The horizon the next round reads the change log from. */
  from: string;
  /** When that was read, by the clock of the source. */
  fromAt: number;
  /** The epoch of the change feed then: with another one, transaction numbers mean something else. */
  epoch: number;
  /** How far the bulk copy is; left out before its first batch and after its end. */
  progress?: CopyProgress;
  copied?: true;
  /** A round found little to do since the bulk copy. */
  caughtUp?: true;
  /** When the last online pass ended, by the clock of the runner. */
  passAt?: number;
}

const anySignal = (...signals: (AbortSignal | undefined)[]): AbortSignal =>
  AbortSignal.any(signals.filter((signal) => signal !== undefined));

/** What ends a step of the copy, and the pause after it. */
const copySignal = ({ deps, givenUp }: Move): AbortSignal => anySignal(deps.signal, givenUp);

// ---------- from scheduled to copying ----------

const tryLock = async (platform: SqlRunner, name: string): Promise<boolean> => {
  const [row] = await platform.query<{ ok: boolean }>(
    'select pg_try_advisory_lock(hashtextextended($1, 0)) as ok',
    [name],
  );
  return row?.ok === true;
};
/** A failure means that the connection is gone, and the lock with it. */
const unlock = (platform: SqlRunner, name: string): Promise<unknown> =>
  platform.query('select pg_advisory_unlock(hashtextextended($1, 0))', [name]).catch(() => {});

/**
 * Takes the lock of `pnpm db:online` shared: it keeps the online steps out, and no other move, which
 * would otherwise be refused, and `failed`, for an online step that does not run.
 */
const keepOnlineOut = async (platform: SqlRunner): Promise<boolean> => {
  const [row] = await platform.query<{ ok: boolean }>(
    'select pg_try_advisory_lock_shared(hashtextextended($1, 0)) as ok',
    [ONLINE_LOCK],
  );
  return row?.ok === true;
};
const letOnlineIn = (platform: SqlRunner): Promise<unknown> =>
  platform
    .query('select pg_advisory_unlock_shared(hashtextextended($1, 0))', [ONLINE_LOCK])
    .catch(() => {});

/**
 * The checks and the state `copying`, both under the lock of `pnpm db:online`: a step that began in
 * between would write beside the copy. A refusal ends the move, but for an online step that runs;
 * nothing was written to a database of the tenant yet.
 */
async function start(move: Move): Promise<Turn> {
  const { platform, id, row } = move;
  const locked = await move.keepOnlineOut();
  try {
    const refusals = await refusalsOf(move, { resuming: false });
    if (refusals.length > 0) {
      const error = codesOf(refusals);
      // It ends by itself, and a move that is scheduled anew needs a new notice.
      if (error === 'online_step_running') return later(move, error, refusals);
      await setState(platform, id, 'scheduled', 'failed', { error });
      move.log('db.move_refused', { error });
      return { next: null, again: false, refusals };
    }
    // The other side let go of the lock during the checks, so they did not run under it.
    if (!locked) return go('start');
    await setState(platform, id, 'scheduled', 'copying', { error: null }, move.limits.toolLockMs);
  } finally {
    await move.letOnlineIn();
  }
  move.row = { ...row, state: 'copying', error: null };
  move.log('db.move_copying');
  return (await prepare(move, true)) ?? go('copy');
}

// ---------- the target before a row is copied ----------

/** The time of the tenant's oldest row in the tables that have a part for each month or day. */
const oldestDated = (source: CopySide, tenantId: string): Promise<Date | undefined> =>
  readTenant(source.lanes[0] as SqlRunner, tenantId, async (tx) => {
    const first = (table: string) =>
      `(select id from ${table} where tenant_id = $1::uuid order by id limit 1)`;
    const [row] = await tx.query<{ at: Date }>(
      `select tenant_fn.uuid7_time(id) as at
         from (${first('tenant.audit_log_v2')} union all ${first('tenant.outbox_v2')}) t
        order by id limit 1`,
      [tenantId],
    );
    return row?.at;
  });

/** Makes the parts the tenant's rows belong to; false when a lock kept one from being made. */
async function makeParts(move: Move, { source, target }: MoveSides): Promise<boolean> {
  const from = await oldestDated(source, move.row.tenantId);
  for (let tries = 0; tries < PARTS_TRIES; tries++) {
    if (tries > 0) await pause(move.deps, 1_000);
    const done = await withOwner(move.row.toDatabaseId, move.env, (sql) =>
      maintainDatedPartsOn(sql, { from }),
    );
    const skipped = done.flatMap(({ action, part }) => (action === 'skipped' ? [part] : []));
    // Null: another run was at work, so this one looked at nothing.
    if (skipped.includes(null)) continue;
    // An expired part that could not be dropped is skipped too: it is there, and in nobody's way.
    const [row] = await (target.lanes[0] as SqlRunner).query<{ missing: boolean }>(
      `select exists (select from json_array_elements_text($1::text::json) as t(part)
                       where to_regclass(t.part) is null) as missing`,
      [JSON.stringify(skipped)],
    );
    if (row?.missing === false) return true;
  }
  return false;
}

/**
 * What a run does once before it copies: the checks, unless `start` has just made them, then the
 * target's hosting row, the tenant's generated tables and its dated parts. Answers a turn when
 * something keeps the move from going on.
 */
async function prepare(move: Move, checked = false): Promise<Turn | undefined> {
  if (move.prepared) return undefined;
  const { platform, id, env, row } = move;
  const { tenantId, fromDatabaseId, toDatabaseId } = row;
  const { source, target } = await move.sides();
  if (!checked) {
    // The run before may have ended before the replay did.
    const refusals = await refusalsOf(move, { resuming: true, replayed: false });
    if (refusals.length > 0) return later(move, codesOf(refusals), refusals);
  }

  const lane = target.lanes[0] as SqlRunner;
  const hosted = await readHosting(lane, tenantId);
  if (hosted?.state !== 'incoming') {
    await saveStats(platform, id, { targetHostingBefore: hosted });
    await setHosting(lane, tenantId, 'incoming', null, { signal: copySignal(move) });
  }
  try {
    const { applied } = await replayGenerated({
      from: await databaseUrl(fromDatabaseId, 'migrator', env),
      to: await databaseUrl(toDatabaseId, 'migrator', env),
      tenantId,
      env,
      log: () => {},
      lockWaitMs: move.limits.generatedLockMs,
    });
    if (applied.length > 0) move.log('db.move_generated', { applied: applied.length });
  } catch (error) {
    if (!(error instanceof GeneratedFailedError)) throw error;
    const [detail] = error.detail;
    return later(move, detail === 'lock_busy' ? detail : error.code, [error]);
  }
  if (row.state === 'copying' && !(await makeParts(move, { source, target }))) {
    return later(move, 'parts_busy');
  }
  if (row.error !== null) await saveError(platform, id, null);
  move.prepared = true;
  return undefined;
}

// ---------- copying ----------

/** Where a copy that begins now starts from; each value is read before any row. */
const originOf = (
  { source }: MoveSides,
  tenantId: string,
): Promise<Pick<SavedCopy, 'from' | 'fromAt' | 'epoch'>> =>
  readTenant(source.lanes[0] as SqlRunner, tenantId, async (tx) => {
    // No row means 1, as for every reader of the feed.
    const [now] = await tx.query<{ epoch: number; ms: string }>(
      `select coalesce((select epoch from tenant.change_feed_epoch
                         where tenant_id = $1::uuid), 1)::int as epoch,
              floor(extract(epoch from clock_timestamp()) * 1000)::text as ms`,
      [tenantId],
    );
    const from = String(await readHorizon(tx));
    return { from, fromAt: Number(now?.ms), epoch: Number(now?.epoch) };
  });

/** Why the saved horizon can no longer tell what changed since; undefined while it can. */
function staleBy(saved: SavedCopy, now: Pick<SavedCopy, 'fromAt' | 'epoch'>) {
  if (saved.epoch !== now.epoch) return 'epoch';
  return now.fromAt - saved.fromAt > HORIZON_MAX_AGE ? 'age' : undefined;
}

/**
 * The saved copy, or a new one from the beginning: at first, and when the saved horizon can no longer
 * tell what changed since. A `ready` move is `copying` again then, before the new copy is saved.
 */
async function currentCopy(move: Move, sides: MoveSides): Promise<SavedCopy> {
  const { platform, id, row } = move;
  const saved = row.cursor.copy as SavedCopy | undefined;
  const origin = await originOf(sides, row.tenantId);
  if (saved) {
    const reason = staleBy(saved, origin);
    if (!reason) return saved;
    move.log('db.move_copy_again', { reason });
  }
  if (row.state === 'ready') {
    await setState(platform, id, 'ready', 'copying', {}, move.limits.toolLockMs);
    move.row = { ...row, state: 'copying' };
  }
  const tables = (await copiedTables({ ...sides, tenantId: row.tenantId })).length;
  await saveCursor(platform, id, origin, { tables, tablesDone: 0, rowsCopied: 0, rounds: 0 });
  return origin;
}

/** The bulk copy from where it is, for one slice. `onSaved` is called after every batch. */
async function copyBulk(
  move: Move,
  sides: MoveSides,
  copy: SavedCopy,
  onSaved: () => void,
): Promise<Turn> {
  const { platform, id, deps } = move;
  const { sliceMs = Number.POSITIVE_INFINITY, throttle } = deps;
  const slice = new AbortController();
  const end = move.now() + sliceMs;
  // Looked at after a batch and in a pause only, so that no slice is too short to copy anything.
  const look = (): void => {
    if (move.now() >= end) slice.abort();
  };
  const sleep = throttle?.sleep ?? delay;
  let done = copy.progress?.done.length ?? 0;
  const finished = await copyTenant({
    ...sides,
    tenantId: move.row.tenantId,
    progress: copy.progress,
    throttle: {
      ...throttle,
      sleep: async (ms) => {
        await sleep(ms);
        look();
      },
    },
    signal: anySignal(slice.signal, copySignal(move)),
    save: async (progress) => {
      const rowsCopied = Object.values(progress.rows).reduce((sum, n) => sum + n, 0);
      const stats = { tablesDone: progress.done.length, rowsCopied };
      await saveCursor(platform, id, { ...copy, progress }, stats);
      if (progress.done.length > done) {
        const table = progress.done.at(-1) as TableName;
        move.log('db.move_table', { table, rows: progress.rows[table] ?? 0 });
      }
      done = progress.done.length;
      onSaved();
      look();
    },
  });
  if (finished) {
    const { progress: _, ...rest } = copy;
    await saveCursor(platform, id, { ...rest, copied: true });
  }
  return go('copy');
}

/**
 * One round, from the saved horizon; what it answers is saved as the place of the next one. `final`:
 * the tenant's writes have stopped, and the round takes every change.
 */
async function oneRound(
  move: Move,
  sides: MoveSides,
  copy: SavedCopy,
  {
    signal = copySignal(move),
    throttle = move.deps.throttle,
    final = false,
  }: { signal?: AbortSignal; throttle?: Throttle; final?: boolean } = {},
): Promise<SavedCopy> {
  const result = await catchUpRound({
    ...sides,
    tenantId: move.row.tenantId,
    from: BigInt(copy.from),
    roundStart: copy.fromAt,
    final,
    throttle,
    signal,
  });
  const next: SavedCopy = { ...copy, from: String(result.next), fromAt: result.startedAt };
  if (enough(result)) next.caughtUp = true;
  const rounds = Number(move.row.stats.rounds ?? 0) + 1;
  await saveCursor(move.platform, move.id, next, { rounds });
  const rows = Object.values(result.rows).reduce((sum, n) => sum + n, 0);
  move.log('db.move_round', { round: rounds, records: result.recordIds, rows, final });
  return next;
}

/** Calls `work` with a signal that ends after `ms`; undefined when that ended it. */
async function within<T>(
  move: Move,
  ms: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T | undefined> {
  // A longer time does not fit a timer.
  const limit = AbortSignal.timeout(Math.ceil(Math.min(ms, DAY)));
  try {
    return await work(anySignal(limit, copySignal(move)));
  } catch (error) {
    if (limit.aborted && error === limit.reason) return undefined;
    throw error;
  }
}

/** When the rounds and passes end: what is not done by then is the work of the window. */
const cutoffOf = (move: Move): number => move.row.windowAt.getTime() - WINDOW_LEAD;

/**
 * Compares both sides while the tenant works and copies again what differs, once: the rounds do not
 * see rows that were deleted without a record. It reads the tenant's tables on one lane, after the
 * neighbours are quiet. Past its limit it is not done, and `passAt` stays as it was.
 */
async function onlinePass(move: Move, sides: MoveSides, copy: SavedCopy): Promise<void> {
  const { passMs = 30 * MINUTE } = move.limits;
  const { throttle } = move.deps;
  const { tenantId } = move.row;
  const ms = Math.min(passMs, cutoffOf(move) - move.now());
  if (ms <= 0) return;
  const source = { ...sides.source, lanes: sides.source.lanes.slice(0, 1) };
  const target = { ...sides.target, lanes: sides.target.lanes.slice(0, 1) };
  const result = await within(move, ms, async (signal) => {
    await paceOf(throttle, signal).read(source.lanes[0] as SqlRunner, tenantId, async () => {});
    signal.throwIfAborted();
    const sides = { source, target, tenantId, throttle, signal };
    return verifyAndRepair({ ...sides, rounds: 1, rangeRows: PASS_RANGE });
  });
  if (!result) {
    move.log('db.move_pass_stopped');
    return;
  }
  await saveCursor(move.platform, move.id, { ...copy, passAt: move.now() });
  move.log('db.move_pass', { repaired: result.repaired.map(({ table }) => table) });
}

// ---------- ready ----------

/** The next round, or the window when none fits before it. */
function rest(move: Move): Turn {
  if (opensNow(move)) return go('window');
  const at = move.now() + ROUND_EVERY;
  return at < cutoffOf(move) ? go('round', at) : go('window', move.row.windowAt.getTime());
}

function passIsDue(move: Move, { passAt }: SavedCopy): boolean {
  if (passAt === undefined || move.now() - passAt > PASS_EVERY) return true;
  const last = move.row.windowAt.getTime() - LAST_PASS;
  return move.now() >= last && passAt < last;
}

async function stayReady(move: Move, sides: MoveSides, copy: SavedCopy): Promise<Turn> {
  const left = cutoffOf(move) - move.now();
  if (left <= 0) return rest(move);
  const next = await within(move, left, (signal) => oneRound(move, sides, copy, { signal }));
  if (next && passIsDue(move, next)) await onlinePass(move, sides, next);
  return rest(move);
}

/** One unit of work of a move that is `copying` or `ready`. */
async function copyOn(move: Move, onSaved: () => void): Promise<Turn> {
  const stopped = await prepare(move);
  if (stopped) return stopped;
  const sides = await move.sides();
  const copy = await currentCopy(move, sides);
  if (!copy.copied) return copyBulk(move, sides, copy, onSaved);
  if (move.row.state === 'ready') return stayReady(move, sides, copy);
  if (!copy.caughtUp) {
    await oneRound(move, sides, copy);
    return go('copy');
  }
  // One try: a tenant that never pauses may never let a pass end, and `ready` repeats it.
  if (copy.passAt === undefined) await onlinePass(move, sides, copy);
  await setState(move.platform, move.id, 'copying', 'ready', { error: null });
  move.log('db.move_ready');
  return rest(move);
}

// ---------- the window and the switch ----------

/** The last round, once the tenant is read-only. */
const finalRoundOf =
  (move: Move): FinalRound =>
  async (throttle) => {
    const sides = await move.sides();
    const copy = move.row.cursor.copy as SavedCopy | undefined;
    // `ready` begins the copy again then; the tenant works meanwhile.
    if (!copy?.copied || staleBy(copy, await originOf(sides, move.row.tenantId))) {
      throw new WindowError('copy_too_old');
    }
    await oneRound(move, sides, copy, { signal: move.signal, throttle, final: true });
  };

/** The window of a move that is `ready` and due, and the switch. */
async function windowTurn(move: Move): Promise<Turn> {
  const refused = windowRefusal(move);
  if (refused) return later(move, refused, [], { next: 'window' });
  const sides = await move.sides(WINDOW_LANES);
  const stopped = await prepare(move);
  if (stopped) return stopped;
  const copy = await currentCopy(move, sides);
  if (!copy.copied) return go('copy');
  return (await openWindow(move, finalRoundOf(move))) ?? switchOver(move);
}

/**
 * What a run does with a move that another one left in its window or after its switch: the table in
 * autobuild/steps/TS6DS07b.md. Only the hosting rows tell how far that one came.
 */
async function goOn(move: Move): Promise<Turn> {
  const { state, tenantId, fromDatabaseId: from, toDatabaseId: to } = move.row;
  if (state === 'switched' && isFinished(move)) return { next: null, again: false };
  move.inWindow = true;
  // Settled: a run that was cut off in the middle of giving up may still open the source, and one that
  // was cut off in the switch the target.
  const read = keepsOut(state) ? readSettledHosting : readHosting;
  const row = await move.onSource((lane) => read(lane, tenantId, move.limits.windowLock));
  const here = row?.state ?? null;
  let there: HostingState | null;
  try {
    const { target } = await move.sides();
    const lane = target.lanes[0] as SqlRunner;
    there = (await read(lane, tenantId, move.limits.windowLock))?.state ?? null;
  } catch (error) {
    // The target is asked to open in `switching` only, and the platform is told first: without that
    // mark the window can be given up unseen.
    const shut = keepsOut(state) && !(state === 'switching' && mayBeOpen(move.row));
    if (move.lost() || !shut || !fitsHosting(state, here, 'incoming')) throw error;
    return state === 'switching' ? goBack(move, error) : giveUp(move, error);
  }
  if (state === 'switching' && here === 'read_only' && (there === null || there === 'moved')) {
    // What it said before the copy began: it came back from a backup of then. Nobody can give up a move
    // in this state by hand, and the tenant does not wait for a whole copy.
    return goBack(move, new WindowError('target_restored'), { targetToo: true });
  }
  if (!fitsHosting(state, here, there)) {
    const detail = [`${from}: ${here ?? 'no row'}`, `${to}: ${there ?? 'no row'}`];
    const message = `the hosting rows of the tenant do not belong to a move in state ${state}`;
    move.inWindow = false;
    return later(move, 'not_hosted', [{ code: 'not_hosted', message, detail }]);
  }
  if (state === 'switched') return finish(move);
  if (here !== 'read_only') {
    // Nothing is wrong any more: the window may open again at once.
    const { refusals } = await giveUp(move, new WindowError('interrupted'));
    return { ...go('window'), refusals };
  }
  if (state === 'switching') {
    const targetToo = there === 'active';
    // Before anything else: a run that is killed here must not leave it open and unmarked, for the next
    // one would open the source beside it when it is away.
    if (targetToo && !mayBeOpen(move.row)) await markOpening(move);
    const stopped = await refusedByPlatform(move, { targetToo });
    if (stopped) return stopped;
    if (targetToo) await shutTarget(move);
  }
  // In `switching` too: both sides were equal, but a target that was away since may have come back from a
  // backup of before that, also open, as in an earlier stay of the tenant there, and no row of the hosting
  // or of the platform tells. So nothing is taken on trust while the route names the source: the last
  // round, the comparison and its repair run again while the tenant cannot save, or the window is given
  // up, which a target that is seen to be shut always allows.
  return (await openWindowAgain(move, finalRoundOf(move))) ?? switchOver(move);
}

// ---------- the run ----------

/**
 * The variables `reportingCopySees` needs and does not find, where the target has a reporting copy:
 * without them it would answer `behind` for ever, and the window would never open.
 */
function missingClientUrls(env: Env, databaseId: string): string[] {
  if (!loadReportingUrls(env)[databaseId.toLowerCase()]) return [];
  return ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL'].flatMap((name) =>
    env[`CLIENT_${name}`] || env[name] ? [] : [`CLIENT_${name}`],
  );
}

async function clientUrlsMissing(move: Move): Promise<Turn | undefined> {
  const missing = missingClientUrls(move.env, move.row.toDatabaseId);
  if (missing.length === 0) return undefined;
  const message =
    `"${move.row.toDatabaseId}" has a reporting copy, so a move to it needs ` +
    `${missing.join(' and ')} in the environment of this command`;
  move.log('db.move_env_missing', { variables: missing });
  return later(move, 'client_urls_missing', [
    { code: 'client_urls_missing', message, detail: missing },
  ]);
}

type Outcome = Pick<MoveRun, 'ended'> & Partial<Turn>;

/** One unit of work by the state of the move; null when there is none in it. */
async function turnOf(move: Move, onSaved: () => void): Promise<Turn | null> {
  const { state } = move.row;
  if (state === 'cleaning') return clean(move);
  if (state === 'switched' && isFinished(move) && cleanupIsDue(move)) return clean(move);
  if (state === 'scheduled') return start(move);
  if (state === 'copying') return copyOn(move, onSaved);
  if (state === 'ready') return windowIsDue(move) ? windowTurn(move) : copyOn(move, onSaved);
  if (state === 'switched' || keepsOut(state)) return goOn(move);
  return null;
}

/** Shows that this runner lives, while the tenant waits for it; else looks whether it is to stop. */
function beating({ inWindow, platform, id }: Move, look: () => Promise<void>): void {
  (inWindow ? saveStats(platform, id, {}) : look()).catch(() => {});
}

/** Turn after turn, until one ends the run. */
async function run(move: Move): Promise<Outcome> {
  const { platform, id, deps } = move;
  let losses = 0;
  let waits = 0;
  let looked = false;
  const onSaved = (): void => {
    losses = 0;
  };
  for (;;) {
    let turn: Turn | null;
    let aborting = false;
    try {
      const row = await loadMove(platform, id);
      if (!row) throw new Error(`there is no move ${id}`);
      move.row = row;
      const { state } = row;
      // A tenant that cannot save is not left like that.
      if (deps.signal?.aborted && !keepsOut(state)) return { ended: 'stopped' };
      // Before every check: a deletion of the tenant, which one of them refuses, waits for the abort.
      aborting = isGivenUp(row);
      if (aborting) {
        turn = await abort(move);
      } else {
        const early = state === 'scheduled' || state === 'copying' || state === 'ready';
        // Before the checks and the waits as well: they would put off for ever what ends here.
        if (early && (await giveUpIfClosed(platform, id))) {
          move.log('db.move_tenant_closed');
          continue;
        }
        const missing = looked || !early ? undefined : await clientUrlsMissing(move);
        looked = true;
        // This run copies nothing more; the checks of the next one say what the target is by then.
        const closed = early && codeOf(move.givenUp.reason) === TARGET_NOT_ACTIVE;
        turn =
          missing ??
          (closed ? await later(move, TARGET_NOT_ACTIVE) : await turnOf(move, onSaved));
      }
      if (!turn) return { ended: null };
      onSaved();
      waits = 0;
      await move.letOnlineIn();
    } catch (error) {
      // Nothing more is written: another run may have the lock by now.
      if (move.lost()) throw error;
      if (error instanceof OutcomeUnknownError) {
        await saveError(platform, id, error.code).catch(() => {});
        throw error;
      }
      if (move.inWindow && keepsOut(move.row.state)) {
        // Nothing but its end lets the tenant save again, so this run tries for as long as it takes.
        waits += 1;
        const code = isLost(error) ? 'connection_lost' : (codeOf(error) ?? 'unexpected');
        move.log('db.move_window_waits', { error: code, tries: waits });
        await saveError(platform, id, code).catch(() => {});
        if (deps.signal?.aborted && waits >= LAST_TRIES) return { ended: 'stopped' };
        await move.closeSides();
        await pause(deps, Math.min(waits * 1_000, LONGEST_PAUSE));
        continue;
      }
      if (deps.signal?.aborted && error === deps.signal.reason) return { ended: 'stopped' };
      // The next turn finds in the row what this one was stopped for.
      if (!aborting && move.givenUp.aborted && error === move.givenUp.reason) continue;
      const targetAway = error instanceof MoveStateError && error.code === TARGET_NOT_ACTIVE;
      if (error instanceof MoveStateError && !targetAway) {
        // The state is as expected, so the connection was not the one that has the lock.
        if (error.found === move.row.state) return { ended: 'lock_lost' };
        // Somebody else changed it: the next turn goes by the state it has now.
        if (error.found !== null) continue;
      }
      if (error instanceof MoveBusyError || targetAway) {
        // Nothing was written. The checks of the next turn say more about a target that was closed.
        turn = await later(move, (error as MoveBusyError | MoveStateError).code);
      } else if (isLost(error) && losses < MAX_LOSSES) {
        losses += 1;
        move.log('db.move_lane_lost', { losses });
        await move.closeSides();
        await pause(deps, (losses - 1) * 1_000);
        continue;
      } else {
        move.inWindow = false;
        await saveError(platform, id, codeOf(error) ?? 'unexpected').catch(() => {});
        throw error;
      }
    }
    const stopped = deps.signal?.aborted === true;
    // A window that was given up because of it, or did not open: the abort follows at once.
    const abortNext =
      !turn.again &&
      !aborting &&
      !stopped &&
      deps.wait !== false &&
      (await askIfGivenUp(platform, id));
    if (abortNext) continue;
    if (!turn.again || deps.wait === false) return { ended: stopped ? 'stopped' : null, ...turn };
    const ms = (turn.at ?? 0) - move.now();
    if (ms > 0) {
      // Nothing is read or written for minutes, and a database without connections may sleep.
      await move.closeSides();
      await pause({ ...deps, signal: copySignal(move) }, ms);
    }
  }
}

const moveLock = (id: string): string => `erp:move:${id.toLowerCase()}`;

/** What the connections of a run share, when it needs more than one to the platform database. */
interface RunState {
  readonly env: Env;
  readonly deps: MoveDeps;
  readonly limits: MoveLimits;
  readonly write: (line: string) => void;
  /** `Move.inWindow` of the last connection. */
  inWindow: boolean;
}

const NOTHING = { next: null, at: null, error: null, refusals: [] } as const;
const LOCK_LOST: MoveRun = { ...NOTHING, state: null, ended: 'lock_lost' };

/**
 * The run on one platform connection, or other `work` on the move that needs its lock. `lock_lost`: that
 * connection, or what it was told last, can no longer be trusted.
 */
async function runOn(
  moveId: string,
  shared: RunState,
  work: (move: Move) => Promise<Outcome> = run,
): Promise<MoveRun> {
  const { env, deps, limits, write } = shared;
  const now = deps.clock ?? Date.now;
  const lane = await openPlatformLane(env);
  const gone = new AbortController();
  const platform: SqlRunner = {
    async query(text, params) {
      try {
        return await lane.runner.query(text, params);
      } catch (error) {
        if (isLost(error)) gone.abort(error);
        throw error;
      }
    },
  };
  const givenUp = new AbortController();
  const look = async (): Promise<void> => {
    const why = await askWhyToStop(platform, moveId);
    if (why) givenUp.abort(new WindowError(why));
  };
  /** A lane that commits only while this runner still has its lock. */
  const guarded = ({ query }: SqlRunner): SqlRunner => ({
    async query(text, params) {
      if (text === 'commit') await look();
      return query(text, params);
    },
  });
  let sides: Promise<MoveSides> | undefined;
  let opened = 0;
  let closing: (() => Promise<void>)[] = [];
  const closeSides = async (): Promise<void> => {
    const open = closing;
    closing = [];
    sides = undefined;
    await Promise.all(open.map((close) => close()));
  };
  const openSides = async (row: MoveRow, lanes: number): Promise<MoveSides> => {
    const source = await openCopySide(row.fromDatabaseId, env, lanes);
    closing.push(source.close);
    const target = await openCopySide(row.toDatabaseId, env, lanes);
    closing.push(target.close);
    for (const own of target.lanes) await joinCopy(own, moveId);
    return { source, target: { ...target, lanes: target.lanes.map(guarded) } };
  };
  const open = (row: MoveRow): Move => {
    const { id, tenantId: tenant, fromDatabaseId: from, toDatabaseId: to } = row;
    let onlineOut = false;
    const sidesOf = async (lanes = 1): Promise<MoveSides> => {
      if (sides && opened < lanes) await closeSides();
      if (!sides) {
        opened = lanes;
        sides = openSides(row, lanes);
      }
      return sides;
    };
    const on = async <T>(databaseId: string, fn: (lane: SqlRunner) => Promise<T>): Promise<T> => {
      const side = await openCopySide(databaseId, env, 1);
      try {
        return await fn(guarded(side.lanes[0] as SqlRunner));
      } finally {
        await side.close();
      }
    };
    const onSource: Move['onSource'] = (fn) => on(from, fn);
    return {
      id,
      row,
      env,
      deps,
      limits,
      platform,
      now,
      log: (event, detail) =>
        write(`${event} ${JSON.stringify({ move: id, tenant, from, to, ...detail })}`),
      sides: sidesOf,
      closeSides,
      onSource,
      onTarget: (fn) => on(to, fn),
      setSource: (state, movedTo = null, options = {}) =>
        onSource((lane) => setHosting(lane, tenant, state, movedTo, options)),
      async keepOnlineOut() {
        onlineOut ||= await keepOnlineOut(platform);
        return onlineOut;
      },
      async letOnlineIn() {
        if (onlineOut) await letOnlineIn(platform);
        onlineOut = false;
      },
      hooks: hooksOf(deps.hooks ?? moveHooks()),
      signal: anySignal(deps.signal, gone.signal),
      givenUp: givenUp.signal,
      lost: () => gone.signal.aborted,
      at: (point) => limits.at?.(point),
      prepared: false,
      get inWindow() {
        return shared.inWindow;
      },
      set inWindow(value) {
        shared.inWindow = value;
      },
    };
  };
  try {
    if (!(await tryLock(platform, moveLock(moveId)))) return { ...LOCK_LOST, ended: 'busy' };
    let beat: NodeJS.Timeout | undefined;
    try {
      const row = await loadMove(platform, moveId);
      if (!row) throw new Error(`there is no move ${moveId}`);
      const move = open(row);
      beat = setInterval(beating, limits.beatMs ?? BEAT, move, look);
      const { ended, next = null, at, refusals = [] } = await work(move);
      if (ended === 'lock_lost') return LOCK_LOST;
      const { state, error } = (await loadMove(platform, moveId)) ?? row;
      return {
        state,
        next,
        at: next === null ? null : new Date(at ?? now()),
        error,
        refusals,
        ended,
      };
    } catch (error) {
      if (gone.signal.aborted || error instanceof OutcomeUnknownError) return LOCK_LOST;
      throw error;
    } finally {
      clearInterval(beat);
      await closeSides();
      await unlock(platform, moveLock(moveId));
    }
  } finally {
    await lane.close();
  }
}

/**
 * Takes the move `moveId` as far as it can go, through its window until the tenant is switched, or
 * does one unit of that (`deps.wait: false`), and answers what comes next. From `cleanup_after` on it
 * removes the old copy, and a move with `abort_requested` it gives up before anything else (clean.ts), as
 * it does one whose tenant is closed before its window opens (`error` is `tenant_closed` then).
 * A cause that keeps the move from going on is in `error`, there and in the row; an error nobody
 * foresaw is thrown as well, without a URL or a password. In every case the next run goes on from what
 * is stored.
 *
 * While the tenant cannot save, a lost platform connection does not end the run: it changes nothing
 * until a new one has shown what is stored, and tries for that until its signal.
 */
export const runMove = (
  moveId: string,
  deps: MoveDeps = {},
  limits: MoveLimits = {},
): Promise<MoveRun> => runUntilEnd(moveId, deps, limits);

/**
 * Gives up the move `moveId` in any state before `switching`: the tenant works on its source, no row
 * of it stays in the target, and the state is `aborted`. From `switching` on it throws `MoveStateError`
 * with the state. What it asks for is stored first, so whatever ends this call, the next run of the
 * move finishes the abort and never copies on. A runner that is at work gives the move up itself, at
 * its next batch; this waits for its lock, until `deps.signal`.
 */
export async function abortMove(
  moveId: string,
  deps: MoveDeps = {},
  limits: MoveLimits = {},
): Promise<MoveRun> {
  const lane = await openPlatformLane(commandEnv(undefined, deps.env));
  let state: MoveState;
  try {
    state = await requestAbort(lane.runner, moveId);
  } finally {
    await lane.close();
  }
  if (state === 'aborted') return { ...NOTHING, state, ended: null };
  return runUntilEnd(moveId, deps, limits, true);
}

/** `runMove`; `patient`: while another runner has the move, it waits for its lock. */
async function runUntilEnd(
  moveId: string,
  deps: MoveDeps,
  limits: MoveLimits,
  patient = false,
): Promise<MoveRun> {
  const { keepDays = 0 } = deps;
  if (!(keepDays >= 0 && keepDays <= 3_650)) {
    throw new TypeError('runMove: keepDays is a number of days from 0 to 3650');
  }
  const write = deps.log ?? ((line: string) => console.log(line));
  const env = commandEnv(undefined, deps.env);
  const shared: RunState = { env, deps, limits, write, inWindow: false };
  const say = (event: string, detail: object = {}): void =>
    write(`${event} ${JSON.stringify({ move: moveId, ...detail })}`);
  let busy = 0;
  let waiting = false;
  for (let tries = 1; ; tries++) {
    let result = LOCK_LOST;
    try {
      result = await runOn(moveId, shared);
      if (result.ended === 'busy' && tries === 1) {
        if (!patient || deps.signal?.aborted) {
          say('db.move_busy');
          return result;
        }
        if (!waiting) say('db.move_abort_waits');
        waiting = true;
        await pause(deps, RUNNER_PAUSE);
        // The next turn is again the first of this call.
        tries = 0;
        continue;
      }
      if (result.ended !== 'busy' && result.ended !== 'lock_lost') return result;
    } catch (error) {
      // In the window only the opening of a connection throws.
      if (!shared.inWindow) throw error;
      say('db.move_platform_away', { error: codeOf(error) ?? 'unexpected', tries });
    }
    // The lock of the lost connection stays until the server has seen its end.
    busy = result.ended === 'busy' ? busy + 1 : 0;
    const stopped = deps.signal?.aborted && tries >= LAST_TRIES;
    if (!shared.inWindow || stopped || busy > RELOCK_TRIES) {
      say('db.move_lock_lost');
      return LOCK_LOST;
    }
    await pause(deps, Math.min(tries * 1_000, LONGEST_PAUSE));
  }
}

/**
 * Ends the move `moveId` whose database `databaseId` is lost for good (`endLost`, lost.ts): `aborted`
 * before its switch, `done` after it, and that database never comes back into service. Nothing is
 * emptied. One try: `ended` is `busy` while another runner has the move, and `lock_lost` when this one
 * lost its place; what it has done by then stays, and the next call goes on from there. `error` and
 * `refusals`: a part after the switch that has to be done first and did not work. Throws `LostMoveError`
 * when the move is not to be ended like this, and for a database that still answers, unless
 * `deps.althoughItAnswers` gives it up all the same; nothing was changed then.
 */
export const endLostMove = (
  moveId: string,
  databaseId: string,
  deps: MoveDeps & { althoughItAnswers?: boolean } = {},
  limits: MoveLimits = {},
): Promise<MoveRun> => {
  const write = deps.log ?? ((line: string) => console.log(line));
  const env = commandEnv(undefined, deps.env);
  return runOn(moveId, { env, deps, limits, write, inWindow: false }, async (move) => ({
    ended: null,
    ...(await endLost(move, databaseId, deps)),
  }));
};

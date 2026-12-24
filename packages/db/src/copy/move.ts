// The runner of a tenant move (docs/design/part-30.md 2.17 to 2.20): from `scheduled` through its
// checks, the bulk copy and the catch-up rounds to `ready`, where it keeps the copy fresh until the
// window. Everything a run knows is in the move's row of `platform.tenant_moves`, so a run stopped
// anywhere is followed by another that goes on: each step may be done twice.
//
// One runner per move, by the session lock `erp:move:<id>` on the platform connection. That
// connection is a lane (open.ts): it is never replaced, so once it is lost every later statement on it
// fails, the lock is gone and the run ends. No transaction on the target commits before the lock was
// seen to be still held, so the run writes nothing beside the one that takes over.
import { setTimeout as delay } from 'node:timers/promises';
import type { MoveState, SqlRunner } from '../contract.ts';
import { maintainDatedPartsOn } from '../dated-parts.ts';
import { commandEnv, type Env, loadReportingUrls } from '../env.ts';
import { databaseUrl } from '../registry.ts';
import { type CopyProgress, copiedTables, copyTenant, paceOf, type Throttle } from './bulk.ts';
import { catchUpRound, enough, readHorizon } from './catchup.ts';
import { GeneratedFailedError, replayGenerated } from './generated.ts';
import { readHosting, setHosting } from './hosting.ts';
import { openCopySide, openPlatformLane, withOwner } from './open.ts';
import type { TableName } from './policies.ts';
import { movePreflight, ONLINE_LOCK, type Refusal } from './preflight.ts';
import {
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
import { verifyAndRepair } from './verify.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The change log keeps 13 days: rounds cannot start from a horizon near that age. */
const HORIZON_MAX_AGE = 12 * DAY;
/** The pause between two rounds in `ready`. */
const ROUND_EVERY = 10 * MINUTE;
/** The rounds end this long before the window. */
const WINDOW_LEAD = 2 * MINUTE;
const PASS_EVERY = 6 * HOUR;
/** The last online pass is made within this time before the window. */
const LAST_PASS = HOUR;
/** When a turn that met a cause which may go away is worth another try. */
const RETRY = MINUTE;
/** So many lost lanes in a row end a run. */
const MAX_LOSSES = 5;
const PARTS_TRIES = 5;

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
   * True (the default): the run goes on until the window is near, or something stops it. False: one
   * unit of work.
   */
  wait?: boolean;
  /** The bulk copy ends its unit of work after this time, but copies something in each. */
  sliceMs?: number;
  /** Ends the run between two batches; a later run goes on. */
  signal?: AbortSignal;
}

/** The limits of the waits, which a test makes shorter. */
export interface MoveLimits {
  /** For the lock of the hourly phase of the generated migrations. Default 60 s. */
  generatedLockMs?: number;
  /** For an owner tool that is writing the tenant. Default 10 s. */
  toolLockMs?: number;
  /** For one online pass. Default 30 minutes. */
  passMs?: number;
}

/** What a move needs next. `window`: what comes after `ready`, at the time of the window. */
export type MoveStep = 'start' | 'copy' | 'round' | 'window';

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
  refusals: readonly Refusal[];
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
  /** One lane on each side, opened when it is needed first and again after `closeSides`. */
  sides(): Promise<MoveSides>;
  closeSides(): Promise<void>;
  /** This run has checked the databases and made the target ready. */
  prepared: boolean;
}

/** What a unit of work leaves to do, and from when on; `again`: this run may do it. */
interface Turn {
  next: MoveStep | null;
  at?: number;
  again: boolean;
  refusals?: readonly Refusal[];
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

const codeOf = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^\w{1,60}$/.test(code) ? code : undefined;
};

/** The connection is gone, or could not be opened; a new one may work. */
const isLost = (error: unknown): boolean =>
  /^(08\w{3}|53300|57P0[123]|CONNECT\w*|ECONN\w+|EPIPE|ETIMEDOUT|EHOST\w+|ENET\w+|ENOTFOUND|EAI_AGAIN)$/.test(
    codeOf(error) ?? '',
  );

// ---------- turns ----------

const go = (next: MoveStep, at?: number): Turn => ({ next, at, again: true });

const stepOf = (state: MoveState): MoveStep =>
  state === 'scheduled' ? 'start' : state === 'copying' ? 'copy' : 'round';

/** The state stays and `error` says why; a later run or turn tries again. */
async function later(move: Move, error: string, refusals: readonly Refusal[] = []): Promise<Turn> {
  await saveError(move.platform, move.id, error);
  move.log('db.move_waits', { error });
  return { next: stepOf(move.row.state), at: move.now() + RETRY, again: false, refusals };
}

const codesOf = (refusals: readonly Refusal[]): string => refusals.map((r) => r.code).join(', ');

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
 * between would write beside the copy. A refusal ends the move; nothing was written to a database of
 * the tenant yet.
 */
async function start(move: Move): Promise<Turn> {
  const { platform, id, row } = move;
  const locked = await keepOnlineOut(platform);
  try {
    const refusals = await movePreflight({
      platform,
      ...(await move.sides()),
      move: row,
      resuming: false,
    });
    if (refusals.length > 0) {
      const error = codesOf(refusals);
      await setState(platform, id, 'scheduled', 'failed', { error });
      move.log('db.move_refused', { error });
      return { next: null, again: false, refusals };
    }
    // The other side let go of the lock during the checks, so they did not run under it.
    if (!locked) return go('start');
    await setState(platform, id, 'scheduled', 'copying', { error: null }, move.limits.toolLockMs);
  } finally {
    if (locked) await letOnlineIn(platform);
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
    const refusals = await movePreflight({
      platform,
      source,
      target,
      move: row,
      resuming: true,
      replayed: false,
    });
    if (refusals.length > 0) return later(move, codesOf(refusals), refusals);
  }

  const lane = target.lanes[0] as SqlRunner;
  const hosted = await readHosting(lane, tenantId);
  if (hosted?.state !== 'incoming') {
    await saveStats(platform, id, { targetHostingBefore: hosted });
    await setHosting(lane, tenantId, 'incoming', null, { signal: move.deps.signal });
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

/**
 * The saved copy, or a new one from the beginning: at first, and when the saved horizon can no longer
 * tell what changed since. A `ready` move is `copying` again then, before the new copy is saved.
 */
async function currentCopy(move: Move, sides: MoveSides): Promise<SavedCopy> {
  const { platform, id, row } = move;
  const saved = row.cursor.copy as SavedCopy | undefined;
  const origin = await originOf(sides, row.tenantId);
  if (saved) {
    const raised = saved.epoch !== origin.epoch;
    if (!raised && origin.fromAt - saved.fromAt <= HORIZON_MAX_AGE) return saved;
    move.log('db.move_copy_again', { reason: raised ? 'epoch' : 'age' });
  }
  if (row.state === 'ready') {
    await setState(platform, id, 'ready', 'copying', {}, move.limits.toolLockMs);
    move.row = { ...row, state: 'copying' };
  }
  const tables = (await copiedTables({ ...sides, tenantId: row.tenantId })).length;
  await saveCursor(platform, id, origin, { tables, tablesDone: 0, rowsCopied: 0, rounds: 0 });
  return origin;
}

const anySignal = (...signals: (AbortSignal | undefined)[]): AbortSignal =>
  AbortSignal.any(signals.filter((signal) => signal !== undefined));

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
    signal: anySignal(slice.signal, deps.signal),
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

/** One round, from the saved horizon; what it answers is saved as the place of the next one. */
async function oneRound(
  move: Move,
  sides: MoveSides,
  copy: SavedCopy,
  signal = move.deps.signal,
): Promise<SavedCopy> {
  const result = await catchUpRound({
    ...sides,
    tenantId: move.row.tenantId,
    from: BigInt(copy.from),
    roundStart: copy.fromAt,
    final: false,
    throttle: move.deps.throttle,
    signal,
  });
  const next: SavedCopy = { ...copy, from: String(result.next), fromAt: result.startedAt };
  if (enough(result)) next.caughtUp = true;
  const rounds = Number(move.row.stats.rounds ?? 0) + 1;
  await saveCursor(move.platform, move.id, next, { rounds });
  const rows = Object.values(result.rows).reduce((sum, n) => sum + n, 0);
  move.log('db.move_round', { round: rounds, records: result.recordIds, rows });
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
    return await work(anySignal(limit, move.deps.signal));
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
    return verifyAndRepair({ source, target, tenantId, rounds: 1, throttle, signal });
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
  const at = move.now() + ROUND_EVERY;
  if (at < cutoffOf(move)) return go('round', at);
  return { next: 'window', at: move.row.windowAt.getTime(), again: false };
}

function passIsDue(move: Move, { passAt }: SavedCopy): boolean {
  if (passAt === undefined || move.now() - passAt > PASS_EVERY) return true;
  const last = move.row.windowAt.getTime() - LAST_PASS;
  return move.now() >= last && passAt < last;
}

async function stayReady(move: Move, sides: MoveSides, copy: SavedCopy): Promise<Turn> {
  const left = cutoffOf(move) - move.now();
  if (left <= 0) return rest(move);
  const next = await within(move, left, (signal) => oneRound(move, sides, copy, signal));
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

// ---------- the run ----------

/** Waits `ms`, or until the signal of the run. */
async function pause({ sleep, signal }: MoveDeps, ms: number): Promise<void> {
  if (sleep) await sleep(ms);
  // An abort ends the wait; the caller looks at the signal.
  else await delay(ms, undefined, { signal }).catch(() => {});
}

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

/** Turn after turn, until one ends the run. `lockLost`: the platform connection is gone. */
async function run(move: Move, lockLost: () => boolean): Promise<Outcome> {
  const { platform, id, deps } = move;
  let losses = 0;
  let looked = false;
  const onSaved = (): void => {
    losses = 0;
  };
  for (;;) {
    if (deps.signal?.aborted) return { ended: 'stopped' };
    let turn: Turn;
    try {
      const row = await loadMove(platform, id);
      if (!row) throw new Error(`there is no move ${id}`);
      move.row = row;
      const { state } = row;
      if (state !== 'scheduled' && state !== 'copying' && state !== 'ready') return { ended: null };
      const missing = looked ? undefined : await clientUrlsMissing(move);
      looked = true;
      turn = missing ?? (await (state === 'scheduled' ? start(move) : copyOn(move, onSaved)));
      onSaved();
    } catch (error) {
      // Nothing more is written: another run may have the lock by now.
      if (lockLost()) throw error;
      if (deps.signal?.aborted && error === deps.signal.reason) return { ended: 'stopped' };
      if (error instanceof MoveStateError) {
        // The state is as expected, so the connection was not the one that has the lock.
        if (error.found === move.row.state) return { ended: 'lock_lost' };
        // Somebody else changed it: the next turn goes by the state it has now.
        if (error.found !== null) continue;
      }
      if (error instanceof MoveBusyError) {
        turn = await later(move, error.code);
      } else if (isLost(error) && losses < MAX_LOSSES) {
        losses += 1;
        move.log('db.move_lane_lost', { losses });
        await move.closeSides();
        await pause(deps, (losses - 1) * 1_000);
        continue;
      } else {
        await saveError(platform, id, codeOf(error) ?? 'unexpected').catch(() => {});
        throw error;
      }
    }
    if (!turn.again || deps.wait === false) {
      return { ended: deps.signal?.aborted ? 'stopped' : null, ...turn };
    }
    const ms = (turn.at ?? 0) - move.now();
    if (ms > 0) {
      // Nothing is read or written for minutes, and a database without connections may sleep.
      await move.closeSides();
      await pause(deps, ms);
    }
  }
}

const moveLock = (id: string): string => `erp:move:${id.toLowerCase()}`;

/**
 * Takes the move `moveId` as far as it can go, up to `ready` and its window, or does one unit of that
 * (`deps.wait: false`), and answers what comes next. A cause that keeps the move from going on is in
 * `error`, there and in the row; an error nobody foresaw is thrown as well, without a URL or a
 * password. In every case the next run goes on from what is stored.
 */
export async function runMove(
  moveId: string,
  deps: MoveDeps = {},
  limits: MoveLimits = {},
): Promise<MoveRun> {
  const env = commandEnv(undefined, deps.env);
  const write = deps.log ?? ((line: string) => console.log(line));
  const now = deps.clock ?? Date.now;
  const nothing = { next: null, at: null, error: null, refusals: [] } as const;

  const lane = await openPlatformLane(env);
  let lost = false;
  const platform: SqlRunner = {
    async query(text, params) {
      try {
        return await lane.runner.query(text, params);
      } catch (error) {
        lost ||= isLost(error);
        throw error;
      }
    },
  };
  let sides: Promise<MoveSides> | undefined;
  let closing: (() => Promise<void>)[] = [];
  const closeSides = async (): Promise<void> => {
    const opened = closing;
    closing = [];
    sides = undefined;
    await Promise.all(opened.map((close) => close()));
  };
  const openSides = async ({ fromDatabaseId, toDatabaseId }: MoveRow): Promise<MoveSides> => {
    const source = await openCopySide(fromDatabaseId, env, 1);
    closing.push(source.close);
    const target = await openCopySide(toDatabaseId, env, 1);
    closing.push(target.close);
    const guarded = target.lanes.map(
      ({ query }): SqlRunner => ({
        async query(text, params) {
          if (text === 'commit') await platform.query('select 1');
          return query(text, params);
        },
      }),
    );
    return { source, target: { ...target, lanes: guarded } };
  };
  const open = (row: MoveRow): Move => {
    const { id, tenantId: tenant, fromDatabaseId: from, toDatabaseId: to } = row;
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
      sides: () => {
        sides ??= openSides(row);
        return sides;
      },
      closeSides,
      prepared: false,
    };
  };
  const lockLost = (): MoveRun => {
    write(`db.move_lock_lost ${JSON.stringify({ move: moveId })}`);
    return { ...nothing, state: null, ended: 'lock_lost' };
  };
  try {
    if (!(await tryLock(platform, moveLock(moveId)))) {
      write(`db.move_busy ${JSON.stringify({ move: moveId })}`);
      return { ...nothing, state: null, ended: 'busy' };
    }
    try {
      const row = await loadMove(platform, moveId);
      if (!row) throw new Error(`there is no move ${moveId}`);
      const move = open(row);
      const { ended, next = null, at, refusals = [] } = await run(move, () => lost);
      if (ended === 'lock_lost') return lockLost();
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
      if (lost) return lockLost();
      throw error;
    } finally {
      await closeSides();
      await unlock(platform, moveLock(moveId));
    }
  } finally {
    await lane.close();
  }
}

// The window of a tenant move (docs/design/part-30.md 2.21, steps 1 to 3): at the announced time the
// tenant becomes read-only, the last changes are copied and every row is compared; then `switch.ts`
// goes on. Whatever fails before that gives the window up: the tenant writes again on the source, and
// the move is `ready` for another try. So the tenant is kept out no longer than a run works on it, and
// a run that finds it read-only goes on at once, whatever the clock says.
import type { MoveState, SqlRunner } from '../contract.ts';
import { migrationLock, migrationWaitingLock, windowName } from '../migrate.ts';
import { TARGET_NOT_ACTIVE } from '../move-rules.ts';
import { removalBegun } from '../move-schedule.ts';
import type { Throttle } from './bulk.ts';
import type { CleanPoint } from './clean.ts';
import { callHooks } from './hooks.ts';
import { setHosting, WindowLockError } from './hosting.ts';
import type { LostPoint } from './lost.ts';
import type { Move, MoveRefusal } from './move.ts';
import { runningTypeMoves } from './preflight.ts';
import { reportingCopySees } from './reporting-copy.ts';
import {
  ABORT,
  loadMove,
  MoveBusyError,
  type MoveFields,
  type MoveRow,
  MoveStateError,
  type MoveStill,
  setState,
} from './rows.ts';
import { type CopySide, readTenant } from './session.ts';
import {
  codeOf,
  codesOf,
  go,
  isLost,
  later,
  MINUTE,
  pause,
  RETRY,
  refusalsOf,
  type Turn,
} from './turn.ts';
import { verifyAndRepair } from './verify.ts';

/**
 * So many connections to each side check the tables. One, as in the online pass: hashing keeps a processor
 * busy for each, and with four on both sides the API, beside them on four processors, fell behind, and the
 * requests of all tenants waited until the check was over. The window is longer for it.
 */
export const WINDOW_LANES = 1;
/** Nobody was told of a time later than this after the announced one. */
const LATE = 60 * MINUTE;
const COPY_BEHIND = MINUTE;
const ASK_COPY_EVERY = 2_000;
/** So often a run that was stopped tries to give the window up, or to end it, before it ends. */
export const LAST_TRIES = 5;

/** The places a test can stop a run at, in their order; each is called before what it names. */
export const WINDOW_POINTS = [
  'state read_only',
  'source read_only',
  'final round',
  'state verifying',
  'verification',
  'hooks beforeSwitch',
  'state switching',
] as const;
export const GIVE_UP_POINTS = ['target incoming', 'source active', 'state ready'] as const;
export const SWITCH_POINTS = [
  'sequences',
  'epoch',
  'mark targetOpening',
  'target active',
  'route',
  'source moved',
  'mark sourceMoved',
  'queue',
  'mark queueRebuilt',
  'hooks afterSwitch',
] as const;
export type MovePoint =
  | (typeof WINDOW_POINTS)[number]
  | (typeof GIVE_UP_POINTS)[number]
  | (typeof SWITCH_POINTS)[number]
  | CleanPoint
  | LostPoint;

/** The states in which the tenant cannot save. */
export const keepsOut = (state: MoveState): boolean =>
  state === 'read_only' || state === 'verifying' || state === 'switching';

/** Why a window is given up, as a code; `detail` for the log holds table names and counts only. */
export class WindowError extends Error {
  readonly code: string;
  readonly refusals: readonly MoveRefusal[];
  readonly detail: object;
  constructor(code: string, refusals: readonly MoveRefusal[] = [], detail: object = {}) {
    super(`the window of the move was given up (${code})`);
    this.name = 'WindowError';
    this.code = code;
    this.refusals = refusals;
    this.detail = detail;
  }
}

/** The change of state of a run that has the move, and the row it goes on with. */
export async function advance(
  move: Move,
  to: MoveState,
  fields: MoveFields = {},
  still?: MoveStill,
): Promise<void> {
  const { platform, id, row, limits } = move;
  await setState(platform, id, row.state, to, fields, limits.toolLockMs, still);
  move.row = { ...row, ...fields, state: to };
}

// ---------- when ----------

/** `now` counts only for a move nobody was told a time of. */
export const opensNow = ({ deps, row }: Pick<Move, 'deps' | 'row'>): boolean =>
  deps.now === true && row.noticeHours === 0;

export const windowIsDue = (move: Move): boolean =>
  opensNow(move) || move.now() >= move.row.windowAt.getTime();

/** Why the announced time does not count; undefined when it does. */
export function windowRefusal(move: Move): string | undefined {
  const { noticeHours, noticeSentAt, windowAt }: MoveRow = move.row;
  if (noticeHours > 0 && noticeSentAt === null) return 'notice_missing';
  if (!opensNow(move) && move.now() - windowAt.getTime() > LATE) return 'window_missed';
  if (!move.deps.rebuildPointers) return 'rebuild_missing';
  return undefined;
}

/**
 * Waits until the reporting copy of the target refuses the tenant. A report that reads a copy
 * without the tenant's row there would show no rows after the switch, as if that were right.
 */
async function copyIsBehind(move: Move): Promise<Turn | undefined> {
  const { deps, env, row } = move;
  const sees = deps.reportingCopySees ?? reportingCopySees;
  const end = move.now() + COPY_BEHIND;
  while ((await sees(row.tenantId, row.toDatabaseId, env)) === 'behind') {
    const once = deps.wait === false;
    if (once || move.now() >= end) {
      const ms = once ? ASK_COPY_EVERY : RETRY;
      return later(move, 'reporting_behind', [], { next: 'window', ms });
    }
    await pause(deps, ASK_COPY_EVERY);
    move.signal.throwIfAborted();
  }
  return undefined;
}

/** The lock of `pnpm db:migrate`, in each tenant database it changes, and the one of a run that waits. */
const MIGRATE_LOCK = migrationLock('meta');
const MIGRATION_WAITS = migrationWaitingLock('meta');

/**
 * Takes the lock of `pnpm db:migrate` in both databases, shared, so that other moves keep their windows,
 * and answers what lets it go; undefined when a migration is at work. A window that is `new` stands
 * behind a migration that waits as well, else windows that follow each other could keep it out for ever;
 * one that a run left open does not, for its tenant cannot save. The databases are migrated one
 * after the other: a file that changes rows and came to the target first, after the checks, would stand
 * there as applied while the last round or the repair writes the source's old rows over what it changed.
 * After the comparison no row is copied any more, so the switch does not need the lock.
 */
async function keepMigrationsOut(
  move: Move,
  kind: 'new' | 'left open',
): Promise<(() => Promise<void>) | undefined> {
  const { source, target } = await move.sides(WINDOW_LANES);
  const held: SqlRunner[] = [];
  const letIn = async (): Promise<void> => {
    for (const lane of held) {
      // A failure means that the connection is gone, and the lock with it.
      await lane
        .query('select pg_advisory_unlock_shared(hashtextextended($1, 0))', [MIGRATE_LOCK])
        .catch(() => {});
    }
  };
  for (const { lanes } of [source, target]) {
    const lane = lanes[0] as SqlRunner;
    const [row] = await lane.query<{ ok: boolean }>(
      // Both are only tried, and the second one ends with this statement. Shared, so that two windows
      // that ask at once do not take each other for a migration. The name tells the migration who it is.
      `select set_config('application_name', $1, false),
              case when $4::text = 'left open' or pg_try_advisory_xact_lock_shared(hashtextextended($3, 0))
                   then pg_try_advisory_lock_shared(hashtextextended($2, 0)) else false end as ok`,
      [windowName(move.id), MIGRATE_LOCK, MIGRATION_WAITS, kind],
    );
    if (row?.ok !== true) {
      await letIn();
      return undefined;
    }
    held.push(lane);
  }
  return letIn;
}

// ---------- the window ----------

/** Copies what the tenant changed last, every change; throws when the saved copy cannot tell. */
export type FinalRound = (throttle: Throttle) => Promise<void>;

/**
 * Opens the window of a move that is `ready` and due. Undefined: both sides are equal, the tenant is
 * read-only and the state is `switching`; else what keeps the move from it.
 */
export async function openWindow(move: Move, finalRound: FinalRound): Promise<Turn | undefined> {
  if (ABORT in move.row.cursor) return later(move, ABORT, [], { next: 'window' });
  const behind = await copyIsBehind(move);
  if (behind) return behind;
  if (!(await move.keepOnlineOut())) {
    return later(move, 'online_step_running', [], { next: 'window' });
  }
  const letMigrationsIn = await keepMigrationsOut(move, 'new');
  if (!letMigrationsIn) return later(move, 'migration_running', [], { next: 'window' });
  try {
    return await openAlone(move, finalRound);
  } finally {
    await letMigrationsIn();
  }
}

/** The rest of `openWindow`, while no online step and no migration can begin. */
async function openAlone(move: Move, finalRound: FinalRound): Promise<Turn | undefined> {
  // Again, although the run has made them before: a deploy may have come in between.
  const refusals = await refusalsOf(move, { resuming: true });
  if (refusals.length > 0) return later(move, codesOf(refusals), refusals, { next: 'window' });

  await move.at('state read_only');
  move.inWindow = true;
  try {
    const readOnlyStartedAt = new Date(move.now());
    // Only while the window is the one this run found due: staff may have given the move a later
    // one since the row was read (`moves.reschedule`), and were told that it has it.
    await advance(
      move,
      'read_only',
      { readOnlyStartedAt, readOnlyEndedAt: null, error: null },
      { windowAt: move.row.windowAt },
    );
  } catch (error) {
    // Lost: the state may have been stored, which the next connection shows.
    if (move.lost()) throw error;
    move.inWindow = false;
    if (error instanceof MoveStateError && error.code === 'window_changed') {
      // Nothing is wrong and nothing was written: the next turn goes by the new time.
      move.log('db.move_window_changed');
      return go('round');
    }
    const putOff =
      error instanceof MoveBusyError ||
      (error instanceof MoveStateError &&
        (error.code === ABORT || error.code === TARGET_NOT_ACTIVE));
    if (!putOff) throw error;
    return later(move, error.code, [], { next: 'window' });
  }
  move.log('db.move_read_only');
  return closeWindow(move, finalRound);
}

/** The window of a run that has ended in it, from its lock on. */
export async function openWindowAgain(
  move: Move,
  finalRound: FinalRound,
): Promise<Turn | undefined> {
  let letMigrationsIn: (() => Promise<void>) | undefined;
  try {
    try {
      if (ABORT in move.row.cursor) throw new WindowError(ABORT);
      if (!(await move.keepOnlineOut())) throw new WindowError('online_step_running');
      letMigrationsIn = await keepMigrationsOut(move, 'left open');
      if (!letMigrationsIn) throw new WindowError('migration_running');
      // Nobody knows how long ago the run ended, nor what was deployed since.
      const refusals = await refusalsOf(move, { resuming: true });
      if (refusals.length > 0) throw new WindowError(codesOf(refusals), refusals);
    } catch (error) {
      if (move.lost()) throw error;
      return await giveUp(move, error);
    }
    return await closeWindow(move, finalRound);
  } finally {
    await letMigrationsIn?.();
  }
}

async function closeWindow(move: Move, finalRound: FinalRound): Promise<Turn | undefined> {
  const { limits, deps, signal } = move;
  const { tenantId } = move.row;
  // The tenant waits: no row is held back for its neighbours. What protects them is `WINDOW_LANES`.
  const throttle: Throttle = {
    ...deps.throttle,
    rowsPerSecond: 100_000,
    maxActive: Number.POSITIVE_INFINITY,
  };
  try {
    const sides = await move.sides(WINDOW_LANES);
    await move.at('source read_only');
    await move.setSource('read_only', null, { signal, ...limits.windowLock });
    await move.at('final round');
    await noTypeMoves(sides.source, tenantId);
    await finalRound(throttle);
    await move.at('state verifying');
    await advance(move, 'verifying');
    await move.at('verification');
    const result = await verifyAndRepair({ ...sides, tenantId, throttle, signal });
    if (!result.ok) {
      const differing = result.differing.map(({ table, buckets }) => [table, buckets.length]);
      throw new WindowError('verify_failed', [], { buckets: Object.fromEntries(differing) });
    }
    move.log('db.move_verified', { repaired: result.repaired.map(({ table }) => table) });
    await move.at('hooks beforeSwitch');
    const refused = await callHooks(move, 'beforeSwitch');
    if (refused) throw new WindowError(refused.code, [refused]);
    signal.throwIfAborted();
    await move.at('state switching');
    await advance(move, 'switching');
    return undefined;
  } catch (error) {
    if (move.lost()) throw error;
    return giveUp(move, error);
  }
}

/** A type whose rows move between tables just now would leave some of them behind. */
async function noTypeMoves({ lanes: [lane] }: CopySide, tenantId: string): Promise<void> {
  if (!lane) throw new TypeError('the window needs a lane');
  const running = await readTenant(lane, tenantId, (tx) => runningTypeMoves(tx, tenantId));
  if (running.length > 0) throw new WindowError('type_move_running', [], { tables: running });
}

// ---------- giving up ----------

interface Reason {
  code: string;
  /** An error of the engine or the database that has no name here: thrown on when all is done. */
  unforeseen: boolean;
}

function reasonOf(move: Move, error: unknown): Reason {
  const stopped = move.deps.signal;
  if (stopped?.aborted && error === stopped.reason) return { code: 'stopped', unforeseen: false };
  if (isLost(error)) return { code: 'connection_lost', unforeseen: false };
  // As it is: the codes of several refusals in one, which `codeOf` would not take for a code.
  if (error instanceof WindowError) return { code: error.code, unforeseen: false };
  const known = [WindowLockError, MoveStateError, MoveBusyError];
  const unforeseen = !known.some((type) => error instanceof type);
  return { code: codeOf(error) ?? 'unexpected', unforeseen };
}

/**
 * The tenant writes on the source again, out of the `read_only` this move has set. Never over that of a
 * deletion past its line, which stays for good (docs/design/part-11.md 2.10). The two do not meet: no
 * move is made beside such a deletion (`openOperations`), and none comes to its line while a move is
 * open (`beginRemoval` of `@erp/server-admin`). Should it happen all the same, a source that stays shut
 * loses nothing.
 */
export async function letWrite(move: Move): Promise<void> {
  if (await removalBegun(move.platform, move.row.tenantId)) {
    move.log('db.move_source_kept_shut', { error: 'operation_open' });
    return;
  }
  await move.setSource('active', null, move.limits.windowLock);
}

/** The target takes the tenant no more. When it returns that is committed, whatever a run did before. */
export async function shutTarget(move: Move): Promise<void> {
  await move.at('target incoming');
  const [lane] = (await move.sides()).target.lanes;
  if (!lane) throw new TypeError('the window needs a lane');
  await setHosting(lane, move.row.tenantId, 'incoming', null, move.limits.windowLock);
}

/**
 * Ends the window without a switch, and tries that until it works: the source is `active` again,
 * committed first, then the move is `ready`. `targetToo`: the target may be `active` already and
 * becomes `incoming` before that, so that never both sides are.
 */
export async function giveUp(
  move: Move,
  cause: unknown,
  { targetToo = false }: { targetToo?: boolean } = {},
): Promise<Turn> {
  const { platform, id, deps } = move;
  const { code, unforeseen } = reasonOf(move, cause);
  const { refusals = [], detail = {} } = cause instanceof WindowError ? cause : {};
  const event = code === 'verify_failed' ? 'db.move_verify_failed' : 'db.move_window_failed';
  move.log(event, { error: code, ...detail });
  for (let tries = 1; ; tries++) {
    try {
      if (targetToo) await shutTarget(move);
      await move.at('source active');
      await letWrite(move);
      await move.at('state ready');
      // The row as it is: an update before a lost answer may have been written.
      const state = (await loadMove(platform, id))?.state;
      if (state && keepsOut(state)) {
        const fields = { readOnlyEndedAt: new Date(move.now()), error: code };
        await setState(platform, id, state, 'ready', fields);
      }
      break;
    } catch (error) {
      if (move.lost() || (deps.signal?.aborted && tries >= LAST_TRIES)) throw error;
      move.log('db.move_give_up_waits', { error: reasonOf(move, error).code, tries });
      await move.closeSides();
      await pause(deps, Math.min(tries, 10) * 1_000);
    }
  }
  move.row = { ...move.row, state: 'ready', error: code };
  move.inWindow = false;
  move.log('db.move_ready');
  if (unforeseen) throw cause;
  return { next: 'window', at: move.now() + RETRY, again: false, refusals };
}

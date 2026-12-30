// The window (docs/design/part-33.md 2.10): the few seconds in which a `ready` type changes its home.
// Behind the fence the type becomes `switching`, and from that commit on every save of it is refused,
// so nothing is noted any more. What was noted after the line (`verifiedSeq`) is copied once more and
// compared; every other record was compared before and has not changed since. Then the type is
// `moved`. When anything is not right it goes back to `ready`, and saves work again.
//
// A window is known by its `switch_started_at`. Every change after the first asks for it under the
// lock of the placement, so a run whose window was put back meanwhile can end nothing. Copying forward
// reads the shared table by the type as configured, which holds only until the type is `moved`.
import {
  needsVacuum,
  type OutboxEvent,
  type TenantReadTx,
  type TenantWriteTx,
  TransactionTimeoutError,
} from '@erp/db';
import { CHECK_ROUNDS, countsAreFresh, tooManyNoted } from './check.ts';
import {
  TYPE_MOVE_BATCH,
  TYPE_MOVE_CHECK_RANGE,
  TYPE_MOVE_FENCE_MAX_MS,
  TYPE_MOVE_WINDOW_MAX_MS,
  TYPE_MOVE_WINDOW_ROOM_MS,
  TYPE_MOVE_WINDOW_ROWS,
} from './constants.ts';
import { nextBatch } from './copy.ts';
import { type PlacementState, windowIsStale } from './decide.ts';
import {
  batchFor,
  changeFenced,
  changeMove,
  liveColumns,
  type MoveApply,
  type MoveContext,
  type MoveError,
  type MovePlacement,
  type MoveWrite,
  readPlacement,
  timeOf,
} from './engine.ts';
import { copyIds, deleteGone, digestIds } from './sql.ts';

const READY: readonly PlacementState[] = ['ready'];
const SWITCHING: readonly PlacementState[] = ['switching'];
/** With less than this left of the run right after the switch, the type goes back at once. */
const LEAST_AFTER_SWITCH_MS = 3_000;
/** What is kept of the run to put the type back. */
const PUT_BACK_MS = 1_000;
/** The abandoned window with this number fails the move. */
const MAX_FAILED_WINDOWS = 3;

export type WindowOutcome = 'moved' | 'abandoned' | 'failed' | 'not_ready';
/**
 * `not_ready`: `time`, `counts`, `vacuum`, `fence`, `notes`, or `state` when the type is not `ready`.
 * `abandoned` and `failed`: `time`, `difference`, `error`, or `state` when another run ended the
 * window.
 */
export type WindowReason =
  | 'time'
  | 'counts'
  | 'vacuum'
  | 'fence'
  | 'notes'
  | 'state'
  | 'difference'
  | 'error';

export interface WindowResult {
  outcome: WindowOutcome;
  reason?: WindowReason;
  /** From the commit after which saves are refused to the one after which they work; 0 without. */
  windowMs: number;
  /** The longest wait for the exclusive lock of any attempt; 0 when the fence was not granted. */
  longestLockWaitMs: number;
}

export interface WindowOptions {
  /** Written with the switch: the job's event for itself, so that another run follows one that dies. */
  events?: OutboxEvent[];
  /** What is left of the run. */
  remainingMs: () => number;
}

/** An open window of this run. */
interface Window {
  ctx: MoveContext;
  /** Its `switch_started_at`. */
  startedAt: string | null;
  lockWaitMs: number;
  /** Since the commit of the switch. */
  elapsedMs: () => number;
  timeUp: () => boolean;
}

/** The time of the window is used up. */
class WindowTimeUp extends Error {}
/** Records that differ after every round; the first of them. */
class WindowDifference extends Error {
  constructor(readonly recordId: string) {
    super('records of the window stay different');
  }
}
/** The window is not this run's any more. */
class WindowLost extends Error {
  constructor(readonly at: MovePlacement | null) {
    super('another run ended the window');
  }
}

const log = (event: 'moved' | 'window_abandoned', fields: Record<string, unknown>): void =>
  console.log(`typemove.${event} ${JSON.stringify(fields)}`);

const notReady = (reason: WindowReason, longestLockWaitMs = 0, windowMs = 0): WindowResult => ({
  outcome: 'not_ready',
  reason,
  windowMs,
  longestLockWaitMs,
});

// ---------- before the window ----------

/** What a look without a lock already says against a window. */
function lookBefore(ctx: MoveContext): Promise<WindowReason | null> {
  return ctx.db.read(async (tx) => {
    const at = await readPlacement(tx, ctx.type.id);
    if (at?.state !== 'ready' || at.table === null) return 'state';
    if (!countsAreFresh(at.progress, await timeOf(ctx, tx))) return 'counts';
    return (await needsVacuum(tx, at.table, at.copyStartedAt)) ? 'vacuum' : null;
  });
}

/** `ready` to `switching` behind the fence, unless too much is noted; the window, or why not. */
async function open(ctx: MoveContext, opts: WindowOptions): Promise<Window | WindowResult> {
  let refused: WindowReason | null = null;
  const fence = await changeFenced(
    ctx,
    { name: 'openWindow', from: READY },
    async (tx, at) => {
      refused = null;
      const live = await liveColumns(tx, ctx.type.id);
      const most = batchFor(live.length, TYPE_MOVE_WINDOW_ROWS);
      if (await tooManyNoted(tx, ctx.type.id, at.progress.verifiedSeq, most)) refused = 'notes';
      // Another run may count them anew since the look before.
      else if (!countsAreFresh(at.progress, await timeOf(ctx, tx))) refused = 'counts';
      if (refused) return null;
      const { events } = opts;
      return { event: 'changed', to: ['switching'], switchStarted: true, events, counts: {} };
    },
    { maxWaitMs: TYPE_MOVE_FENCE_MAX_MS },
  );
  const committed = performance.now();
  if (!fence.granted) return notReady('fence');
  const lockWaitMs = Math.round(fence.longestWaitMs);
  const { wrote, at } = fence.result;
  if (!wrote || !at) return notReady(refused ?? 'state', lockWaitMs);
  const elapsedMs = () => performance.now() - committed;
  return {
    ctx,
    startedAt: at.switchStartedAt,
    lockWaitMs,
    elapsedMs,
    timeUp: () => elapsedMs() >= TYPE_MOVE_WINDOW_MAX_MS || opts.remainingMs() <= PUT_BACK_MS,
  };
}

// ---------- in the window ----------

/** `tx` with a look at the time before each statement. */
const timed = (w: Window, tx: TenantWriteTx): TenantWriteTx => ({
  ...tx,
  query: async (text, params) => {
    if (w.timeUp()) throw new WindowTimeUp();
    return tx.query(text, params);
  },
});

/** One change of the window, which must still be this run's and have time left. */
async function step(w: Window, name: string, apply: MoveApply): Promise<void> {
  if (w.timeUp()) throw new WindowTimeUp();
  let own = false;
  const { at } = await changeMove(w.ctx, { name, from: SWITCHING }, async (tx, placement) => {
    own = placement.switchStartedAt === w.startedAt;
    if (!own) return null;
    if (w.timeUp()) throw new WindowTimeUp();
    return apply(timed(w, tx), placement);
  });
  if (!own) throw new WindowLost(at);
}

/** Every record noted after the line. Nothing is noted while the type switches: the list is whole. */
async function notedIds(w: Window): Promise<string[]> {
  let ids: string[] = [];
  await step(w, 'windowNotes', async (tx, at) => {
    const rows = await tx.query<{ id: string }>(
      `select distinct d.id::text as id from tenant.record_type_move_dirty d
        where d.tenant_id = $1::uuid and d.type_id = $2::uuid and d.seq > $3::bigint
        order by id`,
      [tx.tenantId, w.ctx.type.id, at.progress.verifiedSeq],
    );
    ids = rows.map((r) => r.id);
    return null;
  });
  return ids;
}

/** Copies the records again, some per change; one that is gone for good is deleted in the table. */
async function copyAgain(w: Window, name: string, ids: readonly string[]): Promise<void> {
  for (let done = 0; done < ids.length; ) {
    let next = done;
    await step(w, name, async (tx, at) => {
      const { pair, limit } = await nextBatch(w.ctx, tx, at, TYPE_MOVE_BATCH);
      const batch = ids.slice(done, done + limit);
      next = done + batch.length;
      const copied = new Set(await copyIds(tx, pair, batch));
      const gone = batch.filter((id) => !copied.has(id));
      const deleted = gone.length > 0 ? await deleteGone(tx, pair, gone) : [];
      return { event: 'copied', counts: { copied: copied.size, deleted: deleted.length } };
    });
    done = next;
  }
}

/** Those of `ids` that differ between the two tables. It writes nothing. */
async function differingOf(w: Window, ids: readonly string[]): Promise<string[]> {
  const differing: string[] = [];
  for (let done = 0; done < ids.length; ) {
    let next = done;
    await step(w, 'windowCheck', async (tx, at) => {
      const { pair, limit } = await nextBatch(w.ctx, tx, at, TYPE_MOVE_CHECK_RANGE);
      const batch = ids.slice(done, done + limit);
      next = done + batch.length;
      const rows = await digestIds(tx, pair, batch);
      differing.push(...rows.filter((r) => r.source !== r.target).map((r) => r.id));
      return null;
    });
    done = next;
  }
  return differing;
}

/** The last changes are copied and compared, then the type is `moved`; how many records it has. */
async function finish(w: Window): Promise<number> {
  const noted = await notedIds(w);
  await copyAgain(w, 'windowCopy', noted);
  let differing = await differingOf(w, noted);
  for (let round = 1; differing.length > 0; round += 1) {
    if (round > CHECK_ROUNDS) throw new WindowDifference(differing[0] as string);
    await copyAgain(w, 'windowRepair', differing);
    differing = await differingOf(w, differing);
  }
  let rows = 0;
  await step(w, 'moved', async (_tx, at) => {
    rows = at.progress.total;
    const waiting = (at.lastError as { code?: unknown } | null)?.code === 'window_waiting';
    const windowMs = Math.round(w.elapsedMs());
    return {
      event: 'changed',
      to: ['moved'],
      moved: true,
      failedWindows: 0,
      progress: { ...at.progress, windowMs, lockWaitMs: w.lockWaitMs },
      ...(waiting ? { lastError: null } : {}),
      counts: { noted: noted.length },
    };
  });
  return rows;
}

// ---------- the way back ----------

/** `switching` to `ready`, counted; the third time on to `failed` with `error`. */
function abandoned(at: MovePlacement, error: MoveError): MoveWrite {
  const failedWindows = at.failedWindows + 1;
  const fails = failedWindows >= MAX_FAILED_WINDOWS;
  return {
    event: 'changed',
    to: fails ? ['ready', 'failed'] : ['ready'],
    failedWindows,
    ...(fails ? { lastError: error } : {}),
    counts: { failedWindows },
  };
}

/** The time was used up between two statements, or a limit of the database ended one of them. */
const isOutOfTime = (error: unknown): boolean =>
  error instanceof WindowTimeUp ||
  error instanceof TransactionTimeoutError ||
  (error as { code?: unknown } | null | undefined)?.code === '57014';

function reasonOf(error: unknown): { reason: WindowReason; lastError: MoveError } {
  if (isOutOfTime(error)) {
    return { reason: 'time', lastError: { code: 'window_timeout' } };
  }
  if (error instanceof WindowDifference) {
    const { recordId } = error;
    return { reason: 'difference', lastError: { code: 'check_failed', recordId } };
  }
  return { reason: 'error', lastError: { code: 'check_failed' } };
}

/** What names an error in a log: its SQLSTATE, or its class. Its text can repeat values. */
function errorName(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (typeof code === 'string' && /^[0-9A-Z_]{1,40}$/.test(code)) return code;
  return error instanceof Error ? error.name : 'unknown';
}

const isMovedBy = (w: Window, at: MovePlacement | null): boolean =>
  at?.state === 'moved' && at.switchStartedAt === w.startedAt;

const resultOf = (w: Window, outcome: WindowOutcome, reason?: WindowReason): WindowResult => ({
  outcome,
  ...(reason ? { reason } : {}),
  windowMs: Math.round(w.elapsedMs()),
  longestLockWaitMs: w.lockWaitMs,
});

function moved(w: Window, rows: number): WindowResult {
  const result = resultOf(w, 'moved');
  const { windowMs, longestLockWaitMs } = result;
  const { db, type } = w.ctx;
  log('moved', { tenantId: db.tenantId, typeId: type.id, windowMs, longestLockWaitMs, rows });
  return result;
}

/** The window ended without this run, which did nothing about it. */
const endedElsewhere = (w: Window, at: MovePlacement | null): WindowResult =>
  resultOf(w, at?.state === 'failed' ? 'failed' : 'abandoned', 'state');

/** Puts the type back after `error`. When that fails too it throws, and `resetStaleWindow` follows. */
async function abandon(w: Window, error: unknown): Promise<WindowResult> {
  const { ctx } = w;
  const { reason, lastError } = reasonOf(error);
  const stage = { name: 'abandonWindow', from: SWITCHING };
  const { wrote, at } = await changeMove(ctx, stage, async (_tx, placement) =>
    placement.switchStartedAt === w.startedAt ? abandoned(placement, lastError) : null,
  );
  if (!wrote || !at) {
    // The last change was committed, and only its answer was lost.
    return at && isMovedBy(w, at) ? moved(w, at.progress.total) : endedElsewhere(w, at);
  }
  const result = resultOf(w, at.state === 'failed' ? 'failed' : 'abandoned', reason);
  log('window_abandoned', {
    tenantId: ctx.db.tenantId,
    typeId: ctx.type.id,
    reason,
    ...(reason === 'error' ? { error: errorName(error) } : {}),
    windowMs: result.windowMs,
    failedWindows: at.failedWindows,
    state: at.state,
  });
  return result;
}

/** The switch was committed too late in the run: back at once, and no failed window. */
async function goBack(w: Window): Promise<WindowResult> {
  const stage = { name: 'closeWindow', from: SWITCHING };
  await changeMove(w.ctx, stage, async (_tx, at) =>
    at.switchStartedAt === w.startedAt ? { event: 'changed', to: ['ready'], counts: {} } : null,
  );
  return notReady('time', w.lockWaitMs, Math.round(w.elapsedMs()));
}

// ---------- the two calls ----------

/**
 * Switches a `ready` type to its own table in this run, or leaves it `ready`. `not_ready`: no
 * window was opened, and none is counted as failed. `abandoned`: the type is `ready` again;
 * `failed`: that was the third time. It throws when the switch itself fails or the type cannot be
 * put back; `resetStaleWindow` then does it from the next run.
 */
export async function runWindow(ctx: MoveContext, opts: WindowOptions): Promise<WindowResult> {
  if (opts.remainingMs() < TYPE_MOVE_WINDOW_ROOM_MS) return notReady('time');
  const against = await lookBefore(ctx);
  if (against) return notReady(against);
  const w = await open(ctx, opts);
  if ('outcome' in w) return w;
  if (opts.remainingMs() < LEAST_AFTER_SWITCH_MS) return goBack(w);
  try {
    return moved(w, await finish(w));
  } catch (error) {
    return error instanceof WindowLost ? endedElsewhere(w, error.at) : abandon(w, error);
  }
}

/**
 * Puts a type back that a run left `switching` when it died, counted as a failed window; the third
 * time the move fails. True when it did.
 */
export async function resetStaleWindow(ctx: MoveContext): Promise<boolean> {
  const stage = { name: 'resetWindow', from: SWITCHING };
  const { wrote, at } = await changeMove(ctx, stage, async (tx: TenantReadTx, placement) => {
    const { switchStartedAt } = placement;
    const now = await timeOf(ctx, tx);
    const stale = switchStartedAt === null || windowIsStale(new Date(switchStartedAt), now);
    return stale ? abandoned(placement, { code: 'window_timeout' }) : null;
  });
  if (!wrote || !at) return false;
  log('window_abandoned', {
    tenantId: ctx.db.tenantId,
    typeId: ctx.type.id,
    reason: 'stale',
    failedWindows: at.failedWindows,
    state: at.state,
  });
  return true;
}

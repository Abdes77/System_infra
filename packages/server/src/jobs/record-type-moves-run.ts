// The job `recordTypeMoves.run` (docs/design/part-33.md 2.10 to 2.13): it carries the record types of one
// tenant that are on their way to a table of their own, one short slice a run, from `created` to
// `moved` and cleaned. Every stage is a function of `@erp/records`; this job only chooses the next one.
//
// A run reads the tenant and the requests of staff, does one slice for the type whose last slice is
// oldest, notes the time of it on the placement (`progress.sliceAt`), mirrors the placement and looks
// again at what there is to do. It asks for a continuation while there is something to do within ten
// minutes; anything later is found by `recordTypeMoves.watch`, which also starts the first run. What is
// decided here is decided on the placement as a stage finds it under its lock, so a run that was killed,
// or a second one beside it, repeats nothing.
//
// Two runs at once do not both go on: the one that ends second finds a slice noted after its own start
// and stops. A failure of the move is a state of the placement and no error; an error of the database is
// thrown, and the queue tries again. While the workspace itself is moved to another database, or a restore
// holds its locks, the run comes back after a minute and nothing counts as failed.
//
// The changes are committed by `commitChange` on `ctx.db`, never by `ctx.commit`: that one records the
// event as done with the first change, and the continuation would be skipped.
import {
  isWriteHeldUp,
  needsVacuum,
  platformApi,
  type RecordTypeMoveRequests,
  type RecordTypeMovesFor,
  TenantMovingError,
  TransactionTimeoutError,
} from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName, jobEvent } from '@erp/jobs';
import {
  batchFor,
  cancelMove,
  catchUpSlice,
  changeMove,
  checkSlice,
  cleanMoved,
  copySlice,
  countSlice,
  countsAreFresh,
  type FillBudget,
  fillSlice,
  finishCheck,
  hasWork,
  isNewRequest,
  keepReady,
  liveColumns,
  MOVE_CHECKED,
  MOVE_CHECKING,
  MOVE_COPIED,
  type MoveContext,
  MoveNotSplitError,
  type MovePlacement,
  type MoveSlice,
  mayOpenWindow,
  type PlacementState,
  readPlacement,
  resetStaleWindow,
  retryMove,
  runWindow,
  type SchemaView,
  startCheck,
  startCopy,
  stripSlice,
  TYPE_MOVE_STALE_MS,
  TYPE_MOVE_WINDOW_ROOM_MS,
  TYPE_MOVE_WINDOW_ROWS,
  tooManyNoted,
  type WindowReason,
} from '@erp/records';
import { defaultSchemaOf } from '../usage-sweep.ts';
import {
  goneType,
  type Look,
  logFailed,
  look,
  NO_REQUESTS,
  type Placement,
  RECORD_TYPE_MOVES_RUN_JOB,
  reportType,
} from './record-type-moves-watch.ts';
import { runBudget } from './records-index-fill.ts';

/** The time one slice aims at; the minute route has 12 seconds for the jobs of everybody. */
export const RECORD_TYPE_MOVES_SLICE_MS = 5_000;
/** What is kept of the run to note the slice and to report it. */
const AFTER_SLICE_MS = 1_000;
/** With less than this left of the run nothing is begun. */
const LEAST_MS = 2_000;
/** Work that may wait this long is the watch's: it starts a run every ten minutes. */
const WATCH_MS = 600_000;
/** A type with such work gets its turn beside the others once its last slice is older than this. */
const TURN_MS = 300_000;
/** The pause before a window is tried again. */
const WINDOW_PAUSE_MS = 5_000;
/** The run that follows one that dies in its window; by then the window is stale. */
const AFTER_DEATH_MS = 30_000;
/** After this long without the window it may have, the placement says so. */
const WINDOW_WAITING_MS = 3_600_000;
/** The workspace is being moved, or a restore holds its locks. */
const HELD_UP: JobResult = { again: { afterSeconds: 60 } };

export type MoverContext = Pick<JobContext, 'db' | 'actor' | 'signal' | 'remainingMs'>;

export interface MoverOptions {
  /** The record types of a tenant; default the published configuration (none when it has none). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/** The states a cancel ends, and in which a type that left the configuration is cancelled. */
const ENDABLE: ReadonlySet<PlacementState> = new Set<PlacementState>([
  'planned',
  'created',
  'copying',
  'ready',
  'failed',
]);
/** The states a slice is noted in: all it can leave a type in. */
const SLICED: readonly PlacementState[] = [
  'created',
  'copying',
  'ready',
  'switching',
  'moved',
  'failed',
  'cancelled',
];

/** What a `ready` type that may have its window needs next. */
type BeforeWindow = 'notes' | 'vacuum' | 'counts' | 'window';

/** A placement with something to do. */
interface Task {
  at: Placement;
  /** 0: at once. */
  waitMs: number;
  /** Of a `ready` type whose window is allowed. */
  next?: BeforeWindow;
}

/** A stage found the tenant's locks held for longer than a write waits. */
class SliceHeldUp extends Error {}

const more = async (slice: Promise<MoveSlice>): Promise<boolean> => {
  const done = await slice;
  if (done.heldUp) throw new SliceHeldUp();
  return done.more;
};

const log = (event: string, fields: Record<string, unknown>): void =>
  console.log(`typemove.${event} ${JSON.stringify(fields)}`);

const codeOf = (error: unknown): unknown =>
  (error as { code?: unknown } | null | undefined)?.code ?? null;

const lastSliceMs = ({ progress }: Placement): number => Date.parse(progress.sliceAt ?? '') || 0;

/** The watch's work, done here once a run or when it is this type's turn. */
const isIdle = (task: Task): boolean => task.waitMs >= WATCH_MS;

/** One run: who runs, what is published and what staff ask for. */
class Mover {
  #requests: ReadonlyMap<string, RecordTypeMoveRequests> = new Map();
  #settings: RecordTypeMovesFor['settings'];
  readonly #budget: FillBudget;

  constructor(
    readonly ctx: MoverContext,
    readonly schema: SchemaView,
    platform: RecordTypeMovesFor,
    /** When this run began, by the clock of the tenant's database. */
    readonly began: Date,
  ) {
    this.#settings = platform.settings;
    this.take(platform);
    const sliceMs = Math.min(RECORD_TYPE_MOVES_SLICE_MS, ctx.remainingMs() - AFTER_SLICE_MS);
    this.#budget = runBudget(Date.now(), Math.max(0, sliceMs), ctx.signal);
  }

  /** The requests and the settings as they are now. */
  take({ settings, items }: RecordTypeMovesFor): void {
    this.#settings = settings;
    this.#requests = new Map(items.map((item) => [item.typeId, item]));
  }

  requestsOf(typeId: string): Omit<RecordTypeMoveRequests, 'typeId'> {
    return this.#requests.get(typeId) ?? NO_REQUESTS;
  }

  isGone(typeId: string): boolean {
    return !this.schema.types.some((t) => t.id === typeId);
  }

  /** What a stage gets; a type that left the configuration is only its id. */
  stage(typeId: string): MoveContext {
    const type = this.schema.types.find((t) => t.id === typeId) ?? goneType(typeId);
    return { db: this.ctx.db, type, actor: this.ctx.actor, budget: this.#budget };
  }

  /** Another stage may begin in this slice. */
  hasRoom(): boolean {
    return this.#budget.remainingMs() > 0 && this.ctx.remainingMs() >= LEAST_MS;
  }

  // ---------- what there is to do ----------

  async tasksOf(at: Look): Promise<Task[]> {
    const tasks: Task[] = [];
    for (const p of at.placements.values()) {
      const task = await this.#taskOf(p, at);
      if (task) tasks.push(task);
    }
    return tasks;
  }

  async #taskOf(at: Placement, { split, now }: Look): Promise<Task | null> {
    const { state, progress, switchStartedAt } = at;
    if (this.#isCancelled(at) || (state === 'cancelled' && progress.emptying)) {
      return { at, waitMs: 0 };
    }
    // In any other layout nothing is noted, so nothing may be copied.
    if (!split) return null;
    if (ENDABLE.has(state) && this.isGone(at.typeId)) return { at, waitMs: 0 };
    if (state === 'switching') {
      // The run that opened the window ends it, or died: one look more once that is certain.
      const age = switchStartedAt ? now.getTime() - switchStartedAt.getTime() : Infinity;
      return { at, waitMs: Math.max(0, TYPE_MOVE_STALE_MS + 1 - age) };
    }
    const requests = this.requestsOf(at.typeId);
    const { work, waitMs = 0 } = hasWork(at, at.columns, requests, this.#settings, now);
    if (!work) return null;
    if (state !== 'ready' || waitMs > 0) return { at, waitMs };
    const next = await this.#beforeWindow(at.typeId, now);
    return next && { at, next, waitMs: next === 'vacuum' ? WATCH_MS : 0 };
  }

  #isCancelled({ state, typeId, progress }: Placement): boolean {
    const { cancelRequestedAt } = this.requestsOf(typeId);
    return ENDABLE.has(state) && isNewRequest(cancelRequestedAt, progress.answered.cancelAt);
  }

  /**
   * What stands between a `ready` type and its window, the first that applies; null when it is not
   * `ready` any more. The notes are judged by the function the window asks: a type refused there would
   * otherwise not be worked off here. Fewer notes than that are the window's own work, for under
   * constant saves there always are some. The counts come last: they would grow old beside a vacuum.
   */
  #beforeWindow(typeId: string, now: Date): Promise<BeforeWindow | null> {
    return this.ctx.db.read(async (tx) => {
      const at = await readPlacement(tx, typeId);
      if (at?.state !== 'ready' || at.table === null) return null;
      const columns = (await liveColumns(tx, typeId)).length;
      const most = batchFor(columns, TYPE_MOVE_WINDOW_ROWS);
      if (await tooManyNoted(tx, typeId, at.progress.verifiedSeq, most)) return 'notes';
      if (await needsVacuum(tx, at.table, at.copyStartedAt)) return 'vacuum';
      return countsAreFresh(at.progress, now) ? 'window' : 'counts';
    });
  }

  // ---------- one slice ----------

  /**
   * One slice of a type, the first stage that applies. Answers after how many milliseconds the type
   * wants the next one, null for not before the watch, undefined for what `tasksOf` says then.
   */
  async slice({ at, next }: Task, now: Date): Promise<number | null | undefined> {
    const { typeId, state, progress } = at;
    const stage = this.stage(typeId);
    const { cancelRequestedAt, retryRequestedAt, confirmedAt } = this.requestsOf(typeId);
    const { answered } = progress;
    if (state === 'switching') {
      await resetStaleWindow(stage);
    } else if (state === 'cancelled') {
      // To the end of the emptying; the time only says that no new cancel is answered by it.
      await more(cancelMove(stage, new Date(answered.cancelAt ?? 0)));
    } else if (cancelRequestedAt && this.#isCancelled(at)) {
      await more(cancelMove(stage, cancelRequestedAt));
    } else if (ENDABLE.has(state) && this.isGone(typeId)) {
      // A time of the platform row, and that of the request this move was made for: the same request
      // must not count as a new one when the type is published again.
      await more(cancelMove(stage, new Date(answered.requestedAt ?? 0), 'unknown_type'));
    } else if (state === 'failed') {
      if (retryRequestedAt) await more(retryMove(stage, retryRequestedAt, confirmedAt));
    } else if (state === 'created') {
      await more(startCopy(stage));
    } else if (state === 'copying') {
      await this.#copy(stage, progress.stage);
    } else if (state === 'moved') {
      for (const tidy of [fillSlice, stripSlice, cleanMoved]) {
        if (!this.hasRoom() || (await more(tidy(stage)))) break;
      }
    } else if (state === 'ready') {
      return this.#ready(at, stage, next, now);
    }
    return undefined;
  }

  async #copy(stage: MoveContext, done: string | undefined): Promise<void> {
    if (done === undefined) {
      await more(copySlice(stage));
    } else if (done === MOVE_CHECKING) {
      if (!(await more(checkSlice(stage))) && this.hasRoom()) await more(finishCheck(stage));
    } else if (!(await more(catchUpSlice(stage))) && this.hasRoom()) {
      if (done === MOVE_COPIED) await more(startCheck(stage));
      // Until its table is vacuumed the type stays as it is, caught up at each call.
      if (done === MOVE_CHECKED) await more(finishCheck(stage));
    }
  }

  async #ready(
    at: Placement,
    stage: MoveContext,
    next: BeforeWindow | undefined,
    now: Date,
  ): Promise<number | null | undefined> {
    if (next === 'vacuum') {
      await this.windowWaits(at, 'vacuum', now);
      return null;
    }
    if (next === 'counts') {
      await more(countSlice(stage));
      return 0;
    }
    if (next !== 'window') {
      await more(keepReady(stage));
      return next === 'notes' ? 0 : undefined;
    }
    const runAt = new Date(Date.now() + AFTER_DEATH_MS);
    const { outcome, reason } = await runWindow(stage, {
      remainingMs: () => this.ctx.remainingMs(),
      events: [jobEvent(RECORD_TYPE_MOVES_RUN_JOB, {}, { runAt })],
    });
    if (outcome !== 'not_ready') return undefined;
    await this.windowWaits(at, reason ?? 'time', now);
    if (reason === 'state') throw new OtherRun();
    return reason === 'vacuum' ? null : WINDOW_PAUSE_MS;
  }

  /**
   * A window that is allowed did not open. Each time a line in the log, and after an hour the code on
   * the placement, which the switch takes away: in production all jobs share the 12 seconds of the
   * minute route, and others can use up the room minute after minute.
   */
  async windowWaits(at: Placement, reason: WindowReason, now: Date): Promise<void> {
    const { typeId } = at;
    const waitedMs = Math.max(0, now.getTime() - this.#allowedSince(at, now));
    const seconds = Math.floor(waitedMs / 1_000);
    log('window_waiting', { tenantId: this.ctx.db.tenantId, typeId, reason, seconds });
    if (waitedMs < WINDOW_WAITING_MS) return;
    const code = 'window_waiting';
    await changeMove(
      this.stage(typeId),
      { name: 'windowWaiting', from: ['ready'] },
      async (_tx, placement) =>
        codeOf(placement.lastError) === code
          ? null
          : { event: 'changed', lastError: { code }, counts: {} },
    );
  }

  /** Since when the window of a `ready` type is allowed: its confirmation, or these quiet hours. */
  #allowedSince({ typeId, progress, readyAt }: Placement, now: Date): number {
    const { confirmedAt } = this.requestsOf(typeId);
    const asked = mayOpenWindow({
      ...this.#settings,
      autoSwitch: false,
      hour: now.getUTCHours(),
      readyAt,
      confirmedAt,
      answeredConfirmedAt: progress.answered.confirmedAt,
    });
    let since = confirmedAt?.getTime() ?? 0;
    if (!asked) {
      since = new Date(now).setUTCHours(this.#settings.quietFrom, 0, 0, 0);
      if (since > now.getTime()) since -= 86_400_000;
    }
    return Math.max(since, readyAt?.getTime() ?? 0);
  }

  // ---------- after the slice ----------

  /**
   * Notes the slice on the placement and logs what it came to, also when another run noted one since
   * this run began: that one may have looked before the type failed here. Throws `OtherRun` then, and
   * when another run holds the lock of the placement for longer than a statement waits: this change has
   * nothing else to wait for. The times are of one clock, that of the tenant's database.
   */
  async note(before: Placement): Promise<void> {
    const { typeId } = before;
    let other = false;
    const { at } = await changeMove(
      this.stage(typeId),
      { name: 'slice', from: SLICED, anyLayout: true },
      async (tx, { progress }) => {
        other = Date.parse(progress.sliceAt ?? '') > this.began.getTime();
        if (other) return null;
        const [clock] = await tx.query<{ now: Date }>('select clock_timestamp() as now');
        if (!clock) throw new Error('recordTypeMoves.run: no answer');
        const sliceAt = new Date(clock.now).toISOString();
        return { event: 'changed', progress: { ...progress, sliceAt }, counts: {} };
      },
    ).catch((error) => {
      const waited = error instanceof TransactionTimeoutError || codeOf(error) === '57014';
      throw waited && !isWriteHeldUp(error) ? new OtherRun() : error;
    });
    logState(this.ctx.db.tenantId, before, at);
    if (other) throw new OtherRun();
  }

  /** When the next run is due: `own` is what the slice of `typeId` answered. */
  nextRun(
    tasks: readonly Task[],
    now: Date,
    typeId?: string,
    own?: number | null | undefined,
  ): JobResult {
    const waits: number[] = typeof own === 'number' ? [own] : [];
    for (const task of tasks) {
      if (task.at.typeId === typeId) {
        if (own === undefined && !isIdle(task)) waits.push(task.waitMs);
      } else if (isIdle(task)) {
        // The next run gives it its turn; of its own such a type keeps no chain of runs going.
        if (now.getTime() - lastSliceMs(task.at) > TURN_MS) waits.push(0);
      } else if (task.next === 'window') {
        waits.push(Math.max(0, lastSliceMs(task.at) + WINDOW_PAUSE_MS - now.getTime()));
      } else {
        waits.push(task.waitMs);
      }
    }
    if (waits.length === 0) return;
    const waitMs = Math.min(...waits);
    return { again: waitMs > 0 ? { afterSeconds: Math.ceil(waitMs / 1_000) } : {} };
  }
}

/** Another run is at work on the same type and goes on; this one has nothing to add. */
class OtherRun extends Error {}

/**
 * The tasks whose turn it is, the one with the oldest slice first, a window left open before all: no
 * save of that type works. When nothing else is to be done, one of those that may wait for the watch.
 */
function turnsOf(tasks: readonly Task[], now: Date): Task[] {
  const byAge = [...tasks].sort(
    (a, b) =>
      Number(b.at.state === 'switching') - Number(a.at.state === 'switching') ||
      lastSliceMs(a.at) - lastSliceMs(b.at),
  );
  const due = byAge.filter((t) =>
    isIdle(t) ? now.getTime() - lastSliceMs(t.at) > TURN_MS : t.waitMs === 0,
  );
  return due.length > 0 ? due : byAge.filter(isIdle).slice(0, 1);
}

/** What the log says of a type that the slice brought to `ready` or `failed`. */
function logState(tenantId: string, before: Placement, at: MovePlacement | null): void {
  const { typeId } = before;
  if (at?.state === 'ready' && before.state === 'copying') {
    log('ready', { tenantId, typeId, rows: at.progress.total });
  }
  if (at?.state === 'failed' && before.state !== 'failed') {
    logFailed(tenantId, typeId, at.lastError);
  }
}

async function oneRun(ctx: MoverContext, options: MoverOptions): Promise<JobResult> {
  const { db } = ctx;
  const before = await look(db);
  if (before.placements.size === 0) return;
  const schema = await (options.schemaOf ?? defaultSchemaOf)(db.tenantId);
  const asked = () => platformApi().record_type_moves_for(db.tenantId);
  const mover = new Mover(ctx, schema, await asked(), before.now);
  const tasks = await mover.tasksOf(before);
  const turns = turnsOf(tasks, before.now);
  let [task] = turns;
  if (!task) return mover.nextRun(tasks, before.now);
  if (ctx.remainingMs() < LEAST_MS) return { again: {} };

  // The types to mirror: also one whose wait for its window was written beside the slice.
  const touched = new Set([task.at.typeId]);
  let own: number | null | undefined;
  let waits = false;
  if (task.next === 'window' && ctx.remainingMs() < TYPE_MOVE_WINDOW_ROOM_MS) {
    await mover.windowWaits(task.at, 'time', before.now);
    // The type keeps its place, so the next run tries its window first; another one has this run.
    const other = turns.find((t) => t.next !== 'window');
    if (other) task = other;
    else {
      waits = true;
      own = WINDOW_PAUSE_MS;
    }
  }
  const { typeId } = task.at;
  touched.add(typeId);
  try {
    if (!waits) own = await mover.slice(task, before.now);
    // The run was given up: what it would write now is the next one's.
    if (ctx.signal.aborted) return;
    await mover.note(task.at);
  } catch (error) {
    if (!ctx.signal.aborted) await afterFailure(mover, task.at, error);
    throw error;
  }
  const after = await look(db);
  for (const id of touched) await reportType(db, id, after, schema);
  // Asked anew: a click since this run began may have started a run that ends because of this one.
  mover.take(await asked());
  return mover.nextRun(await mover.tasksOf(after), after.now, typeId, own);
}

/** The run does nothing more here, and no attempt is used up. */
const isPause = (error: unknown): boolean =>
  error instanceof SliceHeldUp || error instanceof TenantMovingError || isWriteHeldUp(error);

/**
 * A slice that ended with an error is reported too, and noted, so that the other types get their turn
 * before this one is tried again. What fails here says less than the error itself.
 */
async function afterFailure(mover: Mover, at: Placement, error: unknown): Promise<void> {
  const { db } = mover.ctx;
  const { typeId } = at;
  const noted = isPause(error) || error instanceof OtherRun ? undefined : mover.note(at);
  await noted?.catch(() => {});
  await look(db)
    .then((after) => reportType(db, typeId, after, mover.schema))
    .catch(() => {});
}

/** One slice for one type of the tenant (see the head of this file), and when the next one is due. */
export async function runRecordTypeMoves(
  ctx: MoverContext,
  options: MoverOptions = {},
): Promise<JobResult> {
  try {
    return await oneRun(ctx, options);
  } catch (error) {
    if (isPause(error)) return HELD_UP;
    if (error instanceof OtherRun) return;
    // The layout changed since the look: the next run finds what is left to do in it.
    if (error instanceof MoveNotSplitError) return { again: {} };
    throw error;
  }
}

/** Defines `recordTypeMoves.run`, unless this process knows the job already. */
export function registerRecordTypeMovesRunJob(options: MoverOptions = {}): void {
  if (jobByName(RECORD_TYPE_MOVES_RUN_JOB)) return;
  defineJob({
    name: RECORD_TYPE_MOVES_RUN_JOB,
    queue: 'bulk',
    feature: 'core',
    // As the watch: a type in its window must be able to leave it while the account is shut.
    account: 'records',
    handler: (ctx) => runRecordTypeMoves(ctx, options),
  });
}

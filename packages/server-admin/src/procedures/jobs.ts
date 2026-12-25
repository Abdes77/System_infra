// `jobs.*` of the staff API (docs/design/part-02.md sections 2.11 and 4, "Staff API"): the
// workers, queues and failed jobs of every tenant database, and the retry or discard of one
// failure. The queue's tables (`jobs.*`, `pgboss.*`) are reached only through `@erp/db/queue`,
// connected as `erp_dispatch` (the admin role has no grant there): one queue per tenant database,
// opened on first use. The databases are those a worker serves (`queueDatabases`, TS6CS10). The
// queue of a shared database is kept for the process; that of a dedicated one is closed after
// `JOBS_QUEUE_IDLE_MS` without a use (and every one once its database is not served any more), so that the staff process does not keep it awake, and the
// overview does not open one that sleeps. Tenant rows are written as the admin role, through
// `commitChange` (retry) and `markEventDone` (discard), on the database `staffTenantDb` hands out
// after the tenant's own log row (`staff_access.job_retry`, `staff_access.job_discard`); the
// tenant and the outbox id always come from the failure row, never from the input.
import {
  type Actor,
  authDb,
  commitChange,
  listDatabases,
  markEventDone,
  TenantNotFoundError,
  type TenantWriteTx,
  updateOutboxRow,
  writePointer,
} from '@erp/db';
import {
  dispatchConfigured,
  dispatchDatabaseIds,
  type FailureDetail,
  type FailurePage,
  type FailureRow,
  type ListFailuresOptions,
  openQueue,
  type Queue,
  type QueueDatabase,
  type QueueOverview,
  queueDatabases,
} from '@erp/db/queue';
import { isAsleep, readSleepNote } from '@erp/jobs';
import { mapLimit } from '../fleet/health.ts';
import { staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
/** A queue of a dedicated database is closed this long after its last use. */
export const JOBS_QUEUE_IDLE_MS = 60_000;
/** How many queues are opened at once. */
const OPEN_AT_ONCE = 8;

// ---- the queues of this process ----

/** Opens the queue of one tenant database; the product opens `openQueue` as `erp_dispatch`. */
export type JobsQueueOpener = (databaseId: string) => Promise<Queue>;

const productOpener: JobsQueueOpener = (databaseId) => openQueue({ databaseId });
let opener: JobsQueueOpener = productOpener;
const opened = new Map<string, Promise<Queue>>();

/** The uses of one dedicated database's queue, and the timer that closes it when there are none. */
interface Idle {
  uses: number;
  timer: unknown;
}
const idle = new Map<string, Idle>();

/** The timer of the idle close. */
export interface JobsIdleTimer {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}
const productTimer: JobsIdleTimer = {
  set: (run, ms) => setTimeout(run, ms).unref(),
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};
let timer = productTimer;

/** Test seam: the idle close is timed by `own`; `null` restores the process's timers. */
export function setJobsIdleTimer(own: JobsIdleTimer | null): void {
  timer = own ?? productTimer;
}

/** The last list of databases this process read, for when the list itself fails. */
let lastList: QueueDatabase[] | null = null;

function forgetQueues(): void {
  for (const state of idle.values()) timer.clear(state.timer);
  idle.clear();
  opened.clear();
  lastList = null;
}

/**
 * Test seam: the procedures open their queues with `open` (scratch queues) instead of the
 * product's `openQueue`; `null` restores the product opener. Either way the queues opened so far
 * are forgotten (not closed: their owner closes them).
 */
export function setJobsQueueOpener(open: JobsQueueOpener | null): void {
  opener = open ?? productOpener;
  forgetQueues();
}

/** Closes the queues the product opener opened in this process. */
export async function closeJobsQueues(): Promise<void> {
  const all = [...opened.values()];
  const own = opener === productOpener;
  forgetQueues();
  if (!own) return;
  for (const pending of all) {
    const queue = await pending.catch(() => null);
    await queue?.close({ timeoutMs: 1000 });
  }
}

/** The queue as it is open now; opened when it is not. */
function openOnce(databaseId: string): Promise<Queue> {
  let open = opened.get(databaseId);
  if (!open) {
    open = opener(databaseId);
    opened.set(databaseId, open);
    // A failed open is tried again by the next request.
    open.catch(() => {
      if (opened.get(databaseId) === open) opened.delete(databaseId);
    });
  }
  return open;
}

/** Runs `run` on the queue of a dedicated database, which is not closed while it runs. */
async function use<T>(databaseId: string, run: (queue: Queue) => Promise<T>): Promise<T> {
  let state = idle.get(databaseId);
  if (!state) {
    state = { uses: 0, timer: undefined };
    idle.set(databaseId, state);
  }
  timer.clear(state.timer);
  state.uses++;
  try {
    return await run(await openOnce(databaseId));
  } finally {
    state.uses--;
    // A state that was forgotten meanwhile closes nothing.
    if (state.uses === 0 && idle.get(databaseId) === state) {
      state.timer = timer.set(() => closeIdle(databaseId), JOBS_QUEUE_IDLE_MS);
    }
  }
}

function closeIdle(databaseId: string): void {
  if ((idle.get(databaseId)?.uses ?? 1) > 0) return;
  closeQueueOf(databaseId);
}

/** Closes the queue of a database and forgets it; the next use opens it anew. */
function closeQueueOf(databaseId: string): void {
  const open = opened.get(databaseId);
  timer.clear(idle.get(databaseId)?.timer);
  idle.delete(databaseId);
  opened.delete(databaseId);
  open
    ?.then((queue) => queue.close({ timeoutMs: 1000 }))
    .catch((error) => warn('jobs.queue_close_failed', databaseId, error));
}

/**
 * Closes the queues of the databases that are not in `served`, the list just read: an open queue
 * asks its database something every minute, also of one that was retired. `main` stays.
 */
export function closeUnservedQueues(served: ReadonlySet<string>): void {
  for (const databaseId of [...opened.keys()]) {
    if (databaseId !== 'main' && !served.has(databaseId)) closeQueueOf(databaseId);
  }
}

/** SQLSTATE invalid_password. */
const WRONG_PASSWORD = '28P01';

/**
 * Closes a queue whose use failed because the database refused the password: the queue keeps the
 * one it was opened with, and only a new opening reads a changed credential.
 */
export function closeRefusedQueue(databaseId: string, error: unknown): void {
  if ((error as { code?: unknown } | null)?.code === WRONG_PASSWORD) closeQueueOf(databaseId);
}

/** A queue whose every call opens the database's queue again when it was closed for idleness. */
function idleClosing(databaseId: string, schema: string): Queue {
  const call =
    (...path: string[]) =>
    (...args: unknown[]) =>
      use(databaseId, async (queue) => {
        let owner = queue as unknown as Record<string, unknown>;
        for (const name of path.slice(0, -1)) owner = owner[name] as Record<string, unknown>;
        const method = owner[path.at(-1) as string] as (...a: unknown[]) => unknown;
        return method.apply(owner, args);
      });
  const failures = new Proxy({}, { get: (_, name) => call('failures', String(name)) });
  return new Proxy(
    {},
    {
      get(_, name) {
        // Not a promise: `await` asks for `then`.
        if (name === 'then') return undefined;
        if (name === 'databaseId') return databaseId;
        if (name === 'schema') return schema;
        return name === 'failures' ? failures : call(String(name));
      },
    },
  ) as Queue;
}

/** Whether the registry names the database as dedicated; false when it cannot be read. */
async function isDedicated(databaseId: string): Promise<boolean> {
  if (databaseId === 'main') return false;
  try {
    const listed = await listDatabases();
    return listed.some((entry) => entry.id === databaseId && entry.kind === 'dedicated');
  } catch {
    return false;
  }
}

/**
 * The queue of tenant database `databaseId`, opened on first use (the one opener of the staff
 * process: the `jobs.*` procedures, the fleet's parts and the rollout gate use it). A shared
 * database's queue is kept for the process; a dedicated one's is closed when idle.
 */
export function jobsQueueOf(databaseId: string): Promise<Queue> {
  return isDedicated(databaseId).then(async (dedicated) => {
    if (!dedicated) return openOnce(databaseId);
    const schema = await use(databaseId, async (queue) => queue.schema);
    return idleClosing(databaseId, schema);
  });
}

/** One log line: the database and a code, never a message (it may hold a URL). */
function warn(event: string, databaseId: string | null, error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  const fields = { databaseId, code: typeof code === 'string' ? code : 'internal' };
  console.warn(`${event} ${JSON.stringify(fields)}`);
}

/** A database whose queue cannot be opened or read: the line, and its queue when it is refused. */
function unavailable(databaseId: string, error: unknown): void {
  warn('jobs.database_unavailable', databaseId, error);
  closeRefusedQueue(databaseId, error);
}

/** The databases a worker serves, `main` first; the last list read, or `main`, when that fails. */
async function databaseList(errors: unknown): Promise<readonly QueueDatabase[]> {
  if (!dispatchConfigured()) {
    throw (errors as Raise).CONFLICT?.({ data: { reason: 'dispatch_not_configured' } });
  }
  try {
    lastList = await queueDatabases({ role: 'admin' });
    closeUnservedQueues(new Set(lastList.map(({ id }) => id)));
    return lastList;
  } catch (error) {
    warn('jobs.databases_unlisted', null, error);
    return lastList ?? [{ id: 'main', kind: 'shared', touchedAt: null }];
  }
}

/**
 * What `read` gives for the queue of each of `databases`, in their order; one that cannot be opened
 * or read is left out with a log line. When that is every one of them, the first error is thrown:
 * an empty answer would say that there is nothing to see.
 */
async function readQueues<T>(
  databases: readonly QueueDatabase[],
  read: (queue: Queue) => Promise<T>,
): Promise<T[]> {
  const failed: unknown[] = [];
  const found = await mapLimit<QueueDatabase, T[]>(databases, OPEN_AT_ONCE, async ({ id }) => {
    try {
      return [await read(await jobsQueueOf(id))];
    } catch (error) {
      unavailable(id, error);
      failed.push(error);
      return [];
    }
  });
  if (failed.length > 0 && failed.length === databases.length) throw failed[0];
  return found.flat();
}

/** The queue of every tenant database, `main` first; `CONFLICT` without the dispatch URL. */
async function allQueues(errors: unknown): Promise<Queue[]> {
  return readQueues(await databaseList(errors), async (queue) => queue);
}

/**
 * The open failures noted for a database that sleeps by the client worker's note; null when it is
 * awake, and when the note cannot be read.
 */
async function asleepFailures({ id, kind, touchedAt }: QueueDatabase): Promise<number | null> {
  if (kind !== 'dedicated') return null;
  try {
    const note = await readSleepNote('worker', id);
    const now = { kind, touchedAt: touchedAt?.getTime() ?? null, now: Date.now() };
    return note && isAsleep(note, now) ? note.openFailures : null;
  } catch (error) {
    warn('jobs.sleep_note_unreadable', id, error);
    return null;
  }
}

// ---- jobs.overview ----

/** `stats()` of every tenant database, added up. */
export function addOverviews(parts: readonly QueueOverview[]) {
  const workers = new Map<string, QueueOverview['workers'][number]>();
  for (const part of parts) {
    for (const w of part.workers) {
      const seen = workers.get(w.id);
      // A worker beats in every database it serves: keep its newest heartbeat.
      if (!seen || seen.seenAt < w.seenAt) workers.set(w.id, w);
    }
  }
  const queues = new Map<string, { queued: number; active: number; oldest: number }>();
  for (const part of parts) {
    for (const q of part.queues) {
      const sum = queues.get(q.name) ?? { queued: 0, active: 0, oldest: 0 };
      sum.queued += q.queued;
      sum.active += q.active;
      sum.oldest = Math.max(sum.oldest, q.oldestQueuedSeconds);
      queues.set(q.name, sum);
    }
  }
  return {
    workers: [...workers.values()]
      .sort((a, b) => b.seenAt.getTime() - a.seenAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((w) => ({
        id: w.id,
        kind: w.kind,
        queues: [...w.queues],
        build: w.build,
        seenAt: w.seenAt.toISOString(),
      })),
    queues: [...queues].map(([name, q]) => ({
      name,
      queued: q.queued,
      active: q.active,
      oldestQueuedSeconds: q.oldest,
    })),
    due: {
      count: parts.reduce((n, p) => n + p.due.count, 0),
      oldestSeconds: parts.reduce((n, p) => Math.max(n, p.due.oldestSeconds), 0),
    },
    openFailures: parts.reduce((n, p) => n + p.openFailures, 0),
  };
}

export const jobsOverview = impl.jobs.overview.handler(async ({ errors }) => {
  const databases = await databaseList(errors);
  // A sleeping database is not opened: its note holds what it had to show.
  const noted = await mapLimit(databases, OPEN_AT_ONCE, asleepFailures);
  const awake = databases.filter((_, i) => noted[i] === null);
  const overview = addOverviews(await readQueues(awake, (queue) => queue.stats()));
  for (const open of noted) overview.openFailures += open ?? 0;
  return overview;
});

// ---- jobs.failures ----

const rowOut = (r: FailureRow) => ({
  id: r.id,
  queue: r.queue,
  job: r.job,
  tenantId: r.tenantId,
  outboxId: r.outboxId,
  attempts: r.attempts,
  code: r.code,
  message: r.message,
  failedAt: r.failedAt.toISOString(),
  state: r.state,
});

/**
 * Where the next page of each tenant database starts: the `nextCursor` of a page its
 * `failures.list` returned (null: the start). A database with no rows left is not in it. Only
 * cursors of the list itself are kept, never a count of rows, so a failure that is resolved or
 * added between two pages moves no position (as with one database).
 */
type Positions = Record<string, string | null>;

const encodePositions = (p: Positions): string =>
  Buffer.from(JSON.stringify({ v: 1, p }), 'utf8').toString('base64url');

function decodePositions(cursor: string, known: readonly string[]): Positions {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    const p = typeof v === 'object' && v !== null ? (v as { v?: unknown; p?: unknown }) : null;
    if (p?.v === 1 && typeof p.p === 'object' && p.p !== null && !Array.isArray(p.p)) {
      const entries = Object.entries(p.p);
      if (entries.every(([id, c]) => known.includes(id) && (c === null || typeof c === 'string'))) {
        return Object.fromEntries(entries) as Positions;
      }
    }
  } catch {
    // falls through to the error below
  }
  throw new TypeError('jobs.failures: the cursor is not one this list returned');
}

/** Whether a cursor is one of several databases' positions, not a plain one of a list. */
function holdsPositions(cursor: string): boolean {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

/** Newest first: `failedAt`, then `id`, both descending (the order of `failures.list`). */
const newer = (x: FailureRow, y: FailureRow): boolean =>
  x.failedAt.getTime() !== y.failedAt.getTime()
    ? x.failedAt.getTime() > y.failedAt.getTime()
    : x.id > y.id;

/**
 * Merges lists that are each newest first into one, up to `limit` rows; `taken[i]` is the number
 * of rows that came from list `i` (always its first rows, in its own order).
 */
function mergeNewest(lists: readonly (readonly FailureRow[])[], limit: number) {
  const taken = lists.map(() => 0);
  const rows: FailureRow[] = [];
  while (rows.length < limit) {
    let best = -1;
    let bestHead: FailureRow | undefined;
    for (let i = 0; i < lists.length; i++) {
      const head = lists[i]?.[taken[i] ?? 0];
      if (head && (!bestHead || newer(head, bestHead))) {
        best = i;
        bestHead = head;
      }
    }
    if (!bestHead) break;
    rows.push(bestHead);
    taken[best] = (taken[best] ?? 0) + 1;
  }
  return { rows, taken };
}

/**
 * One page of the failures of several tenant databases, newest first. Each database pages its own
 * list: `limit` rows are read from each, the merge decides how many of each belong to this page,
 * and a database that gives only the first `n` rows of what was read is asked again for a page
 * of exactly `n` rows. So what a database gives is always one page its list returned, and its
 * position is that page's cursor: no row is skipped or repeated, whatever changes between two
 * pages. Throws a `TypeError` for a cursor this function did not return. `known` holds every
 * database id a cursor may name; one that is not among `queues` is not read and keeps its place, and
 * so does one whose list cannot be read, unless none can.
 */
export async function failuresAcross(
  queues: readonly Queue[],
  filter: Omit<ListFailuresOptions, 'cursor' | 'limit'>,
  limit: number,
  cursor?: string,
  known: readonly string[] = [],
): Promise<FailurePage> {
  const ids = queues.map((q) => q.databaseId);
  const positions: Positions =
    cursor === undefined
      ? Object.fromEntries(ids.map((id) => [id, null]))
      : decodePositions(cursor, [...ids, ...known]);
  const list = (queue: Queue, c: string | null, n: number) =>
    queue.failures.list({ ...filter, ...(c === null ? {} : { cursor: c }), limit: n });

  const sources: { queue: Queue; c: string | null; page: FailurePage }[] = [];
  const unread = new Map<string, unknown>();
  for (const queue of queues) {
    if (!Object.hasOwn(positions, queue.databaseId)) continue; // nothing was left there
    const c = positions[queue.databaseId] ?? null;
    try {
      sources.push({ queue, c, page: await list(queue, c, limit) });
    } catch (error) {
      if (error instanceof TypeError) throw error; // the cursor
      unavailable(queue.databaseId, error);
      unread.set(queue.databaseId, error);
    }
  }
  if (unread.size > 0 && sources.length === 0) throw [...unread.values()][0];
  const { taken } = mergeNewest(
    sources.map((s) => s.page.rows),
    limit,
  );
  // A database that is not in this list (asleep, retired, unreachable) keeps its position.
  const here = new Set(ids.filter((id) => !unread.has(id)));
  const next: Positions = Object.fromEntries(
    Object.entries(positions).filter(([id]) => !here.has(id)),
  );
  const pages: FailureRow[][] = [];
  for (const [i, s] of sources.entries()) {
    const n = taken[i] ?? 0;
    if (s.page.rows.length === 0) continue; // nothing left in this database
    if (n === 0) {
      next[s.queue.databaseId] = s.c;
      continue;
    }
    // Only the first rows belong to this page: the list's own page of that length ends there.
    const page = n < s.page.rows.length ? await list(s.queue, s.c, n) : s.page;
    pages.push(page.rows);
    if (page.nextCursor !== null) next[s.queue.databaseId] = page.nextCursor;
  }
  return {
    rows: mergeNewest(pages, Number.POSITIVE_INFINITY).rows,
    nextCursor: Object.keys(next).length === 0 ? null : encodePositions(next),
  };
}

/** Every id that is or was a tenant database: the registry's, retired ones too, and the environment's. */
async function databaseIds(): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>('select id from platform.databases');
  return [...rows.map((r) => r.id), ...dispatchDatabaseIds()];
}

export const jobsFailures = impl.jobs.failures.handler(async ({ input, errors }) => {
  const raise = errors as unknown as Raise;
  if (input.tenantId !== undefined && !UUID.test(input.tenantId)) {
    throw raise.VALIDATION?.({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const queues = await allQueues(errors);
  const limit = input.limit ?? DEFAULT_LIMIT;
  const filter = {
    ...(input.state === undefined ? {} : { state: input.state }),
    ...(input.tenantId === undefined ? {} : { tenantId: input.tenantId }),
  };
  let page: FailurePage;
  const positioned = input.cursor !== undefined && holdsPositions(input.cursor);
  // Only `main` alone gives out its list's plain cursor, so a plain one is always `main`'s position,
  // whichever databases answer now.
  const only =
    queues.length === 1 && queues[0]?.databaseId === 'main' && !positioned ? queues[0] : undefined;
  const cursor =
    input.cursor === undefined || positioned
      ? input.cursor
      : encodePositions({ main: input.cursor });
  const known = positioned ? await databaseIds() : ['main'];
  try {
    page = only
      ? // `main` alone: the plain page of its list.
        await only.failures.list({
          ...filter,
          ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
          limit,
        })
      : // Several databases: each pages its own list; the rows are merged newest first.
        await failuresAcross(queues, filter, limit, cursor, known);
  } catch (error) {
    // The only argument not checked above is the cursor.
    if (error instanceof TypeError) {
      throw raise.VALIDATION?.({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
    }
    throw error;
  }
  return { rows: page.rows.map(rowOut), nextCursor: page.nextCursor };
});

// ---- jobs.retry, jobs.discard ----

/**
 * The failure `id` and the queue of the database that holds it; `NOT_FOUND` when none does,
 * `VALIDATION` when `id` is not a failure id at all.
 */
async function findFailure(
  id: string,
  errors: unknown,
): Promise<{ queue: Queue; failure: FailureDetail }> {
  const raise = errors as Raise;
  const queues = await allQueues(errors);
  if (!UUID.test(id)) {
    throw raise.VALIDATION?.({ data: { issues: [{ path: 'id', code: 'invalid_id' }] } });
  }
  const failed: unknown[] = [];
  for (const queue of queues) {
    try {
      const failure = await queue.failures.get(id);
      if (failure) return { queue, failure };
    } catch (error) {
      unavailable(queue.databaseId, error);
      failed.push(error);
    }
  }
  // Where one could not be read, nobody knows that the failure is nowhere.
  if (failed.length > 0) throw failed[0];
  throw raise.NOT_FOUND?.();
}

function assertOpen(failure: FailureDetail, errors: unknown): void {
  if (failure.state !== 'open') {
    throw (errors as Raise).CONFLICT?.({ data: { reason: 'not_open' } });
  }
}

/**
 * Resolves the failure and writes the staff audit row of the request. `resolve` changes only an
 * `open` row: when it changed none, somebody else resolved the failure since it was read, and
 * this request answers `not_open` like any later one, with no audit row.
 */
async function resolveOpen(
  queue: Queue,
  failure: FailureDetail,
  state: 'retried' | 'discarded',
  context: AdminContext,
  errors: unknown,
): Promise<void> {
  if (!(await queue.failures.resolve(failure.id, state, context.staff.staffId))) {
    throw (errors as Raise).CONFLICT?.({ data: { reason: 'not_open' } });
  }
  await context.audit.record(undefined, { target: `job_failure:${failure.id}` });
}

const actorOf = (context: AdminContext): Actor => ({
  userId: null,
  staffId: context.staff.staffId,
  requestId: context.requestId,
});

const isTenantGone = (error: unknown): boolean =>
  error instanceof TenantNotFoundError ||
  (error as { code?: unknown } | null)?.code === 'TENANT_NOT_FOUND';

/** Thrown inside the retry's transaction when the event row is not there (it rolls back). */
class EventGoneError extends Error {}

export const jobsRetry = impl.jobs.retry.handler(async ({ input, context, errors }) => {
  const raise = errors as unknown as Raise;
  const { queue, failure } = await findFailure(input.id, errors);
  assertOpen(failure, errors);
  // A scheduled job has no event: its next run comes by itself.
  if (failure.outboxId === null) throw raise.CONFLICT?.({ data: { reason: 'scheduled' } });
  if (failure.tenantId === null) throw raise.CONFLICT?.({ data: { reason: 'tenant_gone' } });
  const { tenantId, outboxId, job } = failure;
  try {
    const db = await staffTenantDb(context, tenantId, 'job_retry', 'admin');
    await commitChange(db, {
      actor: actorOf(context),
      action: 'job.retry',
      object: { kind: 'job', id: outboxId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx: TenantWriteTx) => {
        // The row is reset in the outbox table that holds it (part 11, 2.3); in neither, its day
        // was dropped or the id is not of this tenant.
        const found = await updateOutboxRow(tx, outboxId, { attempts: 0, availableAt: 'now' });
        if (!found) throw new EventGoneError();
        await writePointer(tx, { outboxId, topic: `job.${job}` });
        return null;
      },
      audit: () => ({ failureId: failure.id, job }),
      // Not `job.*`: that prefix names a job to run.
      events: () => [{ topic: 'jobs.failure.retried', payload: { failureId: failure.id, job } }],
    });
  } catch (error) {
    if (isTenantGone(error)) throw raise.CONFLICT?.({ data: { reason: 'tenant_gone' } });
    if (error instanceof EventGoneError) {
      throw raise.CONFLICT?.({ data: { reason: 'event_gone' } });
    }
    throw error;
  }
  await resolveOpen(queue, failure, 'retried', context, errors);
  return { ok: true as const };
});

export const jobsDiscard = impl.jobs.discard.handler(async ({ input, context, errors }) => {
  const { queue, failure } = await findFailure(input.id, errors);
  assertOpen(failure, errors);
  if (failure.outboxId !== null && failure.tenantId !== null) {
    try {
      // This job only, and never `processed_at`: other jobs of the event may still be open.
      const db = await staffTenantDb(context, failure.tenantId, 'job_discard', 'admin');
      await markEventDone(db, failure.outboxId, failure.job, null);
    } catch (error) {
      // A tenant that is gone has nothing left to mark; the failure is still given up.
      if (!isTenantGone(error)) throw error;
    }
  }
  await resolveOpen(queue, failure, 'discarded', context, errors);
  return { ok: true as const };
});

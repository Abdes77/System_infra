// `jobs.*` of the staff API (docs/design/part-02.md sections 2.11 and 4, "Staff API"): the
// workers, queues and failed jobs of every tenant database, and the retry or discard of one
// failure. The queue's tables (`jobs.*`, `pgboss.*`) are reached only through the reader of
// `@erp/db/queue-figures`: functions the admin role may run, on the pool of that role that serves
// this process anyway (TS6BS14c). The staff process needs no login of the queue for any of it, and
// it holds nothing open: a dedicated database hears from it only when somebody asks. The databases
// are the registry's shared and dedicated ones in service (`queueMayRunOn`), and the overview does
// not ask one that sleeps. Tenant rows are written as the admin role, through `commitChange`
// (retry) and `markEventDone` (discard), on the database `staffTenantDb` hands out after the
// tenant's own log row (`staff_access.job_retry`, `staff_access.job_discard`); the tenant and the
// outbox id always come from the failure row, never from the input.
import {
  type Actor,
  authDb,
  commitChange,
  listDatabases,
  markEventDone,
  SealError,
  TenantNotFoundError,
  type TenantWriteTx,
  UnknownDatabaseError,
  updateOutboxRow,
  writePointer,
} from '@erp/db';
import {
  type FailureDetail,
  type FailurePage,
  type FailureRow,
  type ListFailuresOptions,
  type QueueDatabase,
  type QueueOverview,
  queueMayRunOn,
} from '@erp/db/queue';
import { QueueFiguresMissingError, type QueueReader, queueReader } from '@erp/db/queue-figures';
import { isAsleep, readSleepNote } from '@erp/jobs';
import { mapLimit } from '../fleet/health.ts';
import { staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
/** How many databases are asked at once. */
const ASKED_AT_ONCE = 8;

// ---- the queues of this process ----

/** Gives the queue of one tenant database; the product's is the reader of its figures. */
export type JobsQueueOpener = (databaseId: string) => Promise<QueueReader>;

const productOpener: JobsQueueOpener = async (databaseId) => queueReader(databaseId);
let opener: JobsQueueOpener = productOpener;

/** The last list of databases this process read, for when the list itself fails. */
let lastList: QueueDatabase[] | null = null;

/**
 * Test seam: the procedures get their queues from `open` (scratch queues) instead of the
 * product's reader; `null` restores it.
 */
export function setJobsQueueOpener(open: JobsQueueOpener | null): void {
  opener = open ?? productOpener;
  lastList = null;
}

/**
 * The queue of tenant database `databaseId` (the one way of the staff process to it: the `jobs.*`
 * procedures, the fleet's parts and the rollout gate use it).
 */
export function jobsQueueOf(databaseId: string): Promise<QueueReader> {
  return opener(databaseId);
}

/** One log line: the database and a code, never a message (it may hold a URL). */
function warn(event: string, databaseId: string | null, error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  const fields = { databaseId, code: typeof code === 'string' ? code : 'internal' };
  console.warn(`${event} ${JSON.stringify(fields)}`);
}

/** A database that cannot be read: the line; one whose migrations are behind has had its own. */
function unavailable(databaseId: string, error: unknown): void {
  if (error instanceof QueueFiguresMissingError) return;
  warn('jobs.database_unavailable', databaseId, error);
}

/**
 * Whether staff have no usable connection to a database at all (no credential, or one that does not
 * open), which another try would not change. Its failures are in no list staff see, so it does not
 * keep an unknown id from being called unknown; the alert `worker_down` names it.
 */
const hasNoConnection = (error: unknown): boolean =>
  error instanceof UnknownDatabaseError || error instanceof SealError;

/**
 * The registry's databases in service, `main` first, also while the registry does not name it; the
 * last list read, or `main`, when that fails.
 */
async function databaseList(): Promise<readonly QueueDatabase[]> {
  const unlisted: QueueDatabase = { id: 'main', kind: 'shared', touchedAt: null };
  try {
    const listed = await listDatabases();
    const inService = listed
      .filter(queueMayRunOn)
      .map(({ id, kind, touchedAt }): QueueDatabase => ({ id, kind, touchedAt }));
    const main = listed.some(({ id }) => id === 'main')
      ? inService.filter(({ id }) => id === 'main')
      : [unlisted];
    lastList = [...main, ...inService.filter(({ id }) => id !== 'main')];
    return lastList;
  } catch (error) {
    warn('jobs.databases_unlisted', null, error);
    return lastList ?? [unlisted];
  }
}

/**
 * What `read` gives for the queue of each of `databases`, in their order; one that cannot
 * be read is left out with a log line. When that is every one of them, the first error is thrown:
 * an empty answer would say that there is nothing to see.
 */
async function readQueues<T>(
  databases: readonly QueueDatabase[],
  read: (queue: QueueReader) => Promise<T>,
): Promise<T[]> {
  const failed: unknown[] = [];
  const found = await mapLimit<QueueDatabase, T[]>(databases, ASKED_AT_ONCE, async ({ id }) => {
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

/** The queue of every tenant database, `main` first. */
async function allQueues(): Promise<QueueReader[]> {
  return readQueues(await databaseList(), async (queue) => queue);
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

export const jobsOverview = impl.jobs.overview.handler(async () => {
  const databases = await databaseList();
  // A sleeping database is not asked: its note holds what it had to show.
  const noted = await mapLimit(databases, ASKED_AT_ONCE, asleepFailures);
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
  queues: readonly QueueReader[],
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
  const list = (queue: QueueReader, c: string | null, n: number) =>
    queue.failures.list({ ...filter, ...(c === null ? {} : { cursor: c }), limit: n });

  const sources: { queue: QueueReader; c: string | null; page: FailurePage }[] = [];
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

/** Every id that is or was a tenant database: the registry's, retired ones too, and `main`. */
async function databaseIds(): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>('select id from platform.databases');
  return [...rows.map((r) => r.id), 'main'];
}

export const jobsFailures = impl.jobs.failures.handler(async ({ input, errors }) => {
  const raise = errors as unknown as Raise;
  if (input.tenantId !== undefined && !UUID.test(input.tenantId)) {
    throw raise.VALIDATION?.({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const queues = await allQueues();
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
): Promise<{ queue: QueueReader; failure: FailureDetail }> {
  const raise = errors as Raise;
  const queues = await allQueues();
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
      if (!hasNoConnection(error)) failed.push(error);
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
  queue: QueueReader,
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

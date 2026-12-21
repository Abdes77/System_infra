// `jobs.*` of the staff API (docs/design/part-02.md sections 2.11 and 4, "Staff API"): the
// workers, queues and failed jobs of every tenant database, and the retry or discard of one
// failure. The queue's tables (`jobs.*`, `pgboss.*`) are reached only through `@erp/db/queue`,
// connected as `erp_dispatch` (the admin role has no grant there): one queue per tenant database,
// opened on first use and kept for the process. Tenant rows are written as the admin role, through
// `commitChange` (retry) and `markEventDone` (discard), on the database `staffTenantDb` hands out
// after the tenant's own log row (`staff_access.job_retry`, `staff_access.job_discard`); the
// tenant and the outbox id always come from the failure row, never from the input.
import {
  type Actor,
  commitChange,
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
  type QueueOverview,
} from '@erp/db/queue';
import { staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;

// ---- the queues of this process ----

/** Opens the queue of one tenant database; the product opens `openQueue` as `erp_dispatch`. */
export type JobsQueueOpener = (databaseId: string) => Promise<Queue>;

const productOpener: JobsQueueOpener = (databaseId) => openQueue({ databaseId });
let opener: JobsQueueOpener = productOpener;
const opened = new Map<string, Promise<Queue>>();

/**
 * Test seam: the procedures open their queues with `open` (scratch queues) instead of the
 * product's `openQueue`; `null` restores the product opener. Either way the queues opened so far
 * are forgotten (not closed: their owner closes them).
 */
export function setJobsQueueOpener(open: JobsQueueOpener | null): void {
  opener = open ?? productOpener;
  opened.clear();
}

/** Closes the queues the product opener opened in this process. */
export async function closeJobsQueues(): Promise<void> {
  const all = [...opened.values()];
  const own = opener === productOpener;
  opened.clear();
  if (!own) return;
  for (const pending of all) {
    const queue = await pending.catch(() => null);
    await queue?.close({ timeoutMs: 1000 });
  }
}

/**
 * The queue of tenant database `databaseId`, opened on first use and kept for the process (the
 * one opener of the staff process: the `jobs.*` procedures and the fleet's health pass use it).
 */
export function jobsQueueOf(databaseId: string): Promise<Queue> {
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

/** The queue of every tenant database, `main` first; `CONFLICT` without the dispatch URL. */
async function allQueues(errors: unknown): Promise<Queue[]> {
  if (!dispatchConfigured()) {
    throw (errors as Raise).CONFLICT?.({ data: { reason: 'dispatch_not_configured' } });
  }
  return Promise.all(dispatchDatabaseIds().map(jobsQueueOf));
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
  const queues = await allQueues(errors);
  return addOverviews(await Promise.all(queues.map((q) => q.stats())));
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
 * pages. Throws a `TypeError` for a cursor this function did not return.
 */
export async function failuresAcross(
  queues: readonly Queue[],
  filter: Omit<ListFailuresOptions, 'cursor' | 'limit'>,
  limit: number,
  cursor?: string,
): Promise<FailurePage> {
  const ids = queues.map((q) => q.databaseId);
  const positions: Positions =
    cursor === undefined
      ? Object.fromEntries(ids.map((id) => [id, null]))
      : decodePositions(cursor, ids);
  const list = (queue: Queue, c: string | null, n: number) =>
    queue.failures.list({ ...filter, ...(c === null ? {} : { cursor: c }), limit: n });

  const sources: { queue: Queue; c: string | null; page: FailurePage }[] = [];
  for (const queue of queues) {
    if (!Object.hasOwn(positions, queue.databaseId)) continue; // nothing was left there
    const c = positions[queue.databaseId] ?? null;
    sources.push({ queue, c, page: await list(queue, c, limit) });
  }
  const { taken } = mergeNewest(
    sources.map((s) => s.page.rows),
    limit,
  );
  const next: Positions = {};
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
  try {
    page =
      queues.length === 1
        ? // One database: the plain page of its list.
          await (queues[0] as Queue).failures.list({
            ...filter,
            ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
            limit,
          })
        : // Several databases: each pages its own list; the rows are merged newest first.
          await failuresAcross(queues, filter, limit, input.cursor);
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
  for (const queue of queues) {
    const failure = await queue.failures.get(id);
    if (failure) return { queue, failure };
  }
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

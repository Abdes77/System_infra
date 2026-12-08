// `jobs.*` of the staff API (docs/design/part-02.md sections 2.11 and 4, "Staff API"): the
// workers, queues and failed jobs of every tenant database, and the retry or discard of one
// failure. The queue's tables (`jobs.*`, `pgboss.*`) are reached only through `@erp/db/queue`,
// connected as `erp_dispatch` (the admin role has no grant there): one queue per tenant database,
// opened on first use and kept for the process. Tenant rows are written as the admin role, through
// `commitChange` (retry) and `markEventDone` (discard); the tenant and the outbox id always come
// from the failure row, never from the input.
import {
  type Actor,
  commitChange,
  getTenantDb,
  markEventDone,
  TenantNotFoundError,
  type TenantWriteTx,
  writePointer,
} from '@erp/db';
import {
  dispatchConfigured,
  dispatchDatabaseIds,
  type FailureDetail,
  type FailureRow,
  type ListFailuresOptions,
  openQueue,
  type Queue,
  type QueueOverview,
} from '@erp/db/queue';
import { type AdminContext, impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
/** The page size the merge reads from each database. */
const SOURCE_PAGE = 100;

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

function queueOf(databaseId: string): Promise<Queue> {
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
  return Promise.all(dispatchDatabaseIds().map(queueOf));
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
 * Where the next page of one database starts: after the page that `failures.list` cursor `c`
 * ends (null: the start), skipping `s` rows of the following page that were already returned;
 * `a` is the id of the last of them, so a row that came or went at the start of that page moves
 * no position.
 */
interface Position {
  c: string | null;
  s: number;
  a: string | null;
}
type Positions = Record<string, Position>;

const encodePositions = (p: Positions): string =>
  Buffer.from(JSON.stringify({ v: 1, p }), 'utf8').toString('base64url');

function decodePositions(cursor: string, known: readonly string[]): Positions | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    if (typeof v !== 'object' || v === null || (v as { v?: unknown }).v !== 1) return null;
    const p = (v as { p?: unknown }).p;
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return null;
    const out: Positions = {};
    for (const [id, pos] of Object.entries(p)) {
      if (!known.includes(id)) return null;
      const { c, s, a } = (pos ?? {}) as Record<string, unknown>;
      if (c !== null && typeof c !== 'string') return null;
      if (typeof s !== 'number' || !Number.isInteger(s) || s < 0 || s >= SOURCE_PAGE) return null;
      if (a !== null && !(typeof a === 'string' && UUID.test(a))) return null;
      out[id] = { c, s, a };
    }
    return out;
  } catch {
    return null;
  }
}

/** A row of one database with where it stands in that database's pages. */
interface Candidate {
  row: FailureRow;
  /** The list cursor its page starts after. */
  c: string | null;
  /** Its index in that page. */
  i: number;
  /** The length of that page and the cursor after it. */
  pageLength: number;
  next: string | null;
}

/** The next rows of one database from `pos`, at least `need` unless it has fewer. */
async function candidatesOf(
  queue: Queue,
  pos: Position,
  filter: Omit<ListFailuresOptions, 'cursor' | 'limit'>,
  need: number,
): Promise<Candidate[]> {
  const out: Candidate[] = [];
  let c = pos.c;
  let first = true;
  for (;;) {
    const page = await queue.failures.list({
      ...filter,
      ...(c === null ? {} : { cursor: c }),
      limit: SOURCE_PAGE,
    });
    let start = 0;
    if (first) {
      const anchor = pos.a === null ? -1 : page.rows.findIndex((r) => r.id === pos.a);
      start = anchor >= 0 ? anchor + 1 : pos.s;
      first = false;
    }
    for (let i = start; i < page.rows.length; i++) {
      out.push({
        row: page.rows[i] as FailureRow,
        c,
        i,
        pageLength: page.rows.length,
        next: page.nextCursor,
      });
    }
    if (out.length >= need || page.nextCursor === null) return out;
    c = page.nextCursor;
  }
}

/** Newest first: `failedAt`, then `id`, both descending (the order of `failures.list`). */
const newer = (x: FailureRow, y: FailureRow): boolean =>
  x.failedAt.getTime() !== y.failedAt.getTime()
    ? x.failedAt.getTime() > y.failedAt.getTime()
    : x.id > y.id;

export const jobsFailures = impl.jobs.failures.handler(async ({ input, errors }) => {
  const raise = errors as unknown as Raise;
  if (input.tenantId !== undefined && !UUID.test(input.tenantId)) {
    throw raise.VALIDATION?.({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const badCursor = () =>
    raise.VALIDATION?.({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
  const queues = await allQueues(errors);
  const limit = input.limit ?? DEFAULT_LIMIT;
  const filter = {
    ...(input.state === undefined ? {} : { state: input.state }),
    ...(input.tenantId === undefined ? {} : { tenantId: input.tenantId }),
  };

  // One database: the plain page of its list.
  if (queues.length === 1) {
    const [queue] = queues as [Queue];
    let page: Awaited<ReturnType<Queue['failures']['list']>>;
    try {
      page = await queue.failures.list({
        ...filter,
        ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        limit,
      });
    } catch (error) {
      if (error instanceof TypeError) throw badCursor();
      throw error;
    }
    return { rows: page.rows.map(rowOut), nextCursor: page.nextCursor };
  }

  // Several databases: each pages its own list; the rows are merged newest first.
  const ids = queues.map((q) => q.databaseId);
  let positions: Positions;
  if (input.cursor === undefined) {
    positions = Object.fromEntries(ids.map((id) => [id, { c: null, s: 0, a: null }]));
  } else {
    const decoded = decodePositions(input.cursor, ids);
    if (!decoded) throw badCursor();
    positions = decoded;
  }
  const sources: { id: string; rows: Candidate[]; taken: number }[] = [];
  for (const queue of queues) {
    const pos = positions[queue.databaseId];
    if (!pos) continue;
    let rows: Candidate[];
    try {
      rows = await candidatesOf(queue, pos, filter, limit);
    } catch (error) {
      if (error instanceof TypeError) throw badCursor();
      throw error;
    }
    sources.push({ id: queue.databaseId, rows, taken: 0 });
  }
  const out: FailureRow[] = [];
  while (out.length < limit) {
    let best: (typeof sources)[number] | undefined;
    for (const s of sources) {
      const head = s.rows[s.taken];
      if (!head) continue;
      const bestHead = best?.rows[best.taken];
      if (!bestHead || newer(head.row, bestHead.row)) best = s;
    }
    if (!best) break;
    out.push((best.rows[best.taken] as Candidate).row);
    best.taken++;
  }
  const next: Positions = {};
  for (const s of sources) {
    const pos = positions[s.id] as Position;
    if (s.rows.length === 0) continue; // nothing left in this database
    if (s.taken === 0) {
      next[s.id] = pos;
      continue;
    }
    const last = s.rows[s.taken - 1] as Candidate;
    if (last.i + 1 < last.pageLength) {
      next[s.id] = { c: last.c, s: last.i + 1, a: last.row.id };
    } else if (last.next !== null) {
      next[s.id] = { c: last.next, s: 0, a: null };
    }
    // else: the last row of its last page was returned; the database is left out.
  }
  return {
    rows: out.map(rowOut),
    nextCursor: Object.keys(next).length === 0 ? null : encodePositions(next),
  };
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
    await commitChange(getTenantDb(tenantId, 'admin'), {
      actor: actorOf(context),
      action: 'job.retry',
      object: { kind: 'job', id: outboxId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx: TenantWriteTx) => {
        const rows = await tx.query(
          `update tenant.outbox set attempts = 0, available_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
            returning id`,
          [tx.tenantId, outboxId],
        );
        if (rows.length === 0) throw new EventGoneError();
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
  await queue.failures.resolve(failure.id, 'retried', context.staff.staffId);
  await context.audit.record(undefined, { target: `job_failure:${failure.id}` });
  return { ok: true as const };
});

export const jobsDiscard = impl.jobs.discard.handler(async ({ input, context, errors }) => {
  const { queue, failure } = await findFailure(input.id, errors);
  assertOpen(failure, errors);
  if (failure.outboxId !== null && failure.tenantId !== null) {
    try {
      // This job only, and never `processed_at`: other jobs of the event may still be open.
      await markEventDone(
        getTenantDb(failure.tenantId, 'admin'),
        failure.outboxId,
        failure.job,
        null,
      );
    } catch (error) {
      // A tenant that is gone has nothing left to mark; the failure is still given up.
      if (!isTenantGone(error)) throw error;
    }
  }
  await queue.failures.resolve(failure.id, 'discarded', context.staff.staffId);
  await context.audit.record(undefined, { target: `job_failure:${failure.id}` });
  return { ok: true as const };
});

// What the job queue (queue.ts, as `erp_dispatch`) and the reader of its figures (queue-figures.ts,
// as the app roles) share: the names of the queues, the shape and the cursor of a failure and the
// checks of the arguments. Pure: no connection, and pg-boss is not loaded.
import type {
  FailureDetail,
  FailurePage,
  FailureRow,
  FailureState,
  ListFailuresOptions,
  QueueName,
  WorkerKind,
  WorkQueueName,
} from './queue.ts';

export const WORK_QUEUES: readonly WorkQueueName[] = [
  'interactive',
  'automation',
  'bulk',
  'pdf',
  'webhooks',
  'staff',
];
export const QUEUE_NAMES: readonly QueueName[] = [...WORK_QUEUES, 'dead'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export const WORKER_KINDS: readonly WorkerKind[] = ['worker', 'staff', 'drain'];
const FAILURE_STATES: readonly FailureState[] = ['open', 'retried', 'discarded'];
const DEFAULT_PAGE = 50;
export const MAX_PAGE = 100;
export const WORKER_WINDOW_SECONDS = 24 * 3600;

export function assertJobId(id: unknown): asserts id is string {
  if (!isUuid(id)) throw new TypeError('a queue job id is a UUID');
}

export function assertSeconds(seconds: unknown, what: string): asserts seconds is number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    throw new TypeError(`${what} is a number of seconds from 0`);
  }
}

export function assertDateOrUndefined(value: unknown, what: string): void {
  if (value !== undefined && !(value instanceof Date && !Number.isNaN(value.getTime()))) {
    throw new TypeError(`${what} is a Date`);
  }
}

export function assertIds(ids: readonly string[] | undefined, what: string): void {
  if (ids !== undefined && !ids.every(isUuid)) throw new TypeError(`${what}: ids are UUIDs`);
}

export interface FailureDbRow {
  id: string;
  queue: string;
  job: string;
  tenant_id: string | null;
  outbox_id: string | null;
  attempts: number;
  code: string;
  message: string;
  failed_at: Date;
  state: FailureState;
  resolved_at: Date | null;
  resolved_by: string | null;
}

export const FAILURE_COLUMNS = `id::text as id, queue, job, tenant_id::text as tenant_id,
  outbox_id::text as outbox_id, attempts, code, message, failed_at, state, resolved_at,
  resolved_by::text as resolved_by`;

function failureRowOf(r: FailureDbRow): FailureRow {
  return {
    id: r.id,
    queue: r.queue,
    job: r.job,
    tenantId: r.tenant_id,
    outboxId: r.outbox_id,
    attempts: Number(r.attempts),
    code: r.code,
    message: r.message,
    failedAt: new Date(r.failed_at),
    state: r.state,
  };
}

/** The cursor of a page: the last row's `failed_at` (microseconds, as text) and id. */
function encodeCursor(failedAt: string, id: string): string {
  return Buffer.from(JSON.stringify([failedAt, id]), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { failedAt: string; id: string } {
  try {
    const v: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(v) &&
      v.length === 2 &&
      typeof v[0] === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v[0]) &&
      isUuid(v[1])
    ) {
      return { failedAt: v[0], id: v[1] };
    }
  } catch {
    // falls through to the error below
  }
  throw new TypeError('failures.list: the cursor is not one this list returned');
}

/** The row of `failures.get`; null without one. */
export function failureDetailOf(r: FailureDbRow | undefined): FailureDetail | null {
  if (!r) return null;
  return {
    ...failureRowOf(r),
    resolvedAt: r.resolved_at === null ? null : new Date(r.resolved_at),
    resolvedBy: r.resolved_by,
  };
}

/** The checked options of `failures.list`: the page's size and the row it starts after. */
export function listArguments(options: ListFailuresOptions): {
  limit: number;
  after: { failedAt: string; id: string } | null;
} {
  const limit = options.limit ?? DEFAULT_PAGE;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) {
    throw new TypeError(`failures.list: limit is 1 to ${MAX_PAGE}`);
  }
  if (options.state !== undefined && !FAILURE_STATES.includes(options.state)) {
    throw new TypeError(`failures.list: unknown state "${String(options.state)}"`);
  }
  if (options.tenantId !== undefined && !isUuid(options.tenantId)) {
    throw new TypeError('failures.list: tenantId is a UUID');
  }
  return { limit, after: options.cursor === undefined ? null : decodeCursor(options.cursor) };
}

/** The page of `limit` rows; `rows` holds one more when there is a next one. */
export function failurePageOf(
  rows: readonly (FailureDbRow & { cursor_at: string })[],
  limit: number,
): FailurePage {
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    rows: page.map(failureRowOf),
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursor_at, last.id) : null,
  };
}

export function assertResolve(id: unknown, state: unknown, staffId: unknown): void {
  assertJobId(id);
  if (state !== 'retried' && state !== 'discarded') {
    throw new TypeError('failures.resolve: state is retried or discarded');
  }
  if (!isUuid(staffId)) throw new TypeError('failures.resolve: staffId is a UUID');
}

export function assertCountedTenants(tenantIds: readonly string[] | undefined): void {
  if (tenantIds !== undefined && !(Array.isArray(tenantIds) && tenantIds.every(isUuid))) {
    throw new TypeError('failures.openCounts: tenantIds are UUIDs');
  }
}

/** One group of a count of the open failures. */
export interface OpenCountRow {
  tenant_id: string | null;
  n: number;
}

/** A row without a tenant counts in `total` only. */
export function openCountsOf(rows: readonly OpenCountRow[]): {
  total: number;
  byTenant: Map<string, number>;
} {
  const byTenant = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    const n = Number(r.n);
    total += n;
    if (r.tenant_id !== null) byTenant.set(r.tenant_id, n);
  }
  return { total, byTenant };
}

/** The checked argument of `failures.openCountsSince` as two lists in one order. */
export function sinceArguments(since: ReadonlyMap<string, Date>): {
  ids: string[];
  times: string[];
} {
  if (!(since instanceof Map)) {
    throw new TypeError('failures.openCountsSince: since is a Map of tenant id to time');
  }
  const ids: string[] = [];
  const times: string[] = [];
  for (const [tenantId, at] of since) {
    if (!isUuid(tenantId)) {
      throw new TypeError('failures.openCountsSince: tenant ids are UUIDs');
    }
    if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
      throw new TypeError('failures.openCountsSince: each time is a valid Date');
    }
    ids.push(tenantId);
    times.push(at.toISOString());
  }
  return { ids, times };
}

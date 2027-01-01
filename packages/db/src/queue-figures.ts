// @erp/db/queue-figures: what the client and the staff process know of the job queue without the
// queue's login (TS6BS14c, order 748). On a host only the workers may become `erp_dispatch`, so the
// figures come through the functions of tenant migration 3011: `jobs.readiness_figures` as
// `erp_client`, the six `jobs.staff_*` as the role the staff side reaches the database by (`erp_ops`
// or `erp_admin`, reach.ts; track T12H). This file never loads pg-boss and reads no variable of the
// queue's login; types alone come from queue.ts.
//
// Each read is one transaction on the pool of its role that also serves requests (`openTenantPool`:
// the region guard, the sealed credentials and the refused passwords are its own). So the database
// itself ends a statement that hangs (`statement_timeout`, for this transaction only), and one that
// got its connection too late is not begun: no read holds a connection past its limit.
//
// A database whose migration is behind has no such function. Its figures are *not known*
// (`QueueFiguresMissingError`, one log line per process and database); a caller must not take that
// for "no failure" or for a dead worker.
import type { Env } from './env.ts';
import type { Queue, QueueFailures, QueueOverview, WorkerKind } from './queue.ts';
import {
  assertCountedTenants,
  assertDateOrUndefined,
  assertIds,
  assertJobId,
  assertResolve,
  assertSeconds,
  FAILURE_COLUMNS,
  type FailureDbRow,
  failureDetailOf,
  failurePageOf,
  listArguments,
  MAX_PAGE,
  type OpenCountRow,
  openCountsOf,
  QUEUE_NAMES,
  sinceArguments,
  WORKER_KINDS,
  WORKER_WINDOW_SECONDS,
} from './queue-rows.ts';
import { forgetReach, isPermissionDenied, reachRole } from './reach.ts';
import { isUndefinedFunction } from './registry.ts';
import { openTenantPool, poolAfterAuthFailure, type Sql } from './tenant-db.ts';

/** How long one read may take, its wait for a connection included. */
export const QUEUE_FIGURES_TIMEOUT_MS = 5_000;

/** The part of `Queue` the staff process uses; a `Queue` fits it, so tests put scratch queues in. */
export interface QueueReader extends Pick<Queue, 'databaseId' | 'liveWorker' | 'stats'> {
  readonly failures: Pick<
    QueueFailures,
    'list' | 'get' | 'resolve' | 'openCounts' | 'openCountsSince'
  >;
}

export interface QueueFiguresOptions {
  /** The environment the connections are read from (default `process.env`). */
  env?: Env;
  /** Default `QUEUE_FIGURES_TIMEOUT_MS`. */
  timeoutMs?: number;
}

/** What `GET /api/health/ready` knows of the queue of one tenant database. */
export interface ReadinessFigures {
  /** The age of the oldest due pointer or ready job of the client's work queues. */
  lagSeconds: number;
  /** The open failures of the last hour outside the queue `staff`. */
  deadJobs: number;
  /** How long ago a worker of kind `worker` was last seen; null when none ever was. */
  workerSeenSeconds: number | null;
}

/** The database has no such function yet: its migrations are behind, and the figure is not known. */
export class QueueFiguresMissingError extends Error {
  readonly code = 'QUEUE_FIGURES_MISSING';
  constructor(databaseId: string) {
    super(`tenant database "${databaseId}" lacks the functions of migration 3011`);
    this.name = 'QueueFiguresMissingError';
  }
}

/** Who asks: the client, or the staff side by the reach of the database. */
type Asker = 'client' | 'staff';

/**
 * The policy `due_figures` shows the pointers to a session that signed in as `erp_client`,
 * `erp_admin` or `erp_ops` and to no other. A login of another name that may run the functions all the same (a
 * member of the role, a role that was set) would be told "no pointer" without an error, which reads
 * as an empty queue: its figures are not known.
 */
function assertLogin(login: string | undefined, as: Asker): void {
  const logins = as === 'client' ? ['erp_client'] : ['erp_ops', 'erp_admin'];
  if (login !== undefined && logins.includes(login)) return;
  throw Object.assign(
    new Error(
      `the figures of the queue need a connection that signed in as ${logins.join(' or ')}`,
    ),
    { code: 'QUEUE_FIGURES_LOGIN' },
  );
}

/** The databases this process has logged as behind. */
const behind = new Set<string>();

function missing(databaseId: string): QueueFiguresMissingError {
  if (!behind.has(databaseId)) {
    behind.add(databaseId);
    console.warn(`queue.figures_missing ${JSON.stringify({ databaseId })}`);
  }
  return new QueueFiguresMissingError(databaseId);
}

type Ask = <R>(text: string, params?: readonly unknown[]) => Promise<R[]>;

/**
 * Runs `work` in one transaction on a tenant database, within the limit. For `staff` as the role of
 * its reach: a kept answer that is wrong by now meets a 42501, which undoes the transaction whole, and
 * it runs once more by the reach as it is now. `TenantReachOffError` where this process does not reach
 * the database: nothing was asked.
 */
async function within<T>(
  databaseId: string,
  as: Asker,
  mode: '' | 'read only',
  { env, timeoutMs = QUEUE_FIGURES_TIMEOUT_MS }: QueueFiguresOptions,
  work: (ask: Ask) => Promise<T>,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  const run = (sql: Sql): Promise<T> =>
    sql.begin(mode, async (tx) => {
      const ask: Ask = async (text, params = []) => {
        const left = Math.ceil(end - Date.now());
        if (left <= 0) {
          throw Object.assign(new Error(`no answer within ${timeoutMs} ms`), { code: 'TIMEOUT' });
        }
        await tx.unsafe(
          `select set_config('statement_timeout', $1, true),
                  set_config('idle_in_transaction_session_timeout', $1, true)`,
          [String(left)],
        );
        return (await tx.unsafe(text, params as never[])) as never;
      };
      return work(ask);
    }) as Promise<T>;
  const attempt = async (): Promise<T> => {
    const role = as === 'client' ? 'client' : await reachRole(databaseId, env);
    const sql = await openTenantPool(databaseId, role, env);
    return run(sql).catch(async (failure: unknown) => {
      // A rotated password refused the connection: nothing was asked yet.
      const again = await poolAfterAuthFailure(sql, failure, databaseId, role, env);
      if (!again) throw failure;
      return run(again);
    });
  };
  try {
    return await attempt().catch((failure: unknown) => {
      if (as === 'client' || !isPermissionDenied(failure)) throw failure;
      forgetReach(databaseId, env);
      return attempt();
    });
  } catch (error) {
    throw isUndefinedFunction(error) ? missing(databaseId) : error;
  }
}

/**
 * The three numbers of one tenant database, read as `erp_client`; null when its migrations are
 * behind. Rejects when the database does not answer.
 */
export async function readinessFigures(
  databaseId: string,
  options: QueueFiguresOptions = {},
): Promise<ReadinessFigures | null> {
  try {
    const [row] = await within(databaseId, 'client', 'read only', options, (ask) =>
      ask<{
        lag_seconds: number;
        dead_jobs: number;
        worker_seen_seconds: number | null;
        login: string;
      }>(
        `select lag_seconds, dead_jobs, worker_seen_seconds, session_user::text as login
           from jobs.readiness_figures()`,
      ),
    );
    if (!row) throw new Error('jobs.readiness_figures answered no row');
    assertLogin(row.login, 'client');
    return {
      lagSeconds: row.lag_seconds,
      deadJobs: row.dead_jobs,
      workerSeenSeconds: row.worker_seen_seconds,
    };
  } catch (error) {
    if (error instanceof QueueFiguresMissingError) return null;
    throw error;
  }
}

interface WorkerDbRow {
  id: string;
  kind: WorkerKind;
  queues: string[];
  build: string | null;
  seen_at: Date;
}

interface FiguresDoc {
  queues: { name: string; queued: number; active: number; oldest_seconds: number }[];
  due: { count: number; oldest_seconds: number };
  open_failures: number;
}

const WORKERS = `select id::text as id, kind, queues, build, seen_at
   from jobs.staff_workers($1::float8, $2::timestamptz)`;
const PAGE = `select id::text as id, queue, job, tenant_id::text as tenant_id,
        outbox_id::text as outbox_id, attempts, code, message, failed_at, state,
        to_char(failed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at
   from jobs.staff_failures($1::text, $2::uuid, $3::timestamptz, $4::uuid, $5::int)`;

/**
 * The queue of one tenant database as the staff process sees it, each read by the reach of the
 * database. It holds no connection of its own and asks nothing until a method is called; there is
 * nothing to close.
 */
export function queueReader(databaseId: string, options: QueueFiguresOptions = {}): QueueReader {
  const read = <T>(work: (ask: Ask) => Promise<T>): Promise<T> =>
    within(databaseId, 'staff', 'read only', options, work);

  return {
    databaseId,

    async liveWorker(kind, withinSeconds, liveOptions = {}) {
      if (!WORKER_KINDS.includes(kind)) throw new TypeError(`liveWorker: unknown kind "${kind}"`);
      assertSeconds(withinSeconds, 'liveWorker: withinSeconds');
      assertDateOrUndefined(liveOptions.now, 'liveWorker: now');
      assertIds(liveOptions.ids, 'liveWorker');
      const ids = liveOptions.ids?.map((id) => id.toLowerCase());
      const rows = await read((ask) =>
        ask<WorkerDbRow>(WORKERS, [withinSeconds, liveOptions.now ?? null]),
      );
      return rows.some((row) => row.kind === kind && (!ids || ids.includes(row.id)));
    },

    async stats(): Promise<QueueOverview> {
      const [figures, workers] = await read(async (ask) => {
        const [row] = await ask<{ figures: FiguresDoc; login: string }>(
          'select jobs.staff_queue_figures() as figures, session_user::text as login',
        );
        assertLogin(row?.login, 'staff');
        return [row?.figures, await ask<WorkerDbRow>(WORKERS, [WORKER_WINDOW_SECONDS, null])];
      });
      if (!figures) throw new Error('jobs.staff_queue_figures answered nothing');
      const byName = new Map(figures.queues.map((queue) => [queue.name, queue]));
      return {
        workers: workers.map((r) => ({
          id: r.id,
          kind: r.kind,
          queues: r.queues,
          build: r.build,
          seenAt: new Date(r.seen_at),
        })),
        queues: QUEUE_NAMES.map((name) => ({
          name,
          queued: byName.get(name)?.queued ?? 0,
          active: byName.get(name)?.active ?? 0,
          oldestQueuedSeconds: byName.get(name)?.oldest_seconds ?? 0,
        })),
        due: { count: figures.due.count, oldestSeconds: figures.due.oldest_seconds },
        openFailures: figures.open_failures,
      };
    },

    failures: {
      async list(listOptions = {}) {
        const { limit, after } = listArguments(listOptions);
        const page = (ask: Ask, at: string | null, id: string | null, rows: number) =>
          ask<FailureDbRow & { cursor_at: string }>(PAGE, [
            listOptions.state ?? null,
            listOptions.tenantId ?? null,
            at,
            id,
            rows,
          ]);
        const rows = await read(async (ask) => {
          // One row more says whether there is a next page. The function gives 100 at most, so for
          // the largest page it is asked for by itself.
          const found = await page(
            ask,
            after?.failedAt ?? null,
            after?.id ?? null,
            Math.min(limit + 1, MAX_PAGE),
          );
          const last = found[MAX_PAGE - 1];
          if (limit < MAX_PAGE || !last) return found;
          return [...found, ...(await page(ask, last.cursor_at, last.id, 1))];
        });
        return failurePageOf(rows, limit);
      },

      async get(id) {
        assertJobId(id);
        const [row] = await read((ask) =>
          ask<FailureDbRow>(`select ${FAILURE_COLUMNS} from jobs.staff_failure($1::uuid)`, [id]),
        );
        return failureDetailOf(row);
      },

      async resolve(id, state, staffId) {
        assertResolve(id, state, staffId);
        const [row] = await within(databaseId, 'staff', '', options, (ask) =>
          ask<{ changed: boolean }>(
            'select jobs.staff_failure_resolve($1::uuid, $2::text, $3::uuid) as changed',
            [id, state, staffId],
          ),
        );
        return row?.changed === true;
      },

      async openCounts(tenantIds) {
        assertCountedTenants(tenantIds);
        if (tenantIds?.length === 0) return openCountsOf([]);
        return openCountsOf(
          await read((ask) =>
            ask<OpenCountRow>(
              'select tenant_id::text as tenant_id, n from jobs.staff_open_failures($1::uuid[])',
              [tenantIds === undefined ? null : [...tenantIds]],
            ),
          ),
        );
      },

      async openCountsSince(since) {
        const { ids, times } = sinceArguments(since);
        if (ids.length === 0) return new Map();
        const rows = await read((ask) =>
          ask<OpenCountRow>(
            `select tenant_id::text as tenant_id, n
               from jobs.staff_open_failures($1::uuid[], $2::timestamptz[])`,
            [ids, times],
          ),
        );
        return openCountsOf(rows).byTenant;
      },
    },
  };
}

// Records which database a process talks to (TS7BS13), for the tests that prove "0 connections": the
// real `postgres` driver behind a wrapper that writes down every client that is made and every
// statement, transaction or reservation asked of one, also of a client made earlier and on a
// connection it reserved. The dispatcher connects through pg-boss instead, and `openQueue` of
// `@erp/db/queue` is its only door. A test file mocks the modules itself, and imports this file for
// what was recorded:
//   vi.mock('postgres', async (importOriginal) =>
//     (await import('<path>/recording.ts')).recordPostgres(await importOriginal()));
//   vi.mock('@erp/db/queue', async (importOriginal) =>
//     (await import('<path>/recording.ts')).recordQueues(await importOriginal()));
import type { openQueue } from '../../src/queue.ts';

export interface RecordedClient {
  login: string;
  /** The PostgreSQL name of the database. */
  database: string;
  /** A tenant pool of tenant-db.ts (`madeByTenantDb`), not a platform or a check's client. */
  tenant: boolean;
}

export const recorded = {
  /** Every client that was made. */
  made: [] as RecordedClient[],
  /** Everything asked of a client: the statement, or the name of the call. */
  asked: [] as (RecordedClient & { text: string; params: unknown[] })[],
  /** The id of every tenant database a queue was opened in, also when that failed. */
  queues: [] as string[],
};

export function resetRecorded(): void {
  recorded.made.length = 0;
  recorded.asked.length = 0;
  recorded.queues.length = 0;
}

type Fn = (...args: unknown[]) => unknown;

/**
 * Whether the client being made now is a tenant pool: `newPool` of tenant-db.ts asked for it. By
 * the caller, because the options tell nothing: every connection sets `types` (json-types.ts).
 */
export const madeByTenantDb = (): boolean =>
  /\bnewPool\b.*[\\/]tenant-db\.ts/.test(new Error().stack ?? '');

/** The value of a parameter, also of one sent with its type (`sql.typed`). */
const plainValue = (param: unknown): unknown =>
  param !== null && typeof param === 'object' && 'value' in param && 'type' in param
    ? param.value
    : param;

export function recordPostgres<T extends { default: unknown }>(actual: T): T {
  const real = actual.default as Fn;
  const recording = (...args: unknown[]): unknown => {
    const sql = real(...args) as Record<'unsafe' | 'begin' | 'reserve', Fn>;
    if (typeof args[0] !== 'string') return sql;
    const url = new URL(args[0]);
    const client: RecordedClient = {
      login: url.username,
      database: url.pathname.slice(1),
      tenant: madeByTenantDb(),
    };
    recorded.made.push(client);
    const note = (text: string, params: unknown[]) =>
      void recorded.asked.push({ ...client, text, params });
    const noted =
      (unsafe: Fn): Fn =>
      (...called) => {
        note(String(called[0]), Array.isArray(called[1]) ? called[1].map(plainValue) : []);
        return unsafe(...called);
      };
    sql.unsafe = noted(sql.unsafe);
    const { begin, reserve } = sql;
    sql.begin = (...called) => {
      note('begin', []);
      return begin(...called);
    };
    // A statement with a limit goes on a connection of its own (`withinLimit` of platform-api.ts).
    sql.reserve = (...called) => {
      note('reserve', []);
      const lease = reserve(...called) as Promise<{ unsafe: Fn }> & { cancel(): Promise<void> };
      const own = lease.then((conn) => Object.assign(conn, { unsafe: noted(conn.unsafe) }));
      return Object.assign(own, { cancel: () => lease.cancel() });
    };
    return sql;
  };
  Object.assign(recording, real);
  return { ...actual, default: recording };
}

export function recordQueues<T extends { openQueue: typeof openQueue }>(actual: T): T {
  return {
    ...actual,
    openQueue: (options: Parameters<typeof openQueue>[0] = {}) => {
      recorded.queues.push(options.databaseId ?? 'main');
      return actual.openQueue(options);
    },
  };
}

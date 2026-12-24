// Records which database a process talks to (TS7BS13), for the tests that prove "0 connections": the
// real `postgres` driver behind a wrapper that writes down every client that is made and every
// statement, transaction or reservation asked of one, also of a client made earlier. The dispatcher
// connects through pg-boss instead, and `openQueue` of `@erp/db/queue` is its only door. A test file
// mocks the modules itself, and imports this file for what was recorded:
//   vi.mock('postgres', async (importOriginal) =>
//     (await import('<path>/recording.ts')).recordPostgres(await importOriginal()));
//   vi.mock('@erp/db/queue', async (importOriginal) =>
//     (await import('<path>/recording.ts')).recordQueues(await importOriginal()));
import type { openQueue } from '../../src/queue.ts';

export interface RecordedClient {
  login: string;
  /** The PostgreSQL name of the database. */
  database: string;
  /** A tenant pool (`madeByTenantPools`), not a platform or a check's client. */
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
 * Whether the client being made is a pool of tenant-db.ts, by the file that calls the driver: every
 * kind of connection has the same options since all of them take `JSON_TYPES`. Called by the wrapper
 * of the driver itself, whose own file (`wrapper`) and this one are skipped; only the next caller
 * counts, because tenant-db.ts also asks the platform's functions, whose client is their own.
 */
export function madeByTenantPools(wrapper = 'recording.ts'): boolean {
  const frames = (new Error().stack ?? '').split('\n').slice(1);
  const caller = frames.find((f) => !f.includes('recording.ts') && !f.includes(wrapper));
  return caller?.includes('/packages/db/src/tenant-db.ts') ?? false;
}

export function recordPostgres<T extends { default: unknown }>(actual: T): T {
  const real = actual.default as Fn;
  const recording = (...args: unknown[]): unknown => {
    const sql = real(...args) as Record<'unsafe' | 'begin' | 'reserve', Fn>;
    if (typeof args[0] !== 'string') return sql;
    const url = new URL(args[0]);
    const client: RecordedClient = {
      login: url.username,
      database: url.pathname.slice(1),
      tenant: madeByTenantPools(),
    };
    recorded.made.push(client);
    for (const name of ['unsafe', 'begin', 'reserve'] as const) {
      const own = sql[name];
      sql[name] = (...called: unknown[]) => {
        const text = name === 'unsafe' ? String(called[0]) : name;
        const params = name === 'unsafe' && Array.isArray(called[1]) ? [...called[1]] : [];
        recorded.asked.push({ ...client, text, params });
        return own(...called);
      };
    }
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

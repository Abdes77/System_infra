// `@erp/db` with faults a test switches on: a process that dies in a move, a platform that takes no
// index row. A test file wires it, before its imports:
//   vi.mock('@erp/db', async (importOriginal) =>
//     (await import('./faulty-db.ts')).faultyDb(await importOriginal<typeof import('@erp/db')>()));
// Everything is as in the real module until a switch is thrown.
import type { Change, PlatformApi, SqlRunner, TenantDb } from '@erp/db';

const WRITE = /^\s*(insert|update|delete)\b/i;

/** The process dies before its second write statement. */
export function dying<T extends SqlRunner>(tx: T): T {
  let writes = 0;
  const query: SqlRunner['query'] = (text, params) => {
    if (WRITE.test(text)) writes += 1;
    if (writes > 1) throw new Error('the process died after its first write');
    return tx.query(text, params);
  };
  return { ...tx, query };
}

export const dbFaults: {
  /** `apply` of every change dies before its second write statement. */
  killing: boolean;
  /** Is asked before every change, and may throw what the database would. */
  commit: ((action: string) => void) | null;
  /** Answers instead of the platform when an index row is written. */
  indexPut: PlatformApi['experiment_index_put'] | null;
} = { killing: false, commit: null, indexPut: null };

export function faultyDb(real: typeof import('@erp/db')): typeof import('@erp/db') {
  return {
    ...real,
    commitChange: async <T>(db: TenantDb, change: Change<T>) => {
      dbFaults.commit?.(change.action);
      return real.commitChange(
        db,
        dbFaults.killing ? { ...change, apply: (tx) => change.apply(dying(tx)) } : change,
      );
    },
    platformApi: (...args) => {
      const api = real.platformApi(...args);
      return dbFaults.indexPut ? { ...api, experiment_index_put: dbFaults.indexPut } : api;
    },
  };
}

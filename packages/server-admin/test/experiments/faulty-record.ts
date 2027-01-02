// `@erp/db` whose record of a staff look can fail. It imports types alone: what a mock's factory loads must
// not load `@erp/db` itself. A test file wires it, before its imports:
//   vi.mock('@erp/db', async (importOriginal) =>
//     (await import('./faulty-record.ts')).faultyRecord(await importOriginal<typeof import('@erp/db')>()));
import type { SqlRunner } from '@erp/db';

/**
 * Which record of a look cannot be written: the tenant's log row of the request (`access`, the row
 * the runner of the staff tasks writes), the tenant's half of the daily record (`tenant`), or its staff
 * audit row (the rows of the task itself are written).
 */
export const recordFaults = { access: false, tenant: false, staffAudit: false };

export function faultyRecord(real: typeof import('@erp/db')): typeof import('@erp/db') {
  const failing = (tx: SqlRunner): SqlRunner => ({
    ...tx,
    query: async (text, params) => {
      const isLook = params?.includes('experiments.staff_read');
      if (recordFaults.staffAudit && isLook && text.includes('insert into platform.staff_audit')) {
        throw new Error('the staff audit is away');
      }
      return tx.query(text, params);
    },
  });
  return {
    ...real,
    commitChange: (...[db, change]: Parameters<typeof real.commitChange>) =>
      real.commitChange(db, {
        ...change,
        audit: (result) => {
          const away =
            (recordFaults.access && change.action.startsWith('staff_access.')) ||
            (recordFaults.tenant && change.action === 'experiments.staff_read');
          if (away) throw new Error('the audit log of the tenant is away');
          return change.audit(result);
        },
      }),
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...db,
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          db.transaction((tx) => fn(failing(tx))),
      };
    },
  } as typeof import('@erp/db');
}

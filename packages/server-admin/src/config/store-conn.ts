// The template store's connection for staff work on the platform database: moved here from
// `procedures/templates.ts` so the `templates.*` procedures and the change sets (`change-sets.ts`)
// share one (autobuild/steps/T11E-contract.md section 6).
import { authDb, type SqlRunner } from '@erp/db';

/**
 * One connection for the store: the statements of an open transaction of `authDb`. The store's
 * own `begin`, `commit` and `rollback` are left to that transaction (a throw rolls it back), so
 * the audit row of the request can be written in it too. The store sends JSON as text for
 * `$n::jsonb`. The cast through `text` is no longer needed for that: the pool takes a text as the
 * JSON it is (`JSON_TYPES` of packages/db), so both forms store the same. It dates from when the
 * pool encoded a text again.
 */
export const storeConn = (tx: SqlRunner): SqlRunner => ({
  async query(text, params) {
    if (/^\s*(begin|commit|rollback)\s*$/i.test(text)) return [];
    return tx.query(text.replace(/(\$\d+)::jsonb/g, '$1::text::jsonb'), params);
  },
});

/** Runs `run` in one transaction on the admin role's platform connection. */
export const inStore = <T>(run: (conn: SqlRunner, tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction((tx) => run(storeConn(tx), tx));

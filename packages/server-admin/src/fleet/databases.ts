// The databases the staff server watches (TS6BS09a, docs/design/part-30.md 2.2): the one list behind
// the fleet rules, the hourly isolation check, the hourly look at the dated parts, the parts rules
// and the archive runs. A database being prepared, switched off or retired serves nobody: it has no
// worker to miss and may not be reachable, and one such row must neither stop a rule for the others
// nor keep an alert open.
import { type AuthDb, authDb } from '@erp/db';
import type { AlertRuleContext } from './alerts.ts';
import { fleetErrorCode } from './budget.ts';

/**
 * The ids of `platform.databases` in state `active` or `draining`, by id, read as `erp_admin`.
 *
 * "Served" is the state alone: this list knows no region and names the databases of every one, as
 * staff code may. It is not `servedDatabaseRegions` (packages/db/src/regions.ts), the regions whose
 * databases one deployment serves; client code walks `localDatabaseIds` and `localDispatchIds`.
 */
export async function servedDatabaseIds(db: AuthDb = authDb('admin')): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select id from platform.databases where state in ('active', 'draining') order by id`,
  );
  return rows.map((r) => String(r.id));
}

/**
 * Asks each of `ids` on its own: one that refuses its connection must not take the rule from the
 * others. It is named in the log, and its open alerts stay (`ctx.notReached`); the hourly isolation
 * check, which connects to every served database as `erp_admin`, raises the alert `isolation_defect`
 * for one that does not answer that role. The two rules of the queue do not ask here: one whose
 * dispatch URL fails opens `worker_down` (`alert-rules.ts`).
 * Answers whether every database was asked.
 */
export async function askEach(
  ctx: AlertRuleContext,
  rule: string,
  ids: readonly string[],
  ask: (databaseId: string) => Promise<void>,
): Promise<boolean> {
  let all = true;
  for (const databaseId of ids) {
    try {
      await ask(databaseId);
    } catch (error) {
      all = false;
      ctx.notReached?.(databaseId);
      console.error(
        `fleet: ${rule}.database_not_reached ${JSON.stringify({ database: databaseId, code: fleetErrorCode(error) })}`,
      );
    }
  }
  return all;
}

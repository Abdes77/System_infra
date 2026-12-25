// The databases the staff server watches (TS6BS09a, docs/design/part-30.md 2.2): the one list behind
// the fleet rules, the hourly isolation check, the hourly look at the dated parts, the parts rules
// and the archive runs. A database being prepared, switched off or retired serves nobody: it has no
// worker to miss and may not be reachable, and one such row must neither stop a rule for the others
// nor keep an alert open.
import { type AuthDb, authDb } from '@erp/db';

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

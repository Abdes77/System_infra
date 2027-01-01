// The region rule of a tenant move (docs/design/part-30.md 2.21, "Cross-region"), for the copy
// engine (its built-in hook) and for whoever schedules a move. The staff API may not import
// `@erp/db/copy`, so this file imports nothing of `copy/` and is exported from `@erp/db`.
import type { SqlRunner } from './contract.ts';
import { servingRegion } from './regions.ts';

/** The code of a move whose target is no longer `takesTenantSql`. */
export const TARGET_NOT_ACTIVE = 'database_not_active';

/**
 * Whether the database `alias` of `platform.databases` may be filled with a tenant: it is in service,
 * and no removal of it has begun or ended. A removal looks inside a database once and then drops it
 * (`removeDatabase`), so a move asks this in the statement that writes, with the row locked.
 */
export const takesTenantSql = (alias: string): string =>
  `(${alias}.state = 'active' and not ${alias}.provider_ref ? 'removing' and ${alias}.removed_ref is null)`;

/**
 * The state of the database `alias` as a move counts it, for a look that says why: one whose removal
 * has begun or ended is `retired`, which the registry's own guard makes it. Null without a row.
 */
export const stateForMoveSql = (alias: string): string =>
  `case when ${alias}.provider_ref ? 'removing' or ${alias}.removed_ref is not null then 'retired'
        else ${alias}.state end`;

/**
 * Whether the tenant's stored files decide about a move between these regions: two regions that one
 * deployment serves. Else the answer of `crossRegionRefusal` is the same with and without files, and
 * nobody needs to look into the tenant for it.
 */
export const filesDecideMove = (from: string, to: string): boolean =>
  from !== to && servingRegion(from) === servingRegion(to);

/**
 * Why a tenant may not move from the region `from` to the region `to`, or null. Between two regions
 * that different deployments serve no tenant moves, with or without files: nothing hands the workspace
 * over to the other deployment, which would answer 404 for it, and the first one could then not end the
 * move, nor delete, export or restore the tenant. `handled`: a move hook takes care of both
 * (`crossRegion` of `registerMoveHook`).
 */
export function crossRegionRefusal({
  from,
  to,
  hasFiles,
  handled,
}: {
  from: string;
  to: string;
  hasFiles: boolean;
  handled: boolean;
}): { code: 'cross_region'; message: string } | null {
  if (from === to || handled) return null;
  if (!filesDecideMove(from, to)) {
    return {
      code: 'cross_region',
      message:
        `region "${to}" is served by another deployment than region "${from}", ` +
        'and no tenant can be handed over from one to the other yet',
    };
  }
  if (!hasFiles) return null;
  return {
    code: 'cross_region',
    message: `the tenant has stored files, which would stay in region "${from}", not "${to}"`,
  };
}

/**
 * Whether the tenant of this transaction has a stored file: a file object, or a row of the older
 * `tenant.files`. Without a tenant set it fails, and does not answer "no".
 */
export async function tenantHasFiles(tx: SqlRunner): Promise<boolean> {
  const [row] = await tx.query<{ has: boolean }>(
    `select exists (select from tenant.file_objects
                     where tenant_id = current_setting('app.tenant_id')::uuid)
         or exists (select from tenant.files
                     where tenant_id = current_setting('app.tenant_id')::uuid) as has`,
  );
  return row?.has === true;
}

// The region rule of a tenant move (docs/design/part-30.md 2.21, "Cross-region"), for the copy
// engine (its built-in hook) and for whoever schedules a move. The staff API may not import
// `@erp/db/copy`, so this file imports nothing of `copy/` and is exported from `@erp/db`.
import type { SqlRunner } from './contract.ts';

/**
 * Why a tenant may not move from the region `from` to the region `to`, or null. `handled`: a move
 * hook takes the stored files along (`crossRegion` of `registerMoveHook`).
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
  if (from === to || !hasFiles || handled) return null;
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

// Stored totals and the writes the change log does not see (track TS9B): a computed value is
// changed without a new version and without a change-log row, so upkeep cannot follow it. A
// definition with a computed field is refused (`definitionAllowed`), but a plain field can get a
// formula and lose it again while a rollup of it is kept: its members would then be wrong and its
// hash still match. The write itself therefore switches such rollups off.
import type { TenantWriteTx } from '@erp/db';

/**
 * Sets every `building` or `live` rollup of the type whose dimensions, date field or measured
 * fields name one of `fieldIds` to `disabled`, reason `config`, inside the caller's write
 * transaction; resolves to how many. The daily plan may create the definition again, filled anew.
 * No advisory lock is taken: the upkeep holds it while it waits for nothing this caller holds.
 */
export async function switchOffRollupsOf(
  tx: TenantWriteTx,
  typeId: string,
  fieldIds: readonly string[],
): Promise<number> {
  if (fieldIds.length === 0) return 0;
  const rows = await tx.query(
    `update tenant.totals_rollups
        set state = 'disabled', reason = 'config', updated_at = now()
      where tenant_id = $1::uuid and type_id = $2::uuid and state in ('building', 'live')
        and (dims && $3::text[] or measures && $3::text[] or date_field = any($3::text[]))
      returning id`,
    [tx.tenantId, typeId, [...fieldIds]],
  );
  return rows.length;
}

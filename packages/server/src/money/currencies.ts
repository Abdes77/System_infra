// The currencies of a workspace (design part 14, 4.2 "Currencies"). `usableCurrencies` answers
// the codes a money value may be entered in: the tenant's own list by `position`, then `code`,
// with the base currency of every entity not archived put in front when the list lacks it (the
// default entity's first, then by entity code); `['USD']` when both are empty. The writer of the
// list (`setCurrencies`) comes with T14ES06.
import type { TenantDb } from '@erp/db';

/** The currency of a workspace that has neither a list nor an entity (D5, `DEFAULT_CURRENCY`). */
const FALLBACK = 'USD';

export async function usableCurrencies(db: TenantDb): Promise<string[]> {
  const { enabled, bases } = await db.read(async (tx) => ({
    enabled: await tx.query<{ code: string }>(
      `select code from tenant.currencies where tenant_id = $1::uuid order by position, code`,
      [tx.tenantId],
    ),
    bases: await tx.query<{ code: string }>(
      `select base_currency as code from tenant.legal_entities
        where tenant_id = $1::uuid and archived_at is null
        order by is_default desc, legal_entities.code`,
      [tx.tenantId],
    ),
  }));
  const listed = enabled.map((row) => row.code);
  const front: string[] = [];
  for (const { code } of bases) {
    if (!listed.includes(code) && !front.includes(code)) front.push(code);
  }
  const usable = [...front, ...listed];
  return usable.length > 0 ? usable : [FALLBACK];
}

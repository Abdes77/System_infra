// Template upgrades of tenants, staff only (docs/contracts/configuration.md §10.7, R17).
// A stub with the signature of the contract until step S033 builds it.
import type { ConfigIssue, Pin, UpgradePlan } from '@erp/config';
import type { Actor } from '@erp/db';

/** The result for one tenant; a failed tenant wrote nothing. */
export type UpgradeOutcome =
  | { tenantId: string; ok: true; version: number; plan: UpgradePlan }
  | { tenantId: string; ok: false; code: string; message: string; issues?: ConfigIssue[] };

/** configuration.md §10.7: upgrades each tenant to `target` on its own; one outcome per tenant. */
export async function applyUpgrade(
  _tenantIds: readonly string[],
  _target: Pin,
  _actor: Actor,
): Promise<UpgradeOutcome[]> {
  throw new Error('@erp/server-admin/config: applyUpgrade is not built yet (step S033)');
}

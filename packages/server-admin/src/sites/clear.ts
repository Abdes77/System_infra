// Letting a version go on that waits for staff (Q45.1204): a row `staff_cleared`, which the trigger of
// tenant migration 4504 takes from the role `admin` alone. It moves no pointer and puts nothing online:
// the company's admins are told (`sites.tell`), and the yes stays theirs. A clearing ends the flags that
// stand; the nightly look flags the version again only for what was never found in it before.
import type { Actor, Json, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { changeSite } from '@erp/server/sites';
import { flagStateOf, SiteFlagError } from './look.ts';
import { holdSite } from './stop.ts';

/**
 * Clears the version, if `flagId` is still its newest flag: nobody clears what they have not seen.
 * Asked under the site's lock, which every flag and every other clearing takes first.
 */
export async function clearStaffSite(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; versionId: string; flagId: string },
): Promise<void> {
  const { siteId, versionId, flagId } = input;
  await changeSite(db, actor, siteId, {
    action: 'site.version.clear',
    apply: async (tx) => {
      await holdSite(tx, siteId);
      const [version] = await tx.query(
        `select 1 from tenant.site_versions
          where tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid`,
        [tx.tenantId, siteId, versionId],
      );
      if (!version) throw new NotFoundError();
      const flags = await flagStateOf(tx, versionId);
      if (!flags?.waits) throw new SiteFlagError('not_flagged');
      if (flags.flagId !== flagId) throw new SiteFlagError('stale');
      await tx.query(
        `insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'staff_cleared')`,
        [tx.tenantId, newId(), siteId, versionId],
      );
    },
    audit: () => ({ versionId, flagId }),
    events: (): { topic: string; payload: Json }[] => [
      // The list of staff is right at once, and the alert ends.
      { topic: 'site.state.changed', payload: { siteId } },
      { topic: 'site.version.cleared', payload: { siteId, versionId } },
    ],
  });
}

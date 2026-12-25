// The step `upkeep` (design part 43, 7.6), one pass a day: the hourly job of a tenant's tests does
// not run for a tenant without the feature, so its old units are deleted here. It visits every
// such tenant with an index row, whatever the row says, so a row that says `ended` of an open test
// hides that test for a day at most. A tenant with nothing left costs two queries.
import { commitChange, getTenantDb } from '@erp/db';
import { purgeTenantUnits } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS } from '../../fleet/budget.ts';
import { closeAndLook } from '../close.ts';
import type { PlatformTickStep } from '../tick.ts';
import { walkTenants } from '../walk.ts';

/** Units: the tests that were ended and the units that were deleted. */
export const upkeepStep: PlatformTickStep = {
  name: 'upkeep',
  run: (ctx) =>
    walkTenants(ctx, {
      name: 'upkeep',
      everySeconds: 86_400,
      openOnly: false,
      async visit(tenantId) {
        const { closed, oldUnits } = await closeAndLook(tenantId, ctx.now);
        let units = closed;
        let again = oldUnits;
        const db = getTenantDb(tenantId, 'admin');
        while (again) {
          if (ctx.left() < FLEET_STOP_MARGIN_MS) return { units, left: true };
          const slice = await purgeTenantUnits(db, (change) => commitChange(db, change), ctx.now);
          units += slice.deleted;
          again = slice.again;
        }
        return { units };
      },
    }),
};

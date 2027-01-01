// `views` of the staff contract: the named reads of the staff app (design part 60, 4.2),
// `views.<module>.<name>`, each made with `staffViewProcedure` from its spec in `./modules`. A view
// has the permission of the procedure it stands for. test/views.test.ts holds this group,
// `STAFF_MODULE_PARTS` and the handlers of packages/server-admin/src/procedures/views to one set.
import { staffViewProcedure } from './meta.ts';
import { plansAll, tenantsAll } from './modules/index.ts';

export const views = {
  plans: {
    /** `plans.list` with the columns a table shows. */
    all: staffViewProcedure('tenants.read', plansAll),
  },
  tenants: {
    /** `tenants.list` without `total`, `offset` and `search`. */
    all: staffViewProcedure('tenants.read', tenantsAll),
  },
};

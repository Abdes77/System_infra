// `views`: the named reads of the modules (design part 60, 4.2), `views.<module>.<name>`, each made
// with `viewProcedure` from its spec in `@erp/module-registry`. A view has the feature, the grant
// and whatever else the meta of the procedure it stands for says. test/views.test.ts holds this
// group, `MODULE_PARTS` and the handlers of packages/server/src/procedures/views to one set.
import { auditEntries } from '@erp/module-registry';
import { viewProcedure } from '../meta.ts';

export const views = {
  audit: {
    /** `audit.list` without `detail` and the staff member's id. */
    entries: viewProcedure({ feature: 'audit.log', grant: 'manageMembers' }, auditEntries),
  },
};

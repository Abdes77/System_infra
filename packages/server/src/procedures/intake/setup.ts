// `intake.setup.*` (docs/design/part-40-settings.md section 4.3; autobuild/SPEC.md Q40.518). What is
// proposed, stored and shown is `../../intake/setup.ts`; whose the project is, `../../intake/store.ts`.
import { getSetup, proposeForPlan, saveSetup } from '../../intake/setup.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered, changing } from './projects.ts';

export const setup = {
  get: impl.intake.setup.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => getSetup(t, input.projectId));
  }),

  propose: impl.intake.setup.propose.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, () => proposeForPlan(t, input.projectId, input.planVersion));
  }),

  save: impl.intake.setup.save.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, () => saveSetup(t, input.projectId, input));
  }),
};

// `intake.plan.*` (docs/design/part-40-core.md sections 4.3 and 5.2; autobuild/SPEC.md Q40.107).
// Whose the project is, and every read and write, is `../../intake/store.ts`; what a person may
// import into `../../intake/targets.ts`; whether a plan holds `../../intake/plan.ts`.
import { ValidationError } from '@erp/db';
import type { IntakePlan } from '@erp/intake';
import { checkPlan, needsOf, targetsOfTables } from '../../intake/plan.ts';
import { ownPlan, refusePlanChange, savePlan, startPropose } from '../../intake/store.ts';
import { targetsFor } from '../../intake/targets.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered, changing } from './projects.ts';

/** The plan of a project of the caller, held against its tables and the caller's rights of now. */
async function planOut(t: TenantContext, projectId: string) {
  const state = await ownPlan(t.db, t.user.id, projectId);
  const targets = targetsFor(t);
  const checked =
    state.plan === null
      ? { plan: null, issues: [] }
      : checkPlan({ plan: state.plan, objects: state.ready, targets });
  return {
    plan: state.plan,
    planVersion: state.project.planVersion,
    tables: targetsOfTables(checked.plan, state.ready),
    open: state.open,
    stillToAsk: state.toAsk,
    issues: checked.issues,
    targets,
    needs: needsOf(checked.plan),
  };
}

export const plan = {
  get: impl.intake.plan.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => planOut(t, input.projectId));
  }),

  // The rules run in the job `../../jobs/intake-propose.ts`, never in a request: nothing can stop
  // them half-way.
  propose: impl.intake.plan.propose.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => ({
      runId: await startPropose(t.db, t.actor, t.user.id, input.projectId, input.expectedVersion),
    }));
  }),

  save: impl.intake.plan.save.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      const { projectId, expectedVersion } = input;
      const state = await ownPlan(t.db, t.user.id, projectId);
      refusePlanChange(state, expectedVersion);
      const { plan, issues } = checkPlan({
        plan: input.plan,
        objects: state.ready,
        targets: targetsFor(t),
      });
      const wrong = issues.filter(({ level }) => level === 'error');
      if (wrong.length > 0) {
        throw new ValidationError(wrong.map(({ path, code }) => ({ path, code })));
      }
      await savePlan(t.db, t.actor, { projectId, expectedVersion, plan: plan as IntakePlan });
      return planOut(t, projectId);
    });
  }),
};

// `intake.collect.start` (docs/design/part-40-core.md section 4.3; autobuild/SPEC.md Q40.105). What
// it starts is the job `../../jobs/intake-collect.ts`; the checks and rows are `startCollect`.
import { refuseReadWithoutRight } from '../../intake/connected/projects.ts';
import { startCollect } from '../../intake/store.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { changing } from './projects.ts';

export const collect = {
  start: impl.intake.collect.start.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      await refuseReadWithoutRight(t, errors, input.projectId);
      return { runId: await startCollect(t.db, t.actor, t.user.id, input.projectId) };
    });
  }),
};

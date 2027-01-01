// `intake.undo.*` (docs/design/part-40-core.md sections 4.3 and 5.6; autobuild/SPEC.md Q40.161 and
// Q40.164). What `start` starts is the job `../../jobs/intake-undo.ts`; its checks and rows are
// `startUndo`. What `kept` names is decided by the caller's own record store.
import { startUndo } from '../../intake/store.ts';
import { keptRecords } from '../../intake/undo.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered, changing } from './projects.ts';

export const undo = {
  start: impl.intake.undo.start.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => ({
      runId: await startUndo(t.db, t.actor, t.user.id, input.projectId, input.runId),
    }));
  }),

  kept: impl.intake.undo.kept.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => keptRecords(t.db, t.store, t.user.id, input));
  }),
};

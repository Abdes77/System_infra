// `intake.report.*` (docs/design/part-40-core.md sections 4.3 and 5.5; autobuild/SPEC.md Q40.140). The
// counts were made when the load ended (`reportOf`); what they may name is decided here and now, by
// `runShown`, as for every other answer that holds a run.
import { runShown } from '../../intake/preview-read.ts';
import { skippedPage } from '../../intake/report.ts';
import { ownRun } from '../../intake/store.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered } from './projects.ts';

export const report = {
  get: impl.intake.report.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, async () =>
      runShown(t, await ownRun(t.db, t.user.id, input.projectId, input.runId)),
    );
  }),

  // `skippedPage` asks itself whose the project is, before anything else.
  skipped: impl.intake.report.skipped.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => skippedPage(t.db, t.user.id, input));
  }),
};

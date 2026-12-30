// `intake.preview.*` (docs/design/part-40-core.md section 4.3; autobuild/SPEC.md Q40.133). What `start`
// starts is the job `../../jobs/intake-preview.ts`; the checks, the answer and its examples are
// `../../intake/preview-read.ts`.
import { readPreview, startPreview } from '../../intake/preview-read.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered, changing } from './projects.ts';

export const preview = {
  start: impl.intake.preview.start.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => ({
      runId: await startPreview(t, input.projectId, input.planVersion),
    }));
  }),

  get: impl.intake.preview.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => readPreview(t, input));
  }),
};

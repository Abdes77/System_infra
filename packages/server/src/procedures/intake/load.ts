// `intake.load.*` (docs/design/part-40-core.md section 4.3; autobuild/SPEC.md Q40.135). The refusals and
// their order are `../../intake/load-start.ts`; what `start` starts is the job
// `../../jobs/intake-load.ts`.
import { startLoad, UnconfirmedError } from '../../intake/load-start.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { changing } from './projects.ts';

export const load = {
  start: impl.intake.load.start.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      try {
        return await startLoad(t, input);
      } catch (error) {
        if (!(error instanceof UnconfirmedError)) throw error;
        // `answered` would pass on the reason alone. The names go to the person and nowhere else.
        const { reason, missing } = error;
        throw errors.CONFLICT({ data: { reason, missing } });
      }
    });
  }),
};

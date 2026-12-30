// `intake.files.*` (docs/design/part-40-core.md section 4.3; autobuild/SPEC.md Q40.104). The checks,
// the rows and the bytes are `../../intake/uploads.ts`; here only who calls, and the refusal of
// what changes something from a preview.
import { completeSource, removeSource, startSource } from '../../intake/uploads.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { changing } from './projects.ts';

export const files = {
  start: impl.intake.files.start.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, () =>
      startSource(
        t.db,
        t.actor,
        t.user.id,
        input,
        { limits: t.limits, usage: t.usage },
        { documents: t.features.includes('intake.documents') },
      ),
    );
  }),

  complete: impl.intake.files.complete.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => ({
      state: await completeSource(t.db, t.actor, t.user.id, input.projectId, input.sourceId),
    }));
  }),

  remove: impl.intake.files.remove.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      await removeSource(t.db, t.actor, t.user.id, input.projectId, input.sourceId);
      return {};
    });
  }),
};

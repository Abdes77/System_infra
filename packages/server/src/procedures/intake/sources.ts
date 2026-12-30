// `intake.sources.*` (autobuild/SPEC.md Q40.335, Q40.336): an import from a platform a connection
// reads. The request path has checked the feature `intake.core` and, for all but `list` and `get`,
// the grant `config.edit.workflows`, as for a connection itself. What each does, and every check of
// it, is `../../intake/connected/projects.ts`.
import {
  choiceOf,
  chooseObjects,
  createConnectedProject,
  listSources,
  objectsOf,
} from '../../intake/connected/projects.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered, changing } from './projects.ts';

export const sources = {
  list: impl.intake.sources.list.handler(({ context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, async () => ({ sources: listSources(t.features) }));
  }),

  create: impl.intake.sources.create.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => ({
      projectId: await createConnectedProject(t, input),
    }));
  }),

  objects: impl.intake.sources.objects.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, () => objectsOf(t, input));
  }),

  choose: impl.intake.sources.choose.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, () => chooseObjects(t, input));
  }),

  get: impl.intake.sources.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => choiceOf(t, input.projectId));
  }),
};

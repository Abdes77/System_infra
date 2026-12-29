// `intake.tables.get` (docs/design/part-40-core.md section 4.3; autobuild/SPEC.md Q40.105). Whose the
// project is, and every read, is `getTable` of `../../intake/store.ts`.
import { getTable } from '../../intake/store.ts';
import { tenantContext } from '../../middleware/context.ts';
import { impl } from '../base.ts';
import { answered } from './projects.ts';

export const tables = {
  get: impl.intake.tables.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () =>
      getTable(t.db, t.user.id, input.projectId, input.object, input.rows ?? 0),
    );
  }),
};

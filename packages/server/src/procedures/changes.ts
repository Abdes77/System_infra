// `changes.since` (docs/design/part-06.md 4.1): the request path has checked the session, the
// membership and the feature `changes.feed` before the handler runs. Everything the answer names
// comes from the caller's own store (`feed/filter.ts`); the two versions are those of `me.get`.
import { permissionsVersion } from '../context.ts';
import { changesSince } from '../feed/since.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

export const changes = {
  since: impl.changes.since.handler(async ({ context, input }) => {
    const ctx = tenantContext(context);
    return changesSince(
      {
        db: ctx.db,
        databaseId: ctx.tenant.databaseId,
        schema: ctx.schema,
        policy: ctx.policy,
        store: ctx.store,
        userId: ctx.user.id,
        permissionsVersion: permissionsVersion(
          ctx.config.heldRoleIds,
          ctx.configVersion,
          ctx.attributesHash,
        ),
        configVersion: ctx.configVersion,
      },
      input.cursor,
    );
  }),
};

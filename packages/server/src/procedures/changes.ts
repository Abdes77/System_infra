// `changes.since` (docs/design/part-06.md 2.3, 4.1): the request path has checked the session, the
// membership, the tenant's state and stage and the feature `changes.feed` before the handler runs.
// The procedure is lazy (`meta.access: 'lazy'`): a poll that finds nothing new is answered from
// memory (`pollChanges`) and the member's access is built (`ctx.buildAccess`, the same
// `withAccess` as for any procedure) only for the database way. Everything a database answer
// names comes from the caller's own store (`feed/filter.ts`); the two versions are those of
// `me.get`.
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, permissionsVersion } from '../context.ts';
import { type PollOptions, pollChanges, type SinceCaller } from '../feed/since.ts';
import { type RequestContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** The caller of the database way, from a context with the member's access. */
function sinceCallerOf(context: RequestContext): SinceCaller {
  const ctx = tenantContext(context);
  return {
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
  };
}

/**
 * The handler of `changes.since`. `options` (the clock, the heads and the remembered versions) are
 * for tests; the app uses the process's own (`changes` below).
 */
export function sinceProcedure(options: PollOptions = {}) {
  return impl.changes.since.handler(async ({ context, input }) => {
    const { tenant, user, db } = context;
    if (!tenant || !user || !db) {
      throw new Error('changes.since was called without a tenant, member or database');
    }
    // Without the lazy path (a context that already has the access), that access is used.
    const build = context.buildAccess ?? (async () => context);
    return pollChanges(
      {
        tenantId: tenant.id,
        userId: user.id,
        databaseId: tenant.databaseId,
        db,
        preview: context.headers.has(PREVIEW_HEADER) || context.headers.has(PREVIEW_ROLES_HEADER),
        access: async () => sinceCallerOf(await build()),
      },
      input.cursor,
      options,
    );
  });
}

export const changes = {
  since: sinceProcedure(),
};

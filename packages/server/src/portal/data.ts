// What a portal user reads and writes (docs/design/part-20.md 4.3): their configuration, their
// records and the files those hold. Every handler is one call of the record store `withPortalAccess`
// bound to this portal user (a file is reached through that store, `../files/held.ts`), whose
// policy decides what is answered and what may be written; nothing here reads the database or
// filters an answer itself. A record type the user's roles allow nothing on is no type for them
// (`forType`), so no answer tells which types the workspace has. A create and an update may also point only at records the user reads
// (`references.ts`), and a create asks the tenant's quota `records.count`, which the member API asks
// from the procedure's `meta.quota`.
import { ERRORS } from '@erp/api-contract';
import type { ResolvedConfig } from '@erp/config';
import { ForbiddenError } from '@erp/db';
import { RULE_ACTIONS } from '@erp/permissions';
import {
  type AccessPolicy,
  type AttachmentAccess,
  NotFoundError,
  type RecordStore,
  type SchemaView,
} from '@erp/records';
import { ORPCError } from '@orpc/server';
import { heldFileDownload, heldFiles } from '../files/held.ts';
import { quotaRefusal } from '../limits/quota.ts';
import { mapped } from '../store-errors.ts';
import { PortalSessionEnded } from './access.ts';
import type { PortalContext, PortalUserInfo } from './context.ts';
import { onlyReadableReferences } from './references.ts';
import { portalImpl } from './rpc.ts';

/** The context of a signed-in portal user, with everything their access gives. */
export interface PortalUserContext extends PortalContext {
  portalUser: PortalUserInfo;
  config: ResolvedConfig;
  schema: SchemaView;
  policy: AccessPolicy;
  store: RecordStore;
}

/** The context as a portal user's; `UNAUTHENTICATED` when there is none. */
export function portalUserContext(
  context: PortalContext,
  errors: { UNAUTHENTICATED: () => Error },
): PortalUserContext {
  const { portalUser, config, schema, policy, store } = context;
  if (!portalUser || !config || !schema || !policy || !store) throw errors.UNAUTHENTICATED();
  return { ...context, portalUser, config, schema, policy, store };
}

/**
 * The context for a record type that is asked for by id. One the roles allow nothing on, which
 * `portal.config` does not name either, is `NOT_FOUND`, as an id that is no type: the record types of
 * a template have the same ids in every tenant, so any other answer would tell which ones are used.
 */
function forType(
  context: PortalContext,
  errors: { UNAUTHENTICATED: () => Error; NOT_FOUND: () => Error },
  typeId: string,
): PortalUserContext {
  const user = portalUserContext(context, errors);
  const entry = Object.hasOwn(user.policy.types, typeId) ? user.policy.types[typeId] : undefined;
  if (!entry || !RULE_ACTIONS.some((action) => entry[action].allow)) throw errors.NOT_FOUND();
  return user;
}

/** The label of a record as the store's own user may read it; null when they may not, or it is gone. */
export async function recordLabel(
  store: RecordStore | null,
  record: { typeId: string; id: string },
): Promise<string | null> {
  if (store === null) return null;
  try {
    return (await store.labels(record.typeId, [record.id]))[record.id] ?? null;
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return null;
    throw error;
  }
}

/**
 * Refuses a create of one more record at the tenant's limit `records.count`, as the member API
 * does (`middleware/rpc.ts`; `observe` only counts), but without the numbers: how many records a
 * company keeps is nothing an outsider learns. The contract's data of the code is those numbers,
 * so the error has a status and a message only.
 */
async function withinRecordQuota({ tenant, limits, usage }: PortalContext): Promise<void> {
  const refused = await quotaRefusal({ tenantId: tenant.id, limits, usage }, 'records.count');
  if (refused === null) return;
  const { status, message } = ERRORS.QUOTA_EXCEEDED;
  throw new ORPCError('QUOTA_EXCEEDED', { status, message });
}

/** `mapped` for a write: `UNAUTHENTICATED` when the user's session ended while it ran. */
const written = <T>(
  errors: Record<string, unknown> & { UNAUTHENTICATED: () => Error },
  run: () => Promise<T>,
): Promise<T> =>
  mapped(errors, run).catch((error: unknown) => {
    throw error instanceof PortalSessionEnded ? errors.UNAUTHENTICATED() : error;
  });

/** What a held file is reached with; `NOT_FOUND` for a tenant without `files.attachments`. */
function fileAccess(
  context: PortalContext,
  errors: { UNAUTHENTICATED: () => Error; NOT_FOUND: () => Error },
  typeId: string,
): AttachmentAccess {
  const { db, store, schema, policy, features } = forType(context, errors, typeId);
  if (!features.includes('files.attachments')) throw errors.NOT_FOUND();
  return { db, store, schema, policy };
}

const { config, records, files } = portalImpl.portal;

/** The handlers `portalProcedures` takes in. */
export const portalData = {
  config: config.handler(({ context, errors }) => portalUserContext(context, errors).config),
  records: {
    list: records.list.handler(({ input, context, errors }) =>
      mapped(errors, () => forType(context, errors, input.typeId).store.list(input)),
    ),
    get: records.get.handler(({ input, context, errors }) =>
      mapped(errors, () =>
        forType(context, errors, input.typeId).store.get(input.typeId, input.id),
      ),
    ),
    totals: records.totals.handler(({ input, context, errors }) =>
      mapped(errors, () => {
        const { fresh, ...query } = input;
        const { store } = forType(context, errors, input.typeId);
        return store.totals(query, fresh === undefined ? {} : { fresh });
      }),
    ),
    labels: records.labels.handler(({ input, context, errors }) =>
      mapped(errors, () =>
        forType(context, errors, input.typeId).store.labels(input.typeId, input.ids),
      ),
    ),
    computed: records.computed.handler(({ input, context, errors }) =>
      mapped(errors, () =>
        forType(context, errors, input.typeId).store.computed(
          input.typeId,
          input.ids,
          input.fieldIds,
        ),
      ),
    ),
    create: records.create.handler(({ input, context, errors }) =>
      written(errors, async () => {
        const { typeId, ...rest } = input;
        const user = forType(context, errors, input.typeId);
        // The right before the quota: who may not create is told so, never that a limit is reached.
        if (!(await user.store.allows(typeId, 'create'))) throw new ForbiddenError();
        await onlyReadableReferences(user, typeId, rest.values);
        await withinRecordQuota(user);
        return user.store.create(typeId, rest);
      }),
    ),
    update: records.update.handler(({ input, context, errors }) =>
      written(errors, async () => {
        const { typeId, id, ...rest } = input;
        const user = forType(context, errors, input.typeId);
        await onlyReadableReferences(user, typeId, rest.values, id);
        return user.store.update(typeId, id, rest);
      }),
    ),
    remove: records.remove.handler(({ input, context, errors }) =>
      written(errors, async () => {
        const { typeId, id, ...rest } = input;
        await forType(context, errors, input.typeId).store.remove(typeId, id, rest);
        return { id };
      }),
    ),
  },
  files: {
    info: files.info.handler(({ input, context, errors }) =>
      mapped(errors, async () => heldFiles(fileAccess(context, errors, input.typeId), input)),
    ),
    download: files.download.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        heldFileDownload(fileAccess(context, errors, input.typeId), input, errors),
      ),
    ),
  },
};

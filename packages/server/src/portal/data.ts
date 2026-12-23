// What a portal user reads (docs/design/part-20.md 4.3): their configuration and their records. Every
// handler is one call of the record store `withPortalAccess` bound to this portal user, whose
// policy decides what is answered; nothing here reads the database or filters an answer itself.
import type { ResolvedConfig } from '@erp/config';
import { ForbiddenError } from '@erp/db';
import { type AccessPolicy, NotFoundError, type RecordStore } from '@erp/records';
import { mapped } from '../store-errors.ts';
import type { PortalContext, PortalUserInfo } from './context.ts';
import { portalImpl } from './rpc.ts';

/** The context of a signed-in portal user, with everything their access gives. */
export interface PortalUserContext extends PortalContext {
  portalUser: PortalUserInfo;
  config: ResolvedConfig;
  policy: AccessPolicy;
  store: RecordStore;
}

/** The context as a portal user's; `UNAUTHENTICATED` when there is none. */
export function portalUserContext(
  context: PortalContext,
  errors: { UNAUTHENTICATED: () => Error },
): PortalUserContext {
  const { portalUser, config, policy, store } = context;
  if (!portalUser || !config || !policy || !store) throw errors.UNAUTHENTICATED();
  return { ...context, portalUser, config, policy, store };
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

const { config, records } = portalImpl.portal;

/** The handlers `portalProcedures` takes in. */
export const portalData = {
  config: config.handler(({ context, errors }) => portalUserContext(context, errors).config),
  records: {
    list: records.list.handler(({ input, context, errors }) =>
      mapped(errors, () => portalUserContext(context, errors).store.list(input)),
    ),
    get: records.get.handler(({ input, context, errors }) =>
      mapped(errors, () => portalUserContext(context, errors).store.get(input.typeId, input.id)),
    ),
    totals: records.totals.handler(({ input, context, errors }) =>
      mapped(errors, () => {
        const { fresh, ...query } = input;
        const { store } = portalUserContext(context, errors);
        return store.totals(query, fresh === undefined ? {} : { fresh });
      }),
    ),
    labels: records.labels.handler(({ input, context, errors }) =>
      mapped(errors, () =>
        portalUserContext(context, errors).store.labels(input.typeId, input.ids),
      ),
    ),
    computed: records.computed.handler(({ input, context, errors }) =>
      mapped(errors, () =>
        portalUserContext(context, errors).store.computed(input.typeId, input.ids, input.fieldIds),
      ),
    ),
  },
};

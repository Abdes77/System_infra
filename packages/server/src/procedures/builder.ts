// `builder`: the tenant's draft, its publishing and rollback (configuration.md §6, §7). The
// request path has already checked the feature `builder` (else NOT_FOUND) and the grant
// `customize` (else FORBIDDEN) from each procedure's `meta`; the handlers only call the store of
// `@erp/config/server` and map what it refuses to the codes of `@erp/api-contract`.
import { ConfigConflictError, ConfigFormatError, parseConfigDoc } from '@erp/config';
import {
  applyDraftOps,
  discardDraft,
  getDraft,
  listVersions,
  loadConfigInput,
  publish,
  rollback,
} from '@erp/config/server';
import { ValidationError } from '@erp/db';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Runs a store call and raises the contract error for what the store refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof ConfigConflictError) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError || error instanceof ConfigFormatError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const builder = {
  draftGet: impl.builder.draftGet.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const draft = await getDraft(t.db);
      if (!draft) throw (errors as Raise).NOT_FOUND?.();
      // The documents of the template layers under the draft: its pins are the pins of a
      // preview, and the loader keeps published template versions.
      const loaded = await loadConfigInput(t.tenant.id, { preview: true });
      const layers = loaded.layers
        .filter((l) =>
          draft.pins.some((p) => p.templateId === l.templateId && p.version === l.version),
        )
        .map((l) => ({ templateId: l.templateId, version: l.version, doc: parseConfigDoc(l.doc) }));
      return { draft, layers };
    }),
  ),

  draftApply: impl.builder.draftApply.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return applyDraftOps(t.db, t.actor, { expectedRev: input.expectedRev, ops: input.ops });
    }),
  ),

  draftDiscard: impl.builder.draftDiscard.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return discardDraft(t.db, t.actor, { expectedRev: input.expectedRev });
    }),
  ),

  publish: impl.builder.publish.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return publish(t.db, t.actor, {
        baseVersion: input.baseVersion,
        expectedRev: input.expectedRev,
        ...(input.note !== undefined ? { note: input.note } : {}),
      });
    }),
  ),

  versions: impl.builder.versions.handler(({ context, errors }) =>
    mapped(errors, async () => ({ versions: await listVersions(tenantContext(context).db) })),
  ),

  rollback: impl.builder.rollback.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return rollback(t.db, t.actor, {
        toVersion: input.toVersion,
        ...(input.note !== undefined ? { note: input.note } : {}),
      });
    }),
  ),
};

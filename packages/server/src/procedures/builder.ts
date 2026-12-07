// `builder`: the tenant's draft, its publishing and rollback (configuration.md §6, §7). The
// request path has already checked the feature `builder` (else NOT_FOUND) and the grant
// `customize` (else FORBIDDEN) from each procedure's `meta`; the handlers only call the store of
// `@erp/config/server` and map what it refuses to the codes of `@erp/api-contract`.
import {
  ConfigConflictError,
  type ConfigDoc,
  ConfigFormatError,
  parseConfigDoc,
} from '@erp/config';
import {
  applyDraftOps,
  type DraftView,
  discardDraft,
  getDraft,
  type LoadedConfig,
  listVersions,
  loadConfigInput,
  publish,
  rollback,
} from '@erp/config/server';
import { type TenantDb, ValidationError } from '@erp/db';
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

/** The two reads `draftGet` is built from; a parameter so a test can interleave a change. */
export interface DraftReads {
  getDraft: (db: TenantDb) => Promise<DraftView | null>;
  loadConfigInput: (tenantId: string, options: { preview: true }) => Promise<LoadedConfig>;
}
const storeReads: DraftReads = { getDraft, loadConfigInput };
const LAYER_READS_MAX = 3;

/**
 * The draft and the documents of the template layers under it, in the order of its pins. The
 * loader gives the layers of the preview stack, whose pins are the draft's; a configuration
 * written between the two reads (a publish or new pins) makes them disagree, so both are read
 * again. Null for a tenant without a configuration.
 */
export async function draftWithLayers(
  db: TenantDb,
  reads: DraftReads = storeReads,
): Promise<{
  draft: DraftView;
  layers: { templateId: string; version: number; doc: ConfigDoc }[];
} | null> {
  for (let attempt = 0; attempt < LAYER_READS_MAX; attempt += 1) {
    const draft = await reads.getDraft(db);
    if (!draft) return null;
    const loaded = await reads.loadConfigInput(db.tenantId, { preview: true });
    const layers = draft.pins.map((p) =>
      loaded.layers.find((l) => l.templateId === p.templateId && l.version === p.version),
    );
    if (layers.every((l) => l !== undefined)) {
      return {
        draft,
        layers: layers.map((l) => ({
          templateId: l.templateId,
          version: l.version,
          doc: parseConfigDoc(l.doc),
        })),
      };
    }
  }
  throw new Error('the configuration kept changing while its draft was read');
}

export const builder = {
  draftGet: impl.builder.draftGet.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const found = await draftWithLayers(tenantContext(context).db);
      if (!found) throw (errors as Raise).NOT_FOUND?.();
      return found;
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

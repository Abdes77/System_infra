// `builder`: the tenant's draft, its publishing and rollback (configuration.md §6, §7). The
// request path has already checked the feature `builder` (else NOT_FOUND) and the grant of each
// procedure's `meta` (else FORBIDDEN), read from the user's published grants (`ctx.grants`).
// `draftApply` then checks every operation against the grant of the kind of object it touches
// (design part 4, 4.5) and, after that, against the tenant's features (`featureIssue`); the
// handlers otherwise only call the store of `@erp/config/server` and map what it refuses to the
// codes of `@erp/api-contract`.
import { isDeepStrictEqual } from 'node:util';
import {
  ConfigConflictError,
  type ConfigDoc,
  ConfigFormatError,
  configLimitsOf,
  type DraftOp,
  parseConfigDoc,
  roleAppUnits,
} from '@erp/config';
import {
  applyDraftOps,
  type DraftOpsTarget,
  type DraftView,
  discardDraft,
  getDraft,
  type LoadedConfig,
  listVersions,
  loadConfigInput,
  type PreviewOptions,
  publish,
  rollback,
} from '@erp/config/server';
import { type TenantDb, ValidationError } from '@erp/db';
import type { GrantKey, Grants } from '@erp/permissions';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/**
 * The grant an operation on an object of a kind needs; null for a kind no grant opens (such an
 * operation is refused). The one table of the per-operation check.
 */
export function grantOfKind(kind: string): GrantKey | null {
  switch (kind) {
    case 'page':
    case 'nav_item':
    case 'theme':
      return 'config.edit.pages';
    case 'record_type':
    case 'field':
      return 'config.edit.data';
    case 'role':
      return 'config.edit.roles';
    default:
      return null;
  }
}

/** An operation of `draftApply` the user lacks the grant for; nothing of the call is applied. */
export class DraftOpForbiddenError extends Error {
  constructor(readonly index: number) {
    super(`operation ${index} touches an object the user may not edit`);
    this.name = 'DraftOpForbiddenError';
  }
}

type StoredEntry = { id: unknown; kind: unknown; removed?: unknown; body?: unknown };
const objectsOf = (doc: unknown): StoredEntry[] => {
  const objects = (doc as { objects?: unknown } | null)?.objects;
  return Array.isArray(objects) ? (objects as StoredEntry[]) : [];
};

/**
 * The index of the first operation whose object kind the grants do not open, or null when every
 * operation may be applied. The kind of `update`, `remove` and `restore` is the one of the entry
 * in the draft or, without one, of the object live in the layers below; never one the request
 * states. An entry of the draft that covers an object of another kind below (an id whose kind
 * changed under the draft) needs the grants of both kinds: restoring it shows the object below
 * again. An `add` takes the kind of its new object, and an operation on an id an earlier `add`
 * of the same list added takes that kind. An id the draft and the layers do not know is left to
 * the store, which refuses it (`not_found`).
 */
export function forbiddenOp(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  grants: Grants,
): number | null {
  // What is live below, as the store reads the layers: a later layer wins, a tombstone removes.
  const below = new Map<string, string>();
  for (const layer of target.layers) {
    for (const o of objectsOf(layer.doc)) {
      if (typeof o.id !== 'string') continue;
      if (o.removed === true) below.delete(o.id);
      else if (typeof o.kind === 'string') below.set(o.id, o.kind);
    }
  }
  // The draft's entries: an override, a tombstone or the tenant's own object.
  const entries = new Map<string, string>();
  for (const o of objectsOf(target.doc)) {
    if (typeof o.id === 'string' && typeof o.kind === 'string') entries.set(o.id, o.kind);
  }
  const allowed = (kind: string): boolean => {
    const grant = grantOfKind(kind);
    return grant !== null && grants[grant] === true;
  };
  /** An id that has no entry, or nothing live below, asks for nothing on that side. */
  const open = (kind: string | undefined): boolean => kind === undefined || allowed(kind);
  for (const [index, op] of ops.entries()) {
    if (op.op === 'add') {
      if (!allowed(op.object.kind)) return index;
      entries.set(op.object.id, op.object.kind);
      continue;
    }
    if (!open(entries.get(op.id)) || !open(below.get(op.id))) return index;
  }
  return null;
}

/** The feature a tenant needs to set block roles, a role's home page or a role's order. */
export const ROLE_APPS_FEATURE = 'builder.role_apps';

type Before = { kind: string; body: unknown };

/**
 * The index of the first operation the tenant's features do not allow, or null (design part 4,
 * 4.5). Without `builder.role_apps` an operation may not give its object other `roleAppUnits`
 * than the object had before the call: its entry in the draft (a tombstone has no body), else the
 * object live in the layers below. Every operation is compared with that state before the call,
 * never with what an earlier operation of the same call wrote, so a change cannot be split over
 * two operations; an `add`, and an `update` of an id an earlier `add` of the call added, are
 * compared with nothing. `remove` passes, and so does `restore`: it only deletes the tenant's own
 * entry, so what comes back is the body of the layers below as they wrote it. An `update` of an
 * id nobody knows is left to the store, which refuses it.
 */
export function featureIssue(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
): number | null {
  if (features.includes(ROLE_APPS_FEATURE)) return null;
  // The objects before the call: a later layer wins, a tombstone removes; the draft's entry
  // covers what is below it.
  const before = new Map<string, Before>();
  for (const layer of target.layers) {
    for (const o of objectsOf(layer.doc)) {
      if (typeof o.id !== 'string') continue;
      if (o.removed === true) before.delete(o.id);
      else if (typeof o.kind === 'string') before.set(o.id, { kind: o.kind, body: o.body });
    }
  }
  for (const o of objectsOf(target.doc)) {
    if (typeof o.id !== 'string' || typeof o.kind !== 'string') continue;
    before.set(o.id, { kind: o.kind, body: o.removed === true ? undefined : o.body });
  }
  /** The kinds of the ids an `add` of this call added. */
  const added = new Map<string, string>();
  const changes = (kind: string, from: unknown, to: unknown): boolean =>
    !isDeepStrictEqual(roleAppUnits(kind, from), roleAppUnits(kind, to));
  for (const [index, op] of ops.entries()) {
    if (op.op === 'add') {
      if (changes(op.object.kind, undefined, op.object.body)) return index;
      added.set(op.object.id, op.object.kind);
    } else if (op.op === 'update') {
      const fresh = added.get(op.id);
      const was = fresh === undefined ? before.get(op.id) : { kind: fresh, body: undefined };
      if (was !== undefined && changes(was.kind, was.body, op.body)) return index;
    }
  }
  return null;
}

/** Runs a store call and raises the contract error for what the store refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof DraftOpForbiddenError) throw raise.FORBIDDEN?.();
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
  loadConfigInput: (
    tenantId: string,
    options: { preview: PreviewOptions },
  ) => Promise<LoadedConfig>;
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
    const loaded = await reads.loadConfigInput(db.tenantId, {
      preview: { stack: 'full', readOnly: true },
    });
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
      return {
        ...found,
        draft: { ...found.draft, limits: configLimitsOf(tenantContext(context).limits) },
      };
    }),
  ),

  // Every operation needs the grant of the kind it touches, judged on the draft the store
  // applies them to: the store runs the check under its lock, after `expectedRev` matched
  // (else CONFLICT `draft_rev`), so no draft written in between is judged instead. One
  // operation without its grant refuses the whole call with FORBIDDEN. Then the features: one
  // operation the tenant's features do not allow refuses the whole call with VALIDATION
  // `feature_off` at its index.
  draftApply: impl.builder.draftApply.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      const { ops } = input;
      const limits = configLimitsOf(t.limits);
      return applyDraftOps(
        t.db,
        t.actor,
        { expectedRev: input.expectedRev, ops, limits },
        (target) => {
          const index = forbiddenOp(target, ops, t.grants);
          if (index !== null) throw new DraftOpForbiddenError(index);
          const off = featureIssue(target, ops, t.features);
          if (off !== null) {
            throw new ValidationError([{ path: `ops.${off}`, code: 'feature_off' }]);
          }
        },
      ).then((draft) => ({ ...draft, limits }));
    }),
  ),

  draftDiscard: impl.builder.draftDiscard.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return discardDraft(t.db, t.actor, { expectedRev: input.expectedRev }).then((draft) => ({
        ...draft,
        limits: configLimitsOf(t.limits),
      }));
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

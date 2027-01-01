// `builder`: the tenant's draft, its publishing and rollback (configuration.md §6, §7). The
// request path has already checked the feature `builder` (else NOT_FOUND) and the grant of each
// procedure's `meta` (else FORBIDDEN), read from the user's published grants (`ctx.grants`).
// `draftApply` then checks every operation against the grant of the kind of object it touches
// (design part 4, 4.5, and part 8, 2.29) and, after that, against the tenant's features
// (`featureIssue`, with `access.rules` and `access.tags` of design part 12, 4.1); the
// handlers otherwise only call the store of `@erp/config/server` and map what it refuses to the
// codes of `@erp/api-contract`. `publish` and `rollback` stand in `publishing.ts`. `draftApply` also
// refuses an operation that would break a role's audience (`portalRoleIssue`, design part 20,
// 4.4). `themeUpload` checks a file of the theme by its bytes and stores it through the file
// adapter.
import {
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  type ConfigDoc,
  ConfigFormatError,
  configLimitsOf,
  type DraftOp,
  effectiveConfig,
  hasNewSteps,
  parseConfigDoc,
  withNewSteps,
} from '@erp/config';
import {
  applyDraftOps,
  type DraftView,
  discardDraft,
  getDraft,
  type LoadedConfig,
  listVersions,
  loadConfigInput,
  type PreviewOptions,
} from '@erp/config/server';
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { CONFIG_GRANT_KEYS } from '@erp/permissions';
import { imageDimensionsFromData } from 'image-dimensions';
import { MAX_FILE_BYTES, storeFile } from '../adapters/files.ts';
import { featureIssueWithHistory, forbiddenOp, portalRoleIssue } from '../config-edit-rules.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { impl } from './base.ts';

// The rules of an edit live in `config-edit-rules.ts`, shared with the builder help (T13ES02).
export {
  ACCESS_RULES_FEATURE,
  ACCESS_TAGS_FEATURE,
  addsFormula,
  DATA_SOURCES_FEATURE,
  FORMULAS_FEATURE,
  featureIssue,
  forbiddenOp,
  grantOfKind,
  portalRoleIssue,
  ROLE_APPS_FEATURE,
  THEME_FEATURE,
  VIEWS_FEATURE,
  WORKFLOWS_FEATURE,
} from '../config-edit-rules.ts';

registerShellEntries({
  key: 'builder',
  place: 'user',
  labelKey: 'shell:builder',
  opens: { route: '/builder' },
  feature: 'builder',
  right: CONFIG_GRANT_KEYS,
  order: 10,
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** An operation of `draftApply` the user lacks the grant for; nothing of the call is applied. */
export class DraftOpForbiddenError extends Error {
  constructor(readonly index: number) {
    super(`operation ${index} touches an object the user may not edit`);
    this.name = 'DraftOpForbiddenError';
  }
}

/** The feature every builder procedure needs; `themeUpload` checks it in its handler. */
const BUILDER_FEATURE = 'builder';
/** The longest base64 text of a file of `MAX_FILE_BYTES`, checked before anything is decoded. */
export const THEME_FILE_MAX_BASE64 = Math.ceil(MAX_FILE_BYTES / 3) * 4;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** The side in pixels of each icon purpose: the PNG header must say this width and height. */
const ICON_SIDE: Record<string, number> = { icon192: 192, icon512: 512, iconMaskable512: 512 };
/**
 * Whether the first chunk of a PNG is its header (`IHDR`), as the format requires. Apple's `CgBI`
 * variant puts a chunk of its own first; `image-dimensions` reads its size all the same, but no
 * browser draws it, so it is no icon.
 */
const startsWithHeaderChunk = (b: Uint8Array): boolean =>
  b[12] === 0x49 && b[13] === 0x48 && b[14] === 0x44 && b[15] === 0x52;

/**
 * The bytes of a file of the theme and the kind it is stored as, or `ValidationError`. The size
 * is checked on the base64 text before it is decoded and on the bytes after. An icon must be a
 * PNG whose header says the size of its purpose; the logo is left to `storeFile`, which takes
 * PNG, JPEG or WebP only and checks the first bytes against the type. The stated `contentType`
 * never stands for the bytes: it must name what they are.
 */
export function themeFileOf(input: { purpose: string; contentType: string; data: string }): {
  kind: 'logo' | 'app_icon';
  contentType: string;
  bytes: Uint8Array;
} {
  const fail = (issue: ValidationIssue): never => {
    throw new ValidationError([issue]);
  };
  const { purpose, contentType, data } = input;
  if (data.length > THEME_FILE_MAX_BASE64) {
    fail({ path: 'data', code: 'file_size', message: 'at most 512 kB' });
  }
  if (data.length % 4 !== 0 || !BASE64.test(data)) {
    fail({ path: 'data', code: 'invalid_base64' });
  }
  const bytes = new Uint8Array(Buffer.from(data, 'base64'));
  if (bytes.byteLength > MAX_FILE_BYTES) {
    fail({ path: 'data', code: 'file_size', message: 'at most 512 kB' });
  }
  if (bytes.byteLength === 0) fail({ path: 'data', code: 'file_empty' });
  if (purpose === 'logo') return { kind: 'logo', contentType, bytes };
  const side = ICON_SIDE[purpose];
  if (side === undefined) return fail({ path: 'purpose', code: 'invalid_value' });
  const found = imageDimensionsFromData(bytes);
  if (found?.type !== 'png' || !startsWithHeaderChunk(bytes)) {
    fail({ path: 'data', code: 'file_content', message: 'an icon is a PNG' });
  }
  if (contentType !== 'image/png') {
    fail({ path: 'contentType', code: 'file_type', message: 'an icon is a PNG' });
  }
  if (found?.width !== side || found.height !== side) {
    fail({ path: 'data', code: 'icon_size', message: `${side} by ${side} pixels` });
  }
  return { kind: 'app_icon', contentType: 'image/png', bytes };
}

/** Runs a store call and raises the contract error for what the store refused. */
export async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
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

/**
 * The stack `draftWithLayers` gives, for a procedure that shows no issue and nothing else of the
 * draft: one read, so its document and layers are of one moment, and no issue is looked for (which
 * reads the draft and the published stack several times more). Null for a tenant without a
 * configuration.
 */
export async function draftStackOf(
  db: TenantDb,
): Promise<(Pick<LoadedConfig, 'layers'> & { draft: Pick<LoadedConfig, 'doc'> }) | null> {
  try {
    const { layers, doc } = await loadConfigInput(db.tenantId, {
      preview: { stack: 'full', readOnly: true },
    });
    return { layers, draft: { doc } };
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') return null;
    throw error;
  }
}

/**
 * The operations with the settings of new workflow steps (`withNewSteps`), judged by the draft as it
 * is now: the store refuses them when it is another one than the caller's (`expectedRev`).
 */
async function opsWithNewSteps(db: TenantDb, ops: DraftOp[]): Promise<DraftOp[]> {
  if (!hasNewSteps(ops)) return ops;
  const stack = await draftStackOf(db);
  if (!stack) return withNewSteps(ops, []);
  const { layers, draft } = stack;
  const below = effectiveConfig({
    layers,
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
  }).objects;
  const published = (await publishedConfig(db.tenantId))?.effective.objects ?? [];
  const { objects } = effectiveConfig({ layers, doc: draft.doc });
  return withNewSteps(ops, objects, [...below, ...published]);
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
  // operation without its grant refuses the whole call with FORBIDDEN. Then the features (the
  // theme, block roles and, for a workflow, `workflows.core` and the keys of its body): one
  // operation the tenant's features do not allow refuses the whole call with VALIDATION
  // `feature_off` at its index, the key it needs as `message`; the last body known under an id is
  // read under the same lock (`featureIssueWithHistory`, TUI02-F1). Last the audience of each role it writes, compared with the
  // published configuration read before the write (publishing judges it again, so a publish in
  // between changes nothing): VALIDATION at `objects.<id>`.
  draftApply: impl.builder.draftApply.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const ops = await opsWithNewSteps(t.db, input.ops as DraftOp[]);
      const limits = configLimitsOf(t.limits);
      const published = (await publishedConfig(t.db.tenantId))?.effective ?? null;
      return applyDraftOps(
        t.db,
        t.actor,
        { expectedRev: input.expectedRev, ops, limits },
        async (target) => {
          const index = forbiddenOp(target, ops, t.grants);
          if (index !== null) throw new DraftOpForbiddenError(index);
          const off = await featureIssueWithHistory(target, ops, t.features);
          if (off !== null) {
            const { index: at, feature } = off;
            throw new ValidationError([
              { path: `ops.${at}`, code: 'feature_off', message: feature },
            ]);
          }
          const audience = portalRoleIssue(target, published, ops);
          if (audience !== null) throw new ValidationError([{ ...audience }]);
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

  versions: impl.builder.versions.handler(({ context, errors }) =>
    mapped(errors, async () => ({ versions: await listVersions(tenantContext(context).db) })),
  ),

  // The request path has checked `builder.theme` (NOT_FOUND) and `config.edit.pages`
  // (FORBIDDEN); without `builder` the answer is NOT_FOUND as well. The file is checked by its
  // bytes and stored in the tenant's own `tenant.files` through its tenant handle.
  themeUpload: impl.builder.themeUpload.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (!t.features.includes(BUILDER_FEATURE)) throw (errors as Raise).NOT_FOUND?.();
      const file = themeFileOf(input);
      const fileId = await storeFile(t.db, t.actor, file);
      return { fileId };
    }),
  ),
};

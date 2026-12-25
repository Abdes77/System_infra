// `builder`: the tenant's draft, its publishing and rollback (configuration.md §6, §7). The
// request path has already checked the feature `builder` (else NOT_FOUND) and the grant of each
// procedure's `meta` (else FORBIDDEN), read from the user's published grants (`ctx.grants`).
// `draftApply` then checks every operation against the grant of the kind of object it touches
// (design part 4, 4.5, and part 8, 2.29) and, after that, against the tenant's features
// (`featureIssue`, with `access.rules` of design part 12, 4.1); the
// handlers otherwise only call the store of `@erp/config/server` and map what it refuses to the
// codes of `@erp/api-contract`. `publish` and `rollback` give the store the check of the workflows
// they make live (`publishCheck`, design part 8, 2.25, 2.26), and of the roles they make live
// (design part 12, 2.13: `exceeds_own_rights`, `last_admin`). `draftApply` also refuses an operation
// that would break a role's audience (`portalRoleIssue`, design part 20, 4.4). `themeUpload` checks a file of the theme by its bytes and stores
// it through the file adapter.
import {
  addedTypeIds,
  ConfigConflictError,
  type ConfigDoc,
  ConfigFormatError,
  configLimitsOf,
  type EffectiveConfig,
  effectiveConfig,
  isMemberRole,
  parseConfigDoc,
  roleDelegationIssues,
  toSchemaView,
} from '@erp/config';
import {
  applyDraftOps,
  type DraftView,
  discardDraft,
  getDraft,
  holderAttributes,
  type LoadedConfig,
  lastFieldTypesIn,
  listVersions,
  loadConfigInput,
  type PreviewOptions,
  type PublishCheck,
  publish,
  rollback,
} from '@erp/config/server';
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { grantsOf, type RoleDef } from '@erp/permissions';
import { lockRoleAssignments, membersHolding } from '@erp/permissions/server';
import { fieldsWithValues, typesWrittenByOthers } from '@erp/records';
import { imageDimensionsFromData } from 'image-dimensions';
import { MAX_FILE_BYTES, storeFile } from '../adapters/files.ts';
import { listTenantMembers } from '../auth/index.ts';
import { featureIssue, forbiddenOp, portalRoleIssue } from '../config-edit-rules.ts';
import { tenantContext } from '../middleware/context.ts';
import { publishedConfig } from '../workflows/principal.ts';
import {
  publishedHolder,
  workflowPublishIssues,
  workflowsActiveOf,
} from '../workflows/publish-check.ts';
import { impl } from './base.ts';

// The rules of an edit live in `config-edit-rules.ts`, shared with the builder help (T13ES02).
export {
  ACCESS_RULES_FEATURE,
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

/** The rights of nobody: what a write with neither a user nor staff behind it is judged with. */
const NOBODY = { policy: { types: {} }, grants: grantsOf([]) };

/**
 * The ids of the live roles whose grants hold `manageMembers` (`customize` does not imply it). The
 * grants are read as stored, so a portal role, which gives no grant and no member holds, is left
 * out here.
 */
function managersOf(effective: EffectiveConfig): string[] {
  return effective.objects
    .filter((o) => o.kind === 'role')
    .filter((o) => isMemberRole(o.body))
    .filter(
      (o) => grantsOf([{ id: o.id, grants: o.body.grants, rules: {} } as RoleDef]).manageMembers,
    )
    .map((o) => o.id)
    .sort();
}

/**
 * The fields the write makes live under the id of a field that was removed, with another type, while
 * records still hold what was written under the old one (review G of chain F, G9). `changeIssues`
 * (configuration.md §4.4) compares neighbouring versions only, so it does not see them; every sort,
 * filter and save of such a record would fail. Removing a field keeps its values, so the same field
 * can come back with them; with no value left the id may take any type. The records are read only
 * for a field added with a type its id did not have last.
 */
async function reusedFieldIssues(
  tx: Parameters<typeof lastFieldTypesIn>[0],
  was: EffectiveConfig,
  now: EffectiveConfig,
): Promise<ValidationIssue[]> {
  const known = new Set(was.objects.map((o) => o.id));
  const added = now.objects.flatMap((o) => (o.kind === 'field' && !known.has(o.id) ? [o] : []));
  if (added.length === 0) return [];
  const last = await lastFieldTypesIn(
    tx,
    added.map((f) => f.id),
  );
  const changed = added.filter((f) => last.has(f.id) && last.get(f.id) !== f.body.type);
  if (changed.length === 0) return [];
  const issues: ValidationIssue[] = [];
  for (const type of toSchemaView(now).types) {
    const ids = changed.filter((f) => f.body.typeId === type.id).map((f) => f.id);
    for (const id of await fieldsWithValues(tx, type, ids)) {
      issues.push({
        path: `objects.${id}`,
        code: 'type_changed',
        message: `Records still hold the values of the removed field with this id, whose type was ${last.get(id)}. Add the field as a new one, or bring it back with its old type.`,
      });
    }
  }
  return issues;
}

/**
 * The check `publish` and `rollback` give the store (design part 8, 2.25, 2.26, 4.3; part 12,
 * 2.13): it runs under the store's lock with the published stack and the stack the write makes
 * live, so what it judges is what is written.
 *
 * Workflows: staff (`actor.staffId` set, as on the staff API's `tenantConfig.*`, and a support
 * session) meet only the limit `workflows.active`. Anyone else is judged as the user of the actor
 * (never `ctx.user`, which the staff API fills with a staff id, and never `ctx.policy`, which a
 * preview replaces), with their roles read in the write's transaction and their rights in the
 * published configuration, and, when a live role of that configuration names a role variable,
 * their attributes read from `db` (the tenant's own) through the process-wide attribute cache
 * (design part 12, 2.8).
 *
 * Roles (`roleDelegationIssues`): with `actor.userId` set (a support session too) each new or
 * changed role must be covered by that member's roles, read in the write's transaction; staff
 * without a user (the staff API) are not checked; with neither, every changed role is refused.
 * On a record type that no version ever held and nobody else ever wrote a record of, a member who
 * may edit record types counts as allowed the four actions (without that no member could make a
 * type of their own usable).
 * Then, given `memberIds` (reads the tenant's current members, called only when a role loses
 * `manageMembers`, before the lock; the staff API gives none), `last_admin`: under the per-tenant
 * lock of role assignments, when a member held a live role granting `manageMembers` before and
 * none holds one after, each such role that lost the grant or was removed is refused.
 *
 * Fields (`reusedFieldIssues`), whoever writes: `type_changed` for a field that comes back under the
 * id of a removed one with another type while records still hold values of the old type.
 *
 * Every issue is reported together (workflows, fields, roles, `last_admin`) and refuses the write
 * with VALIDATION; nothing is written.
 */
export function publishCheck(
  actor: { userId: string | null; staffId: string | null },
  limits: Readonly<Record<string, number>>,
  db: TenantDb,
  memberIds?: () => Promise<readonly string[]>,
): PublishCheck {
  const activeLimit = workflowsActiveOf(limits);
  return async ({ before, after, roleIdsOf, inTransaction, neverHeld }) => {
    const staff = actor.staffId !== null && actor.staffId !== undefined;
    const userId = actor.userId ?? null;
    const heldRoleIds = userId === null ? null : await roleIdsOf(userId);
    const holder =
      staff || userId === null || heldRoleIds === null
        ? NOBODY
        : publishedHolder(before, heldRoleIds, userId, await holderAttributes(before, db, userId));
    const issues: ValidationIssue[] = workflowPublishIssues({
      holder,
      staff,
      activeLimit,
      before,
      after,
    });

    const was = effectiveConfig(before);
    const now = effectiveConfig(after);
    issues.push(...(await inTransaction((tx) => reusedFieldIssues(tx, was, now))));
    // The staff API (staff without a user) is no tenant principal: not checked (design 2.13).
    if (userId !== null || !staff) {
      let exceeding = roleDelegationIssues({ before: was, after: now, heldRoleIds });
      // A record type this write creates had no role on it and holds no record of anyone else:
      // judged once more with those types, and only then is the history of the tenant read. Until
      // configuration.md §8.3 gave previews the published types, a preview could write records of a
      // type only the draft has, and they stay, so `neverHeld` alone does not show it is empty.
      const added = exceeding.length > 0 && userId !== null ? addedTypeIds(was, now) : [];
      if (added.length > 0 && userId !== null) {
        const fresh = await neverHeld(added);
        const others = new Set(
          await inTransaction((tx) => typesWrittenByOthers(tx, fresh, userId)),
        );
        const newTypeIds = fresh.filter((id) => !others.has(id));
        exceeding = roleDelegationIssues({ before: was, after: now, heldRoleIds, newTypeIds });
      }
      issues.push(...exceeding);
    }
    if (memberIds !== undefined) {
      const managersBefore = managersOf(was);
      const managersAfter = new Set(managersOf(now));
      const lost = managersBefore.filter((id) => !managersAfter.has(id));
      // With no role losing the grant, whoever held one before still holds one after.
      // The members are read only then, before the lock is taken (a publish that touches no
      // manager role reads no members, so an ordinary publish costs no call to the sign-in store).
      if (lost.length > 0) {
        const members = await memberIds();
        const lockedOut = await inTransaction(async (tx) => {
          await lockRoleAssignments(tx);
          return (
            (await membersHolding(tx, managersBefore, members)) > 0 &&
            (await membersHolding(tx, [...managersAfter], members)) === 0
          );
        });
        if (lockedOut)
          issues.push(...lost.map((id) => ({ path: `objects.${id}`, code: 'last_admin' })));
      }
    }
    if (issues.length > 0) throw new ValidationError(issues);
  };
}

/**
 * How the check reads the current members of the tenant of the request for `last_admin`, only
 * when a role loses `manageMembers`; none for the staff API (no tenant principal, staff without a
 * user).
 */
function publishMembers(
  t: ReturnType<typeof tenantContext>,
): (() => Promise<string[]>) | undefined {
  if (t.actor.userId === null || t.actor.userId === undefined) return undefined;
  return async () => (await listTenantMembers(t.tenant.id, t.auth)).map((m) => m.userId);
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
  // operation without its grant refuses the whole call with FORBIDDEN. Then the features (the
  // theme, block roles and, for a workflow, `workflows.core` and the keys of its body): one
  // operation the tenant's features do not allow refuses the whole call with VALIDATION
  // `feature_off` at its index. Last the audience of each role it writes, compared with the
  // published configuration read before the write (publishing judges it again, so a publish in
  // between changes nothing): VALIDATION at `objects.<id>`.
  draftApply: impl.builder.draftApply.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const { ops } = input;
      const limits = configLimitsOf(t.limits);
      const published = (await publishedConfig(t.db.tenantId))?.effective ?? null;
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

  publish: impl.builder.publish.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return publish(
        t.db,
        t.actor,
        {
          baseVersion: input.baseVersion,
          expectedRev: input.expectedRev,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
        publishCheck(t.actor, t.limits, t.db, publishMembers(t)),
      );
    }),
  ),

  versions: impl.builder.versions.handler(({ context, errors }) =>
    mapped(errors, async () => ({ versions: await listVersions(tenantContext(context).db) })),
  ),

  rollback: impl.builder.rollback.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return rollback(
        t.db,
        t.actor,
        {
          toVersion: input.toVersion,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
        publishCheck(t.actor, t.limits, t.db, publishMembers(t)),
      );
    }),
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

// `builder`: the tenant's draft, its publishing and rollback (configuration.md §6, §7). The
// request path has already checked the feature `builder` (else NOT_FOUND) and the grant of each
// procedure's `meta` (else FORBIDDEN), read from the user's published grants (`ctx.grants`).
// `draftApply` then checks every operation against the grant of the kind of object it touches
// (design part 4, 4.5, and part 8, 2.29) and, after that, against the tenant's features
// (`featureIssue`, with `access.rules` of design part 12, 4.1); the
// handlers otherwise only call the store of `@erp/config/server` and map what it refuses to the
// codes of `@erp/api-contract`. `publish` and `rollback` give the store the check of the workflows
// they make live (`publishCheck`, design part 8, 2.25, 2.26), and of the roles they make live
// (design part 12, 2.13: `exceeds_own_rights`, `last_admin`). `themeUpload` checks a file of the theme by its bytes and stores
// it through the file adapter.
import { isDeepStrictEqual } from 'node:util';
import {
  accessRuleUnits,
  addedTypeIds,
  applyPatch,
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  type ConfigDoc,
  ConfigFormatError,
  configLimitsOf,
  type DraftOp,
  type EffectiveConfig,
  effectiveConfig,
  isPatchEntry,
  type ObjectKind,
  parseConfigDoc,
  roleAppUnits,
  roleDelegationIssues,
} from '@erp/config';
import {
  applyDraftOps,
  type DraftOpsTarget,
  type DraftView,
  discardDraft,
  getDraft,
  holderAttributes,
  type LoadedConfig,
  listVersions,
  loadConfigInput,
  type PreviewOptions,
  type PublishCheck,
  publish,
  rollback,
} from '@erp/config/server';
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { type GrantKey, type Grants, grantsOf, type RoleDef } from '@erp/permissions';
import { lockRoleAssignments, membersHolding } from '@erp/permissions/server';
import { typesWrittenByOthers } from '@erp/records';
import { workflowFeatureUnits } from '@erp/workflow';
import { imageDimensionsFromData } from 'image-dimensions';
import { MAX_FILE_BYTES, storeFile } from '../adapters/files.ts';
import { listTenantMembers } from '../auth/index.ts';
import { tenantContext } from '../middleware/context.ts';
import {
  publishedHolder,
  workflowPublishIssues,
  workflowsActiveOf,
} from '../workflows/publish-check.ts';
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
    // Part 9 (configuration.md §7.3): a view is edited with the pages.
    case 'view':
      return 'config.edit.pages';
    case 'record_type':
    case 'field':
      return 'config.edit.data';
    case 'role':
      return 'config.edit.roles';
    // Part 8 (configuration.md §7.3); its features are judged by `featureIssue`.
    case 'workflow':
      return 'config.edit.workflows';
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
/** The feature a tenant needs to touch a `theme` object (and to upload its files). */
export const THEME_FEATURE = 'builder.theme';
/** The feature a tenant needs to touch a `workflow` object at all (design part 8, 2.29). */
export const WORKFLOWS_FEATURE = 'workflows.core';
/** The feature a tenant needs to touch a `view` object (design part 9, 4.5). */
export const VIEWS_FEATURE = 'views.core';
/**
 * The feature a tenant needs to add or change a formula member: `computed`, `defaultValue`,
 * `showWhen` and the number pattern of a field, the `rules` of a record type (design part 7, 4.6).
 */
export const FORMULAS_FEATURE = 'records.formulas';
/**
 * The feature a tenant needs to write role variables, link rules and `orgUnit` fields (design
 * part 12, 4.1).
 */
export const ACCESS_RULES_FEATURE = 'access.rules';

type Before = { kind: string; body: unknown };

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
/** The own member `name` of `x`, or undefined. */
const memberOf = (x: unknown, name: string): unknown =>
  isRecord(x) && Object.hasOwn(x, name) ? x[name] : undefined;
const FIELD_FORMULA_MEMBERS = ['computed', 'defaultValue', 'showWhen'] as const;
const NUMBER_PATTERN_MEMBERS = ['pattern', 'dateFieldId', 'perFieldId'] as const;

/**
 * Whether the body `to` of an object of `kind` holds a formula member that the body `from` does
 * not hold as it is (design part 7, 4.6): a field's `computed`, `defaultValue` or `showWhen`, or
 * the `pattern`, `dateFieldId` or `perFieldId` of its `autoNumber`, or a rule of a record type that
 * is not one of the rules of `from` (each rule whole). A member `to` lacks, or holds as `from`
 * does, is no change: removing never needs the feature.
 */
export function addsFormula(kind: string, from: unknown, to: unknown): boolean {
  const differs = (a: unknown, b: unknown): boolean => b !== undefined && !isDeepStrictEqual(a, b);
  if (kind === 'field') {
    if (FIELD_FORMULA_MEMBERS.some((m) => differs(memberOf(from, m), memberOf(to, m)))) {
      return true;
    }
    const was = memberOf(from, 'autoNumber');
    const now = memberOf(to, 'autoNumber');
    return NUMBER_PATTERN_MEMBERS.some((m) => differs(memberOf(was, m), memberOf(now, m)));
  }
  if (kind === 'record_type') {
    const now = memberOf(to, 'rules');
    if (now === undefined) return false;
    const was = memberOf(from, 'rules');
    const old = Array.isArray(was) ? was : [];
    // Not a list (refused by the store as a shape): judged as a change all the same.
    if (!Array.isArray(now)) return !isDeepStrictEqual(was, now);
    return now.some((rule) => !old.some((o) => isDeepStrictEqual(o, rule)));
  }
  return false;
}

/**
 * The objects live in `docs`, lowest first, as the store lays them (configuration.md §3.2): a
 * later entry wins, a tombstone removes, and a patch entry is applied to the object below it of
 * its kind; one that does not apply (a unit skipped, a body that fails the format of its kind)
 * leaves the object below live, unpatched. Never throws: the store judges malformed entries.
 */
function liveObjects(docs: readonly unknown[]): Map<string, Before> {
  const live = new Map<string, Before>();
  for (const doc of docs) {
    for (const o of objectsOf(doc)) {
      if (typeof o.id !== 'string') continue;
      if (o.removed === true) {
        live.delete(o.id);
      } else if (isPatchEntry(o)) {
        const below = live.get(o.id);
        if (below === undefined || below.kind !== o.kind) continue;
        const made = patchedBody(o.kind, below.body, o);
        if (made !== undefined) live.set(o.id, { kind: o.kind, body: made });
      } else if (typeof o.kind === 'string') {
        live.set(o.id, { kind: o.kind, body: o.body });
      }
    }
  }
  return live;
}

/** The body a patch entry makes of `body`, or undefined when it does not apply (§3.2). */
function patchedBody(
  kind: ObjectKind,
  body: unknown,
  entry: { id: string; key: string; rev: number; base: unknown; patch: unknown },
): unknown {
  try {
    const made = applyPatch(kind, body as never, entry.patch as never);
    if (made.skipped.length > 0) return undefined;
    const { id, key, rev, base } = entry;
    parseConfigDoc({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      objects: [{ id, kind, key, rev, base, body: made.body }],
    });
    return made.body;
  } catch {
    return undefined;
  }
}

/**
 * The index of the first operation the tenant's features do not allow, or null (design part 4,
 * 4.5, part 8, 2.29, part 9, 4.5, and part 7, 4.6). Six rules, each operation judged by all of
 * them in turn:
 *
 * Without `builder.theme` an operation may not touch a `theme` object. The kind is read as
 * `forbiddenOp` reads it, never from what the request states about an existing id: an `add`
 * touches a theme when it adds one, or when its id is a theme in the draft or live below; any
 * other operation when its id is a theme in the draft, live below, or added as a theme by an
 * earlier `add` of the call.
 *
 * Without `builder.role_apps` an operation may not give its object other `roleAppUnits` than the
 * object had before the call: its entry in the draft (a tombstone has no body), else the object
 * live in the layers below. Every operation is compared with that state before the call, never
 * with what an earlier operation of the same call wrote, so a change cannot be split over two
 * operations; an `add`, and an `update` of an id an earlier `add` of the call added, are compared
 * with nothing. `remove` passes, and so does `restore`: it only deletes the tenant's own entry, so
 * what comes back is the body of the layers below as they wrote it. An `update` of an id nobody
 * knows is left to the store, which refuses it.
 *
 * An operation that touches a `workflow` object needs `workflows.core`. The kind is read as for
 * themes: an `add` touches a workflow when it adds one, or when its id is a workflow in the draft,
 * live below or added as one by an earlier `add` of the call; any other operation when its id is
 * one of those. An `add` or `update` that touches a workflow also needs every key of
 * `workflowFeatureUnits` of the body it writes (the trigger's key and each step type's), and a
 * `restore` every key of the body it shows again: the one live in the layers below, when that is a
 * workflow. A `remove` needs `workflows.core` only. Every key is read from the body the operation
 * writes or shows, never from what an earlier operation of the call wrote, so a key cannot be
 * avoided by splitting a change over two operations.
 *
 * Without `views.core` (design part 9, 4.5) an operation may not touch a `view` object. The kind
 * is read exactly as for themes and workflows: an `add` touches a view when it adds one, or when
 * its id is a view in the draft, live below or added as one by an earlier `add` of the call; an
 * `update`, `remove` or `restore` when its id is one of those.
 *
 * Without `records.formulas` an `add` or `update` may not write a formula member (`addsFormula`)
 * that its object did not hold before the call: the object live in the draft over the layers
 * below, a patch entry applied as the store applies it. As for `builder.role_apps`, every
 * operation is compared with that state before the call, never with what an earlier operation of
 * the call wrote; an `add`, and an `update` of an id an earlier `add` of the call added, are
 * compared with nothing. A `restore` needs the key when the body it shows again (the one live in
 * the layers below) holds a formula member the object did not hold before the call. A `remove`
 * never needs it, nor does removing a member. Publishing and evaluation never look at the key.
 *
 * Without `access.rules` (design part 12, 4.1) an operation may not give its object other
 * `accessRuleUnits` than the object had before the call: a role's action rules that name a role
 * variable or carry `via`, a field's type `orgUnit` and its `orgUnitDefault`. They are compared
 * exactly as the units of `builder.role_apps` are: with the state before the call (an `add`, and an
 * `update` of an id an earlier `add` of the call added, with nothing), so an unchanged link rule
 * next to an edited name passes and no change can be split over two operations; `remove` and
 * `restore` pass.
 */
export function featureIssue(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
): number | null {
  const roleApps = features.includes(ROLE_APPS_FEATURE);
  const accessRules = features.includes(ACCESS_RULES_FEATURE);
  const themes = features.includes(THEME_FEATURE);
  const on = (key: string): boolean => features.includes(key);
  // The objects before the call: a later layer wins, a tombstone removes; the draft's entry
  // covers what is below it. `belowKinds` and `entryKinds` keep the kind of each side apart.
  const before = new Map<string, Before>();
  const belowKinds = new Map<string, string>();
  /** The body live below each id: what a `restore` shows again. */
  const belowBodies = new Map<string, unknown>();
  for (const layer of target.layers) {
    for (const o of objectsOf(layer.doc)) {
      if (typeof o.id !== 'string') continue;
      if (o.removed === true) {
        before.delete(o.id);
        belowKinds.delete(o.id);
        belowBodies.delete(o.id);
      } else if (typeof o.kind === 'string') {
        before.set(o.id, { kind: o.kind, body: o.body });
        belowKinds.set(o.id, o.kind);
        belowBodies.set(o.id, o.body);
      }
    }
  }
  const entryKinds = new Map<string, string>();
  for (const o of objectsOf(target.doc)) {
    if (typeof o.id !== 'string' || typeof o.kind !== 'string') continue;
    before.set(o.id, { kind: o.kind, body: o.removed === true ? undefined : o.body });
    entryKinds.set(o.id, o.kind);
  }
  /** The kinds of the ids an `add` of this call added. */
  const added = new Map<string, string>();
  /**
   * Whether an operation touches an object of `kind`: an `add` of one, or an id that is one in
   * the draft, live below, or added as one by an earlier `add` of the call.
   */
  const touches = (op: DraftOp, kind: string): boolean => {
    const id = op.op === 'add' ? op.object.id : op.id;
    if (op.op === 'add' && op.object.kind === kind) return true;
    return entryKinds.get(id) === kind || belowKinds.get(id) === kind || added.get(id) === kind;
  };
  const isWorkflow = (kind: string | undefined): boolean => kind === 'workflow';
  /** Whether the features hold every key the workflow operation needs. */
  const workflowAllowed = (op: DraftOp): boolean => {
    if (!on(WORKFLOWS_FEATURE)) return false;
    if (op.op === 'add') return workflowFeatureUnits(op.object.body).every(on);
    if (op.op === 'update') return workflowFeatureUnits(op.body).every(on);
    if (op.op === 'restore' && isWorkflow(belowKinds.get(op.id))) {
      return workflowFeatureUnits(belowBodies.get(op.id)).every(on);
    }
    return true;
  };
  /** Whether the units the features off govern differ between two bodies of a kind. */
  const changes = (kind: string, from: unknown, to: unknown): boolean =>
    (!roleApps && !isDeepStrictEqual(roleAppUnits(kind, from), roleAppUnits(kind, to))) ||
    (!accessRules && !isDeepStrictEqual(accessRuleUnits(kind, from), accessRuleUnits(kind, to)));
  const formulas = on(FORMULAS_FEATURE);
  // The formula rule reads the objects as the store lays them, patch entries applied.
  const liveBefore = formulas
    ? null
    : liveObjects([...target.layers.map((l) => l.doc), target.doc]);
  const liveBelow = formulas ? null : liveObjects(target.layers.map((l) => l.doc));
  /** Whether the operation writes or shows a formula member its object did not hold before the call. */
  const formulaOff = (op: DraftOp): boolean => {
    if (liveBefore === null || liveBelow === null) return false;
    if (op.op === 'add') return addsFormula(op.object.kind, undefined, op.object.body);
    if (op.op === 'remove') return false;
    const fresh = added.get(op.id);
    const was = fresh === undefined ? liveBefore.get(op.id) : undefined;
    if (op.op === 'update') {
      const kind = fresh ?? was?.kind ?? entryKinds.get(op.id) ?? belowKinds.get(op.id);
      return kind !== undefined && addsFormula(kind, was?.body, op.body);
    }
    const shown = liveBelow.get(op.id);
    return shown !== undefined && addsFormula(shown.kind, was?.body, shown.body);
  };
  for (const [index, op] of ops.entries()) {
    if (!themes && touches(op, 'theme')) return index;
    if (touches(op, 'workflow') && !workflowAllowed(op)) return index;
    if (!on(VIEWS_FEATURE) && touches(op, 'view')) return index;
    if (formulaOff(op)) return index;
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

/** The ids of the live roles whose grants hold `manageMembers` (`customize` does not imply it). */
function managersOf(effective: EffectiveConfig): string[] {
  return effective.objects
    .filter((o) => o.kind === 'role')
    .filter(
      (o) => grantsOf([{ id: o.id, grants: o.body.grants, rules: {} } as RoleDef]).manageMembers,
    )
    .map((o) => o.id)
    .sort();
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
 * Every issue is reported together (workflows, then roles, then `last_admin`) and refuses the write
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

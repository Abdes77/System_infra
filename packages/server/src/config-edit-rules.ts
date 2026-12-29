// The rules of a configuration edit (design part 4, 4.5; part 8, 2.29; part 9, 4.5, 4.6; part 7, 4.6;
// part 12, 4.1): the grant each object kind needs (`grantOfKind`), the kinds a list of draft
// operations touches, read from the draft and the layers below and never from what the request
// states (`opKinds`, `forbiddenOp`), the features an operation needs (`featureIssue`), and the
// audience of a role, which an operation keeps whole (`portalRoleIssue`, part 20, 4.4). Moved
// unchanged from `procedures/builder.ts` (T13ES02), which imports and re-exports them, so
// `builder.draftApply` and the builder help (`ai/builder-help.ts`) judge an operation the same way.
// The governed parts of an object are compared with the last body known under its id (TUI02-F1);
// `builder.rollback` is held to the same rule by `rollbackFeatureIssues` (TUI02-F2).
import { isDeepStrictEqual } from 'node:util';
import {
  accessRuleUnits,
  accessTagUnits,
  applyPatch,
  CONFIG_SCHEMA_VERSION,
  type DraftOp,
  type EffectiveConfig,
  isPatchEntry,
  isPortalRole,
  type ObjectKind,
  parseConfigDoc,
  roleAppUnits,
} from '@erp/config';
import type { DraftOpsTarget } from '@erp/config/server';
import type { GrantKey, Grants } from '@erp/permissions';
import { workflowFeatureUnits } from '@erp/workflow';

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
    // Part 9 (configuration.md §7.3): a data source calls a connection, so it is edited with them.
    case 'data_source':
      return 'config.edit.workflows';
    default:
      return null;
  }
}

type StoredEntry = { id: unknown; kind: unknown; removed?: unknown; body?: unknown };
const objectsOf = (doc: unknown): StoredEntry[] => {
  const objects = (doc as { objects?: unknown } | null)?.objects;
  return Array.isArray(objects) ? (objects as StoredEntry[]) : [];
};

/**
 * The kinds each operation touches, in the order of `ops`. The kind of `update`, `remove` and
 * `restore` is the one of the entry in the draft and, besides it, the one of the object live in
 * the layers below; never one the request states. An entry of the draft that covers an object of
 * another kind below (an id whose kind changed under the draft) touches both kinds: restoring it
 * shows the object below again. An `add` takes the kind of its new object, and an operation on an
 * id an earlier `add` of the same list added takes that kind. An id the draft and the layers do
 * not know touches no kind; the store refuses it (`not_found`).
 */
export function opKinds(target: DraftOpsTarget, ops: readonly DraftOp[]): string[][] {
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
  return ops.map((op) => {
    if (op.op === 'add') {
      entries.set(op.object.id, op.object.kind);
      return [op.object.kind];
    }
    const kinds: string[] = [];
    const entry = entries.get(op.id);
    const live = below.get(op.id);
    if (entry !== undefined) kinds.push(entry);
    if (live !== undefined) kinds.push(live);
    return kinds;
  });
}

/**
 * The index of the first operation whose object kind the grants do not open, or null when every
 * operation may be applied. The kinds are those of `opKinds`: an operation needs the grant of
 * each kind it touches.
 */
export function forbiddenOp(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  grants: Grants,
): number | null {
  const allowed = (kind: string): boolean => {
    const grant = grantOfKind(kind);
    return grant !== null && grants[grant] === true;
  };
  const index = opKinds(target, ops).findIndex((kinds) => !kinds.every(allowed));
  return index === -1 ? null : index;
}

/** The feature a tenant needs to set block roles, a role's home page or a role's order. */
export const ROLE_APPS_FEATURE = 'builder.role_apps';
/** The feature a tenant needs to touch a `theme` object (and to upload its files). */
export const THEME_FEATURE = 'builder.theme';
/** The feature a tenant needs to touch a `workflow` object at all (design part 8, 2.29). */
export const WORKFLOWS_FEATURE = 'workflows.core';
/** The feature a tenant needs to touch a `view` object (design part 9, 4.5). */
export const VIEWS_FEATURE = 'views.core';
/** The feature a tenant needs to touch a `data_source` object (design part 9, 4.6). */
export const DATA_SOURCES_FEATURE = 'datasources.core';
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
/** The feature a tenant needs to write tags on fields and tag rules in roles (part 12, 2.12, 4.1). */
export const ACCESS_TAGS_FEATURE = 'access.tags';
/** The feature of the tenant's portal: its roles may use role variables and links (part 20, 2.11). */
export const PORTAL_FEATURE = 'portal';

type Before = { kind: string; body: unknown };
/** The last body known under an id, from the versions of the tenant (`DraftOpsTarget.lastHeld`). */
export type HeldBodies = ReadonlyMap<string, { kind: string; body: unknown }>;

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
/** The own member `name` of `x`, or undefined. */
const memberOf = (x: unknown, name: string): unknown =>
  isRecord(x) && Object.hasOwn(x, name) ? x[name] : undefined;
/** Whether a role body as a request or a stored document gives it is a portal role's. */
const isPortalBody = (body: unknown): boolean =>
  isPortalRole({ audience: memberOf(body, 'audience') });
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

type Differs = (kind: string, from: unknown, to: unknown) => boolean;

/**
 * What the keys of `ACCESS_FEATURES` that `features` lacks say of two bodies under one id: the one
 * place the operations of a draft (`featureIssue`) and a rollback (`rollbackFeatureIssues`) are
 * judged by.
 */
function accessKeysOf(features: readonly string[]): {
  /** Whether one of the keys is off; with none off nothing is compared. */
  off: boolean;
  /** One per key: whether its units differ, false with the key on. */
  differs: readonly { feature: string; differs: Differs }[];
  /**
   * The key that is off of which `back`, coming in place of `was`, the last body known under the
   * id, takes away or changes what it governs, else null: a unit `was` has and `back` has not as
   * it is (`covers`). Units `was` lacks may come back. Nothing known takes nothing away. The units
   * of a member role that `access.rules` governs stay with its id: a portal role in its place takes
   * them away, whatever units that one has.
   */
  takesAway: (was: Before | undefined, back: Before) => string | null;
} {
  const accessRules = features.includes(ACCESS_RULES_FEATURE);
  const accessTags = features.includes(ACCESS_TAGS_FEATURE);
  const portal = features.includes(PORTAL_FEATURE);
  /** Whether writing `to` over `from` needs the key `access.rules`, which is off. */
  const accessRulesOff = (kind: string, from: unknown, to: unknown): boolean => {
    if (accessRules) return false;
    const toPortal = kind === 'role' && isPortalBody(to);
    const fromPortal = kind === 'role' && isPortalBody(from);
    // The units of a role stay with its id, whatever the audience of the body written: those of
    // a member role always, those of a portal role where `portal` does not stand in for the key.
    if (toPortal !== fromPortal && hasAccessRuleUnits(kind, from) && !(fromPortal && portal)) {
      return true;
    }
    if (toPortal && portal) return false;
    const was = fromPortal && !toPortal ? undefined : from;
    return !isDeepStrictEqual(accessRuleUnits(kind, was), accessRuleUnits(kind, to));
  };
  /** Whether the units `access.tags`, when it is off, governs differ between two bodies. */
  const accessTagsOff: Differs = (kind, from, to) =>
    !accessTags && !isDeepStrictEqual(accessTagUnits(kind, from), accessTagUnits(kind, to));
  return {
    off: !accessRules || !accessTags,
    differs: [
      { feature: ACCESS_RULES_FEATURE, differs: accessRulesOff },
      { feature: ACCESS_TAGS_FEATURE, differs: accessTagsOff },
    ],
    takesAway(was, back) {
      if (was === undefined) return null;
      const { kind, body } = was;
      // An object of another kind has none of the units of this one.
      const to = back.kind === kind ? back.body : undefined;
      const leaves =
        kind === 'role' &&
        !isPortalBody(body) &&
        isPortalBody(to) &&
        hasAccessRuleUnits(kind, body);
      if (
        accessRulesOff(kind, body, to) &&
        (leaves || !covers(accessRuleUnits(kind, body), accessRuleUnits(kind, to)))
      ) {
        return ACCESS_RULES_FEATURE;
      }
      return accessTagsOff(kind, body, to) &&
        !covers(accessTagUnits(kind, body), accessTagUnits(kind, to))
        ? ACCESS_TAGS_FEATURE
        : null;
    },
  };
}

/** An operation of a draft the tenant's features do not allow, and the key it needs. */
export interface FeatureRefusal {
  index: number;
  /** The first key found that is off; `builder.draftApply` names it in its refusal. */
  feature: string;
}

/**
 * The first operation the tenant's features do not allow and the key it needs, or null (design
 * part 4, 4.5, part 8, 2.29, part 9, 4.5 and 4.6, and part 7, 4.6). Eight rules, each operation judged by
 * all of them in turn:
 *
 * Without `builder.theme` an operation may not touch a `theme` object. The kind is read as
 * `forbiddenOp` reads it, never from what the request states about an existing id: an `add`
 * touches a theme when it adds one, or when its id is a theme in the draft or live below; any
 * other operation when its id is a theme in the draft, live below, or added as a theme by an
 * earlier `add` of the call.
 *
 * Without `builder.role_apps` an operation may leave the `roleAppUnits` of its object only as they
 * were in the last body known under its id. That body is the one the draft has before the call:
 * the one of its entry or, without an entry, the one live in the layers below, which the draft
 * then shows. When the draft has none, it is the one of its entry in the published version
 * (`target.published`); else the body live in the layers below; else the one the newest version of
 * the tenant had under the id (`history`, which the caller reads with `target.lastHeld`:
 * `featureIssueWithHistory`). Every body an operation writes is compared with that body, in either
 * direction: units it had may not be dropped, units it lacked may not be given. An id none of them
 * knows is new and compared with nothing. Every operation is compared with that state before the
 * call, never with what an earlier operation of the same call wrote, so a change cannot be split
 * over operations. Where the object known under the id is of another kind than the one written,
 * neither may have units. `remove` passes, and so does `restore`: it only deletes the tenant's own
 * entry, so what comes back is the body of the layers below as they wrote it. An `update` of an id
 * nobody knows is left to the store, which refuses it.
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
 * Without `datasources.core` (design part 9, 4.6) an operation may not touch a `data_source`
 * object, the kind read exactly as for views.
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
 * `accessRuleUnits` than the last body known under its id had: a role's action rules that name a
 * role variable or carry `via`, a field's type `orgUnit` and its `orgUnitDefault`. What an
 * operation writes is compared as for `builder.role_apps`, so an unchanged link rule next to an
 * edited name passes and no change can be split over operations; `remove` passes. This key governs
 * access, so two things are stricter than for `builder.role_apps` (`ACCESS_FEATURES`). A `restore`
 * is judged too: the body it shows again, the one live below, must have every unit the last body
 * known has, as it is; units that body lacks may come with the template's body, and with nothing
 * below a restore is a removal and passes. And the last body known is the tenant's own first: the
 * one of the entry in the draft; else the one of the entry in the published version, whatever the
 * draft shows from below; else, where the published version has removed the object, the one the
 * newest version of the tenant had (`history`) and then the body live below; else the body live
 * below, and then `history`. With `portal` on, a role whose new body has the audience `portal` may
 * use them without this key (design part 20, 2.11). An operation that turns a portal role into a
 * member role is compared with nothing: what the portal role was allowed does not carry over.
 * And the units of a member role stay with its id: where the last body known under an id is a
 * member role's and has such units, no body with the audience `portal` is written under it
 * without the key, with `portal` on or off (TUI02-F1). So do those of a portal role where
 * `portal` is off too: no body of another audience, and no object of another kind, is written
 * under its id then. Nor is a portal role shown in the place of such a member role by a
 * `restore`, whatever units the portal role has.
 *
 * Without `access.tags` (design part 12, 2.12, 4.1) an operation may not give its object other
 * `accessTagUnits` than the last body known under its id had: a field's `tags`, a role's `tagRules`
 * and the `tags` of its type rules. They are compared as those of `access.rules` are, a `restore`
 * too, so the copy of a role with tag rules (an `add` of a new id) is refused; `remove` passes.
 * The audience of a role changes nothing here: `portal` does not stand in for this key.
 *
 * With those three keys on nothing of the published version or of `history` is read.
 */
function featureRefusal(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
  history?: HeldBodies,
): FeatureRefusal | null {
  const roleApps = features.includes(ROLE_APPS_FEATURE);
  const access = accessKeysOf(features);
  const themes = features.includes(THEME_FEATURE);
  const on = (key: string): boolean => features.includes(key);
  // The objects before the call: a later layer wins, a tombstone removes; the draft's entry
  // covers what is below it. `belowKinds` and `entryKinds` keep the kind of each side apart.
  const belowKinds = new Map<string, string>();
  /** The body live below each id: what a `restore` shows again. */
  const belowBodies = new Map<string, unknown>();
  for (const layer of target.layers) {
    for (const o of objectsOf(layer.doc)) {
      if (typeof o.id !== 'string') continue;
      if (o.removed === true) {
        belowKinds.delete(o.id);
        belowBodies.delete(o.id);
      } else if (typeof o.kind === 'string') {
        belowKinds.set(o.id, o.kind);
        belowBodies.set(o.id, o.body);
      }
    }
  }
  const entryKinds = new Map<string, string>();
  for (const o of objectsOf(target.doc)) {
    if (typeof o.id === 'string' && typeof o.kind === 'string') entryKinds.set(o.id, o.kind);
  }
  /** The draft's entries that have a body; the published version's are read when first needed. */
  let drafted: Map<string, Before> | undefined;
  let published: { bodies: Map<string, Before>; removed: Set<string> } | undefined;
  const publishedEntries = () => {
    published ??= { bodies: bodiesOf(target.published), removed: removedIn(target.published) };
    return published;
  };
  const liveBelowOf = (id: string): Before | undefined => {
    const live = belowKinds.get(id);
    return live === undefined ? undefined : { kind: live, body: belowBodies.get(id) };
  };
  /**
   * The last body known under an id before the call, as `builder.role_apps` measures it: the
   * draft's, which without an entry is the one below; else the published, below, held.
   */
  const shown = (id: string): Before | undefined => {
    drafted ??= bodiesOf(target.doc);
    const mine = drafted.get(id);
    if (mine !== undefined) return mine;
    const below = liveBelowOf(id);
    // Without an entry the draft shows the object below as its template has it.
    if (below !== undefined && !entryKinds.has(id)) return below;
    return publishedEntries().bodies.get(id) ?? below ?? history?.get(id);
  };
  /**
   * The last body known under an id before the call, as the keys of `ACCESS_FEATURES` measure
   * it: the tenant's own entry in the draft, else in the published version, else in the newest
   * version that had it when the published version has removed it.
   */
  const kept = (id: string): Before | undefined => {
    drafted ??= bodiesOf(target.doc);
    const mine = drafted.get(id) ?? publishedEntries().bodies.get(id);
    if (mine !== undefined) return mine;
    return publishedEntries().removed.has(id)
      ? (history?.get(id) ?? liveBelowOf(id))
      : (liveBelowOf(id) ?? history?.get(id));
  };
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
  /** The first key the workflow operation needs and the features lack, or null. */
  const workflowOff = (op: DraftOp): string | null => {
    const lacking = (body: unknown) => workflowFeatureUnits(body).find((key) => !on(key)) ?? null;
    if (!on(WORKFLOWS_FEATURE)) return WORKFLOWS_FEATURE;
    if (op.op === 'add') return lacking(op.object.body);
    if (op.op === 'update') return lacking(op.body);
    if (op.op === 'restore' && isWorkflow(belowKinds.get(op.id))) {
      return lacking(belowBodies.get(op.id));
    }
    return null;
  };
  /** Whether the units `builder.role_apps`, which is off, governs differ between two bodies. */
  const layoutDiffers: Differs = (kind, from, to) =>
    !isDeepStrictEqual(roleAppUnits(kind, from), roleAppUnits(kind, to));
  /**
   * Whether `body`, as an object of `kind`, has other governed units than `was`, the last body
   * known under its id; under an object of another kind, whether either has any.
   */
  const differsFrom = (differs: Differs, was: Before | undefined, kind: string, body: unknown) =>
    was === undefined || was.kind === kind
      ? differs(kind, was?.body, body)
      : differs(was.kind, was.body, undefined) || differs(kind, undefined, body);
  /** The key off that governs what `body`, written as an object of `kind` under `id`, moves, or null. */
  const moves = (id: string, kind: string, body: unknown): string | null => {
    if (!roleApps && differsFrom(layoutDiffers, shown(id), kind, body)) return ROLE_APPS_FEATURE;
    if (!access.off) return null;
    const was = kept(id);
    return (
      access.differs.find(({ differs }) => differsFrom(differs, was, kind, body))?.feature ?? null
    );
  };
  /**
   * The key of `ACCESS_FEATURES` that is off of which a `restore` of `id` takes away or changes
   * what it governs, or null (`takesAway`): of the last body known under the id, by the body the
   * restore shows again, the one live below. `builder.role_apps` is not asked (see `ACCESS_FEATURES`).
   */
  const restoreMoves = (id: string): string | null => {
    const below = access.off ? liveBelowOf(id) : undefined;
    return below === undefined ? null : access.takesAway(kept(id), below);
  };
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
  /** The key an operation needs and the features lack, or null; an `add` that passes is noted. */
  const offOf = (op: DraftOp): string | null => {
    if (!themes && touches(op, 'theme')) return THEME_FEATURE;
    const workflow = touches(op, 'workflow') ? workflowOff(op) : null;
    if (workflow !== null) return workflow;
    if (!on(VIEWS_FEATURE) && touches(op, 'view')) return VIEWS_FEATURE;
    if (!on(DATA_SOURCES_FEATURE) && touches(op, 'data_source')) return DATA_SOURCES_FEATURE;
    if (formulaOff(op)) return FORMULAS_FEATURE;
    if (op.op === 'add') {
      const moved = moves(op.object.id, op.object.kind, op.object.body);
      if (moved === null) added.set(op.object.id, op.object.kind);
      return moved;
    }
    if (op.op === 'update') {
      // The kind the update writes: the one an `add` of the call gave the id, else the one of
      // its entry in the draft, else the one live below.
      const kind = added.get(op.id) ?? entryKinds.get(op.id) ?? belowKinds.get(op.id);
      return kind === undefined ? null : moves(op.id, kind, op.body);
    }
    return op.op === 'restore' ? restoreMoves(op.id) : null;
  };
  for (const [index, op] of ops.entries()) {
    const feature = offOf(op);
    if (feature !== null) return { index, feature };
  }
  return null;
}

/** The index of the first operation the tenant's features do not allow, or null (`featureRefusal`). */
export function featureIssue(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
  history?: HeldBodies,
): number | null {
  return featureRefusal(target, ops, features, history)?.index ?? null;
}

/** Whether a body of `kind` has a unit `access.rules` governs. */
const hasAccessRuleUnits = (kind: string, body: unknown): boolean =>
  !isDeepStrictEqual(accessRuleUnits(kind, body), accessRuleUnits(kind, undefined));

/** The entries of a document that have a body, by id: neither a removal nor an absent document. */
function bodiesOf(doc: unknown): Map<string, Before> {
  const bodies = new Map<string, Before>();
  for (const o of objectsOf(doc)) {
    if (typeof o.id !== 'string' || typeof o.kind !== 'string') continue;
    if (o.removed !== true && o.body !== undefined) {
      bodies.set(o.id, { kind: o.kind, body: o.body });
    }
  }
  return bodies;
}

/**
 * Whether the units `b` have everything the units `a` have, as `a` have it: of a map each member,
 * of a list each entry whole, any other value itself. What `b` have besides is not looked at.
 */
function covers(a: unknown, b: unknown): boolean {
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.every((x) => b.some((y) => isDeepStrictEqual(x, y)));
  }
  if (isRecord(a)) {
    return (
      isRecord(b) &&
      Object.keys(a).every((key) => a[key] === undefined || covers(a[key], memberOf(b, key)))
    );
  }
  return isDeepStrictEqual(a, b);
}

/** The ids a document has removed: its entries that are removals. */
function removedIn(doc: unknown): Set<string> {
  const removed = new Set<string>();
  for (const o of objectsOf(doc)) {
    if (typeof o.id === 'string' && o.removed === true) removed.add(o.id);
  }
  return removed;
}

/**
 * The keys that govern access, of those whose units are compared with the last body known. The
 * one place that tells them from `builder.role_apps`, which governs layout, not access: under
 * these what a `restore` shows again is judged too, and the published body comes before what the
 * draft shows from below; under `builder.role_apps` a restore passes (TUI02-F1).
 */
const ACCESS_FEATURES = [ACCESS_RULES_FEATURE, ACCESS_TAGS_FEATURE];
const GOVERNING_FEATURES = [ROLE_APPS_FEATURE, ...ACCESS_FEATURES];

/**
 * The ids whose last body `featureIssue` needs from the versions of the tenant: of those the
 * operations write, the ones that have a body neither in the draft, nor in the published version,
 * nor live in the layers below; none when `builder.role_apps`, `access.rules` and `access.tags` are
 * all on. And, with a key of `ACCESS_FEATURES` off, those the published version has removed and the
 * draft has no body of. The published version is read only when an id is left to ask about.
 */
export function historyIds(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
): string[] {
  if (GOVERNING_FEATURES.every((key) => features.includes(key))) return [];
  const drafted = bodiesOf(target.doc);
  const ids = new Set(ops.flatMap((op) => (op.op === 'add' ? [op.object.id] : [])));
  for (const id of drafted.keys()) ids.delete(id);
  if (ids.size > 0) {
    const below = new Set<string>();
    for (const layer of target.layers) {
      for (const o of objectsOf(layer.doc)) {
        if (typeof o.id !== 'string') continue;
        if (o.removed === true) below.delete(o.id);
        else if (typeof o.kind === 'string') below.add(o.id);
      }
    }
    for (const id of below) ids.delete(id);
  }
  if (ids.size > 0) for (const id of bodiesOf(target.published).keys()) ids.delete(id);
  if (ACCESS_FEATURES.every((key) => features.includes(key))) return [...ids];
  const back = ops.flatMap((op) =>
    (op.op === 'restore' || op.op === 'update') && !drafted.has(op.id) ? [op.id] : [],
  );
  if (back.length > 0) {
    const removed = removedIn(target.published);
    for (const id of back) if (removed.has(id)) ids.add(id);
  }
  return [...ids];
}

/**
 * `featureRefusal` of a write (TUI02-F1): what `historyIds` names is first asked of
 * `target.lastHeld`, which the store reads in the transaction of the write, under its lock, so
 * the last body is of the same state as the draft that is judged. A target without `lastHeld` (no
 * store made it) has no history. With the three keys on, or without such an id, nothing is read.
 */
export async function featureIssueWithHistory(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
): Promise<FeatureRefusal | null> {
  const ids = historyIds(target, ops, features);
  const history = ids.length > 0 ? await target.lastHeld?.(ids) : undefined;
  return featureRefusal(target, ops, features, history);
}

/**
 * Why a tenant's features do not allow a rollback (TUI02-F2): one `feature_off` at `objects.<id>`
 * per object whose governed parts it would take away or change, in the order of `after`, with the
 * key as its `message`; nothing of a body is told. Judged as a `restore` is, by the keys of
 * `ACCESS_FEATURES` that are off (`builder.role_apps` governs layout and is not asked): every object live in `after`, the
 * effective configuration of the target version, is compared with the last body known under its id.
 * That is the one live in `before`, the published version; where it has none, the one the newest
 * version that had the object had (`lastHeld`, which the store reads in the transaction of the
 * write, under its lock). An object `after` does not have is removed, which passes. `lastHeld` is
 * asked only with a key off and only for the ids that come back.
 */
export async function rollbackFeatureIssues(
  before: EffectiveConfig,
  after: EffectiveConfig,
  features: readonly string[],
  lastHeld: (ids: readonly string[]) => Promise<HeldBodies>,
): Promise<{ path: string; code: 'feature_off'; message: string }[]> {
  const access = accessKeysOf(features);
  if (!access.off) return [];
  const published = new Map<string, Before>(before.objects.map((o) => [o.id, o]));
  const back = after.objects.flatMap((o) => (published.has(o.id) ? [] : [o.id]));
  const held: HeldBodies = back.length > 0 ? await lastHeld(back) : new Map();
  return after.objects.flatMap((o) => {
    const feature = access.takesAway(published.get(o.id) ?? held.get(o.id), o);
    return feature === null
      ? []
      : [{ path: `objects.${o.id}`, code: 'feature_off' as const, message: feature }];
  });
}

/** Why `builder.draftApply` refuses an operation on a role, at `objects.<role id>`. */
export interface PortalRoleIssue {
  path: string;
  code: 'portal_role_grant' | 'audience_changed';
}

/**
 * The first operation that would break the audience of a role, or null (design part 20, 2.10, 4.4;
 * configuration.md §4.5). Judged is each `add` or `update` of a role, the kind read by `opKinds`:
 *
 * - `portal_role_grant`: its body is a portal role's and has a grant that is `true`;
 * - `audience_changed`: its audience differs from that of the role of this id live in `published`
 *   or, when none is, live in the layers below; absent is `members`. A role that only the draft
 *   has may change its audience.
 *
 * `published` is the effective published configuration (null: none), never the request's word nor
 * the draft. Publishing judges both again, for `remove` and `restore` too.
 */
export function portalRoleIssue(
  target: DraftOpsTarget,
  published: EffectiveConfig | null,
  ops: readonly DraftOp[],
): PortalRoleIssue | null {
  const kinds = opKinds(target, ops);
  const publishedRoles = new Map(
    (published?.objects ?? []).flatMap((o) => (o.kind === 'role' ? [[o.id, o.body]] : [])),
  );
  const below = liveObjects(target.layers.map((l) => l.doc));
  /** The body whose audience the role keeps, or undefined when only the draft has it. */
  const keptBody = (id: string): unknown => {
    const live = below.get(id);
    return publishedRoles.get(id) ?? (live?.kind === 'role' ? live.body : undefined);
  };
  for (const [index, op] of ops.entries()) {
    if ((op.op !== 'add' && op.op !== 'update') || !kinds[index]?.includes('role')) continue;
    const { id, body } = op.op === 'add' ? op.object : op;
    const path = `objects.${id}`;
    const grants = memberOf(body, 'grants');
    if (isPortalBody(body) && isRecord(grants) && Object.values(grants).includes(true)) {
      return { path, code: 'portal_role_grant' };
    }
    const kept = keptBody(id);
    if (kept !== undefined && isPortalBody(kept) !== isPortalBody(body)) {
      return { path, code: 'audience_changed' };
    }
  }
  return null;
}

// The rules of a configuration edit (design part 4, 4.5; part 8, 2.29; part 9, 4.5, 4.6; part 7, 4.6;
// part 12, 4.1): the grant each object kind needs (`grantOfKind`), the kinds a list of draft
// operations touches, read from the draft and the layers below and never from what the request
// states (`opKinds`, `forbiddenOp`), the features an operation needs (`featureIssue`), and the
// audience of a role, which an operation keeps whole (`portalRoleIssue`, part 20, 4.4). Moved
// unchanged from `procedures/builder.ts` (T13ES02), which imports and re-exports them, so
// `builder.draftApply` and the builder help (`ai/builder-help.ts`) judge an operation the same way.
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

/**
 * The index of the first operation the tenant's features do not allow, or null (design part 4,
 * 4.5, part 8, 2.29, part 9, 4.5 and 4.6, and part 7, 4.6). Eight rules, each operation judged by
 * all of them in turn:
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
 * `accessRuleUnits` than the object had before the call: a role's action rules that name a role
 * variable or carry `via`, a field's type `orgUnit` and its `orgUnitDefault`. They are compared
 * exactly as the units of `builder.role_apps` are: with the state before the call (an `add`, and an
 * `update` of an id an earlier `add` of the call added, with nothing), so an unchanged link rule
 * next to an edited name passes and no change can be split over two operations; `remove` and
 * `restore` pass. With `portal` on, a role whose new body has the audience `portal` may use them
 * without this key (design part 20, 2.11). An operation that turns a portal role into a member role
 * is compared with nothing: what the portal role was allowed does not carry over.
 *
 * Without `access.tags` (design part 12, 2.12, 4.1) an operation may not give its object other
 * `accessTagUnits` than the object had before the call: a field's `tags`, a role's `tagRules` and
 * the `tags` of its type rules. They are compared as those of `access.rules` are, so the copy of a
 * role with tag rules (an `add`) is refused; `remove` and `restore` pass. The audience of a role
 * changes nothing here: `portal` does not stand in for this key.
 */
export function featureIssue(
  target: DraftOpsTarget,
  ops: readonly DraftOp[],
  features: readonly string[],
): number | null {
  const roleApps = features.includes(ROLE_APPS_FEATURE);
  const accessRules = features.includes(ACCESS_RULES_FEATURE);
  const accessTags = features.includes(ACCESS_TAGS_FEATURE);
  const portal = features.includes(PORTAL_FEATURE);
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
  /** Whether writing `to` over `from` needs the key `access.rules`, which is off. */
  const accessRulesOff = (kind: string, from: unknown, to: unknown): boolean => {
    if (accessRules) return false;
    const toPortal = kind === 'role' && isPortalBody(to);
    if (toPortal && portal) return false;
    const was = kind === 'role' && isPortalBody(from) && !toPortal ? undefined : from;
    return !isDeepStrictEqual(accessRuleUnits(kind, was), accessRuleUnits(kind, to));
  };
  /** Whether the units the features off govern differ between two bodies of a kind. */
  const changes = (kind: string, from: unknown, to: unknown): boolean =>
    (!roleApps && !isDeepStrictEqual(roleAppUnits(kind, from), roleAppUnits(kind, to))) ||
    accessRulesOff(kind, from, to) ||
    (!accessTags && !isDeepStrictEqual(accessTagUnits(kind, from), accessTagUnits(kind, to)));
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
    if (!on(DATA_SOURCES_FEATURE) && touches(op, 'data_source')) return index;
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

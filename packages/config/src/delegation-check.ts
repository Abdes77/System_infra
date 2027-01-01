// The delegation rule on publish and rollback (design part 12, 2.13; Q12.40; configuration.md
// §7.14, §7.15): a publisher cannot make live a role wider than their own rights, through any
// order of draft operations or any change of a field's tags. Pure and browser-safe, so the role
// editor can show the same issues the server refuses with.
import {
  type ChangedConditions,
  conditionNames,
  covers,
  coversChangedConditions,
  coversPlacedChange,
  grantsOf,
  type OpenedField,
  openedBeyond,
  type RoleDef,
  type TypeRule,
  usesRoleVars,
} from '@erp/permissions';
import {
  type AccessPolicy,
  changedFieldValues,
  effectivePolicy,
  type SchemaView,
} from '@erp/records/model';
import { canonicalJson } from '@erp/workflow/canonical';
import type { EffectiveConfig } from './contract.ts';
import { effectiveConfig, rolesOf, toSchemaView } from './format/stack.ts';
import { isMemberRole, isPortalRole } from './portal.ts';
import {
  expandedRoleDef,
  type RoleSource,
  roleAudienceIn,
  roleDefChanged,
} from './role-compare.ts';

/** A role of the write, before or after it, that the publisher does not cover, at `objects.<role id>`. */
export interface RoleDelegationIssue {
  path: string;
  code: 'exceeds_own_rights';
  /** Refused for a field that the role opens on records which its holders' other roles give. */
  message?: 'field_opened';
  fieldId?: string;
}

export interface RoleDelegationInput {
  /** The published stack (or its effective configuration): the publisher's rights come from it. */
  before: RoleSource;
  /** The stack the write makes live: the draft's (publish) or the target version's (rollback). */
  after: RoleSource;
  /**
   * The ids of the roles the publisher holds in `tenant.user_roles`. `null`: no tenant principal
   * stands behind the write (neither a user nor staff), so every changed role is refused, one
   * removed or with a condition over a changed field included.
   */
  heldRoleIds: readonly string[] | null;
  /**
   * Record types that no version of the workspace has ever held (`neverHeld` of the publish
   * check), so no published role has a right on them, and of which nobody but the publisher ever
   * wrote a record. The caller proves both. Absent: none, and a role on a type of the draft is
   * judged as one on any type the publisher cannot read.
   */
  newTypeIds?: readonly string[] | undefined;
  /**
   * The roles of `arrivingRoleIds` that nobody has yet, as the caller proves: what such a role
   * allows widens no other role. Absent: none, and every arriving role counts as held.
   */
  unheldRoleIds?: readonly string[] | undefined;
  /**
   * The roles that somebody other than the publisher has, as the caller read it: a changed one is
   * judged by where its holders may be as well (permissions.md §2.15). Absent: every role is.
   */
  heldByOthers?: readonly string[] | undefined;
  /**
   * The sets of roles that somebody other than the publisher has together, as the caller read them:
   * what a changed role opens is judged beside the others of a set (permissions.md §2.17). Absent:
   * every two roles are together.
   */
  heldTogether?: readonly (readonly string[])[] | undefined;
}

const effectiveOf = (source: RoleSource): EffectiveConfig =>
  'objects' in source ? source : effectiveConfig(source);

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A schema in which each field carries the union of its tags on both sides: the types of both
 * schemas one after the other, which `expandTagRules` reads as one type whose every field has the
 * union of the tags it has under that id (permissions.md §1.4). A field of one side only keeps its
 * own tags.
 */
const unionSchema = (a: SchemaView, b: SchemaView): SchemaView => ({
  ...b,
  types: [...a.types, ...b.types],
});

/** The record types live in `after` and not in `before`, stored as `json`: what may be new. */
export function addedTypeIds(before: EffectiveConfig, after: EffectiveConfig): string[] {
  const was = new Set(before.objects.map((o) => o.id));
  return after.objects
    .filter((o) => o.kind === 'record_type' && o.body.storage === 'json' && !was.has(o.id))
    .map((o) => o.id);
}

/**
 * The roles live in `after` that nobody could be given in `before`: not live there, or for other
 * people (a members' role that becomes a portal role). Who has one of these ids already gets the
 * role with the write itself.
 */
export function arrivingRoleIds(before: EffectiveConfig, after: EffectiveConfig): string[] {
  return after.objects
    .filter(
      (o) => o.kind === 'role' && roleAudienceIn(before, o.id) !== roleAudienceIn(after, o.id),
    )
    .map((o) => o.id);
}

const everything = (): TypeRule => ({
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
});

/**
 * `before` with every held role that may edit record types (`config.edit.data`) allowing the four
 * actions on the types this write creates. The role's own tag rules still apply to their fields.
 */
function withNewTypes(
  before: EffectiveConfig,
  held: readonly string[],
  typeIds: readonly string[],
): EffectiveConfig {
  if (typeIds.length === 0) return before;
  return {
    ...before,
    objects: before.objects.map((o) => {
      if (o.kind !== 'role' || !held.includes(o.id)) return o;
      const { grants, rules } = o.body;
      if (!grantsOf([{ id: o.id, grants, rules: {} }])['config.edit.data']) return o;
      const added = Object.fromEntries(typeIds.map((id) => [id, everything()]));
      return { ...o, body: { ...o.body, rules: { ...added, ...rules } } };
    }),
  };
}

/**
 * `role` without the entries of fields that are gone in `after`: nothing of theirs is opened by it.
 */
function withoutGone(role: RoleDef, after: SchemaView): RoleDef {
  const live = new Map(after.types.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
  const rules = Object.entries(role.rules).map(([typeId, rule]) => {
    if (!rule.fields) return [typeId, rule] as const;
    const fields = Object.entries(rule.fields).filter(([id]) => live.get(typeId)?.has(id));
    return [typeId, { ...rule, fields: Object.fromEntries(fields) }] as const;
  });
  return { ...role, rules: Object.fromEntries(rules) };
}

/** The fields of each record type of `after` that `before` does not have. */
function arrivingFields(before: SchemaView, after: SchemaView): Map<string, string[]> {
  const live = new Map(before.types.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
  return new Map(
    after.types.map((t) => [
      t.id,
      t.fields.map((f) => f.id).filter((id) => !live.get(t.id)?.has(id)),
    ]),
  );
}

/** `role` with each of `fields` marked as `like` marks it; without `like`, all of them hidden. */
function withMarks(role: RoleDef, fields: Map<string, string[]>, like?: RoleDef): RoleDef {
  const rules = Object.entries(role.rules).map(([typeId, rule]) => {
    const marks = (fields.get(typeId) ?? []).flatMap((id) => {
      const mark = like ? like.rules[typeId]?.fields?.[id] : ('hidden' as const);
      return mark === undefined ? [] : [[id, mark] as const];
    });
    if (marks.length === 0) return [typeId, rule] as const;
    return [typeId, { ...rule, fields: { ...rule.fields, ...Object.fromEntries(marks) } }] as const;
  });
  return { ...role, rules: Object.fromEntries(rules) };
}

/** A rule of a live role that a change of another object can alter: one with a condition or links. */
const hasCondition = (rule: unknown): boolean =>
  typeof rule === 'object' && rule !== null && ('when' in rule || 'via' in rule);

/** The actions of a linked type whose rules a link rule asks (design 2.9; `BRANCH_ACTIONS`). */
const LINKED_ACTIONS = ['read', 'update'] as const;
/** Record types by the action whose rule there changes what a link to them gives. */
type LinkedTypes = Record<(typeof LINKED_ACTIONS)[number], Set<string>>;

/** The link fields that some rule follows with `action: 'update'`; any other asks `read` only. */
const asksUpdate = (rules: readonly unknown[]): Set<string> =>
  new Set(
    rules.flatMap((rule) => {
      const { via } = (rule ?? {}) as { via?: unknown };
      if (!Array.isArray(via)) return [];
      return (via as { field: string; action?: string }[]).flatMap((b) =>
        b.action === 'update' ? [b.field] : [],
      );
    }),
  );

/**
 * The records a rule of a linked type gives a link to it, as text: every one, those of its own
 * condition, or `null` for none. A rule with links of its own gives none: its condition holds
 * inside its branches only (`buildAccessPolicy`), and those are not followed, one step far.
 */
function givesLinks(rule: TypeRule[keyof TypeRule] | undefined): string | null {
  const { allow, when, via } = (rule ?? {}) as { allow?: unknown; when?: unknown; via?: unknown };
  if (allow !== true || via !== undefined) return null;
  return when === undefined ? 'every' : canonicalJson(when);
}

/**
 * The record types of which a role gives a link more or other records after the write than before:
 * whoever holds that role beside one that reads through a link to the type sees more by the other
 * role too. A role that nobody has yet (`unheld`) gives nobody anything;
 * `leftOut` names roles that are not asked.
 */
function loosenedTypes(
  before: EffectiveConfig,
  after: EffectiveConfig,
  unheld: ReadonlySet<string>,
  leftOut: ReadonlySet<string>,
): LinkedTypes {
  const arriving = new Set(arrivingRoleIds(before, after));
  const rulesBefore = new Map(
    before.objects.flatMap((o) =>
      o.kind === 'role' && !arriving.has(o.id) ? [[o.id, o.body.rules] as const] : [],
    ),
  );
  const types: LinkedTypes = { read: new Set(), update: new Set() };
  for (const o of after.objects) {
    if (o.kind !== 'role' || leftOut.has(o.id)) continue;
    if (arriving.has(o.id) && unheld.has(o.id)) continue;
    const had = rulesBefore.get(o.id) ?? {};
    for (const [typeId, rule] of Object.entries(o.body.rules)) {
      const old = Object.hasOwn(had, typeId) ? had[typeId] : undefined;
      for (const action of LINKED_ACTIONS) {
        const [was, now] = [givesLinks(old?.[action]), givesLinks(rule[action])];
        if (now !== null && was !== 'every' && was !== now) types[action].add(typeId);
      }
    }
  }
  return types;
}

/**
 * What the write changes beneath the conditions of the roles live in `after`: the fields whose
 * value it may change (`changedFieldValues`), and the links to a type of which some role reads or
 * updates the records by a condition on such a field, or gives other records than before
 * (`loosenedTypes`). A link rule follows the read rules of every role of its reader, and for a
 * branch that asks it the update rules, one step far (design 2.9). `null`: nothing any condition
 * depends on.
 */
function changedConditions(
  before: EffectiveConfig,
  after: EffectiveConfig,
  unheld: ReadonlySet<string>,
  schemas: { before: () => SchemaView; after: () => SchemaView },
  leftOut: ReadonlySet<string> = new Set(),
): ChangedConditions | null {
  const rules = after.objects.flatMap((o) =>
    o.kind === 'role' ? Object.entries(o.body.rules) : [],
  );
  // The action rules only: a tag or a named action may be called `when` or `via` as well.
  const actions = rules.flatMap(([, { read, create, update, delete: remove, actions: named }]) => [
    read,
    create,
    update,
    remove,
    ...Object.values(named ?? {}),
  ]);
  const conditioned = actions.some(hasCondition);
  // Most writes: no role has a condition, and neither schema is built for this.
  if (!conditioned) return null;
  const fields = changedFieldValues(schemas.before(), schemas.after());
  const types = loosenedTypes(before, after, unheld, leftOut);
  for (const [typeId, rule] of rules) {
    for (const action of LINKED_ACTIONS) {
      if (conditionNames(rule[action], fields)) types[action].add(typeId);
    }
  }
  if (fields.size === 0 && types.read.size === 0 && types.update.size === 0) return null;
  const updating = asksUpdate(actions);
  const links = new Set<string>();
  for (const type of schemas.after().types) {
    for (const f of type.fields) {
      if (f.targetTypeId === undefined) continue;
      const given =
        types.read.has(f.targetTypeId) || (types.update.has(f.targetTypeId) && updating.has(f.id));
      if (given || fields.has(f.id)) links.add(f.id);
    }
  }
  return { fields, links };
}

/**
 * Design part 12, 2.13 on publish and rollback. A role is **changed** when it is new, removed or
 * `roleDefChanged` (each side expanded with its own schema) says so. Refused is:
 *
 * - a changed role live in `after` whose `after` body, expanded with `after`'s schema, is not
 *   covered (`covers`) by the roles of `heldRoleIds` live in `before`, their `before` bodies
 *   expanded with a schema in which each field's tags are the union of its `before` and `after`
 *   tags: neither removing a tag nor adding one opens a field to the publisher that their own
 *   published tag rule hid;
 * - a changed role live in `before` whose `before` body the same roles do not cover, all of it as
 *   published (`before`'s schema): a lesser publisher can neither strip nor remove a greater role;
 * - a role live in `after`, changed or not, with an action whose condition depends on a field whose
 *   value the write changes (another formula or default, or other inputs of it), or that follows a
 *   link to a type of which some role gives other records than before, unless the publisher holds
 *   that action on the type without a condition (`coversChangedConditions`): the body reads the
 *   same and allows other records. Holding the role itself does not count here.
 *
 * A changed role of members that others hold (`heldByOthers`) is refused as well when the write gives
 * them, or takes from them, a rule over their own units, groups or colleagues that the publisher does
 * not hold without a condition (`coversPlacedChange`): as written it is the same rule, and for each of
 * them another one.
 *
 * A changed role that, with another role of its holders (`heldTogether`), shows a field on records
 * where the publisher does not see it is refused (`openedBeyond`), with the field in the issue when
 * the publisher sees it elsewhere.
 *
 * A body that is a portal role's is covered with `linked` (permissions.md §2.14): a link rule of it
 * is held only by an unconditional rule of the publisher.
 *
 * A condition of such a role that names a field hidden from the publisher is refused as well, unless
 * they hold it as written; hidden is what their roles hide and what the record store hides with it
 * (permissions.md §3.10), by the schema of either side.
 *
 * One issue per refused role, or one per field it opens, sorted by path.
 *
 * A record type the write itself creates (`newTypeIds`) holds no record of anyone else, and without
 * an exception nobody could publish a role on it, their own included: a held role that grants
 * `config.edit.data` counts as allowing the four actions on it (so `export`, which follows `read`,
 * and no other named action). A type stored in a table of its own never counts as new.
 */
export function roleDelegationIssues(input: RoleDelegationInput): RoleDelegationIssue[] {
  const before = effectiveOf(input.before);
  const after = effectiveOf(input.after);
  let beforeSchema: SchemaView | undefined;
  let afterSchema: SchemaView | undefined;
  const schemaBefore = () => {
    beforeSchema ??= toSchemaView(before);
    return beforeSchema;
  };
  const schemaAfter = () => {
    afterSchema ??= toSchemaView(after);
    return afterSchema;
  };
  const schemas = { before: schemaBefore, after: schemaAfter };

  const live = [
    ...new Set(
      [...before.objects, ...after.objects].filter((o) => o.kind === 'role').map((o) => o.id),
    ),
  ].sort(byCodeUnit);
  const changed = new Set(live.filter((id) => roleDefChanged(before, after, id, schemas)));
  const unheld = new Set(input.unheldRoleIds);
  const conditions = changedConditions(before, after, unheld, schemas);
  if (changed.size === 0 && conditions === null) return [];

  const { heldRoleIds } = input;
  /** A changed role that the publisher does not cover. */
  let exceeds: (id: string) => boolean = () => true;
  /** The fields that changed roles open beyond the publisher's rights on what such sets give. */
  let opens: (sets: readonly (readonly string[])[]) => OpenedField[] = () => [];
  /** Whether they may change what the write changes beneath the conditions of a role. */
  let mayChange = (target: RoleDef, beneath: ChangedConditions) =>
    coversChangedConditions([], target, beneath).ok;
  if (heldRoleIds !== null) {
    let union: SchemaView | undefined;
    const added = new Set(addedTypeIds(before, after));
    const created = (input.newTypeIds ?? []).filter((id) => added.has(id));
    const held: RoleDef[] = rolesOf(withNewTypes(before, heldRoleIds, created), heldRoleIds, () => {
      union ??= unionSchema(schemaBefore(), schemaAfter());
      return union;
    });
    const heldBefore: RoleDef[] = rolesOf(before, heldRoleIds, schemaBefore);
    const onBefore = (p: AccessPolicy) => [effectivePolicy(p, schemaBefore())];
    const onBoth = (p: AccessPolicy) => [...onBefore(p), effectivePolicy(p, schemaAfter())];
    const portalIn = (side: EffectiveConfig): Set<string> =>
      new Set(
        side.objects.flatMap((o) => (o.kind === 'role' && isPortalRole(o.body) ? [o.id] : [])),
      );
    const portalBefore = portalIn(before);
    const portalAfter = portalIn(after);
    const others = input.heldByOthers === undefined ? null : new Set(input.heldByOthers);
    const memberRole = (side: EffectiveConfig, schemaOf: () => SchemaView, id: string) =>
      side.objects.some((o) => o.id === id && o.kind === 'role' && isMemberRole(o.body))
        ? expandedRoleDef(side, id, schemaOf)
        : undefined;
    const placed = [before, after].some((side) =>
      side.objects.some(
        (o) => o.kind === 'role' && isMemberRole(o.body) && usesRoleVars(o.body.rules),
      ),
    );
    /** Whether its other holders get or lose records by where they are that the publisher has not. */
    const reachesFurther = (id: string): boolean => {
      if (!placed || (others !== null && !others.has(id))) return false;
      const was = memberRole(before, schemaBefore, id);
      const now = memberRole(after, schemaAfter, id);
      return !coversPlacedChange(held, was && withoutGone(was, schemaAfter()), now, true);
    };
    opens = (sets) => {
      // A field the write brings was shown by nobody before, and is kept from the publisher where
      // their own roles keep it back then: it may hold values of a time when it was live.
      const arriving = arrivingFields(schemaBefore(), schemaAfter());
      const actor = held.map((role) => {
        const then = expandedRoleDef(after, role.id, schemaAfter);
        return then ? withMarks(role, arriving, then) : role;
      });
      const judge = (audience: 'members' | 'portal') =>
        openedBeyond(actor, { linked: audience === 'portal', applied: onBoth });
      const judges = { members: judge('members'), portal: judge('portal') };
      const asRoles = (side: EffectiveConfig, schemaOf: () => SchemaView) => {
        const known = new Map<string, RoleDef[]>();
        return (audience: 'members' | 'portal', ids: readonly string[]): RoleDef[] =>
          ids.flatMap((id) => {
            if (roleAudienceIn(side, id) !== audience) return [];
            const roles =
              known.get(id) ??
              [expandedRoleDef(side, id, schemaOf) ?? []]
                .flat()
                .map((role) => withoutGone(role, schemaAfter()))
                .map((role) => (side === before ? withMarks(role, arriving) : role));
            known.set(id, roles);
            return roles;
          });
      };
      const [was, now] = [asRoles(before, schemaBefore), asRoles(after, schemaAfter)];
      return sets.flatMap((ids) =>
        (['members', 'portal'] as const).flatMap((audience) =>
          judges[audience](was(audience, ids), now(audience, ids), 'anywhere'),
        ),
      );
    };
    exceeds = (id) => {
      if (reachesFurther(id)) return true;
      const prior = expandedRoleDef(before, id, schemaBefore);
      const linkedBefore = { linked: portalBefore.has(id), applied: onBefore };
      if (prior !== undefined && !covers(heldBefore, prior, linkedBefore).ok) return true;
      const target = expandedRoleDef(after, id, schemaAfter);
      const linkedAfter = { linked: portalAfter.has(id), applied: onBoth };
      // The publisher's own members' role is not the portal role it becomes: holding it does not
      // cover it as such, so it is compared under another id.
      const becomes = portalAfter.has(id) && !portalBefore.has(id);
      const given = target && becomes ? { ...target, id: `${id} portal` } : target;
      return given !== undefined && !covers(held, given, linkedAfter).ok;
    };
    mayChange = (target, beneath) =>
      coversChangedConditions(held, target, beneath, { applied: onBoth }).ok;
  }
  const refused = new Set(live.filter((id) => changed.has(id) && exceeds(id)));
  // A refused role is what would open more to the roles that follow a link: it is named, and they
  // are not for its sake.
  const beneath =
    refused.size === 0 ? conditions : changedConditions(before, after, unheld, schemas, refused);
  if (beneath !== null) {
    for (const id of live) {
      if (refused.has(id)) continue;
      const target = expandedRoleDef(after, id, schemaAfter);
      if (target !== undefined && !mayChange(target, beneath)) refused.add(id);
    }
  }
  // A field is named once for each role that opens it, and not for one that is refused anyway.
  const opened = new Map<string, OpenedField>();
  const pairs = () => live.flatMap((a, i) => live.slice(i + 1).map((b) => [a, b]));
  const sets = input.heldTogether ?? pairs();
  for (const o of opens(sets.filter((ids) => ids.some((id) => changed.has(id))))) {
    if (!refused.has(o.roleId)) opened.set(`${o.roleId} ${o.fieldId}`, o);
  }
  const code = 'exceeds_own_rights' as const;
  return live.flatMap((id): RoleDelegationIssue[] => {
    const path = `objects.${id}`;
    if (refused.has(id)) return [{ path, code }];
    return [...opened.values()]
      .filter((o) => o.roleId === id)
      .sort((a, b) => byCodeUnit(a.fieldId ?? '', b.fieldId ?? ''))
      .map(({ fieldId }) => ({
        path,
        code,
        message: 'field_opened' as const,
        ...(fieldId === undefined ? {} : { fieldId }),
      }));
  });
}

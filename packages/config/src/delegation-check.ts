// The delegation rule on publish and rollback (design part 12, 2.13; Q12.40; configuration.md
// §7.14, §7.15): a publisher cannot make live a role wider than their own rights, through any
// order of draft operations or any change of a field's tags. Pure and browser-safe, so the role
// editor can show the same issues the server refuses with.
import {
  type ChangedConditions,
  conditionNames,
  covers,
  coversChangedConditions,
  grantsOf,
  type RoleDef,
  type TypeRule,
} from '@erp/permissions';
import {
  type AccessPolicy,
  changedFieldValues,
  effectivePolicy,
  type SchemaView,
} from '@erp/records/model';
import type { EffectiveConfig } from './contract.ts';
import { effectiveConfig, rolesOf, toSchemaView } from './format/stack.ts';
import { isPortalRole } from './portal.ts';
import { expandedRoleDef, type RoleSource, roleDefChanged } from './role-compare.ts';

/** A role of the write, before or after it, that the publisher does not cover, at `objects.<role id>`. */
export interface RoleDelegationIssue {
  path: string;
  code: 'exceeds_own_rights';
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

/** A rule of a live role that a change of another object can alter: one with a condition or links. */
const hasCondition = (rule: unknown): boolean =>
  typeof rule === 'object' && rule !== null && ('when' in rule || 'via' in rule);

/**
 * What the write changes beneath the conditions of the roles live in `after`: the fields whose
 * value it may change (`changedFieldValues`), and the links to a type of which some role reads
 * the records by a condition on such a field. A link rule follows the read rules of every role of
 * its reader, one step far (design 2.9). `null`: nothing any condition depends on.
 */
export function changedConditions(
  after: EffectiveConfig,
  schemas: { before: () => SchemaView; after: () => SchemaView },
): ChangedConditions | null {
  const rules = after.objects.flatMap((o) =>
    o.kind === 'role' ? Object.entries(o.body.rules) : [],
  );
  const conditioned = rules.some(([, rule]) =>
    [...Object.values(rule), ...Object.values(rule.actions ?? {})].some(hasCondition),
  );
  // Most writes: no role has a condition, and neither schema is built for this.
  if (!conditioned) return null;
  const fields = changedFieldValues(schemas.before(), schemas.after());
  if (fields.size === 0) return null;
  const types = new Set(
    rules.flatMap(([typeId, rule]) => (conditionNames(rule.read, fields) ? [typeId] : [])),
  );
  const links = new Set<string>();
  for (const type of schemas.after().types) {
    for (const f of type.fields) {
      if (f.targetTypeId === undefined) continue;
      if (types.has(f.targetTypeId) || fields.has(f.id)) links.add(f.id);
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
 *   value the write changes (another formula, or other inputs of it), unless the publisher holds
 *   that action on the type without a condition (`coversChangedConditions`): the body reads the
 *   same and allows other records. Holding the role itself does not count here.
 *
 * A body that is a portal role's is covered with `linked` (permissions.md §2.14): a link rule of it
 * is held only by an unconditional rule of the publisher.
 *
 * A condition of such a role that names a field hidden from the publisher is refused as well, unless
 * they hold it as written; hidden is what their roles hide and what the record store hides with it
 * (permissions.md §3.10), by the schema of either side.
 *
 * One issue per refused role, sorted by path.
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
  const beneath = changedConditions(after, schemas);
  if (changed.size === 0 && beneath === null) return [];

  const { heldRoleIds } = input;
  let refused: (id: string) => boolean;
  if (heldRoleIds === null) {
    refused = (id) => {
      const target = expandedRoleDef(after, id, schemaAfter);
      return (
        changed.has(id) ||
        (beneath !== null &&
          target !== undefined &&
          !coversChangedConditions([], target, beneath).ok)
      );
    };
  } else {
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
    refused = (id) => {
      const target = expandedRoleDef(after, id, schemaAfter);
      if (changed.has(id)) {
        const prior = expandedRoleDef(before, id, schemaBefore);
        const linkedBefore = { linked: portalBefore.has(id), applied: onBefore };
        if (prior !== undefined && !covers(heldBefore, prior, linkedBefore).ok) return true;
        const linkedAfter = { linked: portalAfter.has(id), applied: onBoth };
        if (target !== undefined && !covers(held, target, linkedAfter).ok) return true;
      }
      return (
        beneath !== null &&
        target !== undefined &&
        !coversChangedConditions(held, target, beneath, { applied: onBoth }).ok
      );
    };
  }
  return live
    .filter(refused)
    .map((id) => ({ path: `objects.${id}`, code: 'exceeds_own_rights' as const }));
}

/** What an install asks of the roles in somebody's hands. */
export interface InstallRoleInput {
  /** The roles the acting person holds; `null`: nobody's rights count, so every changed role is named. */
  heldRoleIds: readonly string[] | null;
  /** The roles that are in somebody's hands, wherever that is (`assignedRolesOf` of `@erp/server`). */
  assignedRoleIds: readonly string[];
}

/**
 * The roles in somebody's hands that a change of the layers makes give more than the acting person may
 * give (design part 48, D5): `roleDelegationIssues`, asked about a version in which stands only what
 * this change puts into those hands. So `after` is taken
 *
 * - without a role that was not live before: whoever gives it is judged then;
 * - with a role that nobody has as it was in `before`, for the same reason. It is never among the
 *   answers either, also when the new schema reads its unchanged body in another way;
 * - without the rules of the remaining roles for a record type that `before` does not have, one stored
 *   in a table of its own included: the change brings the type itself, and no record of it is anybody's.
 *
 * Judges nothing itself.
 */
export function installRoleIssues(
  before: RoleSource,
  after: RoleSource,
  { heldRoleIds, assignedRoleIds }: InstallRoleInput,
): RoleDelegationIssue[] {
  const was = effectiveOf(before);
  const now = effectiveOf(after);
  const assigned = new Set(assignedRoleIds);
  const rolesBefore = new Map(was.objects.flatMap((o) => (o.kind === 'role' ? [[o.id, o]] : [])));
  const typesBefore = new Set(was.objects.flatMap((o) => (o.kind === 'record_type' ? [o.id] : [])));
  const rolesAfter = new Set<string>();
  const objects = now.objects.flatMap((o): EffectiveConfig['objects'] => {
    if (o.kind !== 'role') return [o];
    rolesAfter.add(o.id);
    const prior = rolesBefore.get(o.id);
    if (prior === undefined) return [];
    if (!assigned.has(o.id)) return [prior];
    const rules = Object.entries(o.body.rules).filter(([typeId]) => typesBefore.has(typeId));
    return [{ ...o, body: { ...o.body, rules: Object.fromEntries(rules) } }];
  });
  for (const [id, prior] of rolesBefore) {
    if (!rolesAfter.has(id) && !assigned.has(id)) objects.push(prior);
  }
  const inHands = new Set([...assigned].map((id) => `objects.${id}`));
  return roleDelegationIssues({ before: was, after: { ...now, objects }, heldRoleIds }).filter(
    ({ path }) => inHands.has(path),
  );
}

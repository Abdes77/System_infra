// The delegation rule on publish and rollback (design part 12, 2.13; Q12.40; configuration.md
// §7.14, §7.15): a publisher cannot make live a role wider than their own rights, through any
// order of draft operations or any change of a field's tags. Pure and browser-safe, so the role
// editor can show the same issues the server refuses with.
import { covers, grantsOf, type RoleDef, type TypeRule } from '@erp/permissions';
import type { SchemaView } from '@erp/records/model';
import type { EffectiveConfig } from './contract.ts';
import { effectiveConfig, rolesOf, toSchemaView } from './format/stack.ts';
import { expandedRoleDef, type RoleSource, roleDefChanged } from './role-compare.ts';

/** A role of the write that the publisher does not cover, named at `objects.<role id>`. */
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
   * stands behind the write (neither a user nor staff), so every changed role is refused.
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

/**
 * The held roles in their `before` bodies as a write that creates the record types `typeIds`
 * judges them (`withNewTypes`), their tag rules expanded with the schema of `schemaOf`. The publish
 * check and the policy of a `full` preview (configuration.md §8.3) both take them from here.
 */
export function heldRolesWithNewTypes(
  before: EffectiveConfig,
  held: readonly string[],
  typeIds: readonly string[],
  schemaOf: () => SchemaView,
): RoleDef[] {
  return rolesOf(withNewTypes(before, held, typeIds), held, schemaOf);
}

/**
 * Design part 12, 2.13 on publish and rollback. A live role of `after` is **changed** when it is
 * new or `roleDefChanged` (each side expanded with its own schema) says so; a role live only in
 * `before` (removed) is not checked here. Each changed role, its `after` body expanded with
 * `after`'s schema, must be covered (`covers`) by the roles of `heldRoleIds` live in `before`,
 * their `before` bodies expanded with a schema in which each field's tags are the union of its
 * `before` and `after` tags: neither removing a tag nor adding one opens a field to the publisher
 * that their own published tag rule hid. One issue per uncovered role, sorted by path.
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

  const liveAfter = [
    ...new Set(after.objects.filter((o) => o.kind === 'role').map((o) => o.id)),
  ].sort(byCodeUnit);
  const changed = liveAfter.filter((id) => roleDefChanged(before, after, id, schemas));
  if (changed.length === 0) return [];

  let actorRoles: RoleDef[] | null = null;
  if (input.heldRoleIds !== null) {
    let union: SchemaView | undefined;
    const added = new Set(addedTypeIds(before, after));
    const created = (input.newTypeIds ?? []).filter((id) => added.has(id));
    actorRoles = heldRolesWithNewTypes(before, input.heldRoleIds, created, () => {
      union ??= unionSchema(schemaBefore(), schemaAfter());
      return union;
    });
  }
  const held = actorRoles;
  return changed
    .filter((id) => {
      if (held === null) return true;
      const target = expandedRoleDef(after, id, schemaAfter);
      return target === undefined || !covers(held, target).ok;
    })
    .map((id) => ({ path: `objects.${id}`, code: 'exceeds_own_rights' as const }));
}

// Tag rules (docs/contracts/permissions.md §1.3, §1.4; design part 12, 2.12): a role may hide or
// lock every field with a tag at once. `expandTagRules` turns the tag rules into ordinary `fields`
// entries with the schema of the same stack, before `buildAccessPolicy`. Pure: no I/O, no clock,
// the arguments are not changed. Safe for the browser.
import type { SchemaView } from '@erp/records/model';
import type { FieldAccess, RoleDef, TypeRule } from './contract.ts';

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** A member that is present: own, and not `undefined` (JSON has no `undefined`). */
const has = (x: unknown, key: string): boolean =>
  isObject(x) && Object.hasOwn(x, key) && x[key] !== undefined;

/** Sets an own member, even one named `__proto__` (a plain assignment would set the prototype). */
const setOwn = (x: Record<string, unknown>, key: string, value: unknown): void => {
  Object.defineProperty(x, key, { value, enumerable: true, writable: true, configurable: true });
};

/** How strict an access is: `hidden` over `readonly` over no entry (or an unknown value). */
const strictness = (access: unknown): number =>
  access === 'hidden' ? 2 : access === 'readonly' ? 1 : 0;

/**
 * A well-formed tag map: a plain object whose every own value is `hidden` or `readonly`. `null`
 * for anything else, which the expansion keeps as it is, so the role stays unexpanded and fails
 * closed (§1.4): which fields a malformed map would hide cannot be known.
 */
function tagMap(x: unknown): Map<string, FieldAccess> | null {
  if (!isObject(x) || Array.isArray(x)) return null;
  const out = new Map<string, FieldAccess>();
  for (const [tag, access] of Object.entries(x)) {
    if (access !== 'hidden' && access !== 'readonly') return null;
    out.set(tag, access);
  }
  return out;
}

/**
 * The role still carries a tag rule (`tagRules`, or `tags` on a type rule): `buildAccessPolicy`
 * gives nothing for it (§1.4) and `coverIssues` never counts it covered (§2.12).
 */
export function hasUnexpandedTags(role: RoleDef): boolean {
  if (has(role, 'tagRules')) return true;
  const rules: unknown = role.rules;
  if (!isObject(rules)) return false;
  return Object.values(rules).some((rule) => has(rule, 'tags'));
}

/** The type rule with its tags expanded over `fields` (a field id → its effective tags). */
function expandRule(
  rule: Record<string, unknown>,
  roleTags: Map<string, FieldAccess>,
  fields: ReadonlyMap<string, readonly string[]> | undefined,
): Record<string, unknown> {
  const ruleTags = has(rule, 'tags') ? tagMap(rule.tags) : new Map<string, FieldAccess>();
  if (ruleTags === null) return rule; // malformed: kept, so the rule allows nothing (§1.4)
  const { tags: _tags, ...rest } = rule;
  if (fields === undefined || (roleTags.size === 0 && ruleTags.size === 0)) return rest;

  const explicit: unknown = rule.fields;
  const entries: Record<string, unknown> =
    isObject(explicit) && !Array.isArray(explicit) ? { ...explicit } : {};
  let changed = false;
  for (const [fieldId, tags] of fields) {
    let access: unknown = Object.hasOwn(entries, fieldId) ? entries[fieldId] : undefined;
    for (const tag of tags) {
      for (const map of [roleTags, ruleTags]) {
        const byTag = map.get(tag);
        if (byTag !== undefined && strictness(byTag) > strictness(access)) access = byTag;
      }
    }
    if (access !== undefined && (!Object.hasOwn(entries, fieldId) || entries[fieldId] !== access)) {
      setOwn(entries, fieldId, access);
      changed = true;
    }
  }
  return changed ? { ...rest, fields: entries } : rest;
}

/**
 * permissions.md §1.4 (design part 12, 2.12). Each role with its tag rules turned into `fields`
 * entries: for each type of its `rules` that `schema` has, every field of that type whose `tags`
 * (the effective tags of `toSchemaView`, so a computed field carries the union of what its formula
 * reads) holds a tag of the role's `tagRules` or of the type rule's `tags` gets an entry; within the
 * role the stricter of the explicit entry and every tag entry wins (`hidden` over `readonly`). The
 * result has no `tagRules` and no `TypeRule.tags`. An unknown tag, a type the schema lacks, or a
 * field of another type changes nothing. A malformed tag map (not a plain object, or a value other
 * than `hidden` and `readonly`) is kept as it is, so the role stays unexpanded and fails closed.
 * Pure: the arguments are not changed, and equal input gives deep-equal output.
 */
export function expandTagRules(roles: readonly RoleDef[], schema: SchemaView): RoleDef[] {
  // The effective tags per type and field, read once for every role. A type or field id that
  // occurs twice gets the union of their tags: whichever definition a reader takes, its tagged
  // fields are covered (stricter, fail closed).
  const byType = new Map<string, Map<string, readonly string[]>>();
  for (const type of isObject(schema) && Array.isArray(schema.types) ? schema.types : []) {
    if (!isObject(type) || typeof type.id !== 'string' || !Array.isArray(type.fields)) continue;
    const fields = byType.get(type.id) ?? new Map<string, readonly string[]>();
    for (const field of type.fields) {
      if (!isObject(field) || typeof field.id !== 'string' || !Array.isArray(field.tags)) continue;
      const tags = field.tags.filter((t): t is string => typeof t === 'string');
      if (tags.length > 0)
        fields.set(field.id, [...new Set([...(fields.get(field.id) ?? []), ...tags])]);
    }
    byType.set(type.id, fields);
  }

  return roles.map((given) => {
    const role = structuredClone(given) as RoleDef & Record<string, unknown>;
    const roleTags = has(role, 'tagRules') ? tagMap(role.tagRules) : new Map<string, FieldAccess>();
    if (roleTags === null) return role; // malformed: kept, so the role gives nothing (§1.4)
    const { tagRules: _tagRules, ...rest } = role;
    const rules: unknown = rest.rules;
    if (!isObject(rules)) return rest as RoleDef;
    const expanded: Record<string, TypeRule> = Object.fromEntries(
      Object.entries(rules).map(([typeId, rule]) => [
        typeId,
        (isObject(rule) ? expandRule(rule, roleTags, byType.get(typeId)) : rule) as TypeRule,
      ]),
    );
    return { ...rest, rules: expanded } as RoleDef;
  });
}

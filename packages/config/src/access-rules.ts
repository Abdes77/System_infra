// The part of an object body that needs the feature `access.rules` (design part 12, 4.1): role
// conditions that name a role variable, link rules (`via`) and fields of type `orgUnit` with their
// option `orgUnitDefault`. The builder's `draftApply` compares these units of a body with those of
// the object before the call, as it does for `roleAppUnits`; the store applies what is published
// whatever the key. `accessTagUnits` is the same for the feature `access.tags` (part 12, 2.12): the
// tags of a field and the tag rules of a role. Pure and browser-safe; both read any value, also one
// that is not a valid body.
import { RULE_ACTIONS, usesRoleVars } from '@erp/permissions';

/**
 * What of a body `access.rules` governs, in a form two bodies are compared by (deep equality,
 * whatever the order of the members):
 * - `role`: `{ rules }`, one `[type id, action, rule]` triple per action rule (a named action as `actions.<key>`) whose `when` names a
 *   role variable or that has a `via` member, the rule as the body has it, the triples sorted;
 * - `field`: `{ type: 'orgUnit' }` for a field of that type, and `orgUnitDefault` as the body has it;
 * - every other kind (and no body): `{}`.
 */
export type AccessRuleUnits =
  | { rules: [typeId: string, action: string, rule: unknown][] }
  | { type?: 'orgUnit'; orgUnitDefault?: unknown }
  | Record<string, never>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(o, key) ? o[key] : undefined;

/** Whether an action rule uses what `access.rules` governs: a role variable or a `via` member. */
function governed(rule: unknown): boolean {
  if (!isObject(rule)) return false;
  return own(rule, 'via') !== undefined || usesRoleVars(own(rule, 'when'));
}

/** The units of a body of `kind` that need `access.rules`; `{}` for a kind without any. */
export function accessRuleUnits(kind: string, body: unknown): AccessRuleUnits {
  switch (kind) {
    case 'role': {
      const out: [string, string, unknown][] = [];
      const rules = isObject(body) ? own(body, 'rules') : undefined;
      if (isObject(rules)) {
        for (const typeId of Object.keys(rules).sort()) {
          const rule = rules[typeId];
          if (!isObject(rule)) continue;
          for (const action of RULE_ACTIONS) {
            const r = own(rule, action);
            if (governed(r)) out.push([typeId, action, r]);
          }
          // Named actions (design part 12, 2.14) are governed as the four, as `actions.<key>`.
          const named = own(rule, 'actions');
          if (isObject(named)) {
            for (const key of Object.keys(named).sort()) {
              const r = own(named, key);
              if (governed(r)) out.push([typeId, `actions.${key}`, r]);
            }
          }
        }
      }
      return { rules: out };
    }
    case 'field': {
      const units: { type?: 'orgUnit'; orgUnitDefault?: unknown } = {};
      if (isObject(body)) {
        if (own(body, 'type') === 'orgUnit') units.type = 'orgUnit';
        const def = own(body, 'orgUnitDefault');
        if (def !== undefined) units.orgUnitDefault = def;
      }
      return units;
    }
    default:
      return {};
  }
}

/**
 * What of a body `access.tags` governs, compared by deep equality as `AccessRuleUnits` are:
 * - `field`: `{ tags }`, sorted, for their order means nothing; `{}` for a field without any;
 * - `role`: `tagRules` as the body has them (absent without any), and in `types` one
 *   `[type id, tags]` pair per type rule that has tag rules, sorted by type id;
 * - every other kind: `{}`.
 * An empty list or map holds no tag and no rule, so it counts as absent. A value of another shape
 * is given as it is: it is a change, and the store refuses it.
 */
export type AccessTagUnits =
  | { tags: unknown }
  | { tagRules?: unknown; types: [typeId: string, tags: unknown][] }
  | Record<string, never>;

/** A list or map without an entry. */
const isEmpty = (v: unknown): boolean =>
  Array.isArray(v) ? v.length === 0 : isObject(v) && Object.keys(v).length === 0;

/** The units of a body of `kind` that need `access.tags`; `{}` for a kind without any. */
export function accessTagUnits(kind: string, body: unknown): AccessTagUnits {
  /** The member `key` of `o` unless it is absent or empty. */
  const held = (o: unknown, key: string): unknown => {
    const v = isObject(o) ? own(o, key) : undefined;
    return isEmpty(v) ? undefined : v;
  };
  switch (kind) {
    case 'field': {
      const tags = held(body, 'tags');
      if (tags === undefined) return {};
      return { tags: Array.isArray(tags) ? [...tags].sort() : tags };
    }
    case 'role': {
      const types: [string, unknown][] = [];
      const rules = isObject(body) ? own(body, 'rules') : undefined;
      if (isObject(rules)) {
        for (const typeId of Object.keys(rules).sort()) {
          const tags = held(rules[typeId], 'tags');
          if (tags !== undefined) types.push([typeId, tags]);
        }
      }
      const tagRules = held(body, 'tagRules');
      return tagRules === undefined ? { types } : { tagRules, types };
    }
    default:
      return {};
  }
}

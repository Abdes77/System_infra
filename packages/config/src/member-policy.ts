// The configuration a member is shown names only what the member's own access policy shows
// (configuration.md §5.5, §5.8). `resolveConfig` works from the roles alone, so its result can be
// shared by everyone who holds them; the policy the record store applies is built with the member's
// attributes too (units, groups), and a condition it refuses for them (more ids than a condition
// may hold) takes the role out of that policy, and with it every field only that role shows.
import { namedRule, RULE_ACTIONS } from '@erp/permissions';
import type { AccessPolicy, TypePolicy } from '@erp/records/model';

/** What a policy opens, as text: its types, allowed actions and field lists, no condition. */
export function policyShape(policy: AccessPolicy): string {
  return JSON.stringify(
    Object.entries(policy.types).map(([id, type]) => [
      id,
      RULE_ACTIONS.map((action) => type[action].allow),
      Object.keys(type.actions ?? {}).map((key) => [key, namedRule(type, key).allow]),
      type.hidden,
      type.readonly,
    ]),
  );
}

/**
 * `policy` (made from the roles alone) without what `member` (made for one user from the same
 * roles) does not open. The conditions stay those of `policy`: a member's own hold the ids of
 * their units and groups, which are never sent.
 */
export function withinMember(policy: AccessPolicy, member: AccessPolicy): AccessPolicy {
  const types: Record<string, TypePolicy> = {};
  for (const [id, type] of Object.entries(policy.types)) {
    const own = Object.hasOwn(member.types, id) ? member.types[id] : undefined;
    if (own === undefined) continue;
    const kept: TypePolicy = { ...type, hidden: [...own.hidden], readonly: [...own.readonly] };
    for (const action of RULE_ACTIONS) if (!own[action].allow) kept[action] = { allow: false };
    if (type.actions !== undefined) {
      kept.actions = Object.fromEntries(
        Object.entries(type.actions).map(([key, rule]) => [
          key,
          namedRule(own, key).allow ? rule : { allow: false },
        ]),
      );
    }
    types[id] = kept;
  }
  return { types };
}

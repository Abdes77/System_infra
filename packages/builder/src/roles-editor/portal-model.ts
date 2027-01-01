// What a role for the customers of the portal reaches (design part 20, 2.9 to 2.11): how the rule of
// an action reads as a choice, and the rule each choice writes. Pure. Everything else of a role's
// rules stays exactly as it is (`withRule` of `reach.ts`), refusals written out included.
import type { LiveObject, LocalizedText, RoleBody } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { OWN_RECORDS, type RoleRules, type RuleAction, type TypeRule } from './model.ts';
import { withRule } from './reach.ts';

/** The feature that lets a tenant have a customer portal, and roles for its people. */
export const PORTAL_FEATURE = 'portal';
/** The feature that lets every role use links and the variables of a role condition. */
const ACCESS_RULES_FEATURE = 'access.rules';

/** The most links of one rule (permissions.md §1.3). */
export const LINKS_MAX = 20;

/**
 * "Their own record" (permissions.md §1.5): the record the portal user stands for. `Expr` does not
 * know the role variables, which a role's condition may name beside its own.
 */
export const PORTAL_RECORD = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
} as unknown as Expr;

/** The choices of an action, in the order the editor lists them. */
export const REACHES = ['none', 'record', 'linked', 'own', 'all', 'condition'] as const;
export type Reach = (typeof REACHES)[number];

type ActionRule = TypeRule[RuleAction];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the server lets a portal role of this tenant use "their own record" and links. */
export const mayLink = (features: readonly string[]): boolean =>
  features.includes(PORTAL_FEATURE) || features.includes(ACCESS_RULES_FEATURE);

/** Links that are fields and nothing more: `action`, even `read`, is not what the choice writes. */
const plainLinks = (via: NonNullable<NonNullable<ActionRule>['via']>): boolean =>
  via.every((entry) => same(Object.keys(entry), ['field'])) &&
  new Set(via.map((entry) => entry.field)).size === via.length;

const RULE_MEMBERS: ReadonlySet<string> = new Set(['allow', 'when', 'via']);
/** Whether a rule holds a member nothing here knows: what it means cannot be said. */
export const holdsMore = (rule: ActionRule): boolean =>
  Object.keys(rule ?? {}).some((member) => !RULE_MEMBERS.has(member));

/** The choice a rule stands for; `condition` for whatever no other choice would write as it is. */
export function reachOf(rule: ActionRule): Reach {
  if (rule?.allow !== true) return 'none';
  if (holdsMore(rule)) return 'condition';
  if (rule.via !== undefined) {
    return rule.when === undefined && plainLinks(rule.via) ? 'linked' : 'condition';
  }
  if (rule.when === undefined) return 'all';
  if (same(rule.when, PORTAL_RECORD)) return 'record';
  return same(rule.when, OWN_RECORDS) ? 'own' : 'condition';
}

/**
 * The rule of one action replaced; `undefined` allows nothing. A stored rule that allows nothing
 * already (`allow: false`) then stays as it is.
 */
function withAction(
  rules: RoleRules,
  typeId: string,
  action: RuleAction,
  next: ActionRule,
): RoleRules {
  if (next !== undefined) return withRule(rules, typeId, action, { set: next });
  const nothing = reachOf(rules[typeId]?.[action]) === 'none';
  return nothing ? rules : withRule(rules, typeId, action, { remove: true });
}

/**
 * The rules after a choice. `linked` without a field and `condition` allow nothing: a rule without
 * its link or its condition would be "every record".
 */
export function setReach(
  rules: RoleRules,
  typeId: string,
  action: RuleAction,
  reach: Reach,
  fields: readonly string[] = [],
): RoleRules {
  const written: Record<Reach, ActionRule> = {
    none: undefined,
    record: { allow: true, when: PORTAL_RECORD },
    linked:
      fields.length > 0 ? { allow: true, via: fields.map((field) => ({ field })) } : undefined,
    own: { allow: true, when: OWN_RECORDS },
    all: { allow: true },
    condition: undefined,
  };
  return withAction(rules, typeId, action, written[reach]);
}

/**
 * The rules with another condition for an action; the links and every other member of a rule that
 * allows something are kept. A rule left without a condition and without links allows nothing.
 */
export function setReachWhen(
  rules: RoleRules,
  typeId: string,
  action: RuleAction,
  when: Expr | undefined,
): RoleRules {
  const stored = rules[typeId]?.[action];
  const { when: _old, ...rest } = stored?.allow === true ? stored : { allow: true };
  if (when === undefined && !('via' in rest && rest.via !== undefined)) {
    return withAction(rules, typeId, action, undefined);
  }
  const next = when === undefined ? rest : { ...rest, when };
  return withAction(rules, typeId, action, next as ActionRule);
}

/** A field a rule can be linked through, and the record type it leads to. */
export interface LinkField {
  id: string;
  key: string;
  name: LocalizedText;
  target: { id: string; name: LocalizedText };
}

/** The reference fields of a type that lead to a record type of the draft, in the type's order. */
export function linkFieldsOf(objects: readonly LiveObject[], typeId: string): LinkField[] {
  const types = new Map(
    objects.flatMap((o) => (o.kind === 'record_type' ? [[o.id, o.body.pluralName] as const] : [])),
  );
  return objects
    .flatMap((o) => (o.kind === 'field' && o.body.typeId === typeId ? [o] : []))
    .sort((a, b) => a.body.order - b.body.order || (a.id < b.id ? -1 : 1))
    .flatMap(({ id, key, body }) => {
      const name = body.targetTypeId === undefined ? undefined : types.get(body.targetTypeId);
      if (body.type !== 'reference' && body.type !== 'multiReference') return [];
      if (body.targetTypeId === undefined || name === undefined) return [];
      return [{ id, key, name: body.name, target: { id: body.targetTypeId, name } }];
    });
}

/**
 * Whether a link to this type opens anything through this role: the linked record has to be read,
 * and a link is followed one step only, so not through a rule that has links itself (§3.2).
 */
export function linkOpens(rules: RoleRules, targetTypeId: string): boolean {
  const read = rules[targetTypeId]?.read;
  return read?.allow === true && read.via === undefined;
}

/** The role without any permission of members. */
export const withoutGrants = (body: RoleBody): RoleBody => ({ ...body, grants: {} });

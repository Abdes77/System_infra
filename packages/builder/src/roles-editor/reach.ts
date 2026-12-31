// A stored rule of one action as the reach the role editor shows, and back (TUI02S07a). Every
// stored rule comes back as it was: what no reach stands for is kept whole. Pure. The format is
// that of docs/contracts/permissions.md §1.3 to §1.5.
import type { Expr } from '@erp/records/expr';
import { roleVariables, same, toLines } from '../condition/model.ts';
import type { ConditionField } from '../condition/types.ts';
import { OWN_RECORDS, type RoleRules, type TypeRule, withTypeRule } from './model.ts';

export type Reach =
  /** Nothing; `stored`: the stored rule that allows nothing, kept as it is. */
  | { kind: 'none'; stored?: unknown }
  | { kind: 'all' }
  | { kind: 'own' }
  | { kind: 'colleagues' }
  | { kind: 'units'; fieldId: string; below: boolean }
  /** Links that name a field and nothing else. */
  | { kind: 'linked'; fieldIds: string[] }
  | { kind: 'condition'; when: Expr }
  /** `when` with `via`, a link with an `action`, or what the lines cannot show. */
  | { kind: 'kept'; rule: unknown }
  /** No entry of the named action `export`: it reaches what reading reaches. */
  | { kind: 'asRead' };
export type RuleChange = { set: unknown } | { remove: true };

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const RULE_MEMBERS: ReadonlySet<string> = new Set(['allow', 'when', 'via']);
/** What a role condition may name; the words of the variables do not matter here. */
const VARIABLES = roleVariables((key) => key);

/** `<field> in [<list variable>]`. */
const inList = (field: string, name: string): Json => ({
  v: 1,
  root: { op: 'in', left: { field }, right: [{ var: name }] },
});
const COLLEAGUES = inList('ownerId', 'user.colleagues');
const unitsWhen = (fieldId: string, below: boolean): Json =>
  inList(fieldId, below ? 'user.orgUnitsBelow' : 'user.orgUnits');

/**
 * The fields of a well-formed `via` whose entries name a field and nothing else; `undefined` for
 * any other. An entry with an `action` (`update`: only when the holder may change the linked
 * record) has no place in a list of fields: without its action the rule would be wider.
 */
function linkedFields(via: unknown): string[] | undefined {
  if (!Array.isArray(via) || via.length === 0) return undefined;
  const ids = via.flatMap((entry) =>
    isObject(entry) && Object.keys(entry).length === 1 && typeof entry.field === 'string'
      ? [entry.field]
      : [],
  );
  return ids.length === via.length ? ids : undefined;
}

/**
 * What a stored rule reaches. `absentMeans`: what no rule at all means, `read` for the named
 * action `export` (permissions.md §2.2) and `none` for every other action.
 */
export function reachOf(
  rule: unknown,
  fields: readonly ConditionField[],
  absentMeans: 'none' | 'read',
): Reach {
  if (rule === undefined) return absentMeans === 'read' ? { kind: 'asRead' } : { kind: 'none' };
  if (isObject(rule) && rule.allow === false) return { kind: 'none', stored: rule };
  const kept: Reach = { kind: 'kept', rule };
  if (!isObject(rule) || rule.allow !== true) return kept;
  if (Object.keys(rule).some((member) => !RULE_MEMBERS.has(member))) return kept;
  const { when, via } = rule;
  if (via !== undefined) {
    const fieldIds = when === undefined ? linkedFields(via) : undefined;
    return fieldIds ? { kind: 'linked', fieldIds } : kept;
  }
  if (when === undefined) return { kind: 'all' };
  if (same(when, OWN_RECORDS)) return { kind: 'own' };
  if (same(when, COLLEAGUES)) return { kind: 'colleagues' };
  for (const field of fields) {
    if (field.type !== 'orgUnit') continue;
    for (const below of [false, true]) {
      if (same(when, unitsWhen(field.id, below))) {
        return { kind: 'units', fieldId: field.id, below };
      }
    }
  }
  return toLines(when, fields, VARIABLES) ? { kind: 'condition', when: when as Expr } : kept;
}

/**
 * The rule a reach stands for, or that there is none. For `export` "not allowed" is always
 * written: without an entry the action reaches what reading reaches, which is wider.
 */
export function ruleOf(reach: Reach, absentMeans: 'none' | 'read'): RuleChange {
  switch (reach.kind) {
    case 'none':
      if (reach.stored !== undefined) return { set: reach.stored };
      return absentMeans === 'read' ? { set: { allow: false } } : { remove: true };
    case 'asRead':
      return { remove: true };
    case 'all':
      return { set: { allow: true } };
    case 'own':
      return { set: { allow: true, when: OWN_RECORDS } };
    case 'colleagues':
      return { set: { allow: true, when: COLLEAGUES } };
    case 'units':
      return { set: { allow: true, when: unitsWhen(reach.fieldId, reach.below) } };
    // No field at all stays an empty list, which the draft refuses: it never becomes "every record".
    case 'linked':
      return { set: { allow: true, via: reach.fieldIds.map((field) => ({ field })) } };
    case 'condition':
      return { set: { allow: true, when: reach.when } };
    case 'kept':
      return { set: reach.rule };
  }
}

const NAMED = 'actions.';
const own = (map: unknown, key: string): unknown =>
  isObject(map) && Object.hasOwn(map, key) ? map[key] : undefined;

/** The stored rule of an action: one of the four, or `actions.<key>` for a named one. */
export function ruleAt(rules: RoleRules, typeId: string, action: string): unknown {
  const type = own(rules, typeId);
  return action.startsWith(NAMED)
    ? own(own(type, 'actions'), action.slice(NAMED.length))
    : own(type, action);
}

/**
 * Whether these two stored rules of one role leave it no PDF: a rule with links is joined with no
 * other conditional rule (permissions.md §2.13, fail closed), while a list follows both. Another
 * role of the same person may still give one.
 */
export function closesPdf(read: unknown, exporting: unknown): boolean {
  const isLimited = (rule: unknown): rule is Json =>
    isObject(rule) && rule.allow === true && (rule.when !== undefined || rule.via !== undefined);
  if (!isLimited(read) || !isLimited(exporting) || same(read, exporting)) return false;
  return read.via !== undefined || exporting.via !== undefined;
}

/** `map` with one member set or taken out; every other one stays as it is, in its place. */
function withMember(map: Json, key: string, change: RuleChange): Json {
  if ('set' in change) return { ...map, [key]: change.set };
  const { [key]: _old, ...rest } = map;
  return rest;
}

/**
 * The rules with one action changed; every other member of the type rule stays as it is. A map of
 * named actions, or a type rule, that the removal leaves empty goes with it.
 */
export function withRule(
  rules: RoleRules,
  typeId: string,
  action: string,
  change: RuleChange,
): RoleRules {
  if ('remove' in change && ruleAt(rules, typeId, action) === undefined) return rules;
  const type = (own(rules, typeId) ?? {}) as Json;
  if (!action.startsWith(NAMED)) {
    return withTypeRule(rules, typeId, withMember(type, action, change) as TypeRule);
  }
  const named = withMember(
    (own(type, 'actions') ?? {}) as Json,
    action.slice(NAMED.length),
    change,
  );
  const next = withMember(
    type,
    'actions',
    Object.keys(named).length > 0 ? { set: named } : { remove: true },
  );
  return withTypeRule(rules, typeId, next as TypeRule);
}

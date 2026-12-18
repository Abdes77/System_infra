// The policy of a service role and what "holds all of a role" means (docs/contracts/permissions.md
// §2.11, §2.12; design part 8, 2.25, 2.27). Pure: no I/O, no clock, the arguments are not changed.
// Safe for the browser.
import { type Expr, type ExprNode, parseExpr } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, TypePolicy } from '@erp/records/model';
import {
  GRANT_KEYS,
  type GrantKey,
  type Grants,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  type TypeRule,
} from './contract.ts';
import { buildAccessPolicy, grantsOf } from './policy.ts';
import { hasUnexpandedTags } from './tags.ts';
import { parseRoleCondition, ROLE_VARIABLES, usesRoleVars } from './vars.ts';

/**
 * The user id both functions build a policy for. Only "somebody is signed in" matters: the
 * conditions that could name this id are rewritten before (§2.11) or compared as they are (§2.12).
 */
const FIXED_USER_ID = '00000000-0000-7000-8000-000000000000';

/** A condition no record meets: every record has an id. */
const NEVER: ExprNode = { op: 'empty', arg: { field: 'id' } };

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
/** The names a run as a role has no value for: `user.id` and the five role variables. */
const USER_VARS: ReadonlySet<unknown> = new Set(['user.id', ...ROLE_VARIABLES.map((v) => v.name)]);

/** An operand `{ var }` naming `user.id` or a role variable (design part 12, 2.7). */
const isUserOperand = (o: unknown): boolean =>
  isObject(o) &&
  !Array.isArray(o) &&
  Object.keys(o).length === 1 &&
  Object.hasOwn(o, 'var') &&
  USER_VARS.has(o.var);

/**
 * §2.11, on the raw JSON of a condition that `parseRoleCondition` accepted: every comparison, list
 * or `empty` node with an operand `{ var: 'user.id' }` or a role variable becomes `NEVER` under an
 * even number of `not` nodes and `not NEVER` under an odd number. `expandRoleVars` replaces a role
 * variable within exactly such a node, at the same place, so the rewrite is below every expansion
 * of it. Each node of the result is new.
 */
function withoutUser(node: unknown, negated: boolean): unknown {
  const never = (): ExprNode =>
    negated ? { op: 'not', arg: structuredClone(NEVER) } : structuredClone(NEVER);
  if (!isObject(node) || Array.isArray(node)) return structuredClone(node);
  const op = node.op;
  if ((op === 'and' || op === 'or') && Array.isArray(node.args)) {
    return { op, args: node.args.map((n) => withoutUser(n, negated)) };
  }
  if (op === 'not') return { op, arg: withoutUser(node.arg, !negated) };
  if (op === 'empty') return isUserOperand(node.arg) ? never() : structuredClone(node);
  const right = Array.isArray(node.right) ? node.right : [node.right];
  if (isUserOperand(node.left) || right.some(isUserOperand)) return never();
  return structuredClone(node);
}

/**
 * One action of a role's rule with its condition rewritten. A condition that
 * `parseRoleCondition` refuses (so `parseExpr` too, for one without role variables) never allows
 * (§2.6): the action becomes `{ allow: false }`, the same as a refused condition. It is not kept
 * as it is, because `buildAccessPolicy` would expand its role variables with empty lists, and
 * under a `not` an empty list allows every record.
 */
function serviceRule(rule: unknown): unknown {
  if (!isObject(rule) || rule.allow !== true || rule.when === undefined) return rule;
  try {
    // One plain copy is both checked and rewritten, so what is rewritten is what was accepted.
    const when = structuredClone(rule.when) as { v: unknown; root: unknown };
    parseRoleCondition(when);
    return { ...rule, when: { v: when.v, root: withoutUser(when.root, false) } };
  } catch {
    return { allow: false }; // refused: it never allows (§2.6)
  }
}

function serviceRole(role: RoleDef): RoleDef {
  if (!isObject(role.rules)) return role;
  const rules: Record<string, TypeRule> = {};
  for (const [typeId, rule] of Object.entries(role.rules)) {
    if (!isObject(rule)) {
      rules[typeId] = rule;
      continue;
    }
    const next: Record<string, unknown> = { ...rule };
    for (const action of RULE_ACTIONS) {
      if (Object.hasOwn(rule, action)) next[action] = serviceRule(rule[action]);
    }
    // Named actions (design part 12, 2.14) are rewritten like the four; a malformed map is kept
    // as it is, and `buildAccessPolicy` gives nothing for it.
    const actions: unknown = rule.actions;
    if (Object.hasOwn(rule, 'actions') && isObject(actions) && !Array.isArray(actions)) {
      next.actions = Object.fromEntries(
        Object.keys(actions).map((key) => [key, serviceRule(actions[key])]),
      );
    }
    rules[typeId] = next as TypeRule;
  }
  return { ...role, rules };
}

/**
 * permissions.md §2.11. The policy `roles` give a run without a user: that of
 * `buildAccessPolicy`, with every condition on `user.id` or a role variable made the one that
 * allows least where it stands. `and` and `or` are monotone and `not` flips, so it never allows,
 * for any record, more than `buildAccessPolicy(roles, { id, ...attributes })` allows for any user
 * id and any attributes with which every condition, and the union of them (§2.2), is accepted. A
 * user whose ids make a condition or the union too large is refused it (§2.6) and gets less.
 */
export function buildServicePolicy(roles: readonly RoleDef[]): AccessPolicy {
  return buildAccessPolicy(roles.map(serviceRole), { id: FIXED_USER_ID });
}

/** One reason why a holder does not hold all of a role (§2.12). */
export interface CoverIssue {
  kind: 'grant' | 'action' | 'hidden' | 'readonly';
  grant?: GrantKey;
  typeId?: string;
  action?: RuleAction;
  fieldId?: string;
}

const KIND_ORDER: readonly CoverIssue['kind'][] = ['grant', 'action', 'hidden', 'readonly'];

function compareIssues(a: CoverIssue, b: CoverIssue): number {
  const action = (i: CoverIssue): number =>
    i.action === undefined ? -1 : RULE_ACTIONS.indexOf(i.action);
  return (
    KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
    byCode(a.typeId ?? '', b.typeId ?? '') ||
    action(a) - action(b) ||
    byCode(a.fieldId ?? '', b.fieldId ?? '') ||
    byCode(a.grant ?? '', b.grant ?? '')
  );
}

const canonical = (x: unknown): string | null => {
  try {
    return JSON.stringify(parseExpr(x));
  } catch {
    return null;
  }
};

/** A member that is present: own, and not `undefined` (JSON has no `undefined`). */
const has = (x: Record<string, unknown>, key: string): boolean =>
  Object.hasOwn(x, key) && x[key] !== undefined;

/**
 * The canonical JSON of a list of branches (design part 12, 2.10), in its order: each entry
 * `{ field }` or `{ field, when }` with `when` after `parseExpr`. `null` for anything else (not a
 * list, an entry with another member, a field that is no string, a refused `when`).
 */
const canonicalVia = (via: unknown): string | null => {
  if (!Array.isArray(via)) return null;
  const out: unknown[] = [];
  try {
    for (let i = 0; i < via.length; i++) {
      const b: unknown = via[i];
      if (!isObject(b) || Array.isArray(b)) return null;
      if (Reflect.ownKeys(b).some((k) => k !== 'field' && k !== 'when')) return null;
      if (typeof b.field !== 'string') return null;
      out.push(
        b.when === undefined ? { field: b.field } : { field: b.field, when: parseExpr(b.when) },
      );
    }
  } catch {
    return null;
  }
  return JSON.stringify(out);
};

/**
 * The holder's rule covers the role's allowing rule `role` (§2.12, `action`). A holder rule
 * without `when` covers only when it has no branches either (a rule with `via` always has `when`;
 * one without is read as allowing nothing more than its branches, fail closed). A role rule with
 * `via` is covered by an unconditional holder rule, or by one whose canonical `when` and `via`
 * (in order) are equal to the role's; the `or`-member shortcut does not apply to it, since two
 * rules with only branches both have the false `when`.
 */
function covers(holder: unknown, role: AccessRule): boolean {
  if (!isObject(holder) || holder.allow !== true) return false;
  if (holder.when === undefined) return !has(holder, 'via');
  if (role.when === undefined) return false;
  const mine = canonical(role.when);
  if (mine === null) return false;
  if (has(role as unknown as Record<string, unknown>, 'via')) {
    const via = canonicalVia(role.via);
    return via !== null && canonical(holder.when) === mine && canonicalVia(holder.via) === via;
  }
  if (canonical(holder.when) === mine) return true;
  let theirs: Expr;
  try {
    theirs = parseExpr(holder.when);
  } catch {
    return false;
  }
  const root = JSON.stringify(parseExpr(role.when).root);
  return theirs.root.op === 'or' && theirs.root.args.some((arg) => JSON.stringify(arg) === root);
}

/** The raw `when` of `role`'s own rule for one type and action, own members only. */
function rawWhen(role: RoleDef, typeId: string, action: RuleAction): unknown {
  const rules: unknown = role.rules;
  if (!isObject(rules) || !Object.hasOwn(rules, typeId)) return undefined;
  const rule = rules[typeId];
  if (!isObject(rule) || !Object.hasOwn(rule, action)) return undefined;
  const r = rule[action];
  return isObject(r) ? r.when : undefined;
}

/** A rule without a condition: the only one that covers a condition with role variables. */
const unconditional = (holder: unknown): boolean =>
  isObject(holder) && holder.allow === true && holder.when === undefined && !has(holder, 'via');

const idsOf = (list: unknown): string[] =>
  Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
const allows = (rule: AccessRule | undefined): boolean => rule?.allow === true;

/** The role without its tag rules (`tagRules`, `TypeRule.tags`): a new object, `role` unchanged. */
function withoutTags(role: RoleDef): RoleDef {
  const { tagRules: _tagRules, ...rest } = role;
  if (!isObject(rest.rules)) return rest;
  const rules = Object.fromEntries(
    Object.entries(rest.rules).map(([typeId, rule]): [string, TypeRule] => {
      if (!isObject(rule)) return [typeId, rule];
      const { tags: _tags, ...plain } = rule;
      return [typeId, plain];
    }),
  );
  return { ...rest, rules };
}

/**
 * permissions.md §2.12. What of `role` the holder does not hold, each once and sorted: empty means
 * the holder holds all of the role. Conservative: it reports whenever it cannot show the holder
 * allows at least as much. Part 12 replaces the body with its delegation rule, keeping the name
 * and the result shape.
 */
export function coverIssues(
  holder: { policy: AccessPolicy; grants: Grants },
  role: RoleDef,
): CoverIssue[] {
  const issues = new Map<string, CoverIssue>();
  const add = (issue: CoverIssue): void => {
    issues.set(JSON.stringify(issue), issue);
  };

  const wanted = grantsOf([role]);
  for (const grant of GRANT_KEYS) {
    if (wanted[grant] === true && holder.grants?.[grant] !== true) add({ kind: 'grant', grant });
  }

  if (hasUnexpandedTags(role)) {
    // Unexpanded tag rules (§1.4): the role gives nothing, and which fields it would hide is
    // unknown, so nothing of it counts as held. One `action` issue for every type and action its
    // rules allow, as if it were expanded with no tagged field.
    for (const [typeId, rule] of Object.entries(
      buildAccessPolicy([withoutTags(role)], {
        id: FIXED_USER_ID,
      }).types,
    )) {
      for (const action of RULE_ACTIONS) {
        if (allows(rule[action])) add({ kind: 'action', typeId, action });
      }
    }
    return [...issues.values()].sort(compareIssues);
  }

  const R = buildAccessPolicy([role], { id: FIXED_USER_ID });
  const types: Record<string, TypePolicy> = isObject(holder.policy?.types)
    ? holder.policy.types
    : {};
  for (const typeId of Object.keys(R.types).sort(byCode)) {
    const mine = R.types[typeId] as TypePolicy;
    const H: TypePolicy | undefined =
      (Object.hasOwn(types, typeId) ? types[typeId] : undefined) ?? holder.policy?.all;

    for (const action of RULE_ACTIONS) {
      if (!allows(mine[action])) continue;
      // `R` is built without attributes, so two different conditions with role variables can
      // expand to the same text: such a condition is covered only by an unconditional rule.
      const covered = usesRoleVars(rawWhen(role, typeId, action))
        ? unconditional(H?.[action])
        : H !== undefined && covers(H[action], mine[action]);
      if (!covered) add({ kind: 'action', typeId, action });
    }
    if (!H) continue;

    const roleHides = new Set(mine.hidden);
    if (allows(mine.read)) {
      for (const fieldId of idsOf(H.hidden)) {
        if (!roleHides.has(fieldId)) add({ kind: 'hidden', typeId, fieldId });
      }
    }
    if (allows(mine.create) || allows(mine.update)) {
      const locked = new Set([...mine.hidden, ...mine.readonly]);
      for (const fieldId of [...idsOf(H.hidden), ...idsOf(H.readonly)]) {
        if (!locked.has(fieldId)) add({ kind: 'readonly', typeId, fieldId });
      }
    }
  }
  return [...issues.values()].sort(compareIssues);
}

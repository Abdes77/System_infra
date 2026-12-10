// The access policy from roles and rules (docs/contracts/permissions.md §2). Pure: no I/O, no
// clock, the arguments are not changed. Safe for the browser.
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, TypePolicy } from '@erp/records/model';
import {
  CONFIG_GRANT_KEYS,
  GRANT_KEYS,
  type Grants,
  type PolicyUser,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  type TypeRule,
} from './contract.ts';
import type { UserAttributes } from './org.ts';
import { expandRoleVars, ROLE_VARIABLES, usesRoleVars } from './vars.ts';

const DENY: AccessRule = { allow: false };
/** The most arguments of one `or` node (records.md §4.1). */
const OR_MAX_ARGS = 100;
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

type Effect = null | 'all' | Expr;

/** An array of strings; read by index, so a hole of a sparse array is no string either. */
const isIdList = (x: unknown): x is string[] => {
  if (!Array.isArray(x)) return false;
  for (let i = 0; i < x.length; i++) if (typeof x[i] !== 'string') return false;
  return true;
};

/**
 * The attributes of `user` that the role variables name (§1.5, §2.1; design part 12, 2.7): its own
 * members only, an absent (or null) list empty and an absent `primaryOrgUnit` null. Nothing else is
 * read. `null` when a member is present but not of its type (a list that is not an array of
 * strings, a `primaryOrgUnit` that is neither a string nor null): counting such a value as empty
 * would allow every record under a `not`, so no condition with a role variable is then accepted.
 */
function attributesOf(user: PolicyUser): UserAttributes | null {
  const attrs: Record<string, unknown> = {};
  for (const v of ROLE_VARIABLES) {
    const given: unknown = Object.hasOwn(user, v.attribute) ? user[v.attribute] : undefined;
    const value = given ?? (v.kind === 'list' ? [] : null);
    const usable =
      v.kind === 'list' ? isIdList(value) : value === null || typeof value === 'string';
    if (!usable) return null;
    attrs[v.attribute] = value;
  }
  return attrs as unknown as UserAttributes;
}

/**
 * What one role allows for one action: `null` (nothing), `'all'` (unconditional) or its
 * checked condition, its role variables replaced by the user's attributes first. A condition that
 * `expandRoleVars` or `parseExpr` refuses never allows (§2.6), nor does one with a role variable
 * when the attributes are unusable (`attrs` null, §2.1).
 */
function effect(rule: TypeRule, action: RuleAction, attrs: UserAttributes | null): Effect {
  const r: unknown = Object.hasOwn(rule, action) ? rule[action] : undefined;
  if (!isObject(r) || r.allow !== true) return null;
  if (r.when === undefined) return 'all';
  try {
    if (attrs === null) {
      // One read, so what is searched for a variable is what is parsed.
      const when: unknown = r.when;
      return usesRoleVars(when) ? null : parseExpr(expandRoleVars(when));
    }
    return parseExpr(expandRoleVars(r.when, attrs));
  } catch {
    return null;
  }
}

/**
 * One `or` over `roots`, in their order. More than 100 roots are put into `or` nodes of at most 100
 * each, as often as needed (records.md §4.1 allows 100 arguments per `or`, §2.2).
 */
function orOf(roots: ExprNode[]): ExprNode {
  if (roots.length <= OR_MAX_ARGS) return { op: 'or', args: roots };
  const groups: ExprNode[] = [];
  for (let i = 0; i < roots.length; i += OR_MAX_ARGS) {
    groups.push({ op: 'or', args: roots.slice(i, i + OR_MAX_ARGS) });
  }
  return orOf(groups);
}

/** Union of the effects of several roles for one action (§2.2). `effects` are in role-id order. */
function combine(effects: Effect[]): AccessRule {
  const allowing = effects.filter((e): e is 'all' | Expr => e !== null);
  if (allowing.length === 0) return DENY;
  if (allowing.includes('all')) return { allow: true };
  const conditions = allowing as Expr[];
  if (conditions.length === 1) return { allow: true, when: conditions[0] as Expr };
  const root = orOf(conditions.map((c) => c.root));
  try {
    return { allow: true, when: parseExpr({ v: 1, root }) };
  } catch {
    return DENY;
  }
}

/** The field ids of a rule marked with one of `marks`. */
function marked(rule: TypeRule, marks: readonly string[]): Set<string> {
  const out = new Set<string>();
  const fields: unknown = rule.fields;
  if (!isObject(fields)) return out;
  for (const [id, access] of Object.entries(fields)) {
    if (typeof access === 'string' && marks.includes(access)) out.add(id);
  }
  return out;
}

/** The ids that every set holds, ascending; empty for no sets. */
function intersection(sets: Set<string>[]): string[] {
  const [first, ...rest] = sets;
  if (!first) return [];
  return [...first].filter((id) => rest.every((s) => s.has(id))).sort(byCode);
}

/** permissions.md §2.1 to §2.7. */
export function buildAccessPolicy(roles: readonly RoleDef[], user: PolicyUser): AccessPolicy {
  if (user.id === null) return { types: {} };
  const attrs = attributesOf(user);

  // A role id that occurs twice counts once, the first; then a fixed order by id (§2.1).
  const seen = new Set<string>();
  const unique: RoleDef[] = [];
  for (const role of roles) {
    if (seen.has(role.id)) continue;
    seen.add(role.id);
    unique.push(role);
  }
  unique.sort((a, b) => byCode(a.id, b.id));

  const typeIds = new Set<string>();
  for (const role of unique) {
    if (isObject(role.rules)) for (const typeId of Object.keys(role.rules)) typeIds.add(typeId);
  }

  const entries: [string, TypePolicy][] = [];
  for (const typeId of [...typeIds].sort(byCode)) {
    const ruleSets: TypeRule[] = [];
    for (const role of unique) {
      if (!isObject(role.rules) || !Object.hasOwn(role.rules, typeId)) continue;
      const rule = role.rules[typeId];
      if (isObject(rule)) ruleSets.push(rule);
    }
    // Each role's effect is computed once per action: an expansion walks up to 10,000 ids.
    const rows = ruleSets.map((rule) => {
      const of = {} as Record<RuleAction, Effect>;
      for (const action of RULE_ACTIONS) of[action] = effect(rule, action, attrs);
      return { rule, of };
    });
    const [read, create, update, del] = RULE_ACTIONS.map((a) => combine(rows.map((r) => r.of[a])));

    const readers = rows.filter((r) => r.of.read !== null).map((r) => r.rule);
    const writers = rows
      .filter((r) => r.of.create !== null || r.of.update !== null)
      .map((r) => r.rule);
    const hidden = intersection(readers.map((rule) => marked(rule, ['hidden'])));
    const hiddenSet = new Set(hidden);
    const readonly = intersection(
      writers.map((rule) => marked(rule, ['hidden', 'readonly'])),
    ).filter((id) => !hiddenSet.has(id));

    entries.push([
      typeId,
      {
        read: read as AccessRule,
        create: create as AccessRule,
        update: update as AccessRule,
        delete: del as AccessRule,
        hidden,
        readonly,
      },
    ]);
  }
  return { types: Object.fromEntries(entries) };
}

/**
 * permissions.md §2.8. A key is `true` when a held role has it `true`; a `config.*` key is also
 * `true` when a held role has `customize: true`. `customize` is never implied by another key.
 */
export function grantsOf(roles: readonly RoleDef[]): Grants {
  const held = (key: (typeof GRANT_KEYS)[number]): boolean =>
    roles.some((role) => isObject(role.grants) && role.grants[key] === true);
  const customize = held('customize');
  const grants = {} as Grants;
  for (const key of GRANT_KEYS) {
    grants[key] =
      held(key) || (customize && (CONFIG_GRANT_KEYS as readonly string[]).includes(key));
  }
  return grants;
}

/**
 * permissions.md §2.9. The policy with every write refused: `create`, `update` and `delete` are
 * `{ allow: false }` for every type and for `all` when the policy has it; `read`, `hidden` and
 * `readonly` are kept. The argument is not changed.
 */
export function readOnlyPolicy(policy: AccessPolicy): AccessPolicy {
  const readOnly = (p: TypePolicy): TypePolicy => ({
    read: { ...p.read },
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
    hidden: [...p.hidden],
    readonly: [...p.readonly],
  });
  const types: Record<string, TypePolicy> = Object.fromEntries(
    Object.entries(policy.types).map(([typeId, p]) => [typeId, readOnly(p)]),
  );
  return policy.all === undefined ? { types } : { types, all: readOnly(policy.all) };
}

/** The fields a condition reads: every `{ field }` operand of it (records.md §4.2). */
function fieldsRead(expr: Expr): Set<string> {
  const out = new Set<string>();
  const operand = (o: Operand): void => {
    if ('field' in o) out.add(o.field);
  };
  const walk = (n: ExprNode): void => {
    if ('args' in n) for (const child of n.args) walk(child);
    else if (n.op === 'not') walk(n.arg);
    else if (n.op === 'empty') operand(n.arg);
    else {
      operand(n.left);
      for (const o of Array.isArray(n.right) ? n.right : [n.right]) operand(o);
    }
  };
  walk(expr.root);
  return out;
}

const readsAny = (expr: Expr | undefined, hidden: ReadonlySet<string>): boolean =>
  expr !== undefined && [...fieldsRead(expr)].some((id) => hidden.has(id));

/**
 * One action of both sides (§2.10): allowed when both allow. Two conditions are joined with
 * `and` (`a`'s first); one condition beside an unconditional rule is that condition. A condition
 * that `parseExpr` refuses never allows, nor does a joined one it refuses. A condition that reads
 * a field the other side hides never allows either, unless both sides have that same condition:
 * which records it admits would tell a holder of the other side about a field hidden from them
 * (R10). Every object of the result is new.
 */
function bothAllow(
  a: AccessRule,
  b: AccessRule,
  aHidden: ReadonlySet<string>,
  bHidden: ReadonlySet<string>,
): AccessRule {
  if (a.allow !== true || b.allow !== true) return { allow: false };
  try {
    const whenA = a.when === undefined ? undefined : parseExpr(a.when);
    const whenB = b.when === undefined ? undefined : parseExpr(b.when);
    const same =
      whenA !== undefined && whenB !== undefined && JSON.stringify(whenA) === JSON.stringify(whenB);
    if (!same && (readsAny(whenA, bHidden) || readsAny(whenB, aHidden))) return { allow: false };
    if (whenA === undefined && whenB === undefined) return { allow: true };
    if (whenA === undefined || whenB === undefined) {
      return { allow: true, when: (whenA ?? whenB) as Expr };
    }
    const root: ExprNode = { op: 'and', args: [whenA.root, whenB.root] };
    return { allow: true, when: parseExpr({ v: 1, root }) };
  } catch {
    return { allow: false };
  }
}

function intersectType(a: TypePolicy, b: TypePolicy): TypePolicy {
  const [aHidden, bHidden] = [new Set(a.hidden), new Set(b.hidden)];
  const hidden = [...new Set([...a.hidden, ...b.hidden])].sort(byCode);
  const hiddenSet = new Set(hidden);
  const readonly = [...new Set([...a.readonly, ...b.readonly])]
    .filter((id) => !hiddenSet.has(id))
    .sort(byCode);
  const rule = (action: RuleAction): AccessRule =>
    bothAllow(a[action], b[action], aHidden, bHidden);
  return {
    read: rule('read'),
    create: rule('create'),
    update: rule('update'),
    delete: rule('delete'),
    hidden,
    readonly,
  };
}

/**
 * permissions.md §2.10. What both policies allow: per record type and action, allowed when both
 * allow, two conditions joined with `and`; `hidden` is the union, `readonly` the union without
 * the hidden ids. A condition that reads a field the other side hides refuses its action, so the
 * result tells a holder of either side nothing about a field hidden from them. A type that one
 * side has no entry for is absent, unless that side has `all`, which then stands for its entry;
 * `all` is set when both have it. Pure; the arguments are not changed and the result shares no
 * object with them. The policy of a preview as roles (configuration.md §8.3).
 */
export function intersectPolicies(a: AccessPolicy, b: AccessPolicy): AccessPolicy {
  const entryOf = (p: AccessPolicy, typeId: string): TypePolicy | undefined =>
    Object.hasOwn(p.types, typeId) ? p.types[typeId] : p.all;
  const typeIds = new Set([...Object.keys(a.types), ...Object.keys(b.types)]);
  const entries: [string, TypePolicy][] = [];
  for (const typeId of [...typeIds].sort(byCode)) {
    const [pa, pb] = [entryOf(a, typeId), entryOf(b, typeId)];
    if (pa && pb) entries.push([typeId, intersectType(pa, pb)]);
  }
  const types: Record<string, TypePolicy> = Object.fromEntries(entries);
  return a.all && b.all ? { types, all: intersectType(a.all, b.all) } : { types };
}

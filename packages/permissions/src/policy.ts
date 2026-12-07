// The access policy from roles and rules (docs/contracts/permissions.md §2). Pure: no I/O, no
// clock, the arguments are not changed. Safe for the browser.
import { type Expr, type ExprNode, parseExpr } from '@erp/records/expr';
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

const DENY: AccessRule = { allow: false };
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/**
 * What one role allows for one action: `null` (nothing), `'all'` (unconditional) or its
 * checked condition. A condition that `parseExpr` refuses never allows (§2.6).
 */
function effect(rule: TypeRule, action: RuleAction): null | 'all' | Expr {
  const r: unknown = Object.hasOwn(rule, action) ? rule[action] : undefined;
  if (!isObject(r) || r.allow !== true) return null;
  if (r.when === undefined) return 'all';
  try {
    return parseExpr(r.when);
  } catch {
    return null;
  }
}

/** Union of the effects of several roles for one action (§2.2). `roots` are in role-id order. */
function combine(effects: (null | 'all' | Expr)[]): AccessRule {
  const allowing = effects.filter((e): e is 'all' | Expr => e !== null);
  if (allowing.length === 0) return DENY;
  if (allowing.includes('all')) return { allow: true };
  const conditions = allowing as Expr[];
  if (conditions.length === 1) return { allow: true, when: conditions[0] as Expr };
  const root: ExprNode = { op: 'or', args: conditions.map((c) => c.root) };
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
    const effects = (action: RuleAction) => ruleSets.map((rule) => effect(rule, action));
    const [read, create, update, del] = RULE_ACTIONS.map((a) => combine(effects(a)));

    const readers = ruleSets.filter((rule) => effect(rule, 'read') !== null);
    const writers = ruleSets.filter(
      (rule) => effect(rule, 'create') !== null || effect(rule, 'update') !== null,
    );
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

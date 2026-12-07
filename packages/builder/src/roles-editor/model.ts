// What the roles editor decides, apart from the screen: how a rule reads as a choice, the
// changes a choice makes to a role's rules, and the draft operations that create and change
// roles. Pure. The formats are those of docs/contracts/permissions.md §1.
import type { DraftOp, LiveObject, LocalizedText, RoleBody } from '@erp/config';
import { GRANT_KEYS, type GrantKey, KEY_PATTERN, TENANT_KEY_PREFIX } from '@erp/config';
import type { Expr } from '@erp/records/expr';

/** The seven grants a role can give (permissions.md §1.2), in the order the editor lists them. */
export { GRANT_KEYS, type GrantKey };

export type RoleRules = RoleBody['rules'];
export type TypeRule = RoleRules[string];
export type RuleAction = 'read' | 'create' | 'update' | 'delete';
export type FieldAccess = 'hidden' | 'readonly';

export const RULE_ACTIONS: readonly RuleAction[] = ['read', 'create', 'update', 'delete'];

/**
 * The end of the catalog keys of a grant's label and hint (`builder:roles.grant.<…>`): the key
 * with its dots as underscores, since a dot separates the levels of a catalog key.
 */
export function grantCatalogKey(key: GrantKey): string {
  return key.replaceAll('.', '_');
}

/** "Own records only" (permissions.md §1.5): the owner is the user who asks. */
export const OWN_RECORDS: Expr = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};

/** How a rule shows: not allowed, every record, own records, or a condition of the role's own. */
export type ActionMode = 'none' | 'all' | 'own' | 'condition';

export function actionMode(rule: TypeRule[RuleAction]): ActionMode {
  if (rule?.allow !== true) return 'none';
  if (!rule.when) return 'all';
  return JSON.stringify(rule.when) === JSON.stringify(OWN_RECORDS) ? 'own' : 'condition';
}

/** What is left of a type rule: only allowed actions (with their condition) and its fields. */
function tidy(rule: TypeRule): TypeRule | undefined {
  const out: TypeRule = {};
  for (const action of RULE_ACTIONS) {
    const r = rule[action];
    if (r && r.allow === true) {
      out[action] = r.when ? { allow: true, when: r.when } : { allow: true };
    }
  }
  if (rule.fields && Object.keys(rule.fields).length > 0) out.fields = rule.fields;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Replaces the rule of one type; a rule that allows and hides nothing removes the entry. */
function withType(rules: RoleRules, typeId: string, next: TypeRule): RoleRules {
  const { [typeId]: _old, ...rest } = rules;
  const kept = tidy(next);
  return kept ? { ...rest, [typeId]: kept } : rest;
}

/** The rule of one action set to a mode; `condition` keeps the condition the rule has. */
export function setActionMode(
  rules: RoleRules,
  typeId: string,
  action: RuleAction,
  mode: ActionMode,
): RoleRules {
  const rule: TypeRule = { ...(rules[typeId] ?? {}) };
  const previous = rule[action];
  if (mode === 'none') delete rule[action];
  else if (mode === 'all') rule[action] = { allow: true };
  else if (mode === 'own') rule[action] = { allow: true, when: OWN_RECORDS };
  else {
    const keep = previous && actionMode(previous) === 'condition' ? previous.when : undefined;
    rule[action] = keep ? { allow: true, when: keep } : { allow: true };
  }
  return withType(rules, typeId, rule);
}

/** The condition of an action: it is allowed, with the condition or, with `undefined`, without. */
export function setActionWhen(
  rules: RoleRules,
  typeId: string,
  action: RuleAction,
  when: Expr | undefined,
): RoleRules {
  const rule: TypeRule = { ...(rules[typeId] ?? {}) };
  rule[action] = when ? { allow: true, when } : { allow: true };
  return withType(rules, typeId, rule);
}

/** What a field is for this role: visible (no entry), read-only or hidden. */
export function fieldAccess(
  rules: RoleRules,
  typeId: string,
  fieldId: string,
): FieldAccess | 'visible' {
  return rules[typeId]?.fields?.[fieldId] ?? 'visible';
}

export function setFieldAccess(
  rules: RoleRules,
  typeId: string,
  fieldId: string,
  access: FieldAccess | 'visible',
): RoleRules {
  const rule: TypeRule = { ...(rules[typeId] ?? {}) };
  const { [fieldId]: _old, ...others } = rule.fields ?? {};
  rule.fields = access === 'visible' ? others : { ...others, [fieldId]: access };
  return withType(rules, typeId, rule);
}

export function setGrant(body: RoleBody, key: GrantKey, on: boolean): RoleBody {
  const { [key]: _old, ...rest } = body.grants;
  return { ...body, grants: on ? { ...rest, [key]: true } : rest };
}

export type RoleObject = LiveObject<'role'>;

export function rolesOf(objects: readonly LiveObject[]): RoleObject[] {
  return objects
    .flatMap((o) => (o.kind === 'role' ? [o as RoleObject] : []))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1));
}

/** A key for a new role, from its name: free among the keys of the stack's roles. */
export function roleKey(
  name: LocalizedText,
  id: string,
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): string {
  const slug = (name.en ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const stem = /^[a-z]/.test(slug) ? slug : slug ? `r_${slug}` : 'role';
  const base = `${prefix}${stem}`.slice(0, 34).replace(/_+$/, '');
  const key = taken.has(base) ? `${base.slice(0, 29)}_${id.replaceAll('-', '').slice(-5)}` : base;
  return KEY_PATTERN.test(key) ? key : `${prefix}role_${id.replaceAll('-', '').slice(-8)}`;
}

/** A new role: no grants and no rules, until the editor gives it some. */
export function addRoleOps(
  input: { id: string; name: LocalizedText },
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): DraftOp[] {
  return [
    {
      op: 'add',
      object: {
        id: input.id,
        kind: 'role',
        key: roleKey(input.name, input.id, taken, prefix),
        body: { name: input.name, grants: {}, rules: {} },
      },
    },
  ];
}

export function updateRoleOps(role: { id: string }, body: RoleBody): DraftOp[] {
  return [{ op: 'update', id: role.id, body }];
}

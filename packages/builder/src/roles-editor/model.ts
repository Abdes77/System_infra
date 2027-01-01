// What the roles editor decides, apart from the screen: how a rule reads as a choice, the
// changes a choice makes to a role's rules, and the draft operations that create and change
// roles. Pure. The formats are those of docs/contracts/permissions.md §1.
import type { DraftOp, LiveObject, LocalizedText, RoleAudience, RoleBody } from '@erp/config';
import {
  GRANT_KEYS,
  type GrantKey,
  isPortalRole,
  KEY_PATTERN,
  TENANT_KEY_PREFIX,
} from '@erp/config';
import type { Expr } from '@erp/records/expr';

/** The feature that lets a tenant set block roles, a role's home page and a role's order. */
export const ROLE_APPS_FEATURE = 'builder.role_apps';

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

/**
 * How a rule shows: not allowed, every record, own records, or a condition of the role's own. A
 * rule with link rules (`via`, design part 12, 2.9) always shows as a condition, so the editor
 * never offers to read it as "every record" or "own records".
 */
export type ActionMode = 'none' | 'all' | 'own' | 'condition';

type ActionRule = NonNullable<TypeRule[RuleAction]>;

export function actionMode(rule: TypeRule[RuleAction]): ActionMode {
  if (rule?.allow !== true) return 'none';
  if (rule.via !== undefined) return 'condition';
  if (!rule.when) return 'all';
  return JSON.stringify(rule.when) === JSON.stringify(OWN_RECORDS) ? 'own' : 'condition';
}

/** An allowing rule with `when` (absent: none) and the link rules of `from`, which are kept. */
function allowing(when: Expr | undefined, from: TypeRule[RuleAction]): ActionRule {
  const via = from?.via;
  return {
    allow: true,
    ...(when ? { when } : {}),
    ...(via !== undefined ? { via } : {}),
  };
}

/**
 * For `setActionMode` and `setActionWhen` alone; the screen changes a rule with `withRule`
 * (`reach.ts`), which leaves everything else as it is.
 *
 * What is left of a type rule: only allowed actions (with their condition and links), its fields,
 * its tag rules (`tags`, design part 12, 2.12) and its named actions (`actions`, 2.14). The editor
 * has no control for the last two and keeps them as they are: dropping one would widen the role.
 */
function tidy(rule: TypeRule): TypeRule | undefined {
  const out: TypeRule = {};
  for (const action of RULE_ACTIONS) {
    const r = rule[action];
    if (r && r.allow === true) out[action] = allowing(r.when, r);
  }
  if (rule.fields && Object.keys(rule.fields).length > 0) out.fields = rule.fields;
  if (rule.tags !== undefined) out.tags = rule.tags;
  // Named actions (design part 12, 2.14): no control either; an `export: { allow: false }` dropped
  // would widen the role, so the whole map is kept as it is.
  if (rule.actions !== undefined) out.actions = rule.actions;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Replaces the rule of one type; a rule that allows and hides nothing removes the entry. */
function withType(rules: RoleRules, typeId: string, next: TypeRule): RoleRules {
  const { [typeId]: _old, ...rest } = rules;
  const kept = tidy(next);
  return kept ? { ...rest, [typeId]: kept } : rest;
}

/**
 * The rules with the rule of one type replaced as it is, in its place; an empty one, which allows
 * and hides nothing, takes the entry away.
 */
export function withTypeRule(rules: RoleRules, typeId: string, next: TypeRule): RoleRules {
  if (Object.keys(next).length > 0) return { ...rules, [typeId]: next };
  const { [typeId]: _old, ...rest } = rules;
  return rest;
}

/**
 * The rule of one action set to a mode; `condition` keeps the condition the rule has. `own` and
 * `condition` keep the rule's link rules (`via`); `none` and `all` drop them.
 */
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
  else if (mode === 'own') rule[action] = allowing(OWN_RECORDS, previous);
  else {
    const keep = previous && actionMode(previous) === 'condition' ? previous.when : undefined;
    rule[action] = allowing(keep, previous);
  }
  return withType(rules, typeId, rule);
}

/**
 * The condition of an action: it is allowed, with the condition or, with `undefined`, without.
 * The rule's link rules (`via`) are kept.
 */
export function setActionWhen(
  rules: RoleRules,
  typeId: string,
  action: RuleAction,
  when: Expr | undefined,
): RoleRules {
  const rule: TypeRule = { ...(rules[typeId] ?? {}) };
  rule[action] = allowing(when, rule[action]);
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

/** Sets one field's access; every other member of the type rule stays as it is. */
export function setFieldAccess(
  rules: RoleRules,
  typeId: string,
  fieldId: string,
  access: FieldAccess | 'visible',
): RoleRules {
  const rule: TypeRule = rules[typeId] ?? {};
  const { [fieldId]: _old, ...others } = rule.fields ?? {};
  const fields = access === 'visible' ? others : { ...others, [fieldId]: access };
  if (Object.keys(fields).length > 0) return withTypeRule(rules, typeId, { ...rule, fields });
  const { fields: _none, ...rest } = rule;
  return withTypeRule(rules, typeId, rest);
}

/** Whether the server takes what `access.rules` governs from this role (`config-edit-rules.ts`). */
export function rulesKeyOn(features: readonly string[], portal: boolean): boolean {
  return features.includes('access.rules') || (portal && features.includes('portal'));
}

/** The keys a refusal has a name for (`builder:roles.refused.<key, its dots as underscores>`). */
const NAMED_FEATURES: readonly string[] = ['access.rules', 'access.tags', ROLE_APPS_FEATURE];

/**
 * The catalog key of the sentence for a change the draft refused because a feature is off by now
 * (`VALIDATION`, `feature_off` at `ops.<i>`, the feature's key as `message`); undefined for every
 * other refusal. A key without a name here gets the general sentence: no key is ever shown.
 */
export function featureRefusal(error: unknown): string | undefined {
  const e = error as { code?: unknown; data?: { issues?: unknown } | null } | null;
  const issues: unknown = e?.code === 'VALIDATION' ? e.data?.issues : undefined;
  if (!Array.isArray(issues)) return undefined;
  const issue = issues.find(
    (i) => i?.code === 'feature_off' && typeof i.path === 'string' && /^ops\.\d+$/.test(i.path),
  );
  if (issue === undefined) return undefined;
  const known = NAMED_FEATURES.find((key) => key === issue.message);
  return `roles.refused.${known?.replaceAll('.', '_') ?? 'other'}`;
}

export function setGrant(body: RoleBody, key: GrantKey, on: boolean): RoleBody {
  const { [key]: _old, ...rest } = body.grants;
  return { ...body, grants: on ? { ...rest, [key]: true } : rest };
}

export type RoleObject = LiveObject<'role'>;

/** The roles as `resolveConfig` counts them: by `order` (absent is 0), then key, then id. */
export function rolesOf(objects: readonly LiveObject[]): RoleObject[] {
  return objects
    .flatMap((o) => (o.kind === 'role' ? [o as RoleObject] : []))
    .sort(
      (a, b) =>
        (a.body.order ?? 0) - (b.body.order ?? 0) ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/** Gaps between the `order` values of a renumbered list. */
const ORDER_STEP = 10;

/**
 * The operations that move a role one place earlier (`-1`) or later (`1`) in the list `roles`
 * (as `rolesOf` gives it). Two roles with different orders that no other role shares swap
 * them; otherwise the roles are numbered anew (steps of ten) so that the new sequence holds
 * whatever the keys are. Nothing at
 * the ends of the list.
 */
export function moveRoleOps(
  roles: readonly RoleObject[],
  roleId: string,
  delta: -1 | 1,
): DraftOp[] {
  const from = roles.findIndex((r) => r.id === roleId);
  const to = from + delta;
  const a = roles[from];
  const b = roles[to];
  if (!a || !b) return [];
  const oa = a.body.order ?? 0;
  const ob = b.body.order ?? 0;
  const shared = roles.some((r) => r !== a && r !== b && [oa, ob].includes(r.body.order ?? 0));
  if (oa !== ob && !shared) {
    return [
      { op: 'update', id: a.id, body: { ...a.body, order: ob } },
      { op: 'update', id: b.id, body: { ...b.body, order: oa } },
    ];
  }
  const next = [...roles];
  next[from] = b;
  next[to] = a;
  return next.flatMap((r, i): DraftOp[] =>
    (r.body.order ?? 0) === i * ORDER_STEP
      ? []
      : [{ op: 'update', id: r.id, body: { ...r.body, order: i * ORDER_STEP } }],
  );
}

/** The role with this home page (`undefined`: none); the member is absent for none. */
export function withHomePage(body: RoleBody, pageId: string | undefined): RoleBody {
  const { homePageId: _old, ...rest } = body;
  return pageId === undefined ? rest : { ...rest, homePageId: pageId };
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

/**
 * A new role: no grants and no rules, until the editor gives it some. A role for the customers of
 * the portal says so (`audience`); one for members has no such member, as before.
 */
export function addRoleOps(
  input: { id: string; name: LocalizedText; audience?: RoleAudience },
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
        body: {
          name: input.name,
          ...(isPortalRole(input) ? { audience: input.audience } : {}),
          grants: {},
          rules: {},
        },
      },
    },
  ];
}

export function updateRoleOps(role: { id: string }, body: RoleBody): DraftOp[] {
  return [{ op: 'update', id: role.id, body }];
}

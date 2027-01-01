// The access policy from roles and rules (docs/contracts/permissions.md §2). Pure: no I/O, no
// clock, the arguments are not changed. Safe for the browser.
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import {
  type AccessBranch,
  type AccessPolicy,
  type AccessRule,
  BRANCH_ACTIONS,
  type BranchAction,
  type TypePolicy,
} from '@erp/records/model';
import {
  CONFIG_GRANT_KEYS,
  EXPORT_ACTION,
  GRANT_KEYS,
  type Grants,
  NAMED_ACTION_PATTERN,
  NAMED_ACTIONS_MAX,
  type PolicyUser,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  type TypeRule,
  VIA_BRANCHES_MAX,
} from './contract.ts';
import {
  expandRoleVars,
  expandRoleVarsChecked,
  ROLE_VARIABLES,
  type RoleAttributes,
  usesRoleVars,
} from './vars.ts';

const DENY: AccessRule = { allow: false };
/** The most arguments of one `or` node (records.md §4.1). */
const OR_MAX_ARGS = 100;
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** What a role without `via` allows: everything, or the records its condition holds on. */
type Plain = 'all' | Expr;
/** What a role with `via` allows: its branches, one per entry, in the role's order (2.10). */
interface Linked {
  kind: 'via';
  branches: AccessBranch[];
}
type Effect = null | Plain | Linked;

/** The false condition (design part 12, 2.10): an `or` of nothing. A new object each time. */
const falseWhen = (): Expr => ({ v: 1, root: { op: 'or', args: [] } });

/** A member that is present: own, and not `undefined` (JSON has no `undefined`). */
const has = (x: Record<string, unknown>, key: string): boolean =>
  Object.hasOwn(x, key) && x[key] !== undefined;

/** An array of strings; read by index, so a hole of a sparse array is no string either. */
const isIdList = (x: unknown): x is string[] => {
  if (!Array.isArray(x)) return false;
  for (let i = 0; i < x.length; i++) if (typeof x[i] !== 'string') return false;
  return true;
};

/**
 * The attributes of `user` that the role variables name (§1.5, §2.1; design part 12, 2.7): its own
 * members only, an absent (or null) list empty and an absent `primaryOrgUnit` or `portalRecord`
 * null. Nothing else is read. `null` when a member is present but not of its type (a list that is not an array of
 * strings, a `primaryOrgUnit` or `portalRecord` that is neither a string nor null): counting such
 * a value as empty would allow every record under a `not`, so no condition with a role variable is then accepted.
 */
function attributesOf(user: PolicyUser): RoleAttributes | null {
  const attrs: Record<string, unknown> = {};
  for (const v of ROLE_VARIABLES) {
    const given: unknown = Object.hasOwn(user, v.attribute) ? user[v.attribute] : undefined;
    const value = given ?? (v.kind === 'list' ? [] : null);
    const usable =
      v.kind === 'list' ? isIdList(value) : value === null || typeof value === 'string';
    if (!usable) return null;
    attrs[v.attribute] = value;
  }
  return attrs as unknown as RoleAttributes;
}

/** One entry of a role action's `via`: its field and, when it names one, what it asks of the target. */
interface ViaEntry {
  field: string;
  action?: BranchAction;
}

/** Whether `action` is one a link-rule branch may name (`BRANCH_ACTIONS`). */
const isBranchAction = (action: unknown): action is BranchAction =>
  (BRANCH_ACTIONS as readonly unknown[]).includes(action);

/**
 * The entries of a role action's `via` (permissions.md §1.3; design part 12, 2.9, 2.10):
 * `undefined` when it has none, `null` when it is malformed. Well formed is a list of 1 to 20
 * entries, each `{ field }` with a non-empty string, or `{ field, action }` with `action` one of
 * `BRANCH_ACTIONS`; the object form `{ field }` of design 2.9 is not accepted. An entry without
 * `action` is kept without one, so a rule written before the member existed gives the policy it
 * always gave. A malformed `via` never allows (fail closed, like a broken condition): an entry
 * with any other member, or an action nobody knows, is never read as the weaker `read`.
 */
function viaEntries(r: Record<string, unknown>): ViaEntry[] | null | undefined {
  if (!has(r, 'via')) return undefined;
  const via: unknown = r.via;
  if (!Array.isArray(via) || via.length < 1 || via.length > VIA_BRANCHES_MAX) return null;
  const entries: ViaEntry[] = [];
  for (let i = 0; i < via.length; i++) {
    const entry: unknown = via[i];
    if (!isObject(entry) || Array.isArray(entry)) return null;
    const keys = Reflect.ownKeys(entry);
    if (!keys.includes('field') || keys.some((k) => k !== 'field' && k !== 'action')) return null;
    const field: unknown = entry.field;
    if (typeof field !== 'string' || field === '') return null;
    if (!keys.includes('action')) {
      entries.push({ field });
      continue;
    }
    const action: unknown = entry.action;
    if (!isBranchAction(action)) return null;
    entries.push({ field, action });
  }
  return entries;
}

/**
 * The checked condition of an allowing action: `'all'` without one, `null` when it is refused.
 * Its role variables are replaced by the user's attributes first (`expandRoleVarsChecked`). A
 * condition that the expansion or `parseExpr` refuses never allows (§2.6), nor does one with a
 * role variable when the attributes are unusable (`attrs` null, §2.1).
 */
function conditionOf(r: Record<string, unknown>, attrs: RoleAttributes | null): Plain | null {
  if (r.when === undefined) return 'all';
  try {
    if (attrs === null) {
      // One read, so what is searched for a variable is what is parsed.
      const when: unknown = r.when;
      return usesRoleVars(when) ? null : parseExpr(expandRoleVars(when));
    }
    // The nodes a null or an empty list decides stay beside the condition for the store's type
    // check (T12CS12): a condition the type refuses with an id is refused without one too.
    return parseExpr(expandRoleVarsChecked(r.when, attrs));
  } catch {
    return null;
  }
}

/**
 * What one role allows for one action: `null` (nothing), `'all'` (unconditional), its checked
 * condition, or, for an action with `via`, one branch per entry with that condition as `when`
 * (absent for an unconditional action). A refused condition or a malformed `via` allows nothing.
 */
function effect(rule: TypeRule, action: RuleAction, attrs: RoleAttributes | null): Effect {
  return effectOf(Object.hasOwn(rule, action) ? rule[action] : undefined, attrs);
}

/** What one role's action rule `r` (one of the four, or a named action) allows; see `effect`. */
function effectOf(r: unknown, attrs: RoleAttributes | null): Effect {
  if (!isObject(r) || r.allow !== true) return null;
  const via = viaEntries(r);
  if (via === null) return null;
  const when = conditionOf(r, attrs);
  if (when === null) return null;
  if (via === undefined) return when;
  return {
    kind: 'via',
    branches: via.map((entry) =>
      when === 'all' ? { ...entry } : { ...entry, when: structuredClone(when) },
    ),
  };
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

/** Union of the conditions of several roles without `via` for one action (§2.2), in role order. */
function union(allowing: Plain[]): AccessRule {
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

/**
 * Union of the effects of several roles for one action (§2.2; design part 12, 2.10). `effects`
 * are in role-id order. Roles without `via` combine as `union`; an unconditional one absorbs
 * everything. The branches of the roles with `via` follow in role order, then in their order in
 * the role, each equal branch (same field, same canonical `when`, same action) once; more than 20
 * refuse the action. With branches the rule always has `when`: the union of the plain conditions, or the
 * false condition when no plain role allows. A refused union refuses the action (fail closed).
 */
function combine(effects: Effect[]): AccessRule {
  const plain: Plain[] = [];
  const branches: AccessBranch[] = [];
  const seen = new Set<string>();
  for (const e of effects) {
    if (e === null) continue;
    if (e === 'all' || !('kind' in e)) {
      plain.push(e);
      continue;
    }
    for (const branch of e.branches) {
      // `when` is the output of `parseExpr`, so its JSON is canonical. The action is part of the
      // key: "may read the target" and "may update the target" are two branches. An absent action
      // and `read` are the same branch (the first one met is kept as it was written).
      const key = JSON.stringify([branch.field, branch.when ?? null, branch.action ?? 'read']);
      if (seen.has(key)) continue;
      seen.add(key);
      branches.push(branch);
    }
  }
  if (plain.includes('all')) return { allow: true };
  if (branches.length === 0) return union(plain);
  if (branches.length > VIA_BRANCHES_MAX) return DENY;
  if (plain.length === 0) return { allow: true, when: falseWhen(), via: branches };
  const base = union(plain);
  if (base.allow !== true || base.when === undefined) return DENY;
  return { allow: true, when: base.when, via: branches };
}

/**
 * A role's named actions for one type (§1.3; design part 12, 2.14): `undefined` when the rule has
 * none, `null` when the map is malformed (not a plain object, more than `NAMED_ACTIONS_MAX` keys,
 * or a key not matching `NAMED_ACTION_PATTERN`). A malformed map gives the role no named action,
 * `export` included (fail closed).
 */
export function actionMap(rule: TypeRule): Record<string, unknown> | null | undefined {
  if (!has(rule as unknown as Record<string, unknown>, 'actions')) return undefined;
  const map: unknown = rule.actions;
  if (!isObject(map) || Array.isArray(map)) return null;
  const keys = Object.keys(map);
  if (keys.length > NAMED_ACTIONS_MAX) return null;
  if (!keys.every((key) => NAMED_ACTION_PATTERN.test(key))) return null;
  return map;
}

/**
 * The named actions of one type (§2.2; design part 12, 2.14): `undefined` when no role of `rows`
 * has `actions`, so a policy of roles without them is what it always was. Otherwise `export` and
 * every key of a well-formed map, ascending, each the union (`combine`) of the roles' effects for
 * it: a role's own rule for the key; without one, for `export` its `read` effect, for any other
 * key nothing. `rows` are in role-id order.
 */
function namedActions(
  rows: readonly { rule: TypeRule; of: Record<RuleAction, Effect> }[],
  attrs: RoleAttributes | null,
): Record<string, AccessRule> | undefined {
  const maps = rows.map((row) => actionMap(row.rule));
  if (maps.every((map) => map === undefined)) return undefined;
  const keys = new Set<string>([EXPORT_ACTION]);
  for (const map of maps) if (map) for (const key of Object.keys(map)) keys.add(key);
  return Object.fromEntries(
    [...keys].sort(byCode).map((key) => [
      key,
      combine(
        rows.map((row, i): Effect => {
          const map = maps[i];
          if (map === null) return null;
          if (map !== undefined && Object.hasOwn(map, key)) return effectOf(map[key], attrs);
          // A copy: the read rule of the policy keeps its own objects.
          return key === EXPORT_ACTION ? structuredClone(row.of.read) : null;
        }),
      ),
    ]),
  );
}

/**
 * The rule of a named action of a type policy (permissions.md §1.3; design part 12, 2.14): its
 * entry in `actions`; without one, `export` is the type's `read` and any other key allows nothing.
 * Every reader of a named action goes through this.
 */
export function namedRule(policy: TypePolicy, key: string): AccessRule {
  const actions: unknown = policy.actions;
  if (isObject(actions) && Object.hasOwn(actions, key)) {
    const rule: unknown = actions[key];
    return isObject(rule) ? (rule as unknown as AccessRule) : { allow: false };
  }
  return key === EXPORT_ACTION ? policy.read : { allow: false };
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
      // Unexpanded tag rules (§1.4): which fields they hide is unknown, so the rule gives nothing.
      if (has(role as unknown as Record<string, unknown>, 'tagRules')) continue;
      const rule = role.rules[typeId];
      if (isObject(rule) && !has(rule, 'tags')) ruleSets.push(rule);
    }
    // Each role's effect is computed once per action: an expansion walks up to 10,000 ids.
    const rows = ruleSets.map((rule) => {
      const of = {} as Record<RuleAction, Effect>;
      for (const action of RULE_ACTIONS) of[action] = effect(rule, action, attrs);
      return { rule, of };
    });
    const [read, create, update, del] = RULE_ACTIONS.map((a) => combine(rows.map((r) => r.of[a])));
    const actions = namedActions(rows, attrs);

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
        ...(actions === undefined ? {} : { actions }),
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

/** A new rule object with the same members; its branches (`via`) are new objects too. */
function copyRule(rule: AccessRule): AccessRule {
  const out: AccessRule = { ...rule };
  if (Array.isArray(rule.via)) out.via = rule.via.map((branch) => ({ ...branch }));
  return out;
}

/** The keys of a policy's named actions; none when it has no (well-formed) `actions`. */
const namedKeys = (p: TypePolicy): string[] =>
  isObject(p.actions) && !Array.isArray(p.actions) ? Object.keys(p.actions) : [];

/**
 * permissions.md §2.9. The policy with every write refused: `create`, `update` and `delete` are
 * `{ allow: false }` for every type and for `all` when the policy has it; `read` (with its
 * branches, design part 12, 2.10), `hidden` and `readonly` are kept. Of the named actions (design
 * part 12, 2.14) `export` is kept and every other key is `{ allow: false }`; a policy without
 * `actions` gets none. The argument is not changed.
 */
export function readOnlyPolicy(policy: AccessPolicy): AccessPolicy {
  const readOnly = (p: TypePolicy): TypePolicy => {
    const out: TypePolicy = {
      read: copyRule(p.read),
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
      hidden: [...p.hidden],
      readonly: [...p.readonly],
    };
    if (isObject(p.actions) && !Array.isArray(p.actions)) {
      out.actions = Object.fromEntries(
        namedKeys(p).map((key) => [
          key,
          key === EXPORT_ACTION ? copyRule(namedRule(p, key)) : { allow: false },
        ]),
      );
    }
    return out;
  };
  const types: Record<string, TypePolicy> = Object.fromEntries(
    Object.entries(policy.types).map(([typeId, p]) => [typeId, readOnly(p)]),
  );
  return policy.all === undefined ? { types } : { types, all: readOnly(policy.all) };
}

/**
 * permissions.md §2.17. The policy of a tenant that adds and changes records of the types `typeIds`
 * only: for every other type, and for `all`, `create` and `update` are `{ allow: false }`, and of
 * the named actions every key but `export`; `read`, `delete`, `export`, `hidden` and `readonly` are
 * kept. A listed type keeps its entry; in a policy with `all` one without an entry gets that of
 * `all` written out, so that it stays open. The argument is not changed.
 */
export function limitWrites(policy: AccessPolicy, typeIds: readonly string[]): AccessPolicy {
  const open = new Set(typeIds);
  const copy = (p: TypePolicy, writes: boolean): TypePolicy => {
    const rule = (of: AccessRule): AccessRule => (writes ? copyRule(of) : { allow: false });
    const out: TypePolicy = {
      read: copyRule(p.read),
      create: rule(p.create),
      update: rule(p.update),
      delete: copyRule(p.delete),
      hidden: [...p.hidden],
      readonly: [...p.readonly],
    };
    if (isObject(p.actions) && !Array.isArray(p.actions)) {
      out.actions = Object.fromEntries(
        namedKeys(p).map((key) => [
          key,
          key === EXPORT_ACTION ? copyRule(namedRule(p, key)) : rule(namedRule(p, key)),
        ]),
      );
    }
    return out;
  };
  const types = new Map(
    Object.entries(policy.types).map(([id, p]) => [id, copy(p, open.has(id))] as const),
  );
  if (policy.all === undefined) return { types: Object.fromEntries(types) };
  for (const id of open) if (!types.has(id)) types.set(id, copy(policy.all, true));
  return { types: Object.fromEntries(types), all: copy(policy.all, false) };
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
 * The checked `when` of an allowing rule, its branches left out (§2.10; design part 12, 2.10): a
 * rule with `via` always has `when`; one without is read as the false condition (fail closed).
 */
function whenOf(rule: AccessRule): Expr | undefined {
  if (rule.when !== undefined) return parseExpr(rule.when);
  return has(rule as unknown as Record<string, unknown>, 'via') ? falseWhen() : undefined;
}

/**
 * One action of both sides (§2.10): allowed when both allow. Branches (`via`) are not carried:
 * the result joins the `when`s, which allows at most what both allow. Two conditions are joined with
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
    const whenA = whenOf(a);
    const whenB = whenOf(b);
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
  const out: TypePolicy = {
    read: rule('read'),
    create: rule('create'),
    update: rule('update'),
    delete: rule('delete'),
    hidden,
    readonly,
  };
  // Named actions (design part 12, 2.14): per key of either side, each side read by `namedRule`.
  const withActions = [a, b].some((p) => isObject(p.actions) && !Array.isArray(p.actions));
  if (withActions) {
    const keys = [...new Set([...namedKeys(a), ...namedKeys(b)])].sort(byCode);
    out.actions = Object.fromEntries(
      keys.map((key) => [key, bothAllow(namedRule(a, key), namedRule(b, key), aHidden, bHidden)]),
    );
  }
  return out;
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

/**
 * A rule as `actionPolicy` keeps it, every object new: its `when` after `parseExpr` (a rule with
 * `via` and no `when` gets the false condition, fail closed), its branches checked (a list of at
 * most 20 `{ field, when?, action? }`, each `when` after `parseExpr`, each `action` one of
 * `BRANCH_ACTIONS`). Throws on anything else.
 */
function checkedRule(rule: AccessRule): AccessRule {
  if (rule.allow !== true) return { allow: false };
  const out: AccessRule = { allow: true };
  const when = whenOf(rule);
  if (when !== undefined) out.when = when;
  if (has(rule as unknown as Record<string, unknown>, 'via')) {
    const via: unknown = rule.via;
    if (!Array.isArray(via) || via.length > VIA_BRANCHES_MAX) throw new Error('via');
    out.via = via.map((branch: unknown): AccessBranch => {
      if (!isObject(branch) || typeof branch.field !== 'string' || branch.field === '') {
        throw new Error('via');
      }
      const out: AccessBranch = { field: branch.field };
      if (branch.when !== undefined) out.when = parseExpr(branch.when);
      // The action is kept, never dropped: a branch without it would ask less of the target.
      if (has(branch, 'action')) {
        if (!isBranchAction(branch.action)) throw new Error('via');
        out.action = branch.action;
      }
      return out;
    });
  }
  return out;
}

/**
 * The join of a type's `read` and one named action (§2.10's join of one action, design part 12,
 * 2.14): `{ allow: false }` unless both allow; an unconditional side (no `when`, no `via`) gives
 * the other; two equal rules give that rule; two conditions without branches give their `and`
 * (`read`'s first). Branches cannot be joined that way, so a rule with `via` beside a different
 * conditional rule gives `{ allow: false }` (fail closed), as does a condition or branch that
 * `parseExpr` refuses. Never more than either side allows.
 */
function joinRules(read: AccessRule, named: AccessRule): AccessRule {
  if (read.allow !== true || named.allow !== true) return { allow: false };
  try {
    const [a, b] = [checkedRule(read), checkedRule(named)];
    const unconditional = (r: AccessRule): boolean => r.when === undefined && r.via === undefined;
    if (unconditional(a)) return b;
    if (unconditional(b)) return a;
    if (JSON.stringify(a) === JSON.stringify(b)) return a;
    if (a.via !== undefined || b.via !== undefined) return { allow: false };
    const root: ExprNode = { op: 'and', args: [(a.when as Expr).root, (b.when as Expr).root] };
    return { allow: true, when: parseExpr({ v: 1, root }) };
  } catch {
    return { allow: false };
  }
}

/**
 * permissions.md §2.13 (design part 12, 2.14). The policy of doing the named action `key` with
 * what one reads: per type (and `all`) `read` is what both `read` and `namedRule(key)` allow
 * (`joinRules`), `create`, `update` and `delete` are `{ allow: false }`, `hidden` and `readonly`
 * are kept, and the result has no `actions` (so its `export` is its `read`). A link-rule branch of
 * the result follows the target type's joined `read`, so related records follow their own type's
 * rule for `key`. Never allows more than `policy` reads. Pure; the argument is not changed and the
 * result shares no object with it.
 */
export function actionPolicy(policy: AccessPolicy, key: string): AccessPolicy {
  const one = (p: TypePolicy): TypePolicy => ({
    read: joinRules(p.read, namedRule(p, key)),
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
    hidden: [...p.hidden],
    readonly: [...p.readonly],
  });
  const types: Record<string, TypePolicy> = Object.fromEntries(
    Object.entries(policy.types).map(([typeId, p]) => [typeId, one(p)]),
  );
  return policy.all === undefined ? { types } : { types, all: one(policy.all) };
}

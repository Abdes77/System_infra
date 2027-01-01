// The reference model of the delegation matrix (design part 12, 5.3; KPI K2 beside the frozen
// `../contract/matrix.test.ts`): what a holder of some roles may hand out or take away, and the
// path of every part of the target role that exceeds their rights.
//
// Written from design part 12, 2.13 and 2.14, and docs/contracts/permissions.md (the delegation
// clause §2.14 and the clauses it cites), never from the code it judges. It reads the roles as
// they are written: its own canonical JSON, its own reading of "visible" and "writable", its own
// default for `export`. It imports types only and builds no policy. It takes conditions to be well
// formed (records.md §4.1): a broken one allows nothing (§2.6) and is no role of this matrix.
//
// The rule: every grant, every allowing action, every named action and every field left open by
// the target must be the actor's too. Conditions are compared by structure, never by meaning.
import type { Expr, ExprNode } from '@erp/records/expr';
import type { AccessRule } from '@erp/records/model';
import type { GrantKey, RoleDef, RuleAction, TypeRule } from '../../src/index.ts';

const ACTIONS: readonly RuleAction[] = ['read', 'create', 'update', 'delete'];
const BUILDER_GRANTS: readonly GrantKey[] = [
  'config.edit.pages',
  'config.edit.data',
  'config.edit.workflows',
  'config.edit.roles',
  'config.publish',
];
const GRANTS: readonly GrantKey[] = ['customize', 'manageMembers', ...BUILDER_GRANTS];

export interface Verdict {
  /** The paths of the target the actor does not hold, in code-unit order; empty: covered. */
  paths: string[];
  /**
   * The actions no single role of the actor holds as written, which the actor's roles together
   * hold (§2.14 (b) and (c) by §2.12; see `heldTogether`). Not reasons: the test looks at them.
   */
  together: string[];
}

// ---------- canonical JSON ----------

/** Keys sorted at every depth, arrays in their order, an `undefined` member left out. */
function canon(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  if (typeof x !== 'object' || x === null) return JSON.stringify(x);
  const members = Object.entries(x)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${JSON.stringify(key)}:${canon(value)}`);
  return `{${members.join(',')}}`;
}
/** Somewhere in the condition stands a `{ var }`: what it admits depends on who asks. */
const namesVariable = (x: unknown): boolean =>
  typeof x === 'object' &&
  x !== null &&
  ('var' in x || Object.values(x).some((member) => namesVariable(member)));
/**
 * Design part 20, 2.11: the condition speaks of the record a portal user stands for. No member
 * stands for one, so a member who holds the same rule holds nothing by it.
 */
const namesPortalRecord = (x: unknown): boolean =>
  canon(x ?? null).includes('{"var":"user.portalRecord"}');

// ---------- one role's rules ----------

/** One role's rule for one action of a type; `undefined` when it does not allow. */
type Pick = (rule: TypeRule) => AccessRule | undefined;
const allowing = (rule: AccessRule | undefined): AccessRule | undefined =>
  rule?.allow === true ? rule : undefined;

const fourAction =
  (action: RuleAction): Pick =>
  (rule) =>
    allowing(rule[action]);

/** §1.3: at most 20 keys, each a lower-case name; any other map gives no named action at all. */
const wellFormed = (actions: Record<string, AccessRule>): boolean =>
  Object.keys(actions).length <= 20 &&
  Object.keys(actions).every((key) => /^[a-z][a-z0-9_]{0,39}$/.test(key));

/** Design 2.14: an absent `export` is the role's `read`; any other absent key allows nothing. */
const namedAction =
  (key: string): Pick =>
  (rule) => {
    const actions = rule.actions ?? {};
    if (!wellFormed(actions)) return undefined;
    if (Object.hasOwn(actions, key)) return allowing(actions[key]);
    return key === 'export' ? allowing(rule.read) : undefined;
  };

const free = (rule: AccessRule): boolean => rule.when === undefined && rule.via === undefined;
const rootOf = (rule: AccessRule): ExprNode | undefined => (rule.when as Expr | undefined)?.root;

// ---------- is one rule of the target held? ----------

/** Design 2.13: one role of the actor allows it without a condition, or equally as written. */
const heldByOneRole = (mine: AccessRule[], wanted: AccessRule): boolean =>
  mine.some(
    (rule) => free(rule) || canon([rule.when, rule.via]) === canon([wanted.when, wanted.via]),
  );

/** The link branches of the rules, in order, an equal one once (§2.2, link rules). */
const branchesOf = (rules: AccessRule[]): string[] => [
  ...new Set(
    rules.flatMap((rule) =>
      (rule.via ?? []).map((entry) => canon({ field: entry.field, when: rootOf(rule) })),
    ),
  ),
];

/**
 * §2.14 (b) with §2.12: a target rule without a variable is also held when the union of the
 * actor's rules shows it. `mine` is in ascending order of role id. Without `via`: the actor's
 * conditions joined by `or` (§2.2; one condition stays as it is) are the target's condition, or
 * the join is an `or` with the target's condition as one of its arguments. With `via`: the actor
 * has no rule without links, and all their branches are the target's branches.
 */
function heldTogether(mine: AccessRule[], wanted: AccessRule): boolean {
  if (namesVariable(wanted.when)) return false;
  const plain = mine.filter((rule) => rule.via === undefined);
  if (wanted.via !== undefined) {
    return plain.length === 0 && canon(branchesOf(mine)) === canon(branchesOf([wanted]));
  }
  const want = rootOf(wanted);
  const roots = plain.map(rootOf).filter((root) => root !== undefined);
  const [first] = roots;
  if (want === undefined || first === undefined) return false;
  const joined: ExprNode = roots.length === 1 ? first : { op: 'or', args: roots };
  return (
    canon(joined) === canon(want) ||
    (joined.op === 'or' && joined.args.some((arg) => canon(arg) === canon(want)))
  );
}

// ---------- fields ----------

/**
 * The fields of one type the target leaves open and the actor does not have. Visible to the
 * actor: at least one of their reading roles shows it (§2.3). Writable for the actor: visible,
 * and at least one of their writing roles leaves it without an entry (§2.4). An actor without a
 * reading (writing) role has no field to compare: the action itself is the reason then. Only a
 * field some role of the actor has an entry for can be closed to them.
 */
function closedFields(mine: TypeRule[], target: TypeRule): string[] {
  const reads = (rule: TypeRule) => rule.read?.allow === true;
  const writes = (rule: TypeRule) => rule.create?.allow === true || rule.update?.allow === true;
  const readers = mine.filter(reads);
  const writers = mine.filter(writes);
  const visible = (field: string) =>
    readers.length === 0 || readers.some((rule) => rule.fields?.[field] !== 'hidden');
  const writable = (field: string) =>
    visible(field) &&
    (writers.length === 0 || writers.some((rule) => rule.fields?.[field] === undefined));
  const named = new Set(mine.flatMap((rule) => Object.keys(rule.fields ?? {})));
  return [...named].filter((field) => {
    const entry = target.fields?.[field];
    return (
      (reads(target) && entry !== 'hidden' && !visible(field)) ||
      (writes(target) && entry === undefined && !writable(field))
    );
  });
}

// ---------- the verdict ----------

const hasTagRules = (role: RoleDef): boolean =>
  role.tagRules !== undefined || Object.values(role.rules).some((rule) => rule.tags !== undefined);

function holdsGrant(roles: RoleDef[], key: GrantKey): boolean {
  const own = (k: GrantKey) => roles.some((role) => role.grants[k] === true);
  return own(key) || (BUILDER_GRANTS.includes(key) && own('customize'));
}

/**
 * Whether the holder of `actorRoles` may hand out or take away `target`, and why not. `linked`:
 * the target is for somebody whose other roles may open what a link leads to by the record they
 * stand for, so a link rule of the target may show more than the same link rule of the actor. They
 * are no member either: whatever a variable stands for, it is something else for them.
 */
export function delegationOracle(
  actorRoles: readonly RoleDef[],
  target: RoleDef,
  linked = false,
): Verdict {
  // Tag rules that were not turned into field entries: nobody can say what the target shows.
  if (hasTagRules(target)) return { paths: ['tagRules'], together: [] };

  // An id that occurs twice counts once, the first (§2.1); the union is in order of the ids.
  const actors = actorRoles
    .filter((role, i) => actorRoles.findIndex((other) => other.id === role.id) === i)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  // Holding the target role itself, with this very body, always covers it.
  if (actors.some((role) => canon(role) === canon(target))) return { paths: [], together: [] };

  // Does a link of the target perhaps lead to records opened by the record the user stands for?
  const linksOpen =
    linked ||
    Object.values(target.rules).some((rule) =>
      [...ACTIONS.map((action) => rule[action]), ...Object.values(rule.actions ?? {})].some(
        (one) => one?.allow === true && namesPortalRecord(one.when),
      ),
    );
  /** The same words give the actor less than the person who gets the role. */
  const givesMore = (rule: AccessRule): boolean =>
    namesPortalRecord(rule.when) ||
    (linked && namesVariable(rule.when)) ||
    (linksOpen && rule.via !== undefined);

  const paths: string[] = [];
  const together: string[] = [];
  for (const key of GRANTS) {
    if (holdsGrant([target], key) && !holdsGrant(actors, key)) paths.push(`grants.${key}`);
  }
  for (const [typeId, wanted] of Object.entries(target.rules)) {
    // A role (or a type rule) with tag rules that were not expanded gives its holder nothing.
    const mine = actors
      .filter((role) => role.tagRules === undefined)
      .map((role) => role.rules[typeId])
      .filter((rule) => rule !== undefined && rule.tags === undefined) as TypeRule[];
    const check = (path: string, pick: Pick) => {
      const rule = pick(wanted);
      if (rule === undefined) return;
      const held = mine.map(pick).filter((r) => r !== undefined);
      if (givesMore(rule)) {
        if (!held.some(free)) paths.push(path);
        return;
      }
      if (heldByOneRole(held, rule)) return;
      (heldTogether(held, rule) ? together : paths).push(path);
    };
    for (const action of ACTIONS) check(`rules.${typeId}.${action}`, fourAction(action));
    for (const key of new Set(['export', ...Object.keys(wanted.actions ?? {})])) {
      check(`rules.${typeId}.actions.${key}`, namedAction(key));
    }
    for (const field of closedFields(mine, wanted)) {
      paths.push(`rules.${typeId}.fields.${field}`);
    }
  }
  return { paths: paths.sort(), together: together.sort() };
}

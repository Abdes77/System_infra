// Role variables (design part 12, 2.7): a role condition may name variables the expression
// language does not know (records.md §4.2). `expandRoleVars` replaces them by a user's values in
// the raw JSON before `parseExpr`, so the condition format stays at version 1 and both evaluators
// stay as they are. Pure: no I/O, no clock, the argument is not changed. Safe for the browser.
import { EXPR_MAX_DEPTH, EXPR_VERSION, type Expr, parseExpr } from '@erp/records/expr';
import { ORG_ATTRIBUTES_CAP, type UserAttributes } from './org.ts';

/**
 * What the role variables stand for: the org attributes of a member (`UserAttributes`) and the
 * record a portal user stands for (design part 20, 2.11), which is null for every member.
 */
export type RoleAttributes = UserAttributes & { portalRecord: string | null };

/**
 * The variable that is null for whoever hands out a role and an id for the portal user who gets
 * it, so `covers` (delegation.ts, permissions.md §2.14) never compares a rule with it as written.
 */
export const PORTAL_RECORD_VARIABLE = 'user.portalRecord';

/** One role variable: a `list` stands as an entry of an `in` list, a `value` as any value operand. */
export interface RoleVariable {
  readonly name: string;
  readonly kind: 'list' | 'value';
  readonly attribute: keyof RoleAttributes;
}

/** Every role variable. The code reads this list and never names a variable outside this file. */
export const ROLE_VARIABLES: readonly RoleVariable[] = Object.freeze(
  (
    [
      { name: 'user.orgUnits', kind: 'list', attribute: 'orgUnits' },
      { name: 'user.orgUnitsBelow', kind: 'list', attribute: 'orgUnitsBelow' },
      { name: 'user.groups', kind: 'list', attribute: 'groups' },
      { name: 'user.colleagues', kind: 'list', attribute: 'colleagues' },
      { name: 'user.primaryOrgUnit', kind: 'value', attribute: 'primaryOrgUnit' },
      { name: PORTAL_RECORD_VARIABLE, kind: 'value', attribute: 'portalRecord' },
    ] as const
  ).map((v): RoleVariable => Object.freeze({ ...v })),
);

/**
 * What a write may change of a member's place in the organisation: the units they are in, whether the
 * units below count, which one is the primary, their groups, or only who their colleagues are.
 */
export type OrgChange = 'units' | 'below' | 'primary' | 'groups' | 'colleagues';

/** By which changes a variable comes to stand for something else. */
const MOVED_BY: Readonly<Record<keyof RoleAttributes, readonly OrgChange[]>> = {
  orgUnits: ['units'],
  orgUnitsBelow: ['units', 'below'],
  primaryOrgUnit: ['primary'],
  groups: ['groups'],
  colleagues: ['units', 'below', 'groups', 'colleagues'],
  // Not a member's: the record of a portal user.
  portalRecord: [],
};

/** The names of the role variables that `changes` give another value. */
export const variablesMoved = (changes: ReadonlySet<OrgChange>): string[] =>
  ROLE_VARIABLES.filter((v) => MOVED_BY[v.attribute].some((c) => changes.has(c))).map(
    (v) => v.name,
  );

/** The most ids one condition may receive from role variables, all variables together. */
export const ROLE_VARS_MAX_IDS = ORG_ATTRIBUTES_CAP;

export type RoleVarsErrorReason = 'unknown_variable' | 'misplaced_variable' | 'too_many_ids';

/** A role condition that names a variable it may not, or receives too many ids. */
export class RoleVarsError extends Error {
  readonly code = 'ROLE_VARS';
  constructor(
    readonly reason: RoleVarsErrorReason,
    message: string = reason,
  ) {
    super(message);
    this.name = 'RoleVarsError';
  }
}

/** Entries of one `in`, `hasAny` or `hasAll` node (records.md §4.1). */
const LIST_MAX = 200;
const COMPARE_OPS = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith']);
const LIST_OPS = new Set(['in', 'hasAny', 'hasAll']);
const BY_NAME = new Map(ROLE_VARIABLES.map((v) => [v.name, v]));

type Json = Record<string, unknown>;

const isPlainObject = (x: unknown): x is Json => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};
const own = (o: Json, key: string): unknown => (Object.hasOwn(o, key) ? o[key] : undefined);
const copy = (x: unknown): unknown => (isPlainObject(x) ? { ...x } : x);
/** A node without a role variable: its members copied one level deep, none added. */
const copyMembers = (n: Json): Json =>
  Object.fromEntries(
    Object.entries(n).map(([k, v]) => [k, Array.isArray(v) ? v.map(copy) : copy(v)]),
  );
const FALSE = () => ({ op: 'or', args: [] });
const TRUE = () => ({ op: 'and', args: [] });

/** The id that stands for a variable in a node kept only for the type check (`checked`). */
const CHECK_ID = '0190e12c-0000-7000-8000-000000000000';

/**
 * `n` with every role variable replaced by one `{ value: CHECK_ID }` (a list variable too, once
 * per entry): the node as `parseRoleCondition` checks it, of the same operand classes. `n` is well
 * formed, so an `in` keeps 1 to 200 entries.
 */
function checked(n: Json): Json {
  const out: Json = {};
  for (const [key, member] of Object.entries(n)) {
    if (key === 'right' && Array.isArray(member)) {
      out[key] = withoutDuplicates(
        member.map((e) => (roleVarOf(e) ? { value: CHECK_ID } : copy(e))),
      );
    } else {
      out[key] = key !== 'op' && roleVarOf(member) ? { value: CHECK_ID } : copy(member);
    }
  }
  return out;
}

/** A `user.*` name other than `user.id`: the names this module answers for. */
const isUserName = (name: unknown): name is string =>
  typeof name === 'string' && name.startsWith('user.') && name !== 'user.id';

/**
 * The role variable an operand names, or null for any other operand. Only an object whose one
 * member is `var` is an operand; anything else stays for `parseExpr` to judge.
 */
function roleVarOf(x: unknown): RoleVariable | null {
  if (!isPlainObject(x)) return null;
  const keys = Object.keys(x);
  if (keys.length !== 1 || keys[0] !== 'var') return null;
  const name = x.var;
  if (!isUserName(name)) return null;
  const known = BY_NAME.get(name);
  if (!known) throw new RoleVarsError('unknown_variable', `unknown variable ${name}`);
  return known;
}

function misplaced(v: RoleVariable, where: string): never {
  throw new RoleVarsError('misplaced_variable', `${v.name} may not stand ${where}`);
}

/** A valid operand of records.md §4.2, judged by `parseExpr` itself. */
function isOperand(x: unknown): boolean {
  try {
    parseExpr({ v: EXPR_VERSION, root: { op: 'empty', arg: x } });
    return true;
  } catch {
    return false;
  }
}
const isOperandOrVar = (x: unknown): boolean => roleVarOf(x) !== null || isOperand(x);

/**
 * True when a node holding a role variable has exactly the members of its shape, valid other
 * operands and, for a list node, 1 to 200 entries. Only such a node is rewritten: a node the
 * expansion would replace or chunk must have been valid, so no refused condition becomes a valid
 * one (a malformed node keeps its variable, which `parseExpr` refuses).
 */
function wellFormed(n: Json, members: readonly string[]): boolean {
  const keys = Object.keys(n);
  if (keys.length !== members.length || !members.every((m) => Object.hasOwn(n, m))) return false;
  if (members.includes('arg')) return isOperandOrVar(n.arg);
  if (!isOperandOrVar(n.left)) return false;
  if (!LIST_OPS.has(n.op as string)) return isOperandOrVar(n.right);
  const right = n.right;
  return (
    Array.isArray(right) &&
    right.length >= 1 &&
    right.length <= LIST_MAX &&
    right.every(isOperandOrVar)
  );
}

interface Walk {
  attrs: Partial<RoleAttributes> | undefined;
  ids: number;
  /**
   * When set, each node a null or an empty list decides, and each list node a variable left
   * without adding an entry, as `checked` gives it.
   */
  decided?: Json[];
}

/** Notes that `n` (well formed) lost a variable to a null or an empty list: it is kept. */
const decide = (n: Json, w: Walk): void => {
  w.decided?.push(checked(n));
};

function count(w: Walk, n: number): void {
  w.ids += n;
  if (w.ids > ROLE_VARS_MAX_IDS) {
    throw new RoleVarsError('too_many_ids', `more than ${ROLE_VARS_MAX_IDS} ids in one condition`);
  }
}

/** The ids of a list variable; an absent attribute is no id. */
function idsOf(v: RoleVariable, w: Walk): readonly unknown[] {
  const raw = w.attrs?.[v.attribute];
  const ids = Array.isArray(raw) ? raw : [];
  count(w, ids.length);
  return ids;
}

/** The id of a value variable; an absent attribute is null. */
function idOf(v: RoleVariable, w: Walk): string | null {
  const raw = w.attrs?.[v.attribute];
  if (typeof raw !== 'string') return null;
  count(w, 1);
  return raw;
}

/** `eq` … `startsWith`: a null value makes the comparison false, so `ne` (`not eq`) true. */
function expandCompare(n: Json, op: string, w: Walk): unknown {
  const sides = [own(n, 'left'), own(n, 'right')];
  const vars = sides.map(roleVarOf);
  if (vars.every((v) => v === null)) return copyMembers(n);
  for (const v of vars) if (v?.kind === 'list') misplaced(v, `in ${op}`);
  if (!wellFormed(n, ['op', 'left', 'right'])) return n;
  let isNull = false;
  const [left, right] = sides.map((side, i) => {
    const v = vars[i];
    if (!v) return copy(side);
    const id = idOf(v, w);
    if (id === null) isNull = true;
    return { value: id };
  });
  if (isNull) {
    decide(n, w);
    return op === 'ne' ? TRUE() : FALSE();
  }
  return { ...n, left, right };
}

/** Drops the later `{ value }` entries of an id seen before; other entries stay where they are. */
function withoutDuplicates(entries: unknown[]): unknown[] {
  const seen = new Set<string>();
  return entries.filter((e) => {
    if (!isPlainObject(e) || Object.keys(e).length !== 1 || typeof e.value !== 'string') {
      return true;
    }
    if (seen.has(e.value)) return false;
    seen.add(e.value);
    return true;
  });
}

/** `in`, `hasAny`, `hasAll`: list variables are entries of `in` only; null entries are skipped. */
function expandList(n: Json, op: string, w: Walk): unknown {
  const right = own(n, 'right');
  const entries: readonly unknown[] = Array.isArray(right) ? right : [];
  const leftVar = roleVarOf(own(n, 'left'));
  const entryVars = entries.map(roleVarOf);
  if (leftVar === null && entryVars.every((v) => v === null)) return copyMembers(n);
  if (leftVar?.kind === 'list') misplaced(leftVar, `on the left of ${op}`);
  if (op !== 'in') for (const v of entryVars) if (v?.kind === 'list') misplaced(v, `in ${op}`);
  if (!wellFormed(n, ['op', 'left', 'right'])) return n;

  let left: unknown = copy(n.left);
  let leftNull = false;
  if (leftVar) {
    const id = idOf(leftVar, w);
    if (id === null) leftNull = true;
    else left = { value: id };
  }
  const out: unknown[] = [];
  /** A variable entry that gave no entry at all: an empty list or a null value. */
  let vanished = false;
  entries.forEach((entry, i) => {
    const v = entryVars[i];
    if (!v) out.push(copy(entry));
    else if (v.kind === 'list') {
      const ids = idsOf(v, w);
      if (ids.length === 0) vanished = true;
      for (const id of ids) out.push({ value: id });
    } else {
      const id = idOf(v, w);
      if (id === null) vanished = true;
      else out.push({ value: id });
    }
  });
  const list = op === 'in' ? withoutDuplicates(out) : out;
  if (leftNull || list.length === 0) {
    decide(n, w);
    return FALSE();
  }
  // The list lives on through its other entries, but the type check of records.md §4.3 would no
  // longer see an id among them: `<number> in [user.groups, 5]` is refused with a group and would
  // be accepted without one. The node is kept for that check too (review of T12CS12).
  if (vanished) decide(n, w);
  if (list.length <= LIST_MAX) return { ...n, left, right: list };
  const args: unknown[] = [];
  for (let i = 0; i < list.length; i += LIST_MAX) {
    args.push({ ...n, left: copy(left), right: list.slice(i, i + LIST_MAX) });
  }
  return { op: 'or', args };
}

/** `empty`: true for a null value, false for an id. */
function expandEmpty(n: Json, w: Walk): unknown {
  const v = roleVarOf(own(n, 'arg'));
  if (!v) return copyMembers(n);
  if (v.kind === 'list') misplaced(v, 'in empty');
  if (!wellFormed(n, ['op', 'arg'])) return n;
  const id = idOf(v, w);
  return id === null ? TRUE() : { ...n, arg: { value: id } };
}

function expandNode(n: unknown, depth: number, w: Walk): unknown {
  if (Array.isArray(n)) return [...n];
  // Deeper than records.md §4.1 allows: `parseExpr` refuses it whatever the variables give.
  if (!isPlainObject(n) || depth > EXPR_MAX_DEPTH) return n;
  const op = own(n, 'op');
  if (op === 'and' || op === 'or') {
    const args = own(n, 'args');
    if (!Array.isArray(args)) return { ...n };
    return { ...n, args: args.map((a) => expandNode(a, depth + 1, w)) };
  }
  if (op === 'not') return { ...n, arg: expandNode(own(n, 'arg'), depth + 1, w) };
  if (typeof op !== 'string') return { ...n };
  if (COMPARE_OPS.has(op)) return expandCompare(n, op, w);
  if (LIST_OPS.has(op)) return expandList(n, op, w);
  if (op === 'empty') return expandEmpty(n, w);
  return { ...n };
}

/**
 * Design part 12, 2.7: a new condition with every role variable replaced by the values of
 * `attrs` (an absent list is empty, an absent id null). Throws `RoleVarsError`. Anything that is not a version 1 expression object is returned as it is for `parseExpr`.
 */
export function expandRoleVars(when: unknown, attrs?: Partial<RoleAttributes>): unknown {
  if (Array.isArray(when)) return [...when];
  if (!isPlainObject(when)) return when;
  if (own(when, 'v') !== EXPR_VERSION || !Object.hasOwn(when, 'root')) return { ...when };
  return { ...when, root: expandNode(when.root, 1, { attrs, ids: 0 }) };
}

/**
 * `expandRoleVars`, with the nodes a null value variable or an empty list decided kept for
 * the record store's type check (review of T12CS01, closed by T12CS12; design part 12, 5.4). Such
 * a node becomes its constant as in `expandRoleVars` (records.md §4.5), and when there is one the
 * root becomes `or [<root>, and [<node>…, or []]]`: the added `and` is false whatever its nodes
 * give, so every record gets the answer of `expandRoleVars`, but the store still checks each kept
 * node against the record type (records.md §4.3), with `CHECK_ID` for its variables. So a
 * comparison the type refuses with an id (`not (<reference> lt user.primaryOrgUnit)`) is refused
 * for a user without one too, never turned into a constant that allows every record. A list node
 * that keeps other entries while a variable adds none (`<number> in [user.groups, 5]` without a
 * group) is not a constant, but it is kept in the same way: without the id the type check would
 * accept what it refuses with one. `empty` of a variable has no other operand and is not kept. The result is one level deeper and has the kept
 * nodes more; `parseRoleCondition` checks that form with no id at all, and `parseExpr` refuses it
 * at run time when it is too deep or too large (fail closed). Used by `buildAccessPolicy`.
 */
export function expandRoleVarsChecked(when: unknown, attrs?: Partial<RoleAttributes>): unknown {
  if (Array.isArray(when)) return [...when];
  if (!isPlainObject(when)) return when;
  if (own(when, 'v') !== EXPR_VERSION || !Object.hasOwn(when, 'root')) return { ...when };
  const w: Walk = { attrs, ids: 0, decided: [] };
  const root = expandNode(when.root, 1, w);
  if (!w.decided || w.decided.length === 0) return { ...when, root };
  return {
    ...when,
    root: { op: 'or', args: [root, { op: 'and', args: [...w.decided, FALSE()] }] },
  };
}

const placeholder = (variable: number, n: number): string =>
  `0190e12c-0000-7000-8000-${(variable * 0x10000 + n).toString(16).padStart(12, '0')}`;

/** Placeholder attributes: `perList` ids for each list variable, one id for each value variable. */
function placeholders(perList: number): Partial<RoleAttributes> {
  const attrs: Record<string, unknown> = {};
  ROLE_VARIABLES.forEach((v, i) => {
    attrs[v.attribute] =
      v.kind === 'list'
        ? Array.from({ length: perList }, (_, n) => placeholder(i + 1, n))
        : placeholder(i + 1, 0);
  });
  return attrs as Partial<RoleAttributes>;
}
const ONE_EACH = placeholders(1);
/** One more than an `in` list holds, so every list variable is chunked. */
const CHUNKED = placeholders(LIST_MAX + 1);
/** No id at all: every list empty and every id null, so every node that can be is kept. */
const NONE: Partial<RoleAttributes> = Object.freeze({});

/**
 * Checks a role condition as configuration accepts it: expanded with placeholder ids, then
 * `parseExpr`. Also expanded with 201 ids per list variable, so a condition that is too deep or
 * too large once a list is chunked (records.md §4.1) is refused now, and as
 * `expandRoleVarsChecked` gives it with no id at all (one level deeper, with the kept nodes), so a
 * condition the run time would refuse for a member without units is refused now too. Throws
 * `RoleVarsError` or `ExprError`.
 *
 * Whoever accepts a role must also check the returned expression against the record type (its
 * fields, operators and operand types, records.md §4.3), as it holds an id for every variable.
 * At run time a null value variable or an empty list replaces its whole node by a constant;
 * `buildAccessPolicy` keeps the node beside the condition for the store's type check
 * (`expandRoleVarsChecked`), so `not (<number field> eq user.primaryOrgUnit)` is refused for a
 * user without a primary unit too, and one with `user.portalRecord` for every member; this check
 * keeps such a condition out of the configuration.
 */
export function parseRoleCondition(when: unknown): Expr {
  const expr = parseExpr(expandRoleVars(when, ONE_EACH));
  parseExpr(expandRoleVars(when, CHUNKED));
  parseExpr(expandRoleVarsChecked(when, NONE));
  return expr;
}

/** True when the raw JSON has a `{ var }` operand naming a `user.*` variable other than `user.id`. */
export function usesRoleVars(when: unknown): boolean {
  const stack: unknown[] = [when];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const x = stack.pop();
    if (typeof x !== 'object' || x === null || seen.has(x)) continue;
    seen.add(x);
    if (Array.isArray(x)) {
      for (const item of x) stack.push(item);
      continue;
    }
    if (!isPlainObject(x)) continue;
    if (isUserName(own(x, 'var'))) return true;
    for (const key of Object.keys(x)) stack.push(x[key]);
  }
  return false;
}

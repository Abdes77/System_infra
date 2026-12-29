// The access of a public link (design part 20, 2.19 and 4.5): a policy narrowed to one record and
// what is tied to it. Pure: no I/O, no clock, the argument is not changed. Safe for the browser.
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import {
  type AccessBranch,
  type AccessPolicy,
  type AccessRule,
  BRANCH_ACTIONS,
  type TypePolicy,
} from '@erp/records/model';
import { VIA_BRANCHES_MAX } from './contract.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const deny = (): AccessRule => ({ allow: false });
/** The false condition: an `or` of nothing. */
const falseWhen = (): Expr => ({ v: 1, root: { op: 'or', args: [] } });

/** A new, checked condition, or null when `parseExpr` refuses it. */
function parsed(when: unknown): Expr | null {
  try {
    return parseExpr(when);
  } catch {
    return null;
  }
}

/** The branches of a rule; null when they are malformed, which the store never allows. */
function branchesOf(via: unknown): AccessBranch[] | null {
  if (!Array.isArray(via) || via.length > VIA_BRANCHES_MAX) return null;
  const ok = Array.from(via as unknown[]).every(
    (b) =>
      isObject(b) &&
      typeof b.field === 'string' &&
      b.field !== '' &&
      (b.action === undefined || (BRANCH_ACTIONS as readonly unknown[]).includes(b.action)),
  );
  return ok ? (via as AccessBranch[]) : null;
}

/**
 * A new branch with the field of `from` and what it asks of the target, never dropped: without its
 * `action` it would ask for `read` alone and admit more.
 */
const branchLike = ({ field, action }: AccessBranch, when: Expr | undefined): AccessBranch => ({
  field,
  ...(when === undefined ? {} : { when }),
  ...(action === undefined ? {} : { action }),
});

/** An allowing rule; its branches are left out when none is left (`when` then says it all). */
const allowing = (when: Expr, via: AccessBranch[]): AccessRule =>
  via.length === 0 ? { allow: true, when } : { allow: true, when, via };

/** `when` and `id eq recordId`; that alone without `when`; null when `parseExpr` refuses either. */
function andRecord(when: Expr | undefined, recordId: string): Expr | null {
  const root: ExprNode = { op: 'eq', left: { field: 'id' }, right: { value: recordId } };
  if (when === undefined) return { v: 1, root };
  const own = parsed(when);
  return own && parsed({ v: 1, root: { op: 'and', args: [own.root, root] } });
}

/**
 * A rule of the linked type, narrowed to the record: its `when` and the `when` of each branch, for
 * the rule admits the rows of either. A rule with branches and no `when` admits through the
 * branches only, so it gets the false condition and not the record. A condition refused alone or
 * once joined, of the rule or of a branch, refuses the whole rule. The store never allows a rule with
 * a branch it cannot read, nor one over its bound of parameters (permissions.md §3.2): without the
 * branch what is left could be allowed, and show the record where the given policy showed nothing.
 */
function linkedRule(rule: AccessRule, recordId: string): AccessRule {
  if (!isObject(rule) || rule.allow !== true) return deny();
  const branches = rule.via === undefined ? [] : branchesOf(rule.via);
  if (branches === null) return deny();
  const throughBranchesOnly = rule.via !== undefined && rule.when === undefined;
  const when = throughBranchesOnly ? falseWhen() : andRecord(rule.when, recordId);
  if (when === null) return deny();
  const via: AccessBranch[] = [];
  for (const branch of branches) {
    const narrowed = andRecord(branch.when, recordId);
    if (narrowed === null) return deny();
    via.push(branchLike(branch, narrowed));
  }
  return allowing(when, via);
}

/**
 * True when every row on which `n` holds names the record in a field, as far as the condition
 * itself proves it. Anything not listed here is not tied.
 */
function isTied(n: ExprNode, recordId: string): boolean {
  const isRecord = (o: Operand): boolean => 'value' in o && o.value === recordId;
  switch (n.op) {
    case 'and':
      return n.args.some((arg) => isTied(arg, recordId));
    case 'or':
      // An empty `or` is false: it holds on no row.
      return n.args.every((arg) => isTied(arg, recordId));
    case 'eq':
      return ('field' in n.left && isRecord(n.right)) || (isRecord(n.left) && 'field' in n.right);
    case 'in':
    case 'hasAny':
      return 'field' in n.left && n.right.length > 0 && n.right.every(isRecord);
    case 'hasAll':
      return 'field' in n.left && n.right.some(isRecord);
    default:
      return false;
  }
}

/**
 * A rule of another type: a copy when its `when` is tied to the record, else nothing. Its branches
 * need no proof: the store follows one step under this same policy, so a branch reaches the linked
 * record, rows of a type that is tied itself, or nothing.
 */
function tiedRule(rule: AccessRule, recordId: string): AccessRule {
  if (!isObject(rule) || rule.allow !== true) return deny();
  const branches = rule.via === undefined ? [] : branchesOf(rule.via);
  if (branches === null) return deny();
  const throughBranchesOnly = rule.via !== undefined && rule.when === undefined;
  const when = throughBranchesOnly ? falseWhen() : parsed(rule.when);
  if (when === null || !isTied(when.root, recordId)) return deny();
  const via: AccessBranch[] = [];
  for (const branch of branches) {
    if (branch.when === undefined) {
      via.push(branchLike(branch, undefined));
      continue;
    }
    const copy = parsed(branch.when);
    // The store refuses a rule with such a branch as a whole.
    if (copy === null) return deny();
    via.push(branchLike(branch, copy));
  }
  return allowing(when, via);
}

/** A new type policy with `change` made to every action, the named ones included. */
function changeRules(p: TypePolicy, change: (rule: AccessRule) => AccessRule): TypePolicy {
  const out: TypePolicy = {
    read: change(p.read),
    create: change(p.create),
    update: change(p.update),
    delete: change(p.delete),
    hidden: [...p.hidden],
    readonly: [...p.readonly],
  };
  if (isObject(p.actions)) {
    out.actions = Object.fromEntries(
      Object.entries(p.actions).map(([key, rule]) => [key, change(rule)]),
    );
  }
  return out;
}

/**
 * `policy` narrowed to the record `recordId` of the type `typeId` and what is tied to it (design
 * part 20, 2.19, 4.5). `policy` is built with `portalRecord: recordId`, so that `user.portalRecord`
 * is that value in it.
 *
 * - The linked type: every action, the named ones included, allows at most that record. A type that
 *   only `all` allows gets an entry of its own.
 * - Every other type, and `all`: readable only when every way its `read` allows is tied to the
 *   record (`isTied`), else no action of it is allowed; each other action is judged alone in the
 *   same way. What cannot be proven is not tied.
 *
 * A `recordId` that is no lower-case UUID allows nothing at all. `hidden` and `readonly` stay. The
 * argument is not changed and the result shares no object with it.
 *
 * It knows no schema, so it cannot tell a rule the store refuses because of its size from one that
 * allows. The caller asks the store of each rule of `policy` as it was (`stillRefused` of
 * `packages/config/src/server/portal-link.ts`): a branch to a type that is closed here binds nothing.
 */
export function restrictRecord(
  policy: AccessPolicy,
  typeId: string,
  recordId: string,
): AccessPolicy {
  const usable = typeof recordId === 'string' && UUID.test(recordId);
  const linked = (p: TypePolicy): TypePolicy =>
    changeRules(p, (rule) => (usable ? linkedRule(rule, recordId) : deny()));
  const other = (p: TypePolicy): TypePolicy => {
    const readable = usable && tiedRule(p.read, recordId).allow;
    return changeRules(p, (rule) => (readable ? tiedRule(rule, recordId) : deny()));
  };

  const entries = Object.entries(policy.types).map(([id, p]): [string, TypePolicy] => [
    id,
    id === typeId ? linked(p) : other(p),
  ]);
  const { all } = policy;
  if (all === undefined) return { types: Object.fromEntries(entries) };
  // A name every object inherits (`__proto__`) is no type id and gets no entry.
  if (!Object.hasOwn(policy.types, typeId) && !(typeId in Object.prototype)) {
    entries.push([typeId, linked(all)]);
  }
  return { types: Object.fromEntries(entries), all: other(all) };
}

// The comparison of one allowing rule with another, shared by `coverIssues` (§2.12, `service.ts`)
// and `covers` (§2.14, `delegation.ts`): one copy of the canonical forms and of the rule test.
// Internal: not exported from the package index. Pure: no I/O, no clock, the arguments are not
// changed. Safe for the browser.
import { type Expr, parseExpr } from '@erp/records/expr';
import { type AccessRule, BRANCH_ACTIONS } from '@erp/records/model';

/**
 * The user id a policy is built for when only "somebody is signed in" matters: the conditions that
 * could name this id are rewritten before (§2.11) or compared as they are (§2.12, §2.14).
 */
export const FIXED_USER_ID = '00000000-0000-7000-8000-000000000000';

export const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null;

/** A member that is present: own, and not `undefined` (JSON has no `undefined`). */
export const has = (x: Record<string, unknown>, key: string): boolean =>
  Object.hasOwn(x, key) && x[key] !== undefined;

/** The canonical JSON of a condition after `parseExpr`; `null` when it is refused. */
export const canonical = (x: unknown): string | null => {
  try {
    return JSON.stringify(parseExpr(x));
  } catch {
    return null;
  }
};

/**
 * The canonical JSON of a list of branches (design part 12, 2.10), in its order: each entry
 * `{ field }` or `{ field, when }` with `when` after `parseExpr`, and its `action` when it asks
 * more of the target than reading it (an absent action and `read` are one and the same, so a rule
 * written before the member existed compares as it always did). `null` for anything else (not a
 * list, an entry with another member, a field that is no string, an action nobody knows, a
 * refused `when`).
 */
export const canonicalVia = (via: unknown): string | null => {
  if (!Array.isArray(via)) return null;
  const out: unknown[] = [];
  try {
    for (let i = 0; i < via.length; i++) {
      const b: unknown = via[i];
      if (!isObject(b) || Array.isArray(b)) return null;
      if (Reflect.ownKeys(b).some((k) => k !== 'field' && k !== 'when' && k !== 'action')) {
        return null;
      }
      if (typeof b.field !== 'string') return null;
      const action: unknown = Object.hasOwn(b, 'action') ? b.action : undefined;
      if (action !== undefined && !(BRANCH_ACTIONS as readonly unknown[]).includes(action)) {
        return null;
      }
      const entry: Record<string, unknown> = { field: b.field };
      if (b.when !== undefined) entry.when = parseExpr(b.when);
      if (action !== undefined && action !== 'read') entry.action = action;
      out.push(entry);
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
export function ruleCovers(holder: unknown, role: AccessRule): boolean {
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

/** A rule without a condition: the only one that covers a condition with role variables. */
export const unconditional = (holder: unknown): boolean =>
  isObject(holder) && holder.allow === true && holder.when === undefined && !has(holder, 'via');

/**
 * The canonical JSON of a raw value as written: object keys sorted at every depth, arrays in their
 * order, an object member that is `undefined` left out (as in `canonicalJson` of `@erp/workflow`,
 * which this package may not import). `null` for anything else that is not plain JSON (a
 * function, a symbol, a bigint, a non-finite number, `undefined` in an array or at the top, an
 * object with `toJSON`, a cycle), so it equals nothing.
 */
export function sortedJson(x: unknown): string | null {
  const path: object[] = [];
  const write = (value: unknown): string | null => {
    if (value === null) return 'null';
    if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
    if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : null;
    if (typeof value !== 'object') return null;
    if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return null;
    if (path.includes(value)) return null;
    path.push(value);
    const parts: string[] = [];
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const item = write(value[i]);
        if (item === null) return null;
        parts.push(item);
      }
    } else {
      const obj = value as Record<string, unknown>;
      for (const key of Object.keys(obj).sort(byCode)) {
        if (obj[key] === undefined) continue;
        const member = write(obj[key]);
        if (member === null) return null;
        parts.push(`${JSON.stringify(key)}:${member}`);
      }
    }
    path.pop();
    return Array.isArray(value) ? `[${parts.join(',')}]` : `{${parts.join(',')}}`;
  };
  return write(x);
}

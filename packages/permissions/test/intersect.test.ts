// intersectPolicies (docs/contracts/permissions.md §2.10): per type and action allowed when both
// allow, two conditions joined with `and`; hidden and read-only fields the unions; a type one side
// lacks is absent unless that side has `all`; `all` only when both have it; a condition that
// `parseExpr` refuses never allows; the arguments are not changed.
import type { AccessPolicy, AccessRule, Expr, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { intersectPolicies, OWN_RECORDS } from '../src/index.ts';

const T1 = '0190e000-0000-7000-8000-000000000101';
const T2 = '0190e000-0000-7000-8000-000000000102';
const T3 = '0190e000-0000-7000-8000-000000000103';
const F1 = '0190e000-0000-7000-8000-000000000201';
const F2 = '0190e000-0000-7000-8000-000000000202';
const F3 = '0190e000-0000-7000-8000-000000000203';
const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const ACTIONS = ['read', 'create', 'update', 'delete'] as const;

const fieldIs = (field: string, value: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});
const when = (e: Expr): AccessRule => ({ allow: true, when: e });
const entry = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...over,
});
/** `systemPolicy()` of `@erp/records`: everything, for every type. */
const everything = (): AccessPolicy => ({ types: {}, all: entry() });

/** Both orders, and that neither argument was changed. */
function both(a: AccessPolicy, b: AccessPolicy): [AccessPolicy, AccessPolicy] {
  const [beforeA, beforeB] = [structuredClone(a), structuredClone(b)];
  const ab = intersectPolicies(a, b);
  const ba = intersectPolicies(b, a);
  expect(a).toEqual(beforeA);
  expect(b).toEqual(beforeB);
  return [ab, ba];
}

describe('intersectPolicies', () => {
  it('allows an action only when both sides allow it', () => {
    const a: AccessPolicy = { types: { [T1]: entry({ delete: DENY, update: DENY }) } };
    const b: AccessPolicy = { types: { [T1]: entry({ create: DENY, update: DENY }) } };
    for (const out of both(a, b)) {
      expect(out).toEqual({
        types: { [T1]: entry({ create: DENY, update: DENY, delete: DENY }) },
      });
    }
  });

  it('keeps a type only when both sides have an entry for it', () => {
    const a: AccessPolicy = { types: { [T1]: entry(), [T2]: entry() } };
    const b: AccessPolicy = { types: { [T2]: entry({ read: when(OWN_RECORDS) }), [T3]: entry() } };
    for (const out of both(a, b)) {
      expect(Object.keys(out.types)).toEqual([T2]);
      expect(out.all).toBeUndefined();
      expect(out.types[T2]?.read).toEqual(when(OWN_RECORDS));
    }
    // An entry that allows nothing is still an entry; the result allows nothing for it.
    const nothing: AccessPolicy = {
      types: { [T1]: entry({ read: DENY, create: DENY, update: DENY, delete: DENY }) },
    };
    for (const out of both(nothing, a)) {
      expect(out.types).toEqual({ [T1]: nothing.types[T1] });
    }
    // Nothing at all on one side gives nothing.
    for (const out of both({ types: {} }, a)) expect(out).toEqual({ types: {} });
  });

  it('lets `all` on one side stand for its entry of every type the other side has', () => {
    const narrow: AccessPolicy = {
      types: {
        [T1]: entry({ update: when(OWN_RECORDS), delete: DENY, hidden: [F1], readonly: [F2] }),
        [T2]: entry({ read: DENY, create: DENY, update: DENY, delete: DENY }),
      },
    };
    for (const out of both(everything(), narrow)) {
      expect(out).toEqual(narrow);
      expect(out.all).toBeUndefined();
    }
    // `all` that itself hides a field and refuses deleting: it counts for every type.
    const wide: AccessPolicy = { types: {}, all: entry({ delete: DENY, hidden: [F3] }) };
    for (const out of both(wide, narrow)) {
      expect(out.types[T1]).toEqual(
        entry({ update: when(OWN_RECORDS), delete: DENY, hidden: [F1, F3], readonly: [F2] }),
      );
      expect(out.types[T2]?.hidden).toEqual([F3]);
      expect(out.all).toBeUndefined();
    }
    // A side with `all` and its own entry for a type: the entry counts, not `all`.
    const mixed: AccessPolicy = { types: { [T1]: entry({ read: DENY }) }, all: entry() };
    for (const out of both(mixed, narrow)) expect(out.types[T1]?.read).toEqual(DENY);
  });

  it('gives `all` when both sides have it, intersected', () => {
    const a: AccessPolicy = { types: { [T1]: entry({ hidden: [F1] }) }, all: entry() };
    const b: AccessPolicy = { types: {}, all: entry({ update: DENY, readonly: [F2] }) };
    for (const out of both(a, b)) {
      expect(out.all).toEqual(entry({ update: DENY, readonly: [F2] }));
      expect(out.types).toEqual({ [T1]: entry({ update: DENY, hidden: [F1], readonly: [F2] }) });
    }
    for (const out of both(everything(), everything())) expect(out).toEqual(everything());
  });

  it('joins two conditions with `and` and keeps one beside an unconditional rule', () => {
    const todo = fieldIs(F1, 'todo');
    const a: AccessPolicy = {
      types: { [T1]: entry({ read: when(OWN_RECORDS), update: when(todo), create: ALLOW }) },
    };
    const b: AccessPolicy = {
      types: { [T1]: entry({ read: when(todo), update: ALLOW, create: when(todo) }) },
    };
    const [ab, ba] = both(a, b);
    expect(ab.types[T1]?.read).toEqual({
      allow: true,
      when: { v: 1, root: { op: 'and', args: [OWN_RECORDS.root, todo.root] } },
    });
    expect(ba.types[T1]?.read).toEqual({
      allow: true,
      when: { v: 1, root: { op: 'and', args: [todo.root, OWN_RECORDS.root] } },
    });
    for (const out of [ab, ba]) {
      expect(out.types[T1]?.update).toEqual(when(todo));
      expect(out.types[T1]?.create).toEqual(when(todo));
      expect(out.types[T1]?.delete).toEqual(ALLOW);
    }
    // The result holds no object of the arguments: changing it changes neither side.
    const read = ab.types[T1]?.read.when as Expr;
    (read.root as { op: string }).op = 'or';
    const update = ab.types[T1]?.update.when as Expr;
    (update.root as { op: string }).op = 'ne';
    expect(a.types[T1]?.read).toEqual(when(OWN_RECORDS));
    expect(a.types[T1]?.update).toEqual(when(todo));
  });

  it('ignores `when` beside a refusal', () => {
    const a: AccessPolicy = {
      types: { [T1]: entry({ read: { allow: false, when: OWN_RECORDS } }) },
    };
    for (const out of both(a, { types: { [T1]: entry() } })) {
      expect(out.types[T1]?.read).toEqual(DENY);
    }
  });

  it('keeps a condition that names a field hidden on the other side, and hides that field', () => {
    const a: AccessPolicy = {
      types: { [T1]: entry({ read: when(fieldIs(F1, 'open')), readonly: [F1, F2] }) },
    };
    const b: AccessPolicy = { types: { [T1]: entry({ hidden: [F1], readonly: [F3] }) } };
    for (const out of both(a, b)) {
      expect(out.types[T1]?.read).toEqual(when(fieldIs(F1, 'open')));
      expect(out.types[T1]?.hidden).toEqual([F1]);
      // A hidden id is never also read-only; each id once, ascending.
      expect(out.types[T1]?.readonly).toEqual([F2, F3]);
    }
  });

  it('never allows through a condition that `parseExpr` refuses', () => {
    const broken = { v: 1, root: { op: 'no such operator' } } as unknown as Expr;
    const deep = (n: number): Expr['root'] =>
      n === 0 ? OWN_RECORDS.root : { op: 'and', args: [deep(n - 1)] };
    const a: AccessPolicy = {
      types: { [T1]: entry({ read: when(broken), update: when(broken), delete: when(broken) }) },
    };
    for (const out of both(a, { types: { [T1]: entry({ update: when(OWN_RECORDS) }) } })) {
      expect(out.types[T1]?.read).toEqual(DENY);
      expect(out.types[T1]?.update).toEqual(DENY);
      expect(out.types[T1]?.delete).toEqual(DENY);
      expect(out.types[T1]?.create).toEqual(ALLOW);
    }
    // Two conditions each accepted alone, joined too deep: refused, never unconditional.
    let depth = 1;
    let accepted: Expr | null = null;
    for (; depth < 200; depth += 1) {
      const candidate: Expr = { v: 1, root: deep(depth) };
      const alone = intersectPolicies(
        { types: { [T1]: entry({ read: when(candidate) }) } },
        { types: { [T1]: entry() } },
      );
      if (alone.types[T1]?.read.allow !== true) break;
      accepted = candidate;
    }
    expect(accepted).not.toBeNull();
    const joined = intersectPolicies(
      { types: { [T1]: entry({ read: when(accepted as Expr) }) } },
      { types: { [T1]: entry({ read: when(accepted as Expr) }) } },
    );
    expect(joined.types[T1]?.read).toEqual(DENY);
    for (const action of ACTIONS.slice(1)) expect(joined.types[T1]?.[action]).toEqual(ALLOW);
  });
});

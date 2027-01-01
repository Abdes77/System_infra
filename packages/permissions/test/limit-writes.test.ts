// limitWrites (docs/contracts/permissions.md §2.17): records of the listed types alone are added and
// changed; reading, exporting and deleting stay for every type. Three laws over generated policies,
// and a table of every action for a listed type, another type and `all`.
import type { AccessPolicy, AccessRule, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  buildAccessPolicy,
  limitWrites,
  namedRule,
  type RoleDef,
  readOnlyPolicy,
} from '../src/index.ts';

const typeId = (n: number) => `0190e000-0000-7000-8000-00000000010${n}`;
const LISTED = typeId(1);
const OTHER = typeId(2);
const TYPES = [1, 2, 3, 4, 5].map(typeId);
const FIELDS = [1, 2, 3].map((n) => `0190e000-0000-7000-8000-00000000020${n}`);
const USER = '0190e000-0000-7000-8000-000000000301';
const DENY = { allow: false };
const FOUR = ['read', 'create', 'update', 'delete'] as const;
const KEPT = ['read', 'delete'] as const;
const CLOSED = ['create', 'update'] as const;
const own = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
} as const;

/** A repeatable source of numbers from 0 up to `n`, without it (mulberry32). */
function dice(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

function ruleOf(roll: (n: number) => number): AccessRule {
  const kind = roll(5);
  if (kind === 0) return { allow: false };
  if (kind === 1) return { allow: true, when: own };
  if (kind === 2) {
    const action = (['read', 'update', undefined] as const)[roll(3)];
    const field = FIELDS[roll(FIELDS.length)] as string;
    return { allow: true, when: own, via: [action ? { field, action } : { field }] };
  }
  return { allow: true };
}

function entryOf(roll: (n: number) => number): TypePolicy {
  const some = () => FIELDS.filter(() => roll(3) === 0);
  const entry: TypePolicy = {
    read: ruleOf(roll),
    create: ruleOf(roll),
    update: ruleOf(roll),
    delete: ruleOf(roll),
    hidden: some(),
    readonly: some(),
  };
  if (roll(2) === 0) {
    const keys = ['export', 'approve', 'post'].filter(() => roll(2) === 0);
    entry.actions = Object.fromEntries(keys.map((key) => [key, ruleOf(roll)]));
  }
  return entry;
}

/** 400 policies and lists: with and without `all`, lists that name types the policy has not. */
const CASES = Array.from({ length: 400 }, (_, seed) => {
  const roll = dice(seed + 1);
  const types = Object.fromEntries(
    TYPES.filter(() => roll(3) > 0).map((id) => [id, entryOf(roll)] as const),
  );
  const policy: AccessPolicy = roll(3) === 0 ? { types, all: entryOf(roll) } : { types };
  return { policy, list: TYPES.filter(() => roll(2) === 0) };
});

const entry = (policy: AccessPolicy, id: string): TypePolicy | undefined =>
  Object.hasOwn(policy.types, id) ? policy.types[id] : policy.all;
/** Every type a policy can be asked for, one it does not name included. */
const ASKED = [...TYPES, '0190e000-0000-7000-8000-000000000999'];
const NAMED = ['export', 'approve', 'post', 'never_named'];

describe('limitWrites: three laws over generated policies', () => {
  it('has cases of every form', () => {
    expect(CASES.some(({ policy }) => policy.all !== undefined)).toBe(true);
    expect(CASES.some(({ policy }) => policy.all === undefined)).toBe(true);
    expect(CASES.some(({ list }) => list.length === 0)).toBe(true);
    expect(
      CASES.some(({ policy, list }) => list.some((id) => !Object.hasOwn(policy.types, id))),
    ).toBe(true);
  });

  it('1. never opens anything: each rule is the one before or none', () => {
    for (const { policy, list } of CASES) {
      const out = limitWrites(policy, list);
      for (const id of ASKED) {
        const before = entry(policy, id);
        const after = entry(out, id);
        expect(after === undefined).toBe(before === undefined);
        if (!before || !after) continue;
        for (const action of FOUR) {
          if (after[action].allow) expect(after[action]).toEqual(before[action]);
        }
        for (const key of NAMED) {
          const rule = namedRule(after, key);
          if (rule.allow) expect(rule).toEqual(namedRule(before, key));
        }
      }
    }
  });

  it('2. twice is once', () => {
    for (const { policy, list } of CASES) {
      const once = limitWrites(policy, list);
      expect(limitWrites(once, list)).toEqual(once);
    }
  });

  it('3. reading, exporting and deleting, hidden and read-only fields are untouched', () => {
    for (const { policy, list } of CASES) {
      const out = limitWrites(policy, list);
      for (const id of ASKED) {
        const before = entry(policy, id);
        const after = entry(out, id);
        if (!before || !after) continue;
        for (const action of KEPT) expect(after[action]).toEqual(before[action]);
        expect(namedRule(after, 'export')).toEqual(namedRule(before, 'export'));
        expect(after.hidden).toEqual(before.hidden);
        expect(after.readonly).toEqual(before.readonly);
      }
    }
  });

  it('leaves the listed types as they are and closes every other', () => {
    for (const { policy, list } of CASES) {
      const out = limitWrites(policy, list);
      for (const id of ASKED) {
        const before = entry(policy, id);
        const after = entry(out, id);
        if (!before || !after) continue;
        if (list.includes(id)) expect(after).toEqual(before);
        else for (const action of CLOSED) expect(after[action]).toEqual(DENY);
      }
    }
  });

  it('does not change its argument and shares no object with it', () => {
    const objects = (value: unknown, into = new Set<object>()): Set<object> => {
      if (typeof value === 'object' && value !== null && value !== own && value !== own.root) {
        into.add(value);
        for (const [key, child] of Object.entries(value)) if (key !== 'when') objects(child, into);
      }
      return into;
    };
    for (const { policy, list } of CASES) {
      const before = structuredClone(policy);
      const out = limitWrites(policy, list);
      expect(policy).toEqual(before);
      const held = objects(policy);
      for (const object of objects(out)) expect(held.has(object)).toBe(false);
    }
  });
});

describe('limitWrites: what each action becomes', () => {
  const full = (): TypePolicy => ({
    read: { allow: true },
    create: { allow: true },
    update: { allow: true, when: own },
    delete: { allow: true, when: own },
    hidden: [],
    readonly: [],
    actions: { export: { allow: true, when: own }, approve: { allow: true } },
  });
  const policy: AccessPolicy = { types: { [LISTED]: full(), [OTHER]: full() }, all: full() };
  const out = limitWrites(policy, [LISTED]);
  const rule = (of: TypePolicy | undefined, action: string): AccessRule | undefined =>
    (FOUR as readonly string[]).includes(action)
      ? of?.[action as (typeof FOUR)[number]]
      : of && namedRule(of, action);

  it.each([
    ['create', true, false, false],
    ['read', true, true, true],
    ['update', true, false, false],
    ['delete', true, true, true],
    ['export', true, true, true],
    ['approve', true, false, false],
  ])('%s: listed %s, another type %s, `all` %s', (action, listed, other, all) => {
    const asked = [
      [out.types[LISTED], listed],
      [out.types[OTHER], other],
      [out.all, all],
    ] as const;
    for (const [of, open] of asked) {
      expect(rule(of, action)).toEqual(open ? rule(full(), action) : DENY);
    }
  });

  it('writes a listed type out of `all` with its rule, so that it stays open', () => {
    const made = limitWrites({ types: {}, all: full() }, [LISTED]);
    expect(Object.keys(made.types)).toEqual([LISTED]);
    expect(made.types[LISTED]).toEqual(full());
    expect(made.all?.create).toEqual(DENY);
  });

  it('gives no type to a policy without `all` that has no entry for it', () => {
    expect(limitWrites({ types: {} }, [LISTED])).toEqual({ types: {} });
  });

  it('an empty list closes every type', () => {
    const made = limitWrites(policy, []);
    for (const of of [...Object.values(made.types), made.all]) {
      for (const action of CLOSED) expect(of?.[action]).toEqual(DENY);
    }
  });

  it('adds no `actions` to an entry without them, whose export stays its reading', () => {
    const roles: RoleDef[] = [
      {
        id: '0190e000-0000-7000-8000-000000000001',
        grants: {},
        rules: { [OTHER]: { read: { allow: true, when: own }, create: { allow: true } } },
      },
    ];
    const made = limitWrites(buildAccessPolicy(roles, { id: USER }), [LISTED]);
    const of = made.types[OTHER] as TypePolicy;
    expect('actions' in of).toBe(false);
    expect(namedRule(of, 'export')).toEqual(of.read);
    expect(of.create).toEqual(DENY);
  });

  it('within a read-only policy it changes nothing', () => {
    const readOnly = readOnlyPolicy({ types: policy.types });
    expect(limitWrites(readOnly, [LISTED])).toEqual(readOnly);
  });
});

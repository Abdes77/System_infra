// Named actions (docs/contracts/permissions.md §1.3, §2.2, §2.13; design part 12, 2.14): a role
// carries rules per action key beside the four actions; `export` absent is the role's `read`;
// the policy holds the union per key; `namedRule` reads a key; `actionPolicy` is what both `read`
// and one key allow, never more than `read`. Pure: no database, no clock.
import { evaluate } from '@erp/records/expr';
import {
  type AccessPolicy,
  type AccessRule,
  type Expr,
  type ExprNode,
  effectivePolicy,
  type SchemaView,
  type TypePolicy,
} from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  actionPolicy,
  buildAccessPolicy,
  EXPORT_ACTION,
  NAMED_ACTION_PATTERN,
  NAMED_ACTIONS_MAX,
  namedRule,
  OWN_RECORDS,
  type RoleDef,
  type TypeRule,
} from '../src/index.ts';
import { fieldId, OTHER, sampleType, UNKNOWN, USER } from './contract/support.ts';

const T = '0190e000-0000-7000-8000-0000000000b1';
const T2 = '0190e000-0000-7000-8000-0000000000b2';
const F1 = '0190e000-0000-7000-8000-0000000000c1';
const F2 = '0190e000-0000-7000-8000-0000000000c2';
const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const FALSE: Expr = { v: 1, root: { op: 'or', args: [] } };
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const own: ExprNode = OWN_RECORDS.root;
const isValue = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const todo = isValue(F1, 'todo');
const done = isValue(F1, 'done');
const cond = (root: ExprNode): AccessRule => ({ allow: true, when: expr(root) });
const roleOf = (n: number, rules: Record<string, TypeRule>, extra: Partial<RoleDef> = {}) =>
  ({ id: `0190e000-0000-7000-8000-00000000000${n}`, grants: {}, rules, ...extra }) as RoleDef;
const policyOf = (...roles: RoleDef[]): AccessPolicy => buildAccessPolicy(roles, { id: USER });
const typeOf = (...roles: RoleDef[]): TypePolicy => policyOf(...roles).types[T] as TypePolicy;
const entry = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...over,
});

describe('the constants (§1.3)', () => {
  it('names the key pattern, the cap and the export key', () => {
    expect(EXPORT_ACTION).toBe('export');
    expect(NAMED_ACTIONS_MAX).toBe(20);
    for (const ok of ['export', 'approve', 'post_2', `a${'b'.repeat(39)}`]) {
      expect(NAMED_ACTION_PATTERN.test(ok), ok).toBe(true);
    }
    for (const bad of ['', 'Export', '2x', '_x', 'a-b', '__proto__', `a${'b'.repeat(40)}`]) {
      expect(NAMED_ACTION_PATTERN.test(bad), bad).toBe(false);
    }
  });
});

describe('buildAccessPolicy with named actions (§2.2)', () => {
  it('gives a policy without `actions` for roles without them, as before', () => {
    const roles = [
      roleOf(1, { [T]: { read: cond(own), update: ALLOW, fields: { [F2]: 'hidden' } } }),
      roleOf(2, { [T]: { read: { allow: true, via: [{ field: F2 }] } }, [T2]: { read: ALLOW } }),
    ];
    const policy = policyOf(...roles);
    for (const p of Object.values(policy.types)) expect('actions' in p).toBe(false);
  });

  it('sets `actions` only on the types a role has them for, with `export` always present', () => {
    const policy = policyOf(
      roleOf(1, { [T]: { read: cond(own), actions: { approve: ALLOW } }, [T2]: { read: ALLOW } }),
    );
    expect(Object.keys(policy.types[T]?.actions ?? {})).toEqual(['approve', 'export']);
    expect(policy.types[T]?.actions?.export).toEqual(policy.types[T]?.read);
    expect('actions' in (policy.types[T2] as TypePolicy)).toBe(false);
    // An empty map: `export` is the read, nothing else.
    expect(typeOf(roleOf(1, { [T]: { read: cond(own), actions: {} } })).actions).toEqual({
      export: cond(own),
    });
  });

  it('unites each key like the four actions: conditions in role-id order, unconditional absorbs', () => {
    const a = roleOf(2, { [T]: { actions: { approve: cond(done) } } });
    const b = roleOf(1, { [T]: { actions: { approve: cond(own) } } });
    const both = typeOf(a, b);
    expect(both.actions?.approve).toEqual({
      allow: true,
      when: expr({ op: 'or', args: [own, done] }),
    });
    expect(typeOf(b, a)).toEqual(both);
    const c = roleOf(3, { [T]: { actions: { approve: ALLOW } } });
    expect(typeOf(a, b, c).actions?.approve).toEqual(ALLOW);
  });

  it('unites link rules per key, branches in role order, as for `read`', () => {
    const a = roleOf(1, { [T]: { actions: { approve: { allow: true, via: [{ field: F2 }] } } } });
    const b = roleOf(2, {
      [T]: { actions: { approve: { allow: true, when: expr(todo), via: [{ field: F2 }] } } },
    });
    expect(typeOf(a, b).actions?.approve).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: F2 }, { field: F2, when: expr(todo) }],
    });
    const plain = roleOf(3, { [T]: { actions: { approve: cond(own) } } });
    expect(typeOf(a, plain).actions?.approve).toEqual({
      allow: true,
      when: expr(own),
      via: [{ field: F2 }],
    });
    // A read with branches carries them into `export` when the role has no `export` rule.
    const viaRead = roleOf(4, {
      [T]: { read: { allow: true, via: [{ field: F2 }] }, actions: {} },
    });
    expect(typeOf(viaRead).actions?.export).toEqual(typeOf(viaRead).read);
  });

  it('reads `export` absent as the role’s `read`, so the policy’s `export` equals its `read`', () => {
    const reader = roleOf(1, { [T]: { read: cond(own) } });
    const approver = roleOf(2, { [T]: { read: cond(todo), actions: { approve: ALLOW } } });
    const p = typeOf(reader, approver);
    expect(p.actions?.export).toEqual(p.read);
    expect(p.read).toEqual({ allow: true, when: expr({ op: 'or', args: [own, todo] }) });
    expect(namedRule(p, EXPORT_ACTION)).toEqual(p.read);
  });

  it('removes `export` for one role with `{ allow: false }`, the others keep theirs', () => {
    const noExport = roleOf(1, { [T]: { read: ALLOW, actions: { export: DENY } } });
    const reader = roleOf(2, { [T]: { read: cond(own) } });
    const p = typeOf(noExport, reader);
    expect(p.read).toEqual(ALLOW);
    expect(p.actions?.export).toEqual(cond(own));
    expect(typeOf(noExport).actions?.export).toEqual(DENY);
    // A narrower `export` than `read`.
    const narrow = roleOf(3, { [T]: { read: ALLOW, actions: { export: cond(own) } } });
    expect(typeOf(narrow).actions?.export).toEqual(cond(own));
  });

  it('denies an unknown key: no role contributes it, a role without the key gives nothing', () => {
    const p = typeOf(
      roleOf(1, { [T]: { read: ALLOW, create: ALLOW } }),
      roleOf(2, { [T]: { read: ALLOW, actions: { approve: cond(own) } } }),
    );
    expect(namedRule(p, 'post')).toEqual(DENY);
    expect(p.actions?.approve).toEqual(cond(own));
    expect(namedRule(typeOf(roleOf(1, { [T]: { read: ALLOW } })), 'approve')).toEqual(DENY);
  });

  it('fails closed on refused conditions and malformed maps', () => {
    const reader = roleOf(2, { [T]: { read: cond(own) } });
    // A refused condition contributes nothing, for `export` too.
    const broken = roleOf(1, {
      [T]: {
        read: ALLOW,
        actions: {
          export: { allow: true, when: 'x' } as never,
          approve: { allow: true, when: { v: 2 } } as never,
        },
      },
    });
    expect(typeOf(broken, reader).actions).toEqual({ approve: DENY, export: cond(own) });
    // A role variable with unusable attributes is refused (§2.1).
    const byGroup = roleOf(3, {
      [T]: {
        actions: {
          approve: cond({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.groups' }] }),
        },
      },
    });
    const bad = buildAccessPolicy([byGroup], { id: USER, groups: 'g' as never }).types[T];
    expect(bad?.actions?.approve).toEqual(DENY);
    const good = buildAccessPolicy([byGroup], { id: USER, groups: [OTHER] }).types[T];
    expect(good?.actions?.approve).toEqual(
      cond({ op: 'in', left: { field: 'ownerId' }, right: [{ value: OTHER }] }),
    );
    // A malformed map gives the role nothing, `export` included.
    const tooMany = Object.fromEntries(
      Array.from({ length: NAMED_ACTIONS_MAX + 1 }, (_, i) => [`k${i}`, ALLOW]),
    );
    for (const actions of [[], null, 'export', { 'Bad key': ALLOW }, tooMany]) {
      const role = roleOf(1, { [T]: { read: ALLOW, actions: actions as never } });
      const p = typeOf(role, reader);
      expect(p.read, JSON.stringify(actions)).toEqual(ALLOW);
      expect(p.actions, JSON.stringify(actions)).toEqual({ export: cond(own) });
    }
    // Exactly twenty keys are fine.
    const twenty = Object.fromEntries(
      Array.from({ length: NAMED_ACTIONS_MAX }, (_, i) => [`k${i}`, ALLOW]),
    );
    const p = typeOf(roleOf(1, { [T]: { read: ALLOW, actions: twenty } }));
    expect(Object.keys(p.actions ?? {})).toHaveLength(NAMED_ACTIONS_MAX + 1);
    // Unexpanded tag rules give nothing (§1.4), named actions included.
    const tagged = roleOf(
      1,
      { [T]: { read: ALLOW, actions: { approve: ALLOW } } },
      { tagRules: { secret: 'hidden' } },
    );
    expect(typeOf(tagged, reader).actions).toBeUndefined();
    expect(namedRule(typeOf(tagged, reader), 'approve')).toEqual(DENY);
  });

  it('is independent of the order of roles and does not change them', () => {
    const roles = [
      roleOf(1, { [T]: { read: cond(own), actions: { approve: cond(todo), export: DENY } } }),
      roleOf(2, {
        [T]: { read: cond(done), actions: { approve: { allow: true, via: [{ field: F2 }] } } },
      }),
      roleOf(3, { [T]: { read: ALLOW } }),
    ];
    const before = structuredClone(roles);
    const forward = policyOf(...roles);
    expect(policyOf(...[...roles].reverse())).toEqual(forward);
    expect(roles).toEqual(before);
    // The `export` rule shares no object with `read`.
    const p = forward.types[T] as TypePolicy;
    expect(p.actions?.export).toEqual(p.read);
    expect(p.actions?.export).not.toBe(p.read);
  });
});

describe('namedRule', () => {
  it('returns the entry of a key, `read` for an absent `export`, and denies any other absent key', () => {
    const approve = cond(own);
    const p = entry({ read: cond(todo), actions: { approve } });
    expect(namedRule(p, 'approve')).toBe(approve);
    expect(namedRule(p, EXPORT_ACTION)).toBe(p.read);
    expect(namedRule(p, 'post')).toEqual(DENY);
    expect(namedRule(entry({ read: cond(todo) }), EXPORT_ACTION)).toEqual(cond(todo));
    expect(namedRule(entry(), 'approve')).toEqual(DENY);
    expect(namedRule(entry({ actions: { export: DENY } }), EXPORT_ACTION)).toEqual(DENY);
    // Inherited members are no keys.
    expect(namedRule(entry({ actions: {} }), 'constructor')).toEqual(DENY);
    expect(namedRule(entry({ actions: { approve: null as never } }), 'approve')).toEqual(DENY);
  });
});

describe('actionPolicy', () => {
  const sample = sampleType('json');
  const choice = fieldId(sample, 'choice');
  const now = '2026-12-18T00:00:00.000Z';
  const rows = [USER, OTHER, null].flatMap((ownerId) =>
    ['todo', 'done'].map((value) => ({ id: UNKNOWN, ownerId, values: { [choice]: value } })),
  );
  const allows = (rule: AccessRule, row: (typeof rows)[number]): boolean =>
    rule.allow === true &&
    rule.via === undefined &&
    (rule.when === undefined ||
      evaluate(rule.when, { type: sample, row }, { user: { id: USER }, now }));
  const on = (value: string): ExprNode => isValue(choice, value);

  it('keeps an unconditional read’s export rule, joins two conditions with `and`', () => {
    const p: AccessPolicy = {
      types: {
        [T]: entry({ actions: { export: cond(own) }, hidden: [F2], readonly: [F1] }),
        [T2]: entry({ read: cond(on('todo')), actions: { export: cond(own) } }),
      },
    };
    const before = structuredClone(p);
    const out = actionPolicy(p, EXPORT_ACTION);
    expect(p).toEqual(before);
    expect(out.types[T]).toEqual({
      read: cond(own),
      create: DENY,
      update: DENY,
      delete: DENY,
      hidden: [F2],
      readonly: [F1],
    });
    expect(out.types[T2]?.read).toEqual(cond({ op: 'and', args: [on('todo'), own] }));
    expect(out.all).toBeUndefined();
  });

  it('gives `read` itself when the key is absent as `export`, and nothing for an unknown key', () => {
    const p: AccessPolicy = { types: { [T]: entry({ read: cond(own) }) }, all: entry() };
    const out = actionPolicy(p, EXPORT_ACTION);
    expect(out.types[T]?.read).toEqual(cond(own));
    expect(out.all?.read).toEqual(ALLOW);
    for (const action of ['create', 'update', 'delete'] as const) {
      expect(out.all?.[action]).toEqual(DENY);
    }
    const unknown = actionPolicy(p, 'approve');
    expect(unknown.types[T]?.read).toEqual(DENY);
    expect(unknown.all?.read).toEqual(DENY);
    // No `actions` in the result: its `export` is its `read`.
    expect(
      'actions' in
        (actionPolicy({ types: { [T]: entry({ actions: { approve: ALLOW } }) } }, 'approve').types[
          T
        ] as TypePolicy),
    ).toBe(false);
  });

  it('refuses when either side refuses, or a condition is refused', () => {
    const cases: [AccessRule, AccessRule][] = [
      [DENY, ALLOW],
      [ALLOW, DENY],
      [cond(own), { allow: true, when: 'x' } as never],
      [{ allow: true, when: { v: 2 } } as never, ALLOW],
      [ALLOW, { allow: true, when: expr(own), via: 'x' } as never],
    ];
    for (const [read, exp] of cases) {
      const out = actionPolicy(
        { types: { [T]: entry({ read, actions: { export: exp } }) } },
        EXPORT_ACTION,
      );
      expect(out.types[T]?.read, JSON.stringify([read, exp])).toEqual(DENY);
    }
  });

  it('joins branches only beside an unconditional side or an equal rule (fail closed)', () => {
    const viaRead: AccessRule = { allow: true, when: expr(own), via: [{ field: F2 }] };
    const joined = (read: AccessRule, exp: AccessRule | undefined): AccessRule | undefined =>
      actionPolicy(
        {
          types: { [T]: entry(exp === undefined ? { read } : { read, actions: { export: exp } }) },
        },
        EXPORT_ACTION,
      ).types[T]?.read;
    expect(joined(viaRead, undefined)).toEqual(viaRead);
    expect(joined(viaRead, structuredClone(viaRead))).toEqual(viaRead);
    expect(joined(viaRead, ALLOW)).toEqual(viaRead);
    expect(joined(ALLOW, viaRead)).toEqual(viaRead);
    expect(joined(viaRead, cond(todo))).toEqual(DENY);
    expect(joined(cond(todo), viaRead)).toEqual(DENY);
    // A rule with branches and no `when` reads as the false condition.
    expect(joined(ALLOW, { allow: true, via: [{ field: F2 }] })).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: F2 }],
    });
    // The result shares no object with the argument.
    const p: AccessPolicy = { types: { [T]: entry({ read: viaRead }) } };
    const out = actionPolicy(p, EXPORT_ACTION);
    expect(out.types[T]?.read.via).not.toBe(viaRead.via);
    out.types[T]?.read.via?.push({ field: F1 });
    out.types[T]?.hidden.push(F1);
    expect(p.types[T]?.read).toEqual({ allow: true, when: expr(own), via: [{ field: F2 }] });
    expect(p.types[T]?.hidden).toEqual([]);
  });

  it('never allows a record that `read` does not allow, from roles', () => {
    const conditions: (AccessRule | undefined)[] = [
      undefined,
      ALLOW,
      DENY,
      cond(own),
      cond(on('done')),
      cond({ op: 'not', arg: own }),
      { allow: true, when: 'x' } as never,
    ];
    const reads: AccessRule[] = [ALLOW, cond(own), cond(on('todo')), DENY];
    for (const read of reads) {
      for (const exp of conditions) {
        const rule: TypeRule = exp === undefined ? { read } : { read, actions: { export: exp } };
        const policy = buildAccessPolicy([roleOf(1, { [sample.id]: rule })], { id: USER });
        const p = policy.types[sample.id] as TypePolicy;
        const out = actionPolicy(policy, EXPORT_ACTION).types[sample.id] as TypePolicy;
        for (const row of rows) {
          const label = `${JSON.stringify([read, exp])} on ${JSON.stringify(row)}`;
          if (allows(out.read, row)) {
            expect(allows(p.read, row), label).toBe(true);
            expect(allows(namedRule(p, EXPORT_ACTION), row), label).toBe(true);
          }
          if (allows(p.read, row) && allows(namedRule(p, EXPORT_ACTION), row)) {
            expect(allows(out.read, row), label).toBe(true);
          }
        }
      }
    }
  });
});

describe('effectivePolicy keeps named actions', () => {
  it('passes `actions` through with or without computed fields', () => {
    const sample = sampleType('json');
    const p: AccessPolicy = {
      types: { [sample.id]: entry({ actions: { export: cond(own), approve: DENY } }) },
    };
    const plain: SchemaView = { types: [sample] };
    expect(effectivePolicy(p, plain).types[sample.id]?.actions).toEqual(
      p.types[sample.id]?.actions,
    );
    const number = sample.fields.find((f) => f.type === 'number');
    if (number === undefined) throw new Error('the sample type has no number field');
    const withComputed: SchemaView = {
      types: [
        {
          ...sample,
          fields: [
            ...sample.fields,
            {
              id: '0190e000-0000-7000-8000-0000000000d1',
              key: 'twice',
              type: 'number',
              computed: { formula: `${number.key} * 2` },
            },
          ],
        },
      ],
    };
    const out = effectivePolicy(p, withComputed).types[sample.id];
    expect(out?.actions).toEqual(p.types[sample.id]?.actions);
    expect(out?.readonly).toContain('0190e000-0000-7000-8000-0000000000d1');
  });
});

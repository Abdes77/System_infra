// `buildServicePolicy` (docs/contracts/permissions.md §2.11; design part 8, 2.27): the policy of a
// run as a role, with every condition on `user.id` made the one that allows least where it stands.
import { type Expr, type ExprNode, evaluate } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  buildServicePolicy,
  OWN_RECORDS,
  type RoleDef,
  type TypeRule,
} from '../src/index.ts';
import { fieldId, OTHER, sampleType, UNKNOWN, USER } from './contract/support.ts';

const T = '0190e000-0000-7000-8000-0000000000a1';
const U = '0190e000-0000-7000-8000-0000000000a2';
const NEVER: ExprNode = { op: 'empty', arg: { field: 'id' } };
const ALWAYS: ExprNode = { op: 'not', arg: NEVER };
const own: ExprNode = OWN_RECORDS.root;
const todo: ExprNode = { op: 'eq', left: { field: 'choice' }, right: { value: 'todo' } };
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const OWN_RULE = { allow: true, when: OWN_RECORDS };
const roleOf = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: `0190e000-0000-7000-8000-00000000000${n}`,
  grants: {},
  rules,
});
/** The `read` rule a role with this read condition gives a run as the role. */
const readOf = (when: unknown) =>
  buildServicePolicy([roleOf(1, { [T]: { read: { allow: true, when } as never } })]).types[T]?.read;

describe('buildServicePolicy rewrites a condition on user.id (§2.11)', () => {
  it.each<[string, ExprNode, ExprNode]>([
    ['eq', own, NEVER],
    ['ne', { op: 'ne', left: { var: 'user.id' }, right: { field: 'ownerId' } }, NEVER],
    [
      'in',
      { op: 'in', left: { field: 'ownerId' }, right: [{ value: OTHER }, { var: 'user.id' }] },
      NEVER,
    ],
    ['empty', { op: 'empty', arg: { var: 'user.id' } }, NEVER],
    ['not', { op: 'not', arg: own }, { op: 'not', arg: ALWAYS }],
    [
      'not not',
      { op: 'not', arg: { op: 'not', arg: own } },
      { op: 'not', arg: { op: 'not', arg: NEVER } },
    ],
    ['and', { op: 'and', args: [todo, own] }, { op: 'and', args: [todo, NEVER] }],
    [
      'or',
      { op: 'or', args: [own, { op: 'not', arg: own }, todo] },
      { op: 'or', args: [NEVER, { op: 'not', arg: ALWAYS }, todo] },
    ],
    [
      'not of an and with a not inside',
      { op: 'not', arg: { op: 'and', args: [own, { op: 'not', arg: { op: 'or', args: [own] } }] } },
      {
        op: 'not',
        arg: { op: 'and', args: [ALWAYS, { op: 'not', arg: { op: 'or', args: [NEVER] } }] },
      },
    ],
  ])('%s', (_, root, rewritten) => {
    expect(readOf(expr(root))).toEqual({ allow: true, when: expr(rewritten) });
  });

  it('rewrites at every depth of not that parseExpr takes, in every operand position', () => {
    const forms: ExprNode[] = [
      own,
      { op: 'ne', left: { var: 'user.id' }, right: { field: 'ownerId' } },
      {
        op: 'hasAny',
        left: { field: 'ownerId' },
        right: [{ value: OTHER }, { var: 'user.id' }],
      },
      { op: 'empty', arg: { var: 'user.id' } },
    ];
    /** `node` under `depth` nots, each over an `and` or `or` with `todo` when `mixed`. */
    const under = (node: ExprNode, depth: number, mixed: boolean): ExprNode => {
      let n = node;
      for (let i = 0; i < depth; i++) {
        const arg: ExprNode = mixed ? { op: i % 2 === 0 ? 'and' : 'or', args: [n, todo] } : n;
        n = { op: 'not', arg };
      }
      return n;
    };
    let cases = 0;
    // The deepest each shape can go while the rewritten form stays within EXPR_MAX_DEPTH.
    for (const [mixed, deepest] of [
      [false, 8],
      [true, 4],
    ] as const) {
      for (let depth = 0; depth <= deepest; depth++) {
        const replaced = depth % 2 === 0 ? NEVER : ALWAYS;
        for (const form of forms) {
          const label = `${depth} nots${mixed ? ', mixed' : ''}: ${JSON.stringify(form)}`;
          expect(readOf(expr(under(form, depth, mixed))), label).toEqual({
            allow: true,
            when: expr(under(replaced, depth, mixed)),
          });
          cases += 1;
        }
      }
    }
    expect(cases).toBe(4 * (9 + 5));
  });

  it('keeps a condition without user.id as it is', () => {
    const now: ExprNode = { op: 'lt', left: { field: 'createdAt' }, right: { var: 'now' } };
    const keep = expr({ op: 'and', args: [todo, { op: 'not', arg: now }, NEVER] });
    expect(readOf(keep)).toEqual({ allow: true, when: keep });
    expect(readOf(undefined)).toEqual({ allow: true });
  });

  it('keeps a refused condition refused: it never allows (§2.6)', () => {
    expect(readOf({ v: 2, root: own })).toEqual({ allow: false });
    expect(readOf({ v: 1, root: { op: 'eq', left: { var: 'user.id' } } })).toEqual({
      allow: false,
    });
    expect(readOf('ownerId = user.id')).toEqual({ allow: false });
    // Nine `not`s over `ownerId = user.id` are depth 10; `not NEVER` in its place is depth 11,
    // which `parseExpr` refuses, so the rule allows nothing rather than everything.
    let deep: ExprNode = own;
    for (let i = 0; i < 9; i++) deep = { op: 'not', arg: deep };
    expect(
      buildAccessPolicy([roleOf(1, { [T]: { read: { allow: true, when: expr(deep) } } })], {
        id: USER,
      }).types[T]?.read.allow,
    ).toBe(true);
    expect(readOf(expr(deep))).toEqual({ allow: false });
  });

  it('combines several roles as buildAccessPolicy does, without user.id', () => {
    const roles = [
      roleOf(3, { [T]: { read: { allow: true }, update: { allow: true, when: expr(todo) } } }),
      roleOf(1, {
        [T]: { update: { allow: true, when: OWN_RECORDS }, fields: { f: 'readonly' } },
        [U]: {
          read: { allow: true, when: OWN_RECORDS },
          delete: { allow: false, when: OWN_RECORDS },
        },
      }),
      roleOf(2, { [U]: { read: { allow: true, when: expr({ op: 'not', arg: own }) } } }),
    ];
    const policy = buildServicePolicy(roles);
    expect(policy).toEqual({
      types: {
        [T]: {
          read: { allow: true },
          create: { allow: false },
          update: { allow: true, when: expr({ op: 'or', args: [NEVER, todo] }) },
          delete: { allow: false },
          hidden: [],
          readonly: [],
        },
        [U]: {
          read: {
            allow: true,
            when: expr({ op: 'or', args: [NEVER, { op: 'not', arg: ALWAYS }] }),
          },
          create: { allow: false },
          update: { allow: false },
          delete: { allow: false },
          hidden: [],
          readonly: [],
        },
      },
    });
    expect(JSON.stringify(policy)).not.toContain('user.id');
    expect(buildServicePolicy([])).toEqual({ types: {} });
  });

  it('leaves no user.id in any result', () => {
    const conditions: ExprNode[] = [
      own,
      { op: 'ne', left: { field: 'ownerId' }, right: { var: 'user.id' } },
      { op: 'in', left: { var: 'user.id' }, right: [{ value: USER }] },
      { op: 'empty', arg: { var: 'user.id' } },
      { op: 'not', arg: { op: 'or', args: [own, { op: 'and', args: [own, todo] }] } },
    ];
    const roles = conditions.map((root, n) =>
      roleOf(n, { [T]: { read: { allow: true, when: expr(root) }, update: OWN_RULE } }),
    );
    const policy = buildServicePolicy(roles);
    expect(JSON.stringify(policy)).not.toContain('user.id');
    for (const role of roles)
      expect(JSON.stringify(buildServicePolicy([role]))).not.toContain('user.id');
  });

  it('is pure: the arguments are unchanged and the order of the roles does not matter', () => {
    const a = roleOf(1, { [T]: { read: { allow: true, when: OWN_RECORDS } } });
    const b = roleOf(2, {
      [T]: { read: { allow: true, when: expr(todo) } },
      [U]: { create: { allow: true } },
    });
    const frozen = deepFreeze(structuredClone([a, b]));
    const before = structuredClone(frozen);
    const first = buildServicePolicy(frozen);
    expect(frozen).toEqual(before);
    expect(buildServicePolicy([b, a])).toEqual(first);
    expect(buildServicePolicy(frozen)).toEqual(first);
  });

  it('never allows a record that the policy of some user does not allow', () => {
    const type = sampleType('json');
    const choice = fieldId(type, 'choice');
    const onChoice = (value: string): ExprNode => ({
      op: 'eq',
      left: { field: choice },
      right: { value },
    });
    const conditions: ExprNode[] = [
      own,
      { op: 'not', arg: own },
      { op: 'or', args: [own, onChoice('todo')] },
      { op: 'and', args: [{ op: 'not', arg: own }, onChoice('done')] },
      { op: 'not', arg: { op: 'and', args: [own, { op: 'not', arg: onChoice('todo') }] } },
      { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.id' }, { value: OTHER }] },
      { op: 'not', arg: { op: 'empty', arg: { var: 'user.id' } } },
    ];
    const rows = [USER, OTHER, null].flatMap((ownerId) =>
      ['todo', 'done'].map((value) => ({
        id: UNKNOWN,
        ownerId,
        values: { [choice]: value },
      })),
    );
    const now = '2026-12-09T00:00:00.000Z';
    for (const root of conditions) {
      const roles = [roleOf(1, { [type.id]: { read: { allow: true, when: expr(root) } } })];
      const service = buildServicePolicy(roles).types[type.id]?.read;
      expect(service?.allow).toBe(true);
      for (const row of rows) {
        const runs =
          service?.when === undefined ||
          evaluate(service.when, { type, row }, { user: { id: null }, now });
        if (!runs) continue;
        for (const id of [USER, OTHER, UNKNOWN]) {
          const user = buildAccessPolicy(roles, { id }).types[type.id]?.read;
          const allowed =
            user?.allow === true &&
            (user.when === undefined || evaluate(user.when, { type, row }, { user: { id }, now }));
          expect(allowed, `${JSON.stringify(root)} on ${JSON.stringify(row)} for ${id}`).toBe(true);
        }
      }
    }
  });
});

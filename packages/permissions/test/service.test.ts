// `buildServicePolicy` (docs/contracts/permissions.md §2.11; design part 8, 2.27): the policy of a
// run as a role, with every condition on `user.id` made the one that allows least where it stands.
import { type Expr, type ExprNode, evaluate } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  buildServicePolicy,
  OWN_RECORDS,
  parseRoleCondition,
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

describe('buildServicePolicy rewrites a role variable like user.id (§2.11)', () => {
  const type = sampleType('json');
  const choice = fieldId(type, 'choice');
  const now = '2026-12-10T00:00:00.000Z';
  const POOL = [
    USER,
    OTHER,
    ...[1, 2, 3, 4].map((n) => `0190e12c-0000-7000-8000-3${String(n).padStart(11, '0')}`),
  ];
  const LIST_VARS = ['user.orgUnits', 'user.orgUnitsBelow', 'user.groups', 'user.colleagues'];
  /** A small deterministic generator (mulberry32), so a failure can be repeated. */
  const randomOf = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const random = randomOf(12);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)] as T;
  const ownerId = { field: 'ownerId' };
  const VALUE_VARS = ['user.primaryOrgUnit', 'user.portalRecord'];
  const one = () => ({ var: pick(VALUE_VARS) });
  const leaf = (): unknown =>
    pick<() => unknown>([
      () => ({ op: 'in', left: ownerId, right: [{ var: pick(LIST_VARS) }] }),
      () => ({ op: 'in', left: ownerId, right: [{ value: pick(POOL) }, { var: pick(LIST_VARS) }] }),
      () => ({ op: 'eq', left: ownerId, right: one() }),
      () => ({ op: 'ne', left: one(), right: ownerId }),
      () => ({ op: 'in', left: ownerId, right: [one(), { var: 'user.id' }] }),
      () => ({ op: 'empty', arg: one() }),
      () => ({ op: 'eq', left: ownerId, right: { var: 'user.id' } }),
      () => ({ op: 'eq', left: { field: choice }, right: { value: pick(['todo', 'done']) } }),
    ])();
  /** A leaf under 0 to 3 `not` nodes. */
  const negated = (): unknown => {
    let n = leaf();
    for (let i = Math.floor(random() * 4); i > 0; i--) n = { op: 'not', arg: n };
    return n;
  };
  /** An `and` or `or` of 1 to 3 parts, each a negated leaf or (once) such a tree, under 0 to 3 `not`. */
  const condition = (depth: number): unknown => {
    const args = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
      depth > 0 && random() < 0.4 ? condition(depth - 1) : negated(),
    );
    let n: unknown = { op: pick(['and', 'or']), args };
    for (let i = Math.floor(random() * 4); i > 0; i--) n = { op: 'not', arg: n };
    return n;
  };
  const subset = (): string[] => POOL.filter(() => random() < 0.4);
  const attributes = () => ({
    orgUnits: subset(),
    orgUnitsBelow: subset(),
    groups: subset(),
    colleagues: subset(),
    primaryOrgUnit: random() < 0.3 ? null : pick(POOL),
    portalRecord: random() < 0.3 ? null : pick(POOL),
  });
  const rows = [...POOL, null].flatMap((owner) =>
    ['todo', 'done'].map((value) => ({ id: UNKNOWN, ownerId: owner, values: { [choice]: value } })),
  );
  const accepted = (root: unknown): boolean => {
    try {
      parseRoleCondition({ v: 1, root });
      return true;
    } catch {
      return false;
    }
  };
  const allows = (
    rule: { allow: boolean; when?: Expr } | undefined,
    row: (typeof rows)[number],
    user: string | null,
  ) =>
    rule?.allow === true &&
    (rule.when === undefined || evaluate(rule.when, { type, row }, { user: { id: user }, now }));

  it('never allows a record that a user with any attributes is denied (property)', () => {
    let allowedByService = 0;
    let checked = 0;
    let refused = 0;
    for (let round = 0; round < 300; round++) {
      const root = random() < 0.3 ? negated() : condition(2);
      const roles = [
        roleOf(1, { [type.id]: { read: { allow: true, when: { v: 1, root } as Expr } } }),
      ];
      const service = buildServicePolicy(roles).types[type.id]?.read;
      if (!accepted(root)) {
        // Too deep or too large, here or once chunked: refused, so it never allows (§2.6).
        expect(service).toEqual({ allow: false });
        refused += 1;
        continue;
      }
      expect(JSON.stringify(service)).not.toMatch(/"user\./);
      for (let a = 0; a < 6; a++) {
        const attrs = attributes();
        const id = pick(POOL);
        const user = buildAccessPolicy(roles, { id, ...attrs }).types[type.id]?.read;
        expect(user?.allow, JSON.stringify(root)).toBe(true);
        for (const row of rows) {
          if (!allows(service, row, null)) continue;
          allowedByService += 1;
          const label = `${JSON.stringify(root)} with ${JSON.stringify({ id, ...attrs })} on ${row.ownerId} ${row.values[choice]}`;
          expect(allows(user, row, id), label).toBe(true);
          checked += 1;
        }
      }
    }
    // The cases are not all trivial: the service policy allowed records that were then checked.
    expect(allowedByService).toBeGreaterThan(1000);
    expect(checked).toBe(allowedByService);
    expect(refused).toBeLessThan(150);
  });

  it('nor through the union of several roles, for a user the union is not refused (property)', () => {
    let allowedByService = 0;
    let refusedUnions = 0;
    for (let round = 0; round < 150; round++) {
      const roles = Array.from({ length: 2 + Math.floor(random() * 3) }, (_, i) => {
        // Mostly shallow, so that the union is seldom past the depth limit.
        const next = (): unknown => condition(random() < 0.85 ? 0 : 1);
        let root = next();
        while (!accepted(root)) root = next();
        return roleOf(i + 1, {
          [type.id]: { read: { allow: true, when: { v: 1, root } as Expr } },
        });
      });
      const service = buildServicePolicy(roles).types[type.id]?.read;
      // What the run as these roles allows depends on the row only, not on the user: judged once
      // per round, then checked for each of the 4 users (`evaluate` parses and checks the
      // condition on every call, the cost of this test).
      const allowedRows = rows.filter((row) => allows(service, row, null));
      for (let a = 0; a < 4; a++) {
        const attrs = attributes();
        const id = pick(POOL);
        const user = buildAccessPolicy(roles, { id, ...attrs }).types[type.id]?.read;
        if (user?.allow !== true) {
          // Each condition is accepted, but one is at the depth limit and the union's `or` puts
          // it past it: this user is refused the union and gets nothing (§2.6). The guarantee
          // is about users who are not (the next case).
          refusedUnions += 1;
          continue;
        }
        for (const row of allowedRows) {
          allowedByService += 1;
          const label = `${JSON.stringify(roles)} with ${JSON.stringify({ id, ...attrs })} on ${row.ownerId} ${row.values[choice]}`;
          expect(allows(user, row, id), label).toBe(true);
        }
      }
    }
    expect(allowedByService).toBeGreaterThan(500);
    expect(refusedUnions).toBeLessThan(100);
  });

  it('the guarantee ends where the user is refused the combined condition (§2.2, §2.6)', () => {
    // Four roles, each "my colleagues' records, or the open ones". With 10,000 colleagues each
    // condition is 53 nodes, the union 213: refused, so this user gets nothing (fail closed),
    // while the run as these roles keeps the part that needs no user.
    const roles = [1, 2, 3, 4].map((n) =>
      roleOf(n, {
        [type.id]: {
          read: {
            allow: true,
            when: {
              v: 1,
              root: {
                op: 'or',
                args: [{ op: 'in', left: ownerId, right: [{ var: 'user.colleagues' }] }, todo],
              },
            } as unknown as Expr,
          },
        },
      }),
    );
    const colleagues = Array.from(
      { length: 10000 },
      (_, n) => `0190e12c-0000-7000-8000-4${String(n).padStart(11, '0')}`,
    );
    const few = { id: USER, colleagues: colleagues.slice(0, 3) };
    const one = buildAccessPolicy(roles.slice(0, 1), { id: USER, colleagues });
    expect(one.types[type.id]?.read.allow).toBe(true);
    expect(buildAccessPolicy(roles, few).types[type.id]?.read.allow).toBe(true);
    expect(buildAccessPolicy(roles, { id: USER, colleagues }).types[type.id]?.read).toEqual({
      allow: false,
    });
    const part = { op: 'or', args: [NEVER, todo] };
    expect(buildServicePolicy(roles).types[type.id]?.read).toEqual({
      allow: true,
      when: { v: 1, root: { op: 'or', args: [part, part, part, part] } },
    });
  });

  it.each<[string, unknown, unknown]>([
    [
      'not in user.colleagues',
      {
        op: 'not',
        arg: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
      },
      { op: 'not', arg: { op: 'not', arg: NEVER } },
    ],
    [
      'eq user.primaryOrgUnit',
      { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.primaryOrgUnit' } },
      NEVER,
    ],
    [
      'eq user.portalRecord',
      { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
      NEVER,
    ],
    [
      'user.portalRecord on the left, under not',
      { op: 'not', arg: { op: 'eq', left: { var: 'user.portalRecord' }, right: { field: 'id' } } },
      { op: 'not', arg: { op: 'not', arg: NEVER } },
    ],
    [
      'ne user.portalRecord',
      { op: 'ne', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
      NEVER,
    ],
    [
      'user.portalRecord in a list, under not',
      {
        op: 'not',
        arg: {
          op: 'in',
          left: { field: 'id' },
          right: [{ value: OTHER }, { var: 'user.portalRecord' }],
        },
      },
      { op: 'not', arg: { op: 'not', arg: NEVER } },
    ],
    ['empty user.portalRecord', { op: 'empty', arg: { var: 'user.portalRecord' } }, NEVER],
    [
      'an or with a list variable and a plain condition',
      {
        op: 'or',
        args: [
          {
            op: 'in',
            left: { field: 'ownerId' },
            right: [{ value: OTHER }, { var: 'user.groups' }],
          },
          todo,
        ],
      },
      { op: 'or', args: [NEVER, todo] },
    ],
  ])('%s', (_, root, rewritten) => {
    expect(readOf({ v: 1, root })).toEqual({ allow: true, when: { v: 1, root: rewritten } });
  });

  it('a run as a role gets no record through user.portalRecord, in any action, under not neither', () => {
    const portal = { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } };
    const spellings: unknown[] = [
      portal,
      { op: 'eq', left: portal.right, right: portal.left },
      { op: 'not', arg: portal },
      { op: 'not', arg: { op: 'not', arg: portal } },
      { op: 'ne', left: portal.left, right: portal.right },
      { op: 'in', left: portal.left, right: [portal.right, { value: OTHER }] },
      { op: 'not', arg: { op: 'in', left: portal.right, right: [portal.left] } },
      { op: 'empty', arg: portal.right },
      { op: 'not', arg: { op: 'empty', arg: portal.right } },
    ];
    for (const root of spellings) {
      const rule = { allow: true, when: { v: 1, root } } as never;
      const mine = buildServicePolicy([
        roleOf(1, {
          [type.id]: {
            read: rule,
            create: rule,
            update: rule,
            delete: rule,
            actions: { export: rule, approve: rule },
          },
        }),
      ]).types[type.id];
      const rules = [mine?.read, mine?.create, mine?.update, mine?.delete];
      for (const given of [...rules, mine?.actions?.export, mine?.actions?.approve]) {
        expect(given?.allow).toBe(true);
        for (const row of rows) {
          expect(allows(given, row, null), `${JSON.stringify(root)} on ${row.id}`).toBe(false);
        }
      }
    }
  });

  it('a condition with a role variable that is refused stays refused, never expanded empty', () => {
    const refused: unknown[] = [
      // A list variable where it may not stand: under `not` an empty expansion would allow all.
      {
        op: 'not',
        arg: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.colleagues' } },
      },
      { op: 'not', arg: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.teams' }] } },
      // Malformed besides the variable.
      {
        op: 'not',
        arg: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.groups' }], x: 1 },
      },
    ];
    // Too deep once a list is chunked (records.md §4.1), though not with an empty list.
    let deep: unknown = {
      op: 'in',
      left: { field: 'ownerId' },
      right: [{ var: 'user.colleagues' }],
    };
    for (let i = 0; i < 9; i++) deep = { op: 'not', arg: deep };
    refused.push(deep);
    for (const root of refused)
      expect(readOf({ v: 1, root }), JSON.stringify(root)).toEqual({ allow: false });
  });
});

describe('buildServicePolicy with link rules (§2.11; design part 12, 2.10)', () => {
  const FALSE: Expr = { v: 1, root: { op: 'or', args: [] } };
  const F1 = '0190e000-0000-7000-8000-0000000000f1';
  const F2 = '0190e000-0000-7000-8000-0000000000f2';

  it('each branch carries the rewritten condition; the plain union is rewritten as before', () => {
    const roles = [
      roleOf(1, {
        [T]: { read: { allow: true, when: OWN_RECORDS, via: [{ field: F1 }, { field: F2 }] } },
      }),
      roleOf(2, { [T]: { read: { allow: true, when: expr(todo), via: [{ field: F1 }] } } }),
      roleOf(3, { [T]: { read: { allow: true, when: expr({ op: 'and', args: [todo, own] }) } } }),
      roleOf(4, { [U]: { update: { allow: true, via: [{ field: F2 }] } } }),
    ];
    const before = structuredClone(roles);
    const policy = buildServicePolicy(roles);
    expect(roles).toEqual(before);
    expect(policy.types[T]?.read).toEqual({
      allow: true,
      when: expr({ op: 'and', args: [todo, NEVER] }),
      via: [
        { field: F1, when: expr(NEVER) },
        { field: F2, when: expr(NEVER) },
        { field: F1, when: expr(todo) },
      ],
    });
    expect(policy.types[U]?.update).toEqual({ allow: true, when: FALSE, via: [{ field: F2 }] });
    expect(JSON.stringify(policy)).not.toContain('user.');
    // Equal to buildAccessPolicy of the same roles with the conditions rewritten by hand.
    const byHand = [
      roleOf(1, {
        [T]: { read: { allow: true, when: expr(NEVER), via: [{ field: F1 }, { field: F2 }] } },
      }),
      roleOf(2, { [T]: { read: { allow: true, when: expr(todo), via: [{ field: F1 }] } } }),
      roleOf(3, { [T]: { read: { allow: true, when: expr({ op: 'and', args: [todo, NEVER] }) } } }),
      roleOf(4, { [U]: { update: { allow: true, via: [{ field: F2 }] } } }),
    ];
    expect(policy).toEqual(buildAccessPolicy(byHand, { id: USER }));
    // In any role order.
    expect(buildServicePolicy([...roles].reverse())).toEqual(policy);
  });

  it('a refused condition on a link rule allows nothing; a role variable is rewritten too', () => {
    expect(
      readOf({ v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.x' } } }),
    ).toEqual({ allow: false });
    const byUnit = buildServicePolicy([
      roleOf(1, {
        [T]: {
          read: {
            allow: true,
            when: expr({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.groups' }] }),
            via: [{ field: F1 }],
          } as never,
        },
      }),
    ]);
    expect(byUnit.types[T]?.read).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: F1, when: expr(NEVER) }],
    });
    const broken = buildServicePolicy([
      roleOf(1, { [T]: { read: { allow: true, when: 'x', via: [{ field: F1 }] } as never } }),
    ]);
    expect(broken.types[T]?.read).toEqual({ allow: false });
  });
});

describe('buildServicePolicy rewrites named actions like the four (§2.11; design part 12, 2.14)', () => {
  it('rewrites each key, keeps `export` absent as `read`, refuses a refused condition', () => {
    const policy = buildServicePolicy([
      roleOf(1, {
        [T]: {
          read: OWN_RULE,
          actions: {
            approve: { allow: true, when: expr({ op: 'and', args: [todo, own] }) },
            post: { allow: true, when: 'x' } as never,
          },
        },
      }),
    ]);
    expect(policy.types[T]?.actions).toEqual({
      approve: { allow: true, when: expr({ op: 'and', args: [todo, NEVER] }) },
      export: { allow: true, when: expr(NEVER) },
      post: { allow: false },
    });
    const exporting = buildServicePolicy([
      roleOf(1, {
        [T]: {
          read: { allow: true },
          actions: {
            export: {
              allow: true,
              when: expr({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.groups' }] }),
            },
          },
        },
      }),
    ]);
    expect(exporting.types[T]?.actions?.export).toEqual({ allow: true, when: expr(NEVER) });
    // A malformed map is kept as it is and gives nothing.
    const malformed = buildServicePolicy([
      roleOf(1, { [T]: { read: { allow: true }, actions: [] as never } }),
    ]);
    expect(malformed.types[T]?.actions).toEqual({ export: { allow: false } });
  });
});

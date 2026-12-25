// The delegation matrix (design part 12, 2.13 and 5.3; KPI K2 beside the frozen
// `../contract/matrix.test.ts`): which roles the holder of some roles may hand out or take away.
// The actor sets are every single role and every pair of roles of the catalogue below, the target
// is every role of the catalogue; what `covers` answers, with the path of every reason, must be
// what `delegation-oracle.ts` says. Pure: no database.
//
// A single role and a target are one test each. The targets of a pair of roles are checked in one
// test per pair, and a failure lists each target that differs.
import type { ExprNode } from '@erp/records/expr';
import type { AccessRule } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../../config/test/gen.ts';
import { buildAccessPolicy, covers, OWN_RECORDS, type RoleDef } from '../../src/index.ts';
import { roleSets } from '../contract/matrix-oracle.ts';
import { ALLOW, DENY, eq, fieldId, OWN, sampleType, USER, when } from '../contract/support.ts';
import { delegationOracle, type Verdict } from './delegation-oracle.ts';

// ---------- the catalogue ----------

const TYPE = sampleType('json');
const OTHER_TYPE = sampleType('table');
const T = TYPE.id;
const U = OTHER_TYPE.id;
const NUMBER = fieldId(TYPE, 'number');
const CHOICE = fieldId(TYPE, 'choice');
const MONEY = fieldId(TYPE, 'money');
const LINK = fieldId(TYPE, 'reference');
/** A second link field; the rule compares ids and never looks at a schema. */
const LINK_2 = '0190d700-0000-7000-8000-0000000000f2';
const U_MONEY = fieldId(OTHER_TYPE, 'money');

const TODO = eq(CHOICE, { value: 'todo' });
const DONE = eq(CHOICE, { value: 'done' });
const or = (...args: ExprNode[]): ExprNode => ({ op: 'or', args });
const and = (...args: ExprNode[]): ExprNode => ({ op: 'and', args });
const ownerIn = (name: string): ExprNode => ({
  op: 'in',
  left: { field: 'ownerId' },
  right: [{ var: name }],
});
const COMPANY: ExprNode = {
  op: 'eq',
  left: { field: 'id' },
  right: { var: 'user.portalRecord' },
};
const via = (rule: AccessRule, ...fields: string[]): AccessRule => ({
  ...rule,
  via: fields.map((field) => ({ field })),
});

const frozenRole = (set: string): RoleDef => {
  const [role] = roleSets(TYPE)[set] ?? [];
  if (!role) throw new Error(`the frozen matrix has no role ${set}`);
  return role;
};
const SALES = frozenRole('sales');

/**
 * What "colleagues own it" becomes in the policy of somebody without colleagues: a condition
 * without a variable that no record meets. Whoever holds it as written holds nothing, so it may
 * not hand out the rule with the variable, though the two are one text once expanded.
 */
const WITHOUT_COLLEAGUES = ((): AccessRule => {
  const role: RoleDef = {
    id: SALES.id,
    grants: {},
    rules: { [T]: { read: when(ownerIn('user.colleagues')) } },
  };
  const rule = buildAccessPolicy([role], { id: USER }).types[T]?.read;
  if (rule?.when === undefined) throw new Error('the expanded condition is missing');
  return { allow: true, when: rule.when };
})();

/** The roles written here, in ascending order of id; the frozen four sort before them. */
const OWN_ROLES: Record<string, Partial<RoleDef>> = {
  // conditions, each written in one way
  'reads todo': { rules: { [T]: { read: when(TODO) } } },
  'reads todo, keys in another order': {
    rules: {
      [T]: {
        read: {
          when: { root: { right: { value: 'todo' }, left: { field: CHOICE }, op: 'eq' }, v: 1 },
          allow: true,
        },
      },
    },
  },
  'reads done': { rules: { [T]: { read: when(DONE) } } },
  'reads todo with number 5': {
    rules: { [T]: { read: when(and(TODO, eq(NUMBER, { value: 5 }))) } },
  },
  'reads todo, written as an and of one': { rules: { [T]: { read: when(and(TODO)) } } },
  'reads todo or done': { rules: { [T]: { read: when(or(TODO, DONE)) } } },
  'reads done or todo': { rules: { [T]: { read: when(or(DONE, TODO)) } } },
  'reads todo or done, written as a list': {
    rules: {
      [T]: {
        read: when({
          op: 'in',
          left: { field: CHOICE },
          right: [{ value: 'todo' }, { value: 'done' }],
        }),
      },
    },
  },
  // link rules
  'reads by a link to todo': { rules: { [T]: { read: via(when(TODO), LINK) } } },
  'reads by the second link to todo': { rules: { [T]: { read: via(when(TODO), LINK_2) } } },
  'reads by both links to todo': { rules: { [T]: { read: via(when(TODO), LINK, LINK_2) } } },
  // the same two links in the other order: not equal as written (§2.14, "in order")
  'reads by both links to todo, the second first': {
    rules: { [T]: { read: via(when(TODO), LINK_2, LINK) } },
  },
  'reads by a link': { rules: { [T]: { read: via(ALLOW, LINK) } } },
  // variables
  'reads what colleagues own': { rules: { [T]: { read: when(ownerIn('user.colleagues')) } } },
  'reads what groups own': { rules: { [T]: { read: when(ownerIn('user.groups')) } } },
  'reads what colleagues own, or todo': {
    rules: { [T]: { read: when(or(ownerIn('user.colleagues'), TODO)) } },
  },
  // the record a portal user stands for (design part 20, 2.11): null for every actor
  'reads the own company': { rules: { [T]: { read: when(COMPANY) } } },
  'reads the own company, the sides swapped': {
    rules: {
      [T]: { read: when({ op: 'eq', left: { var: 'user.portalRecord' }, right: { field: 'id' } }) },
    },
  },
  'reads all but the own company, or todo': {
    rules: { [T]: { read: when(or({ op: 'not', arg: COMPANY }, TODO)) } },
  },
  'reads by a link to the own company': {
    rules: { [T]: { read: via(ALLOW, LINK) }, [U]: { read: when(COMPANY) } },
  },
  'reads and approves the own company': {
    rules: { [T]: { read: ALLOW, actions: { approve: when(COMPANY) } } },
  },
  'updates own records': { rules: { [T]: { read: ALLOW, update: OWN } } },
  'updates the records of one user': {
    rules: { [T]: { read: ALLOW, update: when(eq('ownerId', { value: USER })) } },
  },
  // grants
  customizer: { grants: { customize: true } },
  'builder without customize': {
    grants: {
      customize: false,
      'config.edit.pages': true,
      'config.edit.data': true,
      'config.edit.workflows': true,
      'config.edit.roles': true,
      'config.publish': true,
    },
  },
  'member manager': {
    grants: { manageMembers: true, 'config.edit.pages': true },
    rules: { [T]: { read: ALLOW } },
  },
  // fields; the first two are what tag rules become once expanded (money secret, number locked)
  'editor, money hidden and number locked by tags': {
    rules: {
      [T]: { read: ALLOW, update: ALLOW, fields: { [MONEY]: 'hidden', [NUMBER]: 'readonly' } },
    },
  },
  'reader, money locked by a tag': {
    rules: { [T]: { read: ALLOW, fields: { [MONEY]: 'readonly' } } },
  },
  'creates and never reads': { rules: { [T]: { create: ALLOW } } },
  'creates and never reads, money hidden': {
    rules: { [T]: { create: when(TODO), fields: { [MONEY]: 'hidden' } } },
  },
  // tag rules that were not expanded: for the whole role, and for one type of two
  'unexpanded tag rules': {
    grants: { 'config.edit.pages': true },
    rules: { [T]: { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW } },
    tagRules: { secret: 'hidden' },
  },
  'unexpanded tags on the other type': {
    rules: { [T]: { read: ALLOW }, [U]: { read: ALLOW, tags: { secret: 'hidden' } } },
  },
  // named actions
  'reads, no export': { rules: { [T]: { read: ALLOW, actions: { export: DENY } } } },
  'reads, exports todo': { rules: { [T]: { read: ALLOW, actions: { export: when(TODO) } } } },
  'reads todo, exports done': {
    rules: { [T]: { read: when(TODO), actions: { export: when(DONE) } } },
  },
  'reads and approves': { rules: { [T]: { read: ALLOW, actions: { approve: ALLOW } } } },
  'reads and approves todo': {
    rules: { [T]: { read: ALLOW, actions: { approve: when(TODO), export: DENY } } },
  },
  'reads and approves own': { rules: { [T]: { read: ALLOW, actions: { approve: OWN } } } },
  'reads and approves what colleagues own': {
    rules: { [T]: { read: ALLOW, actions: { approve: when(ownerIn('user.colleagues')) } } },
  },
  'reads and approves no record': {
    rules: { [T]: { read: ALLOW, actions: { approve: WITHOUT_COLLEAGUES } } },
  },
  'reads, a malformed map of named actions': {
    rules: { [T]: { read: ALLOW, actions: { 'Not-A-Key': ALLOW } } },
  },
  // the other type
  'reads the other type': { rules: { [U]: { read: ALLOW, fields: { [U_MONEY]: 'hidden' } } } },
  'reads both types, deletes in the other': {
    rules: {
      [T]: { read: ALLOW },
      [U]: { read: ALLOW, delete: { allow: true, when: OWN_RECORDS } },
    },
  },
  // nothing: a condition beside `allow: false` is no right
  'allows nothing': { rules: { [T]: { read: { allow: false, when: when(TODO).when } }, [U]: {} } },
};

/** Every role of the matrix by name; the four frozen ones first. */
const CATALOGUE: Record<string, RoleDef> = deepFreeze({
  viewer: frozenRole('viewer'),
  sales: SALES,
  clerk: frozenRole('clerk'),
  admin: frozenRole('admin'),
  // the id of `sales` with another body: a wider one that is about to be published
  'sales, changed': { ...SALES, rules: { [T]: { ...SALES.rules[T], update: ALLOW } } },
  ...Object.fromEntries(
    Object.entries(OWN_ROLES).map(([name, body], i) => [
      name,
      {
        id: `0190d700-0000-7000-8000-${(i + 1).toString(16).padStart(12, '0')}`,
        grants: {},
        rules: {},
        ...body,
      },
    ]),
  ),
});
const NAMES = Object.keys(CATALOGUE);
const roleNamed = (name: string): RoleDef => {
  const role = CATALOGUE[name];
  if (!role) throw new Error(`the catalogue has no role ${name}`);
  return role;
};
const PAIRS = NAMES.flatMap((a, i) => NAMES.slice(i + 1).map((b) => [a, b] as const));

/** The answer of `covers` for the paths the oracle gives. */
const answer = (paths: string[]) =>
  paths.length === 0
    ? { ok: true }
    : { ok: false, reasons: paths.map((path) => ({ path, code: 'exceeds_own_rights' })) };
const verdicts = new Map<string, Verdict>();
/**
 * What the oracle says, worked out once for all the tests of this file: the oracle is pure and the
 * catalogue is frozen. The order of the actor's roles counts only for two bodies of one id (§2.14),
 * so any other actor has one answer in both orders.
 */
function oracle(actor: readonly string[], target: string, linked = false): Verdict {
  const roles = actor.map(roleNamed);
  const ordered = new Set(roles.map((role) => role.id)).size < roles.length;
  const key = JSON.stringify([ordered ? actor : [...actor].sort(), target, linked]);
  let verdict = verdicts.get(key);
  if (verdict === undefined) {
    verdict = deepFreeze(delegationOracle(roles, roleNamed(target), linked));
    verdicts.set(key, verdict);
  }
  return verdict;
}

// ---------- the matrix ----------

describe('delegation matrix: one role held', () => {
  it.each(NAMES.flatMap((actor) => NAMES.map((target) => [actor, target] as const)))(
    '[%s] hands out [%s]',
    (actor, target) => {
      expect(covers([roleNamed(actor)], roleNamed(target))).toEqual(
        answer(oracle([actor], target).paths),
      );
    },
  );
});

describe('delegation matrix: one role held, the target one of several portal roles', () => {
  it.each(NAMES)('[%s] hands out every role of the catalogue with `linked`', (actor) => {
    const seen = NAMES.map((target) => [
      target,
      covers([roleNamed(actor)], roleNamed(target), { linked: true }),
    ]);
    expect(seen).toEqual(
      NAMES.map((target) => [target, answer(oracle([actor], target, true).paths)]),
    );
  });

  it('refuses every link rule and every rule with a variable equal as written, and changes no other answer', () => {
    // The actor holds the target's rules under another id, so nothing is held "as this very role".
    const twin = (target: string): RoleDef => ({
      ...roleNamed(target),
      id: '0190d700-0000-7000-8000-0000000fffff',
    });
    const changed: string[] = [];
    for (const target of NAMES) {
      const plain = covers([twin(target)], roleNamed(target));
      const linked = covers([twin(target)], roleNamed(target), { linked: true });
      expect(plain).toEqual(answer(delegationOracle([twin(target)], roleNamed(target)).paths));
      expect(linked).toEqual(
        answer(delegationOracle([twin(target)], roleNamed(target), true).paths),
      );
      if (JSON.stringify(plain) !== JSON.stringify(linked)) changed.push(target);
    }
    // The rules on the own company are refused without it too: they name the variable.
    expect(changed).toEqual([
      'sales',
      'sales, changed',
      'reads by a link to todo',
      'reads by the second link to todo',
      'reads by both links to todo',
      'reads by both links to todo, the second first',
      'reads by a link',
      'reads what colleagues own',
      'reads what groups own',
      'reads what colleagues own, or todo',
      'updates own records',
      'reads and approves own',
      'reads and approves what colleagues own',
      'reads both types, deletes in the other',
    ]);
  });
});

describe('delegation matrix: two roles held', () => {
  it.each(PAIRS)('[%s] with [%s] hands out every role of the catalogue', (a, b) => {
    const seen: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    // The higher id first: the answer may not follow the order. Of two bodies of one id the
    // first counts, so that pair is held in both orders.
    const orders =
      roleNamed(a).id === roleNamed(b).id
        ? [
            [a, b],
            [b, a],
          ]
        : [[b, a]];
    for (const actor of orders) {
      for (const target of NAMES) {
        const name = `[${actor.join('] with [')}] hands out [${target}]`;
        seen[name] = covers(actor.map(roleNamed), roleNamed(target));
        expected[name] = answer(oracle(actor, target).paths);
      }
    }
    expect(seen).toEqual(expected);
  });
});

// ---------- the matrix itself ----------

/** The target's reading is refused; its export is its reading. */
const NOT_READ = [`rules.${T}.actions.export`, `rules.${T}.read`];
/** Answers written by hand from design 2.13, 2.14 and the contract: they judge the oracle, not the code. */
const BY_HAND: [actor: string[], target: string, paths: string[]][] = [
  [['admin'], 'sales', []],
  [['sales'], 'sales', []],
  [['sales'], 'sales, changed', [`rules.${T}.update`]],
  [['viewer'], 'reads todo', [`rules.${T}.fields.${MONEY}`]],
  [['viewer', 'sales'], 'reads todo', []],
  [['reads todo'], 'reads todo, keys in another order', []],
  [['reads todo'], 'reads todo with number 5', NOT_READ],
  [['reads todo'], 'reads todo, written as an and of one', NOT_READ],
  [['reads todo or done, written as a list'], 'reads todo', NOT_READ],
  [['reads todo'], 'reads by a link to todo', NOT_READ],
  [['reads what colleagues own'], 'reads what groups own', NOT_READ],
  // §2.14: the variable of a portal user is held only without a condition, a link beside it too.
  [['admin'], 'reads the own company', []],
  [['reads the own company'], 'reads the own company', []],
  [['reads the own company'], 'reads the own company, the sides swapped', NOT_READ],
  [['reads the own company, the sides swapped'], 'reads the own company', NOT_READ],
  [['reads what colleagues own'], 'reads the own company', NOT_READ],
  [
    ['reads and approves todo', 'reads by a link', 'reads the other type'],
    'reads by a link to the own company',
    [`rules.${T}.actions.export`, `rules.${U}.fields.${U_MONEY}`],
  ],
  [
    ['reads by a link', 'reads both types, deletes in the other'],
    'reads by a link to the own company',
    [],
  ],
  [
    ['reads by a link'],
    'reads by a link to the own company',
    [...NOT_READ, `rules.${U}.actions.export`, `rules.${U}.read`],
  ],
  [
    ['reads and approves own'],
    'reads and approves the own company',
    [`rules.${T}.actions.approve`],
  ],
  [['reads and approves'], 'reads and approves the own company', []],
  [['updates the records of one user'], 'updates own records', [`rules.${T}.update`]],
  [['customizer'], 'builder without customize', []],
  [['builder without customize'], 'customizer', ['grants.customize']],
  [
    ['editor, money hidden and number locked by tags'],
    'admin',
    [
      `rules.${T}.create`,
      `rules.${T}.delete`,
      `rules.${T}.fields.${NUMBER}`,
      `rules.${T}.fields.${MONEY}`,
    ].sort(),
  ],
  [['admin'], 'unexpanded tag rules', ['tagRules']],
  [['unexpanded tag rules'], 'unexpanded tag rules', ['tagRules']],
  [['reads, no export'], 'reader, money locked by a tag', [`rules.${T}.actions.export`]],
  [['reads, exports todo'], 'reads todo', []],
  [['admin'], 'reads and approves', [`rules.${T}.actions.approve`]],
  [
    ['reads and approves todo'],
    'reads and approves own',
    [`rules.${T}.actions.approve`, `rules.${T}.actions.export`],
  ],
  // Held as a whole, though the viewer beside it hides the money it may write.
  [['creates and never reads', 'viewer'], 'creates and never reads', []],
  [
    ['reads and approves no record'],
    'reads and approves what colleagues own',
    [`rules.${T}.actions.approve`],
  ],
  // §2.14 (b) by §2.12: the actor's conditions joined by `or`, or one argument of such a join.
  [['reads todo', 'reads done'], 'reads todo or done', []],
  [['reads todo', 'reads done'], 'reads done or todo', NOT_READ],
  [['reads todo or done'], 'reads todo', []],
  [['reads done', 'reads todo or done'], 'reads todo', NOT_READ],
  [['reads what colleagues own, or todo'], 'reads todo', []],
  [['reads what colleagues own, or todo'], 'reads what colleagues own', NOT_READ],
  [
    ['reads by a link to todo', 'reads by the second link to todo'],
    'reads by both links to todo',
    [],
  ],
  [['reads by both links to todo'], 'reads by a link to todo', NOT_READ],
  [['reads by both links to todo'], 'reads by both links to todo, the second first', NOT_READ],
];

describe('the oracle and the catalogue', () => {
  it.each(BY_HAND)('by hand: %j hands out %j', (actor, target, paths) => {
    expect(oracle(actor, target).paths).toEqual(paths);
  });

  it('has at least 20 roles, each with its own id but for the changed one', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(Object.values(CATALOGUE).map((role) => role.id)).size).toBe(NAMES.length - 1);
  });

  // One case per role: the catalogue grows, and one case over all of it came near the time limit.
  const COVERED_BY_ALL = ['allows nothing'];
  /** Rights that no two other roles have together, and the targets nobody may hand out. */
  const COVERED_BY_NONE = [
    'admin',
    'customizer',
    'member manager',
    'unexpanded tag rules',
    'unexpanded tags on the other type',
    'reads and approves',
    'reads both types, deletes in the other',
  ];

  it('the roles covered by all or by none are roles of the catalogue, fewer than the others', () => {
    expect(NAMES.filter((name) => COVERED_BY_ALL.includes(name))).toEqual(COVERED_BY_ALL);
    expect(NAMES.filter((name) => COVERED_BY_NONE.includes(name))).toEqual(COVERED_BY_NONE);
    expect(COVERED_BY_ALL.length + COVERED_BY_NONE.length).toBeLessThan(NAMES.length / 2);
  });

  it.each(NAMES)(
    'nearly every role is covered by some other actors and refused to some: [%s]',
    (target) => {
      const actors = [...NAMES.map((a) => [a]), ...PAIRS.map(([a, b]) => [a, b])];
      const others = actors.filter((actor) => !actor.includes(target));
      const covered = others.filter((actor) => oracle(actor, target).paths.length === 0);
      const by = covered.length === 0 ? 'none' : covered.length === others.length ? 'all' : 'some';
      const none = COVERED_BY_NONE.includes(target);
      expect(by).toBe(COVERED_BY_ALL.includes(target) ? 'all' : none ? 'none' : 'some');
    },
  );

  it('every kind of path occurs', () => {
    const kinds = new Set(NAMES.flatMap((a) => NAMES.flatMap((t) => oracle([a], t).paths)));
    const onT = ['read', 'create', 'update', 'delete', 'actions.export', 'actions.approve'];
    for (const path of [
      'tagRules',
      'grants.customize',
      'grants.manageMembers',
      'grants.config.edit.pages',
      'grants.config.publish',
      ...onT.map((action) => `rules.${T}.${action}`),
      `rules.${T}.fields.${NUMBER}`,
      `rules.${T}.fields.${MONEY}`,
      `rules.${U}.read`,
      `rules.${U}.delete`,
      `rules.${U}.fields.${U_MONEY}`,
    ]) {
      expect(kinds).toContain(path);
    }
  });
});

// The security pass over T12C (step T12CS12; design part 12, 5.4, the T12C bullets). One describe
// per point an independent reviewer must examine:
//   (a) no expansion turns a refused condition into an allowing one;
//   (b) the 10,000 cap and the chunking;
//   (c) `via` follows exactly one step and uses the target's read condition of the same user;
//   (d) variables never come from request input: `packages/server/test/permissions/
//       harden-request-input.test.ts`, as it needs the test app;
//   (e) the attribute cache bound.
// And the parts outside the store that read a policy, with link rules and role variables.
// "Refused" is decided here by an oracle of its own (what the generator put in a condition, and the
// record type check that configuration runs on `parseRoleCondition`), never by `buildAccessPolicy`;
// "never allows" by the record store's own compiler (`compileRule`: `null` never allows).
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { type Expr, ExprError, type Scope } from '@erp/records/expr';
import type {
  AccessPolicy,
  AccessRule,
  RecordRow,
  RecordTypeDef,
  TypePolicy,
} from '@erp/records/model';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compileExpr } from '../../records/src/sql/compile.ts';
import { fieldSql } from '../../records/src/sql/field-sql.ts';
import { compileRule } from '../../records/src/store/condition.ts';
import { systemPolicy } from '../../records/src/system.ts';
import { byId, errorOf, f, storeOf, typeIn, viaSchema } from '../../records/test/via/support.ts';
import {
  ATTRIBUTE_CACHE_MAX_ENTRIES,
  ATTRIBUTE_CACHE_TTL_MS,
  buildAccessPolicy,
  buildServicePolicy,
  coverIssues,
  grantsOf,
  intersectPolicies,
  type PolicyUser,
  parseRoleCondition,
  ROLE_VARS_MAX_IDS,
  type RoleDef,
  type TypeRule,
  type UserAttributes,
} from '../src/index.ts';
import { createAttributeCache } from '../src/server/index.ts';

const TYPE = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
const field = (key: string): string => {
  const found = TYPE.fields.find((x) => x.key === key);
  if (!found) throw new Error(`no field ${key}`);
  return found.id;
};
const TEXT = field('text');
const NUMBER = field('number');
const BOOLEAN = field('boolean');
const REF = field('reference');
const USERF = field('user');
const MC = field('multi_choice');

const USER = '0190e12c-0000-7000-8000-4000000000a1';
const TENANT = '0190e12c-0000-7000-8000-4000000000b1';
const SCOPE: Scope = { user: { id: USER }, now: '2026-12-10T12:00:00.000Z' };
const id = (n: number): string => `0190e12c-0000-7000-8000-5${n.toString(16).padStart(11, '0')}`;
const roleId = (n: number): string =>
  `0190e12c-0000-7000-8000-6${n.toString(16).padStart(11, '0')}`;
const roleOf = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: roleId(n),
  grants: {},
  rules,
});
const doc = (root: unknown) => ({ v: 1, root }) as Expr;
const v = (name: string) => ({ var: name });
const val = (value: unknown) => ({ value });
const notOf = (arg: unknown) => ({ op: 'not', arg });
const DENY: AccessRule = { allow: false };

const TEXT_X = doc({ op: 'eq', left: { field: TEXT }, right: val('x') });
/** The plain role every union is taken with: the records whose text is "x". */
const PLAIN = roleOf(9_999, { [TYPE.id]: { read: { allow: true, when: TEXT_X } } });

/** True when the record store never allows through `rule` (`compileRule` gives `null`). */
function neverAllows(policy: AccessPolicy, rule: AccessRule | undefined): boolean {
  if (rule?.allow !== true) return true;
  const ctx = {
    actor: { userId: USER, staffId: null, requestId: 'harden-scopes' },
    now: () => new Date(SCOPE.now),
    schema: { types: [TYPE] },
    policy,
    db: { tenantId: TENANT } as TenantDb,
  };
  return compileRule(ctx, TYPE, rule) === null;
}

/** A small seeded generator (mulberry32), so every run sees the same cases. */
function random(seed: number) {
  let s = seed >>> 0;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;
  return { next, int, pick };
}

/** Ids enough for the largest list of a case: 10,001. */
const POOL = Array.from({ length: ROLE_VARS_MAX_IDS + 1 }, (_, n) => id(n));
type ListName = 'orgUnits' | 'orgUnitsBelow' | 'groups' | 'colleagues';
const LIST_NAMES: readonly ListName[] = ['orgUnits', 'orgUnitsBelow', 'groups', 'colleagues'];

/**
 * One leaf of a generated condition and what the oracle knows of it: the list variables it names
 * (once per occurrence), whether it names `user.primaryOrgUnit`, and whether its shape is refused
 * (a misplaced or an unknown variable). Whether the record type refuses it is not stated: the
 * oracle asks the type check (`typeRefused`).
 */
interface Leaf {
  node: unknown;
  lists: ListName[];
  primary: number;
  shape: 'ok' | 'misplaced' | 'unknown';
}
const leaf = (
  node: unknown,
  lists: ListName[] = [],
  primary = 0,
  shape: Leaf['shape'] = 'ok',
): Leaf => ({ node, lists, primary, shape });
const P = v('user.primaryOrgUnit');
const LEAVES: readonly Leaf[] = [
  leaf({ op: 'in', left: { field: REF }, right: [v('user.orgUnits')] }, ['orgUnits']),
  leaf({ op: 'in', left: { field: REF }, right: [v('user.orgUnitsBelow'), val(id(7))] }, [
    'orgUnitsBelow',
  ]),
  leaf({ op: 'in', left: { field: 'ownerId' }, right: [v('user.colleagues')] }, ['colleagues']),
  leaf({ op: 'in', left: { field: 'id' }, right: [v('user.groups')] }, ['groups']),
  leaf({ op: 'in', left: { field: USERF }, right: [v('user.colleagues')] }, ['colleagues']),
  leaf({ op: 'in', left: { field: REF }, right: [P, v('user.orgUnits')] }, ['orgUnits'], 1),
  leaf({ op: 'eq', left: { field: REF }, right: P }, [], 1),
  leaf({ op: 'ne', left: { field: REF }, right: P }, [], 1),
  leaf({ op: 'empty', arg: P }, [], 1),
  leaf({ op: 'hasAny', left: { field: MC }, right: [P] }, [], 1),
  // Shapes the record type refuses with an id: they must stay refused without one.
  leaf({ op: 'lt', left: { field: REF }, right: P }, [], 1),
  leaf({ op: 'gte', left: P, right: { field: REF } }, [], 1),
  leaf({ op: 'eq', left: { field: NUMBER }, right: P }, [], 1),
  leaf({ op: 'in', left: { field: NUMBER }, right: [v('user.groups')] }, ['groups']),
  leaf({ op: 'in', left: { field: BOOLEAN }, right: [P] }, [], 1),
  // A list that keeps another entry when its variable gives none: the type refuses it with an id
  // (the first two, also with no field at all in the third), so it must without one (review).
  leaf({ op: 'in', left: { field: NUMBER }, right: [v('user.groups'), val(5)] }, ['groups']),
  leaf({ op: 'in', left: { field: NUMBER }, right: [val(5), P] }, [], 1),
  leaf({ op: 'in', left: v('vars.x'), right: [v('user.colleagues'), val(5)] }, ['colleagues']),
  leaf({ op: 'in', left: { field: REF }, right: [P, val(id(7))] }, [], 1),
  // Misplaced and unknown variables.
  leaf({ op: 'eq', left: { field: REF }, right: v('user.orgUnits') }, [], 0, 'misplaced'),
  leaf({ op: 'hasAny', left: { field: MC }, right: [v('user.groups')] }, [], 0, 'misplaced'),
  leaf({ op: 'empty', arg: v('user.colleagues') }, [], 0, 'misplaced'),
  leaf({ op: 'in', left: v('user.colleagues'), right: [{ field: REF }] }, [], 0, 'misplaced'),
  leaf({ op: 'eq', left: { field: REF }, right: v('user.teams') }, [], 0, 'unknown'),
  leaf({ op: 'in', left: { field: REF }, right: [v('user.orgUnit')] }, [], 0, 'unknown'),
  // No role variable.
  leaf({ op: 'eq', left: { field: TEXT }, right: val('y') }),
  leaf({ op: 'eq', left: { field: BOOLEAN }, right: val(true) }),
  leaf({ op: 'eq', left: { field: 'ownerId' }, right: v('user.id') }),
];

interface Case {
  when: Expr;
  user: PolicyUser;
  leaves: Leaf[];
}

/** A condition of 1 to 3 leaves, each under 0 to 3 `not`, the whole under 0 or 1 `not`. */
function generate(seed: number, count: number): Case[] {
  const r = random(seed);
  const cases: Case[] = [];
  for (let n = 0; n < count; n++) {
    const leaves = Array.from({ length: 1 + r.int(3) }, () => r.pick(LEAVES));
    const args = leaves.map((l) => {
      let node: unknown = structuredClone(l.node);
      for (let i = r.int(4); i > 0; i--) node = notOf(node);
      return node;
    });
    let root: unknown = args.length === 1 ? args[0] : { op: r.pick(['and', 'or']), args };
    if (r.next() < 0.3) root = notOf(root);
    const user: PolicyUser & Record<ListName, string[]> = {
      id: USER,
      orgUnits: [],
      orgUnitsBelow: [],
      groups: [],
      colleagues: [],
      primaryOrgUnit: r.next() < 0.5 ? null : id(1),
    };
    // One list the condition names holds 9,999 to 10,001 ids in about a third of the cases.
    const named = leaves.flatMap((l) => l.lists);
    const big = named.length > 0 && r.next() < 0.35 ? r.pick(named) : null;
    for (const name of LIST_NAMES) {
      const size = name === big ? r.pick([9_999, 10_000, 10_001]) : r.pick([0, 0, 1, 2, 3]);
      const from = r.int(5);
      user[name] = POOL.slice(from, from + size);
    }
    cases.push({ when: doc(root), user, leaves });
  }
  return cases;
}

/** The ids the expansion of `c` receives, every occurrence counted (design 2.7). */
const idsOf = (c: Case): number =>
  c.leaves.reduce(
    (sum, l) =>
      sum +
      l.lists.reduce((s, name) => s + (c.user[name] as string[]).length, 0) +
      (c.user.primaryOrgUnit ? l.primary : 0),
    0,
  );

/** Refused whatever the record type: a misplaced or unknown variable, or over 10,000 ids. */
const shapeRefused = (c: Case): boolean =>
  c.leaves.some((l) => l.shape !== 'ok') || idsOf(c) > ROLE_VARS_MAX_IDS;

/**
 * Refused by the record type (records.md §4.3), as configuration checks a role (T12CS06): the
 * expression `parseRoleCondition` returns, with an id for every variable, against the type.
 */
function typeRefused(c: Case): boolean {
  try {
    compileExpr(parseRoleCondition(c.when), (ref) => fieldSql(TYPE, ref), SCOPE);
    return false;
  } catch (e) {
    if (e instanceof ExprError) return true;
    throw e;
  }
}

describe('(a) no expansion turns a refused condition into an allowing one', () => {
  const cases = generate(0x12c512, 500);

  it('a refused role never allows, and its union with another role allows exactly what that role allows (property)', () => {
    const seen = { shape: 0, type: 0, typeWithoutIds: 0, accepted: 0, big: 0 };
    const plainOnly = buildAccessPolicy([PLAIN], { id: USER }).types[TYPE.id] as TypePolicy;
    for (const c of cases) {
      const role = roleOf(1, { [TYPE.id]: { read: { allow: true, when: c.when } } });
      const alone = buildAccessPolicy([role], c.user);
      const read = alone.types[TYPE.id]?.read;
      const union = buildAccessPolicy([role, PLAIN], c.user);
      const label = JSON.stringify({ when: c.when, ids: idsOf(c), p: c.user.primaryOrgUnit });
      if (idsOf(c) >= ROLE_VARS_MAX_IDS - 1) seen.big += 1;
      if (shapeRefused(c)) {
        seen.shape += 1;
        expect(read, label).toEqual(DENY);
        expect(union.types[TYPE.id], label).toEqual(plainOnly);
      } else if (typeRefused(c)) {
        seen.type += 1;
        const empty =
          c.user.primaryOrgUnit === null ||
          LIST_NAMES.some((name) => (c.user[name] as string[]).length === 0);
        if (empty) seen.typeWithoutIds += 1;
        expect(neverAllows(alone, read), label).toBe(true);
        // The store refuses the whole union: never more than the other role, never unconditional.
        const unionRead = union.types[TYPE.id]?.read;
        expect(neverAllows(union, unionRead), label).toBe(true);
      } else {
        seen.accepted += 1;
        expect(read?.allow, label).toBe(true);
        expect(read?.when, label).toBeDefined();
        expect(neverAllows(alone, read), label).toBe(false);
      }
    }
    // The generator reaches every kind, the T12CS01 case (no id for a refused shape) included.
    expect(seen.shape).toBeGreaterThan(60);
    expect(seen.type).toBeGreaterThan(30);
    expect(seen.typeWithoutIds).toBeGreaterThan(20);
    expect(seen.accepted).toBeGreaterThan(60);
    expect(seen.big).toBeGreaterThan(20);
  }, 50_000);

  it('the case of the T12CS01 review: a comparison the type refuses is refused with and without a primary unit', () => {
    const when = doc(notOf({ op: 'lt', left: { field: REF }, right: P }));
    const role = roleOf(1, { [TYPE.id]: { read: { allow: true, when } } });
    for (const primaryOrgUnit of [id(1), null]) {
      const policy = buildAccessPolicy([role], { id: USER, primaryOrgUnit });
      expect(neverAllows(policy, policy.types[TYPE.id]?.read)).toBe(true);
    }
    // The same for a list variable that holds no id: `not (<number> in [user.groups])`.
    const listWhen = doc(notOf({ op: 'in', left: { field: NUMBER }, right: [v('user.groups')] }));
    const listRole = roleOf(2, { [TYPE.id]: { read: { allow: true, when: listWhen } } });
    for (const groups of [[id(2)], []]) {
      const policy = buildAccessPolicy([listRole], { id: USER, groups });
      expect(neverAllows(policy, policy.types[TYPE.id]?.read)).toBe(true);
    }
  });

  it('a list that keeps another entry when its variable gives none is refused as it is with an id (review of T12CS12)', () => {
    // `not (<number> in [user.groups, 5])`: with a group the id does not fit a number, so the
    // condition is refused. Without one the expanded list is `[5]`, which the type accepts and
    // `not` turns into nearly every record; the node kept beside it keeps the refusal.
    const some = { groups: [id(2)], colleagues: [id(3)], primaryOrgUnit: id(1) };
    const none = { groups: [], colleagues: [], primaryOrgUnit: null };
    const mixed: unknown[] = [
      { op: 'in', left: { field: NUMBER }, right: [v('user.groups'), val(5)] },
      { op: 'in', left: { field: NUMBER }, right: [val(5), P] },
      { op: 'in', left: { field: BOOLEAN }, right: [val(true), v('user.colleagues')] },
      // No field: the node's type is that of its first literal, the id when there is one.
      { op: 'in', left: v('vars.x'), right: [v('user.groups'), val(5)] },
    ];
    for (const node of mixed) {
      for (const root of [node, notOf(node)]) {
        const role = roleOf(1, { [TYPE.id]: { read: { allow: true, when: doc(root) } } });
        for (const attrs of [some, none]) {
          const policy = buildAccessPolicy([role], { id: USER, ...attrs });
          const label = JSON.stringify({ root, attrs });
          expect(neverAllows(policy, policy.types[TYPE.id]?.read), label).toBe(true);
          // Beside another role the store refuses the whole union, with and without an id.
          const union = buildAccessPolicy([role, PLAIN], { id: USER, ...attrs });
          expect(neverAllows(union, union.types[TYPE.id]?.read), label).toBe(true);
        }
      }
    }
    // A list the type accepts with an id stays allowed without one, and every record gets the
    // answer of the list without the variable (the kept node sits in an `and` that is false).
    const fine = { op: 'in', left: { field: REF }, right: [v('user.orgUnits'), val(id(7))] };
    const role = roleOf(2, { [TYPE.id]: { read: { allow: true, when: doc(fine) } } });
    const policy = buildAccessPolicy([role], { id: USER, orgUnits: [] });
    const read = policy.types[TYPE.id]?.read;
    expect(neverAllows(policy, read)).toBe(false);
    const CHECK = val('0190e12c-0000-7000-8000-000000000000');
    expect(read?.when).toEqual(
      doc({
        op: 'or',
        args: [
          { op: 'in', left: { field: REF }, right: [val(id(7))] },
          {
            op: 'and',
            args: [
              { op: 'in', left: { field: REF }, right: [CHECK, val(id(7))] },
              { op: 'or', args: [] },
            ],
          },
        ],
      }),
    );
    // With an id nothing vanished, so nothing is kept.
    expect(
      buildAccessPolicy([role], { id: USER, orgUnits: [id(1)] }).types[TYPE.id]?.read.when,
    ).toEqual(doc({ op: 'in', left: { field: REF }, right: [val(id(1)), val(id(7))] }));
  });
});

describe('(b) the 10,000 cap and the chunking', () => {
  const inUnits = (name: string) => ({ op: 'in', left: { field: REF }, right: [v(name)] });
  const readRole = (n: number, root: unknown) =>
    roleOf(n, { [TYPE.id]: { read: { allow: true, when: doc(root) } } });
  const readOf = (roles: RoleDef[], user: Partial<UserAttributes>) =>
    buildAccessPolicy(roles, { id: USER, ...user }).types[TYPE.id]?.read;
  const plainRead = () => readOf([PLAIN], {});

  it('10,000 ids are 50 in nodes of 200 with the same left; 10,001 are refused, also beside another role', () => {
    const role = readRole(1, inUnits('user.orgUnits'));
    const at = readOf([role], { orgUnits: POOL.slice(0, 10_000) });
    const root = at?.when?.root as { op: string; args: { op: string; right: unknown[] }[] };
    expect(root.op).toBe('or');
    expect(root.args).toHaveLength(50);
    for (const chunk of root.args) {
      expect(chunk).toMatchObject({ op: 'in', left: { field: REF } });
      expect(chunk.right).toHaveLength(200);
    }
    expect(neverAllows({ types: {} }, at)).toBe(false);
    expect(readOf([role], { orgUnits: POOL.slice(0, 10_001) })).toEqual(DENY);
    expect(readOf([role, PLAIN], { orgUnits: POOL.slice(0, 10_001) })).toEqual(plainRead());
  });

  it('two variables together pass the cap: 5,000 + 5,000 is allowed, 5,000 + 5,001 refused; one variable twice counts twice', () => {
    const two = readRole(1, {
      op: 'or',
      args: [
        inUnits('user.orgUnits'),
        { op: 'in', left: { field: 'ownerId' }, right: [v('user.colleagues')] },
      ],
    });
    const fiveK = POOL.slice(0, 5_000);
    expect(readOf([two], { orgUnits: fiveK, colleagues: fiveK })?.allow).toBe(true);
    expect(readOf([two], { orgUnits: fiveK, colleagues: POOL.slice(0, 5_001) })).toEqual(DENY);
    expect(readOf([two, PLAIN], { orgUnits: fiveK, colleagues: POOL.slice(0, 5_001) })).toEqual(
      plainRead(),
    );
    const twice = readRole(2, {
      op: 'and',
      args: [inUnits('user.orgUnits'), inUnits('user.orgUnits')],
    });
    expect(readOf([twice], { orgUnits: fiveK })?.allow).toBe(true);
    expect(readOf([twice], { orgUnits: POOL.slice(0, 5_001) })).toEqual(DENY);
    // The primary unit is one id more.
    const withPrimary = readRole(3, {
      op: 'or',
      args: [inUnits('user.orgUnits'), { op: 'eq', left: { field: REF }, right: P }],
    });
    expect(
      readOf([withPrimary], { orgUnits: POOL.slice(0, 9_999), primaryOrgUnit: id(1) })?.allow,
    ).toBe(true);
    expect(
      readOf([withPrimary], { orgUnits: POOL.slice(0, 10_000), primaryOrgUnit: id(1) }),
    ).toEqual(DENY);
  });

  it('a chunked condition that parseExpr finds too deep is refused, never unconditional', () => {
    let node: unknown = inUnits('user.orgUnits');
    for (let i = 0; i < 9; i++) node = notOf(node);
    const deep = readRole(1, node);
    // 200 ids: one in node, still at depth 10.
    expect(readOf([deep], { orgUnits: POOL.slice(0, 200) })?.allow).toBe(true);
    // 201 ids: an or of two in nodes, one level deeper than records.md §4.1 allows.
    const refused = readOf([deep], { orgUnits: POOL.slice(0, 201) });
    expect(refused).toEqual(DENY);
    expect(readOf([deep, PLAIN], { orgUnits: POOL.slice(0, 201) })).toEqual(plainRead());
    // No id at all: the node kept beside its constant is one level deeper too (T12CS12).
    expect(readOf([deep], { orgUnits: [] })).toEqual(DENY);
    // Configuration refuses such a condition outright.
    expect(() => parseRoleCondition(doc(node))).toThrow(
      expect.objectContaining({ reason: 'too_complex' }),
    );
  });

  it('a union of roles past the 200-node ceiling of records.md §4.1 refuses the action, never unconditional', () => {
    // 49 nodes of 201 ids each: 147 nodes and 9,849 ids, accepted alone; two such roles are not.
    const wide = (n: number) =>
      readRole(n, {
        op: 'or',
        args: Array.from({ length: 49 }, () => inUnits('user.orgUnits')),
      });
    const user = { orgUnits: POOL.slice(0, 201) };
    expect(readOf([wide(1)], user)?.allow).toBe(true);
    expect(readOf([wide(1), wide(2)], user)).toEqual(DENY);
    expect(readOf([wide(1), wide(2), PLAIN], user)).toEqual(DENY);
  });
});

describe('(c) via follows exactly one step, with the target read condition of the same user', () => {
  // Also proven, by hand-built policies, in `packages/records/test/via/via-read.test.ts` ("a branch
  // of the target's own read rule is not followed (one step)", "a rule binding more than 20000
  // parameters is refused"). Here the policies come from roles through `buildAccessPolicy`, with
  // role variables, as a request builds them.
  const schema = viaSchema();
  const contact = typeIn(schema, 'json');
  const account = typeIn(schema, 'table');
  const U1 = newId();
  const U2 = newId();
  let tenant: TestTenant;
  let db: TenantDb;
  const ids: Record<string, string> = {};
  const colleaguesIn = (fieldId: string) =>
    doc({ op: 'in', left: { field: fieldId }, right: [v('user.colleagues')] });
  /** Contacts through `account`; accounts whose `user` is a colleague. */
  const LINK = roleOf(1, {
    [contact.id]: { read: { allow: true, via: [{ field: f(contact, 'account') }] } },
    [account.id]: { read: { allow: true, when: colleaguesIn(f(account, 'user')) } },
  });
  const textOf = (row: RecordRow) => row.values[f(contact, 'text')] as string;
  const contactsOf = async (roles: RoleDef[], user: PolicyUser) => {
    const store = storeOf(db, schema, buildAccessPolicy(roles, user), {
      userId: user.id as string,
    });
    const listed = (await store.list({ typeId: contact.id, limit: 200 })).rows.map(textOf).sort();
    const many = (await store.getMany(contact.id, Object.values(ids))).map(textOf).sort();
    expect(many).toEqual(listed);
    return listed;
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const sys = storeOf(db, schema, systemPolicy());
    const make = async (typeId: string, values: Record<string, unknown>) => {
      const type = typeId === contact.id ? contact : account;
      const row = await sys.create(typeId, { values: byId(type, values) });
      ids[values.text as string] = row.id;
      return row.id;
    };
    const a1 = await make(account.id, { text: 'A1', user: U1 });
    const a2 = await make(account.id, { text: 'A2', user: U2 });
    const c1 = await make(contact.id, { text: 'C1', account: a1, user: U1 });
    await make(contact.id, { text: 'C2', account: a2 });
    // A3 points back at C1; C3 points at A3: readable only if a second step were followed.
    const a3 = await make(account.id, { text: 'A3', account: c1 });
    await make(contact.id, { text: 'C3', account: a3 });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('two users with the same link role reach the contacts of their own accounts only', async () => {
    expect(await contactsOf([LINK], { id: U1, colleagues: [U1] })).toEqual(['C1']);
    expect(await contactsOf([LINK], { id: U2, colleagues: [U2] })).toEqual(['C2']);
    expect(await contactsOf([LINK], { id: U1, colleagues: [U1, U2] })).toEqual(['C1', 'C2']);
    // The ids are in the policy: the store's actor never expands a variable again.
    const policy = buildAccessPolicy([LINK], { id: U1, colleagues: [U1] });
    const asU2 = storeOf(db, schema, policy, { userId: U2 });
    expect((await asU2.list({ typeId: contact.id })).rows.map(textOf)).toEqual(['C1']);
  });

  it('a target whose read rule is itself a link rule is not followed a second step', async () => {
    const plainC1 = roleOf(2, {
      [contact.id]: {
        read: {
          allow: true,
          when: doc({ op: 'eq', left: { field: f(contact, 'text') }, right: val('C1') }),
        },
      },
    });
    const step = roleOf(3, {
      [contact.id]: { read: { allow: true, via: [{ field: f(contact, 'account') }] } },
      [account.id]: { read: { allow: true, via: [{ field: f(account, 'account') }] } },
    });
    const user = { id: U1, colleagues: [U1] };
    // A3 is readable through its one step (it points at C1); C3 would need two.
    expect(await contactsOf([plainC1, step], user)).toEqual(['C1']);
    const store = storeOf(db, schema, buildAccessPolicy([plainC1, step], user), { userId: U1 });
    const accounts = (await store.list({ typeId: account.id })).rows.map(
      (r) => r.values[f(account, 'text')],
    );
    expect(accounts).toEqual(['A3']);
  });

  it('a rule over the store parameter bound never allows; under it the same roles do', async () => {
    const plainOwn = roleOf(4, {
      [contact.id]: { read: { allow: true, when: colleaguesIn(f(contact, 'user')) } },
    });
    const many = (n: number) => [U1, ...Array.from({ length: n - 1 }, () => newId())];
    // 9,000 ids in each condition: about 18,000 parameters, allowed.
    expect(await contactsOf([plainOwn, LINK], { id: U1, colleagues: many(9_000) })).toEqual(['C1']);
    // 10,000 ids in each (each condition at the cap): over 20,000 parameters, refused whole.
    const over = buildAccessPolicy([plainOwn, LINK], { id: U1, colleagues: many(10_000) });
    expect(over.types[contact.id]?.read.allow).toBe(true);
    const store = storeOf(db, schema, over, { userId: U1 });
    expect(await errorOf(() => store.list({ typeId: contact.id }))).toBeInstanceOf(ForbiddenError);
    expect(await store.getMany(contact.id, Object.values(ids))).toEqual([]);
  }, 30_000);
});

describe('(e) the attribute cache bound', () => {
  // `packages/permissions/test/org/attributes.test.ts` proves the cache's rules with small
  // options ("the cache serves an entry for ttlMs…", "the cache drops the entries loaded longest
  // ago beyond maxEntries"). Here: the default bound itself (30 s, 10,000 entries) and two
  // tenants with one user id.
  /** A database handle that answers one unit, named by its tenant, and counts its reads. */
  function fakeDb(tenantId: string, unitId: string) {
    const counter = { reads: 0 };
    const db = {
      tenantId,
      read: async <T>(fn: (tx: unknown) => Promise<T>) => {
        counter.reads += 1;
        return fn({
          tenantId,
          query: async (_sql: string, params: unknown[]) => [
            { list: 'orgUnits', id: unitId },
            { list: 'orgUnitsBelow', id: unitId },
            { list: 'primaryOrgUnit', id: unitId },
            { list: 'colleagues', id: params[1] },
          ],
        });
      },
    } as unknown as TenantDb;
    return { db, counter };
  }
  const clock = () => {
    let now = 5_000_000;
    return { now: () => now, tick: (ms: number) => (now += ms) };
  };

  it('entries older than 30 s are read again', async () => {
    expect(ATTRIBUTE_CACHE_TTL_MS).toBe(30_000);
    const time = clock();
    const cache = createAttributeCache({ now: time.now });
    const { db, counter } = fakeDb(TENANT, id(1));
    await cache.get(db, USER);
    time.tick(29_999);
    await cache.get(db, USER);
    expect(counter.reads).toBe(1);
    time.tick(1);
    expect((await cache.get(db, USER)).orgUnits).toEqual([id(1)]);
    expect(counter.reads).toBe(2);
  });

  it('more than 10,000 entries drop the oldest', async () => {
    expect(ATTRIBUTE_CACHE_MAX_ENTRIES).toBe(10_000);
    const cache = createAttributeCache();
    const { db, counter } = fakeDb(TENANT, id(1));
    const users = Array.from({ length: ATTRIBUTE_CACHE_MAX_ENTRIES + 1 }, (_, n) => id(100 + n));
    for (const u of users) await cache.get(db, u);
    expect(counter.reads).toBe(10_001);
    // The second is still kept; the first, loaded longest ago, was dropped and is read again.
    await cache.get(db, users[1] as string);
    expect(counter.reads).toBe(10_001);
    await cache.get(db, users[0] as string);
    expect(counter.reads).toBe(10_002);
  }, 30_000);

  it('two tenants never share an entry, for the same user id', async () => {
    const cache = createAttributeCache();
    const a = fakeDb(id(0xa), id(0xa1));
    const b = fakeDb(id(0xb), id(0xb1));
    expect((await cache.get(a.db, USER)).orgUnits).toEqual([id(0xa1)]);
    expect((await cache.get(b.db, USER)).orgUnits).toEqual([id(0xb1)]);
    expect((await cache.get(a.db, USER)).primaryOrgUnit).toBe(id(0xa1));
    expect((await cache.get(b.db, USER)).primaryOrgUnit).toBe(id(0xb1));
    expect([a.counter.reads, b.counter.reads]).toEqual([1, 1]);
  });
});

describe('the parts outside the store that read a policy fail closed with link rules and variables', () => {
  // Tests elsewhere that already prove a part:
  // - intersectPolicies with link rules: `intersect.test.ts` ("never returns a branch…", "reads a
  //   rule with branches but no `when` as the false condition"); a preview as roles built with the
  //   stored attributes only: `packages/server/test/request-path/access-attributes.test.ts`
  //   ("attribute members on input.user of loadAccess change nothing").
  // - buildServicePolicy: `service.test.ts` ("a condition with a role variable that is refused
  //   stays refused, never expanded empty", "a refused condition on a link rule allows nothing").
  // - coverIssues: `cover.test.ts`; conditionIssues: `packages/server/test/workflows/
  //   publish-check.test.ts` (variable and link-rule cases).
  // - the resolved configuration: `packages/config/test/access-rules.test.ts` ("is opaque for a
  //   role with a role variable and for a link rule").
  // - the device digest and device.open: `packages/server/test/device/digest.test.ts`,
  //   `open-scopes.test.ts`.
  // The edges left: a refused variable condition through intersect and the service policy, and the
  // invariant that a built rule with branches always has `when` (what `resolveConfig`'s `accessOf`
  // and the formula loader's `conditional()` count on).
  const units = doc({ op: 'in', left: { field: REF }, right: [v('user.orgUnits')] });
  const scoped = roleOf(1, { [TYPE.id]: { read: { allow: true, when: units } } });

  it('intersectPolicies: a side refused by the cap stays refused; an expanded side holds only its own ids', () => {
    const open = buildAccessPolicy([roleOf(2, { [TYPE.id]: { read: { allow: true } } })], {
      id: USER,
    });
    const over = buildAccessPolicy([scoped], { id: USER, orgUnits: POOL });
    expect(intersectPolicies(over, open).types[TYPE.id]?.read).toEqual(DENY);
    expect(intersectPolicies(open, over).types[TYPE.id]?.read).toEqual(DENY);
    const own = buildAccessPolicy([scoped], { id: USER, orgUnits: [id(1)] });
    const both = intersectPolicies(own, open).types[TYPE.id]?.read;
    expect(both).toEqual({
      allow: true,
      when: doc({ op: 'in', left: { field: REF }, right: [val(id(1))] }),
    });
    expect(JSON.stringify(both)).not.toContain('user.');
  });

  it('buildServicePolicy: a variable condition never receives ids, and a link rule keeps its branch', () => {
    const linked = roleOf(3, {
      [TYPE.id]: { read: { allow: true, when: units, via: [{ field: REF }] } },
    });
    const service = buildServicePolicy([scoped, linked]);
    const text = JSON.stringify(service);
    expect(text).not.toContain('user.');
    expect(text).not.toContain('0190e12c-0000-7000-8000-5');
    const read = service.types[TYPE.id]?.read;
    expect(read?.allow).toBe(true);
    expect(read?.via?.map((b) => b.field)).toEqual([REF]);
  });

  it('coverIssues: a holder refused by the cap does not hold a variable role', () => {
    const holder = buildAccessPolicy([scoped], { id: USER, orgUnits: POOL });
    expect(coverIssues({ policy: holder, grants: grantsOf([scoped]) }, scoped)).toEqual([
      { kind: 'action', typeId: TYPE.id, action: 'read' },
    ]);
  });

  it('every built rule with branches has a when, whatever the roles (property)', () => {
    const r = random(0x51a);
    for (let n = 0; n < 200; n++) {
      const roles = Array.from({ length: 1 + r.int(4) }, (_, i) => {
        const rule: Record<string, unknown> = { allow: r.next() < 0.9 };
        if (r.next() < 0.6) rule.via = [{ field: r.pick([REF, USERF, TEXT]) }];
        if (r.next() < 0.5) rule.when = r.pick([units, TEXT_X]);
        return roleOf(i + 1, {
          [TYPE.id]: { read: rule as AccessRule, update: rule as AccessRule },
        });
      });
      const policy = buildAccessPolicy(roles, { id: USER, orgUnits: [id(1)] });
      for (const action of ['read', 'create', 'update', 'delete'] as const) {
        const rule = policy.types[TYPE.id]?.[action];
        if (rule?.via !== undefined) expect(rule.when, JSON.stringify(roles)).toBeDefined();
      }
    }
  });
});

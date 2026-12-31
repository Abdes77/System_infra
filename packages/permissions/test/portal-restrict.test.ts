// restrictRecord (design part 20, 2.19, 4.5): a policy narrowed to one record and what is tied to
// it. The tables pin the rule each input rule becomes; `visible` then asks what the narrowed policy
// shows of a few rows, as the store reads a rule (permissions.md §3.2): `when`, or a branch whose
// target is readable by its own `when`, one step.
import { type Expr, ExprError, type ExprNode, evaluate, type Operand } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, RecordTypeDef, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { compileRule } from '../../records/src/store/condition.ts';
import {
  buildAccessPolicy,
  EXPORT_ACTION,
  OWN_RECORDS,
  type RoleDef,
  readOnlyPolicy,
  restrictRecord,
  type TypeRule,
  VIA_BRANCHES_MAX,
} from '../src/index.ts';

const id = (n: number): string => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
/** The linked type (a quote) and two others. */
const [QUOTE, LINE, NOTE] = [id(1), id(2), id(3)];
const [PARENT, STATUS, OF, QUOTES] = [id(11), id(12), id(21), id(22)];
/** The linked record, another one, and the id the link has as `user.id`. */
const [R, OTHER, LINK] = [id(101), id(102), id(103)];

const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const FALSE = expr({ op: 'or', args: [] });
const when = (root: ExprNode): AccessRule => ({ allow: true, when: expr(root) });
const OWN: AccessRule = { allow: true, when: OWN_RECORDS };
const eq = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const list = (op: 'in' | 'hasAny' | 'hasAll', field: string, ...values: string[]): ExprNode => ({
  op,
  left: { field },
  right: values.map((value): Operand => ({ value })),
});
const and = (...args: ExprNode[]): ExprNode => ({ op: 'and', args });
const or = (...args: ExprNode[]): ExprNode => ({ op: 'or', args });
const not = (arg: ExprNode): ExprNode => ({ op: 'not', arg });
const X = eq('id', R);
const todo = eq(STATUS, 'todo');
const ofR = eq(OF, R);
/** `n` nodes deep. */
const deep = (n: number, leaf: ExprNode): ExprNode => (n <= 1 ? leaf : and(deep(n - 1, leaf)));
/** `n` nodes in all, `leaf` first: `and` nodes of at most 100 arguments. */
const wide = (n: number, leaf: ExprNode): ExprNode => {
  const groups: ExprNode[] = [];
  let left = n - 1;
  while (left > 0) {
    const size = Math.min(left - 1, 100);
    groups.push(and(...Array.from({ length: size }, () => leaf)));
    left -= size + 1;
  }
  return and(...groups);
};
const refused = { allow: true, when: { v: 1, root: { op: 'eq' } } } as unknown as AccessRule;

const typePolicy = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: DENY,
  create: DENY,
  update: DENY,
  delete: DENY,
  hidden: [],
  readonly: [],
  ...over,
});
const DENIED = typePolicy();
const clone = <T>(x: T): T => structuredClone(x);
/** The rule the linked type's `read` becomes. */
const linked = (rule: AccessRule): AccessRule | undefined =>
  restrictRecord({ types: { [QUOTE]: typePolicy({ read: rule }) } }, QUOTE, R).types[QUOTE]?.read;
/** The rule another type's `read` becomes. */
const other = (rule: AccessRule): AccessRule | undefined =>
  restrictRecord({ types: { [LINE]: typePolicy({ read: rule }) } }, QUOTE, R).types[LINE]?.read;

const roleOf = (rules: Record<string, TypeRule>): RoleDef => ({ id: id(900), grants: {}, rules });
const built = (rules: Record<string, TypeRule>): AccessPolicy =>
  buildAccessPolicy([roleOf(rules)], { id: LINK, portalRecord: R });
const portalRecord = (field: string): AccessRule =>
  ({
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field }, right: { var: 'user.portalRecord' } } },
  }) as unknown as AccessRule;

// ---------- a few rows, read as the store reads them ----------

const field = (fid: string, type: string, targetTypeId?: string) =>
  ({ id: fid, key: `f${fid.slice(-3)}`, type, ...(targetTypeId ? { targetTypeId } : {}) }) as never;
const TYPES = [
  {
    id: QUOTE,
    fields: [field(PARENT, 'reference', QUOTE), field(STATUS, 'text')],
  },
  {
    id: LINE,
    fields: [
      field(OF, 'reference', QUOTE),
      field(QUOTES, 'multiReference', QUOTE),
      field(STATUS, 'text'),
    ],
  },
  { id: NOTE, fields: [field(OF, 'reference', LINE), field(STATUS, 'text')] },
].map((t) => ({ key: 't', storage: 'json', ...t }) as RecordTypeDef);
const typeOf = (typeId: string) => TYPES.find((t) => t.id === typeId) as RecordTypeDef;
interface Row {
  name: string;
  typeId: string;
  id: string;
  ownerId: string;
  values: Record<string, string | string[]>;
}
const row = (name: string, typeId: string, n: string, values: Row['values'], ownerId = OTHER) => ({
  name,
  typeId,
  id: n,
  ownerId,
  values: { [STATUS]: 'todo', ...values },
});
const ROWS: Row[] = [
  row('the quote', QUOTE, R, { [PARENT]: OTHER }, LINK),
  row('another quote', QUOTE, OTHER, {}),
  row('a quote under the quote', QUOTE, id(104), { [PARENT]: R }, LINK),
  row('a line of the quote', LINE, id(111), { [OF]: R, [QUOTES]: [R] }),
  row('a line of another quote', LINE, id(112), { [OF]: OTHER, [QUOTES]: [OTHER] }, LINK),
  row('a line of both quotes', LINE, id(113), { [OF]: OTHER, [QUOTES]: [OTHER, R] }),
  row('a line without a quote', LINE, id(114), {}, LINK),
  row('a note on a line of the quote', NOTE, id(121), { [OF]: id(111) }),
  row('a note on another line', NOTE, id(122), { [OF]: id(112) }, LINK),
];
function visible(policy: AccessPolicy): string[] {
  // A condition on a field the type does not have does not compile, and so never allows.
  const holds = (condition: Expr | undefined, r: Row): boolean => {
    if (condition === undefined) return true;
    try {
      return evaluate(condition, { type: typeOf(r.typeId), row: r } as never, {
        user: { id: LINK },
        now: '2026-12-25T00:00:00.000Z',
      });
    } catch (error) {
      if (error instanceof ExprError) return false;
      throw error;
    }
  };
  const ruleOf = (typeId: string) => (policy.types[typeId] ?? policy.all)?.read;
  const byWhen = (r: Row): boolean => {
    const rule = ruleOf(r.typeId);
    if (rule?.allow !== true) return false;
    return rule.when === undefined ? rule.via === undefined : holds(rule.when, r);
  };
  return ROWS.filter((r) => {
    const rule = ruleOf(r.typeId);
    if (rule?.allow !== true) return false;
    if (byWhen(r)) return true;
    return (rule.via ?? []).some((branch) => {
      const ids = [r.values[branch.field] ?? []].flat();
      const targetId = typeOf(r.typeId).fields.find((f) => f.id === branch.field)?.targetTypeId;
      return (
        holds(branch.when, r) &&
        ROWS.some((t) => t.typeId === targetId && ids.includes(t.id) && byWhen(t))
      );
    });
  }).map((r) => r.name);
}

describe('restrictRecord: the linked type', () => {
  const via = (n: number) => [{ field: id(n) }];
  const cases: [string, AccessRule, AccessRule][] = [
    ['no condition', ALLOW, when(X)],
    ['a condition', when(todo), when(and(todo, X))],
    ['OWN_RECORDS', OWN, when(and(OWN_RECORDS.root, X))],
    ['not', when(not(todo)), when(and(not(todo), X))],
    ['a condition on another record', when(eq('id', OTHER)), when(and(eq('id', OTHER), X))],
    [
      'branches beside the false condition, as buildAccessPolicy gives them',
      { allow: true, when: FALSE, via: via(11) },
      { ...when(and(FALSE.root, X)), via: [{ field: id(11), when: expr(X) }] },
    ],
    [
      'a condition and branches with and without one',
      { ...when(todo), via: [{ field: id(11), when: OWN_RECORDS }, ...via(12)] },
      {
        ...when(and(todo, X)),
        via: [
          { field: id(11), when: expr(and(OWN_RECORDS.root, X)) },
          { field: id(12), when: expr(X) },
        ],
      },
    ],
    // Without its `action` a branch would ask for `read` alone and admit more.
    [
      'branches that ask to update or to read the record they lead to',
      {
        allow: true,
        when: FALSE,
        via: [
          { field: id(11), action: 'update' },
          { field: id(12), when: OWN_RECORDS, action: 'read' },
        ],
      },
      {
        ...when(and(FALSE.root, X)),
        via: [
          { field: id(11), when: expr(X), action: 'update' },
          { field: id(12), when: expr(and(OWN_RECORDS.root, X)), action: 'read' },
        ],
      },
    ],
    [
      'a branch with an action nobody knows',
      { ...when(todo), via: [{ field: id(11), action: 'delete' }] } as never,
      DENY,
    ],
    ['a refused condition', refused, DENY],
    ['a refused condition beside a branch', { ...refused, via: via(11) }, DENY],
    // The store refuses a rule whole for one branch it cannot read (permissions.md §3.2).
    [
      'a refused condition in a branch',
      { ...when(todo), via: [{ ...refused, field: id(11) } as never, ...via(12)] },
      DENY,
    ],
    [
      'the only branch refused',
      { allow: true, via: [{ field: id(11), when: refused.when as Expr }] },
      DENY,
    ],
    ['branches that are no list', { allow: true, via: { field: id(11) } } as never, DENY],
    ['a branch without a field', { allow: true, via: [{}] } as never, DENY],
    [
      'too many branches',
      { allow: true, via: Array.from({ length: VIA_BRANCHES_MAX + 1 }, () => ({ field: OF })) },
      DENY,
    ],
    ['no permission', DENY, DENY],
    ['a condition beside no permission', { allow: false, when: expr(todo) }, DENY],
    ['allow that is not true', { allow: 'yes' } as never, DENY],
  ];
  it.each(cases)('%s', (_, rule, expected) => {
    expect(linked(rule)).toEqual(expected);
  });

  it('a rule with via only is not widened to the record', () => {
    const rule: AccessRule = { allow: true, via: [{ field: PARENT }] };
    expect(linked(rule)).toEqual({
      allow: true,
      when: FALSE,
      via: [{ field: PARENT, when: expr(X) }],
    });
    // The quote's parent is another quote, which nothing admits: the link sees no quote at all.
    expect(
      visible(restrictRecord({ types: { [QUOTE]: typePolicy({ read: rule }) } }, QUOTE, R)),
    ).toEqual([]);
  });

  it('a branch the store refuses is not dropped to open the record', () => {
    // The store never allows a rule with such a branch (permissions.md §3.2: a malformed `via`),
    // so the given policy shows no quote. Dropping the branch would leave `todo and id eq R`,
    // which shows the linked quote: more than the policy that was narrowed.
    const broken = [{ field: PARENT, when: refused.when as Expr }];
    const nothing = [{ field: PARENT, when: null as never }];
    for (const via of [broken, nothing, [{ field: STATUS }, ...broken]]) {
      expect(linked({ ...when(todo), via })).toEqual(DENY);
      expect(linked({ allow: true, when: FALSE, via })).toEqual(DENY);
      expect(linked({ allow: true, via })).toEqual(DENY);
      const p = typePolicy({ read: ALLOW, actions: { [EXPORT_ACTION]: { ...when(todo), via } } });
      expect(restrictRecord({ types: { [QUOTE]: p } }, QUOTE, R).types[QUOTE]?.actions).toEqual({
        [EXPORT_ACTION]: DENY,
      });
    }
    // Nor is one that is refused only once the record is joined to it: what is left of the rule may
    // be within a bound the whole rule was over (the next case).
    const atLimit = [{ field: PARENT, when: expr(deep(10, todo)) }, { field: STATUS }];
    expect(linked({ ...when(todo), via: atLimit })).toEqual(DENY);
  });

  it('a rule the store refuses for the role stays refused for a link', () => {
    // C: a branch at the depth limit that brings the rule over the store's bound of parameters. (A
    // and B, a branch to a type that is not tied, need a schema: portal-link.test.ts of `@erp/config`.)
    const many = (count: number): ExprNode =>
      or(
        ...Array.from({ length: count / 200 }, (_, n) =>
          list('in', STATUS, ...Array.from({ length: 200 }, (_, i) => `state ${n * 200 + i}`)),
        ),
      );
    /** Whether the store takes the rule, and the condition it compiles it to allows. */
    const compiles = (read: AccessRule | undefined): boolean =>
      compileRule(
        {
          db: { tenantId: id(1) } as never,
          schema: { types: TYPES } as never,
          policy: { types: { [QUOTE]: typePolicy({ read: read ?? DENY }) } },
          actor: { userId: LINK, staffId: null, requestId: 'restrict' },
          now: () => new Date(0),
        },
        typeOf(QUOTE),
        read,
      ) !== null;
    const ruleOf = (count: number, depth: number): AccessRule => ({
      ...when(todo),
      via: [{ field: PARENT, when: expr(deep(depth, many(count))) }],
    });
    // `many` is two nodes deep, so nine deep is the limit of ten.
    expect(compiles(ruleOf(20_000, 9))).toBe(false);
    expect(compiles(linked(ruleOf(20_000, 9)))).toBe(false);
    expect(compiles(linked({ ...ruleOf(20_000, 9), when: undefined } as never))).toBe(false);
    // The control: within both bounds the store takes the rule, before and after.
    expect(compiles(ruleOf(200, 8))).toBe(true);
    expect(compiles(linked(ruleOf(200, 8)))).toBe(true);
  });

  it('every action is restricted like read', () => {
    const p = typePolicy({ read: ALLOW, create: ALLOW, update: OWN, delete: when(todo) });
    expect(restrictRecord({ types: { [QUOTE]: p } }, QUOTE, R).types[QUOTE]).toEqual(
      typePolicy({
        read: when(X),
        create: when(X),
        update: when(and(OWN_RECORDS.root, X)),
        delete: when(and(todo, X)),
      }),
    );
  });

  it('export is restricted like read', () => {
    const policy = built({
      [QUOTE]: {
        read: ALLOW,
        actions: { [EXPORT_ACTION]: when(todo), approve: ALLOW, refuse: DENY },
      },
    });
    const out = restrictRecord(policy, QUOTE, R);
    expect(out.types[QUOTE]?.actions).toEqual({
      approve: when(X),
      [EXPORT_ACTION]: when(and(todo, X)),
      refuse: DENY,
    });
    expect(readOnlyPolicy(out).types[QUOTE]?.actions).toEqual({
      approve: DENY,
      [EXPORT_ACTION]: when(and(todo, X)),
      refuse: DENY,
    });
    // Without named actions there are none: `export` is the restricted `read`.
    expect(restrictRecord(built({ [QUOTE]: { read: ALLOW } }), QUOTE, R).types[QUOTE]).toEqual(
      typePolicy({ read: when(X) }),
    );
  });

  it('the type is restricted when only all allows it', () => {
    const all = typePolicy({ read: ALLOW, update: ALLOW, hidden: [STATUS], readonly: [OF] });
    const out = restrictRecord({ types: {}, all }, QUOTE, R);
    expect(out.types).toEqual({
      [QUOTE]: typePolicy({
        read: when(X),
        update: when(X),
        hidden: [STATUS],
        readonly: [OF],
      }),
    });
    expect(out.all).toEqual(typePolicy({ hidden: [STATUS], readonly: [OF] }));
    expect(visible(out)).toEqual(['the quote']);
    // An entry of its own stands before `all`, also one that allows nothing.
    expect(restrictRecord({ types: { [QUOTE]: DENIED }, all }, QUOTE, R).types).toEqual({
      [QUOTE]: DENIED,
    });
  });

  it('a condition at the limit allows nothing', () => {
    expect(linked(when(deep(9, todo)))).toEqual(when(and(deep(9, todo), X)));
    expect(linked(when(deep(10, todo)))).toEqual(DENY);
    expect(linked(when(wide(198, todo)))).toEqual(when(and(wide(198, todo), X)));
    expect(linked(when(wide(199, todo)))).toEqual(DENY);
    expect(linked(when(wide(200, todo)))).toEqual(DENY);
    // Both are conditions the store accepts as they are.
    expect(other(when(deep(10, ofR)))).toEqual(when(deep(10, ofR)));
    expect(other(when(wide(200, ofR)))).toEqual(when(wide(200, ofR)));
    // In a branch as beside one: the whole rule.
    const branch = { field: PARENT, when: expr(deep(10, todo)) };
    expect(linked({ ...when(todo), via: [branch] })).toEqual(DENY);
    expect(linked({ ...when(deep(10, todo)), via: [{ field: PARENT }] })).toEqual(DENY);
  });

  it('a self-reference shows no other record', () => {
    // Read the record, and every quote whose parent is readable.
    const read: AccessRule = { ...portalRecord('id'), via: undefined };
    const policy = buildAccessPolicy(
      [
        roleOf({ [QUOTE]: { read } }),
        {
          ...roleOf({ [QUOTE]: { read: { allow: true, via: [{ field: PARENT }] } } }),
          id: id(901),
        },
      ],
      { id: LINK, portalRecord: R },
    );
    expect(visible(policy)).toEqual(['the quote', 'a quote under the quote']);
    expect(visible(restrictRecord(policy, QUOTE, R))).toEqual(['the quote']);
  });
});

describe('restrictRecord: every other type', () => {
  it('a branch keeps what it asks of the record it leads to, and an unknown action refuses the rule', () => {
    const via = [
      { field: OF, action: 'update' as const },
      { field: QUOTES, when: expr(todo), action: 'update' as const },
      { field: QUOTES, action: 'read' as const },
    ];
    expect(other({ allow: true, when: FALSE, via })).toEqual({ allow: true, when: FALSE, via });
    expect(
      other({ allow: true, when: FALSE, via: [{ field: OF, action: 'delete' }] } as never),
    ).toEqual(DENY);
  });

  const VAR: Operand = { var: 'user.id' };
  const tied: [string, ExprNode][] = [
    ['a reference to the record', ofR],
    ['the value on the left', { op: 'eq', left: { value: R }, right: { field: OF } }],
    ['in with the record alone', list('in', OF, R)],
    ['and with one tied argument', and(todo, ofR)],
    ['or whose alternatives are all tied', or(ofR, list('hasAny', QUOTES, R), and(todo, ofR))],
    ['an empty or, which is false', FALSE.root],
    ['and with a false argument', and(todo, or())],
    ['and with a not beside the tied argument', and(not(todo), ofR)],
  ];
  it.each(tied)('stays as it is: %s', (_, root) => {
    expect(other(when(root))).toEqual(when(root));
  });

  const untied: [string, ExprNode][] = [
    ['a reference to another record', eq(OF, OTHER)],
    ['a condition that names no record', todo],
    ['OWN_RECORDS', OWN_RECORDS.root],
    ['in with a second value', list('in', OF, R, OTHER)],
    ['in with a variable', { op: 'in', left: { field: OF }, right: [{ value: R }, VAR] }],
    [
      'in with a field',
      { op: 'in', left: { field: OF }, right: [{ value: R }, { field: PARENT }] },
    ],
    ['the record on the left of in', { op: 'in', left: { value: R }, right: [{ value: R }] }],
    ['two equal values, no field', { op: 'eq', left: { value: R }, right: { value: R } }],
    ['two fields', { op: 'eq', left: { field: OF }, right: { field: PARENT } }],
    ['an empty and, which is true', and()],
    ['and without a tied argument', and(todo, OWN_RECORDS.root)],
    ['or with a true alternative', or(ofR, and())],
    ['and of an or with an untied alternative', and(todo, or(ofR, todo))],
    ['contains', { op: 'contains', left: { field: STATUS }, right: { value: R } }],
    ['startsWith', { op: 'startsWith', left: { field: STATUS }, right: { value: R } }],
    ['lte', { op: 'lte', left: { field: STATUS }, right: { value: R } }],
    ['gte', { op: 'gte', left: { field: STATUS }, right: { value: R } }],
    ['empty', { op: 'empty', arg: { field: OF } }],
    ['the record in capitals', eq(OF, R.toUpperCase())],
    ['an empty list', { op: 'hasAny', left: { field: QUOTES }, right: [] }],
    ['an empty list of hasAll', { op: 'hasAll', left: { field: QUOTES }, right: [] }],
  ];
  it.each(untied)('gives nothing: %s', (_, root) => {
    expect(other(when(root))).toEqual(DENY);
  });

  it('a type read without a condition gives a link nothing', () => {
    const p = typePolicy({
      read: ALLOW,
      create: ALLOW,
      update: when(ofR),
      delete: ALLOW,
      actions: { [EXPORT_ACTION]: when(ofR), approve: ALLOW },
      hidden: [STATUS],
      readonly: [OF],
    });
    expect(restrictRecord({ types: { [LINE]: p } }, QUOTE, R).types[LINE]).toEqual(
      typePolicy({
        actions: { [EXPORT_ACTION]: DENY, approve: DENY },
        hidden: [STATUS],
        readonly: [OF],
      }),
    );
  });

  it('an or with one untied alternative gives nothing', () => {
    expect(other(when(or(ofR, OWN_RECORDS.root)))).toEqual(DENY);
    // The union of two roles is such an `or`.
    const policy = buildAccessPolicy(
      [
        roleOf({ [LINE]: { read: portalRecord(OF) } }),
        { ...roleOf({ [LINE]: { read: OWN } }), id: id(901) },
      ],
      { id: LINK, portalRecord: R },
    );
    expect(visible(policy)).toEqual([
      'a line of the quote',
      'a line of another quote',
      'a line without a quote',
    ]);
    expect(visible(restrictRecord(policy, QUOTE, R))).toEqual([]);
  });

  it('not and ne tie nothing', () => {
    expect(other(when(not(ofR)))).toEqual(DENY);
    expect(other(when(not(not(ofR))))).toEqual(DENY);
    expect(other(when(not(or())))).toEqual(DENY);
    expect(other(when(not(eq(OF, OTHER))))).toEqual(DENY);
    expect(other(when({ op: 'ne', left: { field: OF }, right: { value: R } }))).toEqual(DENY);
    expect(other(when({ op: 'ne', left: { field: OF }, right: { value: OTHER } }))).toEqual(DENY);
  });

  it('a multiReference that names the record is tied, by hasAny alone and by hasAll with others', () => {
    const reading = (root: ExprNode) =>
      visible(restrictRecord({ types: { [LINE]: typePolicy({ read: when(root) }) } }, QUOTE, R));
    expect(reading(list('hasAny', QUOTES, R))).toEqual([
      'a line of the quote',
      'a line of both quotes',
    ]);
    expect(reading(list('hasAll', QUOTES, R))).toEqual([
      'a line of the quote',
      'a line of both quotes',
    ]);
    expect(reading(list('hasAll', QUOTES, OTHER, R))).toEqual(['a line of both quotes']);
    expect(reading(list('hasAll', QUOTES, OTHER))).toEqual([]);
  });

  it('hasAny with a second value ties nothing', () => {
    expect(other(when(list('hasAny', QUOTES, R, OTHER)))).toEqual(DENY);
    expect(other(when(list('hasAny', QUOTES, OTHER)))).toEqual(DENY);
    const withVar: ExprNode = { op: 'hasAny', left: { field: QUOTES }, right: [{ value: R }, VAR] };
    expect(other(when(withVar))).toEqual(DENY);
  });

  it('branches stay, whatever they say; the condition beside them is judged', () => {
    const via = [{ field: OF }, { field: QUOTES, when: expr(todo) }];
    expect(other({ allow: true, when: FALSE, via })).toEqual({ allow: true, when: FALSE, via });
    expect(other({ allow: true, via })).toEqual({ allow: true, when: FALSE, via });
    expect(other({ ...when(ofR), via })).toEqual({ ...when(ofR), via });
    expect(other({ ...when(todo), via })).toEqual(DENY);
  });

  it('a broken rule gives nothing', () => {
    expect(other(refused)).toEqual(DENY);
    // One refused half refuses the whole condition, beside a tied half too.
    const half = { op: 'or', args: [ofR, { op: 'eq' }] } as unknown as ExprNode;
    expect(other(when(half))).toEqual(DENY);
    expect(other(when({ op: 'and', args: [ofR, { op: 'eq' }] } as unknown as ExprNode))).toEqual(
      DENY,
    );
    expect(linked(when(half))).toEqual(DENY);
    expect(other({ allow: true, via: { field: OF } } as never)).toEqual(DENY);
    expect(other({ allow: true, via: [{ field: 5 }] } as never)).toEqual(DENY);
    // The store refuses the whole rule for one branch it cannot read; so it stays.
    const via = [{ field: OF }, { field: QUOTES, when: refused.when as Expr }];
    expect(other({ allow: true, via })).toEqual(DENY);
    expect(other({ allow: false, when: expr(ofR) })).toEqual(DENY);
  });

  it('a named action, and a write, is judged alone', () => {
    const p = typePolicy({
      read: when(ofR),
      create: when(ofR),
      update: OWN,
      delete: ALLOW,
      actions: { [EXPORT_ACTION]: when(or(ofR, todo)), approve: when(and(ofR, todo)) },
    });
    expect(restrictRecord({ types: { [LINE]: p } }, QUOTE, R).types[LINE]).toEqual(
      typePolicy({
        read: when(ofR),
        create: when(ofR),
        actions: { [EXPORT_ACTION]: DENY, approve: when(and(ofR, todo)) },
      }),
    );
  });

  it('a branch through a field that is no reference shows nothing', () => {
    // The text of the row is the id of the readable quote, and still no link to it.
    const named = ROWS.find((r) => r.name === 'a line without a quote') as Row;
    const before = named.values[STATUS] as string;
    named.values[STATUS] = R;
    try {
      const rules = (fieldId: string): Record<string, TypeRule> => ({
        [QUOTE]: { read: ALLOW },
        [LINE]: { read: { allow: true, via: [{ field: fieldId }] } },
      });
      const shown = (fieldId: string) =>
        visible(restrictRecord(built(rules(fieldId)), QUOTE, R)).filter((n) => n !== 'the quote');
      expect(shown(STATUS)).toEqual([]);
      expect(shown(OF)).toEqual(['a line of the quote']);
    } finally {
      named.values[STATUS] = before;
    }
  });

  it('a branch leads to the record and to tied rows only, one step', () => {
    const viaOf: TypeRule = { read: { allow: true, via: [{ field: OF }] } };
    const shown = (rules: Record<string, TypeRule>) =>
      visible(restrictRecord(built(rules), QUOTE, R));
    // Lines through the quote: the notes are a second step, which the store does not take.
    expect(shown({ [QUOTE]: { read: ALLOW }, [LINE]: viaOf, [NOTE]: viaOf })).toEqual([
      'the quote',
      'a line of the quote',
    ]);
    expect(
      shown({ [QUOTE]: { read: ALLOW }, [LINE]: { read: portalRecord(OF) }, [NOTE]: viaOf }),
    ).toEqual(['the quote', 'a line of the quote', 'a note on a line of the quote']);
    // The lines are not tied: nothing of them, and nothing through them.
    expect(shown({ [QUOTE]: { read: ALLOW }, [LINE]: { read: OWN }, [NOTE]: viaOf })).toEqual([
      'the quote',
    ]);
    expect(shown({ [QUOTE]: { read: ALLOW }, [LINE]: { read: ALLOW }, [NOTE]: viaOf })).toEqual([
      'the quote',
    ]);
  });
});

describe('restrictRecord: the whole policy', () => {
  const policy = (): AccessPolicy => ({
    types: {
      [QUOTE]: typePolicy({
        read: { ...when(todo), via: [{ field: PARENT, when: OWN_RECORDS }, { field: STATUS }] },
        update: ALLOW,
        actions: { [EXPORT_ACTION]: when(todo) },
        hidden: [STATUS],
        readonly: [PARENT],
      }),
      [LINE]: typePolicy({
        read: { ...when(ofR), via: [{ field: OF, when: expr(todo) }] },
        actions: { approve: when(ofR) },
        hidden: [QUOTES],
      }),
      [NOTE]: typePolicy({ read: ALLOW, readonly: [OF] }),
    },
    all: typePolicy({ read: when(ofR), hidden: [STATUS] }),
  });

  it('an unknown type and __proto__ stay absent', () => {
    for (const typeId of [id(77), '__proto__', 'constructor']) {
      const out = restrictRecord({ types: { [LINE]: typePolicy({ read: ALLOW }) } }, typeId, R);
      expect(Reflect.ownKeys(out.types), typeId).toEqual([LINE]);
      expect(Object.getPrototypeOf(out.types)).toBe(Object.prototype);
      expect('all' in out).toBe(false);
    }
    const out = restrictRecord({ types: {}, all: typePolicy({ read: ALLOW }) }, '__proto__', R);
    expect(Reflect.ownKeys(out.types)).toEqual([]);
    expect(out.all).toEqual(DENIED);
  });

  it('an empty record id ties no text that is empty', () => {
    // `eq(<text>, '')` would name the record if the id were not looked at first.
    const nameless = { read: when(eq(STATUS, '')), update: when(eq(STATUS, '')) };
    for (const p of [
      { types: { [LINE]: typePolicy(nameless) } },
      { types: {}, all: typePolicy(nameless) },
    ]) {
      const out = restrictRecord(p, QUOTE, '');
      expect(out.types[LINE] ?? out.all).toEqual(DENIED);
      expect(visible(out)).toEqual([]);
    }
  });

  it('a type that only a tied all covers is read by it, to the record alone', () => {
    const out = restrictRecord({ types: {}, all: typePolicy({ read: when(ofR) }) }, QUOTE, R);
    expect(out.all).toEqual(typePolicy({ read: when(ofR) }));
    expect(out.types).toEqual({ [QUOTE]: typePolicy({ read: when(and(ofR, X)) }) });
    expect(visible(out)).toEqual(['a line of the quote']);
    // With one untied way in it covers nothing.
    const untied = typePolicy({ read: when(or(ofR, todo)) });
    expect(visible(restrictRecord({ types: {}, all: untied }, QUOTE, R))).toEqual([]);
  });

  it.each([
    ['in capitals', R.toUpperCase()],
    ['empty', ''],
    ['with a line end', `${R}\n`],
    ['no text', null as never],
    ['a list of one id', [R] as never],
  ])('a record id %s allows nothing at all', (_, recordId) => {
    const out = restrictRecord(policy(), QUOTE, recordId);
    const deniedActions = { [EXPORT_ACTION]: DENY };
    expect(out).toEqual({
      types: {
        [QUOTE]: typePolicy({ actions: deniedActions, hidden: [STATUS], readonly: [PARENT] }),
        [LINE]: typePolicy({ actions: { approve: DENY }, hidden: [QUOTES] }),
        [NOTE]: typePolicy({ readonly: [OF] }),
      },
      all: typePolicy({ hidden: [STATUS] }),
    });
  });

  it('the argument is not changed', () => {
    const given = policy();
    const before = clone(given);
    const out = restrictRecord(given, QUOTE, R);
    expect(given).toEqual(before);
    // No object of the result is one of the argument's.
    const objects = (x: unknown, into = new Set<object>()): Set<object> => {
      if (typeof x !== 'object' || x === null) return into;
      into.add(x);
      for (const member of Object.values(x)) objects(member, into);
      return into;
    };
    const mine = objects(given);
    expect([...objects(out)].filter((o) => mine.has(o))).toEqual([]);
  });

  it('never shows a row the policy did not, nor one that is not tied to the record', () => {
    const conditions = [todo, OWN_RECORDS.root, X, ofR, list('hasAny', QUOTES, R), or(ofR, todo)];
    const TIED = ['the quote', 'a line of the quote', 'a line of both quotes'];
    let shown = 0;
    for (const typeId of [QUOTE, LINE]) {
      const link = typeId === QUOTE ? PARENT : OF;
      const fits = (n: ExprNode) =>
        typeId === LINE || !/0000000000(21|22)"/.test(JSON.stringify(n));
      const rules: AccessRule[] = [ALLOW, { allow: true, via: [{ field: link }] }];
      for (const c of conditions.filter(fits)) {
        rules.push(when(c), { ...when(c), via: [{ field: link }] });
        rules.push({ allow: true, when: FALSE, via: [{ field: link, when: expr(c) }] });
      }
      for (const read of rules) {
        const base = typeId === QUOTE ? {} : { [QUOTE]: typePolicy({ read: ALLOW }) };
        const p: AccessPolicy = { types: { ...base, [typeId]: typePolicy({ read }) } };
        const [before, after] = [visible(p), visible(restrictRecord(p, QUOTE, R))];
        expect(before).toEqual(expect.arrayContaining(after));
        expect(TIED).toEqual(expect.arrayContaining(after));
        shown += after.length;
      }
    }
    expect(shown).toBeGreaterThan(20);
  });
});

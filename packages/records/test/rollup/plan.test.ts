// TS9MS03: `scopeFieldsOf` and `planRollups` (design part 32, 2.5, 2.17 steps 1 to 7; spec Q32.14,
// Q32.15). One case per step: shapes, scope fields per role, groups (merge order and joining, the
// 4-dim and 10-measure limits), scope dims by number of roles then id, the merge of equal
// definitions, the limits per type and per tenant with their ranking, the grain, the diff against
// existing rollups; and determinism: the same input shuffled gives a deep-equal output.
import { canonicalJson } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import type { AccessRule, Expr, ExprNode, FieldDef, RecordTypeDef } from '../../src/contract.ts';
import {
  defHash,
  type ExistingRollup,
  type PlanInput,
  type PlannedRollup,
  type PlanRole,
  planRollups,
  type RollupDef,
  scopeFieldsOf,
  TOTALS_ROLLUPS_PER_TENANT,
  TOTALS_ROLLUPS_PER_TYPE,
  type TotalsShape,
} from '../../src/rollup/index.ts';
import { Rng } from './gen.ts';

// ---------- fixtures ----------

const hex = (n: number, w: number) => n.toString(16).padStart(w, '0');
const typeIdOf = (t: number) => `0190b000-0000-7000-8${hex(t, 3)}-000000000000`;
const fieldId = (t: number, n: number) => `0190b000-0000-7000-8${hex(t, 3)}-${hex(n, 12)}`;

/** Ten text dims `d1`…`d10`, fourteen number measures `m1`…`m14`, and a few others. */
function makeType(t: number): RecordTypeDef {
  const fields: FieldDef[] = [];
  for (let i = 1; i <= 10; i += 1) fields.push({ id: fieldId(t, i), key: `d${i}`, type: 'text' });
  for (let i = 1; i <= 14; i += 1) {
    fields.push({ id: fieldId(t, 0x20 + i), key: `m${i}`, type: 'number' });
  }
  fields.push({ id: fieldId(t, 0x41), key: 'day', type: 'date' });
  fields.push({ id: fieldId(t, 0x42), key: 'at', type: 'dateTime' });
  fields.push({ id: fieldId(t, 0x43), key: 'org', type: 'orgUnit' });
  fields.push({ id: fieldId(t, 0x44), key: 'note', type: 'longText' });
  return { id: typeIdOf(t), key: `plan_t${t}`, storage: 'json', fields };
}
const T1 = makeType(1);
const T2 = makeType(2);
const T3 = makeType(3);
const T4 = makeType(4);
const TYPES = [T1, T2, T3, T4];

/** The id of a field of a type by key; system field names as they are. */
function F(type: RecordTypeDef, key: string): string {
  const f = type.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key}`);
  return f.id;
}
const D = (type: RecordTypeDef, ...ns: number[]) => ns.map((n) => F(type, `d${n}`));
const M = (type: RecordTypeDef, ...ns: number[]) => ns.map((n) => F(type, `m${n}`));
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const PLACEHOLDER_ORG = '0190c000-0000-7000-8000-00000000abcd';
const expr = (root: ExprNode | Record<string, unknown>): Expr => ({ v: 1, root }) as Expr;
const eq = (field: string, right: Record<string, unknown>) =>
  ({ op: 'eq', left: { field }, right }) as ExprNode;
const OWN = expr(eq('ownerId', { var: 'user.id' }));
const allow = (when?: Expr, via?: AccessRule['via']): AccessRule => ({
  allow: true,
  ...(when ? { when } : {}),
  ...(via ? { via } : {}),
});

function shape(
  type: RecordTypeDef,
  dims: string[],
  measures: string[] = [],
  dateField: string | null = null,
): TotalsShape {
  return { typeId: type.id, dateField, dims, measures };
}
function role(id: number, rules: Record<string, AccessRule | undefined>): PlanRole {
  const out: PlanRole['rules'] = {};
  for (const [typeId, read] of Object.entries(rules)) out[typeId] = read ? { read } : {};
  return { id: `0190d000-0000-7000-8000-${hex(id, 12)}`, rules: out };
}
function plan(input: Partial<PlanInput>) {
  return planRollups({ types: TYPES, shapes: [], roles: [], existing: [], ...input });
}
/** A definition as the planner builds it. */
function def(
  type: RecordTypeDef,
  dims: string[],
  measures: string[] = [],
  dateField: string | null = null,
  grain: RollupDef['grain'] = 'none',
): PlannedRollup {
  const base = {
    typeId: type.id,
    dateField,
    grain,
    dims: [...dims].sort(),
    measures: [...measures].sort(),
  };
  return { ...base, defHash: defHash(base, type) };
}
let nextId = 0;
function existing(
  d: PlannedRollup,
  state: RollupDef['state'],
  source: ExistingRollup['source'] = 'plan',
  reason: string | null = null,
  id?: string,
): ExistingRollup {
  nextId += 1;
  return {
    ...d,
    id: id ?? `0190e000-0000-7000-8000-${hex(nextId, 12)}`,
    state,
    rowCount: 0,
    memberCount: 0,
    source,
    reason,
  };
}
const dimsOf = (p: ReturnType<typeof plan>) => p.create.map((c) => c.dims);

// ---------- scopeFieldsOf (design 2.17 step 2, Q32.14) ----------

describe('scopeFieldsOf', () => {
  it('a rule that reads nothing is unmappable: absent, allow false, allow false with when', () => {
    expect(scopeFieldsOf(undefined, T1)).toBe('unmappable');
    expect(scopeFieldsOf({ allow: false }, T1)).toBe('unmappable');
    expect(scopeFieldsOf({ allow: false, when: OWN }, T1)).toBe('unmappable');
  });

  it('allow without when needs no field', () => {
    expect(scopeFieldsOf({ allow: true }, T1)).toEqual([]);
  });

  it('a rule with via is unmappable, with or without when', () => {
    const ref = F(T1, 'd1');
    expect(scopeFieldsOf({ allow: true, via: [{ field: ref }] }, T1)).toBe('unmappable');
    expect(scopeFieldsOf(allow(OWN, [{ field: ref }]), T1)).toBe('unmappable');
    expect(
      scopeFieldsOf(allow(expr({ op: 'or', args: [] }), [{ field: ref, when: OWN }]), T1),
    ).toBe('unmappable');
  });

  it('own records give ownerId (user.id with its placeholder)', () => {
    expect(scopeFieldsOf(allow(OWN), T1)).toEqual(['ownerId']);
  });

  it('an unexpanded role variable is refused by parseExpr: unmappable', () => {
    const raw = expr({
      op: 'in',
      left: { field: F(T1, 'org') },
      right: [{ var: 'user.orgUnits' }],
    });
    expect(scopeFieldsOf(allow(raw), T1)).toBe('unmappable');
    const primary = expr(eq(F(T1, 'org'), { var: 'user.primaryOrgUnit' }));
    expect(scopeFieldsOf(allow(primary), T1)).toBe('unmappable');
  });

  it('an expanded `in orgUnit [placeholder]` gives the orgUnit field', () => {
    const expanded = expr({
      op: 'in',
      left: { field: F(T1, 'org') },
      right: [{ value: PLACEHOLDER_ORG }],
    });
    expect(scopeFieldsOf(allow(expanded), T1)).toEqual([F(T1, 'org')]);
  });

  it('a set on id or on a field that is not groupable is unmappable', () => {
    const onId = expr(eq('id', { value: PLACEHOLDER_ORG }));
    expect(scopeFieldsOf(allow(onId), T1)).toBe('unmappable');
    // dateTime is not groupable: a set on it can never be a dimension.
    const onAt = expr(eq(F(T1, 'at'), { var: 'now' }));
    expect(scopeFieldsOf(allow(onAt), T1)).toBe('unmappable');
    const onCreated = expr(eq('createdAt', { value: '2026-01-01T10:00:00.000Z' }));
    expect(scopeFieldsOf(allow(onCreated), T1)).toBe('unmappable');
    // One such set spoils the whole rule.
    const mixed = expr({ op: 'and', args: [eq(F(T1, 'd1'), { value: 'a' }), onId.root] });
    expect(scopeFieldsOf(allow(mixed), T1)).toBe('unmappable');
  });

  it('a page or vars variable has no value: unmappable', () => {
    expect(scopeFieldsOf(allow(expr(eq(F(T1, 'd1'), { var: 'page.x' }))), T1)).toBe('unmappable');
    expect(scopeFieldsOf(allow(expr(eq(F(T1, 'd1'), { var: 'vars.y' }))), T1)).toBe('unmappable');
  });

  it('a range gives no dimension; sets beside it do', () => {
    const since = { op: 'gte', left: { field: F(T1, 'day') }, right: { var: 'today' } };
    expect(scopeFieldsOf(allow(expr(since)), T1)).toEqual([]);
    const recent = { op: 'gt', left: { field: 'createdAt' }, right: { var: 'now' } };
    expect(scopeFieldsOf(allow(expr(recent)), T1)).toEqual([]);
    const both = expr({ op: 'and', args: [since, eq(F(T1, 'd2'), { value: 'x' })] });
    expect(scopeFieldsOf(allow(both), T1)).toEqual([F(T1, 'd2')]);
  });

  it('gives the sorted ids of the set fields', () => {
    const when = expr({
      op: 'and',
      args: [
        eq('ownerId', { var: 'user.id' }),
        eq(F(T1, 'd3'), { value: 'a' }),
        { op: 'in', left: { field: F(T1, 'd1') }, right: [{ value: 'b' }, { value: 'c' }] },
      ],
    });
    expect(scopeFieldsOf(allow(when), T1)).toEqual([F(T1, 'd1'), F(T1, 'd3'), 'ownerId']);
  });

  it('a when that toConstraints does not reduce is unmappable', () => {
    const cases: Record<string, unknown>[] = [
      { op: 'not', arg: eq(F(T1, 'd1'), { value: 'a' }) },
      { op: 'ne', left: { field: F(T1, 'd1') }, right: { value: 'a' } },
      { op: 'contains', left: { field: F(T1, 'note') }, right: { value: 'a' } },
      { op: 'or', args: [eq(F(T1, 'd1'), { value: 'a' }), eq(F(T1, 'd2'), { value: 'b' })] },
      eq(F(T1, 'd1'), { field: F(T1, 'd2') }),
      eq('0190b000-0000-7000-8fff-000000000001', { value: 'a' }),
    ];
    for (const root of cases) expect(scopeFieldsOf(allow(expr(root)), T1)).toBe('unmappable');
    expect(scopeFieldsOf(allow({ v: 1 } as unknown as Expr), T1)).toBe('unmappable');
    expect(scopeFieldsOf(allow({ v: 9, root: {} } as unknown as Expr), T1)).toBe('unmappable');
    expect(scopeFieldsOf({ allow: true, when: null as unknown as Expr }, T1)).toBe('unmappable');
  });

  it('a malformed allow is never true', () => {
    expect(scopeFieldsOf({ allow: 'true' } as unknown as AccessRule, T1)).toBe('unmappable');
  });
});

// ---------- planRollups ----------

describe('planRollups step 1: shapes', () => {
  it('skips unplannable shapes, unknown types, too many dims or measures, a non-date date field', () => {
    const p = plan({
      shapes: [
        { typeId: T1.id, unplannable: 'filter' },
        { typeId: null, unplannable: 'type' },
        shape(makeType(9), D(makeType(9), 1)),
        shape(T1, D(T1, 1, 2, 3, 4, 5)),
        shape(T1, [], M(T1, ...range(1, 11))),
        shape(T1, D(T1, 1), [], F(T1, 'd2')),
        shape(T1, D(T1, 1), [], '0190b000-0000-7000-8fff-000000000009'),
      ],
    });
    expect(p).toEqual({ keep: [], create: [], unneeded: [] });
  });

  it('a shape at the limits alone is planned; repeated ids count once', () => {
    const p = plan({
      shapes: [shape(T1, [...D(T1, 1, 2, 3, 4), F(T1, 'd1')], M(T1, ...range(1, 10)))],
    });
    expect(p.create).toEqual([def(T1, D(T1, 1, 2, 3, 4), M(T1, ...range(1, 10)))]);
  });
});

describe('planRollups step 3: groups', () => {
  it('merges in order of the number of dims, then by JSON, into the first group that fits', () => {
    // Input order would put the 3-dim shape first; the plan takes d4, then d5, then the rest.
    const p = plan({
      shapes: [shape(T1, D(T1, 1, 2, 3)), shape(T1, D(T1, 5)), shape(T1, D(T1, 4))],
    });
    expect(dimsOf(p)).toEqual([D(T1, 4, 5), D(T1, 1, 2, 3)]);
  });

  it('joins while the union of dims stays at most 4', () => {
    const p = plan({
      shapes: [shape(T1, D(T1, 1, 2)), shape(T1, D(T1, 3, 4)), shape(T1, D(T1, 1, 5))],
    });
    // [d1,d2] + [d1,d5] = 3 dims, then [d3,d4] would make 5: a new group.
    expect(dimsOf(p)).toEqual([D(T1, 1, 2, 5), D(T1, 3, 4)]);
  });

  it('joins while the union of measured fields stays at most 10', () => {
    const apart = plan({
      shapes: [shape(T1, [], M(T1, ...range(1, 6))), shape(T1, [], M(T1, ...range(7, 12)))],
    });
    expect(apart.create.map((c) => c.measures)).toEqual([
      M(T1, ...range(1, 6)),
      M(T1, ...range(7, 12)),
    ]);
    const together = plan({
      shapes: [shape(T1, [], M(T1, ...range(1, 6))), shape(T1, [], M(T1, ...range(3, 10)))],
    });
    expect(together.create.map((c) => c.measures)).toEqual([M(T1, ...range(1, 10))]);
  });

  it('keeps types and date fields apart', () => {
    const p = plan({
      shapes: [shape(T1, D(T1, 1)), shape(T1, D(T1, 1), [], F(T1, 'day')), shape(T2, D(T2, 1))],
    });
    expect(p.create).toHaveLength(3);
    expect(new Set(p.create.map((c) => `${c.typeId}/${c.dateField}`)).size).toBe(3);
  });
});

describe('planRollups steps 2 and 4: scope dims', () => {
  const org = expr({
    op: 'in',
    left: { field: F(T1, 'org') },
    right: [{ value: PLACEHOLDER_ORG }],
  });
  const onD9 = expr(eq(F(T1, 'd9'), { value: 'x' }));
  const onD10 = expr(eq(F(T1, 'd10'), { value: 'x' }));
  const roles = [
    role(1, { [T1.id]: allow(OWN) }),
    role(2, { [T1.id]: allow(OWN) }),
    role(3, { [T1.id]: allow(org) }),
    role(4, { [T1.id]: allow(onD9) }),
    role(5, { [T1.id]: allow() }),
    role(6, { [T1.id]: allow(onD10, [{ field: F(T1, 'd1') }]) }),
    role(7, { [T1.id]: { allow: false, when: onD10 } }),
    role(8, {
      [T1.id]: allow(
        expr({ op: 'in', left: { field: F(T1, 'd10') }, right: [{ var: 'user.groups' }] }),
      ),
    }),
    role(9, { [T1.id]: allow(expr(eq(F(T1, 'd10'), { var: 'page.x' }))) }),
    role(10, { [T2.id]: allow(onD10) }),
  ];

  it('adds the fields most roles need first, then by id, while dims stay at most 4', () => {
    const p = plan({ shapes: [shape(T1, D(T1, 1))], roles });
    // ownerId (2 roles) first; d9 and org (1 role each) by id; nothing of the unmappable roles.
    expect(dimsOf(p)).toEqual([[...D(T1, 1, 9), F(T1, 'org'), 'ownerId'].sort()]);
    const full = plan({ shapes: [shape(T1, D(T1, 1, 2))], roles });
    // Room for two: ownerId, then the smaller id of d9 and org (d9: …0009 < org: …0043).
    expect(dimsOf(full)).toEqual([[...D(T1, 1, 2, 9), 'ownerId'].sort()]);
    const none = plan({ shapes: [shape(T1, D(T1, 1, 2, 3, 4))], roles });
    expect(dimsOf(none)).toEqual([D(T1, 1, 2, 3, 4)]);
  });

  it('counts a scope field already among the dims once and fills the room with the next', () => {
    const p = plan({ shapes: [shape(T1, [D(T1, 1)[0] as string, 'ownerId'])], roles });
    expect(dimsOf(p)).toEqual([[...D(T1, 1, 9), F(T1, 'org'), 'ownerId'].sort()]);
  });

  it('roles of another type and roles without a rule for the type do not count', () => {
    const p = plan({ shapes: [shape(T1, D(T1, 1))], roles: [roles[9] as PlanRole, role(11, {})] });
    expect(dimsOf(p)).toEqual([D(T1, 1)]);
  });

  it('two groups that end with one hash give one definition', () => {
    // [d1,d2,d3] with the own-records roles ends as [d1,d2,d3,ownerId], the definition the second
    // shape asks for: one definition that counts both shapes and ranks before the third. Here the
    // second shape already joins the first group in step 3; two separate groups of one type and
    // date field cannot end equal (docs/DECISIONS.md, TS9MS03), so the step-5 merge is a guard.
    const p = plan({
      shapes: [
        shape(T1, D(T1, 1, 2, 3)),
        shape(T1, [...D(T1, 1, 2, 3), 'ownerId']),
        shape(T1, D(T1, 4, 5, 6, 7)),
      ],
      roles: roles.slice(0, 2),
    });
    const hashes = p.create.map((c) => c.defHash);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(dimsOf(p)).toEqual([[...D(T1, 1, 2, 3), 'ownerId'].sort(), D(T1, 4, 5, 6, 7)]);
  });
});

/** Ten 4-dim sets of `type`, no two of which fit one group. */
function fourSets(type: RecordTypeDef): string[][] {
  const out: string[][] = [];
  for (let a = 1; a <= 7 && out.length < 10; a += 1) {
    for (let b = a + 1; b <= 8 && out.length < 10; b += 1) out.push(D(type, a, b, 9, 10));
  }
  // [a,b,d9,d10] and [c,e,d9,d10] with {a,b} != {c,e} make at least 5 dims together.
  return out;
}

describe('planRollups step 5: limits and ranking', () => {
  it('keeps the 8 groups of a type with the most shapes, ties by the JSON of the definition', () => {
    const sets = fourSets(T1);
    const shapes: TotalsShape[] = [];
    // Set i occurs 10 - i times, except sets 6 to 9 once each (a tie of four for two places).
    sets.forEach((dims, i) => {
      const n = i < 6 ? 10 - i : 1;
      for (let k = 0; k < n; k += 1) shapes.push(shape(T1, dims));
    });
    const p = plan({ shapes });
    expect(p.create).toHaveLength(TOTALS_ROLLUPS_PER_TYPE);
    const tied = sets.slice(6).sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : 1));
    expect(dimsOf(p)).toEqual([...sets.slice(0, 6), ...tied.slice(0, 2)]);
  });

  it('identical shapes count per occurrence', () => {
    const p = plan({
      shapes: [
        shape(T1, D(T1, 1), [], null),
        shape(T1, D(T1, 2), [], F(T1, 'day')),
        shape(T1, D(T1, 2), [], F(T1, 'day')),
      ],
    });
    // Two blocks ask for the day shape: it ranks before the one-block shape.
    expect(p.create.map((c) => c.dateField)).toEqual([F(T1, 'day'), null]);
  });

  it('keeps at most 24 in all, the groups with more shapes first, 8 per type', () => {
    const shapes: TotalsShape[] = [];
    // T4 has 10 groups of 9 shapes, T3 of 3, T2 of 2, T1 of 1: T4 gets 8, T3 8, T2 8, T1 none.
    const counts: [RecordTypeDef, number][] = [
      [T1, 1],
      [T2, 2],
      [T3, 3],
      [T4, 9],
    ];
    for (const [type, n] of counts) {
      for (const dims of fourSets(type))
        for (let k = 0; k < n; k += 1) shapes.push(shape(type, dims));
    }
    const p = plan({ shapes });
    expect(p.create).toHaveLength(TOTALS_ROLLUPS_PER_TENANT);
    const perType = (t: RecordTypeDef) => p.create.filter((c) => c.typeId === t.id).length;
    expect([perType(T4), perType(T3), perType(T2), perType(T1)]).toEqual([8, 8, 8, 0]);
    expect(p.create.map((c) => c.typeId)).toEqual([
      ...Array(8).fill(T4.id),
      ...Array(8).fill(T3.id),
      ...Array(8).fill(T2.id),
    ]);
  });
});

describe('planRollups step 6: grain', () => {
  it('day for a date field, hour for a dateTime field and createdAt or updatedAt, none without', () => {
    const p = plan({
      shapes: [
        shape(T1, D(T1, 1), [], F(T1, 'day')),
        shape(T1, D(T1, 1), [], F(T1, 'at')),
        shape(T1, D(T1, 1), [], 'createdAt'),
        shape(T1, D(T1, 1), [], 'updatedAt'),
        shape(T1, D(T1, 1), [], null),
      ],
    });
    const grains = Object.fromEntries(p.create.map((c) => [String(c.dateField), c.grain]));
    expect(grains).toEqual({
      [F(T1, 'day')]: 'day',
      [F(T1, 'at')]: 'hour',
      createdAt: 'hour',
      updatedAt: 'hour',
      null: 'none',
    });
  });

  it('sorts dims and measures by id, so the hash is that of the sorted definition', () => {
    const p = plan({ shapes: [shape(T1, D(T1, 3, 1, 2), M(T1, 5, 2), F(T1, 'day'))] });
    expect(p.create).toEqual([def(T1, D(T1, 1, 2, 3), M(T1, 2, 5), F(T1, 'day'), 'day')]);
  });
});

describe('planRollups step 7: the diff', () => {
  const a = def(T1, D(T1, 1));
  const b = def(T1, D(T1, 2), [], F(T1, 'day'), 'day');
  const c = def(T2, D(T2, 3));
  const shapes = [shape(T1, D(T1, 1)), shape(T1, D(T1, 2), [], F(T1, 'day')), shape(T2, D(T2, 3))];

  it('keeps live and building rollups of a planned definition, creates the others', () => {
    const live = existing(a, 'live', 'plan', null, '0190e000-0000-7000-8000-00000000ff02');
    const building = existing(b, 'building', 'plan', null, '0190e000-0000-7000-8000-00000000ff01');
    const p = plan({ shapes, existing: [live, building] });
    expect(p.keep).toEqual([building.id, live.id]);
    expect(p.create).toEqual([c]);
    expect(p.unneeded).toEqual([]);
  });

  it('creates again over a failed rollup or one switched off as unused', () => {
    const p = plan({
      shapes,
      existing: [existing(a, 'failed'), existing(b, 'disabled', 'plan', 'unused')],
    });
    expect(p.keep).toEqual([]);
    expect(p.create.map((x) => x.defHash).sort()).toEqual([a, b, c].map((x) => x.defHash).sort());
  });

  it('never recreates a rollup switched off for no_saving or by staff', () => {
    const p = plan({
      shapes,
      existing: [
        existing(a, 'disabled', 'plan', 'no_saving'),
        existing(b, 'disabled', 'staff', 'staff'),
      ],
    });
    expect(p).toEqual({ keep: [], create: [c], unneeded: [] });
  });

  // TS9BS16: a row staff switched off stays until its data is deleted, also beside a newer rollup.
  it('of the switched-off rollups of a definition the one made last decides, in whatever order they are given', () => {
    const id = (n: number) => `0190e000-0000-7000-8000-0000000ee0${n}`;
    const byStaff = existing(a, 'disabled', 'plan', 'staff', id(1));
    const unused = existing(a, 'disabled', 'plan', 'unused', id(2));
    const rebuilt = existing(a, 'disabled', 'plan', 'rebuild', id(3));
    // Switched off by staff, switched on again, and that newer one went away as unused: planned.
    for (const rows of [
      [byStaff, unused],
      [unused, byStaff],
      [byStaff, unused, rebuilt],
    ]) {
      expect(plan({ shapes: [shape(T1, D(T1, 1))], existing: rows }).create).toEqual([a]);
    }
    // Staff's "off", bad data and no saving count when they are the last word.
    for (const [state, reason] of [
      ['disabled', 'staff'],
      ['disabled', 'no_saving'],
      ['failed', 'data'],
    ] as const) {
      const last = existing(a, state, 'plan', reason, id(4));
      for (const rows of [
        [unused, last],
        [last, unused],
      ]) {
        expect(plan({ shapes: [shape(T1, D(T1, 1))], existing: rows }).create).toEqual([]);
      }
    }
  });

  it('a definition never created again leaves its place to the next', () => {
    const sets = fourSets(T1).slice(0, 9);
    const all = sets.map((dims, i) => ({ dims, n: 9 - i }));
    const p = plan({
      shapes: all.flatMap(({ dims, n }) => Array.from({ length: n }, () => shape(T1, dims))),
      existing: [existing(def(T1, sets[0] as string[]), 'disabled', 'plan', 'no_saving')],
    });
    expect(dimsOf(p)).toEqual(sets.slice(1));
  });

  it('marks plan rollups no longer planned unneeded, never staff ones', () => {
    const gone = def(T1, D(T1, 7));
    const planLive = existing(gone, 'live', 'plan', null, '0190e000-0000-7000-8000-0000000000f3');
    const planBuilding = existing(
      def(T3, D(T3, 1)),
      'building',
      'plan',
      null,
      '0190e000-0000-7000-8000-0000000000f1',
    );
    const planOff = existing(def(T1, D(T1, 8)), 'disabled', 'plan', 'unused');
    const planFailed = existing(def(T1, D(T1, 6)), 'failed');
    const staffLive = existing(def(T1, D(T1, 5)), 'live', 'staff');
    const staffKept = existing(a, 'live', 'staff', null, '0190e000-0000-7000-8000-0000000000f2');
    const p = plan({
      shapes,
      existing: [planLive, planBuilding, planOff, planFailed, staffLive, staffKept],
    });
    expect(p.unneeded).toEqual([planBuilding.id, planLive.id]);
    expect(p.keep).toEqual([staffKept.id]);
    expect(p.create.map((x) => x.defHash).sort()).toEqual([b, c].map((x) => x.defHash).sort());
  });

  it('a rollup whose stored hash is stale is unneeded and its definition created anew', () => {
    const stale = existing({ ...a, defHash: 'f'.repeat(64) }, 'live');
    const p = plan({ shapes: [shape(T1, D(T1, 1))], existing: [stale] });
    expect(p).toEqual({ keep: [], create: [a], unneeded: [stale.id] });
  });
});

// ---------- computed fields and failed definitions ----------

describe('planRollups: computed fields are never stored', () => {
  /** T1 while the fields of `ids` have a formula. */
  const computedType = (...ids: string[]): RecordTypeDef => ({
    ...T1,
    fields: T1.fields.map((f) => (ids.includes(f.id) ? { ...f, computed: { formula: '1' } } : f)),
  });
  const full = shape(T1, D(T1, 1), M(T1, 1), F(T1, 'day'));

  it.each([
    ['dimension', F(T1, 'd1')],
    ['measured field', F(T1, 'm1')],
    ['date field', F(T1, 'day')],
  ])('computed-refused: a shape with a computed %s is not planned', (_name, ref) => {
    expect(plan({ shapes: [full] }).create).toHaveLength(1);
    const p = plan({ types: [computedType(ref)], shapes: [full, shape(T1, D(T1, 2))] });
    expect(p.create.map((c) => c.dims)).toEqual([D(T1, 2)]);
  });

  it('computed-refused: a read rule on a computed field is unmappable and adds no scope field', () => {
    const type = computedType(F(T1, 'd2'), F(T1, 'day'));
    const set = allow(expr(eq(F(T1, 'd2'), { value: 'x' })));
    const range = allow(
      expr({ op: 'gte', left: { field: F(T1, 'day') }, right: { var: 'today' } }),
    );
    expect(scopeFieldsOf(set, T1)).toEqual([F(T1, 'd2')]);
    expect(scopeFieldsOf(set, type)).toBe('unmappable');
    expect(scopeFieldsOf(range, T1)).toEqual([]);
    expect(scopeFieldsOf(range, type)).toBe('unmappable');
    const roles = [role(1, { [T1.id]: set }), role(2, { [T1.id]: range })];
    const p = plan({ types: [type], shapes: [shape(T1, D(T1, 1))], roles });
    expect(dimsOf(p)).toEqual([D(T1, 1)]);
  });
});

describe('planRollups: a definition that failed on bad data', () => {
  const failed = def(T1, D(T1, 1), M(T1, 1));

  it('plan-failed: is not created again, by either source', () => {
    for (const source of ['plan', 'staff'] as const) {
      const p = plan({
        shapes: [shape(T1, D(T1, 1), M(T1, 1))],
        existing: [existing(failed, 'failed', source, 'data')],
      });
      expect(p).toEqual({ keep: [], create: [], unneeded: [] });
    }
  });

  it('plan-failed: with another measured field it is another definition, and is created', () => {
    const p = plan({
      shapes: [shape(T1, D(T1, 1), M(T1, 1, 2))],
      existing: [existing(failed, 'failed', 'plan', 'data')],
    });
    expect(p.create).toEqual([def(T1, D(T1, 1), M(T1, 1, 2))]);
  });

  it('plan-failed: a definition staff built again is kept', () => {
    const rebuilt = existing(failed, 'live', 'staff');
    const p = plan({
      shapes: [shape(T1, D(T1, 1), M(T1, 1))],
      existing: [existing(failed, 'failed', 'plan', 'data'), rebuilt],
    });
    expect(p).toEqual({ keep: [rebuilt.id], create: [], unneeded: [] });
  });
});

// ---------- determinism ----------

function shuffled<T>(rng: Rng, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

function richInput(): PlanInput {
  const rng = new Rng(32_15);
  const dateFields = (t: RecordTypeDef) => [null, F(t, 'day'), F(t, 'at'), 'createdAt'];
  const shapes: TotalsShape[] = [{ typeId: T2.id, unplannable: 'group' }];
  for (let i = 0; i < 160; i += 1) {
    const type = rng.pick(TYPES);
    const dims = Array.from({ length: 1 + rng.int(4) }, () => F(type, `d${1 + rng.int(10)}`));
    const measures = Array.from({ length: rng.int(5) }, () => F(type, `m${1 + rng.int(14)}`));
    shapes.push(shape(type, dims, measures, rng.pick(dateFields(type))));
  }
  const roles: PlanRole[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const rules: Record<string, AccessRule> = {};
    for (const type of TYPES) {
      const k = rng.int(5);
      rules[type.id] =
        k === 0
          ? allow()
          : k === 1
            ? allow(OWN)
            : k === 2
              ? allow(expr(eq(F(type, `d${1 + rng.int(10)}`), { value: 'x' })))
              : k === 3
                ? allow(OWN, [{ field: F(type, 'd1') }])
                : { allow: false };
    }
    roles.push(role(i, rules));
  }
  const first = planRollups({ types: TYPES, shapes, roles, existing: [] });
  const states: RollupDef['state'][] = ['live', 'building', 'disabled', 'failed'];
  const reasons = [null, 'no_saving', 'staff', 'unused'];
  const existingRollups: ExistingRollup[] = [];
  first.create.forEach((d, i) => {
    if (i % 3 === 0) {
      existingRollups.push(
        existing(d, rng.pick(states), rng.chance(0.5) ? 'plan' : 'staff', rng.pick(reasons)),
      );
    }
  });
  for (let i = 0; i < 6; i += 1) {
    existingRollups.push(
      existing(def(T3, D(T3, 1 + i)), rng.pick(states), rng.pick(['plan', 'staff'] as const)),
    );
  }
  return { types: TYPES, shapes, roles, existing: existingRollups };
}

describe('planRollups: determinism', () => {
  it('gives a deep-equal output for 60 shuffles of shapes, roles, types and existing rollups', () => {
    const input = richInput();
    const expected = planRollups(input);
    expect(expected.create.length).toBeGreaterThan(8);
    expect(expected.keep.length + expected.unneeded.length).toBeGreaterThan(0);
    const rng = new Rng(17);
    for (let i = 0; i < 60; i += 1) {
      const out = planRollups({
        types: shuffled(rng, input.types),
        shapes: shuffled(rng, input.shapes).map((s) =>
          'unplannable' in s
            ? s
            : { ...s, dims: shuffled(rng, s.dims), measures: shuffled(rng, s.measures) },
        ),
        roles: shuffled(rng, input.roles),
        existing: shuffled(rng, input.existing),
      });
      expect(out).toEqual(expected);
    }
  });

  it('never creates two definitions with one hash, nor one an active rollup has', () => {
    const input = richInput();
    const out = planRollups(input);
    const hashes = out.create.map((c) => c.defHash);
    expect(new Set(hashes).size).toBe(hashes.length);
    const active = input.existing.filter((r) => r.state === 'live' || r.state === 'building');
    for (const r of active) expect(hashes).not.toContain(r.defHash);
    for (const c of out.create) {
      const type = TYPES.find((t) => t.id === c.typeId) as RecordTypeDef;
      expect(c.defHash).toBe(defHash(c, type));
    }
  });

  it('does not change its input', () => {
    const input = richInput();
    const before = JSON.stringify(input);
    planRollups(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

// Role variables (design part 12, 2.7; T12CS01; `user.portalRecord` of design part 20, 2.11 by
// T20BS02): `expandRoleVars` replaces the six variables by
// a user's values in the raw JSON. One row per rule; for every row whose result parses, `evaluate`
// on the sample record gives the answer stated in the row and `compileExpr` compiles it.
import { readFileSync } from 'node:fs';
import { type Expr, ExprError, evaluate, parseExpr, type Scope } from '@erp/records/expr';
import type { RecordTypeDef } from '@erp/records/model';
import { sampleSchema } from '@erp/records/testing';
import { describe, expect, it } from 'vitest';
import { compileExpr } from '../../records/src/sql/compile.ts';
import { fieldSql } from '../../records/src/sql/field-sql.ts';
import {
  expandRoleVars,
  ORG_ATTRIBUTES_CAP,
  parseRoleCondition,
  ROLE_VARIABLES,
  ROLE_VARS_MAX_IDS,
  type RoleAttributes,
  RoleVarsError,
  usesRoleVars,
} from '../src/index.ts';

const uuid = (n: number) => `0190e12d-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const TYPE = sampleSchema().types[0] as RecordTypeDef;
const fieldId = (key: string) => TYPE.fields.find((f) => f.key === key)?.id as string;
const TEXT = fieldId('text');
const REF = fieldId('reference');
const MC = fieldId('multi_choice');

const RECORD_ID = uuid(0x1);
const OWNER = uuid(0x2);
const OTHER = uuid(0x3);
const UNIT_A = uuid(0xa);
const UNIT_B = uuid(0xb);
const UNIT_C = uuid(0xc);
const GROUP = uuid(0x6);

/** The sample record: `reference` is UNIT_A, `text` starts with UNIT_A, `multi_choice` holds it. */
const RECORD = {
  type: TYPE,
  row: {
    id: RECORD_ID,
    ownerId: OWNER,
    values: { [REF]: UNIT_A, [TEXT]: `${UNIT_A}-north`, [MC]: ['red', UNIT_A] },
  },
};
const SCOPE: Scope = { user: { id: OWNER }, now: '2026-12-10T12:00:00.000Z' };

/** `n` distinct ids, UNIT_A the last one. */
const idsEndingWithA = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => (i === n - 1 ? UNIT_A : uuid(0x10000 + i)));

const doc = (root: unknown) => ({ v: 1, root });
const v = (name: string) => ({ var: name });
const f = (field: string) => ({ field });
const val = (value: string) => ({ value });
const PRIMARY = v('user.primaryOrgUnit');
const PORTAL = v('user.portalRecord');
const notOf = (arg: unknown) => ({ op: 'not', arg });

interface Row {
  name: string;
  when: unknown;
  attrs?: Partial<RoleAttributes>;
  /** The answer on RECORD, computed by hand; or the reason the expansion is refused. */
  expect:
    | { result: boolean }
    | { evalError: string }
    | { refused: 'unknown_variable' | 'misplaced_variable' | 'too_many_ids' };
  /** The expanded root, when the row states it. */
  root?: unknown;
  /** `parseRoleCondition` refuses the condition itself (not only for these attributes). */
  conditionRefused?: boolean;
}

const A = { primaryOrgUnit: UNIT_A };
const NULL = { primaryOrgUnit: null };

/** `user.primaryOrgUnit` under each operator of rule 4, with an id and null. */
const primaryRows: Row[] = [
  // eq: REF is UNIT_A.
  {
    name: 'primary eq, id',
    when: doc({ op: 'eq', left: f(REF), right: PRIMARY }),
    attrs: A,
    expect: { result: true },
    root: { op: 'eq', left: f(REF), right: val(UNIT_A) },
  },
  {
    name: 'primary eq, null',
    when: doc({ op: 'eq', left: f(REF), right: PRIMARY }),
    attrs: NULL,
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'primary eq, absent attribute counts as null',
    when: doc({ op: 'eq', left: PRIMARY, right: f(REF) }),
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'primary ne, id',
    when: doc({ op: 'ne', left: f(REF), right: PRIMARY }),
    attrs: A,
    expect: { result: false },
  },
  {
    name: 'primary ne, null (ne is not eq: true)',
    when: doc({ op: 'ne', left: f(REF), right: PRIMARY }),
    attrs: NULL,
    expect: { result: true },
    root: { op: 'and', args: [] },
  },
  // lt … gte: the id class has no order, so with an id the check refuses the operator.
  ...(['lt', 'lte', 'gt', 'gte'] as const).flatMap((op): Row[] => [
    {
      name: `primary ${op}, id`,
      when: doc({ op, left: f(REF), right: PRIMARY }),
      attrs: A,
      expect: { evalError: 'operator_not_allowed' },
      root: { op, left: f(REF), right: val(UNIT_A) },
    },
    {
      name: `primary ${op}, null`,
      when: doc({ op, left: f(REF), right: PRIMARY }),
      attrs: NULL,
      expect: { result: false },
      root: { op: 'or', args: [] },
    },
  ]),
  // contains, startsWith: TEXT is "<UNIT_A>-north".
  ...(['contains', 'startsWith'] as const).flatMap((op): Row[] => [
    {
      name: `primary ${op}, id`,
      when: doc({ op, left: f(TEXT), right: PRIMARY }),
      attrs: A,
      expect: { result: true },
    },
    {
      name: `primary ${op}, null`,
      when: doc({ op, left: f(TEXT), right: PRIMARY }),
      attrs: NULL,
      expect: { result: false },
      root: { op: 'or', args: [] },
    },
  ]),
  // An entry of in.
  {
    name: 'primary entry of in, id',
    when: doc({ op: 'in', left: f(REF), right: [PRIMARY] }),
    attrs: A,
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [val(UNIT_A)] },
  },
  {
    name: 'primary entry of in, null, no entry left',
    when: doc({ op: 'in', left: f(REF), right: [PRIMARY] }),
    attrs: NULL,
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'primary entry of in, null, dropped among others',
    when: doc({ op: 'in', left: f(REF), right: [PRIMARY, val(UNIT_B)] }),
    attrs: NULL,
    expect: { result: false },
    root: { op: 'in', left: f(REF), right: [val(UNIT_B)] },
  },
  // The left of in.
  {
    name: 'primary left of in, id',
    when: doc({ op: 'in', left: PRIMARY, right: [val(UNIT_B), val(UNIT_A)] }),
    attrs: A,
    expect: { result: true },
  },
  {
    name: 'primary left of in, null',
    when: doc({ op: 'in', left: PRIMARY, right: [val(UNIT_B), val(UNIT_A)] }),
    attrs: NULL,
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  // Entries of hasAny and hasAll: MC holds red and UNIT_A.
  {
    name: 'primary entry of hasAny, id',
    when: doc({ op: 'hasAny', left: f(MC), right: [PRIMARY] }),
    attrs: A,
    expect: { result: true },
  },
  {
    name: 'primary entry of hasAny, null, no entry left',
    when: doc({ op: 'hasAny', left: f(MC), right: [PRIMARY] }),
    attrs: NULL,
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'primary entry of hasAny, null, dropped among others',
    when: doc({ op: 'hasAny', left: f(MC), right: [PRIMARY, val('red')] }),
    attrs: NULL,
    expect: { result: true },
    root: { op: 'hasAny', left: f(MC), right: [val('red')] },
  },
  {
    name: 'primary entry of hasAll, id',
    when: doc({ op: 'hasAll', left: f(MC), right: [PRIMARY, val('red')] }),
    attrs: A,
    expect: { result: true },
  },
  {
    name: 'primary entry of hasAll, null, dropped among others',
    when: doc({ op: 'hasAll', left: f(MC), right: [PRIMARY, val('red')] }),
    attrs: NULL,
    expect: { result: true },
    root: { op: 'hasAll', left: f(MC), right: [val('red')] },
  },
  {
    name: 'primary entry of hasAll, null, no entry left',
    when: doc({ op: 'hasAll', left: f(MC), right: [PRIMARY] }),
    attrs: NULL,
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  // empty.
  {
    name: 'primary in empty, id',
    when: doc({ op: 'empty', arg: PRIMARY }),
    attrs: A,
    expect: { result: false },
    root: { op: 'empty', arg: val(UNIT_A) },
  },
  {
    name: 'primary in empty, null',
    when: doc({ op: 'empty', arg: PRIMARY }),
    attrs: NULL,
    expect: { result: true },
    root: { op: 'and', args: [] },
  },
  // Under not: not simply negates the replaced node (records.md §4.5).
  {
    name: 'primary eq under not, id',
    when: doc(notOf({ op: 'eq', left: f(REF), right: PRIMARY })),
    attrs: A,
    expect: { result: false },
  },
  {
    name: 'primary eq under not, null',
    when: doc(notOf({ op: 'eq', left: f(REF), right: PRIMARY })),
    attrs: NULL,
    expect: { result: true },
    root: notOf({ op: 'or', args: [] }),
  },
  {
    name: 'primary ne under not, null',
    when: doc(notOf({ op: 'ne', left: f(REF), right: PRIMARY })),
    attrs: NULL,
    expect: { result: false },
    root: notOf({ op: 'and', args: [] }),
  },
  {
    name: 'primary lt under not, null (not lt on a missing value is true)',
    when: doc(notOf({ op: 'lt', left: f(REF), right: PRIMARY })),
    attrs: NULL,
    expect: { result: true },
  },
  {
    name: 'primary entry of in under not, null',
    when: doc(notOf({ op: 'in', left: f(REF), right: [PRIMARY] })),
    attrs: NULL,
    expect: { result: true },
  },
  {
    name: 'primary left of in under not, null',
    when: doc(notOf({ op: 'in', left: PRIMARY, right: [val(UNIT_A)] })),
    attrs: NULL,
    expect: { result: true },
  },
  {
    name: 'primary entry of hasAny under not, null',
    when: doc(notOf({ op: 'hasAny', left: f(MC), right: [PRIMARY] })),
    attrs: NULL,
    expect: { result: true },
  },
  {
    name: 'primary in empty under not, null',
    when: doc(notOf({ op: 'empty', arg: PRIMARY })),
    attrs: NULL,
    expect: { result: false },
  },
  {
    name: 'primary in empty under not, id',
    when: doc(notOf({ op: 'empty', arg: PRIMARY })),
    attrs: A,
    expect: { result: true },
  },
];

/**
 * Every row of `primaryRows` once more under `not` (review of T12CS01): `not` simply negates the
 * replaced node, whatever the operator and whether the variable is an id or null.
 */
const primaryRowsUnderNot: Row[] = primaryRows
  .filter((row) => !row.name.includes('under not'))
  .map((row): Row => {
    const expect = 'result' in row.expect ? { result: !row.expect.result } : row.expect;
    const under: Row = {
      name: `${row.name}; the same under not`,
      when: doc(notOf((row.when as { root: unknown }).root)),
      expect,
    };
    if (row.attrs) under.attrs = row.attrs;
    if (row.root !== undefined) under.root = notOf(row.root);
    return under;
  });

/**
 * The rows of `primaryRows` with `user.portalRecord` in place of `user.primaryOrgUnit`: it stands
 * exactly where that variable stands and gives the same answers. The primary unit is set to
 * another unit in every row, so the two are never taken for each other.
 */
const portalRecordRows: Row[] = [...primaryRows, ...primaryRowsUnderNot].map((row): Row => {
  const given = row.attrs?.primaryOrgUnit;
  return {
    ...row,
    name: row.name.replace(/^primary/, 'portalRecord'),
    when: JSON.parse(JSON.stringify(row.when).replaceAll(PRIMARY.var, PORTAL.var)),
    attrs: {
      primaryOrgUnit: UNIT_B,
      ...(given === undefined ? {} : { portalRecord: given }),
    },
  };
});

/** The rule the variable is made for (`id eq user.portalRecord`), and what the mirror leaves out. */
const portalRecordOwnRows: Row[] = [
  {
    name: 'portalRecord eq the id of the record, its own record',
    when: doc({ op: 'eq', left: f('id'), right: PORTAL }),
    attrs: { portalRecord: RECORD_ID },
    expect: { result: true },
    root: { op: 'eq', left: f('id'), right: val(RECORD_ID) },
  },
  {
    name: 'portalRecord eq the id of the record, another record',
    when: doc({ op: 'eq', left: f('id'), right: PORTAL }),
    attrs: { portalRecord: OTHER },
    expect: { result: false },
  },
  {
    name: 'portalRecord eq the id of the record, null',
    when: doc({ op: 'eq', left: f('id'), right: PORTAL }),
    attrs: { portalRecord: null, primaryOrgUnit: RECORD_ID },
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'portalRecord on the left of eq, id',
    when: doc({ op: 'eq', left: PORTAL, right: f('id') }),
    attrs: { portalRecord: RECORD_ID },
    expect: { result: true },
    root: { op: 'eq', left: val(RECORD_ID), right: f('id') },
  },
  {
    name: 'portalRecord on both sides, null (a missing value equals nothing)',
    when: doc({ op: 'eq', left: PORTAL, right: PORTAL }),
    attrs: { portalRecord: null },
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'portalRecord beside the primary unit, one of them null',
    when: doc({ op: 'in', left: f(REF), right: [PORTAL, PRIMARY] }),
    attrs: { portalRecord: null, primaryOrgUnit: UNIT_A },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [val(UNIT_A)] },
  },
  {
    name: 'portalRecord as an entry beside a list variable that holds it',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits'), PORTAL] }),
    attrs: { orgUnits: [UNIT_B, UNIT_A], portalRecord: UNIT_A },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [val(UNIT_B), val(UNIT_A)] },
  },
  {
    name: 'portalRecord as the 10,001st id: refused',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits'), PORTAL] }),
    attrs: { orgUnits: idsEndingWithA(10_000), portalRecord: UNIT_B },
    expect: { refused: 'too_many_ids' },
  },
  {
    name: 'portalRecord in eq with a list variable: the list stays misplaced, also when it is null',
    when: doc(notOf({ op: 'eq', left: PORTAL, right: v('user.orgUnits') })),
    attrs: { portalRecord: null },
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
  {
    name: 'portalRecord as an entry of hasAny beside a list variable: the list stays misplaced',
    when: doc({ op: 'hasAny', left: f(MC), right: [PORTAL, v('user.groups')] }),
    attrs: { portalRecord: UNIT_A, groups: [UNIT_A] },
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
];

const ROWS: Row[] = [
  // Each of the four list variables.
  {
    name: 'user.orgUnits',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: [UNIT_B, UNIT_A] },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [val(UNIT_B), val(UNIT_A)] },
  },
  {
    name: 'user.orgUnitsBelow',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnitsBelow')] }),
    attrs: { orgUnits: [UNIT_A], orgUnitsBelow: [UNIT_B, UNIT_C] },
    expect: { result: false },
    root: { op: 'in', left: f(REF), right: [val(UNIT_B), val(UNIT_C)] },
  },
  {
    name: 'user.groups',
    when: doc({ op: 'in', left: f('id'), right: [v('user.groups')] }),
    attrs: { groups: [GROUP, RECORD_ID] },
    expect: { result: true },
    root: { op: 'in', left: f('id'), right: [val(GROUP), val(RECORD_ID)] },
  },
  {
    name: 'user.colleagues',
    when: doc({ op: 'in', left: f('ownerId'), right: [v('user.colleagues')] }),
    attrs: { colleagues: [OTHER, OWNER] },
    expect: { result: true },
    root: { op: 'in', left: f('ownerId'), right: [val(OTHER), val(OWNER)] },
  },
  // The fifth variable, under every operator, is `primaryRows`.
  ...primaryRows,
  ...primaryRowsUnderNot,
  // The sixth stands where the fifth stands.
  ...portalRecordRows,
  ...portalRecordOwnRows,
  // A list variable inside not.
  {
    name: 'list variable inside not, holding the owner',
    when: doc(notOf({ op: 'in', left: f('ownerId'), right: [v('user.colleagues')] })),
    attrs: { colleagues: [OWNER] },
    expect: { result: false },
    root: notOf({ op: 'in', left: f('ownerId'), right: [val(OWNER)] }),
  },
  {
    name: 'list variable inside not, empty',
    when: doc(notOf({ op: 'in', left: f('ownerId'), right: [v('user.colleagues')] })),
    attrs: { colleagues: [] },
    expect: { result: true },
    root: notOf({ op: 'or', args: [] }),
  },
  // Misplaced list variables and an unknown name.
  {
    name: 'list variable on the left of in',
    when: doc({ op: 'in', left: v('user.orgUnits'), right: [val(UNIT_A)] }),
    attrs: { orgUnits: [UNIT_A] },
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
  {
    name: 'list variable in eq',
    when: doc({ op: 'eq', left: f(REF), right: v('user.orgUnits') }),
    attrs: { orgUnits: [UNIT_A] },
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
  {
    name: 'list variable in hasAny',
    when: doc({ op: 'hasAny', left: f(MC), right: [v('user.groups')] }),
    attrs: { groups: [UNIT_A] },
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
  {
    name: 'list variable in hasAll',
    when: doc({ op: 'hasAll', left: f(MC), right: [v('user.groups')] }),
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
  {
    name: 'list variable in empty',
    when: doc({ op: 'empty', arg: v('user.colleagues') }),
    expect: { refused: 'misplaced_variable' },
    conditionRefused: true,
  },
  {
    name: 'unknown user.* name',
    when: doc({ op: 'in', left: f('ownerId'), right: [v('user.manager')] }),
    expect: { refused: 'unknown_variable' },
    conditionRefused: true,
  },
  {
    name: 'unknown user.* name in eq under and',
    when: doc({ op: 'and', args: [{ op: 'eq', left: f(REF), right: v('user.team') }] }),
    expect: { refused: 'unknown_variable' },
    conditionRefused: true,
  },
  // user.id and the other language variables stay.
  {
    name: 'user.id kept beside a list variable',
    when: doc({
      op: 'and',
      args: [
        { op: 'eq', left: f('ownerId'), right: v('user.id') },
        { op: 'in', left: f(REF), right: [v('user.orgUnits')] },
      ],
    }),
    attrs: { orgUnits: [UNIT_A] },
    expect: { result: true },
    root: {
      op: 'and',
      args: [
        { op: 'eq', left: f('ownerId'), right: v('user.id') },
        { op: 'in', left: f(REF), right: [val(UNIT_A)] },
      ],
    },
  },
  {
    name: 'no role variable: unchanged',
    when: doc({ op: 'eq', left: f('ownerId'), right: v('user.id') }),
    expect: { result: true },
    root: { op: 'eq', left: f('ownerId'), right: v('user.id') },
  },
  // 0, 1, 200, 201, 10,000 and 10,001 ids.
  {
    name: '0 ids: false',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: [] },
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: 'absent list attribute: no id',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    expect: { result: false },
    root: { op: 'or', args: [] },
  },
  {
    name: '1 id',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: [UNIT_A] },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [val(UNIT_A)] },
  },
  {
    name: '200 ids: one in',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: idsEndingWithA(200) },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: idsEndingWithA(200).map(val) },
  },
  {
    name: '201 ids: an or of 200 and 1, same left, in order',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: idsEndingWithA(201) },
    expect: { result: true },
    root: {
      op: 'or',
      args: [
        { op: 'in', left: f(REF), right: idsEndingWithA(201).slice(0, 200).map(val) },
        { op: 'in', left: f(REF), right: [val(UNIT_A)] },
      ],
    },
  },
  {
    name: '201 ids beside a literal entry: the literal keeps its place',
    when: doc({ op: 'in', left: f(REF), right: [val(UNIT_C), v('user.orgUnits')] }),
    attrs: { orgUnits: idsEndingWithA(200) },
    expect: { result: true },
    root: {
      op: 'or',
      args: [
        {
          op: 'in',
          left: f(REF),
          right: [val(UNIT_C), ...idsEndingWithA(200).slice(0, 199).map(val)],
        },
        { op: 'in', left: f(REF), right: [val(UNIT_A)] },
      ],
    },
  },
  {
    name: '10,000 ids: accepted, 50 chunks',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: idsEndingWithA(10_000) },
    expect: { result: true },
  },
  {
    name: '10,000 ids without the record unit',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: idsEndingWithA(10_001).slice(0, 10_000) },
    expect: { result: false },
  },
  {
    name: '10,001 ids: refused',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }),
    attrs: { orgUnits: idsEndingWithA(10_001) },
    expect: { refused: 'too_many_ids' },
  },
  {
    name: '10,001 ids over two variables and two nodes: refused',
    when: doc({
      op: 'or',
      args: [
        { op: 'in', left: f(REF), right: [v('user.orgUnits')] },
        { op: 'in', left: f('ownerId'), right: [v('user.colleagues')] },
      ],
    }),
    attrs: { orgUnits: idsEndingWithA(6000), colleagues: idsEndingWithA(4001) },
    expect: { refused: 'too_many_ids' },
  },
  {
    name: '10,000 ids with the primary unit as the 10,001st: refused',
    when: doc({ op: 'in', left: f(REF), right: [v('user.orgUnits'), PRIMARY] }),
    attrs: { orgUnits: idsEndingWithA(10_000), primaryOrgUnit: UNIT_B },
    expect: { refused: 'too_many_ids' },
  },
  // Duplicates across a variable and a literal entry: the first place counts.
  {
    name: 'duplicates across a variable and a literal entry',
    when: doc({
      op: 'in',
      left: f(REF),
      right: [val(UNIT_A), v('user.orgUnits'), val(UNIT_C), v('user.orgUnitsBelow')],
    }),
    attrs: { orgUnits: [UNIT_B, UNIT_A, UNIT_B], orgUnitsBelow: [UNIT_C, UNIT_B, OTHER] },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [UNIT_A, UNIT_B, UNIT_C, OTHER].map(val) },
  },
  {
    name: 'primary unit and a list variable holding it',
    when: doc({ op: 'in', left: f(REF), right: [PRIMARY, v('user.orgUnits')] }),
    attrs: { orgUnits: [UNIT_B, UNIT_A], primaryOrgUnit: UNIT_A },
    expect: { result: true },
    root: { op: 'in', left: f(REF), right: [val(UNIT_A), val(UNIT_B)] },
  },
];

/** Freezes every object and array of `x`, so a change of the argument throws. */
function deepFreeze<T>(x: T): T {
  if (typeof x === 'object' && x !== null) {
    for (const value of Object.values(x)) deepFreeze(value);
    Object.freeze(x);
  }
  return x;
}

const resolve = (ref: string) => fieldSql(TYPE, ref);

describe('expandRoleVars, one row per rule', () => {
  it.each(ROWS)('$name', (row) => {
    const when = deepFreeze(structuredClone(row.when));
    const attrs = row.attrs ? deepFreeze(structuredClone(row.attrs)) : undefined;
    const before = JSON.stringify(when);
    const run = () => expandRoleVars(when, attrs);

    if ('refused' in row.expect) {
      const reason = row.expect.refused;
      expect(run).toThrow(RoleVarsError);
      expect(() => run()).toThrow(expect.objectContaining({ reason }));
      expect(JSON.stringify(when)).toBe(before);
      return;
    }

    const expanded = run();
    expect(JSON.stringify(when)).toBe(before);
    if (row.root !== undefined) expect(expanded).toEqual({ v: 1, root: row.root });
    const expr: Expr = parseExpr(expanded);
    if ('evalError' in row.expect) {
      const reason = row.expect.evalError;
      expect(() => evaluate(expr, RECORD, SCOPE)).toThrow(expect.objectContaining({ reason }));
      expect(() => compileExpr(expr, resolve, SCOPE)).toThrow(ExprError);
      return;
    }
    expect(evaluate(expr, RECORD, SCOPE)).toBe(row.expect.result);
    const compiled = compileExpr(expr, resolve, SCOPE);
    expect(typeof compiled.sql).toBe('string');
    expect(compiled.sql.length).toBeGreaterThan(0);
  });

  it('chunks 10,000 ids into 50 in nodes of 200 with the same left', () => {
    const out = expandRoleVars(doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }), {
      orgUnits: idsEndingWithA(10_000),
    }) as { root: { op: string; args: { op: string; left: unknown; right: unknown[] }[] } };
    expect(out.root.op).toBe('or');
    expect(out.root.args).toHaveLength(50);
    for (const chunk of out.root.args) {
      expect(chunk.op).toBe('in');
      expect(chunk.left).toEqual(f(REF));
      expect(chunk.right).toHaveLength(200);
    }
    expect(out.root.args.flatMap((c) => c.right)).toEqual(idsEndingWithA(10_000).map(val));
  });
});

describe('parseRoleCondition', () => {
  it.each(ROWS)('$name', (row) => {
    const when = deepFreeze(structuredClone(row.when));
    if (row.conditionRefused) {
      expect(() => parseRoleCondition(when)).toThrow(RoleVarsError);
    } else {
      expect(parseRoleCondition(when).v).toBe(1);
    }
  });

  /** An `in` with a list variable under nine `not`s: the `in` is at depth 10. */
  const atDepthTen = (): unknown => {
    let node: unknown = { op: 'in', left: f(REF), right: [v('user.orgUnits')] };
    for (let i = 0; i < 9; i++) node = notOf(node);
    return doc(node);
  };

  it('accepts an in with a list variable at depth 10 that one id keeps at depth 10', () => {
    const when = atDepthTen();
    expect(() => parseExpr(expandRoleVars(when, { orgUnits: [UNIT_A] }))).not.toThrow();
  });

  it('refuses it, as chunked 201 ids make it too deep', () => {
    expect(() => parseRoleCondition(atDepthTen())).toThrow(
      expect.objectContaining({ name: 'ExprError', reason: 'too_complex' }),
    );
  });

  it('returns the expression expanded with one placeholder per variable', () => {
    const both = parseRoleCondition(doc({ op: 'eq', left: PRIMARY, right: PORTAL })).root as {
      left: { value: string };
      right: { value: string };
    };
    expect(both.left.value).not.toBe(both.right.value);

    const expr = parseRoleCondition(
      doc({ op: 'in', left: f(REF), right: [v('user.orgUnits'), PRIMARY] }),
    );
    expect(expr.root).toMatchObject({ op: 'in', left: f(REF) });
    const right = (expr.root as { right: { value: string }[] }).right;
    expect(right).toHaveLength(2);
    expect(right[0]?.value).not.toBe(right[1]?.value);
    for (const e of right) expect(e.value).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });

  it('throws the ExprError of parseExpr for a malformed condition', () => {
    expect(() => parseRoleCondition(doc({ op: 'eq', left: f(REF) }))).toThrow(ExprError);
    expect(() => parseRoleCondition('ownerId = 1')).toThrow(ExprError);
  });
});

describe('no expansion turns a refused condition into a valid one', () => {
  const refusedRaw: [string, unknown, Partial<RoleAttributes>][] = [
    [
      'a list node with an extra member under not',
      doc(notOf({ op: 'in', left: f(REF), right: [PRIMARY], extra: 1 })),
      NULL,
    ],
    [
      'an eq with an invalid other operand under not',
      doc(notOf({ op: 'eq', left: { value: null }, right: PRIMARY })),
      NULL,
    ],
    [
      'an in whose left is missing',
      doc(notOf({ op: 'in', right: [v('user.orgUnits')] })),
      { orgUnits: [] },
    ],
    [
      'an in with 201 raw entries',
      doc({
        op: 'in',
        left: f(REF),
        right: [...idsEndingWithA(200).map(val), v('user.orgUnits')],
      }),
      { orgUnits: [UNIT_B] },
    ],
    ['an empty with an extra member', doc(notOf({ op: 'empty', arg: PRIMARY, x: 1 })), NULL],
    ['a variable operand with a second member', doc({ op: 'empty', arg: { ...PRIMARY, a: 1 } }), A],
  ];
  it.each(refusedRaw)('%s', (_name, when, attrs) => {
    expect(() => parseExpr(expandRoleVars(when, attrs))).toThrow(ExprError);
  });

  it('leaves a document deeper than 10 to parseExpr', () => {
    let node: unknown = { op: 'in', left: f(REF), right: [v('user.orgUnits')] };
    for (let i = 0; i < 12; i++) node = notOf(node);
    expect(() => parseExpr(expandRoleVars(doc(node), { orgUnits: [] }))).toThrow(
      expect.objectContaining({ reason: 'too_complex' }),
    );
  });
});

// Review of T12CS01 (design 5.4): rule 4 and the list rules are checked against the expression
// language itself, not against answers written by hand. The twin of a condition names a native
// variable (`vars.*`, records.md §4.2) wherever the condition names a role variable: a missing
// entry is the null operand of §4.5, a list of n ids is n entries. Whatever tree, attributes and
// record the generator gives, the expanded condition and its twin must give the same answer.
describe('expansion gives the answer of the null rule of records.md §4.5', () => {
  const LISTS = ROLE_VARIABLES.filter((r) => r.kind === 'list');
  const VALUES = ROLE_VARIABLES.filter((r) => r.kind === 'value');
  const POOL = [UNIT_A, UNIT_B, UNIT_C, OWNER];

  /** mulberry32: the same cases on every run. */
  const random = (seed: number) => {
    let a = seed;
    return (n: number): number => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
  };

  it('for 3,000 generated conditions, each on three records', () => {
    const rnd = random(20261210);
    const pick = <T>(xs: readonly T[]): T => xs[rnd(xs.length)] as T;
    const idField = () => pick([f(REF), f('ownerId'), f('id')]);
    const list = () => v((pick(LISTS) as { name: string }).name);
    const one = () => v((pick(VALUES) as { name: string }).name);
    const leaf = (): unknown => {
      const lit = val(pick(POOL));
      switch (rnd(9)) {
        case 0:
          return { op: pick(['eq', 'ne']), left: idField(), right: one() };
        case 1:
          return { op: pick(['eq', 'ne']), left: one(), right: pick([idField(), lit, one()]) };
        case 2:
          return {
            op: pick(['contains', 'startsWith', 'eq', 'ne']),
            left: f(TEXT),
            right: one(),
          };
        case 3:
          return { op: 'in', left: idField(), right: [pick([one(), lit]), list(), list()] };
        case 4:
          return { op: 'in', left: one(), right: [lit, list()] };
        case 5:
          return { op: 'in', left: pick([idField(), v('user.id')]), right: [list(), one()] };
        case 6: {
          const more = rnd(2) === 0 ? [val('red')] : [one()];
          return { op: pick(['hasAny', 'hasAll']), left: f(MC), right: [one(), ...more] };
        }
        case 7:
          return { op: 'empty', arg: pick([one(), idField()]) };
        default:
          return { op: 'in', left: idField(), right: [pick([one(), list()])] };
      }
    };
    const tree = (depth: number): unknown => {
      if (depth === 0 || rnd(3) === 0) return leaf();
      const kind = rnd(3);
      if (kind === 0) return notOf(tree(depth - 1));
      const args = Array.from({ length: rnd(3) + 1 }, () => tree(depth - 1));
      return { op: kind === 1 ? 'and' : 'or', args };
    };

    type Attrs = Record<string, string[] | string | null>;
    const twin = (node: unknown, attrs: Attrs, vars: Record<string, string>): unknown => {
      if (Array.isArray(node)) {
        return node.flatMap((entry: unknown): unknown[] => {
          const role = LISTS.find((r) => r.name === (entry as { var?: unknown } | null)?.var);
          if (!role) return [twin(entry, attrs, vars)];
          const ids = attrs[role.attribute] as string[];
          if (ids.length === 0) return [v('vars.none')];
          return ids.map((id, i) => {
            vars[`${role.attribute}${i}`] = id;
            return v(`vars.${role.attribute}${i}`);
          });
        });
      }
      if (typeof node !== 'object' || node === null) return node;
      const value = VALUES.find((r) => r.name === (node as { var?: unknown }).var);
      if (value) {
        const given = attrs[value.attribute];
        if (typeof given === 'string') vars[value.attribute] = given;
        return v(`vars.${value.attribute}`);
      }
      return Object.fromEntries(
        Object.entries(node).map(([key, value]) => [key, twin(value, attrs, vars)]),
      );
    };

    let compared = 0;
    let allowed = 0;
    for (let i = 0; i < 3000; i++) {
      const when = deepFreeze(doc(tree(3)));
      const some = () => POOL.filter(() => rnd(2) === 0);
      const attrs: Attrs = deepFreeze({
        orgUnits: some(),
        orgUnitsBelow: some(),
        groups: some(),
        colleagues: some(),
        primaryOrgUnit: rnd(2) === 0 ? null : pick(POOL),
        portalRecord: rnd(2) === 0 ? null : pick(POOL),
      });
      const vars: Record<string, string> = {};
      const native = parseExpr(twin(when, attrs, vars));
      const expanded = parseExpr(expandRoleVars(when, attrs as Partial<RoleAttributes>));
      expect(JSON.stringify(expanded)).not.toContain('"var":"vars.');
      expect(typeof compileExpr(expanded, resolve, SCOPE).sql).toBe('string');
      const user = { id: rnd(4) === 0 ? null : pick(POOL) };
      for (let r = 0; r < 3; r++) {
        const record = {
          type: TYPE,
          row: {
            id: pick(POOL),
            ownerId: pick(POOL),
            values: {
              ...(rnd(3) === 0 ? {} : { [REF]: pick(POOL) }),
              ...(rnd(3) === 0 ? {} : { [TEXT]: `${pick(POOL)}-north` }),
              ...(rnd(3) === 0 ? {} : { [MC]: ['red', pick(POOL)] }),
            },
          },
        };
        const want = evaluate(native, record, { ...SCOPE, user, vars });
        // The expansion holds the user's values itself: it is evaluated without `vars`.
        const got = evaluate(expanded, record, { ...SCOPE, user });
        if (got !== want) {
          throw new Error(
            `expanded gives ${got}, the null rule ${want}: ${JSON.stringify({ when, attrs, row: record.row, user })}`,
          );
        }
        compared += 1;
        if (got) allowed += 1;
      }
    }
    // Both answers occur often, so the comparison is not of one constant.
    expect(compared).toBe(9000);
    expect(allowed).toBeGreaterThan(1500);
    expect(compared - allowed).toBeGreaterThan(1500);
  });
});

describe('expandRoleVars, rule 6 and its argument', () => {
  it('returns what is not a plain JSON object or array as it is', () => {
    const date = new Date(0);
    for (const x of [null, undefined, 1, 'text', true, date]) expect(expandRoleVars(x)).toBe(x);
  });

  it('returns a new value and leaves the argument as it was', () => {
    const when = { v: 1, root: { op: 'eq', left: f('ownerId'), right: v('user.id') } };
    const out = expandRoleVars(when) as typeof when;
    expect(out).toEqual(when);
    expect(out).not.toBe(when);
    expect(out.root).not.toBe(when.root);
  });

  it('keeps a __proto__ member as data', () => {
    const when = JSON.parse(
      '{"v":1,"root":{"op":"empty","arg":{"field":"id"},"__proto__":{"x":1}}}',
    );
    const out = expandRoleVars(when) as { root: Record<string, unknown> };
    expect(Object.hasOwn(out.root, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(out.root)).toBe(Object.prototype);
    expect(() => parseExpr(out)).toThrow(ExprError);
  });

  it('expands only a version 1 document', () => {
    const when = { v: 2, root: { op: 'in', left: f(REF), right: [v('user.orgUnits')] } };
    expect(expandRoleVars(when, { orgUnits: [UNIT_A] })).toEqual(when);
  });
});

describe('the variables and their limits', () => {
  it('lists the five variables of design part 12, 2.7 and the one of part 20, 2.11', () => {
    expect(ROLE_VARIABLES.map((r) => [r.name, r.kind, r.attribute])).toEqual([
      ['user.orgUnits', 'list', 'orgUnits'],
      ['user.orgUnitsBelow', 'list', 'orgUnitsBelow'],
      ['user.groups', 'list', 'groups'],
      ['user.colleagues', 'list', 'colleagues'],
      ['user.primaryOrgUnit', 'value', 'primaryOrgUnit'],
      ['user.portalRecord', 'value', 'portalRecord'],
    ]);
    expect(Object.isFrozen(ROLE_VARIABLES)).toBe(true);
  });

  it('caps the ids at the attribute cap', () => {
    expect(ROLE_VARS_MAX_IDS).toBe(10_000);
    expect(ROLE_VARS_MAX_IDS).toBe(ORG_ATTRIBUTES_CAP);
  });
});

describe('usesRoleVars', () => {
  it('is true for a condition with a role variable, known or not', () => {
    expect(usesRoleVars(doc({ op: 'in', left: f(REF), right: [v('user.orgUnits')] }))).toBe(true);
    expect(usesRoleVars(doc(notOf({ op: 'eq', left: f(REF), right: PRIMARY })))).toBe(true);
    expect(usesRoleVars(doc({ op: 'eq', left: PORTAL, right: f('id') }))).toBe(true);
    expect(usesRoleVars(doc({ op: 'eq', left: f(REF), right: v('user.manager') }))).toBe(true);
  });

  it('is false for a condition without one', () => {
    expect(usesRoleVars(doc({ op: 'eq', left: f('ownerId'), right: v('user.id') }))).toBe(false);
    expect(usesRoleVars(doc({ op: 'eq', left: f(TEXT), right: v('vars.region') }))).toBe(false);
    expect(usesRoleVars(null)).toBe(false);
    expect(usesRoleVars('user.orgUnits')).toBe(false);
  });
});

describe('vars.ts is browser-safe', () => {
  it('imports only @erp/records/expr and ./org.ts', () => {
    const source = readFileSync(new URL('../src/vars.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/(?:import|export)[^'";]*from\s+'([^']+)'/g)].map(
      (m) => m[1],
    );
    expect(imports.sort()).toEqual(['./org.ts', '@erp/records/expr']);
    expect(source).not.toMatch(/@erp\/db|['"]node:|\bimport\(/);
  });
});

// The field type `orgUnit` as data (step T12CS03; design part 12, 2.6; records.md §2.1, §2.2,
// §3.1, §3.2): its row of the type table, its value rule (as `user`: a trimmed, lower-cased
// UUID), the schema rule of `orgUnitDefault`, its formula values and type (as `user`) and its
// record index column (`v_id`).
import { describe, expect, it } from 'vitest';
import {
  FIELD_TYPE_KEYS,
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type SchemaView,
} from '../../src/contract.ts';
import { formulaEnv, fromFValue, toFValue } from '../../src/formula/index.ts';
import { normalizeValue, schemaIssues, validateValues } from '../../src/model/index.ts';
import { INDEX_FIELD_TYPES, indexColumnOf } from '../../src/store/index-entries.ts';

const TYPE_ID = '0190a5e0-0000-7000-8000-00000000e001';
const FIELD_ID = '0190a5e0-0000-7000-8000-00000000f001';
const UNIT = '0190a5e0-0000-7000-8000-0000000000aa';
const field = (type: FieldTypeKey, more: Partial<FieldDef> = {}): FieldDef => ({
  id: FIELD_ID,
  key: 'unit',
  type,
  ...more,
});
const schemaOf = (f: FieldDef): SchemaView => ({
  types: [{ id: TYPE_ID, key: 'thing', storage: 'json', fields: [f] }],
});

describe('the type table (§2.1)', () => {
  it('lists orgUnit before legalEntity, stored as a uuid of the class id, eq ne in, groupable only', () => {
    expect(FIELD_TYPE_KEYS.at(-2)).toBe('orgUnit');
    expect(FIELD_TYPE_KEYS.at(-1)).toBe('legalEntity');
    expect(FIELD_TYPE_KEYS).toHaveLength(18);
    expect(FIELD_TYPES.orgUnit).toEqual({
      kind: 'uuid',
      class: 'id',
      ops: ['eq', 'ne', 'in'],
      sortable: false,
      groupable: true,
      periods: false,
      totalable: false,
    });
    expect(FIELD_TYPES.orgUnit).toEqual(FIELD_TYPES.user);
  });
});

describe('the value rule (§2.2)', () => {
  const unit = field('orgUnit');
  it.each([
    [UNIT, { ok: true, value: UNIT }],
    [`  ${UNIT.toUpperCase()} `, { ok: true, value: UNIT }],
    ['', { ok: true, value: null }],
    ['   ', { ok: true, value: null }],
    [null, { ok: true, value: null }],
    [undefined, { ok: true, value: null }],
    ['unit-7', { ok: false, code: 'invalid_format' }],
    [`${UNIT}0`, { ok: false, code: 'invalid_format' }],
    [42, { ok: false, code: 'invalid_type' }],
    [[UNIT], { ok: false, code: 'invalid_type' }],
  ])('%j gives %j, as for user', (input, want) => {
    expect(normalizeValue(unit, input)).toEqual(want);
    expect(normalizeValue(unit, input)).toEqual(normalizeValue(field('user'), input));
  });

  it('validates a create and an update like any value', () => {
    const type = schemaOf(field('orgUnit', { required: true })).types[0];
    if (!type) throw new Error('no type');
    expect(validateValues(type, { [FIELD_ID]: UNIT.toUpperCase() }, 'create')).toEqual({
      values: { [FIELD_ID]: UNIT },
      issues: [],
    });
    expect(validateValues(type, {}, 'create').issues).toEqual([
      { path: FIELD_ID, code: 'required' },
    ]);
    expect(validateValues(type, { [FIELD_ID]: 'x' }, 'update').issues).toEqual([
      { path: FIELD_ID, code: 'invalid_format' },
    ]);
  });
});

describe('the field option orgUnitDefault (§3.1, §3.2)', () => {
  const at = `types.${TYPE_ID}.fields.${FIELD_ID}`;
  it("is sound as 'creator' on an orgUnit field", () => {
    expect(schemaIssues(schemaOf(field('orgUnit', { orgUnitDefault: 'creator' })))).toEqual([]);
    expect(schemaIssues(schemaOf(field('orgUnit')))).toEqual([]);
  });
  it.each(['user', 'reference', 'text'] as const)('is invalid_setting on a %s field', (t) => {
    expect(schemaIssues(schemaOf(field(t, { orgUnitDefault: 'creator' })))).toEqual([
      { path: at, code: 'invalid_setting' },
    ]);
  });
  it.each(['owner', '', null, true])('is invalid_setting with the value %j', (value) => {
    const bad = field('orgUnit', { orgUnitDefault: value as never });
    expect(schemaIssues(schemaOf(bad))).toEqual([{ path: at, code: 'invalid_setting' }]);
  });
});

describe('formulas and the record index', () => {
  it('reads and writes a unit like a user id', () => {
    const unit = field('orgUnit');
    expect(toFValue(unit, UNIT)).toBe(UNIT);
    expect(toFValue(unit, undefined)).toBeNull();
    expect(fromFValue(unit, UNIT)).toBe(UNIT);
    expect(fromFValue(unit, '')).toBeUndefined();
    const env = formulaEnv(schemaOf(unit), TYPE_ID);
    expect(env.field('unit')).toMatchObject({ type: 'user' });
  });

  it('keeps an orgUnit field in the column v_id', () => {
    expect(INDEX_FIELD_TYPES).toContain('orgUnit');
    expect(indexColumnOf({ type: 'orgUnit' })).toBe('v_id');
  });
});

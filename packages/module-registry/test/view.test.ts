// @vitest-environment node
// Views (design part 60, 4.1; autobuild/SPEC.md Q60.7): what a good one becomes, every refusal.
import { FIELD_TYPE_KEYS } from '@erp/records/model';
import { f } from '@erp/settings-registry';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { NAME_PATTERN } from '../../config/src/contract.ts';
import { MEMBER_PATTERN } from '../src/check.ts';
import {
  defineView,
  ModulePartError,
  type ModuleViewSpec,
  PART_NAME_PATTERN,
  type PartValues,
  type ViewColumn,
} from '../src/index.ts';
import { allMembers, seats } from './fixtures.ts';

const name: ViewColumn = { type: 'text', labelKey: 'demo:columns.name', sort: true };
const choice = (options?: unknown) => ({
  name,
  state: { type: 'choice', labelKey: 'demo:columns.state', options },
});
const good = {
  module: 'demo',
  name: 'all',
  kind: 'rows',
  labelKey: 'demo:views.all',
  columns: { name, plain: { type: 'date', labelKey: 'demo:columns.plain' } },
  title: 'name',
};
/** Declares `good` with some members replaced by ones the types would not let through. */
const declare = (change: object) => () => defineView({ ...good, ...change } as never);
const param = (field: unknown, more: object = {}) => ({
  field,
  labelKey: 'demo:params.a',
  ...more,
});
const optional = f.nullable(f.text(), 'demo:params.none');
const columns = (count: number) =>
  Object.fromEntries([
    ['name', name],
    ...Array.from({ length: count - 1 }, (_, i) => [`c${i}`, name]),
  ]);

describe('names', () => {
  it('PART_NAME_PATTERN: a module and a name, 40 characters each', () => {
    const long = `a${'b'.repeat(39)}`;
    for (const ok of ['members.all', 'inbox_2.readAll', 'aB.c', `${long}.${long}`]) {
      expect(PART_NAME_PATTERN.test(ok)).toBe(true);
    }
    for (const bad of [
      '',
      'members',
      'members.',
      '.all',
      'Members.all',
      'members.All',
      'members.read_all',
      'members.all.x',
      'members.all\n',
      '2a.all',
      `${long}b.all`,
      `all.${long}b`,
    ]) {
      expect(PART_NAME_PATTERN.test(bad)).toBe(false);
    }
  });

  it('the names of columns are those of @erp/config', () => {
    expect(String(MEMBER_PATTERN)).toBe(String(NAME_PATTERN));
  });
});

describe('a good view', () => {
  it('keeps every member and gets its names from code', () => {
    expect(allMembers).toMatchObject({
      module: 'members',
      name: 'all',
      fullName: 'members.all',
      procedure: 'views.members.all',
      kind: 'rows',
      labelKey: 'members:views.all',
      title: 'name',
      defaultSort: { column: 'name', dir: 'asc' },
      retired: true,
    });
    expect(Object.keys(allMembers.columns)).toEqual(['name', 'state', 'teams']);
    expect(allMembers.columns.name).toEqual({
      type: 'text',
      labelKey: 'members:columns.name',
      sort: true,
      filter: true,
    });
    expect(allMembers.columns.state.options[0]).toEqual({
      value: 'active',
      labelKey: 'members:states.active',
      tone: 'good',
    });
    expect(Object.keys(allMembers.params)).toEqual(['unit', 'since']);
    expect(allMembers.params.unit.helpKey).toBe('members:params.unit_help');
    expect(allMembers.params.unit.field.schema.safeParse('').success).toBe(false);
  });

  it('leaves out what was not declared; params are empty then', () => {
    expect(seats).toEqual({
      module: 'members',
      name: 'seats',
      fullName: 'members.seats',
      procedure: 'views.members.seats',
      kind: 'one',
      labelKey: 'members:views.seats',
      columns: { used: { type: 'number', labelKey: 'members:columns.used' } },
      title: 'used',
      params: {},
    });
  });

  it('takes neither full name nor procedure as input', () => {
    const given = declare({ fullName: 'other.name', procedure: 'other.read' })();
    expect(given).toMatchObject({ fullName: 'demo.all', procedure: 'views.demo.all' });
    // @ts-expect-error a view does not name its procedure
    defineView({ ...good, kind: 'rows', columns: { name }, title: 'name', procedure: 'a.b' });
  });

  it('is frozen, and a later change of what was given does not reach it', () => {
    for (const part of [
      allMembers,
      allMembers.columns,
      allMembers.columns.state,
      allMembers.columns.state.options,
      allMembers.columns.state.options[0],
      allMembers.params,
      allMembers.params.unit,
      allMembers.defaultSort,
    ]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
    const mine: Record<string, ViewColumn> = { name: { ...name } };
    const view = defineView({ ...good, kind: 'rows', columns: mine, title: 'name' });
    mine.other = name;
    Object.assign(mine.name as object, { labelKey: 'changed:x' });
    expect(view.columns).toEqual({ name });
  });

  it('takes every field type and 40 columns', () => {
    for (const type of FIELD_TYPE_KEYS) {
      const options = [{ value: 'a', labelKey: 'demo:a' }];
      const column = type === 'choice' || type === 'multiChoice' ? { options } : {};
      const labelKey = 'demo:columns.name';
      expect(declare({ columns: { name: { type, labelKey, ...column } } })).not.toThrow();
    }
    expect(declare({ columns: columns(40) })).not.toThrow();
  });

  it('infers its columns, params and kind', () => {
    expectTypeOf<keyof typeof allMembers.columns>().toEqualTypeOf<'name' | 'state' | 'teams'>();
    expectTypeOf(allMembers.kind).toEqualTypeOf<'rows'>();
    expectTypeOf(allMembers.columns.name.type).toEqualTypeOf<'text'>();
    expectTypeOf<PartValues<typeof allMembers.params>['unit']>().toEqualTypeOf<string>();
    expectTypeOf<PartValues<typeof allMembers.params>['since']>().toEqualTypeOf<string | null>();
    expectTypeOf<keyof typeof seats.params>().toEqualTypeOf<never>();
    expectTypeOf(allMembers).toExtend<ModuleViewSpec>();
    expectTypeOf(seats).toExtend<ModuleViewSpec>();
    expect(() =>
      // @ts-expect-error the title is one of the columns
      defineView({ ...good, kind: 'rows', columns: { name }, title: 'nam' }),
    ).toThrow(ModulePartError);
  });
});

const label = 'must be a catalog key (namespace:dotted.path).';
const refused: [string, object, string][] = [
  ['a module outside the pattern', { module: 'De-mo' }, '"De-mo.all" is not the name of a part'],
  ['a name outside the pattern', { name: 'read_all' }, '"demo.read_all" is not the name of a part'],
  ['no name', { name: undefined }, '"demo.undefined" is not the name of a part'],
  ['no kind', { kind: undefined }, 'demo.all: kind is missing.'],
  ['an unknown kind', { kind: 'many' }, 'demo.all: kind must be "rows" or "one".'],
  ['no label', { labelKey: undefined }, `demo.all: labelKey ${label}`],
  ['a label that is text', { labelKey: 'All members' }, `demo.all: labelKey ${label}`],
  ['retired as text', { retired: 'yes' }, 'demo.all: retired must be true.'],
  ['no column', { columns: {} }, 'demo.all: a view needs at least one column.'],
  ['no columns at all', { columns: undefined }, 'demo.all: columns must be an object.'],
  [
    'a column that is only a type',
    { columns: { name: 'text' } },
    'demo.all: column "name" must be an object.',
  ],
  [
    'a misspelt member of a column',
    { columns: { name: { ...name, filters: true } } },
    'demo.all: column "name" has the unknown member "filters".',
  ],
  [
    'a misspelt member of an option',
    { columns: choice([{ value: 'a', labelKey: 'demo:a', color: 'good' }]) },
    'demo.all: option "a" of column "state" has the unknown member "color".',
  ],
  [
    'a misspelt member of a param',
    { params: { a: param(f.text(), { helpkey: 'The unit' }) } },
    'demo.all: param "a" has the unknown member "helpkey".',
  ],
  ['params that are a list', { params: [] }, 'demo.all: params must be an object.'],
  ['41 columns', { columns: columns(41) }, 'demo.all: a view has at most 40 columns, not 41.'],
  [
    'a column name outside the pattern',
    { columns: { name, 'first-name': name } },
    'demo.all: "first-name" is not the name of a column.',
  ],
  [
    'an unknown type',
    { columns: { name: { ...name, type: 'string' } } },
    'demo.all: "string" of column "name" is not a field type.',
  ],
  [
    'a column without a label',
    { columns: { name: { type: 'text' } } },
    `demo.all: labelKey of column "name" ${label}`,
  ],
  [
    'sort that is not true',
    { columns: { name: { ...name, sort: false } } },
    'demo.all: sort of column "name" must be true.',
  ],
  [
    'filter that is not true',
    { columns: { name: { ...name, filter: 1 } } },
    'demo.all: filter of column "name" must be true.',
  ],
  [
    'a choice without options',
    { columns: choice() },
    'demo.all: the choice column "state" needs options.',
  ],
  [
    'a choice with no option',
    { columns: choice([]) },
    'demo.all: the choice column "state" needs options.',
  ],
  [
    'a multiple choice without options',
    { columns: { name: { ...name, type: 'multiChoice' } } },
    'demo.all: the choice column "name" needs options.',
  ],
  [
    'options on another type',
    { columns: { name: { ...name, options: [{ value: 'a', labelKey: 'demo:a' }] } } },
    'demo.all: column "name" has options, which only a choice column may have.',
  ],
  [
    'an option without a value',
    { columns: choice([{ value: '', labelKey: 'demo:a' }]) },
    'demo.all: an option of column "state" needs a value.',
  ],
  [
    'an option twice',
    {
      columns: choice([
        { value: 'a', labelKey: 'demo:a' },
        { value: 'a', labelKey: 'demo:b' },
      ]),
    },
    'demo.all: column "state" lists the option "a" twice.',
  ],
  [
    'an option without a label',
    { columns: choice([{ value: 'a' }]) },
    `demo.all: labelKey of option "a" of column "state" ${label}`,
  ],
  [
    'an unknown tone',
    { columns: choice([{ value: 'a', labelKey: 'demo:a', tone: 'red' }]) },
    'demo.all: tone of option "a" of column "state" must be "neutral" or "good" or "warn" or "bad".',
  ],
  ['a title without column', { title: 'nam' }, 'demo.all: title names "nam", which is not a'],
  [
    'a title every object has',
    { title: 'constructor' },
    'demo.all: title names "constructor", which is not a column.',
  ],
  [
    'defaultSort without column',
    { defaultSort: { column: 'nam', dir: 'asc' } },
    'demo.all: defaultSort names "nam", which is not a column.',
  ],
  [
    'defaultSort on a column without sort',
    { defaultSort: { column: 'plain', dir: 'asc' } },
    'demo.all: defaultSort names "plain", a column without sort.',
  ],
  [
    'defaultSort without direction',
    { defaultSort: { column: 'name' } },
    'demo.all: defaultSort needs dir.',
  ],
  [
    'defaultSort with an unknown direction',
    { defaultSort: { column: 'name', dir: 'up' } },
    'demo.all: dir of defaultSort must be "asc" or "desc".',
  ],
  [
    'a param name outside the pattern',
    { params: { '1st': param(f.text()) } },
    'demo.all: "1st" cannot name a param or an arg.',
  ],
  [
    'a bare field as param',
    { params: { a: f.text() } },
    'demo.all: the field of param "a" must come from a builder of f.',
  ],
  [
    'a bare description as field',
    { params: { a: param(f.text().description) } },
    'demo.all: the field of param "a" must come from a builder of f.',
  ],
  [
    'a param without a label',
    { params: { a: { field: f.text() } } },
    `demo.all: labelKey of param "a" ${label}`,
  ],
  [
    'a param with a help text',
    { params: { a: param(f.text(), { helpKey: 'The unit' }) } },
    `demo.all: helpKey of param "a" ${label}`,
  ],
  [
    'a param that says what its id names, which only an arg may',
    { params: { a: param(f.text(), { names: 'person' }) } },
    'demo.all: param "a" has the unknown member "names".',
  ],
  [
    'a required param after an optional one',
    { params: { a: param(optional), b: param(f.text()) } },
    'demo.all: the required param "b" stands after the optional "a".',
  ],
];

describe('a view that is refused', () => {
  it('the example the cases change is good', () => {
    expect(declare({})).not.toThrow();
    expect(declare({ params: { a: param(f.text()), b: param(optional) } })).not.toThrow();
  });

  it.each(refused)('%s', (_what, change, message) => {
    expect(declare(change)).toThrow(ModulePartError);
    expect(declare(change)).toThrow(message);
  });
});

// Screens of the assistant. `screen references`: the table of what every setting of a screen's
// blocks refers to is complete, by comparison with the block catalogue. `filter literals`: every
// literal of a filter is found, with the field it is compared with.
import { SCREEN_BLOCKS, type ScreenBlockType } from '@erp/api-contract/screen';
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import { filterLiterals, SCREEN_REFS, type ScreenRef } from '../../src/assistant/screen-refs.ts';

interface Schema {
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  anyOf?: Schema[];
  'x-widget'?: string;
  'x-field-types'?: FieldTypeKey[];
}
interface Leaf {
  path: string;
  schema: Schema;
  /** Of the setting itself, else of the nearest list or object that holds it. */
  widget: string | undefined;
}

const isLanguageMap = (s: Schema) => !s.properties && typeof s.additionalProperties === 'object';

/** Every setting of a block's schema that holds a value; a language map is one. */
function leavesOf(schema: Schema, path = '', outer?: string): Leaf[] {
  const widget = schema['x-widget'] ?? outer;
  if (schema.anyOf) return schema.anyOf.flatMap((s) => leavesOf(s, path, widget));
  if (schema.items) return leavesOf(schema.items, `${path}[]`, widget);
  if (schema.properties) {
    return Object.entries(schema.properties).flatMap(([key, s]) =>
      leavesOf(s, path === '' ? key : `${path}.${key}`, widget),
    );
  }
  return [{ path, schema, widget }];
}

const settingsOf = (type: ScreenBlockType): Schema => {
  const entry = catalogue.find((e) => e.type === type);
  if (!entry) throw new Error(`${type} is not in the catalogue`);
  return structuredClone(entry.settings) as Schema;
};
/** What the table and a block's settings do not share. */
function differences(type: ScreenBlockType, settings: Schema) {
  const paths = leavesOf(settings).map((l) => l.path);
  const table = Object.keys(SCREEN_REFS[type]);
  return {
    unclassified: paths.filter((p) => !table.includes(p)),
    gone: table.filter((p) => !paths.includes(p)),
  };
}
const all = SCREEN_BLOCKS.flatMap((type) =>
  leavesOf(settingsOf(type)).map((leaf) => ({
    ...leaf,
    name: `${type} ${leaf.path}`,
    ref: SCREEN_REFS[type][leaf.path] as ScreenRef,
  })),
);

describe('screen references', () => {
  it.each(SCREEN_BLOCKS)('classifies every setting of %s, and nothing else', (type) => {
    expect(leavesOf(settingsOf(type)).length).toBeGreaterThan(0);
    expect(differences(type, settingsOf(type))).toEqual({ unclassified: [], gone: [] });
  });

  it('notices a setting more and a setting less, at every level', () => {
    const more = settingsOf('list');
    const column = more.properties?.columns?.items?.properties as Record<string, Schema>;
    column.note = { type: 'string' };
    expect(differences('list', more)).toEqual({ unclassified: ['columns[].note'], gone: [] });

    const less = settingsOf('figure');
    delete less.properties?.format;
    expect(differences('figure', less)).toEqual({ unclassified: [], gone: ['format'] });

    const choice = settingsOf('detail');
    choice.properties?.recordId?.anyOf?.push({ properties: { text: { type: 'string' } } });
    expect(differences('detail', choice)).toEqual({ unclassified: ['recordId.text'], gone: [] });
  });

  it('calls plain only an enum, a switch or a whole number of at most 200', () => {
    const plain = all.filter((l) => l.ref.is === 'plain');
    expect(plain.length).toBeGreaterThan(0);
    for (const { name, schema } of plain) {
      const bounded =
        schema.type === 'integer' &&
        typeof schema.minimum === 'number' &&
        typeof schema.maximum === 'number' &&
        schema.maximum <= 200;
      expect(Array.isArray(schema.enum) || schema.type === 'boolean' || bounded, name).toBe(true);
    }
  });

  it('never calls a reference plain or text', () => {
    const kinds: Record<string, ScreenRef['is'][]> = {
      field: ['field'],
      recordType: ['type'],
      expression: ['filter'],
      operand: ['record', 'refused'],
    };
    const references = all.filter((l) => l.widget !== undefined && l.widget in kinds);
    expect(new Set(references.map((l) => l.widget))).toEqual(new Set(Object.keys(kinds)));
    expect(references.map((l) => l.name)).toContain('board cardFieldIds[]');
    for (const { name, widget, ref } of references) {
      expect(kinds[widget as string], name).toContain(ref.is);
    }
  });

  it('calls every language map text, and nothing else', () => {
    const maps = all.filter((l) => isLanguageMap(l.schema)).map((l) => l.name);
    expect(maps.length).toBeGreaterThan(0);
    expect(all.filter((l) => l.ref.is === 'text').map((l) => l.name)).toEqual(maps);
  });

  it('holds the field types of the catalogue, and the two it does not hold', () => {
    const expected = Object.fromEntries(
      all.flatMap((l) => {
        const types = l.schema['x-field-types'];
        return types ? [[l.name, types]] : [];
      }),
    );
    expect(Object.keys(expected)).toHaveLength(3);
    const table = Object.fromEntries(
      all.flatMap((l) => (l.ref.is === 'field' && l.ref.types ? [[l.name, l.ref.types]] : [])),
    );
    expect(table).toEqual({
      ...expected,
      'board columnFieldId': ['choice'],
      'board sumFieldId': ['money'],
    });
  });

  it('has a record type in every unit that names a field, a filter or a record', () => {
    for (const type of SCREEN_BLOCKS) {
      const unit = type === 'calendar' ? 'sources[].' : '';
      const needsType = Object.entries(SCREEN_REFS[type]).filter(([, ref]) =>
        ['field', 'filter', 'view', 'record'].includes(ref.is),
      );
      for (const [path] of needsType) {
        expect(path.startsWith(unit), `${type} ${path}`).toBe(true);
        expect(SCREEN_REFS[type][`${unit}typeId`], `${type} ${path}`).toEqual({ is: 'type' });
      }
    }
  });

  it('refuses a page variable and leaves the ids of tabs to the server', () => {
    expect(SCREEN_REFS.detail['recordId.var']).toEqual({ is: 'refused' });
    expect(SCREEN_REFS.tabs['tabs[].id']).toEqual({ is: 'made', as: 'tab' });
    expect(SCREEN_REFS.tabs.variable).toEqual({ is: 'made', as: 'variable' });
  });
});

describe('filter literals', () => {
  const TYPES: Record<string, FieldTypeKey> = {
    name: 'text',
    total: 'money',
    stage: 'choice',
    tags: 'multiChoice',
    client: 'reference',
  };
  const literals = (root: ExprNode) => {
    const expr: Expr = parseExpr({ v: 1, root });
    return filterLiterals(expr, (ref) => TYPES[ref]).map(({ value, field }) => [value, field]);
  };
  const f = (ref: string): Operand => ({ field: ref });
  const val = (value: string | number | boolean): Operand => ({ value });
  const is = (ref: string, type: FieldTypeKey) => ({ ref, type });

  it.each(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith'] as const)(
    '%s: the literal on the right and on the left',
    (op) => {
      expect(literals({ op, left: f('name'), right: val('a') })).toEqual([
        ['a', is('name', 'text')],
      ]);
      expect(literals({ op, left: val('a'), right: f('name') })).toEqual([
        ['a', is('name', 'text')],
      ]);
    },
  );

  it.each(['in', 'hasAny', 'hasAll'] as const)('%s: every literal of the list', (op) => {
    const right = [val('a'), { var: 'user.id' } as Operand, val('b')];
    expect(literals({ op, left: f('tags'), right })).toEqual([
      ['a', is('tags', 'multiChoice')],
      ['b', is('tags', 'multiChoice')],
    ]);
  });

  it('a literal before a list: once for each field it is compared with', () => {
    const right = [f('client'), val('b'), f('ownerId'), f('client')];
    expect(literals({ op: 'in', left: val('a'), right })).toEqual([
      ['a', is('client', 'reference')],
      ['a', is('ownerId', 'user')],
      // Compared with the literal `a`, not with a field.
      ['b', null],
    ]);
  });

  it('walks and, or and nested not, in document order', () => {
    const eq = (ref: string, value: string): ExprNode => ({
      op: 'eq',
      left: f(ref),
      right: val(value),
    });
    const root: ExprNode = {
      op: 'and',
      args: [
        eq('name', '1'),
        {
          op: 'not',
          arg: { op: 'or', args: [eq('stage', '2'), { op: 'not', arg: eq('name', '3') }] },
        },
        eq('client', '4'),
      ],
    };
    expect(literals(root)).toEqual([
      ['1', is('name', 'text')],
      ['2', is('stage', 'choice')],
      ['3', is('name', 'text')],
      ['4', is('client', 'reference')],
    ]);
  });

  it('knows the type of a system field, whatever the caller says of it', () => {
    const root: ExprNode = {
      op: 'and',
      args: [
        { op: 'eq', left: f('id'), right: val('x') },
        { op: 'gt', left: f('createdAt'), right: val('2026-01-01T00:00:00Z') },
        { op: 'eq', left: val(3), right: f('version') },
      ],
    };
    const expected = [
      { value: 'x', field: is('id', 'reference') },
      { value: '2026-01-01T00:00:00Z', field: is('createdAt', 'dateTime') },
      { value: 3, field: is('version', 'number') },
    ];
    expect(filterLiterals({ v: 1, root }, () => undefined)).toEqual(expected);
    expect(filterLiterals({ v: 1, root }, () => 'text')).toEqual(expected);
  });

  it('gives null for a literal without a field', () => {
    expect(literals({ op: 'eq', left: val('a'), right: val('b') })).toEqual([
      ['a', null],
      ['b', null],
    ]);
    expect(literals({ op: 'eq', left: { var: 'today' }, right: val('c') })).toEqual([['c', null]]);
    expect(literals({ op: 'empty', arg: val('d') })).toEqual([['d', null]]);
    // A field nobody knows says nothing about the literal, nor does a name of `Object.prototype`.
    expect(literals({ op: 'eq', left: f('gone'), right: val('e') })).toEqual([['e', null]]);
    expect(
      filterLiterals(
        { v: 1, root: { op: 'eq', left: f('toString'), right: val('g') } },
        () => undefined,
      ),
    ).toEqual([{ value: 'g', field: null }]);
  });

  it('gives money whole, and nothing for a filter without a literal', () => {
    const money = { amount: 1050, currency: 'EUR' };
    expect(literals({ op: 'gte', left: f('total'), right: { value: money } })).toEqual([
      [money, is('total', 'money')],
    ]);
    expect(literals({ op: 'eq', left: val(false), right: f('name') })).toEqual([
      [false, is('name', 'text')],
    ]);
    expect(literals({ op: 'empty', arg: f('name') })).toEqual([]);
    expect(literals({ op: 'eq', left: f('client'), right: f('ownerId') })).toEqual([]);
    expect(literals({ op: 'and', args: [] })).toEqual([]);
  });
});

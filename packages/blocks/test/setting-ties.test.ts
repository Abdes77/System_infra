// The list a standard block cannot be without (`packages/config/src/setting-ties.ts`,
// configuration.md §5.9, step TUI10S06a) is data in `@erp/config`, which cannot import the blocks:
// when hidden fields take its last element, `resolveConfig` takes the block. This keeps it true:
// every row is a list the block's settings refuse empty, every block with such a list has its row,
// and whatever fields are hidden, a block that is given has settings its schema parses, so nobody
// reads "cannot be shown" because of a field hidden from them. The tabs (step TUI10S06d) name no
// field but by a formula in a label, and each stands for a slot, which goes with it.
import { type BlockNode, type ConfigObject, resolveConfig } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { SETTING_TIES } from '../../config/src/setting-ties.ts';
import { createRegistry, registerStandardBlocks, settingsJsonSchema } from '../src';
import { SLOT_NAME_PATTERN } from '../src/contract.ts';

const registry = createRegistry();
registerStandardBlocks(registry);
const blockOf = (type: string) => {
  const def = registry.get(type);
  if (def === undefined) throw new Error(`no block ${type}`);
  return def;
};
const fits = (type: string, settings: unknown) =>
  blockOf(type).settings.safeParse(settings).success;

interface Schema {
  properties?: Record<string, Schema>;
  required?: string[];
  type?: string;
  minItems?: number;
  items?: Schema;
  pattern?: string;
  'x-widget'?: string;
}
const schemaOf = (type: string) => settingsJsonSchema(blockOf(type)) as Schema;

const id = (n: number) => `0190f523-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const [A, B, C, SHOWN] = [id(10), id(11), id(12), id(13)];
const KEYS = new Map([
  [A, 'x_a'],
  [B, 'x_b'],
  [C, 'x_c'],
  [SHOWN, 'x_shown'],
]);

/** Rows of blocks that are not registered (the print and report blocks) are passed over. */
const ROWS = Object.entries(SETTING_TIES)
  .filter(([type]) => registry.get(type) !== undefined)
  .map(([type, { needed }]) => ({ type, needed }));
/** The rows whose elements stand for a slot, and those that name fields. */
const SLOTTED = ROWS.filter(({ type }) => SETTING_TIES[type]?.slots !== undefined);
const FIELDED = ROWS.filter((row) => !SLOTTED.includes(row));

describe('the lists the standard blocks cannot be without', () => {
  it('hold the five decided ones', () => {
    expect(ROWS).toEqual(
      expect.arrayContaining([
        { type: 'calendar', needed: 'sources' },
        { type: 'list', needed: 'columns' },
        { type: 'detail', needed: 'sections' },
        { type: 'form', needed: 'sections' },
        { type: 'tabs', needed: 'tabs' },
      ]),
    );
    for (const type of ['calendar', 'list', 'detail', 'form', 'tabs']) {
      expect(SETTING_TIES[type]?.tied, type).toEqual([]);
    }
  });

  it('are exactly those of the registered blocks that can lose their last field', () => {
    /** Whether a schema holds a setting that names a field or is a formula, at any depth. */
    const namesField = (v: unknown): boolean =>
      typeof v === 'object' &&
      v !== null &&
      (['field', 'formula'].includes((v as Schema)['x-widget'] ?? '') ||
        Object.values(v).some(namesField));
    /** The arrays in no other array that need an element and name fields, by their place. */
    const needing = (at: Schema, place = ''): string[] =>
      Object.entries(at.properties ?? {}).flatMap(([name, s]) =>
        s.type === 'array'
          ? (s.minItems ?? 0) > 0 && namesField(s)
            ? [`${place}${name}`]
            : []
          : needing(s, `${place}${name}.`),
      );
    const found = registry
      .list()
      .flatMap(({ type }) => needing(schemaOf(type)).map((needed) => ({ type, needed })));
    // What a schema cannot say: a list needs a column only without a saved view (`listSettings`).
    expect(fits('list', { typeId: TYPE, columns: columns(A) })).toBe(true);
    expect(fits('list', { typeId: TYPE, columns: [] })).toBe(false);
    expect(fits('list', { typeId: TYPE })).toBe(false);
    expect(fits('list', { typeId: TYPE, columns: [], viewId: SHOWN })).toBe(true);
    found.push({ type: 'list', needed: 'columns' });
    const byType = (a: { type: string }, b: { type: string }) => (a.type < b.type ? -1 : 1);
    expect(found.sort(byType)).toEqual([...FIELDED].sort(byType));
  });

  it('stand for slots exactly where an element of the list has a slot name of its own', () => {
    /** The members of the elements of a list that need a name a slot may have. */
    const slotNames = (list: Schema): string[] =>
      Object.entries(list.items?.properties ?? {})
        .filter(
          ([name, s]) =>
            s.pattern === SLOT_NAME_PATTERN.source && list.items?.required?.includes(name),
        )
        .map(([name]) => name);
    const found = registry
      .list()
      .flatMap(({ type }) =>
        Object.entries(schemaOf(type).properties ?? {}).flatMap(([needed, list]) =>
          slotNames(list).map((slots) => ({ type, needed, slots })),
        ),
      );
    expect(found).toEqual([{ type: 'tabs', needed: 'tabs', slots: 'id' }]);
    expect(SLOTTED.map(({ type }) => ({ type, ...SETTING_TIES[type] }))).toEqual([
      { type: 'tabs', needed: 'tabs', tied: [], slots: 'id' },
    ]);
    // Two tabs of one id are refused, so in sound settings each slot has one tab.
    const twice = { tabs: [tab(SHOWN, 'one'), tab(A, 'one')], variable: 'tab' };
    expect(fits('tabs', twice)).toBe(false);
  });

  it.each(ROWS.filter(({ type }) => type !== 'list'))(
    '$type needs an element in $needed',
    ({ type, needed }) => {
      const at = schemaOf(type);
      expect(at.properties?.[needed]).toMatchObject({ type: 'array' });
      expect(at.properties?.[needed]?.minItems).toBeGreaterThan(0);
      expect(at.required).toContain(needed);
    },
  );
});

const en = (text: string) => ({ en: text });
const above = (fieldId: string) => ({
  v: 1,
  root: { op: 'gt', left: { field: fieldId }, right: { value: 0 } },
});
const source = (startFieldId: string, more = {}) => ({ typeId: TYPE, startFieldId, ...more });
const columns = (...fields: string[]) => fields.map((field) => ({ field }));
const sort = (...fields: string[]) => fields.map((field) => ({ field, dir: 'asc' }));
const record = { recordId: { var: 'page.id' } };
/** A tab whose label names a field by its key, as a formula does. */
const tab = (field: string, tabId: string) => ({
  id: tabId,
  label: en(`Of {= ${KEYS.get(field)} }`),
});
const start = (...fields: string[]) => fields.map((field) => ({ field, from: { value: 1 } }));
/** Sections of the three fields in every way: one each, together, beside a shown one, by title. */
const SECTIONS = [
  [{ fields: [A] }, { fields: [B] }, { fields: [C] }],
  [{ title: en('All'), fields: [A, B, C] }],
  [
    { title: en('Two'), fields: [A, B] },
    { title: en('With {= x_a }'), fields: [C] },
  ],
  [{ title: en('{= x_b * 2 }'), fields: [SHOWN] }, { fields: [A, C] }],
  [{ fields: [SHOWN, A] }, { fields: [B, C] }],
];
/** Settings that name the three fields, all of which the block's schema parses. */
const SETTINGS: Record<string, { needed: string; all: Record<string, unknown>[] }> = {
  calendar: {
    needed: 'sources',
    all: [
      { sources: [source(A), source(B), source(C)] },
      { sources: [source(A, { endFieldId: B, titleFieldId: C })] },
      { sources: [source(A, { colorFieldId: B, filter: above(C) }), source(B)] },
      { sources: [source(SHOWN, { titleFieldId: A, colorFieldId: B, endFieldId: C })] },
      { sources: [source(SHOWN, { titleFieldId: A, colorFieldId: B })], label: en('Days') },
    ],
  },
  list: {
    needed: 'columns',
    all: [
      { typeId: TYPE, columns: columns(A, B, C), sort: sort(A, B, C) },
      { typeId: TYPE, columns: columns(A, B), sort: sort(C) },
      { typeId: TYPE, columns: columns(A, B), filter: above(C) },
      { typeId: TYPE, columns: columns(`${A}.name`, B, C) },
      { typeId: TYPE, columns: [{ field: A, total: 'sum' }], sort: sort(SHOWN) },
    ],
  },
  detail: {
    needed: 'sections',
    all: SECTIONS.map((sections) => ({ typeId: TYPE, ...record, sections })),
  },
  form: {
    needed: 'sections',
    all: SECTIONS.flatMap((sections) => [
      { typeId: TYPE, mode: 'create', sections, defaults: start(A, B, C) },
      { typeId: TYPE, mode: 'edit', ...record, sections, defaults: start(SHOWN, C) },
    ]),
  },
  tabs: {
    needed: 'tabs',
    all: [
      { variable: 'tab', tabs: [tab(A, 'a'), tab(B, 'b'), tab(C, 'c')] },
      { variable: 'tab', tabs: [tab(A, 'a'), tab(SHOWN, 'shown'), { id: 'x', label: en(`${B}`) }] },
    ],
  },
};

const object = (objectId: string, kind: string, key: string, body: object) =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const allow = { allow: true };
const ROLE = id(20);
/** The settings of a block of `type` on a page, as a person who may not read `hidden` gets them. */
function given(type: string, settings: unknown, hidden: readonly string[]): unknown {
  const node = { id: id(40), type, v: 1, settings } as BlockNode;
  const root = { id: id(41), type: 'stack', v: 1, settings: {}, children: [node] } as BlockNode;
  const objects = [
    object(TYPE, 'record_type', 'x_type', {
      name: en('Type'),
      pluralName: en('Types'),
      storage: 'json',
    }),
    ...[...KEYS].map(([fieldId, key], order) =>
      object(fieldId, 'field', key, { typeId: TYPE, name: en(key), order, type: 'number' }),
    ),
    object(ROLE, 'role', 'x_role', {
      name: en('Role'),
      grants: {},
      rules: {
        [TYPE]: { read: allow, fields: Object.fromEntries(hidden.map((f) => [f, 'hidden'])) },
      },
    }),
    object(id(30), 'page', 'x_page', { title: en('Page'), params: [], vars: [], root }),
  ];
  const { pages } = resolveConfig(
    {
      layers: [{ templateId: id(98), version: 1, doc: { schemaVersion: 2, objects } }],
      doc: { schemaVersion: 2, objects: [] },
      features: ['core'],
    },
    [ROLE],
    { id: id(99) },
  );
  expect(pages).toHaveLength(1);
  return pages[0]?.root.children?.[0]?.settings;
}
const SUBSETS = [[], [A], [B], [C], [A, B], [A, C], [B, C], [A, B, C]];
const CASES = Object.entries(SETTINGS).flatMap(([type, { needed, all }]) =>
  all.map((settings, i) => ({ type, needed, settings, nth: i + 1 })),
);

describe('a block with hidden fields is given whole or not at all', () => {
  it.each(CASES)(
    '$type, settings $nth: no error box, whichever of three fields are hidden',
    ({ type, needed, settings }) => {
      expect(fits(type, settings)).toBe(true);
      // The error box this step ends: what the block's settings would say to an emptied list.
      expect(fits(type, { ...settings, [needed]: [] })).toBe(false);
      for (const hidden of SUBSETS) {
        const seen = given(type, settings, hidden);
        const names = hidden.map((f) => KEYS.get(f)).join(', ');
        if (hidden.length === 0) expect(seen).toEqual(settings);
        if (seen === undefined) continue;
        expect(fits(type, seen), `hidden: ${names}`).toBe(true);
        for (const f of hidden) {
          expect(JSON.stringify(seen)).not.toContain(f);
          expect(JSON.stringify(seen)).not.toContain(KEYS.get(f));
        }
      }
    },
  );

  it.each(Object.entries(SETTINGS))(
    '%s: goes when every element names a hidden field, and stays with one that does not',
    (type, { all }) => {
      const first = all[0];
      expect(given(type, first, [A, B, C])).toBeUndefined();
      for (const hidden of SUBSETS.slice(0, -1)) {
        expect(given(type, first, hidden), String(hidden)).toBeDefined();
      }
    },
  );
});

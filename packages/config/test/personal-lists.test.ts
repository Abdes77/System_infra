// `PERSONAL_LISTS` (docs/design/part-47.md section 5; track TUP1S01): how the ids of the list inside
// the settings of a block are read and put back. That the numbers are those of the blocks' schemas
// is packages/blocks/test/personal-lists.test.ts.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { PERSONAL_LISTS, type PersonalList } from '../src/index.ts';
import { deepFreeze } from './gen.ts';

const listOf = (type: string): PersonalList => {
  if (!Object.hasOwn(PERSONAL_LISTS, type)) throw new Error(`no list for ${type}`);
  return PERSONAL_LISTS[type] as PersonalList;
};
const [A, B, C, D, E] = Array.from({ length: 5 }, () => newId()) as [
  string,
  string,
  string,
  string,
  string,
];
const typeId = newId();

/** Settings of each block, frozen: whatever writes into them throws. */
const SETTINGS = deepFreeze({
  list: {
    typeId,
    columns: [{ field: A, total: 'sum' }, { field: 'createdAt' }, { field: B, total: 'count' }],
    sort: [{ field: B, dir: 'asc' }],
    pageSize: 50,
  },
  detail: {
    typeId,
    recordId: { var: 'page.id' },
    sections: [
      { title: { en: 'First' }, fields: [A, 'createdAt'] },
      { fields: [B] },
      { title: { en: 'Last' }, fields: [C, D] },
    ],
    showPdf: true,
  },
  form: {
    typeId,
    mode: 'create',
    sections: [{ title: { en: 'Only' }, fields: [C, A, B] }],
    defaults: [{ field: A, from: { value: 1 } }],
  },
  board: { typeId, columnFieldId: D, titleFieldId: E, cardFieldIds: [B, A], pageSize: 100 },
  tabs: {
    tabs: [
      { id: 'one', label: { en: 'One' }, feature: 'core' },
      { id: 'two', label: { en: 'Two', nl: 'Twee' } },
    ],
    variable: 'tab',
  },
});
const TYPES = Object.keys(SETTINGS) as (keyof typeof SETTINGS)[];

describe('PERSONAL_LISTS', () => {
  it('lists 1: each of the five blocks reads its ids in order', () => {
    expect(Object.keys(PERSONAL_LISTS).sort()).toEqual([...TYPES].sort());
    const read = (type: keyof typeof SETTINGS) => listOf(type).read(SETTINGS[type]);
    expect(read('list')).toEqual([[A, 'createdAt', B]]);
    expect(read('detail')?.flat()).toEqual([A, 'createdAt', B, C, D]);
    expect(read('form')).toEqual([[C, A, B]]);
    expect(read('board')).toEqual([[B, A]]);
    expect(read('tabs')).toEqual([['one', 'two']]);
    const names = TYPES.map((type) => [type, listOf(type).list, listOf(type).own]);
    expect(names).toEqual([
      ['list', 'columns', true],
      ['detail', 'fields', true],
      ['form', 'fields', false],
      ['board', 'cardFieldIds', false],
      ['tabs', 'tabs', false],
    ]);
  });

  it('lists 2: each section is a group of its own', () => {
    for (const type of ['detail', 'form']) {
      expect(listOf(type).read(SETTINGS.detail)).toEqual([[A, 'createdAt'], [B], [C, D]]);
    }
  });

  it('lists 3: what was read and put back gives equal settings, their members in the same order', () => {
    for (const type of TYPES) {
      const list = listOf(type);
      const back = list.put(SETTINGS[type], list.read(SETTINGS[type]) as string[][]);
      expect(back).toStrictEqual(SETTINGS[type]);
      expect(JSON.stringify(back)).toBe(JSON.stringify(SETTINGS[type]));
    }
  });

  it('lists 4: a new order keeps each item whole and every other member', () => {
    const { list, tabs, board, detail } = SETTINGS;
    const columns = listOf('list').put(list, [[B, A]]) as typeof list;
    expect(columns).toStrictEqual({ ...list, columns: [list.columns[2], list.columns[0]] });
    expect(columns.columns[0]).toBe(list.columns[2]);
    expect(columns.columns[1]).toBe(list.columns[0]);
    const turned = listOf('tabs').put(tabs, [['two', 'one']]) as typeof tabs;
    expect(turned).toStrictEqual({ ...tabs, tabs: [tabs.tabs[1], tabs.tabs[0]] });
    expect(turned.tabs[1]).toBe(tabs.tabs[0]);
    expect(listOf('board').put(board, [[A, B]])).toStrictEqual({ ...board, cardFieldIds: [A, B] });
    expect(listOf('board').put(board, [[]])).toStrictEqual({ ...board, cardFieldIds: [] });
    expect(listOf('detail').put(detail, [['createdAt', A], [B], [D]])).toStrictEqual({
      ...detail,
      sections: [
        { title: { en: 'First' }, fields: ['createdAt', A] },
        { fields: [B] },
        { title: { en: 'Last' }, fields: [D] },
      ],
    });
  });

  it('lists 5: an own field is made in columns and in the fields of a detail, nowhere else', () => {
    const own = newId();
    const columns = listOf('list').put(SETTINGS.list, [[A, own, 'createdAt', B]]);
    expect(columns).toStrictEqual({
      ...SETTINGS.list,
      columns: [SETTINGS.list.columns[0], { field: own }, ...SETTINGS.list.columns.slice(1)],
    });
    const detail = listOf('detail').put(SETTINGS.detail, [
      [A, 'createdAt'],
      [B, own],
      [C, D],
    ]);
    expect(listOf('detail').read(detail)).toEqual([
      [A, 'createdAt'],
      [B, own],
      [C, D],
    ]);

    const { form, board, tabs } = SETTINGS;
    expect(listOf('form').put(form, [[C, own, A, B]])).toStrictEqual(form);
    expect(listOf('board').put(board, [[own, B, A]])).toStrictEqual(board);
    expect(listOf('tabs').put(tabs, [['one', own, 'two']])).toStrictEqual(tabs);
  });

  it('lists 6: an emptied section goes, the others keep their titles', () => {
    const { sections, ...rest } = SETTINGS.detail;
    for (const type of ['detail', 'form']) {
      const list = listOf(type);
      expect(list.put(SETTINGS.detail, [[], [B], [D, C]])).toStrictEqual({
        ...rest,
        sections: [{ fields: [B] }, { title: { en: 'Last' }, fields: [D, C] }],
      });
      expect(list.put(SETTINGS.detail, [[A], [], []])).toStrictEqual({
        ...rest,
        sections: [{ ...sections[0], fields: [A] }],
      });
    }
  });

  it('lists 7: an empty list is no list, and neither is a list with a saved view', () => {
    const none: [string, unknown][] = [
      ['list', { ...SETTINGS.list, columns: [] }],
      ['list', { ...SETTINGS.list, viewId: newId() }],
      ['list', { ...SETTINGS.list, columns: [], viewId: newId() }],
      ['list', { typeId, viewId: newId() }],
      ['detail', { ...SETTINGS.detail, sections: [] }],
      ['detail', { ...SETTINGS.detail, sections: [{ fields: [] }] }],
      ['form', { ...SETTINGS.form, sections: [{ fields: [A] }, { fields: [] }] }],
      ['board', { ...SETTINGS.board, cardFieldIds: [] }],
      ['tabs', { ...SETTINGS.tabs, tabs: [] }],
    ];
    for (const [type, settings] of none) {
      expect(listOf(type).read(settings), JSON.stringify(settings)).toBeNull();
      expect(listOf(type).put(settings, [[A]])).toBe(settings);
    }
    // The cards of a board stay its own with a saved view (`boardWithView`).
    expect(listOf('board').read({ ...SETTINGS.board, viewId: newId() })).toEqual([[B, A]]);
  });

  it('lists 8: damaged settings, an id twice, __proto__ and constructor never throw', () => {
    const shapes: unknown[] = [undefined, null, 0, 'text', true, [], [A], {}, { [A]: A }];
    const members = [...shapes, [null], [A, 1], [[A]], [{}], [{ id: 1 }], [{ field: null }]];
    const twice: Record<keyof typeof SETTINGS, unknown[]> = {
      list: [{ columns: [{ field: A }, { field: A, total: 'sum' }] }],
      detail: [
        { sections: [{ fields: [A, A] }] },
        { sections: [{ fields: [A] }, { fields: [A] }] },
      ],
      form: [{ sections: [{ fields: [A, A] }] }, { sections: [{ fields: [A] }, { fields: [A] }] }],
      board: [{ cardFieldIds: [A, A] }],
      tabs: [{ tabs: [{ id: 'one' }, { id: 'one', label: {} }] }],
    };
    for (const type of TYPES) {
      const { list, read, put } = listOf(type);
      const isSection = list === 'fields';
      const damaged = [
        ...shapes,
        ...members
          // `[<id>]` is the right shape for the cards of a board, and for them alone.
          .filter((m) => !(type === 'board' && Array.isArray(m) && m.length === 1 && m[0] === A))
          .map((m) => ({ [isSection ? 'sections' : list]: m })),
        ...(isSection
          ? members
              .filter((m) => !(Array.isArray(m) && m.length === 1 && m[0] === A))
              .map((m) => ({ sections: [{ fields: [B] }, { fields: m }] }))
          : []),
        ...twice[type],
      ];
      for (const settings of damaged) {
        expect(read(settings), `${type}: ${JSON.stringify(settings)}`).toBeNull();
        expect(put(settings, [[B]])).toBe(settings);
      }
      // As many groups as were read, or nothing is changed.
      expect(put(SETTINGS[type], [])).toBe(SETTINGS[type]);
      expect(put(SETTINGS[type], [[A], [B], [C], [D]])).toBe(SETTINGS[type]);
    }

    const odd = ['constructor', '__proto__', 'toString'];
    const parsed = JSON.parse(
      '{"columns":[{"field":"constructor"},{"field":"__proto__"},{"field":"toString"}],"__proto__":{"viewId":"x"}}',
    );
    expect(listOf('list').read(parsed)).toEqual([odd]);
    const turned = listOf('list').put(parsed, [[...odd].reverse()]);
    expect(listOf('list').read(turned)).toEqual([[...odd].reverse()]);
    expect(Object.hasOwn(turned as object, '__proto__')).toBe(true);
    const sections = { sections: [{ fields: odd }] };
    expect(listOf('form').put(sections, [['__proto__']])).toStrictEqual({
      sections: [{ fields: ['__proto__'] }],
    });
    // Any text is an id, the empty one too: what a field's name may be is for the block's schema.
    expect(listOf('list').read({ columns: [{ field: '' }, { field: ' ' }] })).toEqual([['', ' ']]);
    expect(listOf('form').put({ sections: [{ fields: [A, ''] }] }, [['', A]])).toStrictEqual({
      sections: [{ fields: ['', A] }],
    });
    // A member that is not the settings' own is none.
    expect(
      listOf('list').read(JSON.parse(`{"__proto__":{"columns":[{"field":"${A}"}]}}`)),
    ).toBeNull();
    expect(listOf('list').read(Object.create(SETTINGS.list))).toBeNull();
    for (const type of odd) expect(Object.hasOwn(PERSONAL_LISTS, type)).toBe(false);
  });

  it('lists 9: nothing is changed in place, neither the settings nor the groups', () => {
    const before = JSON.stringify(SETTINGS);
    for (const type of TYPES) {
      const { read, put } = listOf(type);
      const first = read(SETTINGS[type]) as string[][];
      const groups = deepFreeze(first.map((ids) => [...ids].reverse()));
      const result = put(SETTINGS[type], groups) as object;
      expect(result).not.toBe(SETTINGS[type]);
      expect(read(result)).toEqual(groups);
      // What was handed out is the caller's own: writing into it reaches no settings.
      for (const ids of first) ids.length = 0;
      expect(read(SETTINGS[type])?.flat().length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(SETTINGS)).toBe(before);
    expect(Object.isFrozen(PERSONAL_LISTS)).toBe(true);
  });
});

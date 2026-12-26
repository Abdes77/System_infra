// `screenPage`: the paper form of a screen, block by block. Pure: no database.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { todayIn } from '../../src/print/build.ts';
import { type ScreenPageOptions, type ScreenTree, screenPage } from '../../src/share/page.ts';
import { screenBlock as block, screenTree } from './support.ts';

const TYPE = newId();
const [F1, F2, F3, F4, F5] = [newId(), newId(), newId(), newId(), newId()];
/** An amount and a date of `TYPE` that a sender may not see. */
const [MONEY, END] = [newId(), newId()];
/** `TYPE` as a sender sees it. */
const typeOf = (fields: Record<string, string>): ResolvedRecordType[] => [
  {
    id: TYPE,
    fields: Object.entries(fields).map(([id, type]) => ({ id, type })),
  } as unknown as ResolvedRecordType,
];
const SEEN = {
  ...{ [F1]: 'date', [F2]: 'date', [F3]: 'text', [F4]: 'dateTime', [F5]: 'choice' },
  ...{ [MONEY]: 'money', [END]: 'dateTime' },
};
/** What a copy made on 14 May 2026, a Thursday, is given beside its title. */
const GIVEN: Omit<ScreenPageOptions, 'title'> = {
  lang: 'en',
  today: '2026-05-14',
  timeZone: 'UTC',
  recordTypes: typeOf(SEEN),
  converts: false,
};
const filter = { v: 1, root: { op: 'eq', left: { field: F1 }, right: { value: 'a' } } };
const userFilter = { v: 1, root: { op: 'eq', left: { field: F2 }, right: { var: 'user.id' } } };

const freeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const v of Object.values(value)) freeze(v);
  }
  return value;
};

/** The paper blocks under the root, without the screen's own root text. */
function paper(blocks: BlockNode[], more: Partial<ScreenPageOptions> = {}) {
  const made = screenPage(screenTree(blocks), { title: 'Sent', ...GIVEN, ...more });
  const children = made.page.root.children ?? [];
  const exportNode = children[0]?.type === 'report.export' ? children[0] : undefined;
  // Then the screen's own root text, then what is under it.
  const all = children.slice(exportNode ? 2 : 1);
  return { ...made, blocks: all, exportNode };
}
const types = (nodes: BlockNode[]) => nodes.map((n) => n.type);
const set = (nodes: BlockNode[], at: number) => nodes[at]?.settings as Record<string, unknown>;
const json = (v: unknown) => JSON.stringify(v);
const NOT_PART = (type: string) => ({
  text: { en: `A part of the screen is not in this copy: ${type}` },
  style: 'muted',
});
const fields = (n: number) => Array.from({ length: n }, () => newId());
const columns = (ids: string[]) => ids.map((field) => ({ field }));
const cmp = (op: string, field: string, value: string) => ({
  op,
  left: { field },
  right: { value },
});
const muted = (text: string) => ({ text: { en: text }, style: 'muted' });
const MAY = muted('Entries from May 1, 2026 to May 31, 2026');
/** The blocks of a calendar of one source. */
const calendar = (source: object, settings: object = {}, more: Partial<ScreenPageOptions> = {}) =>
  paper([block('calendar', { sources: [{ typeId: TYPE, ...source }], ...settings })], more);
/** The conditions of the filter of the last list. */
const conditions = ({ blocks }: { blocks: BlockNode[] }) =>
  (set(blocks, blocks.length - 1).filter as { root: { op: string; args: unknown[] } }).root;
/** The line of the period, and the days its filter reads. */
const week = (settings: object, more: Partial<ScreenPageOptions> = {}) => {
  const made = calendar({ startFieldId: F1 }, { view: 'week', ...settings }, more);
  const days = conditions(made).args.map((c) => (c as { right: { value: string } }).right.value);
  return [(set(made.blocks, 0).text as { en: string }).en, ...days];
};

describe('screen to page', () => {
  it('a figure is a screen.figure with the same settings', () => {
    const settings = {
      typeId: TYPE,
      filter,
      measure: { fn: 'sum', field: F1 },
      label: { en: 'Pipeline' },
      format: 'compact',
    };
    const { blocks, notPart } = paper([block('figure', settings)]);
    expect(types(blocks)).toEqual(['screen.figure']);
    expect(set(blocks, 0)).toEqual(settings);
    expect(notPart).toEqual([]);
  });

  it('a chart is a screen.chart whose title is the label', () => {
    const { blocks } = paper([
      block('chart', {
        typeId: TYPE,
        filter,
        groupBy: { field: F1, period: 'month' },
        measure: { fn: 'count' },
        label: { en: 'By month' },
      }),
    ]);
    expect(types(blocks)).toEqual(['screen.chart']);
    expect(set(blocks, 0)).toEqual({
      typeId: TYPE,
      filter,
      groupBy: { field: F1, period: 'month' },
      measure: { fn: 'count' },
      kind: 'bar',
      title: { en: 'By month' },
    });
  });

  it('a list is a report.list with its columns, filter and sort', () => {
    const { blocks, exportNode } = paper([
      block('list', {
        typeId: TYPE,
        columns: columns([F1, F2]),
        filter,
        sort: [{ field: F1, dir: 'desc' }],
        pageSize: 25,
        userFilter: true,
      }),
    ]);
    expect(types(blocks)).toEqual(['report.list']);
    expect(set(blocks, 0)).toEqual({
      typeId: TYPE,
      columns: [F1, F2],
      filter,
      sort: [{ field: F1, dir: 'desc' }],
    });
    expect(exportNode).toBeUndefined();
  });

  it('a column total is a figure after the list, with the list filter', () => {
    const { blocks } = paper([
      block('list', {
        typeId: TYPE,
        columns: [{ field: F1 }, { field: F2, total: 'sum' }, { field: F3, total: 'count' }],
        filter,
        sort: [],
      }),
    ]);
    expect(types(blocks)).toEqual(['report.list', 'screen.figure', 'screen.figure']);
    expect(set(blocks, 0)).not.toHaveProperty('sort');
    expect(set(blocks, 1)).toEqual({ typeId: TYPE, measure: { fn: 'sum', field: F2 }, filter });
    expect(set(blocks, 2)).toEqual({ typeId: TYPE, measure: { fn: 'count' }, filter });
  });

  it('a board is a list of its fields, once each, sorted by the column field', () => {
    const { blocks } = paper([
      block('board', {
        typeId: TYPE,
        columnFieldId: F1,
        titleFieldId: F2,
        cardFieldIds: [F3, F2],
        sumFieldId: F4,
        filter,
      }),
    ]);
    expect(types(blocks)).toEqual(['report.list']);
    expect(set(blocks, 0)).toEqual({
      typeId: TYPE,
      columns: [F1, F2, F3, F4],
      filter,
      sort: [{ field: F1, dir: 'asc' }],
    });
  });

  it('a calendar is its label, its period and a list for each source', () => {
    const { blocks } = paper([
      block('calendar', {
        label: { en: 'Dates' },
        sources: [
          { typeId: TYPE, startFieldId: F1, endFieldId: F2, titleFieldId: F3, filter },
          { typeId: TYPE, startFieldId: F4, colorFieldId: F5 },
        ],
      }),
    ]);
    expect(types(blocks)).toEqual(['screen.text', 'screen.text', 'report.list', 'report.list']);
    expect(set(blocks, 0)).toEqual({ text: { en: 'Dates' }, style: 'heading' });
    expect(set(blocks, 1)).toEqual(MAY);
    // An entry that starts before the end of the period, and starts or ends in it or later.
    const reaches = {
      op: 'or',
      args: [cmp('gte', F1, '2026-05-01'), cmp('gte', F2, '2026-05-01')],
    };
    expect(set(blocks, 2)).toEqual({
      typeId: TYPE,
      columns: [F1, F2, F3],
      filter: {
        v: 1,
        root: { op: 'and', args: [filter.root, cmp('lt', F1, '2026-06-01'), reaches] },
      },
      sort: [{ field: F1, dir: 'asc' }],
    });
    expect(set(blocks, 3)).toEqual({
      typeId: TYPE,
      columns: [F4, F5],
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            cmp('gte', F4, '2026-05-01T00:00:00.000Z'),
            cmp('lt', F4, '2026-06-01T00:00:00.000Z'),
          ],
        },
      },
      sort: [{ field: F4, dir: 'asc' }],
    });
  });

  it('a calendar of a month or an agenda, or of a view nobody knows, holds the month of today', () => {
    for (const view of ['month', 'agenda', undefined, 'year', 5]) {
      const made = calendar({ startFieldId: F1 }, { view });
      expect(types(made.blocks), String(view)).toEqual(['screen.text', 'report.list']);
      expect(set(made.blocks, 0)).toEqual(MAY);
      expect(conditions(made).args).toEqual([
        cmp('gte', F1, '2026-05-01'),
        cmp('lt', F1, '2026-06-01'),
      ]);
      expect(made.notPart).toEqual([]);
    }
  });

  it('a calendar of a week holds the week of today, from Monday or from Sunday', () => {
    const monday = ['Entries from May 11, 2026 to May 17, 2026', '2026-05-11', '2026-05-18'];
    const sunday = ['Entries from May 10, 2026 to May 16, 2026', '2026-05-10', '2026-05-17'];
    expect(week({ weekStart: 'monday' })).toEqual(monday);
    expect(week({ weekStart: 'sunday' })).toEqual(sunday);
    // On the first and on the last day of the week, and over the end of a year.
    expect(week({ weekStart: 'monday' }, { today: '2026-05-11' })).toEqual(monday);
    expect(week({ weekStart: 'monday' }, { today: '2026-05-17' })).toEqual(monday);
    expect(week({ weekStart: 'sunday' }, { today: '2026-05-17' }).slice(1)).toEqual([
      ...['2026-05-17', '2026-05-24'],
    ]);
    expect(week({ weekStart: 'monday' }, { today: '2027-01-01' }).slice(1)).toEqual([
      ...['2026-12-28', '2027-01-04'],
    ]);
  });

  it('a week starts by the language of the share, else on Monday', () => {
    const first = (lang: string, more: object = {}) => week(more, { lang })[1];
    expect(first('en-US')).toBe('2026-05-10');
    expect(first('sv')).toBe('2026-05-11');
    expect(first('ar-EG')).toBe('2026-05-09');
    expect(first('sv', { weekStart: 'locale' })).toBe('2026-05-11');
    expect(first('not a tag')).toBe('2026-05-11');
    // The dates of the line are written in that language.
    expect(week({}, { lang: 'sv' })[0]).toBe('Entries from 11 maj 2026 to 17 maj 2026');
  });

  it('half past midnight on the first of a month in Stockholm belongs to that month', () => {
    const timeZone = 'Europe/Stockholm';
    const today = todayIn(new Date('2026-04-30T22:30:00.000Z'), timeZone);
    const made = calendar({ startFieldId: F4 }, {}, { timeZone, today });
    expect(set(made.blocks, 0)).toEqual(MAY);
    // Midnight there, in summer time.
    expect(conditions(made).args).toEqual([
      cmp('gte', F4, '2026-04-30T22:00:00.000Z'),
      cmp('lt', F4, '2026-05-31T22:00:00.000Z'),
    ]);
  });

  it('an end field the sender does not see, or of another type, is not in the filter', () => {
    const source = { startFieldId: F4, endFieldId: END };
    const own = [
      cmp('gte', F4, '2026-05-01T00:00:00.000Z'),
      cmp('lt', F4, '2026-06-01T00:00:00.000Z'),
    ];
    expect(json(conditions(calendar(source)))).toContain(END);
    const { [END]: _, ...less } = SEEN;
    const unseen = calendar(source, {}, { recordTypes: typeOf(less) });
    expect(conditions(unseen).args).toEqual(own);
    expect(set(unseen.blocks, 1).columns).toEqual([F4, END]);
    expect(conditions(calendar({ startFieldId: F4, endFieldId: F2 })).args).toEqual(own);
  });

  it('a calendar whose filter has a wrong form is left out and counted, on a known type too', () => {
    for (const wrong of [null, 'all', [], { v: 2, root: {} }, { v: 1 }]) {
      const { blocks, notPart } = paper([
        block('calendar', {
          label: { en: 'Dates' },
          sources: [
            { typeId: TYPE, startFieldId: F1 },
            { typeId: TYPE, startFieldId: F1, filter: wrong },
          ],
        }),
      ]);
      expect(
        blocks.map((b) => b.settings),
        json(wrong),
      ).toEqual([NOT_PART('calendar')]);
      expect(notPart).toEqual(['calendar']);
    }
  });

  it('a source without a date the sender sees prints as it is, above the line of the period', () => {
    const other = { typeId: newId(), startFieldId: F1, filter };
    const { blocks } = paper([
      block('calendar', {
        label: { en: 'Dates' },
        sources: [{ typeId: TYPE, startFieldId: F1 }, other],
      }),
    ]);
    expect(types(blocks)).toEqual(['screen.text', 'report.list', 'screen.text', 'report.list']);
    expect(set(blocks, 1)).toMatchObject({ typeId: other.typeId, filter });
    expect(set(blocks, 2)).toEqual(MAY);
    expect(set(blocks, 3).typeId).toBe(TYPE);
    // None is bounded: no line.
    for (const startFieldId of [F3, newId()]) {
      const made = calendar({ startFieldId, filter });
      expect(types(made.blocks)).toEqual(['report.list']);
      expect(set(made.blocks, 0).filter).toEqual(filter);
    }
  });

  it('a detail with two sections is a list of that record for each', () => {
    const id = newId();
    const many = fields(25);
    const { blocks, exportNode } = paper([
      block('detail', {
        typeId: TYPE,
        recordId: { value: id },
        sections: [{ title: { en: 'First' }, fields: [F1, F2] }, { fields: many }],
      }),
    ]);
    expect(types(blocks)).toEqual(['report.list', 'report.list', 'report.list']);
    const only = { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { value: id } } };
    expect(set(blocks, 0)).toEqual({
      typeId: TYPE,
      columns: [F1, F2],
      filter: only,
      title: { en: 'First' },
    });
    expect(set(blocks, 1).columns).toEqual(many.slice(0, 20));
    expect(set(blocks, 2).columns).toEqual(many.slice(20));
    expect(exportNode).toBeDefined();
  });

  it('a detail of a page variable is not part', () => {
    const { blocks, notPart } = paper([
      block('detail', { typeId: TYPE, recordId: { var: 'page.id' }, sections: [{ fields: [F1] }] }),
    ]);
    expect(types(blocks)).toEqual(['screen.text']);
    expect(set(blocks, 0)).toEqual(NOT_PART('detail'));
    expect(notPart).toEqual(['detail']);
  });

  it('a text is a screen.text with the same words', () => {
    const { blocks } = paper([block('text', { text: { en: '**Hi**', fr: 'Salut' } })]);
    expect(types(blocks)).toEqual(['screen.text']);
    expect(set(blocks, 0)).toEqual({ text: { en: '**Hi**', fr: 'Salut' } });
  });

  it('tabs are each a heading and then their content, nested ones too', () => {
    const inner = block(
      'tabs',
      { tabs: [{ id: 'x', label: { en: 'Inner' } }], variable: 'b' },
      { slots: { x: [block('text', { text: { en: 'deep' } })] } },
    );
    const { blocks, notPart } = paper([
      block(
        'tabs',
        {
          tabs: [
            { id: 'a', label: { en: 'One' } },
            { id: 'b', label: { en: 'Two' } },
          ],
          variable: 'tab',
        },
        {
          slots: {
            b: [block('text', { text: { en: 'second' } })],
            a: [inner, block('text', { text: { en: 'first' } })],
          },
        },
      ),
    ]);
    expect(blocks.map((b) => (b.settings as { text: { en: string } }).text.en)).toEqual([
      'One',
      'Inner',
      'deep',
      'first',
      'Two',
      'second',
    ]);
    expect(notPart).toEqual([]);
  });

  it('tabs that repeat an id do not fit: one part not in the copy, the content printed once', () => {
    let deep = block('text', { text: { en: 'deep' } });
    for (let i = 0; i < 5; i += 1) {
      const tabs = Array.from({ length: 20 }, () => ({ id: 'a', label: { en: 'A' } }));
      deep = block('tabs', { tabs, variable: 'v' }, { slots: { a: [deep] } });
    }
    const { blocks, notPart } = paper([deep]);
    expect(notPart).toEqual(['tabs', 'tabs', 'tabs', 'tabs', 'tabs']);
    expect(blocks).toHaveLength(6);
    expect(set(blocks, 5)).toEqual({ text: { en: 'deep' } });
  });

  it('keeps document order, a block before its children', () => {
    const child = (t: string, inside: BlockNode[] = []) =>
      block('text', { text: { en: t } }, { children: inside });
    const { blocks } = paper([child('a', [child('b', [child('c')]), child('d')]), child('e')]);
    expect(blocks.map((b) => (b.settings as { text: { en: string } }).text.en)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('an unknown type says so and keeps what is inside it', () => {
    const { blocks, notPart } = paper([
      block('button', {}, { children: [block('text', { text: { en: 'in' } })] }),
      block('mystery', {}, { slots: { s: [block('text', { text: { en: 'slot' } })] } }),
    ]);
    expect(types(blocks)).toEqual(['screen.text', 'screen.text', 'screen.text', 'screen.text']);
    expect(set(blocks, 0)).toEqual(NOT_PART('button'));
    expect(set(blocks, 3)).toEqual({ text: { en: 'slot' } });
    expect(notPart).toEqual(['button', 'mystery']);
  });

  it('21 columns: the first 20 and one part not in the copy', () => {
    const ids = fields(21);
    const { blocks, notPart } = paper([block('list', { typeId: TYPE, columns: columns(ids) })]);
    expect(types(blocks)).toEqual(['report.list', 'screen.text']);
    expect(set(blocks, 0).columns).toEqual(ids.slice(0, 20));
    expect(set(blocks, 1)).toEqual(NOT_PART('list'));
    expect(notPart).toEqual(['list']);
  });

  it('30 columns are still one part, and totals past the 20th are not made', () => {
    const cols = columns(fields(30)).map((c, i) => (i === 25 ? { ...c, total: 'sum' } : c));
    const { blocks, notPart } = paper([block('list', { typeId: TYPE, columns: cols })]);
    expect(types(blocks)).toEqual(['report.list', 'screen.text']);
    expect(notPart).toEqual(['list']);
  });

  it('is landscape only for a list of more than 6 columns', () => {
    const six = paper([block('list', { typeId: TYPE, columns: columns(fields(6)) })]);
    expect(six.exportNode).toBeUndefined();
    const seven = paper([block('list', { typeId: TYPE, columns: columns(fields(7)) })]);
    expect(seven.exportNode?.settings).toEqual({ formats: ['pdf'], orientation: 'landscape' });
  });

  it('never throws for settings of the wrong form', () => {
    const wrong: unknown[] = [null, 'text', 5, [], {}, { typeId: 'no', columns: 'x', tabs: 1 }];
    const kinds = ['figure', 'chart', 'list', 'board', 'calendar', 'detail', 'text', 'tabs'];
    for (const type of kinds) {
      for (const settings of wrong) {
        const { blocks, notPart } = paper([block(type, settings)]);
        expect(notPart, `${type} ${json(settings)}`).toEqual([type]);
        expect(blocks).toHaveLength(1);
      }
    }
  });

  it('leaves a whole block out when its filter or measure does not fit, never dropping them', () => {
    const { blocks, notPart } = paper([
      block('list', { typeId: TYPE, columns: columns([F1]), filter: 'all' }),
      block('figure', { typeId: TYPE, measure: { fn: 'sum' } }),
      block('calendar', {
        sources: [{ typeId: TYPE, startFieldId: F1, filter: null }],
      }),
    ]);
    expect(types(blocks)).toEqual(['screen.text', 'screen.text', 'screen.text']);
    expect(notPart).toEqual(['list', 'figure', 'calendar']);
  });

  it('loses and changes no filter', () => {
    const complex = {
      v: 1,
      root: { op: 'and', args: [filter.root, userFilter.root, { op: 'not', arg: filter.root }] },
    };
    const { blocks } = paper([
      block('figure', { typeId: TYPE, filter: complex, measure: { fn: 'count' } }),
      block('chart', {
        typeId: TYPE,
        filter: userFilter,
        groupBy: { field: F1 },
        measure: { fn: 'count' },
      }),
      block('list', { typeId: TYPE, columns: [{ field: F1, total: 'count' }], filter: complex }),
      block('board', { typeId: TYPE, columnFieldId: F1, titleFieldId: F2, filter: userFilter }),
      block('calendar', { sources: [{ typeId: TYPE, startFieldId: F1, filter: complex }] }),
    ]);
    expect(blocks).toHaveLength(7);
    expect(blocks.slice(0, 5).map((b) => json((b.settings as { filter: unknown }).filter))).toEqual(
      [complex, userFilter, complex, complex, userFilter].map(json),
    );
    // The filter of the calendar stands whole in an `and` with the period.
    expect(set(blocks, 5)).toEqual(MAY);
    const { root } = set(blocks, 6).filter as typeof complex;
    expect(root.op).toBe('and');
    expect(json(root.args[0])).toBe(json(complex.root));
    expect(root.args).toHaveLength(3);
  });

  // ---------- amounts the screen converts ----------

  const OWN_CURRENCIES = muted(
    'Amounts in this copy stand in their own currencies. Where the screen shows an amount converted into another currency, this copy does not.',
  );
  const sum = { fn: 'sum', field: MONEY };
  type Of = (more?: { field?: string; convertMoney?: unknown }) => BlockNode;
  /** Every block with the setting, over a field, by default with the switch on. */
  const converting: Record<string, Of> = {
    figure: ({ field = MONEY, ...more } = {}) =>
      block('figure', { typeId: TYPE, measure: { fn: 'avg', field }, convertMoney: true, ...more }),
    chart: ({ field = MONEY, ...more } = {}) =>
      block('chart', {
        ...{ typeId: TYPE, groupBy: { field: F5 }, measure: { fn: 'sum', field } },
        ...{ convertMoney: true, ...more },
      }),
    list: ({ field = MONEY, ...more } = {}) =>
      block('list', {
        ...{ typeId: TYPE, columns: [{ field: F3 }, { field, total: 'sum' }] },
        ...{ convertMoney: true, ...more },
      }),
    board: ({ field = MONEY, ...more } = {}) =>
      block('board', {
        ...{ typeId: TYPE, columnFieldId: F5, titleFieldId: F3, sumFieldId: field },
        ...{ convertMoney: true, ...more },
      }),
  };
  const detail = (field: string) =>
    block('detail', {
      typeId: TYPE,
      recordId: { value: newId() },
      sections: [{ fields: [F3] }, { fields: [F1, field] }],
    });
  /** How often the line of the currencies stands in the copy, and that it ends it. */
  const lineIn = (blocks: BlockNode[], more: Partial<ScreenPageOptions> = {}): number => {
    const made = paper(blocks, { converts: true, ...more }).blocks.map((b) => json(b.settings));
    const count = made.filter((s) => s === json(OWN_CURRENCIES)).length;
    if (count > 0) expect(made.at(-1)).toBe(json(OWN_CURRENCIES));
    return count;
  };

  it('says once that amounts are not converted where the screen converts them', () => {
    for (const [type, of] of Object.entries(converting)) expect(lineIn([of()]), type).toBe(1);
    expect(lineIn([detail(MONEY)])).toBe(1);
    const all = [...Object.values(converting).map((of) => of()), detail(MONEY)];
    expect(lineIn(all)).toBe(1);
    const tabs = block(
      'tabs',
      { tabs: [{ id: 'a', label: { en: 'A' } }], variable: 't' },
      { slots: { a: [detail(MONEY)] } },
    );
    expect(lineIn([tabs])).toBe(1);
    // Beside the line on records that may not be exported, which stays the last one.
    const { blocks } = paper(all, { converts: true, exportOnly: true });
    expect(blocks.at(-2)?.settings).toEqual(OWN_CURRENCIES);
    expect(json(blocks.at(-1)?.settings)).toContain('may not export');
  });

  it('has no such line where the screen converts nothing', () => {
    for (const [type, of] of Object.entries(converting)) {
      expect(lineIn([of()], { converts: false }), `${type} without the feature`).toBe(0);
      expect(lineIn([of({ convertMoney: undefined })]), `${type} without the setting`).toBe(0);
      expect(lineIn([of({ convertMoney: false })]), `${type} off`).toBe(0);
      expect(lineIn([of({ field: F1 })]), `${type} of no money`).toBe(0);
    }
    expect(lineIn([detail(MONEY)], { converts: false })).toBe(0);
    expect(lineIn([detail(F2)])).toBe(0);
    const count = { fn: 'count', field: MONEY };
    const base = { typeId: TYPE, convertMoney: true };
    expect(
      lineIn([
        block('figure', { ...base, measure: count }),
        block('chart', { ...base, groupBy: { field: F5 }, measure: count }),
        block('list', { ...base, columns: [{ field: MONEY, total: 'count' }, { field: F3 }] }),
        block('list', { ...base, columns: [{ field: MONEY }] }),
        block('board', { ...base, columnFieldId: F5, titleFieldId: MONEY }),
      ]),
    ).toBe(0);
  });

  it('has no such line for a field the sender does not see or a block left out whole', () => {
    const { [MONEY]: _, ...less } = SEEN;
    const recordTypes = typeOf(less);
    for (const [type, of] of Object.entries(converting)) {
      expect(lineIn([of()], { recordTypes }), type).toBe(0);
    }
    expect(lineIn([detail(MONEY)], { recordTypes })).toBe(0);
    const unfit = { typeId: TYPE, measure: sum, convertMoney: true, filter: null };
    expect(lineIn([block('figure', unfit)])).toBe(0);
    expect(lineIn([block('chart', { ...unfit, groupBy: { field: F5 } })])).toBe(0);
  });

  it('leaves a block as it is whatever stands in `convertMoney`', () => {
    const plain = (of: Of, convertMoney: unknown) => {
      const { blocks, notPart } = paper([of({ convertMoney })], { converts: true });
      expect(notPart).toEqual([]);
      return blocks.map((b) => [b.type, b.settings]);
    };
    for (const [type, of] of Object.entries(converting)) {
      for (const wrong of [null, 'yes', 1, {}, []]) {
        expect(plain(of, wrong), `${type} ${json(wrong)}`).toEqual(plain(of, undefined));
      }
    }
  });

  it('keeps the condition of a block around it and what is inside', () => {
    const visibleWhen = userFilter as unknown as NonNullable<BlockNode['visibleWhen']>;
    const { blocks } = paper([
      block(
        'text',
        { text: { en: 'mine' } },
        { visibleWhen, children: [block('text', { text: { en: 'inside' } })] },
      ),
    ]);
    expect(types(blocks)).toEqual(['stack']);
    expect(blocks[0]?.visibleWhen).toEqual(userFilter);
    expect(types(blocks[0]?.children ?? [])).toEqual(['screen.text', 'screen.text']);
  });

  it('has the given title, never the screen title, new ids, and leaves the input unchanged', () => {
    const screen: ScreenTree = screenTree(
      [
        block('list', { typeId: TYPE, columns: columns([F1]), filter }),
        block('button', {}),
        block(
          'tabs',
          { tabs: [{ id: 'a', label: { en: 'A' } }], variable: 't' },
          { slots: { a: [block('figure', { typeId: TYPE, measure: { fn: 'count' } })] } },
        ),
      ],
      'Never printed',
    );
    const copy = structuredClone(screen);
    freeze(screen);
    const { page } = screenPage(screen, { title: 'Typed when sharing', ...GIVEN });
    expect(page.title).toEqual({ en: 'Typed when sharing' });
    expect(json(page)).not.toContain('Never printed');
    expect(screen).toEqual(copy);
    const ids: string[] = [];
    const walk = (n: BlockNode): void => {
      ids.push(n.id);
      n.children?.forEach(walk);
    };
    walk(page.root);
    expect(new Set(ids).size).toBe(ids.length);
    expect(json(screen)).not.toContain(ids[1] as string);
  });
});

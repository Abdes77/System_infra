// `screenPage`: the paper form of a screen, block by block. Pure: no database.
import type { BlockNode } from '@erp/config';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { type ScreenTree, screenPage } from '../../src/share/page.ts';
import { screenBlock as block, screenTree } from './support.ts';

const TYPE = newId();
const [F1, F2, F3, F4, F5] = [newId(), newId(), newId(), newId(), newId()];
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
function paper(blocks: BlockNode[], lang = 'en') {
  const made = screenPage(screenTree(blocks), { title: 'Sent', lang });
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

  it('a chart is a report.chart whose title is the label', () => {
    const { blocks } = paper([
      block('chart', {
        typeId: TYPE,
        filter,
        groupBy: { field: F1, period: 'month' },
        measure: { fn: 'count' },
        label: { en: 'By month' },
      }),
    ]);
    expect(types(blocks)).toEqual(['report.chart']);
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

  it('a calendar is its label and a list for each source', () => {
    const { blocks } = paper([
      block('calendar', {
        label: { en: 'Dates' },
        sources: [
          { typeId: TYPE, startFieldId: F1, endFieldId: F2, titleFieldId: F3, filter },
          { typeId: TYPE, startFieldId: F4, colorFieldId: F5 },
        ],
      }),
    ]);
    expect(types(blocks)).toEqual(['screen.text', 'report.list', 'report.list']);
    expect(set(blocks, 0)).toEqual({ text: { en: 'Dates' }, style: 'heading' });
    expect(set(blocks, 1)).toEqual({
      typeId: TYPE,
      columns: [F1, F2, F3],
      filter,
      sort: [{ field: F1, dir: 'asc' }],
    });
    expect(set(blocks, 2)).toEqual({
      typeId: TYPE,
      columns: [F4, F5],
      sort: [{ field: F4, dir: 'asc' }],
    });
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
    expect(blocks.map((b) => json((b.settings as { filter: unknown }).filter))).toEqual(
      [complex, userFilter, complex, complex, userFilter, complex].map(json),
    );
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
    const { page } = screenPage(screen, { title: 'Typed when sharing', lang: 'en' });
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

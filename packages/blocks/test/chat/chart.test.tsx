// The chart of an answer (step TUI16S07): totals of the server, drawn, and the same figures in a
// visible table; a field the person does not have is never asked for and never named.
import type { ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskPart,
  type BlockRuntime,
  BlockRuntimeContext,
  type TotalsGroupState,
  type TotalsQuery,
  type TotalsState,
} from '../../src';
import { AnswerParts } from '../../src/blocks/chat/AnswerParts.tsx';
import {
  askedQuery,
  type ChartFields,
  chartFields,
  chartFigures,
  type FigureTexts,
} from '../../src/blocks/chat/parts/chart-figures.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, itemType, PRICE, QTY, SECRET, STATUS, TYPE } from '../list/helpers.tsx';

/** How often the chart library was loaded: the factory runs at the first import only. */
const library = vi.hoisted(() => ({ loads: 0 }));
vi.mock('recharts', async (original) => {
  library.loads += 1;
  return await original();
});

let page: Mounted;
beforeEach(() => {
  page = mount();
});
afterEach(() => {
  page.unmount();
});

const texts: FigureTexts = {
  count: 'Count',
  sum: (field) => `Sum of ${field}`,
  avg: (field) => `Average of ${field}`,
  system: (ref) => ref,
  quarter: (q, year) => `Q${q} ${year}`,
  atLeast: (n) => `At least ${n}`,
  none: '—',
  notAvailable: 'Not available',
};

type ChartPart = Extract<AskPart, { kind: 'chart' }>;

interface Fake {
  runtime: BlockRuntime;
  asked: TotalsQuery[];
  state: TotalsState;
}

interface Options extends Partial<TotalsState> {
  type?: ResolvedRecordType;
  labels?: Record<string, string>;
}

function fake({ type, labels = {}, ...state }: Options = {}): Fake {
  const unused = (): never => {
    throw new Error('not used by this test');
  };
  const out: Fake = {
    asked: [],
    state: { status: 'success', groups: [], truncated: false, error: null, ...state },
    runtime: {
      features: ['core', 'ai.chat'],
      recordTypes: [type ?? itemType()],
      useRecords: unused,
      useRecord: unused,
      useTotals(query) {
        out.asked.push(query as TotalsQuery);
        return out.state;
      },
      useLabels: (_typeId, ids) => ({
        status: 'success',
        labels: Object.fromEntries(
          ids.flatMap((id) => (labels[id] ? [[id, labels[id] as string]] : [])),
        ),
      }),
      useAction: unused,
      usePageScope: unused,
    },
  };
  return out;
}

const count: TotalsQuery = {
  typeId: TYPE,
  groupBy: { field: STATUS },
  measures: [{ fn: 'count' }],
};
const part = (query: ChartPart['query'] = count, chart: ChartPart['chart'] = 'bar'): ChartPart => ({
  kind: 'chart',
  typeId: TYPE,
  query,
  chart,
});
const groups = (...list: [TotalsGroupState['key'], ...TotalsGroupState['values']][]) =>
  list.map(([key, ...values]) => ({ key, values }));
const two = groups(['open', 12], ['closed', 345]);

async function show(parts: AskPart[], f: Fake) {
  await page.render(
    <BlockRuntimeContext.Provider value={f.runtime}>
      <AnswerParts
        message={{
          key: 'm',
          seq: 2,
          role: 'assistant',
          parts,
          stopped: 'done',
          withheld: false,
        }}
        question="q"
        decisions={null}
      />
    </BlockRuntimeContext.Provider>,
  );
  if (parts.some((p) => p.kind === 'chart')) {
    // The part is loaded when it is first drawn. One `act` per try: inside one that waits, React
    // holds the commit back.
    const until = Date.now() + 25_000;
    while (!page.host.querySelector('[data-slot="answer-chart"]') && Date.now() < until) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
    }
  }
  return f;
}

/** What a screen reader says by itself; the block has one such region, and it is not here. */
const LIVE = '[role="status"], [role="alert"], [aria-live]';
const root = () => page.host.querySelector('[data-slot="answer-chart"]') as HTMLElement;
const drawing = () => root().querySelector('[data-slot="chart-drawing"]');
const headers = () => [...root().querySelectorAll('thead th')].map((h) => h.textContent);
const rows = () =>
  [...root().querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent));
const caption = () => root().querySelector('caption')?.textContent;
const button = (name: string) =>
  [...root().querySelectorAll('button')].find((b) => b.textContent === name);

// The chart library is loaded inside a test here; beside the whole suite that takes longer than the
// default of one test.
describe('a chart in an answer', { timeout: 30_000 }, () => {
  // The first test of the file: nothing above it may have loaded the library.
  it('loads the chart library with the first chart only', async () => {
    await show([{ kind: 'text', text: 'No chart here.' }], fake());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(library.loads).toBe(0);
    await show([part()], fake({ groups: two }));
    expect(drawing()).not.toBeNull();
    expect(library.loads).toBe(1);
  });

  it('the figures stand as a visible table', async () => {
    const f = await show([part()], fake({ groups: two }));
    expect(f.asked[0]).toEqual(count);
    expect(drawing()?.getAttribute('aria-hidden')).toBe('true');
    expect(root().querySelectorAll('table')).toHaveLength(1);
    expect(root().querySelector('.sr-only table, table.sr-only')).toBeNull();
    expect(caption()).toBe('Items: Count by Status');
    expect(headers()).toEqual(['Status', 'Count']);
    expect(rows()).toEqual([
      ['Open', '12'],
      ['Closed', '345'],
    ]);
    const region = root().querySelector('section');
    expect(region?.getAttribute('tabindex')).toBe('0');
    expect(region?.getAttribute('aria-label')).toBe('Figures: Items: Count by Status');
  });

  it('shows eight rows, then all', async () => {
    const many = groups(...Array.from({ length: 11 }, (_, i) => [i, i + 1] as [number, number]));
    await show([part({ ...count, groupBy: { field: QTY } })], fake({ groups: many }));
    expect(rows()).toHaveLength(8);
    expect(root().textContent).toContain('Showing 8 of 11 rows.');
    button('Show all 11')?.focus();
    await click(button('Show all 11'));
    expect(rows()).toHaveLength(11);
    expect(document.activeElement).toBe(root().querySelector('section'));
    expect(button('Show all 11')).toBeUndefined();
  });

  it('every measure is in the figures', async () => {
    const query: TotalsQuery = {
      ...count,
      thenBy: { field: QTY },
      measures: [{ fn: 'count' }, { fn: 'sum', field: QTY }, { fn: 'avg', field: QTY }],
    };
    const f = await show(
      [part(query)],
      fake({
        groups: [
          { key: 'open', key2: 1000, values: [2, 7, 3.5] },
          { key: null, key2: null, values: [1, 0, null] },
        ],
      }),
    );
    expect(f.asked[0]).toEqual(query);
    expect(headers()).toEqual([
      'Status, Quantity',
      'Count',
      'Sum of Quantity',
      'Average of Quantity',
    ]);
    expect(rows()).toEqual([
      ['Open, 1,000', '2', '7', '3.5'],
      ['Empty, Empty', '1', '0', '—'],
    ]);
    expect(caption()).toBe(
      'Items: Count, Sum of Quantity, Average of Quantity by Status, Quantity',
    );
  });

  it('money by currency', async () => {
    const query: TotalsQuery = {
      ...count,
      measures: [{ fn: 'sum', field: PRICE }],
      convert: { currency: 'EUR' },
    };
    const f = await show(
      [part(query, 'pie')],
      fake({
        groups: groups(
          [
            'open',
            [
              { currency: 'EUR', amount: 150 },
              { currency: 'CHF', amount: 200 },
            ],
          ],
          ['closed', [{ currency: 'EUR', amount: 900 }]],
        ),
        conversion: {
          currency: 'EUR',
          day: '2030-01-01',
          rateType: 'spot',
          rates: {},
          missing: ['CHF'],
        },
      }),
    );
    expect(f.asked[0]).toEqual(query);
    expect(headers()).toEqual(['Status', 'Sum of Price (CHF)', 'Sum of Price (EUR)']);
    expect(rows()).toEqual([
      ['Open', 'CHF\u00a02.00', '€1.50'],
      ['Closed', '—', '€9.00'],
    ]);
    expect(root().textContent).toContain('Not converted: CHF.');
  });

  // The drawing has no size in this DOM, so what is drawn is read from the pure function.
  it.each([
    ['positive values', two, 'pie'],
    ['a negative value', groups(['open', -1], ['closed', 5]), 'bar'],
    ['only zeros', groups(['open', 0], ['closed', 0]), 'bar'],
    [
      'two currencies',
      groups(
        ['open', [{ currency: 'EUR', amount: 1 }]],
        ['closed', [{ currency: 'CHF', amount: 2 }]],
      ),
      'bar',
    ],
  ])('draws a pie with %s as it can be read', (_name, list, kind) => {
    const fields = chartFields(itemType(), count);
    const figures = chartFigures({
      query: count,
      chart: 'pie',
      fields: fields as ChartFields,
      groups: list,
      words: [['A name that is far too long to draw', 'Closed']],
      capped: false,
      lang: 'en',
      texts,
    });
    expect(figures.drawn?.kind).toBe(kind);
    // Cut in the drawing only.
    expect(figures.drawn?.rows[0]?.name).toBe('A name that is …');
    expect(figures.names[0]).toBe('A name that is far too long to draw');
  });

  it('draws money in the units its figures have, not in minor units', () => {
    const figures = chartFigures({
      query: { ...count, measures: [{ fn: 'sum', field: PRICE }] },
      chart: 'bar',
      fields: chartFields(itemType(), {
        ...count,
        measures: [{ fn: 'sum', field: PRICE }],
      }) as ChartFields,
      groups: groups(
        [
          'open',
          [
            { currency: 'EUR', amount: 15_050 },
            { currency: 'JPY', amount: 200 },
          ],
        ],
        ['closed', [{ currency: 'EUR', amount: -900 }]],
      ),
      words: [['Open', 'Closed']],
      capped: false,
      lang: 'en',
      texts,
    });
    expect(figures.columns[0]?.cells).toEqual(['€150.50', '-€9.00']);
    // The legend says the currency too.
    expect(figures.drawn?.series.map(figures.drawn.seriesName)).toEqual([
      'Sum of Price (EUR)',
      'Sum of Price (JPY)',
    ]);
    expect(figures.drawn?.rows).toEqual([
      { name: 'Open', 'c:EUR': 150.5, 'c:JPY': 200 },
      { name: 'Closed', 'c:EUR': -9 },
    ]);
  });

  it('counts for the day the answer was made for', () => {
    const due = '0190a2c4-0000-7000-8000-0000000000d1';
    const at = (right: object, scope?: object) =>
      ({
        ...count,
        filter: {
          v: 1,
          root: { op: 'not', arg: { op: 'lt', left: { field: due }, right } },
        },
        ...(scope ? { scope } : {}),
      }) as ChartPart['query'];
    const today = { var: 'today' };
    expect(askedQuery(at(today, { today: '2030-01-31' })).filter).toEqual(
      at({ value: '2030-01-31' }).filter,
    );
    // Without a day of its own the query stays as the part has it.
    expect(askedQuery(at(today, { page: {} })).filter).toEqual(at(today).filter);
    expect(askedQuery(at(today))).toEqual(at(today));
  });

  it('without a grouping only figures', async () => {
    const query: TotalsQuery = { typeId: TYPE, measures: [{ fn: 'count' }] };
    await show([part(query)], fake({ groups: groups([null, 10_000]), capped: true }));
    expect(drawing()).toBeNull();
    expect(caption()).toBe('Items: Count');
    expect(headers()).toEqual(['Count']);
    expect(rows()).toEqual([['At least 10,000']]);

    // One group is nothing to compare either.
    await show([part()], fake({ groups: groups(['open', 3]) }));
    expect(drawing()).toBeNull();
    expect(rows()).toEqual([['Open', '3']]);
  });

  it('names periods as dates and records by their label, never by an id', async () => {
    const type = itemType();
    const due = '0190a2c4-0000-7000-8000-0000000000d1';
    const linked = '0190a2c4-0000-7000-8000-0000000000d2';
    const known = '0190a2c4-0000-7000-8000-000000000001';
    const hidden = '0190a2c4-0000-7000-8000-000000000002';
    type.fields.push(
      { ...type.fields[0], id: due, key: 'x_due', type: 'date', name: { en: 'Due' } } as never,
      {
        ...type.fields[0],
        id: linked,
        key: 'x_linked',
        type: 'reference',
        targetTypeId: TYPE,
        name: { en: 'Linked' },
      } as never,
    );
    await show(
      [part({ ...count, groupBy: { field: due, period: 'month' }, thenBy: { field: linked } })],
      fake({
        type,
        labels: { [known]: 'Item 1' },
        groups: [
          { key: '2030-02-01', key2: known, values: [1] },
          { key: '2030-02-01', key2: hidden, values: [2] },
        ],
      }),
    );
    expect(rows().map((r) => r[0])).toEqual(['Feb 2030, Item 1', 'Feb 2030, Not available']);
    expect(page.host.innerHTML).not.toContain(hidden);

    await show(
      [part({ ...count, groupBy: { field: due, period: 'quarter' } })],
      fake({ type, groups: groups(['2030-04-01', 1], ['2030-07-01', 2]) }),
    );
    expect(rows().map((r) => r[0])).toEqual(['Q2 2030', 'Q3 2030']);

    await show(
      [part({ ...count, groupBy: { field: 'id' } })],
      fake({ type, groups: groups([known, 1]) }),
    );
    expect(rows().map((r) => r[0])).toEqual(['Not available']);
  });

  it.each([
    ['the group field', { ...count, groupBy: { field: SECRET } }],
    ['the second group field', { ...count, thenBy: { field: SECRET } }],
    ['a measure', { ...count, measures: [{ fn: 'sum' as const, field: SECRET }] }],
    [
      'a filter',
      {
        ...count,
        filter: {
          v: 1 as const,
          root: {
            op: 'and' as const,
            args: [
              { op: 'not' as const, arg: { op: 'empty' as const, arg: { field: 'createdAt' } } },
              { op: 'in' as const, left: { value: 'a' }, right: [{ field: SECRET }] },
            ],
          },
        },
      },
    ],
    ['the type', { ...count, typeId: SECRET }],
  ])('asks nothing for a field the person does not have (%s)', async (_name, query) => {
    const f = await show([part(query)], fake({ groups: two }));
    expect(f.asked).toEqual([]);
    expect(root().textContent).toBe('This chart is not available.');
    expect(root().innerHTML).not.toContain(SECRET);
  });

  it('says that a filter counts only some', async () => {
    const filter = {
      v: 1 as const,
      root: { op: 'eq' as const, left: { field: STATUS }, right: { var: 'page.status' as const } },
    };
    const f = await show(
      [part({ ...count, filter, scope: { page: { status: 'open' } } })],
      fake({ groups: two, truncated: true }),
    );
    // The page value of the part's own scope is bound, as the chart block binds it.
    expect(f.asked[0]?.filter?.root).toEqual({
      op: 'eq',
      left: { field: STATUS },
      right: { value: 'open' },
    });
    expect(root().textContent).toContain(
      'Only some of the Items are counted: this chart has a filter.',
    );
    expect(root().textContent).toContain('Only the first groups are shown; there are more.');
    await show([part()], fake({ groups: two }));
    expect(root().textContent).not.toContain('Only');
  });

  it('says loading, no data and a failure that can be tried again', async () => {
    await show([part()], fake({ status: 'pending' }));
    expect(root().textContent).toBe('Loading the chart…');
    expect(root().querySelector(LIVE)).toBeNull();
    await show([part()], fake());
    expect(root().textContent).toBe('No data to show.');
    const f = await show(
      [part()],
      fake({ status: 'error', error: { code: 'INTERNAL', message: 'SERVERWORDS' } }),
    );
    expect(root().textContent).toContain('The chart could not be loaded.');
    expect(root().textContent).not.toContain('SERVERWORDS');
    expect(root().querySelector(LIVE)).toBeNull();
    f.state = { status: 'success', groups: two, truncated: false, error: null };
    button('Try again')?.focus();
    await click(button('Try again'));
    expect(rows()).toHaveLength(2);
    // The button is gone, and the focus is on the figures it brought.
    expect(document.activeElement).toBe(root().querySelector('section'));
  });

  it('keeps the focus when a refresh fails under a reader', async () => {
    await show([part()], fake({ groups: two }));
    root().querySelector('section')?.focus();
    await show([part()], fake({ status: 'error' }));
    expect(document.activeElement).toBe(button('Try again'));
    await show([part()], fake({ groups: two }));
    expect(document.activeElement).toBe(root().querySelector('section'));
  });

  it('is drawn left to right in a mirrored page too', async () => {
    await show([part()], fake({ groups: two }));
    expect(drawing()?.getAttribute('dir')).toBe('ltr');
    expect(root().querySelector('section')?.closest('[dir="ltr"]')).toBeNull();
  });

  it('a group without a value is called as in the table of an answer', async () => {
    await show([part()], fake({ groups: groups(['open', 12], [null, 3]) }));
    expect(rows()).toEqual([
      ['Open', '12'],
      ['Empty', '3'],
    ]);
  });
});

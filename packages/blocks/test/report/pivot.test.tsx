// `report.pivot` on the page (QU10.10, QU10.14): the cells the PDF prints, "Other" and the totals,
// empty keys, currencies, averages, the headings and the column that stays, and every state.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportPivot } from '../../../print/src/report/pivot.ts';
import { D, DEAL, LOST, OPEN, SCOPE, WON } from '../../../print/test/report/fixtures.ts';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  type TotalsGroupState,
  type TotalsQuery,
  type TotalsState,
} from '../../src';
import { reportPivotBlock } from '../../src/blocks/report.pivot/definition.ts';
import { data } from '../../src/blocks/report.pivot/query.ts';
import { pivotSettings } from '../../src/blocks/report.pivot/settings.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  failed,
  node,
  PENDING,
  paper,
  printedCells,
  type ReportOptions,
  ready,
  reportRuntime,
  shownCells,
} from './helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const say = en.reports.screen;

let view: Mounted;
let registry: BlockRegistry;
beforeAll(async () => {
  await reportPivotBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(async () => {
  view.unmount();
  document.body.innerHTML = '';
  await i18n.changeLanguage('en');
});

type Settings = Record<string, unknown>;
/** A read need without what only says which read it is. */
const queryOf = (need: object) =>
  Object.fromEntries(Object.entries(need).filter(([key]) => key !== 'source' && key !== 'kind'));
const base = (more: Settings = {}): Settings => ({
  typeId: DEAL,
  rows: { field: D.stage },
  columns: { field: D.won },
  measure: { fn: 'count' },
  ...more,
});
const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });

interface Answers {
  cells: TotalsGroupState[];
  columns: TotalsGroupState[];
  rows?: TotalsGroupState[];
  total?: unknown;
}
/** The four totals of a table, told apart by what they are grouped by. */
const totals =
  (a: Answers, more: Partial<TotalsState> = {}) =>
  (query: TotalsQuery): TotalsState => {
    if (query.thenBy) return ready(a.cells, more);
    if (!query.groupBy) return ready([{ key: null, values: [a.total as never] }]);
    return ready(query.groupBy.field === D.stage ? (a.rows ?? []) : a.columns);
  };
const SMALL: Answers = {
  cells: [
    { key: OPEN, key2: true, values: [1] },
    { key: OPEN, key2: false, values: [2] },
    { key: WON, key2: true, values: [3] },
    { key: null, key2: null, values: [4] },
  ],
  columns: [
    { key: true, values: [4] },
    { key: false, values: [2] },
    { key: null, values: [4] },
  ],
  rows: [
    { key: OPEN, values: [3] },
    { key: WON, values: [3] },
    { key: null, values: [4] },
  ],
  total: 10,
};

async function show(settings: Settings, options: ReportOptions) {
  const rt = reportRuntime(options);
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node('report.pivot', settings)} />
    </BlockRuntimeContext.Provider>,
  );
  return rt;
}
/** Draws the page, and prints the same settings and answers on paper; both tables. */
async function both(settings: Settings, options: ReportOptions) {
  await show(settings, options);
  const printed = reportPivot.print(pivotSettings.parse(settings), paper(options), {});
  return { screen: shownCells(view.host), print: printedCells(printed) };
}
const q = (selector: string) => view.host.querySelector(selector);
const state = () => q('[data-slot="report-frame"]')?.getAttribute('data-state');

describe('the cells of the PDF', () => {
  const all = { rowTotals: true, columnTotals: true };

  it('totals of rows, columns and both, and empty keys on both sides', async () => {
    const { screen, print } = await both(base(all), { totals: totals(SMALL) });
    expect(screen).toEqual(print);
    expect(screen).toEqual([
      ['Stage', 'Yes', 'No', '—', 'Total'],
      ['Open', '1', '2', '—', '3'],
      ['Won', '3', '—', '—', '3'],
      ['—', '—', '—', '4', '4'],
      ['Total', '4', '2', '4', '10'],
    ]);
  });

  it.each([
    [{ rowTotals: true }, 5, 4],
    [{ columnTotals: true }, 4, 5],
    [{}, 4, 4],
  ])('with %o only', async (some, columns, rows) => {
    const { screen, print } = await both(base(some), { totals: totals(SMALL) });
    expect(screen).toEqual(print);
    expect(screen[0]).toHaveLength(columns);
    expect(screen).toHaveLength(rows);
  });

  it('more columns than the most add up in "Other"', async () => {
    const settings = base({ ...all, maxColumns: 1 });
    const { screen, print } = await both(settings, { totals: totals(SMALL) });
    expect(screen).toEqual(print);
    expect(screen).toEqual([
      ['Stage', 'Yes', 'Other', 'Total'],
      ['Open', '1', '2', '3'],
      ['Won', '3', '—', '3'],
      ['—', '—', '4', '4'],
      ['Total', '4', '6', '10'],
    ]);
  });

  it('two currencies stand one line each', async () => {
    const answers: Answers = {
      cells: [{ key: OPEN, key2: true, values: [[eur(100), usd(200)]] }],
      columns: [{ key: true, values: [[eur(100), usd(200)]] }],
      rows: [{ key: OPEN, values: [[eur(100), usd(200)]] }],
      total: [eur(100), usd(200)],
    };
    const settings = base({ ...all, measure: { fn: 'sum', field: D.amount } });
    const { screen, print } = await both(settings, { totals: totals(answers) });
    expect(screen).toEqual(print);
    expect(screen[1]).toEqual(['Open', '€1.00\n$2.00', '€1.00\n$2.00']);
    expect(q('tbody td')?.className).toMatch(/\bwhitespace-pre\b/);
  });

  it('an average has no sum in "Other"', async () => {
    const settings = base({ ...all, maxColumns: 1, measure: { fn: 'avg', field: D.qty } });
    const { screen, print } = await both(settings, {
      totals: totals({ ...SMALL, total: 2.5 }),
    });
    expect(screen).toEqual(print);
    expect(screen.map((row) => row[2])).toEqual(['Other', '—', '—', '—', '—']);
    expect(screen.at(-1)?.[3]).toBe('2.5');
  });

  it('a corner that stopped at the cap reads "10,000+"', async () => {
    const answered = totals({ ...SMALL, total: 10000 });
    await show(base(all), {
      totals: (query) => (query.groupBy ? answered(query) : { ...answered(query), capped: true }),
    });
    expect(shownCells(view.host).at(-1)).toEqual(['Total', '4', '2', '4', '10,000+']);
  });

  it('says when there are more groups than an answer holds', async () => {
    await show(base(), { totals: totals(SMALL, { truncated: true }) });
    expect(q('[data-slot="report-truncated"]')?.textContent).toBe(say.truncated);
  });
});

describe('as many rows as a total has groups', () => {
  const keys = Array.from({ length: 1000 }, (_, i) => `row ${i}`);
  const many = (query: TotalsQuery): TotalsState => {
    if (query.thenBy) return ready(keys.map((key) => ({ key, key2: true, values: [1] })));
    return ready([{ key: query.groupBy ? true : null, values: [1000] }]);
  };

  it('says that the foot takes the place of a row, and nothing without a foot', async () => {
    const settings = base({ rows: { field: D.name }, columnTotals: true });
    const { screen, print } = await both(settings, { totals: many });
    expect(screen).toEqual(print);
    expect(q('[data-slot="report-first-rows"]')?.textContent).toBe('First 999 rows');
    await show(base({ rows: { field: D.name } }), { totals: many });
    expect(view.host.querySelectorAll('tbody tr')).toHaveLength(1000);
    expect(q('[data-slot="report-first-rows"]')).toBeNull();
  });
});

describe('headings and what stays in view', () => {
  const all = base({ rowTotals: true, columnTotals: true, title: { en: 'Deals crossed' } });
  /** The two lines a cell that stays draws itself: beside it, and under it. */
  const linesOf = (cell: Element | null | undefined) =>
    /^inset (-?1px) (0|0px|-1px) 0(?:px)? var\(--border\)$/.exec(
      (cell as HTMLElement | null)?.style.boxShadow ?? '',
    );
  const edgeOf = (cell: Element | null | undefined) => linesOf(cell)?.[1];

  it.each(['en', 'ar-XB'])('in %s', async (lang) => {
    await i18n.changeLanguage(lang);
    await show(all, { totals: totals(SMALL) });
    const region = q('[data-slot="report-table"]');
    expect(region?.getAttribute('tabindex')).toBe('0');
    expect(region?.getAttribute('aria-label')).toBe('Deals crossed');
    expect(q('caption')?.textContent).toBe('Deals crossed');
    expect(view.host.querySelectorAll('thead th[scope="col"]')).toHaveLength(5);
    expect(view.host.querySelectorAll('tbody th[scope="row"]')).toHaveLength(3);
    const first = [...view.host.querySelectorAll('tr')].map((tr) => tr.firstElementChild);
    for (const cell of first) {
      expect(cell?.className).toMatch(/\bsticky\b/);
      expect(cell?.className).toMatch(/\bstart-0\b/);
      // The line beside it turns with the direction of the page.
      expect(edgeOf(cell)).toBe(lang === 'ar-XB' ? '1px' : '-1px');
    }
    expect(first[0]?.className).toMatch(/\btop-0\b/);
    expect(q('tbody td')?.className).not.toMatch(/\bsticky\b/);
    // A long heading wraps too, or it would make the column that stays as wide as a phone.
    for (const cell of first) {
      const words = cell?.querySelector('bdi')?.className;
      expect(words).toMatch(/\bwhitespace-normal\b/);
      expect(words).toContain('max-sm:max-w-28');
    }
    expect(q('thead th:nth-child(2) bdi')?.hasAttribute('class')).toBe(false);
  });

  it('one line under each row, and the ground of a row under the pointer, also where it stays', async () => {
    await show(all, { totals: totals(SMALL) });
    /** Whether a cell draws the line under it itself; the lines of the rows are off then. */
    const lines = (row: Element) =>
      [...row.children].map(
        (cell) => /_-1px_0_var\(--border\)/.test(cell.className) || linesOf(cell)?.[2] === '-1px',
      );
    const rows = [...view.host.querySelectorAll('tbody tr')];
    const foot = q('tfoot tr') as Element;
    for (const row of [...rows, foot]) expect(row.className).toMatch(/\bborder-0\b/);
    expect(q('tfoot')?.className).toMatch(/\bborder-0\b/);
    expect((q('thead tr') as HTMLElement).style.borderWidth).toMatch(/^0(px)?$/);
    for (const row of rows) expect(lines(row)).toEqual([true, true, true, true, true]);
    expect(lines(foot)).toEqual([false, false, false, false, false]);
    for (const row of rows) expect(row.firstElementChild?.className).toContain('[tr:hover>&]:bg-');
    expect(foot.className).toContain('hover:bg-transparent');
    // Without a foot the frame closes the last row.
    await show(base(), { totals: totals(SMALL) });
    const last = q('tbody tr:last-child') as Element;
    expect(lines(last)).toEqual([false, false, false, false]);
    expect(edgeOf(last.firstElementChild)).toBe('-1px');
  });

  it('names the table by what it crosses without a title', async () => {
    await show(base(), { totals: totals(SMALL) });
    expect(q('caption')?.textContent).toBe('Deals by Stage and Won');
  });

  it('names records and people, never by their ids', async () => {
    const answers: Answers = {
      cells: [{ key: 'u1', key2: 'u2', values: [1] }],
      columns: [{ key: 'u2', values: [1] }],
    };
    const { screen, print } = await both(
      base({ rows: { field: D.owner }, columns: { field: 'createdBy' } }),
      { totals: () => ready([]), names: { people: { u1: 'Ann' } } },
    );
    expect(screen).toEqual([]);
    expect(print).toBeDefined();
    view.unmount();
    view = mount();
    const named = await both(base({ rows: { field: D.owner }, columns: { field: 'createdBy' } }), {
      totals: (query) =>
        ready(
          query.thenBy
            ? answers.cells
            : answers.columns.map((g) =>
                query.groupBy?.field === D.owner ? { ...g, key: 'u1' } : g,
              ),
        ),
      names: { people: { u1: 'Ann' } },
    });
    expect(named.screen).toEqual(named.print);
    expect(named.screen).toEqual([
      ['Owner', 'Not available'],
      ['Ann', '1'],
    ]);
  });

  it('asks for the names of the rows and of the columns', async () => {
    const settings = base({ rows: { field: D.owner }, columns: { field: 'createdBy' } });
    const { screen, print } = await both(settings, {
      totals: (query) =>
        ready(
          query.thenBy ? [{ key: 'u1', key2: 'u2', values: [1] }] : [{ key: 'u2', values: [1] }],
        ),
      names: { people: { u1: 'Ann', u2: 'Ben' } },
    });
    expect(screen).toEqual(print);
    expect(screen).toEqual([
      ['Owner', 'Ben'],
      ['Ann', '1'],
    ]);
  });
});

describe('what is asked', () => {
  it('only the totals the settings want, with the values of the page, and the same read ahead', async () => {
    const settings = base({
      rowTotals: true,
      columnTotals: true,
      range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
    });
    const rt = await show(settings, { totals: () => PENDING });
    const asked = [...new Set(rt.useTotals.mock.calls.map(([query]) => JSON.stringify(query)))];
    expect(asked).toHaveLength(4);
    for (const query of asked) expect(query).toContain('2026-04-01');
    const read = data(
      pivotSettings.parse(settings),
      SCOPE,
      paper({ totals: totals(SMALL) }).recordTypes,
      undefined,
      {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    );
    expect(read.map((need) => JSON.stringify(queryOf(need)))).toEqual(asked);
  });

  it('two totals without row totals', async () => {
    const rt = await show(base({ columnTotals: true }), { totals: () => PENDING });
    expect(new Set(rt.useTotals.mock.calls.map(([query]) => JSON.stringify(query))).size).toBe(2);
  });
});

describe('the states', () => {
  it('loading, then the table', async () => {
    const rt = await show(base(), { totals: () => PENDING });
    expect(state()).toBe('loading');
    expect(q('table')).toBeNull();
    await rt.answer({ totals: totals(SMALL) });
    expect(state()).toBe('ready');
  });

  it('empty', async () => {
    await show(base({ rowTotals: true, columnTotals: true }), {
      totals: totals({ cells: [], columns: [], total: 0 }),
    });
    expect(state()).toBe('empty');
    expect(q('[role="status"]')?.textContent).toBe(say.empty);
    expect(q('table')).toBeNull();
  });

  it('an error in words of the catalog, with "Try again" and no table', async () => {
    const refetch = vi.fn(async () => {});
    await show(base(), { totals: () => failed('SERVICE_UNAVAILABLE', undefined, { refetch }) });
    expect(state()).toBe('error');
    expect(q('[role="alert"]')?.textContent).toBe(say.error.unreachable);
    expect(q('table')).toBeNull();
    const retry = [...view.host.querySelectorAll('button')].find(
      (b) => b.textContent === say.tryAgain,
    );
    await act(async () => retry?.click());
    expect(refetch).toHaveBeenCalled();
  });
});

describe('a type or a field the person does not see', () => {
  const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: D.margin } } } };
  it.each([
    ['the type', base({ typeId: '50000000-0000-4000-8000-0000000000ff' })],
    ['the rows', base({ rows: { field: D.margin } })],
    ['the columns', base({ columns: { field: D.margin } })],
    ['the measure', base({ measure: { fn: 'sum', field: D.margin } })],
    ['the range', base({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } })],
    ['the filter', base({ filter })],
  ])('%s: nothing is drawn, asked or said', async (_, settings) => {
    const rt = await show(
      { ...settings, title: { en: 'Margins' } },
      { totals: totals(SMALL), building: true },
    );
    expect(view.host.textContent).toBe('');
    expect(q('[data-slot]')).toBeNull();
    expect(rt.useTotals).not.toHaveBeenCalled();
  });

  it('a list of nothing but the stages that are left', async () => {
    await show(base(), {
      totals: totals({
        cells: [{ key: LOST, key2: true, values: [1] }],
        columns: [{ key: true, values: [1] }],
      }),
    });
    expect(shownCells(view.host)).toEqual([
      ['Stage', 'Yes'],
      ['Lost', '1'],
    ]);
  });
});

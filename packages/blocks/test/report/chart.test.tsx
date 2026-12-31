// `report.chart` on the page (QU10.11, QU10.14): the drawing of each kind with its marks, the figures
// beside it equal to the drawing and to the spreadsheet, "Show figures", names, and every state.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { XlsxSheet } from '../../../print/src/model.ts';
import { reportChart } from '../../../print/src/report/chart.ts';
import {
  ACME_ID,
  D,
  DEAL,
  GLOBEX,
  LOST,
  OPEN,
  SCOPE,
  WON,
} from '../../../print/test/report/fixtures.ts';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  type TotalsGroupState,
} from '../../src';
import { data } from '../../src/blocks/report.chart/Component.tsx';
import { reportChartBlock } from '../../src/blocks/report.chart/definition.ts';
import { chartSettings } from '../../src/blocks/report.chart/settings.ts';
import { reportTimeZone } from '../../src/report/context.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  failed,
  node,
  PENDING,
  paper,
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
  await reportChartBlock.component();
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
const base = (more: Settings = {}): Settings => ({
  typeId: DEAL,
  groupBy: { field: D.stage },
  measure: { fn: 'count' },
  kind: 'bar',
  ...more,
});
const STAGES: TotalsGroupState[] = [
  { key: OPEN, values: [3] },
  { key: WON, values: [5] },
  { key: LOST, values: [1] },
];
const answer = (groups: TotalsGroupState[]): ReportOptions => ({ totals: () => ready(groups) });

async function show(settings: Settings, options: ReportOptions) {
  const rt = reportRuntime(options);
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node('report.chart', settings)} />
    </BlockRuntimeContext.Provider>,
  );
  return rt;
}
const q = (selector: string) => view.host.querySelector(selector);
const state = () => q('[data-slot="report-frame"]')?.getAttribute('data-state');
const button = (name: string) =>
  [...view.host.querySelectorAll('button')].find((b) => b.textContent === name);
/** What each bar, dot or slice says it is: `Open, Yes: 3`. */
const drawnValues = () =>
  [...view.host.querySelectorAll('rect > title, circle > title, path > title')].map(
    (t) => t.textContent ?? '',
  );
/** The same words from the table: the cells that hold a value. */
const figures = () => {
  const [head = [], ...rows] = shownCells(view.host);
  return head
    .slice(1)
    .flatMap((series, s) => rows.map((row) => [`${series}, ${row[0]}: `, row[s + 1] ?? '']))
    .filter(([, value]) => value !== '—')
    .map((parts) => parts.join(''));
};
/** The numbers of the spreadsheet beside the settings and answers of the page. */
function sheetOf(settings: Settings, options: ReportOptions): XlsxSheet {
  const made = reportChart.sheet?.(chartSettings.parse(settings), paper(options));
  if (made?.kind !== 'sheet') throw new Error('no sheet');
  return made.sheet;
}
const series = (n: number): TotalsGroupState[] =>
  Array.from({ length: n }, (_, i) => [
    { key: true, key2: `n${i}`, values: [i + 1] },
    { key: false, key2: `n${i}`, values: [10 * (i + 1)] },
  ]).flat();
const inSeries = (more: Settings = {}) =>
  base({ groupBy: { field: D.won }, seriesBy: { field: D.name }, ...more });

describe('the drawing and its figures', () => {
  it.each(['bar', 'stackedBar', 'line'])('%s: one series', async (kind) => {
    await show(base({ kind }), answer(STAGES));
    expect(shownCells(view.host)).toEqual([
      ['Stage', 'Count'],
      ['Open', '3'],
      ['Won', '5'],
      ['Lost', '1'],
    ]);
    expect(drawnValues().sort()).toEqual(figures().sort());
    expect(q('text[font-weight="bold"]')).toBeNull();
  });

  it('pie: a letter per slice; zero, negative and empty values only in the figures', async () => {
    const groups = [
      { key: OPEN, values: [3] },
      { key: WON, values: [-5] },
      { key: LOST, values: [null] },
      { key: null, values: [4] },
    ];
    await show(base({ kind: 'pie', measure: { fn: 'avg', field: D.qty } }), answer(groups));
    expect(drawnValues()).toEqual(['Open: 3', '—: 4']);
    expect(shownCells(view.host).slice(1)).toEqual([
      ['Open', '3'],
      ['Won', '-5'],
      ['Lost', '—'],
      ['—', '4'],
    ]);
    expect(view.host.querySelectorAll('text[font-weight="bold"]').length).toBeGreaterThan(2);
  });

  it('a pie without a slice: the figures stand alone, without a button', async () => {
    await show(base({ kind: 'pie' }), answer([{ key: OPEN, values: [0] }]));
    expect(q('svg')).toBeNull();
    expect(button(say.showFigures)).toBeUndefined();
    expect(q('[data-slot="report-table"]')?.getAttribute('tabindex')).toBe('0');
    expect(q('[data-slot="report-table"]')?.closest('.sr-only')).toBeNull();
  });

  it('a pie by series names the one it draws, as the PDF does; the figures have them all', async () => {
    const settings = inSeries({ kind: 'pie' });
    await show(settings, answer(series(2)));
    expect(drawnValues()).toEqual(['Yes: 1', 'No: 10']);
    const drawn = q('[data-slot="report-pie-series"]')?.textContent;
    expect(drawn).toBe('Name: n0');
    const doc = reportChart.print(chartSettings.parse(settings), paper(answer(series(2))), {});
    expect(JSON.stringify(doc)).toContain(`"text":"${drawn}"`);
    expect(shownCells(view.host)[0]).toEqual(['Won', 'n0', 'n1']);
    await show(inSeries({ kind: 'bar' }), answer(series(2)));
    expect(q('[data-slot="report-pie-series"]')).toBeNull();
  });

  it.each(['bar', 'stackedBar', 'line'])('%s: eight series, each with its letter', async (kind) => {
    await show(inSeries({ kind }), answer(series(8)));
    expect(shownCells(view.host)[0]).toEqual([
      'Won',
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `n${i}`),
    ]);
    expect(drawnValues().sort()).toEqual(figures().sort());
    const letters = [...view.host.querySelectorAll('text[font-weight="bold"]')];
    expect(letters.slice(0, 8).map((t) => t.textContent)).toEqual([...'ABCDEFGH']);
  });

  it('nine series: the last two add up in "Other"', async () => {
    const settings = inSeries();
    await show(settings, answer(series(9)));
    const [head, ...rows] = shownCells(view.host);
    expect(head?.at(-1)).toBe('Other');
    expect(head).toHaveLength(9);
    expect(rows.map((row) => row.at(-1))).toEqual(['17', '170']);
    expect(drawnValues().sort()).toEqual(figures().sort());
    const sheet = sheetOf(settings, answer(series(9)));
    expect(sheet.columns.map((c) => c.title)).toEqual(head);
    expect(sheet.rows.map((row) => row.map(String))).toEqual(rows);
  });

  it('money in two currencies: the amounts of the first, as the file has them', async () => {
    const both = (eur: number, usd: number) => [
      { currency: 'USD', amount: usd },
      { currency: 'EUR', amount: eur },
    ];
    const settings = base({ measure: { fn: 'sum', field: D.amount } });
    const options = answer([
      { key: OPEN, values: [both(12345, 1)] },
      { key: WON, values: [both(-500, 2)] },
      { key: LOST, values: [[{ currency: 'USD', amount: 3 }]] },
    ]);
    await show(settings, options);
    expect(shownCells(view.host)).toEqual([
      ['Stage', 'Sum of Amount'],
      ['Open', '€123.45'],
      ['Won', '-€5.00'],
      ['Lost', '—'],
    ]);
    expect(drawnValues()).toEqual(figures());
    expect(sheetOf(settings, options).rows.map((row) => row[1])).toEqual([
      { money: 12345, currency: 'EUR', digits: 2 },
      { money: -500, currency: 'EUR', digits: 2 },
      null,
    ]);
  });

  it('says when there are more groups than are drawn', async () => {
    const days = Array.from({ length: 51 }, (_, i) => ({ key: `v${i}`, values: [1] }));
    const settings = base({ groupBy: { field: D.name } });
    const rt = await show(settings, answer(days));
    expect(shownCells(view.host)).toHaveLength(51);
    expect(q('[data-slot="report-truncated"]')?.textContent).toBe(say.truncated);
    await rt.answer(answer(days.slice(0, 50)));
    expect(q('[data-slot="report-truncated"]')).toBeNull();
    await rt.answer({ totals: () => ready(days.slice(0, 2), { truncated: true }) });
    expect(q('[data-slot="report-truncated"]')?.textContent).toBe(say.truncated);
  });

  it('right to left the first category stands at the end', async () => {
    await i18n.changeLanguage('ar-XB');
    await show(base(), answer(STAGES));
    const x = [...view.host.querySelectorAll('svg rect')].map((r) => Number(r.getAttribute('x')));
    expect(x).toHaveLength(3);
    expect(x[0]).toBeGreaterThan(x[2] as number);
  });
});

describe('"Show figures"', () => {
  it('the table is there for readers from the start, for everyone after the button', async () => {
    await show(base({ title: { en: 'Deals now' } }), answer(STAGES));
    const region = q('[data-slot="report-table"]');
    const press = button(say.showFigures);
    expect(q('[data-slot="report-drawing"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(region?.getAttribute('aria-label')).toBe('Deals now');
    expect(q('caption')?.textContent).toBe('Deals now');
    expect(region?.closest('.sr-only')).not.toBeNull();
    // What nobody sees is no stop of the Tab key.
    expect(region?.hasAttribute('tabindex')).toBe(false);
    // A browser makes a region that scrolls a stop without being asked, so it does not scroll.
    expect(region?.className).not.toMatch(/overflow-(auto|scroll)/);
    expect(press?.getAttribute('aria-expanded')).toBe('false');
    const held = document.getElementById(press?.getAttribute('aria-controls') ?? '');
    expect(held?.contains(region)).toBe(true);
    await act(async () => press?.click());
    expect(press?.getAttribute('aria-expanded')).toBe('true');
    expect(region?.closest('.sr-only')).toBeNull();
    expect(region?.getAttribute('tabindex')).toBe('0');
    expect(region?.className).toContain('overflow-auto');
    await act(async () => press?.click());
    expect(region?.closest('.sr-only')).not.toBeNull();
  });

  it('stays open when the page asks anew', async () => {
    const rt = await show(base(), answer(STAGES));
    await act(async () => button(say.showFigures)?.click());
    await rt.answer({ totals: () => PENDING });
    expect(state()).toBe('loading');
    await rt.answer(answer(STAGES));
    expect(button(say.showFigures)?.getAttribute('aria-expanded')).toBe('true');
  });

  it('without a title the table is named by what is drawn', async () => {
    await show(base(), answer(STAGES));
    expect(q('caption')?.textContent).toBe('Count by Stage');
    await show(inSeries(), answer(series(2)));
    expect(q('caption')?.textContent).toBe('Count by Won and Name');
  });
});

describe('names', () => {
  const settings = base({ groupBy: { field: D.company }, seriesBy: { field: D.owner } });
  const groups = [
    { key: ACME_ID, key2: 'u1', values: [1] },
    { key: GLOBEX, key2: 'u2', values: [2] },
  ];
  const company = '30000000-0000-4000-8000-000000000001';

  it('of categories and series; one that may not be read is "Not available", never an id', async () => {
    const targets = paper(answer([])).recordTypes.find((t) => t.id === DEAL)?.fields;
    const target = targets?.find((f) => f.id === D.company)?.targetTypeId ?? company;
    const names = { labels: { [`${target}:${ACME_ID}`]: 'Acme' }, people: { u1: 'Ann' } };
    const rt = await show(settings, { ...answer(groups), names: { ...names, status: 'pending' } });
    expect(q('table')).toBeNull();
    expect(q('svg')).toBeNull();
    expect(view.host.textContent).not.toContain(en.reports.notAvailable);
    await rt.answer({ names });
    expect(shownCells(view.host)).toEqual([
      ['Company', 'Ann', 'Not available'],
      ['Acme', '1', '—'],
      ['Not available', '—', '2'],
    ]);
    expect(view.host.innerHTML).not.toMatch(new RegExp(`${GLOBEX}|u2`));
  });
});

describe('what is asked', () => {
  it('the totals of the file, with the values of the page, and the same read ahead', async () => {
    const settings = inSeries({ range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' } });
    const rt = await show(settings, { totals: () => PENDING });
    const [asked] = rt.useTotals.mock.calls[0] ?? [];
    expect(JSON.stringify(asked)).toContain('2026-04-01');
    const recordTypes = paper(answer([])).recordTypes;
    const env = { timeZone: reportTimeZone() };
    expect(data(chartSettings.parse(settings), SCOPE, recordTypes, undefined, env)).toEqual([
      { source: 'records', kind: 'totals', ...asked },
    ]);
    expect(data(chartSettings.parse(settings), SCOPE)).toEqual([]);
  });
});

describe('the states', () => {
  it('loading, then ready with "Figures as of"', async () => {
    const rt = await show(base(), { totals: () => PENDING });
    expect(state()).toBe('loading');
    expect(q('[role="status"]')?.textContent).toBe(say.loading);
    await rt.answer({ totals: () => ready(STAGES, { computedAt: '2026-03-05T10:00:00.000Z' }) });
    expect(state()).toBe('ready');
    expect(q('[data-slot="report-as-of"]')?.textContent).toMatch(/^Figures as of .*2026/);
  });

  it('empty', async () => {
    await show(base(), answer([]));
    expect(state()).toBe('empty');
    expect(q('[role="status"]')?.textContent).toBe(say.empty);
    expect(q('svg, table')).toBeNull();
  });

  it('an error in words of the catalog, with "Try again" and no drawing', async () => {
    const refetch = vi.fn(async () => {});
    await show(base(), { totals: () => failed('SERVICE_UNAVAILABLE', undefined, { refetch }) });
    expect(state()).toBe('error');
    expect(q('[role="alert"]')?.textContent).toBe(say.error.unreachable);
    expect(q('svg, table')).toBeNull();
    await act(async () => button(say.tryAgain)?.click());
    expect(refetch).toHaveBeenCalled();
  });
});

describe('a type or a field the person does not see', () => {
  const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: D.margin } } } };
  it.each([
    ['the type', base({ typeId: '50000000-0000-4000-8000-0000000000ff' })],
    ['the categories', base({ groupBy: { field: D.margin } })],
    ['the series', base({ seriesBy: { field: D.margin } })],
    ['the measure', base({ measure: { fn: 'sum', field: D.margin } })],
    ['the range', base({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } })],
    ['the filter', base({ filter })],
  ])('%s: nothing is drawn, asked or said', async (_, settings) => {
    const options = { ...answer(STAGES), building: true };
    const rt = await show({ ...settings, title: { en: 'Margins' } }, options);
    expect(view.host.textContent).toBe('');
    expect(q('[data-slot]')).toBeNull();
    expect(rt.useTotals).not.toHaveBeenCalled();
  });
});

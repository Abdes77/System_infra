// `report.table` on the page (QU10.8, QU10.14): the cells the PDF prints, the asks, calculated
// columns, names, every state, the texts of a refusal, and how a keyboard and a reader get through it.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportTable } from '../../../print/src/report/table.ts';
import { COMPANY } from '../../../print/test/blocks/fake-ctx.ts';
import {
  ACME_ID,
  D,
  DEAL,
  DEAL_TYPE,
  GLOBEX,
  LOST,
  OPEN,
  REPORT_TYPES,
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
import { reportTableBlock } from '../../src/blocks/report.table/definition.ts';
import { tableSettings } from '../../src/blocks/report.table/settings.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  answers,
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
const say = en.reports.screen as Record<string, string> & { error: Record<string, string> };

let view: Mounted;
let registry: BlockRegistry;
beforeAll(async () => {
  await reportTableBlock.component();
  await import('@erp/print/report');
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(async () => {
  view.unmount();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

type Settings = Record<string, unknown>;
const base = (more: Settings = {}): Settings => ({
  typeId: DEAL,
  groupBy: { field: D.stage },
  measures: [{ key: 'n', fn: 'count' }],
  ...more,
});
const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });
const STAGES: TotalsGroupState[] = [
  { key: OPEN, values: [4] },
  { key: WON, values: [2] },
  { key: LOST, values: [7] },
];

async function draw(settings: Settings, rt: ReturnType<typeof reportRuntime>) {
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node('report.table', settings)} />
    </BlockRuntimeContext.Provider>,
  );
}
async function show(settings: Settings, options: ReportOptions) {
  const rt = reportRuntime(options);
  await draw(settings, rt);
  return rt;
}
/** Draws the page, and prints the same settings and answers on paper; both tables. */
async function both(settings: Settings, options: ReportOptions, lang = 'en') {
  await i18n.changeLanguage(lang);
  await show(settings, options);
  const printed = reportTable.print(tableSettings.parse(settings), paper(options, lang), {});
  return { screen: shownCells(view.host), print: printedCells(printed) };
}
const q = (selector: string) => view.host.querySelector(selector);
const state = () => q('[data-slot="report-frame"]')?.getAttribute('data-state');
const alert = () => q('[role="alert"]')?.textContent;
const retry = () =>
  [...view.host.querySelectorAll('button')].find((b) => b.textContent === say.tryAgain);

describe('the cells of the PDF', () => {
  it('one grouping, a total row, a label and the names of the measures', async () => {
    const settings = base({
      measures: [
        { key: 'n', fn: 'count', label: { en: 'Deals' } },
        { key: 'q', fn: 'sum', field: D.qty },
        { key: 'a', fn: 'avg', field: D.qty },
      ],
      totalRow: true,
    });
    const groups = STAGES.map((g, i) => ({ ...g, values: [...g.values, 1000 * i, 1 / 3] }));
    const { screen, print } = await both(settings, { totals: answers(groups, [13, 3000, 0.5]) });
    expect(screen).toEqual(print);
    expect(screen).toEqual([
      ['Stage', 'Deals', 'Sum of Quantity', 'Average of Quantity'],
      ['Open', '4', '0', '0.33'],
      ['Won', '2', '1,000', '0.33'],
      ['Lost', '7', '2,000', '0.33'],
      ['Total', '13', '3,000', '0.5'],
    ]);
  });

  it('two groupings, empty keys, a sort and a limit', async () => {
    const groups: TotalsGroupState[] = [
      { key: OPEN, key2: true, values: [4] },
      { key: OPEN, key2: null, values: [9] },
      { key: WON, key2: false, values: [2] },
      { key: null, key2: null, values: [null] },
    ];
    const two = base({ thenBy: { field: D.won } });
    for (const more of [
      {},
      { sort: { by: 'n', dir: 'desc' } },
      { sort: { by: 'key', dir: 'desc' } },
      { sort: { by: 'n', dir: 'asc' }, limit: 2 },
    ]) {
      const { screen, print } = await both({ ...two, ...more }, { totals: answers(groups) });
      expect(screen, JSON.stringify(more)).toEqual(print);
      expect(screen).toHaveLength('limit' in more ? 3 : 5);
    }
    // Both groupings name the row.
    expect(view.host.querySelectorAll('tbody tr:first-child th[scope="row"]')).toHaveLength(2);
    expect(shownCells(view.host).slice(1)).toEqual([
      ['Won', 'No', '2'],
      ['Open', 'Yes', '4'],
    ]);
  });

  it.each(['en', 'de'])('each period, in %s', async (lang) => {
    const seen: string[] = [];
    for (const period of ['day', 'week', 'month', 'quarter', 'year']) {
      const { screen, print } = await both(
        base({ groupBy: { field: D.closed, period } }),
        { totals: answers([{ key: '2026-04-01', values: [1] }]) },
        lang,
      );
      expect(screen, period).toEqual(print);
      seen.push(screen[1]?.[0] as string);
    }
    expect(seen).toEqual(
      lang === 'en'
        ? ['Apr 1, 2026', 'Week of Apr 1, 2026', 'April 2026', 'Q2 2026', '2026']
        : ['01.04.2026', 'Week of 01.04.2026', 'April 2026', 'Q2 2026', '2026'],
    );
  });

  it('money in two currencies stands for itself, one line each, at the end side', async () => {
    const settings = base({ measures: [{ key: 'm', fn: 'sum', field: D.amount }], totalRow: true });
    const { screen, print } = await both(settings, {
      totals: answers(
        [
          { key: OPEN, values: [[eur(123456), usd(500)]] },
          { key: WON, values: [[]] },
        ],
        [[eur(123456), usd(500)]],
      ),
    });
    expect(screen).toEqual(print);
    expect(screen[1]).toEqual(['Open', '€1,234.56\n$5.00']);
    const cell = q('tbody td');
    expect(cell?.className).toMatch(/\btext-end\b/);
    expect(cell?.className).toMatch(/\btabular-nums\b/);
    expect(cell?.className).toMatch(/\bwhitespace-pre\b/);
  });

  it('a record, a person and a company without a name: the neutral words, the id nowhere', async () => {
    const nobody = '40000000-0000-4000-8000-00000000000f';
    const company: TotalsGroupState[] = [
      { key: ACME_ID, key2: 'u1', values: [1] },
      { key: GLOBEX, key2: nobody, values: [2] },
      { key: null, key2: 'u1', values: [3] },
    ];
    const { screen, print } = await both(
      base({ groupBy: { field: D.company }, thenBy: { field: 'ownerId' } }),
      {
        totals: answers(company),
        // A label that is there but empty is no name either.
        names: {
          labels: { [`${COMPANY}:${ACME_ID}`]: 'Acme B.V.', [`${COMPANY}:${GLOBEX}`]: '' },
          people: { u1: 'Ann Smith' },
        },
      },
    );
    expect(screen).toEqual(print);
    expect(screen).toEqual([
      ['Company', 'Owner', 'Count'],
      ['Acme B.V.', 'Ann Smith', '1'],
      ['Not available', 'Not available', '2'],
      ['—', 'Ann Smith', '3'],
    ]);
    expect(document.documentElement.outerHTML).not.toContain(GLOBEX);
    expect(document.documentElement.outerHTML).not.toContain(nobody);
  });

  it('a company of the workspace by its name, an unknown one by the words of the paper', async () => {
    const known = '0190A2C4-0000-7000-8000-0000000000B1';
    const field = {
      ...DEAL_TYPE.fields[0],
      id: 'entity',
      type: 'legalEntity',
      name: { en: 'For' },
    };
    delete field.options;
    const type = { ...DEAL_TYPE, fields: [...DEAL_TYPE.fields, field] } as typeof DEAL_TYPE;
    const groups = [
      { key: known, values: [1] },
      { key: GLOBEX, values: [2] },
    ];
    const context = { entities: [{ id: known.toLowerCase(), name: 'Gallery Ltd' }] };
    const rt = await show(base({ groupBy: { field: 'entity' } }), {
      totals: answers(groups),
      recordTypes: [type],
      money: { status: 'loading', context: null, rates: null },
    });
    expect(q('[data-slot="report-loading"]')).not.toBeNull();
    await rt.answer({ money: { status: 'ready', context, rates: null } as never });
    expect(shownCells(view.host).slice(1)).toEqual([
      ['Gallery Ltd', '1'],
      ['Unknown company', '2'],
    ]);
  });

  it('asks the money context for no other table', async () => {
    const rt = await show(base(), { totals: answers(STAGES) });
    expect(rt.useMoney).not.toHaveBeenCalled();
    expect(rt.useLabels).not.toHaveBeenCalled();
    expect(rt.useNamesState).not.toHaveBeenCalled();
  });
});

describe('calculated columns', () => {
  const each = {
    key: 'each',
    label: { en: 'Each' },
    formula: 'ROUND(m / n, 2)',
    format: 'money',
  };
  const share = { key: 'share', label: { en: 'Share' }, formula: 'n / 10', format: 'percent' };
  const wrong = { key: 'bad', label: { en: 'Wrong' }, formula: 'nope + 1', format: 'number' };
  const measures = [
    { key: 'n', fn: 'count' },
    { key: 'm', fn: 'sum', field: D.amount },
  ];
  const groups: TotalsGroupState[] = [
    { key: OPEN, values: [3, [eur(1000)]] },
    { key: WON, values: [2, [eur(1000), usd(100)]] },
    { key: LOST, values: [0, []] },
  ];
  const totals = answers(groups, [5, [eur(2000), usd(100)]]);

  it('are the ones of the PDF, in the rows, the foot and the sort', async () => {
    const { screen, print } = await both(
      base({
        measures,
        calculated: [each, share],
        totalRow: true,
        sort: { by: 'each', dir: 'asc' },
      }),
      { totals },
    );
    expect(screen).toEqual(print);
    expect(screen[1]).toEqual(['Open', '3', '€10.00', '€3.33', '30%']);
    expect(screen[4]).toEqual(['Total', '5', '€20.00\n$1.00', '—', '50%']);
  });

  it('with a problem are left out, and nothing says so', async () => {
    await show(base({ measures, calculated: [wrong, share], totalRow: true }), { totals });
    expect(shownCells(view.host).map((row) => row.length)).toEqual([4, 4, 4, 4, 4]);
    expect(shownCells(view.host)[0]).toEqual(['Stage', 'Count', 'Sum of Amount', 'Share']);
    expect(shownCells(view.host)[1]?.[3]).toBe('30%');
    expect(q('[data-slot="report-problem"]')).toBeNull();
    expect(view.host.textContent).not.toMatch(/Wrong|nope/);
  });

  it('with a problem stand with it under their heading while the page is built', async () => {
    await show(base({ measures, calculated: [wrong, share], totalRow: true }), {
      totals,
      building: true,
    });
    const problem = q('[data-slot="report-problem"]');
    expect(problem?.textContent).toBe(
      en.formula.issue.unknown_name.replace('{{name}}', 'nope') as string,
    );
    const head = problem?.closest('th');
    expect(head?.querySelector('bdi')?.textContent).toBe('Wrong');
    expect(shownCells(view.host).map((row) => row.length)).toEqual([5, 5, 5, 5, 5]);
    expect(shownCells(view.host)[1]).toEqual(['Open', '3', '€10.00', '', '30%']);
    // On a phone, where the heading is out of sight, it stands above the region that scrolls.
    const above = q('[data-slot="report-problems"]');
    expect([...(above?.children ?? [])].map((li) => li.textContent)).toEqual([
      `Wrong: ${problem?.textContent}`,
    ]);
    expect(above?.closest('[data-slot="report-table"]')).toBeNull();
    expect(above?.className).toMatch(/\bsm:hidden\b/);
    expect(problem?.className).toMatch(/\bmax-sm:hidden\b/);
  });

  it('with a problem say it without any row only while the page is built', async () => {
    const none = answers([], [0, []]);
    const settings = base({ measures, calculated: [wrong, share] });
    const rt = await show(settings, { totals: none, building: true });
    expect(q('[data-slot="report-problem"]')?.closest('th')?.textContent).toContain('Wrong');
    expect(shownCells(view.host)).toHaveLength(1);
    expect(q('[data-slot="report-empty"]')?.textContent).toBe(say.empty);
    // With rows the line goes.
    await rt.answer({ totals });
    expect(shownCells(view.host)).toHaveLength(4);
    expect(q('[data-slot="report-empty"]')).toBeNull();
    // Without a problem, and for a reader, it is the empty state of every report block.
    for (const [calculated, building] of [
      [[share], true],
      [[wrong, share], false],
    ] as const) {
      view.unmount();
      view = mount();
      await show(base({ measures, calculated }), { totals: none, building });
      expect(q('[data-slot="report-frame"]')?.getAttribute('data-state')).toBe('empty');
      expect(q('table')).toBeNull();
      expect(view.host.textContent).toBe(say.empty);
    }
  });
});

describe('a total that stopped at the cap', () => {
  it('reads "10,000+", and nothing is calculated from it', async () => {
    const settings = base({
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'q', fn: 'sum', field: D.qty },
      ],
      calculated: [
        { key: 'per', label: { en: 'Per deal' }, formula: 'q / n', format: 'number' },
        { key: 'half', label: { en: 'Half' }, formula: 'q / 2', format: 'number' },
      ],
      totalRow: true,
    });
    const groups = [{ key: OPEN, values: [25000, 50000] }];
    const foot = ready([{ key: null, values: [10000, 50000] }]);
    const rt = await show(settings, {
      totals: (query) => (query.groupBy ? ready(groups) : { ...foot, capped: true }),
    });
    const last = () => shownCells(view.host).at(-1);
    expect(shownCells(view.host)[1]).toEqual(['Open', '25,000', '50,000', '2', '25,000']);
    expect(last()).toEqual(['Total', '10,000+', '50,000', '—', '25,000']);
    // Exactly ten thousand is a number like any other.
    await rt.answer({ totals: (query) => (query.groupBy ? ready(groups) : foot) });
    expect(last()).toEqual(['Total', '10,000', '50,000', '5', '25,000']);
  });

  it('says when there are more groups than an answer holds', async () => {
    await show(base(), { totals: answers(STAGES, [], { truncated: true }) });
    expect(q('[data-slot="report-truncated"]')?.textContent).toBe(say.truncated);
  });
});

describe('rows that have no place', () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ key: `row ${i}`, values: [1] }));
  const said = () => q('[data-slot="report-first-rows"]')?.textContent;
  const first = (more: Settings) => base({ groupBy: { field: D.name }, totalRow: true, ...more });

  it('"Most rows" leaves some out: the page says so, as the PDF does', async () => {
    const { screen, print } = await both(first({ limit: 2 }), { totals: answers(rows(3), [3]) });
    expect(screen).toEqual(print);
    expect(screen.map((row) => row[0])).toEqual(['Name', 'row 0', 'row 1', 'Total']);
    expect(said()).toBe('First 2 rows');
    await show(first({ limit: 1 }), { totals: answers(rows(3), [3]) });
    expect(said()).toBe('First row');
    await show(first({ limit: 3 }), { totals: answers(rows(3), [3]) });
    expect(said()).toBeUndefined();
  });

  it('1,000 rows with a total row: it takes the place of one, and the page says so', async () => {
    await show(first({ limit: 1000 }), { totals: answers(rows(1000), [1000]) });
    expect(view.host.querySelectorAll('tbody tr')).toHaveLength(999);
    expect(said()).toBe('First 999 rows');
  });
});

describe('what is asked', () => {
  it('the groups and the foot at once, with the range and the values of the page', async () => {
    const filter = {
      v: 1,
      root: { op: 'eq', left: { field: D.stage }, right: { var: 'vars.stage' } },
    };
    const rt = await show(
      base({
        filter,
        range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
        totalRow: true,
      }),
      { totals: () => PENDING, scope: { ...SCOPE, vars: { ...SCOPE.vars, stage: WON } } },
    );
    const compare = (op: string, field: string, value: string) => ({
      op,
      left: { field },
      right: { value },
    });
    const asked = {
      typeId: DEAL,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            compare('eq', D.stage, WON),
            compare('gte', D.closed, '2026-03-01'),
            compare('lt', D.closed, '2026-04-01'),
          ],
        },
      },
      measures: [{ fn: 'count' }],
    };
    const calls = new Set(rt.useTotals.mock.calls.map(([query]) => JSON.stringify(query)));
    expect([...calls].map((c) => JSON.parse(c))).toEqual([
      { ...asked, groupBy: { field: D.stage } },
      asked,
    ]);
  });

  it('labels at most 200 at once', async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `r${String(i).padStart(3, '0')}`);
    const rt = await show(base({ groupBy: { field: D.company }, limit: 1000 }), {
      totals: answers(ids.map((key) => ({ key, values: [1] }))),
      names: { labels: Object.fromEntries(ids.map((id) => [`${COMPANY}:${id}`, `Name ${id}`])) },
    });
    const sizes = new Set(rt.useLabels.mock.calls.map(([, asked]) => asked.length));
    expect([...sizes].sort()).toEqual([200, 50]);
    expect(shownCells(view.host).at(-1)).toEqual(['Name r449', '1']);
  });

  it('follows a changed setting without mixing its reads up', async () => {
    const rt = reportRuntime({ totals: answers(STAGES, [13]) });
    await draw(base(), rt);
    await draw(base({ totalRow: true }), rt);
    expect(shownCells(view.host).at(-1)).toEqual(['Total', '13']);
    await draw(base(), rt);
    expect(shownCells(view.host)).toHaveLength(4);
  });
});

describe('a type or a field the person does not see', () => {
  const filter = {
    v: 1,
    root: {
      op: 'and',
      args: [{ op: 'not', arg: { op: 'empty', arg: { field: D.margin } } }],
    },
  };
  it.each([
    ['the type', base({ typeId: '50000000-0000-4000-8000-0000000000ff' })],
    ['the grouping', base({ groupBy: { field: D.margin } })],
    ['the second grouping', base({ thenBy: { field: D.margin } })],
    ['a measure', base({ measures: [{ key: 'm', fn: 'sum', field: D.margin }] })],
    ['the range', base({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } })],
    ['the filter', base({ filter })],
  ])('%s: nothing is drawn, asked or said, also while building', async (_, settings) => {
    const rt = await show(
      { ...settings, title: { en: 'Margins' } },
      {
        totals: () => {
          throw new Error('asked');
        },
        building: true,
      },
    );
    expect(view.host.textContent).toBe('');
    expect(q('[data-slot]')).toBeNull();
    expect(rt.useTotals).not.toHaveBeenCalled();
  });
});

describe('the states', () => {
  const titled = base({ title: { en: 'Deals by stage' }, totalRow: true });

  it('loading, then the table: one region that a reader hears', async () => {
    const rt = await show(titled, { totals: () => PENDING });
    const live = q('[role="status"]');
    expect(state()).toBe('loading');
    expect(live?.textContent).toBe(say.loading);
    expect(q('h2')?.textContent).toBe('Deals by stage');
    expect(q('table')).toBeNull();
    // The rows alone are not the table yet: its total row is still on its way.
    await rt.answer({ totals: (query) => (query.groupBy ? ready(STAGES) : PENDING) });
    expect(state()).toBe('loading');
    await rt.answer({ totals: answers(STAGES, [13]) });
    expect(state()).toBe('ready');
    expect(q('table')).not.toBeNull();
    expect(q('[role="status"]')).toBe(live);
    expect(live?.textContent).toBe('');
  });

  it('empty', async () => {
    await show(titled, { totals: answers([], [0]) });
    expect(state()).toBe('empty');
    expect(q('[role="status"]')?.textContent).toBe(say.empty);
    expect(q('table')).toBeNull();
  });

  it('names on their way: no "Not available" before they are here', async () => {
    const people = { u1: 'Ann Smith' };
    const rt = await show(base({ groupBy: { field: D.owner } }), {
      totals: answers([
        { key: 'u1', values: [1] },
        { key: 'u2', values: [1] },
      ]),
      names: { status: 'pending' },
    });
    expect(q('table')).toBeNull();
    expect(view.host.textContent).toContain(say.loading);
    expect(view.host.textContent).not.toContain('Not available');
    await rt.answer({ names: { people } });
    expect(shownCells(view.host).slice(1)).toEqual([
      ['Ann Smith', '1'],
      ['Not available', '1'],
    ]);
  });

  it('names of a later answer on their way: the table stays, with its focus and new figures', async () => {
    const one = { key: 'u1', values: [1] };
    const rt = await show(base({ groupBy: { field: D.owner } }), {
      totals: answers([one]),
      names: { people: { u1: 'Ann Smith' } },
    });
    const region = q('[data-slot="report-table"]') as HTMLElement;
    region.focus();
    const totals = answers([
      { key: 'u1', values: [2] },
      { key: 'u2', values: [1] },
    ]);
    await rt.answer({ totals, names: { people: { u1: 'Ann Smith' }, status: 'pending' } });
    expect(shownCells(view.host).slice(1)).toEqual([
      ['Ann Smith', '2'],
      [say.loading, '1'],
    ]);
    expect(q('[data-slot="report-table"]')).toBe(region);
    expect(document.activeElement).toBe(region);
    expect(view.host.innerHTML).not.toContain('u2');
    await rt.answer({ names: { people: { u1: 'Ann Smith' } } });
    expect(shownCells(view.host)[2]).toEqual(['Not available', '1']);
    expect(document.activeElement).toBe(region);
  });

  it('labels of a later answer on their way: the table stays', async () => {
    const labels = { [`${COMPANY}:${ACME_ID}`]: 'Acme B.V.', [`${COMPANY}:${GLOBEX}`]: 'Globex' };
    const rt = await show(base({ groupBy: { field: D.company } }), {
      totals: answers([{ key: ACME_ID, values: [1] }]),
      names: { labels },
    });
    const region = q('[data-slot="report-table"]');
    const totals = answers([
      { key: ACME_ID, values: [1] },
      { key: GLOBEX, values: [3] },
    ]);
    // The labels are one read for all rows: until it answers none of them is here.
    await rt.answer({ totals, names: { status: 'pending' } });
    expect(q('[data-slot="report-table"]')).toBe(region);
    expect(shownCells(view.host).slice(1)).toEqual([
      [say.loading, '1'],
      [say.loading, '3'],
    ]);
    await rt.answer({ names: { labels } });
    expect(shownCells(view.host)[2]).toEqual(['Globex', '3']);
    expect(q('[data-slot="report-table"]')).toBe(region);
  });

  it('names that could not be read do not take the figures away', async () => {
    await show(base({ groupBy: { field: D.owner } }), {
      totals: answers([{ key: 'u1', values: [7] }]),
      names: { status: 'error' },
    });
    expect(shownCells(view.host)[1]).toEqual(['Not available', '7']);
  });

  it('an error of the groups or of the foot, in words of the catalog, with no figure left', async () => {
    const rt = await show(titled, { totals: answers(STAGES, [13]) });
    // The hooks give the last rows beside the error.
    const kept = failed('INTERNAL_SERVER_ERROR', undefined, { groups: STAGES });
    await rt.answer({ totals: (query) => (query.groupBy ? kept : ready([])) });
    expect(state()).toBe('error');
    expect(alert()).toBe(say.error.general);
    expect(q('table')).toBeNull();
    expect(q('h2')?.textContent).toBe('Deals by stage');
    await rt.answer({ totals: (query) => (query.groupBy ? ready(STAGES) : failed('FORBIDDEN')) });
    expect(alert()).toBe(say.error.unavailable);
    expect(view.host.textContent).not.toContain('server words');
    // No way to ask again is known, so none is offered.
    expect(retry()).toBeUndefined();
  });

  it('"Try again" asks what failed, keeps the focus in the block and says a second failure anew', async () => {
    let answered = () => {};
    const refetch = vi.fn(() => new Promise<void>((done) => (answered = done)));
    const fine = vi.fn(async () => {});
    const bad = failed('SERVICE_UNAVAILABLE', undefined, { refetch });
    const rt = await show(titled, {
      totals: (query) => (query.groupBy ? bad : ready([], { refetch: fine })),
    });
    const first = q('[role="alert"]');
    expect(first?.textContent).toBe(say.error.unreachable);
    await act(async () => {
      retry()?.focus();
      retry()?.click();
    });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(fine).not.toHaveBeenCalled();
    expect(state()).toBe('loading');
    expect(q('[role="status"]')?.textContent).toBe(say.loading);
    expect(document.activeElement).toBe(q('[data-slot="report-frame"]'));
    await act(async () => answered());
    expect(q('[role="alert"]')?.textContent).toBe(say.error.unreachable);
    expect(q('[role="alert"]')).not.toBe(first);
    await act(async () => retry()?.click());
    await rt.answer({ totals: answers(STAGES, [13]) });
    await act(async () => answered());
    expect(state()).toBe('ready');
    expect(document.activeElement).toBe(q('[data-slot="report-frame"]'));
  });

  it('"As of" only for totals that were computed ahead', async () => {
    const rt = await show(titled, { totals: answers(STAGES, [13]) });
    expect(q('[data-slot="report-as-of"]')).toBeNull();
    const computedAt = '2026-03-05T10:30:00.000Z';
    await rt.answer({ totals: answers(STAGES, [13], { computedAt }) });
    const options = { totals: answers(STAGES, [13], { computedAt }) };
    const printed = reportTable.print(tableSettings.parse(titled), paper(options), {});
    expect(printed).toMatchObject({
      children: [{}, {}, { text: q('[data-slot="report-as-of"]')?.textContent }],
    });
  });

  it('settings that do not fit show the placeholder of every block', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await show(base({ measures: [] }), { totals: answers(STAGES) });
    expect(q('[data-slot="block-placeholder"]')?.getAttribute('data-reason')).toBe('migrate');
  });
});

describe('a refused query', () => {
  const texts = {
    FILTER_NOT_INDEXED: 'notIndexed',
    FILTER_INDEX_FILLING: 'preparing',
    QUERY_TOO_SLOW: 'tooSlow',
  };
  it.each(Object.entries(texts))(
    '%s: the field is named only while building',
    async (code, key) => {
      const totals = () => failed('QUERY_LIMIT', { path: D.qty, code });
      await show(base(), { totals });
      expect(alert()).toBe(say.error[key]);
      expect(view.host.innerHTML).not.toMatch(new RegExp(`Quantity|${D.qty}`));
      view.unmount();
      view = mount();
      await show(base(), { totals, building: true });
      expect(alert()).toBe(say.error[`${key}Field`]?.replace('{{field}}', 'Quantity'));
      expect(alert()).toContain('Quantity');
      // A field the builder does not see, and none at all, are not told of.
      for (const path of [D.margin, '']) {
        view.unmount();
        view = mount();
        await show(base(), { totals: () => failed('QUERY_LIMIT', { path, code }), building: true });
        expect(alert()).toBe(say.error[key]);
        expect(view.host.innerHTML).not.toContain(D.margin);
      }
    },
  );

  it.each([
    ['NOT_FOUND', 'unavailable'],
    ['FORBIDDEN', 'unavailable'],
    ['VALIDATION', 'refused'],
    ['RATE_LIMITED', 'busy'],
    ['TENANT_BUSY', 'busy'],
    ['SERVICE_UNAVAILABLE', 'unreachable'],
    ['TENANT_MOVING', 'moving'],
    ['OFFLINE', 'offline'],
    ['UNKNOWN', 'general'],
    ['toString', 'general'],
  ])('%s has words of the catalog', async (code, key) => {
    const issue = { path: D.qty, code: 'unknown_field' };
    await show(base(), { totals: () => failed(code, issue), building: true });
    expect(alert()).toBe(say.error[key]);
    expect(say.error[key]).toEqual(expect.any(String));
  });
});

describe('keyboard, reader, phone and writing direction', () => {
  it('is a table with a caption and headings for its columns and rows', async () => {
    await show(base({ title: { en: 'Deals by stage' }, totalRow: true }), {
      totals: answers(STAGES, [13]),
    });
    expect(q('table > caption')?.textContent).toBe('Deals by stage');
    expect(view.host.querySelectorAll('thead th[scope="col"]')).toHaveLength(2);
    expect(view.host.querySelectorAll('tbody th[scope="row"]')).toHaveLength(3);
    expect(q('tfoot th[scope="row"]')?.textContent).toBe('Total');
    for (const th of view.host.querySelectorAll('thead th')) {
      expect(th.className).toMatch(/\bsticky\b.*\btop-0\b/);
    }
  });

  it('without a title says what it counts by what', async () => {
    const totals = answers([{ key: OPEN, key2: true, values: [1] }]);
    await show(base(), { totals });
    expect(q('h2')).toBeNull();
    expect(q('caption')?.textContent).toBe('Deals by Stage');
    view.unmount();
    view = mount();
    await show(base({ thenBy: { field: D.won } }), { totals });
    expect(q('caption')?.textContent).toBe('Deals by Stage and Won');
  });

  it('1,000 rows are one stop of the Tab key, in a region with the name of the table', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({ key: `Deal ${i}`, values: [i] }));
    await show(base({ groupBy: { field: D.name }, limit: 1000 }), { totals: answers(rows) });
    expect(view.host.querySelectorAll('tbody tr')).toHaveLength(1000);
    const stops = view.host.querySelectorAll('[tabindex="0"], a, button, input');
    expect(stops).toHaveLength(1);
    const region = stops[0] as HTMLElement;
    expect(region.tagName).toBe('SECTION');
    expect(region.getAttribute('aria-label')).toBe(q('caption')?.textContent);
    expect(region.contains(q('table'))).toBe(true);
    // It scrolls by itself in both directions, and its focus is seen.
    expect(region.className).toMatch(/\bmax-h-\[70dvh\]/);
    expect(region.className).toMatch(/\boverflow-auto\b/);
    expect(region.className).toMatch(/focus-visible:ring-/);
    region.focus();
    expect(document.activeElement).toBe(region);
  });

  it('right to left: the cells of the PDF, sides by reading direction, each text for itself', async () => {
    const { screen, print } = await both(
      base({ measures: [{ key: 'm', fn: 'sum', field: D.amount }], totalRow: true }),
      { totals: answers([{ key: OPEN, values: [[eur(100)]] }], [[eur(100)]]) },
      'ar',
    );
    expect(screen).toEqual(print);
    const sides = ['left', 'right'].map((side) => `text-${side}`);
    for (const el of view.host.querySelectorAll('[class]')) {
      for (const side of sides) expect(el.classList.contains(side), side).toBe(false);
    }
    for (const cell of view.host.querySelectorAll('th, td')) {
      expect(cell.firstElementChild?.tagName).toBe('BDI');
    }
  });
});

it('the fixtures hide the field the tests call hidden', () => {
  expect(JSON.stringify(REPORT_TYPES)).not.toContain(D.margin);
});
